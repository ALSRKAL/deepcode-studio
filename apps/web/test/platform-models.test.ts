import { and, eq, inArray, ne } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plans, OPENCODE_GO_PROVIDER, auditLogs, catalogModels, modelRoutes, upstreamProviders } from "@deepcode/db";
import { listModelsForAdmin, setModelPlans } from "@/lib/modelAdmin";
import { syncProviderModels } from "@/lib/modelCatalog/sync";
import {
  addPlatformModel,
  countOfferedModels,
  dismissNewModels,
  listNewModels,
  listPlatformModels,
  listUpstreamChoices,
  offerFreeModelsInEveryPlan,
  replaceBehind,
  savePlatformModel,
} from "@/lib/platformModels";
import { checkForNewModels } from "@/lib/newModels";
import { seedWorld } from "./helpers/world.js";

const GO = JSON.parse(readFileSync(new URL("./fixtures/opencode-go-models.json", import.meta.url), "utf8")) as unknown;

/** Renaming DeepCode models and swapping the real model behind them (owner request 2026-12-22). */
describe("platform model administration", () => {
  let world: Awaited<ReturnType<typeof seedWorld>>;
  const actor = { id: "", ip: "127.0.0.1" };
  const db = () => world.handle.db;
  const behind = async (id: string) => (await listPlatformModels(db())).find((m) => m.id === id)!;
  const price = async (id: string) => (await listModelsForAdmin(db(), { status: "all" })).find((m) => m.id === id)!.price;

  beforeAll(async () => {
    world = await seedWorld();
    actor.id = world.user.id;
    await db().insert(upstreamProviders).values(OPENCODE_GO_PROVIDER).onConflictDoUpdate({ target: upstreamProviders.id, set: OPENCODE_GO_PROVIDER });
    await syncProviderModels(db(), "opencode-go", { fetchJson: async () => GO });
    for (const [id, name] of [["deepcode-max", "DeepCode Max"], ["deepcode-swift", "DeepCode Swift"]] as const) {
      // The suites share one database: start from a known row and route.
      await db().insert(catalogModels).values({ id, displayName: name }).onConflictDoUpdate({ target: catalogModels.id, set: { displayName: name, status: "active" } });
      await db().delete(modelRoutes).where(eq(modelRoutes.model, id));
      await db()
        .insert(modelRoutes)
        .values({ model: id, providerId: "opencode-go", apiType: "openai-chat-completions", upstreamModel: "start-model" });
    }
  });
  afterAll(async () => {
    await world.handle.close();
  });

  it("offers only real, private, chat-format models as replacements", async () => {
    const choices = await listUpstreamChoices(db());
    const ids = choices.map((c) => c.id);
    expect(ids).toContain("glm-5.3-flash");
    expect(ids).not.toContain("deepcode-max");
    expect(ids).not.toContain("iceman-contributor-free"); // trains on prompts
    for (const c of choices) expect(c.price).toBeDefined();
  });

  it("free names reach every plan by themselves; paid ones only where the admin puts them", async () => {
    const allowed = async () => (await db().select().from(plans).where(eq(plans.id, world.plan.id)))[0]!;
    expect((await allowed()).allowedModels).toEqual(["m-a"]);
    expect(await offerFreeModelsInEveryPlan(db())).toContain(world.plan.id);
    const after = await allowed();
    expect(after.allowedModels).toContain("deepcode-swift");
    expect(after.allowedModels).toContain("deepcode-echo");
    expect(after.allowedModels).not.toContain("deepcode-max");
    expect(after.allowedModels).not.toContain("glm-5.3-flash");
    expect(await offerFreeModelsInEveryPlan(db())).toEqual([]);
    // Prices pages count what is on, not the empty free names.
    const counted = (await countOfferedModels(db(), [after]))[after.id]!;
    expect(counted).toBeGreaterThanOrEqual(1);
    expect(counted).toBeLessThan(after.allowedModels.length);
    // The admin cannot take a free name out of one plan by accident.
    expect(await setModelPlans(db(), actor, { id: "deepcode-swift", planIds: [] })).toEqual({ ok: false, code: "automatic" });
  });

  it("believes OpenCode about training on prompts, on the hourly check too", async () => {
    const list = structuredClone(GO) as { data: Array<{ id: string; go?: unknown }> };
    list.data.find((m) => m.id === "glm-5.3-flash")!.go = { training: true };
    await checkForNewModels(db(), { fetchJson: async () => list, force: true, onChange: async () => {} });
    expect((await listUpstreamChoices(db())).map((c) => c.id)).not.toContain("glm-5.3-flash");
    await checkForNewModels(db(), { fetchJson: async () => GO, force: true, onChange: async () => {} });
    expect((await listUpstreamChoices(db())).map((c) => c.id)).toContain("glm-5.3-flash");
  });

  it("renames without touching the model behind the name", async () => {
    const r = await savePlatformModel(db(), actor, { id: "deepcode-max", displayName: "DeepCode Titan", description: "Deep work", source: "" });
    expect(r).toEqual({ ok: true, swapped: false });
    expect(await behind("deepcode-max")).toMatchObject({ displayName: "DeepCode Titan", description: "Deep work", current: { upstreamModel: "start-model" } });
  });

  it("swaps the model behind a name and takes its price and facts", async () => {
    const source = (await listUpstreamChoices(db())).find((c) => c.id === "glm-5.3-flash")!;
    const r = await savePlatformModel(db(), actor, { id: "deepcode-max", displayName: "DeepCode Titan", description: "", source: source.id });
    expect(r).toEqual({ ok: true, swapped: true });
    expect((await behind("deepcode-max")).current).toEqual({ providerId: source.providerId, upstreamModel: source.upstreamModel });
    expect(await price("deepcode-max")).toEqual(source.price);
    const [row] = await db().select().from(catalogModels).where(eq(catalogModels.id, "deepcode-max"));
    expect(row!.contextWindow).toBe(source.contextWindow);
    const enabled = await db().select().from(modelRoutes).where(and(eq(modelRoutes.model, "deepcode-max"), eq(modelRoutes.enabled, true)));
    expect(enabled).toHaveLength(1);
    const logged = await db().select().from(auditLogs).where(eq(auditLogs.action, "model.platform"));
    expect(logged.length).toBeGreaterThanOrEqual(2);

    // Choosing the same model again is not a swap.
    expect(await savePlatformModel(db(), actor, { id: "deepcode-max", displayName: "DeepCode Titan", description: "", source: source.id })).toEqual({
      ok: true,
      swapped: false,
    });
  });

  it("refuses swaps that would break the menu", async () => {
    const form = { displayName: "X", description: "", id: "deepcode-max" };
    expect(await savePlatformModel(db(), actor, { ...form, source: "iceman-contributor-free" })).toEqual({ ok: false, code: "unavailable_source" });
    expect(await savePlatformModel(db(), actor, { ...form, id: "deepcode-swift", source: "glm-5.3-flash" })).toEqual({ ok: false, code: "automatic" });
    expect(await savePlatformModel(db(), actor, { ...form, id: "glm-5.3-flash", source: "" })).toEqual({ ok: false, code: "not_found" });
    expect(await savePlatformModel(db(), actor, { ...form, displayName: "  ", source: "" })).toEqual({ ok: false, code: "invalid_input" });
    expect((await behind("deepcode-max")).displayName).toBe("DeepCode Titan");
  });
});

/** New models: a reminder, then "add under a name" or "replace" (owner request 2026-12-22). */
describe("new models", () => {
  let world: Awaited<ReturnType<typeof seedWorld>>;
  let others: string[] = [];
  const actor = { id: "", ip: "127.0.0.1" };
  const db = () => world.handle.db;
  const data = (GO as { data: Array<Record<string, unknown>> }).data;
  const template = data.find((m) => m.id === "glm-5.3-flash")!;
  const list = { data: [...data, { ...template, id: "brand-new-9", name: "Brand New 9" }, { ...template, id: "brand-new-10", name: "Brand New 10" }] };
  const fetchJson = async () => list;

  beforeAll(async () => {
    world = await seedWorld();
    actor.id = world.user.id;
    await db().insert(upstreamProviders).values(OPENCODE_GO_PROVIDER).onConflictDoUpdate({ target: upstreamProviders.id, set: OPENCODE_GO_PROVIDER });
    await syncProviderModels(db(), "opencode-go", { fetchJson: async () => GO });
    await dismissNewModels(db(), actor);
    // Only this provider answers the check; the suites share one database, so restore after.
    others = (await db().select().from(upstreamProviders)).filter((p) => p.id !== "opencode-go" && p.enabled).map((p) => p.id);
    await db().update(upstreamProviders).set({ enabled: false }).where(ne(upstreamProviders.id, "opencode-go"));
  });
  afterAll(async () => {
    if (others.length > 0) await db().update(upstreamProviders).set({ enabled: true }).where(inArray(upstreamProviders.id, others));
    await world.handle.close();
  });

  it("notices what a provider added without changing anything else", async () => {
    const [before] = await db().select().from(catalogModels).where(eq(catalogModels.id, "glm-5.3-flash"));
    expect(await checkForNewModels(db(), { fetchJson, force: true })).toBe(2);
    expect((await listNewModels(db())).map((m) => m.id).sort()).toEqual(["brand-new-10", "brand-new-9"]);
    const [after] = await db().select().from(catalogModels).where(eq(catalogModels.id, "glm-5.3-flash"));
    expect(after!.updatedAt).toEqual(before!.updatedAt);
    // An empty list removes nothing.
    await checkForNewModels(db(), { fetchJson: async () => ({ data: [] }), force: true });
    const [kept] = await db().select().from(modelRoutes).where(and(eq(modelRoutes.model, "glm-5.3-flash"), eq(modelRoutes.providerId, "opencode-go")));
    expect(kept!.enabled).toBe(true);
    // Asked again within the hour, it does not go to the network.
    expect(await checkForNewModels(db(), { fetchJson: async () => Promise.reject(new Error("must not run")) })).toBe(0);
  });

  it("removes from the plans what the provider dropped, and nothing else", async () => {
    const plan = async () => (await db().select().from(plans).where(eq(plans.id, world.plan.id)))[0]!.allowedModels;
    const route = async (model: string) =>
      (await db().select().from(modelRoutes).where(and(eq(modelRoutes.model, model), eq(modelRoutes.providerId, "opencode-go"))))[0]!;
    await db()
      .insert(modelRoutes)
      .values({ model: "deepcode-max", providerId: "opencode-go", apiType: "openai-chat-completions", upstreamModel: "hy3", priority: 0, enabled: true })
      .onConflictDoUpdate({ target: [modelRoutes.model, modelRoutes.providerId], set: { upstreamModel: "hy3", enabled: true } });
    const before = await plan();
    await db().update(plans).set({ allowedModels: [...before, "hy3", "deepcode-max"] }).where(eq(plans.id, world.plan.id));
    const without = { data: list.data.filter((m) => m.id !== "hy3") };
    let reloads = 0;
    const check = (fetch: () => Promise<unknown>, at: number) =>
      checkForNewModels(db(), { fetchJson: fetch, force: true, now: at, onChange: async () => void (reloads += 1) });

    // Just seen: one missing answer is not enough.
    await check(fetchJson, Date.now());
    await check(async () => without, Date.now());
    expect(await plan()).toContain("hy3");

    await check(async () => without, Date.now() + 4 * 60 * 60_000);
    expect(await plan()).not.toContain("hy3");
    expect(await plan()).toContain("deepcode-max");
    expect((await route("hy3")).enabled).toBe(false);
    expect((await route("deepcode-max")).enabled).toBe(true);
    expect(reloads).toBe(1);
    expect((await listPlatformModels(db())).find((m) => m.id === "deepcode-max")!.upstreamRemoved).toBe(true);

    // It comes back: offered again only after the admin decides.
    await check(fetchJson, Date.now() + 5 * 60 * 60_000);
    expect((await listNewModels(db())).map((m) => m.id)).toContain("hy3");
    expect(await plan()).not.toContain("hy3");

    // A list cut to a fraction removes nothing.
    await check(async () => ({ data: [template] }), Date.now() + 24 * 60 * 60_000);
    expect((await route("glm-5.3-flash")).enabled).toBe(true);
    expect((await route("brand-new-10")).enabled).toBe(true);

    await db().update(plans).set({ allowedModels: before }).where(eq(plans.id, world.plan.id));
    await db().delete(modelRoutes).where(and(eq(modelRoutes.model, "deepcode-max"), eq(modelRoutes.providerId, "opencode-go")));
    await dismissNewModels(db(), actor);
    await db().update(catalogModels).set({ note: "New model: not offered to users yet" }).where(inArray(catalogModels.id, ["brand-new-9", "brand-new-10"]));
  });

  it("offers one under a DeepCode name in the chosen plans", async () => {
    const r = await addPlatformModel(db(), actor, { source: "brand-new-9", displayName: "DeepCode Titanium", description: "Newest", planIds: [world.plan.id] });
    expect(r).toEqual({ ok: true, id: "deepcode-titanium" });
    const row = (await listPlatformModels(db())).find((m) => m.id === "deepcode-titanium")!;
    expect(row).toMatchObject({ kind: "tier", displayName: "DeepCode Titanium", current: { upstreamModel: "brand-new-9" }, planIds: [world.plan.id] });
    expect((await listNewModels(db())).map((m) => m.id)).toEqual(["brand-new-10"]);
    expect((await listUpstreamChoices(db())).map((c) => c.id)).not.toContain("deepcode-titanium");
    expect(await addPlatformModel(db(), actor, { source: "brand-new-10", displayName: "deepcode titanium", description: "", planIds: [] })).toEqual({
      ok: false,
      code: "name_taken",
    });
  });

  it("or puts it behind an existing name, or ignores it", async () => {
    expect(await replaceBehind(db(), actor, { id: "deepcode-titanium", source: "brand-new-10" })).toEqual({ ok: true, swapped: true });
    expect((await listPlatformModels(db())).find((m) => m.id === "deepcode-titanium")).toMatchObject({
      displayName: "DeepCode Titanium",
      current: { upstreamModel: "brand-new-10" },
    });
    expect(await listNewModels(db())).toEqual([]);
    expect(await dismissNewModels(db(), actor)).toEqual({ ok: true, count: 0 });
  });
});
