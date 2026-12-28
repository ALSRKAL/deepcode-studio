import { desc, eq, sql } from "drizzle-orm";
import { plans, subscriptions } from "./schema/core.js";
import type { Database } from "./index.js";

/** The permanent plan every account has when it has no paid one. */
export const FREE_PLAN_ID = "free";
const FREE_PERIOD_MS = 30 * 86_400_000;
const LIVE_SUB = sql`(${subscriptions.status} in ('trialing', 'active', 'past_due'))`;

export type SubscriptionRow = { s: typeof subscriptions.$inferSelect; p: typeof plans.$inferSelect };

/**
 * A row that may still be used now: past_due keeps its grace window, and a plan the
 * customer canceled stays theirs until the end of the period they paid for.
 */
export function usableNow({ s, p }: SubscriptionRow, now: number): boolean {
  if (s.status === "past_due") return now < s.expiresAt.getTime() + p.pastDueGraceHours * 3_600_000;
  if (s.status === "trialing" || s.status === "active") return now < s.expiresAt.getTime();
  if (s.status === "canceled" && s.cancelAtPeriodEnd) return now < s.expiresAt.getTime();
  return false;
}

/** Live subscription first (trialing/active/past_due), else the most recent one. */
export async function latestSubscription(db: Database, userId: string): Promise<SubscriptionRow | undefined> {
  const [sub] = await db
    .select({ s: subscriptions, p: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(eq(subscriptions.userId, userId))
    .orderBy(desc(LIVE_SUB), desc(subscriptions.createdAt))
    .limit(1);
  return sub;
}

/**
 * Free plan for accounts with no usable subscription (owner decision 2026-11-23). Since
 * 2026-12-28 there is no 24-hour trial: a new account starts here. The free models cost
 * nothing, so the plan has no end; its 30-day period is renewed on demand. The unique
 * live-subscription index makes concurrent first requests collapse to one row.
 */
export async function ensureFreeSubscription(db: Database, userId: string, now = Date.now()): Promise<SubscriptionRow | undefined> {
  const [plan] = await db.select().from(plans).where(eq(plans.id, FREE_PLAN_ID)).limit(1);
  if (!plan) return undefined;
  // An expired row usually keeps its old status (no expiry job), and the unique
  // live-subscription index would block the new Free row. Retire it first.
  await db.execute(sql`
    update subscriptions s set status = 'expired', updated_at = now()
    from plans p
    where s.plan_id = p.id and s.user_id = ${userId}
      and (
        (s.status in ('trialing', 'active') and s.expires_at <= to_timestamp(${now}::double precision / 1000))
        or (s.status = 'past_due'
            and s.expires_at + make_interval(hours => p.past_due_grace_hours)
                <= to_timestamp(${now}::double precision / 1000))
      )
  `);
  await db
    .insert(subscriptions)
    .values({
      userId,
      planId: plan.id,
      status: "active",
      currentPeriodStart: new Date(now),
      expiresAt: new Date(now + FREE_PERIOD_MS),
      creditsLimit: plan.creditsPerPeriod,
      billingProvider: "manual",
      providerSubscriptionId: `free-${userId.slice(0, 8)}`,
    })
    .onConflictDoNothing();
  return latestSubscription(db, userId);
}
