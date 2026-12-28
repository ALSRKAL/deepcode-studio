import { getTranslations } from "next-intl/server";
import { PageHead } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import { LocaleLink } from "@/components/locale-link";
import { LtrIsland } from "@/components/ltr-island";
import { Badge, Card, Progress } from "@/components/ui/primitives";
import { USER_FILTERS, listUsers, type UserFilter } from "@/lib/adminStats";
import { ago } from "@/lib/ago";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";

/** Customers: find one, see the plan that counts today, open them. */
export default async function AdminUsersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; filter?: string; deleted?: string }>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  await requireAdmin();
  const t = await getTranslations("adminUsers");
  const a = await getTranslations("admin");
  const q = (sp.q ?? "").trim();
  const filter: UserFilter = USER_FILTERS.find((f) => f === sp.filter) ?? "all";
  const { rows, total } = await listUsers(db().db, { q, filter });
  const href = (f: UserFilter) => `/admin/users?${new URLSearchParams({ ...(f === "all" ? {} : { filter: f }), ...(q ? { q } : {}) })}`;

  return (
    <div className="grid gap-6">
      <PageHead title={t("title")} intro={t("intro")} />
      {sp.deleted === "1" ? (
        <p role="status" className="text-[14px] text-success">
          {a("userDeleted")}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <form method="get" className="flex min-w-0 flex-1 basis-72 gap-2" role="search">
          {filter === "all" ? null : <input type="hidden" name="filter" value={filter} />}
          <input
            name="q"
            type="search"
            defaultValue={q}
            aria-label={t("search")}
            placeholder={t("search")}
            className="h-11 min-w-0 grow rounded-sm border border-border-strong bg-surface px-3 text-[15px] placeholder:text-fg-subtle"
          />
          <button type="submit" className="h-11 rounded-sm border border-border-strong bg-surface px-4 text-[14px] hover:bg-surface-2">
            {t("find")}
          </button>
        </form>
        <nav aria-label={t("filters")} className="flex flex-wrap gap-1">
          {USER_FILTERS.map((f) => (
            <LocaleLink
              key={f}
              locale={locale}
              href={href(f)}
              className={`inline-flex h-11 items-center rounded-sm px-3 text-[14px] ${f === filter ? "bg-ink font-medium text-white" : "text-fg-muted hover:bg-surface-2 hover:text-fg"}`}
            >
              {t(`filter.${f}`)}
            </LocaleLink>
          ))}
        </nav>
      </div>

      {rows.length === 0 ? (
        <p className="text-[14px] text-fg-muted">{a("emptyUsers")}</p>
      ) : (
        <Card>
          <ul>
            {rows.map((u) => {
              const pct = u.limit ? Math.min(100, Math.round((Number(u.used) / Number(u.limit)) * 100)) : null;
              return (
                <li key={u.id} className="border-t border-border first:border-t-0">
                  <LocaleLink
                    locale={locale}
                    href={`/admin/users/${u.id}`}
                    className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-1.5 px-5 py-3.5 hover:bg-surface-2/60 sm:grid-cols-[minmax(0,1fr)_9rem_11rem] sm:items-center"
                  >
                    <span className="grid min-w-0 gap-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <LtrIsland className="truncate text-[14px]">{u.email}</LtrIsland>
                        {u.role === "admin" ? <Badge tone="primary">{t("admin")}</Badge> : null}
                        {u.status === "active" ? null : <StatusBadge status={u.status} />}
                      </span>
                      <span className="truncate text-[13px] text-fg-subtle">
                        {u.name ? (
                          <>
                            <bdi>{u.name}</bdi>
                            {" · "}
                          </>
                        ) : null}
                        {t("joined", { when: ago(u.createdAt, locale) })}
                      </span>
                    </span>
                    <span className="text-[14px]">
                      {(locale === "ar" ? u.planAr : u.planEn) ?? t("filter.free")}
                      {u.expiresAt && u.priceCents ? <span className="block text-[13px] text-fg-subtle">{t("ends", { when: ago(u.expiresAt, locale) })}</span> : null}
                    </span>
                    <span className="grid gap-1.5">
                      {pct === null ? null : (
                        <>
                          <span className="tabular text-[13px] text-fg-muted">{t("used", { pct })}</span>
                          <Progress value={pct} label={t("used", { pct })} level={pct >= 95 ? "critical" : pct >= 80 ? "warn" : "ok"} />
                        </>
                      )}
                    </span>
                  </LocaleLink>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <p className="text-[13px] text-fg-subtle">{t("shown", { shown: rows.length, total })}</p>
    </div>
  );
}
