import { and, asc, count, desc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { plans, subscriptions, upiPayments, usageLogs, users, type Database } from "@deepcode/db";

const DAY = 86_400_000;
const CHART_DAYS = 14;
const ENDING_WITHIN_DAYS = 7;

export interface AdminStats {
  /** Approved payments this month, by currency, in minor units. */
  income: { currency: string; minor: number }[];
  paying: number;
  newUsers: number;
  users: number;
  requests24h: number;
  /** Share of the last 24 h that failed at the provider, 0–100. */
  failedPct: number;
  days: { day: string; requests: number }[];
}

export async function adminStats(db: Database, now = new Date()): Promise<AdminStats> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const chartStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (CHART_DAYS - 1) * DAY);
  const [income, [paying], [people], [traffic], days] = await Promise.all([
    db
      .select({ currency: upiPayments.currency, minor: sql<number>`sum(${upiPayments.amountMinor})`.mapWith(Number) })
      .from(upiPayments)
      .where(and(eq(upiPayments.status, "approved"), gte(upiPayments.reviewedAt, monthStart)))
      .groupBy(upiPayments.currency),
    db
      .select({ n: count() })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(and(eq(subscriptions.status, "active"), gt(subscriptions.expiresAt, now), gt(plans.priceCents, 0))),
    db
      .select({ all: count(), fresh: sql<number>`count(*) filter (where ${gte(users.createdAt, new Date(now.getTime() - 7 * DAY))})`.mapWith(Number) })
      .from(users),
    db
      .select({ all: count(), failed: sql<number>`count(*) filter (where ${usageLogs.status} = 'upstream_error')`.mapWith(Number) })
      .from(usageLogs)
      .where(gt(usageLogs.createdAt, new Date(now.getTime() - DAY))),
    db
      .select({ day: sql<string>`to_char(${usageLogs.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, n: count() })
      .from(usageLogs)
      .where(gte(usageLogs.createdAt, chartStart))
      .groupBy(sql`1`),
  ]);
  const byDay = new Map(days.map((d) => [d.day, d.n]));
  return {
    income,
    paying: paying?.n ?? 0,
    newUsers: people?.fresh ?? 0,
    users: people?.all ?? 0,
    requests24h: traffic?.all ?? 0,
    failedPct: traffic?.all ? Math.round((traffic.failed / traffic.all) * 100) : 0,
    days: Array.from({ length: CHART_DAYS }, (_, i) => {
      const day = new Date(chartStart.getTime() + i * DAY).toISOString().slice(0, 10);
      return { day, requests: byDay.get(day) ?? 0 };
    }),
  };
}

export async function endingSoon(db: Database, now = new Date()) {
  return db
    .select({ userId: users.id, email: users.email, nameEn: plans.nameEn, nameAr: plans.nameAr, expiresAt: subscriptions.expiresAt })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(
      and(
        eq(subscriptions.status, "active"),
        gt(plans.priceCents, 0),
        gt(subscriptions.expiresAt, now),
        lt(subscriptions.expiresAt, new Date(now.getTime() + ENDING_WITHIN_DAYS * DAY)),
      ),
    )
    .orderBy(asc(subscriptions.expiresAt))
    .limit(8);
}

export const USER_FILTERS = ["all", "paying", "trial", "free", "suspended"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

/** Users with the plan that counts today: one that ended leaves them on Free. */
export async function listUsers(db: Database, input: { q: string; filter: UserFilter; limit?: number; now?: Date }) {
  const now = input.now ?? new Date();
  const q = input.q.trim().toLowerCase();
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
      planId: plans.id,
      planEn: plans.nameEn,
      planAr: plans.nameAr,
      priceCents: plans.priceCents,
      used: subscriptions.creditsUsed,
      limit: subscriptions.creditsLimit,
      expiresAt: subscriptions.expiresAt,
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(users)
    .leftJoin(
      subscriptions,
      and(eq(subscriptions.userId, users.id), inArray(subscriptions.status, ["trialing", "active", "past_due"]), gt(subscriptions.expiresAt, now)),
    )
    .leftJoin(plans, eq(plans.id, subscriptions.planId))
    .where(
      and(
        q ? sql`(position(${q} in lower(${users.email})) > 0 or position(${q} in lower(coalesce(${users.name}, ''))) > 0 or ${users.id}::text = ${q})` : undefined,
        input.filter === "paying" ? gt(plans.priceCents, 0) : undefined,
        input.filter === "trial" ? eq(plans.id, "trial") : undefined,
        input.filter === "free" ? sql`(${plans.id} is null or ${plans.id} = 'free')` : undefined,
        input.filter === "suspended" ? eq(users.status, "suspended") : undefined,
      ),
    )
    .orderBy(desc(users.createdAt))
    .limit(input.limit ?? 100);
  return { rows, total: rows[0]?.total ?? 0 };
}
