import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toMp3, transcriptionUrl } from "../src/transcribe.js";
import { createTenant, startHarness, type Harness, type Tenant } from "./helpers/harness.js";

let h: Harness;
let t: Tenant;
beforeAll(async () => {
  h = await startHarness();
  t = await createTenant(h, { providerPrefix: "opencode" });
});
afterAll(() => h.close());

const send = (audio: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) =>
  h.gw.app.request("/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${t.apiKey}`, "content-type": "audio/webm;codecs=opus", "x-forwarded-for": t.ip, ...headers },
    body: audio,
  });
const recording = new TextEncoder().encode("RECORDED-SOUND");

describe("voice typing", () => {
  it("turns a recording into text and keeps neither in the logs", async () => {
    h.mock.script(t.poolSecrets[0]!, { json: { text: " افتح ملف README من فضلك " } });
    const res = await send(recording);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "افتح ملف README من فضلك" });
    const sent = h.mock.requestsFor(t.poolSecrets[0]!).at(-1)!;
    expect(sent.path).toBe("/openai/v1/audio/transcriptions");
    expect(sent.body).toContain("first-model");
    expect(sent.body).toContain('filename="voice.webm"');
    expect(sent.body).toContain("RECORDED-SOUND");
    expect(h.logs.join("\n")).not.toMatch(/README|RECORDED-SOUND/);
  });

  it("tries the next model, and a refusal never takes the key away from chat", async () => {
    h.mock.script(t.poolSecrets[0]!, { status: 402 }, { json: { text: "hello" } });
    expect(await (await send(recording)).json()).toEqual({ text: "hello" });
    expect(h.mock.requestsFor(t.poolSecrets[0]!).at(-1)!.body).toContain("second-model");

    h.mock.script(t.poolSecrets[0]!, { status: 402 }, { status: 401 });
    expect((await send(recording)).status).toBe(503);
    const sel = await h.gw.deps.pool.select(t.providerId, t.models[0], "after", new Set());
    expect(sel.key).not.toBeNull();
    if (sel.key) await sel.release();
  });

  it("refuses strangers, other files, empty and very long recordings", async () => {
    expect((await send(recording, { authorization: "Bearer nope" })).status).toBe(401);
    expect((await send(recording, { "content-type": "image/png" })).status).toBe(400);
    expect((await send(new Uint8Array(0))).status).toBe(400);
    expect((await send(new Uint8Array(3 * 1024 * 1024 + 1))).status).toBe(413);
  });

  it("stops at the daily budget, and failed attempts do not count", async () => {
    const big = new Uint8Array(3 * 1024 * 1024);
    h.mock.script(t.poolSecrets[0]!, { status: 500 }, { status: 500 }, ...Array.from({ length: 3 }, () => ({ json: { text: "x" } })));
    expect((await send(big)).status).toBe(503);
    for (let i = 0; i < 3; i += 1) expect((await send(big)).status).toBe(200);
    const res = await send(big);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("lets a chat model of the plan listen, and falls back when it cannot", async () => {
    // Stands in for ffmpeg: marks what it was given, so the test sees that it ran.
    const converter = join(mkdtempSync(join(tmpdir(), "stt-")), "convert");
    writeFileSync(converter, "#!/bin/sh\nprintf 'MP3:'; /bin/cat\n");
    chmodSync(converter, 0o755);
    const before = { ...h.gw.deps.config };
    Object.assign(h.gw.deps.config, { transcribeModels: ["chat:hearing-model", "second-model"], ffmpegPath: converter });
    const answer = (content: string | null, finish_reason = "stop") => ({ json: { choices: [{ finish_reason, message: { content } }] } });
    // The budget test above used up this account's day.
    await h.gw.deps.redis.del(...(await h.gw.deps.redis.keys("*stt:*")));
    try {
      h.mock.script(t.poolSecrets[0]!, answer(" افتح ملف README "));
      expect(await (await send(recording)).json()).toEqual({ text: "افتح ملف README" });
      const sent = h.mock.requestsFor(t.poolSecrets[0]!).at(-1)!;
      expect(sent.path).toBe("/openai/v1/chat/completions");
      const body = sent.body as { model: string; messages: { content: { input_audio?: { data: string; format: string } }[] }[] };
      expect(body.model).toBe("hearing-model");
      const audio = body.messages[0]!.content[0]!.input_audio!;
      expect(audio.format).toBe("mp3");
      expect(Buffer.from(audio.data, "base64").toString()).toBe("MP3:RECORDED-SOUND");

      // Cut off or empty: another model gets its turn.
      for (const bad of [answer("half a sent", "length"), answer(""), answer(null)]) {
        h.mock.script(t.poolSecrets[0]!, bad, { json: { text: "from the second" } });
        expect(await (await send(recording)).json()).toEqual({ text: "from the second" });
      }
      // Two models heard nothing: silence, not an error.
      Object.assign(h.gw.deps.config, { transcribeModels: ["chat:hearing-model", "chat:other-model"] });
      h.mock.script(t.poolSecrets[0]!, answer(null), answer("嗯。"));
      const silent = await send(recording);
      expect([silent.status, await silent.json()]).toEqual([200, { text: "" }]);
      Object.assign(h.gw.deps.config, { transcribeModels: ["chat:hearing-model", "second-model"], ffmpegPath: "/nonexistent" });
      h.mock.script(t.poolSecrets[0]!, { json: { text: "still works" } });
      expect(await (await send(recording)).json()).toEqual({ text: "still works" });
      await expect(toMp3("/bin/false", Buffer.from("x"))).rejects.toThrow();
    } finally {
      Object.assign(h.gw.deps.config, before);
    }
  });

  it("asks the best model first, within its daily budget, then the next one", async () => {
    const converter = join(mkdtempSync(join(tmpdir(), "stt-")), "convert");
    // 6000 bytes a second: this recording counts as 60 seconds.
    writeFileSync(converter, "#!/bin/sh\n/usr/bin/head -c 360000 /dev/zero\n");
    chmodSync(converter, 0o755);
    const before = { ...h.gw.deps.config };
    Object.assign(h.gw.deps.config, { transcribeModels: ["gemini:best-model", "chat:hearing-model"], ffmpegPath: converter, transcribeBestMinutesPerDay: 6 });
    await h.gw.deps.redis.del(...(await h.gw.deps.redis.keys("*stt*")), "none");
    const best = (text: string, finishReason = "STOP") => ({ json: { candidates: [{ finishReason, content: { parts: [{ text: "hm", thought: true }, { text }] } }] } });
    const next = { json: { choices: [{ finish_reason: "stop", message: { content: "from the next" } }] } };
    const say = async () => ((await (await send(recording)).json()) as { text: string }).text;
    const last = () => h.mock.requestsFor(t.poolSecrets[0]!).at(-1)!;
    try {
      // A refusal and a cut-off answer go to the next model; the refusal gives its minute back.
      h.mock.script(t.poolSecrets[0]!, { status: 500 }, next, best(" ليش ما يشتغل الزر؟ "));
      expect(await say()).toBe("from the next");
      expect(await say()).toBe("ليش ما يشتغل الزر؟");
      expect(last().path).toBe("/google/v1beta/models/best-model:generateContent");
      const body = last().body as { contents: { parts: { inlineData?: { mimeType: string; data: string } }[] }[] };
      expect(body.contents[0]!.parts[0]!.inlineData!.mimeType).toBe("audio/mp3");
      // Silence is an answer: nobody else is asked to guess.
      Object.assign(h.gw.deps.config, { transcribeBestMinutesPerDay: 9 });
      h.mock.script(t.poolSecrets[0]!, best(""));
      expect(await say()).toBe("");
      h.mock.script(t.poolSecrets[0]!, best("half a", "MAX_TOKENS"), next);
      expect(await say()).toBe("from the next");
      // This account's third (three minutes) is used up: the best model is no longer asked.
      h.mock.script(t.poolSecrets[0]!, next);
      expect(await say()).toBe("from the next");
      expect(last().path).toBe("/openai/v1/chat/completions");
    } finally {
      Object.assign(h.gw.deps.config, before);
    }
  });

  it("uses the pay-as-you-go path of the same provider", () => {
    expect(transcriptionUrl("https://opencode.ai/inference/go/openai/v1")).toBe("https://opencode.ai/inference/openai/v1/audio/transcriptions");
  });
});
