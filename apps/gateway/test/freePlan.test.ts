import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plans, subscriptions, users as accounts } from "@deepcode/db";
import { call, createTenant, startHarness, type Harness } from "./helpers/harness.js";

/**
 * Owner decision 2026-12-22: an account without a plan, or with a lapsed one, continues on the Free
 * plan, which has the free models only; a paid DeepCode name asks to subscribe.
 */
let h: Harness;
const users: string[] = [];

beforeAll(async () => {
  h = await startHarness();
});

afterAll(async () => {
  if (h) {
    if (users.length > 0) await h.gw.deps.db.delete(subscriptions).where(inArray(subscriptions.userId, users));
    await h.gw.deps.db.delete(plans).where(eq(plans.id, "free"));
  }
  await h?.close();
});

async function lapsedTenant() {
  const t = await createTenant(h, { subscription: { status: "active", expiresAt: new Date(Date.now() - 1_000) } });
  users.push(t.userId);
  const free = { id: "free", tier: "free" as const, nameEn: "Free", nameAr: "مجاني", priceCents: 0, creditsPerPeriod: 1_500_000, rpmLimit: 25, maxConcurrentStreams: 2, allowedModels: t.models };
  await h.gw.deps.db.insert(plans).values(free).onConflictDoUpdate({ target: plans.id, set: { allowedModels: t.models } });
  return t;
}

describe("Free plan for an account without a usable plan", () => {
  it("moves the account to Free and serves a model of that plan", async () => {
    const t = await lapsedTenant();
    const res = await call(h, t, "chat", { stream: false });
    expect(res.status).toBe(200);
    const rows = await h.gw.deps.db.select().from(subscriptions).where(eq(subscriptions.userId, t.userId));
    expect(rows.filter((r) => r.status === "active").map((r) => r.planId)).toEqual(["free"]);
  });

  it("keeps a plan canceled at the period end until that end, then moves to Free", async () => {
    const t = await lapsedTenant();
    const db = h.gw.deps.db;
    const set = (expiresAt: Date) =>
      db.update(subscriptions).set({ status: "canceled", cancelAtPeriodEnd: true, expiresAt }).where(eq(subscriptions.userId, t.userId));
    const planNow = async () => {
      await h.gw.deps.auth.invalidate({ userIds: [t.userId] });
      const res = await h.gw.app.request("/v1/subscription/status", { headers: { authorization: `Bearer ${t.apiKey}` } });
      return ((await res.json()) as { plan: { id: string } }).plan.id;
    };
    await set(new Date(Date.now() + 86_400_000));
    expect(await planNow()).toBe(t.planId);
    expect((await call(h, t, "chat", { stream: false })).status).toBe(200);
    await set(new Date(Date.now() - 1_000));
    expect(await planNow()).toBe("free");
  });

  it("asks a Free user who picks a paid DeepCode name to subscribe", async () => {
    const t = await lapsedTenant();
    const res = await call(h, t, "chat", { stream: false, model: "deepcode-flow" });
    expect(res.status).toBe(403);
    const body = JSON.stringify(await res.json());
    expect(body).toContain("model_not_allowed");
    expect(body).toContain("/dashboard/billing");
  });

  it("shows and serves a model an admin opened for one account, and only for that account", async () => {
    const chosen = await lapsedTenant();
    const other = await lapsedTenant();
    const db = h.gw.deps.db;
    // Free no longer includes the model; one account gets it from the admin.
    await db.update(plans).set({ allowedModels: [] }).where(eq(plans.id, "free"));
    await db.update(accounts).set({ extraModels: chosen.models }).where(eq(accounts.id, chosen.userId));
    const model = chosen.models[0]!;

    expect((await call(h, chosen, "chat", { stream: false, model })).status).toBe(200);
    expect((await call(h, other, "chat", { stream: false, model })).status).toBe(403);

    const listed = async (key: string) => {
      const res = await h.gw.app.request("/v1/subscription/status", { headers: { authorization: `Bearer ${key}` } });
      return ((await res.json()) as { plan: { id: string }; limits: { allowedModels: string[] } });
    };
    const mine = await listed(chosen.apiKey);
    expect(mine.plan.id).toBe("free");
    expect(mine.limits.allowedModels).toContain(model);
    expect((await listed(other.apiKey)).limits.allowedModels).not.toContain(model);
  });

  it("shows a premium customer's crown in the plan name, and only theirs", async () => {
    const vip = await lapsedTenant();
    const other = await lapsedTenant();
    await h.gw.deps.db.update(accounts).set({ isVip: true }).where(eq(accounts.id, vip.userId));
    const plan = async (key: string) => {
      const res = await h.gw.app.request("/v1/subscription/status", { headers: { authorization: `Bearer ${key}` } });
      return ((await res.json()) as { plan: { id: string; name: { en: string; ar: string } } }).plan;
    };
    expect(await plan(vip.apiKey)).toMatchObject({ id: "free", name: { ar: "👑 عميل مميز · مجاني", en: "👑 Premium · Free" } });
    expect((await plan(other.apiKey)).name).toEqual({ ar: "مجاني", en: "Free" });
  });
});
