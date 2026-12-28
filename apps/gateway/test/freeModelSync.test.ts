import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADDED_MODEL_FAMILY, catalogModels, modelPrices, modelRoutes, upstreamProviders, OPENCODE_GO_PROVIDER } from "@deepcode/db";
import {
  assignSlots,
  fitReasoningEffort,
  freeCandidates,
  strengthLine,
  syncFreeModels,
  type FreeCandidate,
} from "../src/freeModelSync.js";
import { startHarness, type Harness } from "./helpers/harness.js";

/** Trimmed from the live OpenCode Go list of 2026-12-02. */
const goModel = (id: string, extra: Record<string, unknown>) => ({
  id,
  object: "model",
  type: "chat",
  api: { "chat-completions": { base_url: "https://opencode.ai/inference/go/openai/v1" } },
  recommended_api: "chat-completions",
  ...extra,
});
const BEAM = goModel("beam-contributor", {
  cost: { text: { input: { price: 0, cache: { read: 0 } }, output: { price: 0 } } },
  capabilities: { tools: { supported: true }, reasoning: { supported: true, effort: ["low", "medium", "high", "xhigh", "max"] }, structured_output: true },
  modalities: { input: ["text"], output: ["text"] },
  limit: { context: 1_048_576, output: 131_072 },
  release_date: "2026-12-01",
});
const ICEMAN = goModel("iceman-contributor-free", {
  cost: { text: { input: { price: 0, cache: { read: 0 } }, output: { price: 0 } } },
  capabilities: { tools: { supported: true }, reasoning: { supported: true } },
  modalities: { input: ["text"], output: ["text"] },
  limit: { context: 262_144, output: 131_072 },
  release_date: "2026-10-24",
});
const PAID = goModel("deepseek-v4.1-flash", {
  cost: { text: { input: { price: 0.15 }, output: { price: 0.6 } } },
  capabilities: { tools: { supported: true }, reasoning: { supported: true, effort: ["low", "high", "max"] } },
  limit: { context: 1_000_000 },
});
const EXTRA_EMPTY = { "deepcode-comet": null, "deepcode-orbit": null, "deepcode-lumen": null, "deepcode-echo": null };
const EMBED = { id: "free-embed", type: "embedding", cost: { text: { input: { price: 0 }, output: { price: 0 } } } };
const NO_TOOLS = goModel("free-no-tools", { cost: { text: { input: { price: 0 }, output: { price: 0 } } }, capabilities: {} });

describe("free model detection", () => {
  it("takes only free chat models with tools, strongest first", () => {
    const c = freeCandidates({ data: [PAID, ICEMAN, EMBED, NO_TOOLS, BEAM] });
    expect(c.map((m) => m.id)).toEqual(["beam-contributor", "iceman-contributor-free"]);
    expect(c[0]).toMatchObject({ apiType: "openai-chat-completions", contextWindow: 1_048_576, vision: false, reasoning: true });
  });

  it("describes strength without the upstream name", () => {
    const [beam, iceman] = freeCandidates({ data: [BEAM, ICEMAN] });
    expect(strengthLine(beam!)).toBe("Free · deep reasoning · 1M context · chats may be used for training");
    expect(strengthLine(iceman!)).toBe("Free · reasoning · 256K context · chats may be used for training");
  });
});

describe("training disclosure", () => {
  it("believes what OpenCode says over the model's name", () => {
    const [m] = freeCandidates({ data: [{ ...ICEMAN, go: { training: false } }] });
    expect(m!.trains).toBe(false);
    expect(strengthLine(m!)).toBe("Free · reasoning · 256K context");
    expect(freeCandidates({ data: [{ ...ICEMAN, id: "plain-free", go: { training: true } }] })[0]!.trains).toBe(true);
  });
});

describe("slot assignment", () => {
  const c = (id: string, score: number) => ({ id, score }) as FreeCandidate;
  const slots = ["s1", "s2", "s3"];

  it("keeps a slot's model while it is still free and fills empty slots strongest first", () => {
    const plan = assignSlots(slots, new Map([["s2", "b"], ["s1", "gone"]]), [c("a", 9), c("b", 5), c("d", 1)]);
    expect([...plan].map(([s, m]) => [s, m?.id ?? null])).toEqual([
      ["s1", "a"],
      ["s2", "b"],
      ["s3", "d"],
    ]);
  });

  it("leaves slots empty when there are fewer free models", () => {
    const plan = assignSlots(slots, new Map(), [c("a", 1)]);
    expect([...plan.values()].map((m) => m?.id ?? null)).toEqual(["a", null, null]);
  });
});

describe("reasoning level fitting", () => {
  it("drops levels a model does not take and moves others to the nearest", () => {
    const b = (v: string) => ({ reasoning_effort: v }) as Record<string, unknown>;
    let x = b("high");
    fitReasoningEffort(x, undefined);
    expect(x.reasoning_effort).toBeUndefined();
    x = b("high");
    fitReasoningEffort(x, ["low", "medium", "high", "xhigh", "max"]);
    expect(x.reasoning_effort).toBe("high");
    x = b("medium");
    fitReasoningEffort(x, ["none", "high"]);
    expect(x.reasoning_effort).toBe("high");
    x = b("none");
    fitReasoningEffort(x, ["low", "high"]);
    expect(x.reasoning_effort).toBeUndefined();
    x = b("max");
    fitReasoningEffort(x, ["low", "high"]);
    expect(x.reasoning_effort).toBe("high");
    x = { reasoning: { effort: "max", summary: "auto" } };
    fitReasoningEffort(x, ["low", "high"]);
    expect(x.reasoning).toEqual({ effort: "high", summary: "auto" });
    x = { reasoning: { effort: "high" } };
    fitReasoningEffort(x, []);
    expect(x.reasoning).toBeUndefined();
  });
});

describe("syncFreeModels (database)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
    const db = h.gw.deps.db;
    await db
      .insert(upstreamProviders)
      .values({
        id: OPENCODE_GO_PROVIDER.id,
        displayName: "OpenCode Go",
        baseUrls: { "openai-chat-completions": "https://example.test/v1" },
        modelsUrl: "https://example.test/models",
        catalogFormat: "opencode",
        enabled: true,
      })
      .onConflictDoUpdate({ target: upstreamProviders.id, set: { enabled: true, modelsUrl: "https://example.test/models" } });
  });
  afterAll(async () => {
    await h.close();
  });

  const run = (payload: unknown) =>
    syncFreeModels({ db: h.gw.deps.db, fetchJson: async () => payload, log: h.gw.deps.logger, now: () => Date.now() });
  const slot = async (id: string) => {
    const db = h.gw.deps.db;
    const [route] = await db.select().from(modelRoutes).where(and(eq(modelRoutes.model, id), eq(modelRoutes.providerId, OPENCODE_GO_PROVIDER.id)));
    const [info] = await db.select().from(catalogModels).where(eq(catalogModels.id, id));
    return { route, info };
  };

  it("routes the free models into the slots, names them ours, prices them 0 and hides empty slots", async () => {
    const r = await run({ data: [PAID, ICEMAN, BEAM] });
    expect(r!.assigned).toEqual({
      "deepcode-swift": "beam-contributor",
      "deepcode-spark": "iceman-contributor-free",
      "deepcode-nova": null,
      "deepcode-pulse": null,
      ...EXTRA_EMPTY,
    });
    const swift = await slot("deepcode-swift");
    expect(swift.route).toMatchObject({ upstreamModel: "beam-contributor", enabled: true });
    expect(swift.info).toMatchObject({ displayName: "DeepCode Swift", status: "active", isFree: true, description: "Free · deep reasoning · 1M context · chats may be used for training" });
    expect(swift.info!.description).not.toMatch(/beam/i);
    const [price] = await h.gw.deps.db.select().from(modelPrices).where(eq(modelPrices.model, "deepcode-swift"));
    expect(Number(price!.inputPerMTok)).toBe(0);
    expect((await slot("deepcode-nova")).info!.status).toBe("hidden");
  });

  it("when OpenCode drops a free model its slot turns off; a new free model takes an empty slot", async () => {
    const NEW = goModel("fresh-free", {
      cost: { text: { input: { price: 0 }, output: { price: 0 } } },
      capabilities: { tools: { supported: true } },
      limit: { context: 128_000 },
      release_date: "2026-12-02",
    });
    const r = await run({ data: [BEAM, NEW] });
    // Beam stays in its slot; Iceman is gone; the new model fills the first empty slot.
    expect(r!.assigned).toEqual({
      "deepcode-swift": "beam-contributor",
      "deepcode-spark": "fresh-free",
      "deepcode-nova": null,
      "deepcode-pulse": null,
      ...EXTRA_EMPTY,
    });
    expect((await slot("deepcode-spark")).route).toMatchObject({ upstreamModel: "fresh-free", enabled: true });
  });

  it("keeps the name the admin gave a slot, and tells clients about it", async () => {
    await h.gw.deps.db.update(catalogModels).set({ displayName: "DeepCode Comet" }).where(eq(catalogModels.id, "deepcode-swift"));
    await run({ data: [BEAM] });
    expect((await slot("deepcode-swift")).info).toMatchObject({ displayName: "DeepCode Comet", status: "active" });

    // The phone page reads names here: no key, our names and descriptions only.
    await h.gw.deps.catalog.reload();
    const res = await h.gw.app.request("/v1/public/model-names");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text).models).toContainEqual(expect.objectContaining({ id: "deepcode-swift", name: "DeepCode Comet", free: true }));
    expect(text).not.toMatch(/beam|iceman|upstream/i);
  });

  it("serves a model the admin added under its DeepCode name", async () => {
    const db = h.gw.deps.db;
    await db.insert(catalogModels).values({ id: "deepcode-titanium", displayName: "DeepCode Titanium", family: ADDED_MODEL_FAMILY }).onConflictDoNothing();
    await h.gw.deps.catalog.reload();
    expect(h.gw.deps.catalog.platformName("deepcode-titanium")).toBe("DeepCode Titanium");
    expect(h.gw.deps.catalog.platformName("some-upstream-model")).toBeUndefined();
    const res = await h.gw.app.request("/v1/public/model-names");
    expect(((await res.json()) as { models: Array<{ id: string }> }).models.map((m) => m.id)).toContain("deepcode-titanium");
  });

  it("an empty or failed list changes nothing", async () => {
    expect(await run({ data: [] })).toBeNull();
    expect(
      await syncFreeModels({ db: h.gw.deps.db, fetchJson: async () => { throw new Error("down"); }, log: h.gw.deps.logger, now: () => Date.now() }),
    ).toBeNull();
    expect((await slot("deepcode-swift")).route).toMatchObject({ upstreamModel: "beam-contributor", enabled: true });
  });
});
