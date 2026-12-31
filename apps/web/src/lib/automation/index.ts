import { and, eq, isNull, lte, or } from "drizzle-orm";
import { automations, type Database } from "@deepcode/db";
import { JOBS, type Job, type JobDeps, type JobDetail, type JobId } from "./jobs";

export { isJobId, JOBS, type JobId } from "./jobs";

export interface JobState {
  id: JobId;
  enabled: boolean;
  runs: boolean;
  lastRunAt: Date | null;
  ok: boolean | null;
  detail: JobDetail;
}

async function ensureRows(db: Database): Promise<void> {
  await db
    .insert(automations)
    .values(JOBS.map((j) => ({ id: j.id, enabled: j.startsOn })))
    .onConflictDoNothing();
}

export async function listJobs(db: Database): Promise<JobState[]> {
  const rows = new Map((await db.select().from(automations)).map((r) => [r.id, r]));
  return JOBS.map((j) => {
    const row = rows.get(j.id);
    return {
      id: j.id,
      enabled: row?.enabled ?? j.startsOn,
      runs: j.everyMs !== null,
      lastRunAt: row?.lastRunAt ?? null,
      ok: row?.ok ?? null,
      detail: row?.detail ?? {},
    };
  });
}

export async function setJobEnabled(db: Database, id: JobId, enabled: boolean): Promise<void> {
  await db
    .insert(automations)
    .values({ id, enabled })
    // A switched-off job is no longer a failure to look at.
    .onConflictDoUpdate({ target: automations.id, set: { enabled, ok: null, updatedAt: new Date() } });
}

/** Runs one job now if it is on and `force` or its time has come. Null: nothing ran. */
export async function runJob(db: Database, id: JobId, deps: Partial<JobDeps> & { force?: boolean } = {}): Promise<boolean | null> {
  const job: Job = JOBS.find((j) => j.id === id)!;
  if (!job.run || job.everyMs === null) return null;
  await ensureRows(db);
  const now = deps.now ?? new Date();
  const [before] = await db.select().from(automations).where(eq(automations.id, id));
  // Moving last_run_at is the claim: of two servers, only one update matches.
  // "Run now" is the owner's own press and needs no claim.
  const due = deps.force
    ? undefined
    : and(eq(automations.enabled, true), or(isNull(automations.lastRunAt), lte(automations.lastRunAt, new Date(now.getTime() - job.everyMs))));
  const claimed = await db.update(automations).set({ lastRunAt: now, updatedAt: now }).where(and(eq(automations.id, id), due)).returning({ id: automations.id });
  if (claimed.length === 0) return null;
  const previous = before!.detail ?? {};
  try {
    const detail = await job.run(db, { ...deps, now }, previous);
    await db.update(automations).set({ ok: true, detail }).where(eq(automations.id, id));
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 200) : "error";
    console.warn(`[jobs] ${id} failed: ${message}`);
    // Keep what the last good run found; the next run needs it.
    await db.update(automations).set({ ok: false, detail: { ...previous, error: message } }).where(eq(automations.id, id));
    return false;
  }
}

export async function runDueJobs(db: Database, deps: Partial<JobDeps> = {}): Promise<JobId[]> {
  const ran: JobId[] = [];
  // One after the other: alerts comes last and reports what the others just found.
  for (const job of JOBS) if ((await runJob(db, job.id, deps)) !== null) ran.push(job.id);
  return ran;
}
