import { asc } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { plans, upstreamProviders } from "@deepcode/db";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { listModelsForAdmin } from "@/lib/modelAdmin";
import { isFreeSlot, listNewModels, listPlatformModels, listUpstreamChoices } from "@/lib/platformModels";
import { dismissNewModelsAction } from "@/actions/models";
import { AddToPlansForm, NewModelForm, PlatformModelForm } from "@/components/models-admin-client";
import { addModelsToPlanAction, setModelPlansAction, setModelPriceAction, updateModelAction } from "@/actions/models";
import { Fold, PageHead } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import { LocaleLink } from "@/components/locale-link";
import { Badge, Card, Num } from "@/components/ui/primitives";
import { LtrIsland } from "@/components/ltr-island";

const input = "h-9 rounded-sm border border-border bg-surface px-2 text-[13px]";
const small = "inline-flex h-9 items-center rounded-sm border border-border px-3 text-[13px] hover:bg-surface-2";

const fmtCtx = (n: number | null) => (n === null ? "—" : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M` : `${Math.round(n / 1000)}K`);

/** Credits per MTok as dollars (1 credit = $0.000001). */
const usd = (credits: number) => `$${Number((credits / 1_000_000).toFixed(3))}`;

/** Models, prices and plan access (owner request 2026-11-15). */
export default async function AdminModelsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; provider?: string; free?: string; status?: string; all?: string }>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  await requireAdmin();
  const t = await getTranslations("adminModels");
  const status = (["active", "hidden", "retired", "all"] as const).find((s) => s === sp.status) ?? "active";
  // The raw catalogue is long and rarely needed: read only when asked for.
  const catalogueOpen = [sp.all, sp.q, sp.provider, sp.free, sp.status].some((v) => v !== undefined);
  const rows = !catalogueOpen ? [] : await listModelsForAdmin(db().db, {
    q: sp.q,
    provider: sp.provider || undefined,
    free: sp.free === "1",
    status,
  });
  const planRows = await db().db.select({ id: plans.id, nameEn: plans.nameEn, nameAr: plans.nameAr }).from(plans).orderBy(asc(plans.sortOrder));
  const providers = await db().db.select({ id: upstreamProviders.id, name: upstreamProviders.displayName }).from(upstreamProviders);
  const planName = (p: (typeof planRows)[number]) => (locale === "ar" ? p.nameAr : p.nameEn);
  const platform = await listPlatformModels(db().db);
  const fresh = await listNewModels(db().db);
  const offered = await listUpstreamChoices(db().db);
  const choice = (c: (typeof offered)[number]) => ({
    id: c.id,
    label: `${c.displayName} (${c.upstreamModel}) · ${fmtCtx(c.contextWindow)}${c.vision ? ` · ${t("vision")}` : ""} · ${usd(c.price.input)}/${usd(c.price.output)}`,
  });
  const choices = offered.filter((c) => c.apiType === "openai-chat-completions").map(choice);

  return (
    <div className="grid gap-10">
      <PageHead title={t("modelsTitle")} intro={t("modelsIntro")} />

      {fresh.length > 0 ? (
        <div id="new-models">
        <Card className="grid gap-1 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold">{t("newTitle", { count: fresh.length })}</h2>
            <form action={dismissNewModelsAction}>
              <button type="submit" className={small}>
                {t("newIgnoreAll")}
              </button>
            </form>
          </div>
          <p className="text-[12px] leading-6 text-fg-muted">{t("newIntro")}</p>
          {fresh.slice(0, 15).map((m) => (
            <NewModelForm
              key={m.id}
              model={{
                id: m.id,
                name: m.displayName,
                canReplace: m.canReplace,
                facts: [
                  m.isFree ? t("free") : `${usd(m.price.input)}/${usd(m.price.output)}`,
                  fmtCtx(m.contextWindow),
                  ...(m.vision ? [t("vision")] : []),
                ].join(" · "),
              }}
              plans={planRows.filter((p) => p.id !== "owner").map((p) => ({ id: p.id, name: planName(p) }))}
              targets={platform.filter((p) => p.kind === "tier").map((p) => ({ id: p.id, name: p.displayName }))}
            />
          ))}
        </Card>
        </div>
      ) : null}

      <section className="grid gap-3">
        <div className="grid max-w-prose gap-1.5">
          <h2 className="text-scale-md font-semibold">{t("platformTitle")}</h2>
          <p className="text-[14px] leading-7 text-fg-muted">{t("platformIntro")}</p>
        </div>
        <Card>
          {[...platform].sort((x, y) => Number(Boolean(y.current)) - Number(Boolean(x.current))).map((m) => (
            <Fold
              key={`${m.id}:${m.displayName}:${m.current?.upstreamModel ?? ""}`}
              testId={`platform-row-${m.id}`}
              open={m.upstreamRemoved && m.kind === "tier"}
              summary={
                <span className="grid gap-x-6 gap-y-0.5 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-baseline">
                  <span className="text-[15px] font-medium">
                    <bdi>{m.displayName}</bdi>
                  </span>
                  <span className="min-w-0 text-[13px] leading-6 text-fg-muted">
                    {m.current ? (
                      <>
                        <bdi dir="ltr" className="font-mono text-[12px]">
                          {m.current.upstreamModel}
                        </bdi>
                        {" · "}
                        {m.kind === "free"
                          ? t("allPlans")
                          : planRows
                              .filter((p) => m.planIds.includes(p.id))
                              .map(planName)
                              .join("، ") || t("noPlans")}
                      </>
                    ) : (
                      t("platformNone")
                    )}
                  </span>
                  <span className="flex gap-1.5">
                    {m.kind === "free" && m.current ? <Badge tone="success">{t("free")}</Badge> : null}
                    {m.upstreamRemoved && m.kind === "tier" ? <Badge tone="danger">{t("goneShort")}</Badge> : null}
                  </span>
                </span>
              }
            >
              <PlatformModelForm
                choices={choices}
                model={{
                  id: m.id,
                  kind: m.kind,
                  displayName: m.displayName,
                  description: m.description,
                  behind: m.current ? `${m.current.upstreamModel} (${m.current.providerId})` : null,
                  gone: m.upstreamRemoved,
                }}
              />
              {m.kind === "tier" ? (
                <form action={setModelPlansAction} className="mt-5 grid gap-2 border-t border-border pt-4" data-testid={`plans-of-${m.id}`}>
                  <input type="hidden" name="id" value={m.id} />
                  <p className="text-[14px] font-medium">{t("whichPlans")}</p>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[14px]">
                    {planRows.map((p) => (
                      <label key={p.id} className="flex min-h-10 items-center gap-2">
                        <input type="checkbox" name="planIds" value={p.id} defaultChecked={m.planIds.includes(p.id)} className="size-4 accent-primary" />
                        {planName(p)}
                      </label>
                    ))}
                    <button type="submit" className={small}>
                      {t("savePlans")}
                    </button>
                  </div>
                </form>
              ) : null}
            </Fold>
          ))}
        </Card>
      </section>

      <section className="grid gap-3">
        <div className="grid max-w-prose gap-1.5">
          <h2 className="text-scale-md font-semibold">{t("addTitle")}</h2>
          <p className="text-[14px] leading-7 text-fg-muted">{t("addIntro")}</p>
        </div>
        <Card className="p-5">
          <AddToPlansForm choices={offered.map(choice)} plans={planRows.map((p) => ({ id: p.id, name: planName(p) }))} />
        </Card>
      </section>

      {catalogueOpen ? null : (
        <LocaleLink locale={locale} href="/admin/models?all=1" className="w-fit text-[14px] text-fg-muted underline underline-offset-4 hover:text-fg">
          {t("showCatalogue")}
        </LocaleLink>
      )}
      {catalogueOpen ? (
      <section className="grid gap-3">
        <h2 className="text-scale-md font-semibold">{t("catalogue")}</h2>
      <Card className="p-4">
        <form className="flex flex-wrap items-end gap-3" method="get">
          <label className="grid gap-1 text-[12px]">
            <span className="text-fg-muted">{t("search")}</span>
            <input name="q" defaultValue={sp.q ?? ""} className={input} dir="ltr" />
          </label>
          <label className="grid gap-1 text-[12px]">
            <span className="text-fg-muted">{t("models")}</span>
            <select name="provider" defaultValue={sp.provider ?? ""} className={input}>
              <option value="">{t("allProviders")}</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-[12px]">
            <span className="text-fg-muted">{t("status")}</span>
            <select name="status" defaultValue={status} className={input}>
              <option value="active">{t("statusActive")}</option>
              <option value="hidden">{t("statusHidden")}</option>
              <option value="retired">{t("statusRetired")}</option>
              <option value="all">{t("statusAll")}</option>
            </select>
          </label>
          <label className="flex h-8 items-center gap-2 text-[13px]">
            <input type="checkbox" name="free" value="1" defaultChecked={sp.free === "1"} className="size-4" /> {t("freeOnly")}
          </label>
          <button type="submit" className={small}>
            {t("filter")}
          </button>
        </form>
      </Card>

      <Card className="grid gap-2 p-4">
        <h2 className="text-[14px] font-semibold">{t("bulkTitle")}</h2>
        <form action={addModelsToPlanAction} className="flex flex-wrap items-end gap-3">
          <select name="planId" className={input} aria-label={t("colPlans")}>
            {planRows.map((p) => (
              <option key={p.id} value={p.id}>
                {planName(p)}
              </option>
            ))}
          </select>
          <select name="selection" className={input} aria-label={t("bulkTitle")}>
            <option value="free">{t("bulkFree")}</option>
            <option value="provider">{t("bulkProvider")}</option>
          </select>
          <select name="providerId" className={input} aria-label={t("models")}>
            <option value="">—</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button type="submit" className={small}>
            {t("bulkAdd")}
          </button>
        </form>
        <p className="text-[12px] text-fg-subtle">{t("bulkNote")}</p>
      </Card>

      <div className="grid gap-3">
        {rows.map((m) => (
          <Card key={m.id} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="grid content-start gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold">{m.displayName}</p>
                {m.isFree ? <Badge tone="success">{t("free")}</Badge> : null}
                {m.status !== "active" ? <StatusBadge status={m.status} /> : null}
                {m.trainsOnData ? <Badge tone="danger">{t("trains")}</Badge> : null}
                {m.badge ? <Badge tone="primary">{m.badge}</Badge> : null}
              </div>
              <LtrIsland className="font-mono text-[12px] text-fg-subtle">{m.id}</LtrIsland>
              <p className="text-[12px] text-fg-muted">
                {t("colContext")}: <Num>{fmtCtx(m.contextWindow)}</Num>
                {m.capabilities.reasoning ? ` · ${t("reasoning")}` : ""}
                {m.capabilities.vision ? ` · ${t("vision")}` : ""}
                {m.capabilities.tools ? ` · ${t("tools")}` : ""}
              </p>
              <p className="text-[12px] text-fg-muted">
                <LtrIsland>{m.providers.join(", ") || "—"}</LtrIsland>
              </p>
              {m.note ? <p className="text-[12px] text-warning">{m.note}</p> : null}
              {m.description ? <p className="line-clamp-2 text-[12px] text-fg-subtle">{m.description}</p> : null}
            </div>

            <div className="grid content-start gap-2">
              <p className="text-[12px] text-fg-muted">
                {t("colUpstream")}:{" "}
                <Num>
                  {m.upstreamCostUsd ? `${m.upstreamCostUsd.input} / ${m.upstreamCostUsd.output}` : "—"}
                  {m.upstreamCostUsd?.variable ? ` (${t("variable")})` : ""}
                </Num>
              </p>
              <form action={setModelPriceAction} className="grid gap-1.5">
                <span className="text-[12px] text-fg-muted">{t("colPrice")}</span>
                <input type="hidden" name="id" value={m.id} />
                <div className="flex flex-wrap gap-1.5" dir="ltr">
                  <input name="input" type="number" min={0} defaultValue={m.price?.input ?? ""} required className={`${input} w-24`} aria-label="input" />
                  <input name="output" type="number" min={0} defaultValue={m.price?.output ?? ""} required className={`${input} w-24`} aria-label="output" />
                  <input name="cached" type="number" min={0} defaultValue={m.price?.cached ?? ""} required className={`${input} w-24`} aria-label="cached" />
                  <button type="submit" className={small}>
                    {t("savePrice")}
                  </button>
                </div>
              </form>
              {m.status !== "retired" ? (
                <form action={updateModelAction} className="grid gap-1.5">
                  <span className="text-[12px] text-fg-muted">{t("colSettings")}</span>
                  <input type="hidden" name="id" value={m.id} />
                  <input name="displayName" defaultValue={m.displayName} maxLength={120} className={input} aria-label={t("name")} />
                  <div className="flex flex-wrap gap-1.5">
                    <select name="status" defaultValue={m.status} className={input} aria-label={t("status")}>
                      <option value="active">{t("statusActive")}</option>
                      <option value="hidden">{t("statusHidden")}</option>
                    </select>
                    <select name="badge" defaultValue={m.badge ?? ""} className={input} aria-label={t("badge")}>
                      <option value="">{t("none")}</option>
                      <option value="new">new</option>
                      <option value="recommended">recommended</option>
                      <option value="beta">beta</option>
                    </select>
                    <input name="sortOrder" type="number" min={0} defaultValue={m.sortOrder} className={`${input} w-20`} aria-label={t("order")} />
                    <button type="submit" className={small}>
                      {t("saveDisplay")}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>

            <form action={setModelPlansAction} className="grid content-start gap-1.5">
              <span className="text-[12px] text-fg-muted">{t("colPlans")}</span>
              <input type="hidden" name="id" value={m.id} />
              {isFreeSlot(m.id) ? <p className="text-[12px] leading-6 text-fg-subtle">{t("freeEverywhere")}</p> : null}
              {(isFreeSlot(m.id) ? [] : planRows).map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    name="planIds"
                    value={p.id}
                    defaultChecked={m.planIds.includes(p.id)}
                    disabled={m.status === "retired"}
                    className="size-4"
                  />
                  {planName(p)}
                </label>
              ))}
              {m.status !== "retired" && !isFreeSlot(m.id) ? (
                <button type="submit" className={`${small} w-fit`}>
                  {t("savePlans")}
                </button>
              ) : null}
            </form>
          </Card>
        ))}
      </div>
      </section>
      ) : null}
    </div>
  );
}
