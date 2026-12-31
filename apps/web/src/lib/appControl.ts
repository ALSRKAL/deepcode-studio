import { and, count, desc, eq, gt, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import { appControl, appNotices, lightUpdates, plans, type Database } from "@deepcode/db";
import { AGENT_NOTE_MAX, REMOTE_FEATURE_IDS, type ClientControlResponse } from "@deepcode/shared";
import { z } from "zod";
import { audit } from "./audit";
import { invalidateGateway } from "./gateway";
import { givePlan, type AdminOutcome } from "./adminActions";

/**
 * Remote control of the installed app: what is off, announcements, the agent's extra text and
 * light updates (apps/desktop/docs/specs/remote-control-and-light-updates.md).
 */

type Admin = { id: string; ip?: string };
type LightUpdate = typeof lightUpdates.$inferSelect;

export const MAX_NOTICES = 5;
export const LIGHT_SHARES = [10, 25, 50, 100] as const;

export async function readControl(db: Database) {
  const [row] = await db.select().from(appControl).where(eq(appControl.id, 1));
  return row ?? { id: 1, disabled: [], agentNote: "", testers: [], updatedAt: new Date(0) };
}

const stillShown = (now: Date) => and(isNull(appNotices.stoppedAt), or(isNull(appNotices.endsAt), gt(appNotices.endsAt, now)));

/** Announcements for everyone and messages for one customer; `answerFor` picks who sees which. */
export async function shownNotices(db: Database, now = new Date()) {
  return db.select().from(appNotices).where(stillShown(now)).orderBy(desc(appNotices.createdAt)).limit(200);
}

/** The app shows one at a time, newest first: a customer's own message goes before the public ones. */
export function noticesFor<T extends { userId: string | null }>(notices: T[], userId: string | null): T[] {
  const own = userId === null ? [] : notices.filter((n) => n.userId === userId);
  return [...own, ...notices.filter((n) => n.userId === null)].slice(0, MAX_NOTICES);
}

/** The newest update this app may run: testers see both steps, everyone else only their share. */
export function chooseLightUpdate(updates: LightUpdate[], who: { bucket: number | null; tester: boolean }): LightUpdate | null {
  const allowed = updates.filter(
    (u) =>
      (who.tester && (u.status === "testers" || u.status === "live")) ||
      (u.status === "live" && who.bucket !== null && who.bucket < u.percent),
  );
  return allowed.sort((a, b) => b.sequence - a.sequence)[0] ?? null;
}

export interface ControlSnapshot {
  control: Awaited<ReturnType<typeof readControl>>;
  notices: Awaited<ReturnType<typeof shownNotices>>;
  updates: LightUpdate[];
}

export async function readSnapshot(db: Database, now = new Date()): Promise<ControlSnapshot> {
  const [control, notices, updates] = await Promise.all([
    readControl(db),
    shownNotices(db, now),
    db.select().from(lightUpdates).orderBy(desc(lightUpdates.sequence)).limit(200),
  ]);
  return { control, notices, updates };
}

export function answerFor(
  snapshot: ControlSnapshot,
  app: { version: string | null; bucket: number | null; email: string | null; userId?: string | null; gifts?: boolean },
): ClientControlResponse {
  const mine = snapshot.updates.filter((u) => u.baseVersion === app.version);
  const tester = app.email !== null && snapshot.control.testers.includes(app.email.toLowerCase());
  const live = chooseLightUpdate(mine, { bucket: app.bucket, tester });
  // An app that cannot show Claim would show the gift as plain news and let the customer close it.
  const readable = snapshot.notices.filter((n) => n.giftPlanId === null || app.gifts === true);
  return {
    disabled: snapshot.control.disabled,
    agentNote: snapshot.control.agentNote,
    notices: noticesFor(readable, app.userId ?? null).map((n) => ({
      id: n.id,
      text: { ar: n.textAr, en: n.textEn },
      tone: n.tone,
      linkPath: n.linkPath,
      gift: n.giftPlanId !== null,
    })),
    live: live && {
      id: live.id,
      sequence: live.sequence,
      manifestUrl: live.manifestUrl,
      signatureUrl: live.signatureUrl,
      archiveUrl: live.archiveUrl,
    },
    stopped: mine.filter((u) => u.status === "stopped").map((u) => u.id),
  };
}

// ---- Owner actions -------------------------------------------------------------

export async function setFeature(db: Database, admin: Admin, input: { id: string; on: boolean }): Promise<AdminOutcome> {
  const parsed = z.object({ id: z.enum(REMOTE_FEATURE_IDS), on: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { id, on } = parsed.data;
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(appControl).where(eq(appControl.id, 1)).for("update");
    const rest = (row?.disabled ?? []).filter((x) => x !== id);
    await tx
      .update(appControl)
      .set({ disabled: on ? rest : [...rest, id], updatedAt: new Date() })
      .where(eq(appControl.id, 1));
  });
  await audit(db, { actorId: admin.id, action: on ? "app_feature.on" : "app_feature.off", targetType: "app_feature", targetId: id, ip: admin.ip });
  return { ok: true };
}

export async function setAgentNote(db: Database, admin: Admin, input: { text: string }): Promise<AdminOutcome> {
  const parsed = z.string().trim().max(AGENT_NOTE_MAX).safeParse(input.text);
  if (!parsed.success) return { ok: false, code: "too_long" };
  await db.update(appControl).set({ agentNote: parsed.data, updatedAt: new Date() }).where(eq(appControl.id, 1));
  await audit(db, { actorId: admin.id, action: "app_agent_note.save", targetType: "app_control", metadata: { length: parsed.data.length }, ip: admin.ip });
  return { ok: true };
}

export async function setTesters(db: Database, admin: Admin, input: { emails: string }): Promise<AdminOutcome> {
  const emails = [...new Set(input.emails.split(/[\s,;،]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!z.array(z.email()).max(50).safeParse(emails).success) return { ok: false, code: "bad_email" };
  await db.update(appControl).set({ testers: emails, updatedAt: new Date() }).where(eq(appControl.id, 1));
  await audit(db, { actorId: admin.id, action: "app_testers.save", targetType: "app_control", metadata: { count: emails.length }, ip: admin.ip });
  return { ok: true };
}

const NoticeSchema = z.object({
  textAr: z.string().trim().min(3).max(300),
  textEn: z.string().trim().min(3).max(300),
  tone: z.enum(["info", "warning"]),
  linkPath: z
    .string()
    .trim()
    .regex(/^\/(?!\/)[A-Za-z0-9/_\-.?=&%]*$/)
    .refine((path) => !path.includes(".."))
    .nullable(),
  days: z.coerce.number().int().min(1).max(90),
  /** Leave out to show it to everyone. */
  userId: z.uuid().optional(),
  /** The customer presses Claim in the app and gets this plan for these days. */
  gift: z.object({ planId: z.string().min(1).max(100), days: z.coerce.number().int().min(1).max(365) }).optional(),
}).refine((notice) => !notice.gift || notice.userId, { path: ["userId"] });

export async function addNotice(db: Database, admin: Admin, input: z.input<typeof NoticeSchema>): Promise<AdminOutcome> {
  const parsed = NoticeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { days, gift, ...values } = parsed.data;
  if (gift) {
    const [plan] = await db.select({ id: plans.id }).from(plans).where(eq(plans.id, gift.planId));
    if (!plan) return { ok: false, code: "unknown_plan" };
  }
  const sameReader: SQL = values.userId ? eq(appNotices.userId, values.userId) : isNull(appNotices.userId);
  const [shown] = await db.select({ n: count() }).from(appNotices).where(and(stillShown(new Date()), sameReader));
  if (shown!.n >= MAX_NOTICES) return { ok: false, code: "too_many" };
  const [row] = await db
    .insert(appNotices)
    .values({ ...values, giftPlanId: gift?.planId, giftDays: gift?.days, endsAt: new Date(Date.now() + days * 86_400_000) })
    .returning({ id: appNotices.id });
  await audit(db, { actorId: admin.id, action: "app_notice.add", targetType: "app_notice", targetId: row!.id, ip: admin.ip });
  return { ok: true };
}

/**
 * Claim in the app. The first press gives the plan; another press (a lost answer, a second device)
 * succeeds without giving it again.
 */
export async function claimGift(db: Database, input: { id: string; userId: string }): Promise<AdminOutcome> {
  if (!z.uuid().safeParse(input.id).success) return { ok: false, code: "invalid_input" };
  const mine = and(eq(appNotices.id, input.id), eq(appNotices.userId, input.userId), isNotNull(appNotices.giftPlanId));
  const outcome = await db.transaction(async (tx): Promise<AdminOutcome | "again"> => {
    const [gift] = await tx.select().from(appNotices).where(mine).for("update");
    if (!gift) return { ok: false, code: "not_found" };
    if (gift.claimedAt) return "again";
    const now = new Date();
    if (gift.stoppedAt || (gift.endsAt && gift.endsAt <= now)) return { ok: false, code: "ended" };
    await tx.update(appNotices).set({ claimedAt: now, stoppedAt: now }).where(mine);
    await givePlan(tx, { userId: input.userId, planId: gift.giftPlanId!, days: gift.giftDays!, reference: `gift-${gift.id}` });
    return { ok: true };
  });
  if (outcome === "again") return { ok: true };
  if (!outcome.ok) return outcome;
  await audit(db, { actorId: input.userId, action: "app_gift.claim", targetType: "app_notice", targetId: input.id });
  await invalidateGateway({ userIds: [input.userId] });
  return outcome;
}

export async function stopNotice(db: Database, admin: Admin, input: { id: string }): Promise<AdminOutcome> {
  if (!z.uuid().safeParse(input.id).success) return { ok: false, code: "invalid_input" };
  await db.update(appNotices).set({ stoppedAt: new Date() }).where(eq(appNotices.id, input.id));
  await audit(db, { actorId: admin.id, action: "app_notice.stop", targetType: "app_notice", targetId: input.id, ip: admin.ip });
  return { ok: true };
}

/** testers → a share of users → stopped. A stopped update never comes back: the next one replaces it. */
export async function setLightUpdate(
  db: Database,
  admin: Admin,
  input: { id: string; status: "testers" | "live" | "stopped"; percent?: number },
): Promise<AdminOutcome> {
  const parsed = z
    .discriminatedUnion("status", [
      z.object({ id: z.string().min(1).max(80), status: z.enum(["testers", "stopped"]) }),
      z.object({ id: z.string().min(1).max(80), status: z.literal("live"), percent: z.coerce.number().refine((n) => LIGHT_SHARES.some((s) => s === n)) }),
    ])
    .safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const d = parsed.data;
  const percent = d.status === "live" ? d.percent : 0;
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(lightUpdates).where(eq(lightUpdates.id, d.id)).for("update");
    if (!row) return "not_found";
    if (row.status === "stopped") return "already_stopped";
    // Customers never get an update the owner's own accounts have not tried.
    if (d.status === "live" && row.status === "draft") return "testers_first";
    await tx.update(lightUpdates).set({ status: d.status, percent, updatedAt: new Date() }).where(eq(lightUpdates.id, d.id));
    return null;
  });
  if (outcome) return { ok: false, code: outcome };
  await audit(db, {
    actorId: admin.id,
    action: `light_update.${d.status}`,
    targetType: "light_update",
    targetId: d.id,
    metadata: { percent },
    ip: admin.ip,
  });
  return { ok: true };
}
