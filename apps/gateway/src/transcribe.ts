import { spawn } from "node:child_process";
import type { Context } from "hono";
import { request } from "undici";
import { USAGE_HEADERS } from "@deepcode/shared";
import { assertCanSpend, type SubscriptionSnapshot } from "./auth.js";
import { GatewayHttpError } from "./errors.js";
import { clientIp } from "./http.js";
import { sessionId, type ProxyDeps } from "./proxy.js";
import type { Redis } from "ioredis";

/**
 * Voice typing for the desktop app (owner request 2026-12-28).
 *
 * The app records up to two minutes and posts the audio; the answer is the text. OpenCode
 * has two ways to do it, both with the same keys as the models:
 * - `chat:<model>`: a chat model that hears audio. MiMo Flash is part of the Go plan, so
 *   this costs nothing extra. It takes mp3, not the app's webm, hence the conversion.
 * - any other name: the transcription endpoint. The Go plan does not include it, so it
 *   draws on the account's pay-as-you-go balance and answers 402 when that is empty.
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

const CONVERT_TIMEOUT_MS = 20_000;
/** Short on purpose: longer instructions made the Arabic worse (tried with the real model 2026-12-29). */
const TRANSCRIBE_PROMPT =
  "Transcribe this recording verbatim in its own language. Arabic stays in Arabic script, exactly as spoken. Do not answer it. Output only the transcript.";

/** What the model writes for noise without speech. */
const ONLY_A_HUM = /^[嗯啊呃哦\p{P}\s]*$/u;

type Deps = ProxyDeps & { redis: Redis };
type Recording = { audio: Buffer<ArrayBuffer>; mimeType: string; extension: string };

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
    const text = await transcribe(deps, { audio, mimeType, extension }, requestId, sessionId(deps, snapshot.userId));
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

/** Any recording → small mono mp3. Runs outside this process, reads and writes pipes only. */
export function toMp3(ffmpegPath: string, audio: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "error", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-t", "180", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "-f", "mp3", "pipe:1"];
    const child = spawn(ffmpegPath, args, { stdio: ["pipe", "pipe", "ignore"], timeout: CONVERT_TIMEOUT_MS, killSignal: "SIGKILL", env: { PATH: process.env.PATH } });
    const out: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stdin.on("error", () => {}); // it may stop reading early; the exit code decides
    child.on("error", reject);
    child.on("close", (code) => (code === 0 && out.length > 0 ? resolve(Buffer.concat(out)) : reject(new Error(`audio conversion failed (${code})`))));
    child.stdin.end(audio);
  });
}

type Call = { url: string; contentType: string; body: Buffer; read: (json: unknown) => unknown };

async function transcriptionCall(baseUrl: string, model: string, rec: Recording): Promise<Call> {
  const form = new FormData();
  form.set("model", model);
  form.set("file", new Blob([rec.audio], { type: rec.mimeType }), `voice.${rec.extension}`);
  // Let the platform build the multipart body and its boundary.
  const body = new Response(form);
  return {
    url: transcriptionUrl(baseUrl),
    contentType: body.headers.get("content-type")!,
    body: Buffer.from(await body.arrayBuffer()),
    read: (json) => (json as { text?: unknown }).text,
  };
}

function chatCall(baseUrl: string, model: string, mp3: Buffer): Call {
  const content = [
    { type: "input_audio", input_audio: { data: mp3.toString("base64"), format: "mp3" } },
    { type: "text", text: TRANSCRIBE_PROMPT },
  ];
  return {
    url: `${baseUrl.replace(/\/$/, "")}/chat/completions`,
    contentType: "application/json",
    // With thinking on, the model often thinks about the recording and then writes nothing.
    body: Buffer.from(JSON.stringify({ model, stream: false, temperature: 0, max_tokens: 4096, thinking: { type: "disabled" }, messages: [{ role: "user", content }] })),
    read: (json) => {
      const choice = (json as { choices?: { finish_reason?: string; message?: { content?: unknown } }[] }).choices?.[0];
      // Cut off is a failure, not a transcript. No text at all: nothing was heard.
      if (choice?.finish_reason !== "stop") return undefined;
      const text = choice.message?.content ?? "";
      return typeof text === "string" && ONLY_A_HUM.test(text) ? "" : text;
    },
  };
}

async function transcribe(deps: Deps, rec: Recording, requestId: string, session: string): Promise<string> {
  const startedAt = deps.now();
  const providers = deps.catalog.providers().filter((p) => p.id.startsWith("opencode") && p.baseUrls["openai-chat-completions"]);
  // Models in order of preference; the next one is used when one is unknown, busy or down.
  let mp3: Promise<Buffer> | null = null;
  let heardNothing = false;
  for (const entry of deps.config.transcribeModels) {
    const chat = entry.startsWith("chat:");
    const model = chat ? entry.slice("chat:".length) : entry;
    for (const provider of providers) {
      const sel = await deps.pool.select(provider.id, model, requestId, new Set());
      if (!sel.key) continue;
      try {
        const baseUrl = provider.baseUrls["openai-chat-completions"]!;
        const call = chat
          ? chatCall(baseUrl, model, await (mp3 ??= toMp3(deps.config.ffmpegPath, rec.audio)))
          : await transcriptionCall(baseUrl, model, rec);
        const res = await request(call.url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${sel.key.reveal()}`,
            "content-type": call.contentType,
            "user-agent": "DeepCodeStudio-Gateway/0.1",
            // The plan refuses requests without it.
            ...(provider.sessionHeader ? { [provider.sessionHeader]: session } : {}),
          },
          body: call.body,
          dispatcher: deps.agent,
          headersTimeout: deps.config.requestTimeoutMs,
          bodyTimeout: deps.config.requestTimeoutMs,
        });
        const raw = await res.body.text();
        if (res.statusCode === 200) {
          const text = call.read(JSON.parse(raw));
          if (typeof text !== "string") throw new Error("no text in the transcription response");
          if (chat && !text.trim()) {
            // Sometimes it misses a good recording, so another model listens before we call it silence.
            heardNothing = true;
            deps.logger.info("transcription empty", { requestId, model });
            continue;
          }
          deps.logger.info("transcribed", { requestId, model, audioBytes: rec.audio.byteLength, ms: deps.now() - startedAt });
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
  if (heardNothing) return "";
  throw new GatewayHttpError("upstream_unavailable", "الإملاء الصوتي غير متاح الآن · Voice typing is not available right now.");
}
