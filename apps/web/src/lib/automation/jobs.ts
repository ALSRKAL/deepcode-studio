import { and, asc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { automations, plans, subscriptions, users, type Database } from "@deepcode/db";
import { listAttention } from "../attention";
import { expireStale } from "../billing/upi";
import { refreshRates } from "../exchangeRates";
import { pushToAdmins } from "../firebaseAdmin";
import { sendMail } from "../mail";
import { checkForNewModels } from "../newModels";
import { fetchGithubRelease } from "../releaseImport";
import { isNewerVersion, publishedVersion, publishGithubRelease, releaseRepo } from "../releasePublish";
import { siteUrl } from "../siteUrl";
import { phoneText } from "./phoneText";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REMIND_BEFORE_MS = 3 * DAY;
/** The mail provider's daily allowance is small; the next run takes the rest. */
const REMINDERS_PER_RUN = 50;

export interface JobDeps {
  now: Date;
  fetchImpl?: typeof fetch;
  mail?: typeof sendMail;
  push?: typeof pushToAdmins;
}
export type JobDetail = Record<string, unknown>;

interface Job {
  id: string;
  /** Null: a switch another job reads, never run on its own. */
  everyMs: number | null;
  /** Jobs that reach customers start off: the owner turns them on. */
  startsOn: boolean;
  run?: (db: Database, deps: JobDeps, previous: JobDetail) => Promise<JobDetail>;
}

async function isOn(db: Database, id: JobId): Promise<boolean> {
  const [row] = await db.select({ enabled: automations.enabled }).from(automations).where(eq(automations.id, id));
  return row?.enabled ?? JOBS.find((j) => j.id === id)!.startsOn;
}

async function remindEndingPlans(db: Database, deps: JobDeps): Promise<JobDetail> {
  const due = await db
    .select({ id: subscriptions.id, email: users.email, locale: users.locale, expiresAt: subscriptions.expiresAt })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(
      and(
        eq(subscriptions.status, "active"),
        eq(users.status, "active"),
        eq(users.emailVerified, true),
        gt(plans.priceCents, 0),
        gt(subscriptions.expiresAt, deps.now),
        lt(subscriptions.expiresAt, new Date(deps.now.getTime() + REMIND_BEFORE_MS)),
        or(isNull(subscriptions.remindedAt), lt(subscriptions.remindedAt, subscriptions.currentPeriodStart)),
      ),
    )
    .orderBy(asc(subscriptions.expiresAt))
    .limit(REMINDERS_PER_RUN);
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    // Marked before sending: a crash must not send the same email twice.
    await db.update(subscriptions).set({ remindedAt: deps.now }).where(eq(subscriptions.id, row.id));
    const locale = row.locale === "en" ? "en" : "ar";
    try {
      await (deps.mail ?? sendMail)({
        to: row.email,
        locale,
        subjectKey: "planEnding",
        bodyKey: "planEnding",
        url: `${siteUrl()}/${locale}/dashboard/billing`,
        date: row.expiresAt.toISOString().slice(0, 10),
      });
      sent += 1;
    } catch {
      failed += 1;
      await db.update(subscriptions).set({ remindedAt: null }).where(eq(subscriptions.id, row.id));
    }
  }
  if (failed > 0 && sent === 0) throw new Error("mail_failed");
  return { sent };
}

export const JOBS = [
  {
    id: "models",
    everyMs: HOUR,
    startsOn: true,
    run: async (db) => ({ added: await checkForNewModels(db, { force: true, strict: true }) }),
  },
  {
    id: "rates",
    everyMs: 12 * HOUR,
    startsOn: true,
    run: async (db) => {
      await refreshRates(db);
      return {};
    },
  },
  { id: "payments", everyMs: 30 * MINUTE, startsOn: true, run: async (db, { now }) => ({ closed: await expireStale(db, now) }) },
  {
    id: "releases",
    everyMs: HOUR,
    startsOn: true,
    run: async (db, { fetchImpl }) => {
      const { tag } = await fetchGithubRelease(releaseRepo(), null, fetchImpl);
      if (!isNewerVersion(tag, await publishedVersion(db)) || !(await isOn(db, "release_publish"))) return { tag };
      await publishGithubRelease(db, { tag, channel: "stable", fetchImpl });
      return { tag, published: true };
    },
  },
  { id: "release_publish", everyMs: null, startsOn: false },
  { id: "reminders", everyMs: 6 * HOUR, startsOn: false, run: remindEndingPlans },
  {
    id: "alerts",
    everyMs: 10 * MINUTE,
    startsOn: true,
    run: async (db, deps, previous) => {
      // A submitted payment already rings the phone at once (billing/upi.ts).
      const items = (await listAttention(db, deps.now)).filter((i) => i.kind !== "payments");
      const told = new Set(Array.isArray(previous.told) ? (previous.told as string[]) : []);
      let sent = 0;
      for (const item of items) {
        if (told.has(item.key)) continue;
        const ok = await (deps.push ?? pushToAdmins)({ ...phoneText(item), data: { type: "deepcode_alert", project: "deepcode", kind: item.kind } });
        if (!ok) continue;
        told.add(item.key);
        sent += 1;
      }
      // Forget what is solved, so the same problem rings again if it returns.
      return { sent, told: items.map((i) => i.key).filter((k) => told.has(k)) };
    },
  },
] as const satisfies readonly Job[];

export type JobId = (typeof JOBS)[number]["id"];
export const isJobId = (id: string): id is JobId => JOBS.some((j) => j.id === id);
export type { Job };
