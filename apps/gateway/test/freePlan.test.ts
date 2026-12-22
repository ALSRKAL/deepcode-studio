import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plans, subscriptions } from "@deepcode/db";
import { call, createTenant, startHarness, type Harness } from "./helpers/harness.js";

/**
 * Owner decision 2026-12-22: an ended trial or a lapsed plan continues on the Free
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

describe("Free plan after a trial or a lapsed plan", () => {
  it("moves the account to Free and serves a model of that plan", async () => {
    const t = await lapsedTenant();
    const res = await call(h, t, "chat", { stream: false });
    expect(res.status).toBe(200);
    const rows = await h.gw.deps.db.select().from(subscriptions).where(eq(subscriptions.userId, t.userId));
    expect(rows.filter((r) => r.status === "active").map((r) => r.planId)).toEqual(["free"]);
  });

  it("asks a Free user who picks a paid DeepCode name to subscribe", async () => {
    const t = await lapsedTenant();
    const res = await call(h, t, "chat", { stream: false, model: "deepcode-flow" });
    expect(res.status).toBe(403);
    const body = JSON.stringify(await res.json());
    expect(body).toContain("model_not_allowed");
    expect(body).toContain("/dashboard/billing");
  });
});
