import { and, desc, eq, gt, inArray, or } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  creditAdjustments,
  devices,
  plans,
  subscriptions,
  usageLogs,
  users,
  virtualApiKeys,
} from "@deepcode/db";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { Card, Progress } from "@/components/ui/primitives";
import { Fold } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import {
  AdjustCreditsForm,
  AssignPlanForm,
  DeleteUserForm,
  ExtendPlanForm,
  RevokeAllKeysButton,
  UserModelsForm,
  UserStatusButton,
} from "@/components/admin-client";
import { ago, shortDate } from "@/lib/ago";
import { listPlatformModels } from "@/lib/platformModels";
import { LtrIsland } from "@/components/ltr-island";

/** One customer: what they have, then what you can do about it (docs/plan/08). */
export default async function AdminUserDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id, locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminUser");

  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [user] = await db().db.select().from(users).where(eq(users.id, id));
  if (!user) notFound();

  const [sub] = await db()
    .db.select({ s: subscriptions, p: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(
      and(
        eq(subscriptions.userId, id),
        // An expired trial/plan is not a live subscription: the user is locked
        // and the admin must assign a plan, not top up credits (owner 2026-12-07).
        or(
          and(inArray(subscriptions.status, ["trialing", "active"]), gt(subscriptions.expiresAt, new Date())),
          eq(subscriptions.status, "past_due"),
        ),
      ),
    )
    .limit(1);
  const keys = await db()
    .db.select({ id: virtualApiKeys.id, keyPrefix: virtualApiKeys.keyPrefix, last4: virtualApiKeys.last4, kind: virtualApiKeys.kind, status: virtualApiKeys.status })
    .from(virtualApiKeys)
    .where(eq(virtualApiKeys.userId, id))
    .orderBy(desc(virtualApiKeys.createdAt))
    .limit(20);
  const deviceRows = await db().db.select().from(devices).where(eq(devices.userId, id));
  const recentUsage = await db()
    .db.select({ model: usageLogs.model, credits: usageLogs.creditsCharged, createdAt: usageLogs.createdAt })
    .from(usageLogs)
    .where(eq(usageLogs.userId, id))
    .orderBy(desc(usageLogs.createdAt))
    .limit(10);
  const adjustments = await db()
    .db.select()
    .from(creditAdjustments)
    .where(eq(creditAdjustments.subscriptionId, sub?.s.id ?? "00000000-0000-0000-0000-000000000000"))
    .orderBy(desc(creditAdjustments.createdAt))
    .limit(10);
  const planRows = await db().db.select({ id: plans.id, nameEn: plans.nameEn, nameAr: plans.nameAr }).from(plans).orderBy(plans.sortOrder);
  const planName = (p: { nameEn: string; nameAr: string }) => (locale === "ar" ? p.nameAr : p.nameEn);
  // Without a live plan the account continues on Free at its next request.
  const planId = sub?.p.id ?? "free";
  const modelChoices = (await listPlatformModels(db().db))
    .filter((m) => m.status === "active" && m.current)
    .map((m) => ({ id: m.id, name: m.displayName, upstream: m.current!.upstreamModel, inPlan: m.planIds.includes(planId) }));

  const names = new Map(modelChoices.map((m) => [m.id, m.name]));
  const used = sub ? Number(sub.s.creditsUsed) : 0;
  const limit = sub ? Number(sub.s.creditsLimit) : 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const n = (value: number) => value.toLocaleString("en-US");

  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid min-w-0 gap-1.5">
          <h1 className="min-w-0 break-all text-scale-md font-semibold">
            <LtrIsland>{user.email}</LtrIsland>
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-[14px] text-fg-muted">
            {user.name ? <bdi>{user.name}</bdi> : null}
            <span>{t("joined", { when: ago(user.createdAt, locale) })}</span>
            {user.status === "active" ? null : <StatusBadge status={user.status} />}
          </p>
        </div>
        {user.role !== "admin" ? <UserStatusButton userId={id} status={user.status} /> : null}
      </div>

      <Card className="grid gap-5 p-5" accent>
        {sub ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <p className="flex items-center gap-2 text-scale-md font-semibold">
                {planName(sub.p)} <StatusBadge status={sub.s.status} />
              </p>
              <p className="text-[14px] text-fg-muted">{t("ends", { when: ago(sub.s.expiresAt, locale), date: shortDate(sub.s.expiresAt, locale) })}</p>
            </div>
            <div className="grid gap-2">
              <Progress value={pct} label={t("creditsUsed", { used: n(used), limit: n(limit) })} level={pct >= 95 ? "critical" : pct >= 80 ? "warn" : "ok"} />
              <p className="tabular text-[14px] text-fg-muted">{t("creditsUsed", { used: n(used), limit: n(limit) })}</p>
            </div>
            <div className="grid gap-2 border-t border-border pt-4">
              <p className="text-[14px] font-medium">{t("extend")}</p>
              <ExtendPlanForm subscriptionId={sub.s.id} />
            </div>
          </>
        ) : (
          <p className="text-[15px] leading-7">{t("onFree")}</p>
        )}
      </Card>

      <Card>
        {sub ? (
          <Fold summary={<span className="text-[15px] font-medium">{t("changeCredits")}</span>}>
            <AdjustCreditsForm subscriptionId={sub.s.id} />
            {adjustments.length > 0 ? (
              <ul className="mt-5 grid gap-1.5 border-t border-border pt-4 text-[13px] text-fg-muted">
                {adjustments.map((a) => (
                  <li key={a.id} className="flex flex-wrap gap-x-3">
                    <bdi dir="ltr" className="tabular font-medium text-fg">
                      {a.deltaCredits > 0 ? "+" : ""}
                      {n(Number(a.deltaCredits))}
                    </bdi>
                    <bdi>{a.reason}</bdi>
                    <span>{ago(a.createdAt, locale)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Fold>
        ) : null}
        <Fold open={!sub} summary={<span className="text-[15px] font-medium">{t("changePlan")}</span>}>
          <p className="mb-3 text-[13px] leading-6 text-fg-muted">{t("changePlanHint")}</p>
          <AssignPlanForm userId={id} plans={planRows.map((p) => ({ id: p.id, name: planName(p) }))} current={planId} />
        </Fold>
        <Fold
          summary={
            <span className="text-[15px] font-medium">
              {t("models")}
              {user.extraModels.length > 0 ? (
                <span className="ms-2 text-[13px] font-normal text-fg-muted">
                  <bdi>{user.extraModels.map((m) => names.get(m) ?? m).join("، ")}</bdi>
                </span>
              ) : null}
            </span>
          }
        >
          <UserModelsForm userId={id} choices={modelChoices} selected={user.extraModels} />
        </Fold>
        <Fold summary={<span className="text-[15px] font-medium">{t("devices", { count: deviceRows.length })}</span>}>
          <ul className="grid gap-1.5 text-[14px]">
            {deviceRows.map((dv) => (
              <li key={dv.id} className="flex flex-wrap gap-x-3">
                <bdi>{dv.name}</bdi>
                <span className="text-fg-muted" dir="ltr">
                  {dv.os} {dv.appVersion}
                </span>
                {dv.lastSeenAt ? <span className="text-fg-subtle">{ago(dv.lastSeenAt, locale)}</span> : null}
              </li>
            ))}
          </ul>
          <ul className="mt-4 grid gap-1.5 text-[13px]">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center gap-2">
                <LtrIsland className="text-fg-muted">
                  {k.keyPrefix}…{k.last4}
                </LtrIsland>
                {k.status === "active" ? null : <span className="text-fg-subtle">{t("revoked")}</span>}
              </li>
            ))}
          </ul>
          {keys.some((k) => k.status === "active") ? (
            <div className="mt-4 grid gap-2 border-t border-border pt-4">
              <p className="text-[13px] leading-6 text-fg-muted">{t("signOutHint")}</p>
              <RevokeAllKeysButton userId={id} />
            </div>
          ) : null}
        </Fold>
        <Fold summary={<span className="text-[15px] font-medium">{t("lastRequests")}</span>}>
          {recentUsage.length === 0 ? (
            <p className="text-[14px] text-fg-muted">{t("noRequests")}</p>
          ) : (
            <ul className="grid gap-1.5 text-[14px]">
              {recentUsage.map((r, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-4">
                  <bdi dir="ltr">{names.get(r.model) ?? r.model}</bdi>
                  <span className="tabular text-fg-muted">{t("creditsCount", { count: n(Number(r.credits)) })}</span>
                  <span className="ms-auto text-[13px] text-fg-subtle">{ago(r.createdAt, locale)}</span>
                </li>
              ))}
            </ul>
          )}
        </Fold>
        {user.role !== "admin" ? (
          <Fold summary={<span className="text-[15px] font-medium text-danger">{t("remove")}</span>}>
            <DeleteUserForm userId={id} email={user.email} />
          </Fold>
        ) : null}
      </Card>
    </div>
  );
}
