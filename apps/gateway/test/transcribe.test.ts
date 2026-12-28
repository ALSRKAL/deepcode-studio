import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { transcriptionUrl } from "../src/transcribe.js";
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

  it("uses the pay-as-you-go path of the same provider", () => {
    expect(transcriptionUrl("https://opencode.ai/inference/go/openai/v1")).toBe("https://opencode.ai/inference/openai/v1/audio/transcriptions");
  });
});
