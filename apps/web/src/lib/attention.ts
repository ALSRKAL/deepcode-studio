import { and, asc, count, eq, gt, isNotNull, sql } from "drizzle-orm";
import { automations, priceRegions, upiPayments, upstreamPoolKeys, upstreamProviders, usageLogs, type Database } from "@deepcode/db";
import { listNewModels, listPlatformModels } from "./platformModels";
import { isNewerVersion, publishedVersion } from "./releasePublish";

/** What waits for the owner. `urgent`: customers are affected now. `todo`: a decision only they can make. */
export interface Attention {
  kind: "noKey" | "quotaLow" | "errors" | "modelGone" | "payments" | "release" | "newModels" | "rates" | "jobFailed";
  level: "urgent" | "todo";
  href: string;
  /** Values the sentence shows. */
  values: Record<string, string | number>;
  /** Changes when it is a new thing, so the phone is told once about each. */
  key: string;
}

const LOW_QUOTA_PCT = 10;
const ERROR_WINDOW_MIN = 60;
const MIN_REQUESTS = 20;
const ERROR_SHARE = 0.2;

export async function listAttention(db: Database, now = new Date()): Promise<Attention[]> {
  const since = new Date(now.getTime() - ERROR_WINDOW_MIN * 60_000);
  const [keys, waiting, [traffic], platform, fresh, jobs, live, stuck] = await Promise.all([
    db
      .select({ status: upstreamPoolKeys.status, pct: upstreamPoolKeys.quotaRemainingPct })
      .from(upstreamPoolKeys)
      .innerJoin(upstreamProviders, eq(upstreamProviders.id, upstreamPoolKeys.providerId))
      .where(eq(upstreamProviders.enabled, true)),
    db.select({ id: upiPayments.id }).from(upiPayments).where(eq(upiPayments.status, "submitted")).orderBy(asc(upiPayments.submittedAt)),
    db
      .select({ all: count(), failed: sql<number>`count(*) filter (where ${usageLogs.status} = 'upstream_error')`.mapWith(Number) })
      .from(usageLogs)
      .where(gt(usageLogs.createdAt, since)),
    listPlatformModels(db),
    listNewModels(db),
    db.select().from(automations),
    publishedVersion(db),
    db.select({ id: priceRegions.id }).from(priceRegions).where(and(eq(priceRegions.enabled, true), eq(priceRegions.autoRate, true), isNotNull(priceRegions.rateError))),
  ]);
  const out: Attention[] = [];
  const usable = keys.filter((k) => k.status === "active");
  if (usable.length === 0) out.push({ kind: "noKey", level: "urgent", href: "/admin/providers", values: {}, key: "noKey" });
  else if (usable.every((k) => k.pct !== null && k.pct < LOW_QUOTA_PCT)) {
    out.push({ kind: "quotaLow", level: "urgent", href: "/admin/providers", values: { pct: Math.max(...usable.map((k) => k.pct!)) }, key: "quotaLow" });
  }
  if (traffic && traffic.all >= MIN_REQUESTS && traffic.failed / traffic.all >= ERROR_SHARE) {
    out.push({ kind: "errors", level: "urgent", href: "/admin/providers", values: { pct: Math.round((traffic.failed / traffic.all) * 100) }, key: "errors" });
  }
  const gone = platform.filter((m) => m.upstreamRemoved && m.kind === "tier").map((m) => m.displayName);
  if (gone.length > 0) out.push({ kind: "modelGone", level: "urgent", href: "/admin/models", values: { names: gone.join("، ") }, key: `modelGone:${gone.join()}` });
  if (waiting.length > 0) out.push({ kind: "payments", level: "todo", href: "/admin/payments", values: { count: waiting.length }, key: `payments:${waiting.at(-1)!.id}` });
  const tag = jobs.find((j) => j.id === "releases")?.detail?.tag;
  if (typeof tag === "string" && isNewerVersion(tag, live)) out.push({ kind: "release", level: "todo", href: "/admin/releases", values: { tag }, key: `release:${tag}` });
  if (fresh.length > 0) out.push({ kind: "newModels", level: "todo", href: "/admin/models", values: { count: fresh.length }, key: `newModels:${fresh.map((m) => m.id).sort().join()}` });
  if (stuck.length > 0) out.push({ kind: "rates", level: "todo", href: "/admin/plans#countries", values: { count: stuck.length }, key: `rates:${stuck.map((r) => r.id).sort().join()}` });
  for (const job of jobs) {
    if (job.enabled && job.ok === false) out.push({ kind: "jobFailed", level: "todo", href: "/admin#jobs", values: { job: job.id }, key: `jobFailed:${job.id}` });
  }
  return out;
}

/** Counts for the side navigation; cheap enough for every admin page. */
export async function navCounts(db: Database): Promise<{ payments: number; models: number }> {
  const [[p], fresh] = await Promise.all([
    db.select({ n: count() }).from(upiPayments).where(eq(upiPayments.status, "submitted")),
    listNewModels(db),
  ]);
  return { payments: p?.n ?? 0, models: fresh.length };
}
