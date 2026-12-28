import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plans, subscriptions, users } from "@deepcode/db";
import { auth } from "@/lib/auth";
import { bannerOf, getSubscriptionStatus } from "@/lib/queries";
import { seedWorld } from "./helpers/world";

/** Owner decision 2026-12-28: no 24-hour trial; an account without a paid plan is on Free. */
describe("Free plan instead of a trial", () => {
  let w: Awaited<ReturnType<typeof seedWorld>>;
  const free = { tier: "free" as const, nameEn: "Free", nameAr: "مجاني", priceCents: 0, creditsPerPeriod: 1_500_000, rpmLimit: 25, maxConcurrentStreams: 2, allowedModels: ["deepcode-swift"] };
  beforeAll(async () => {
    w = await seedWorld();
    await w.handle.db.insert(plans).values({ id: "free", ...free }).onConflictDoNothing();
  });
  afterAll(async () => {
    await w.handle.close();
  });
  const rowsOf = (userId: string) => w.handle.db.select().from(subscriptions).where(eq(subscriptions.userId, userId));

  it("a new account starts on Free, with nothing to warn about", async () => {
    const email = `free-${randomUUID().slice(0, 8)}@test.local`;
    await auth.api.signUpEmail({ body: { name: "Free", email, password: "correct horse battery" } });
    const [user] = await w.handle.db.select().from(users).where(eq(users.email, email));
    expect((await rowsOf(user!.id)).map((r) => [r.planId, r.status])).toEqual([["free", "active"]]);
    expect(bannerOf(await getSubscriptionStatus(user!.id))).toBe("none");
  });

  it("a canceled plan shows until the end of the paid period, then Free", async () => {
    const set = (expiresAt: Date) =>
      w.handle.db.update(subscriptions).set({ status: "canceled", cancelAtPeriodEnd: true, expiresAt }).where(eq(subscriptions.id, w.sub.id));
    await set(new Date(Date.now() + 10 * 86_400_000));
    expect((await getSubscriptionStatus(w.user.id))?.plan.id).toBe(w.plan.id);
    await set(new Date(Date.now() - 1_000));
    expect((await getSubscriptionStatus(w.user.id))?.plan.id).toBe("free");
  });

  it("the migration moves old trial rows to Free and deletes the trial plan", async () => {
    const db = w.handle.db;
    const file = readFileSync(new URL("../../../packages/db/migrations/0018_no_trial.sql", import.meta.url), "utf8");
    const other = await seedWorld();
    await db.insert(plans).values({ id: "trial", ...free, nameEn: "Free trial" });
    await db.update(subscriptions).set({ planId: "trial", status: "trialing" }).where(eq(subscriptions.id, other.sub.id));
    for (const statement of file.split("--> statement-breakpoint")) await db.execute(sql.raw(statement));
    expect((await rowsOf(other.user.id)).map((r) => [r.planId, r.status])).toEqual([["free", "active"]]);
    expect(await db.select().from(plans).where(eq(plans.id, "trial"))).toEqual([]);
    await other.handle.close();
  });
});
