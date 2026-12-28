import { and, asc, count, gt, inArray } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { catalogModels, plans, subscriptions } from "@deepcode/db";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { Card } from "@/components/ui/primitives";
import { Fold, PageHead } from "@/components/admin-ui";
import { LocaleLink } from "@/components/locale-link";
import { PlanForm } from "@/components/models-admin-client";
import { formatPrice } from "@/lib/money";
import { listRegions, regionalPrices } from "@/lib/exchangeRates";
import { isRegionId } from "@/lib/regions";
import { RefreshRatesButton, RegionForm } from "@/components/price-regions-admin";

/**
 * Plans (docs/plan/03 §6.3, owner request 2026-11-15): every plan field is
 * editable here; which models a plan offers is managed on /admin/models.
 */
export default async function AdminPlansPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminModels");

  const planRows = await db().db.select().from(plans).orderBy(asc(plans.sortOrder));
  const models = await db().db.select({ id: catalogModels.id, name: catalogModels.displayName, status: catalogModels.status }).from(catalogModels);
  const p = await getTranslations("pricing");
  const tr = await getTranslations("priceRegions");
  const regions = await listRegions(db().db);
  const paidPlans = planRows.filter((plan) => plan.isPublic && plan.priceCents > 0);
  const previews = await regionalPrices(db().db, paidPlans, { includeOff: true });
  const byId = new Map(models.map((m) => [m.id, m]));

  const name = (plan: (typeof planRows)[number]) => (locale === "ar" ? plan.nameAr : plan.nameEn);
  const customers = new Map(
    (
      await db()
        .db.select({ planId: subscriptions.planId, n: count() })
        .from(subscriptions)
        .where(and(inArray(subscriptions.status, ["trialing", "active", "past_due"]), gt(subscriptions.expiresAt, new Date())))
        .groupBy(subscriptions.planId)
    ).map((r) => [r.planId, r.n]),
  );

  return (
    <div className="grid gap-10">
      <section className="grid gap-5">
        <PageHead title={t("plansTitle")} intro={t("plansIntro")} />
        <Card>
          {planRows.map((plan) => {
            const offered = plan.allowedModels.flatMap((id) => {
              const m = byId.get(id);
              return m?.status === "active" ? [m.name] : [];
            });
            return (
              <Fold
                key={plan.id}
                testId={`plan-${plan.id}`}
                summary={
                  <span className="grid gap-x-6 gap-y-0.5 sm:grid-cols-[9rem_7rem_minmax(0,1fr)] sm:items-baseline">
                    <span className="text-[15px] font-medium">{name(plan)}</span>
                    <span className="tabular text-[15px]">{plan.priceCents > 0 ? <bdi>{formatPrice(plan.priceCents, plan.currency)}</bdi> : t("free")}</span>
                    <span className="text-[13px] leading-6 text-fg-muted">
                      {t("planLine", { credits: plan.creditsPerPeriod.toLocaleString("en-US"), rpm: plan.rpmLimit, customers: customers.get(plan.id) ?? 0 })}
                      {plan.isPublic ? null : ` · ${t("planPrivate")}`}
                    </span>
                  </span>
                }
              >
                <div className="grid gap-5">
                  <p className="text-[14px] leading-7">
                    <span className="text-fg-muted">{t("planModels")}: </span>
                    <bdi>{offered.join("، ") || "—"}</bdi>{" "}
                    <LocaleLink locale={locale} href="/admin/models" className="text-primary underline-offset-4 hover:underline">
                      {t("manageModels")}
                    </LocaleLink>
                  </p>
                  <PlanForm
                    plan={{
                      id: plan.id,
                      nameEn: plan.nameEn,
                      nameAr: plan.nameAr,
                      priceCents: plan.priceCents,
                      currency: plan.currency,
                      creditsPerPeriod: plan.creditsPerPeriod,
                      rpmLimit: plan.rpmLimit,
                      maxConcurrentStreams: plan.maxConcurrentStreams,
                      maxKeys: plan.maxKeys,
                      maxDevices: plan.maxDevices,
                      maxOutputTokens: plan.maxOutputTokens,
                      isPublic: plan.isPublic,
                      sortOrder: plan.sortOrder,
                      fallbackEnabled: plan.fallbackEnabled,
                    }}
                  />
                </div>
              </Fold>
            );
          })}
        </Card>
      </section>

      <section id="countries" className="grid scroll-mt-20 gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid max-w-prose gap-1.5">
            <h2 className="text-scale-md font-semibold">{tr("title")}</h2>
            <p className="text-[14px] leading-7 text-fg-muted">{tr("intro")}</p>
          </div>
          <RefreshRatesButton />
        </div>
        <Card>
          {regions.map((region) => {
            const id = region.id;
            if (!isRegionId(id)) return null;
            const preview = paidPlans.flatMap((plan) => previews[plan.id]?.[id] ?? []);
            return (
              <Fold
                key={id}
                summary={
                  <span className="grid gap-x-6 gap-y-0.5 sm:grid-cols-[13rem_minmax(0,1fr)_auto] sm:items-baseline">
                    <span className="text-[15px] font-medium">{p(`regions.${id}`)}</span>
                    <span className="tabular text-[14px] text-fg-muted">
                      <bdi dir="ltr">{preview.join(" · ") || "—"}</bdi>
                    </span>
                    <span className={`text-[13px] ${region.enabled || id === "IN" ? "text-success" : "text-fg-subtle"}`}>
                      {region.enabled || id === "IN" ? tr("on") : tr("off")}
                    </span>
                  </span>
                }
              >
                <RegionForm
                  region={{
                    id,
                    currency: region.currency,
                    perUsd: region.perUsd,
                    markupPct: region.markupPct,
                    enabled: region.enabled,
                    autoRate: region.autoRate,
                    rateDate: region.rateDate,
                    rateError: region.rateError,
                  }}
                />
              </Fold>
            );
          })}
        </Card>
      </section>
    </div>
  );
}
