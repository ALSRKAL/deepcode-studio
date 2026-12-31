import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { listProvidersForAdmin } from "@/lib/modelAdmin";
import { desc } from "drizzle-orm";
import { upstreamPoolKeys } from "@deepcode/db";
import { AddPoolKeyForm, PoolKeyStatusButton } from "@/components/admin-client";
import { Fold, PageHead } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import { ago } from "@/lib/ago";
import { Badge, Card } from "@/components/ui/primitives";
import { LtrIsland } from "@/components/ltr-island";
import { ProviderForm, SyncProviderButton, type ProviderFormValue } from "@/components/models-admin-client";

/** Where the models come from: the provider, its keys and its health on one page (docs/plan/08). */
export default async function AdminProvidersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminModels");
  const [providers, keys] = await Promise.all([
    listProvidersForAdmin(db().db),
    // Fingerprints only: a key is written once and never read back (docs/plan/04 §3.1).
    db()
      .db.select({
        id: upstreamPoolKeys.id,
        providerId: upstreamPoolKeys.providerId,
        label: upstreamPoolKeys.label,
        fingerprint: upstreamPoolKeys.keyFingerprint,
        status: upstreamPoolKeys.status,
        requests: upstreamPoolKeys.totalRequests,
        lastErrorCode: upstreamPoolKeys.lastErrorCode,
        lastErrorAt: upstreamPoolKeys.lastErrorAt,
        lastUsedAt: upstreamPoolKeys.lastUsedAt,
        pct: upstreamPoolKeys.quotaRemainingPct,
      })
      .from(upstreamPoolKeys)
      .orderBy(desc(upstreamPoolKeys.createdAt)),
  ]);

  return (
    <div className="grid gap-6">
      <PageHead title={t("sourceTitle")} intro={t("sourceIntro")} />

      <div className="grid gap-4">
        {providers.map((p) => {
          const value: ProviderFormValue = {
            id: p.id,
            displayName: p.displayName,
            baseUrls: p.baseUrls,
            catalogFormat: p.catalogFormat,
            modelsUrl: p.modelsUrl,
            hideModelPattern: p.hideModelPattern,
            sessionHeader: p.sessionHeader,
            enabled: p.enabled,
            isFallback: p.isFallback,
            priority: p.priority,
          };
          return (
            <Card key={p.id} accent={p.enabled}>
              <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="grid gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-scale-md font-semibold">
                    {p.displayName}
                    {p.enabled ? null : <Badge tone="neutral">{t("off")}</Badge>}
                    {p.isFallback ? <Badge tone="warning">{t("fallback")}</Badge> : null}
                  </p>
                  <p className="text-[14px] text-fg-muted">
                    {t("sourceLine", { models: p.routedModels, when: p.lastSyncedAt ? ago(p.lastSyncedAt, locale) : t("never") })}
                  </p>
                  {p.enabled && p.activeKeys === 0 ? (
                    <p role="alert" className="text-[14px] text-danger">
                      {t("noKeysWarning")}
                    </p>
                  ) : null}
                </div>
                {p.catalogFormat !== "manual" && p.modelsUrl ? <SyncProviderButton providerId={p.id} /> : null}
              </div>
              <ul className="border-t border-border" data-testid={`keys-${p.id}`}>
                {keys
                  .filter((k) => k.providerId === p.id)
                  .map((k) => (
                    <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-5 py-3 text-[14px]">
                      <span className="font-medium">
                        <bdi>{k.label}</bdi>
                      </span>
                      <LtrIsland className="text-[12px] text-fg-subtle">{k.fingerprint}</LtrIsland>
                      <StatusBadge status={k.status} />
                      <span className="text-[13px] text-fg-muted">
                        {t("keyLine", { requests: Number(k.requests).toLocaleString("en-US") })}
                        {k.lastUsedAt ? ` · ${t("keyUsed", { when: ago(k.lastUsedAt, locale) })}` : ""}
                        {k.pct === null ? "" : ` · ${t("keyLeft", { pct: k.pct })}`}
                      </span>
                      {k.status === "auth_failed" ? <span className="basis-full text-[13px] leading-6 text-fg-muted">{t("keyDead", { when: k.lastErrorAt ? ago(k.lastErrorAt, locale) : "" })}</span> : null}
                      <span className="ms-auto">
                        {k.status === "active" || k.status === "disabled" ? <PoolKeyStatusButton keyId={k.id} status={k.status} /> : null}
                      </span>
                    </li>
                  ))}
              </ul>
              <Fold summary={<span className="text-[14px] font-medium">{t("addKey")}</span>}>
                <AddPoolKeyForm providerId={p.id} />
              </Fold>
              <Fold summary={<span className="text-[14px] text-fg-muted">{t("providerAdvanced")}</span>}>
                <ProviderForm initial={value} />
              </Fold>
            </Card>
          );
        })}
      </div>

      <Card>
        <Fold summary={<span className="text-[14px] text-fg-muted">{t("addProvider")}</span>}>
          <ProviderForm />
        </Fold>
      </Card>
    </div>
  );
}
