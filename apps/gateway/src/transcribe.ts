import type { Context } from "hono";
import { request } from "undici";
import { USAGE_HEADERS } from "@deepcode/shared";
import { assertCanSpend, type SubscriptionSnapshot } from "./auth.js";
import { GatewayHttpError } from "./errors.js";
import { clientIp } from "./http.js";
import type { ProxyDeps } from "./proxy.js";
import type { Redis } from "ioredis";

/**
 * Voice typing for the desktop app (owner request 2026-12-28).
 *
 * The app records up to two minutes and posts the audio; the answer is the text. It goes
 * to OpenCode's transcription endpoint with the same keys as the models. The Go plan does
 * not include transcription, so it draws on the account's pay-as-you-go balance ($0.0045
 * a minute for the first model, 2026-12-28): hence the per-day budget below.
 *
 * The audio and the text are never stored or logged, only sizes and timings.
 */
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
/** The app records Opus at about 240 KB a minute: ~40 minutes a day, ~10 on a free plan. */
const DAILY_BYTES = 10 * 1024 * 1024;
const DAILY_BYTES_FREE = 2.5 * 1024 * 1024;
const REQUESTS_PER_MINUTE = 12;
const DAY_MS = 86_400_000;

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

type Deps = ProxyDeps & { redis: Redis };

/** The Go base URL with the pay-as-you-go path; transcription exists only there. */
export function transcriptionUrl(openAiBaseUrl: string): string {
  return `${openAiBaseUrl.replace("/inference/go/", "/inference/").replace(/\/$/, "")}/audio/transcriptions`;
}

export async function handleTranscription(c: Context, deps: Deps, requestId: string): Promise<Response> {
  const snapshot = await deps.auth.authenticate(c.req.raw, clientIp(c, deps.config.trustProxy));
  const sub = assertCanSpend(snapshot, deps.now(), deps.config.webOrigin);
  const rate = await deps.limits.rpm(`stt:${snapshot.keyId}`, REQUESTS_PER_MINUTE, requestId);
  if (!rate.allowed) throw new GatewayHttpError("rate_limited", undefined, { retryAfterSec: rate.resetMs / 1000 });

  const mimeType = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const extension = EXTENSIONS[mimeType];
  if (!extension) throw new GatewayHttpError("bad_request", "Send the recording as audio/webm, ogg, mp4, mpeg or wav.");
  const audio = await readAudio(c.req.raw);

  const refund = await spendDailyBudget(deps, sub, audio.byteLength);
  try {
    const text = await transcribe(deps, audio, mimeType, extension, requestId);
    return c.json({ text }, 200, { "cache-control": "no-store", [USAGE_HEADERS.requestId]: requestId });
  } catch (err) {
    await refund();
    throw err;
  }
}

/** Reads at most MAX_AUDIO_BYTES, whatever Content-Length claims. */
async function readAudio(req: Request): Promise<Buffer<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_AUDIO_BYTES) throw new GatewayHttpError("bad_request", "The recording is too long.", { httpStatus: 413 });
    chunks.push(chunk);
  }
  if (size === 0) throw new GatewayHttpError("bad_request", "The recording is empty.");
  return Buffer.concat(chunks);
}

async function spendDailyBudget(deps: Deps, sub: SubscriptionSnapshot, bytes: number): Promise<() => Promise<void>> {
  const now = deps.now();
  const key = `stt:${sub.id}:${Math.floor(now / DAY_MS)}`;
  const [[, used]] = (await deps.redis.multi().incrby(key, bytes).pexpire(key, DAY_MS).exec()) as [[null, number]];
  const refund = async () => void (await deps.redis.decrby(key, bytes));
  if (used > (sub.plan.tier === "free" ? DAILY_BYTES_FREE : DAILY_BYTES)) {
    await refund();
    const retryAfterSec = (DAY_MS - (now % DAY_MS)) / 1000;
    throw new GatewayHttpError("rate_limited", "انتهى حد الإملاء الصوتي لليوم · Today's voice typing limit is used up.", { retryAfterSec });
  }
  return refund;
}

async function transcribe(deps: Deps, audio: Buffer<ArrayBuffer>, mimeType: string, extension: string, requestId: string): Promise<string> {
  const startedAt = deps.now();
  const providers = deps.catalog.providers().filter((p) => p.id.startsWith("opencode") && p.baseUrls["openai-chat-completions"]);
  // Models in order of preference; the next one is used when one is unknown, busy or down.
  for (const model of deps.config.transcribeModels) {
    for (const provider of providers) {
      const sel = await deps.pool.select(provider.id, model, requestId, new Set());
      if (!sel.key) continue;
      try {
        const form = new FormData();
        form.set("model", model);
        form.set("file", new Blob([audio], { type: mimeType }), `voice.${extension}`);
        // Let the platform build the multipart body and its boundary.
        const body = new Response(form);
        const res = await request(transcriptionUrl(provider.baseUrls["openai-chat-completions"]!), {
          method: "POST",
          headers: {
            authorization: `Bearer ${sel.key.reveal()}`,
            "content-type": body.headers.get("content-type")!,
            "user-agent": "DeepCodeStudio-Gateway/0.1",
          },
          body: Buffer.from(await body.arrayBuffer()),
          dispatcher: deps.agent,
          headersTimeout: deps.config.requestTimeoutMs,
          bodyTimeout: deps.config.requestTimeoutMs,
        });
        const raw = await res.body.text();
        if (res.statusCode === 200) {
          const text = (JSON.parse(raw) as { text?: unknown }).text;
          if (typeof text !== "string") throw new Error("no text in the transcription response");
          deps.logger.info("transcribed", { requestId, model, audioBytes: audio.byteLength, ms: deps.now() - startedAt });
          return text.trim();
        }
        // Only the status: a key without balance is refused here but still serves the chat
        // models, so it must not be cooled down in the pool (recordFailure).
        deps.logger.warn("transcription refused", { requestId, model, poolKeyId: sel.key.id, status: res.statusCode, alert: res.statusCode === 401 || res.statusCode === 402 });
      } catch (err) {
        deps.logger.warn("transcription failed", { requestId, model, err });
      } finally {
        await sel.release();
      }
    }
  }
  throw new GatewayHttpError("upstream_unavailable", "الإملاء الصوتي غير متاح الآن · Voice typing is not available right now.");
}
