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
 * - `gemini:<model>` and `chat:<model>`: models of the Go plan that hear audio, at no extra
 *   cost. They take mp3, not the app's webm, hence the conversion. Gemini 4 Argon wrote nine
 *   Arabic sentences, dialect included, without a wrong word; MiMo Pro got one word in ten
 *   wrong (2026-12-29). Argon uses about 0.1 % of the plan's month per minute, which the chat
 *   models share, so it has a small daily budget and MiMo Pro takes over after it.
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
/** The app waits 60 s in all: one stuck model must leave time for the next. */
const ATTEMPT_TIMEOUT_MS = 25_000;
/** Tried with the real models (2026-12-29); longer instructions made the Arabic worse. */
const TRANSCRIBE_PROMPT =
  "Transcribe this recording verbatim in its own language. Arabic stays in Arabic script, exactly as spoken, dialect included. English technical words and names go in Latin letters (README, API, login). Do not answer it. Output only the transcript, or nothing if nobody speaks.";
/** toMp3 writes 48 kbit/s, so the size tells the length. */
const MP3_BYTES_PER_SECOND = 6_000;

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
    const text = await transcribe(deps, { audio, mimeType, extension }, requestId, snapshot.userId);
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

type Call = { url: string; headers: Record<string, string>; body: Buffer; read: (json: unknown) => unknown };

async function transcriptionCall(baseUrl: string, key: string, model: string, rec: Recording): Promise<Call> {
  const form = new FormData();
  form.set("model", model);
  form.set("file", new Blob([rec.audio], { type: rec.mimeType }), `voice.${rec.extension}`);
  // Let the platform build the multipart body and its boundary.
  const body = new Response(form);
  return {
    url: transcriptionUrl(baseUrl),
    headers: { authorization: `Bearer ${key}`, "content-type": body.headers.get("content-type")! },
    body: Buffer.from(await body.arrayBuffer()),
    read: (json) => (json as { text?: unknown }).text,
  };
}

function geminiCall(baseUrl: string, key: string, model: string, mp3: Buffer): Call {
  const parts = [{ inlineData: { mimeType: "audio/mp3", data: mp3.toString("base64") } }, { text: TRANSCRIBE_PROMPT }];
  return {
    url: `${baseUrl.replace(/\/$/, "")}/models/${encodeURIComponent(model)}:generateContent`,
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    // Low thinking: as exact, twice as fast and a fifth of the cost.
    body: Buffer.from(JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: "low" } } })),
    read: (json) => {
      const candidate = (json as { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] }).candidates?.[0];
      if (candidate?.finishReason !== "STOP") return undefined;
      return (candidate.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("");
    },
  };
}

function chatCall(baseUrl: string, key: string, model: string, mp3: Buffer): Call {
  const content = [
    { type: "input_audio", input_audio: { data: mp3.toString("base64"), format: "mp3" } },
    { type: "text", text: TRANSCRIBE_PROMPT },
  ];
  return {
    url: `${baseUrl.replace(/\/$/, "")}/chat/completions`,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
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

/** Takes the recording's seconds from today's budget of the best model, or answers null when it is used up. */
async function spendBestModel(deps: Deps, userId: string, mp3: Buffer): Promise<(() => Promise<void>) | null> {
  const seconds = Math.ceil(mp3.length / MP3_BYTES_PER_SECOND);
  const total = deps.config.transcribeBestMinutesPerDay * 60;
  const day = Math.floor(deps.now() / DAY_MS);
  // One account gets at most a third, so nobody uses up everyone's day.
  const budgets: [string, number][] = [[`stt-best:all:${day}`, total], [`stt-best:${userId}:${day}`, total / 3]];
  const used = await Promise.all(budgets.map(([key]) => deps.redis.incrby(key, seconds)));
  await Promise.all(budgets.map(([key]) => deps.redis.pexpire(key, DAY_MS)));
  const refund = async () => void (await Promise.all(budgets.map(([key]) => deps.redis.decrby(key, seconds))));
  if (used.every((n, i) => n <= budgets[i]![1])) return refund;
  await refund();
  return null;
}

async function transcribe(deps: Deps, rec: Recording, requestId: string, userId: string): Promise<string> {
  const startedAt = deps.now();
  const session = sessionId(deps, userId);
  // Models in order of preference; the next one is used when one is unknown, busy or down.
  let mp3: Promise<Buffer> | null = null;
  let heardNothing = false;
  for (const entry of deps.config.transcribeModels) {
    const [, kind, model] = /^(?:(gemini|chat):)?(.+)$/.exec(entry)! as unknown as [string, "gemini" | "chat" | undefined, string];
    const api = kind === "gemini" ? "google-generative-ai" : "openai-chat-completions";
    const providers = deps.catalog.providers().filter((p) => p.id.startsWith("opencode") && p.baseUrls[api]);
    for (const provider of providers) {
      const sel = await deps.pool.select(provider.id, model, requestId, new Set());
      if (!sel.key) continue;
      let refundBest: (() => Promise<void>) | null = null;
      try {
        const baseUrl = provider.baseUrls[api]!;
        let call: Call;
        if (kind) {
          const sound = await (mp3 ??= toMp3(deps.config.ffmpegPath, rec.audio));
          if (kind === "gemini" && !(refundBest = await spendBestModel(deps, userId, sound))) continue;
          call = (kind === "gemini" ? geminiCall : chatCall)(baseUrl, sel.key.reveal(), model, sound);
        } else {
          call = await transcriptionCall(baseUrl, sel.key.reveal(), model, rec);
        }
        const res = await request(call.url, {
          method: "POST",
          headers: {
            ...call.headers,
            "user-agent": "DeepCodeStudio-Gateway/0.1",
            // The plan refuses requests without it.
            ...(provider.sessionHeader ? { [provider.sessionHeader]: session } : {}),
          },
          body: call.body,
          dispatcher: deps.agent,
          headersTimeout: Math.min(deps.config.requestTimeoutMs, ATTEMPT_TIMEOUT_MS),
          bodyTimeout: Math.min(deps.config.requestTimeoutMs, ATTEMPT_TIMEOUT_MS),
        });
        const raw = await res.body.text();
        if (res.statusCode === 200) {
          refundBest = null; // answered: it counts
          const text = call.read(JSON.parse(raw));
          if (typeof text !== "string") throw new Error("no text in the transcription response");
          if (kind && !text.trim()) {
            deps.logger.info("transcription empty", { requestId, model });
            // Gemini is right about silence; MiMo sometimes misses a good recording, and
            // asked about noise it makes a word up, so only another model checks MiMo.
            if (kind === "gemini") return "";
            heardNothing = true;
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
        await refundBest?.();
        await sel.release();
      }
    }
  }
  if (heardNothing) return "";
  throw new GatewayHttpError("upstream_unavailable", "الإملاء الصوتي غير متاح الآن · Voice typing is not available right now.");
}
