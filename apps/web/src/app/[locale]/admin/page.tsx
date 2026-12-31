import { getTranslations } from "next-intl/server";
import { JobList, type JobRow } from "@/components/jobs-client";
import { adminButton } from "@/components/admin-ui";
import { LocaleLink } from "@/components/locale-link";
import { LtrIsland } from "@/components/ltr-island";
import { Card } from "@/components/ui/primitives";
import { adminStats, endingSoon } from "@/lib/adminStats";
import { ago, shortDate } from "@/lib/ago";
import { listAttention } from "@/lib/attention";
import { listJobs, type JobId } from "@/lib/automation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { formatPrice } from "@/lib/money";

/** Admin home (docs/plan/08): what needs me, how it is going, what runs by itself. */
export default async function AdminHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminHome");
  const handle = db().db;
  const [attention, stats, ending, jobs] = await Promise.all([listAttention(handle), adminStats(handle), endingSoon(handle), listJobs(handle)]);
  const urgent = attention.some((a) => a.level === "urgent");
  const jobName = (id: string) => t(`jobs.${id as JobId}.name`);

  const jobRows: JobRow[] = jobs.map((job) => {
    const when = job.lastRunAt ? ago(job.lastRunAt, locale) : null;
    const count = Number(job.detail.added ?? job.detail.closed ?? job.detail.sent ?? 0);
    let result = t("jobNever");
    if (!job.enabled) result = t("jobOff");
    else if (!job.runs) result = t("jobOn");
    else if (job.ok === false) result = t("jobFailed", { when: when ?? "" });
    else if (when && job.id === "releases" && typeof job.detail.tag === "string") result = t("jobReleases", { when, tag: job.detail.tag });
    else if (when && count > 0) result = t("jobDid", { when, what: t(`jobCount.${job.id as "models"}`, { count }) });
    else if (when) result = t("jobQuiet", { when });
    return { id: job.id, name: jobName(job.id), does: t(`jobs.${job.id}.does`), result, failed: job.enabled && job.ok === false, enabled: job.enabled, runs: job.runs };
  });

  const numbers: { label: string; value: string; note?: string; href?: string }[] = [
    {
      label: t("income"),
      value: stats.income.length ? stats.income.map((i) => formatPrice(i.minor, i.currency)).join(" + ") : formatPrice(0, "INR"),
      href: "/admin/payments?filter=all",
    },
    { label: t("paying"), value: stats.paying.toLocaleString("en-US"), href: "/admin/users?filter=paying" },
    { label: t("newUsers"), value: stats.newUsers.toLocaleString("en-US"), note: t("ofAll", { count: stats.users }), href: "/admin/users" },
    { label: t("requests"), value: stats.requests24h.toLocaleString("en-US"), note: t("failed", { pct: stats.failedPct }) },
  ];
  const peak = Math.max(1, ...stats.days.map((d) => d.requests));

  return (
    <div className="grid gap-10">
      <section aria-labelledby="needs" className="grid gap-4">
        <h1 id="needs" className="text-scale-xl font-semibold">
          {attention.length === 0 ? t("allGood") : urgent ? t("needsNow") : t("needsYou", { count: attention.length })}
        </h1>
        {attention.length === 0 ? (
          <p className="max-w-prose text-[15px] leading-7 text-fg-muted">{t("allGoodBody")}</p>
        ) : (
          <Card>
            <ul data-testid="attention">
              {attention.map((item) => (
                <li key={item.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border px-5 py-4 first:border-t-0">
                  <div className="grid min-w-0 flex-1 basis-64 gap-0.5">
                    <p className="flex items-center gap-2 text-[15px] font-medium">
                      {item.level === "urgent" ? (
                        <span className="rounded-sm bg-danger px-1.5 py-0.5 text-[12px] font-semibold text-white">{t("urgent")}</span>
                      ) : null}
                      {t(`attention.${item.kind}.title`, item.values)}
                    </p>
                    <p className="text-[13px] leading-6 text-fg-muted">
                      {t(`attention.${item.kind}.body`, item.kind === "jobFailed" ? { job: jobName(String(item.values.job)) } : item.values)}
                    </p>
                  </div>
                  <LocaleLink locale={locale} href={item.href} className={item.level === "urgent" ? adminButton.primary : adminButton.secondary}>
                    {t(`attention.${item.kind}.do`)}
                  </LocaleLink>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section aria-labelledby="numbers" className="grid gap-4">
        <h2 id="numbers" className="text-scale-md font-semibold">
          {t("numbers")}
        </h2>
        <Card>
          <dl className="grid grid-cols-2 lg:grid-cols-4">
            {numbers.map((n, i) => (
              <div key={n.label} className={`grid content-start gap-1 p-5 ${i % 2 ? "border-s border-border" : ""} ${i > 1 ? "border-t border-border lg:border-t-0" : ""} ${i === 2 ? "lg:border-s" : ""}`}>
                <dt className="text-[13px] text-fg-muted">
                  {n.href ? (
                    <LocaleLink locale={locale} href={n.href} className="underline-offset-4 hover:text-primary hover:underline">
                      {n.label}
                    </LocaleLink>
                  ) : (
                    n.label
                  )}
                </dt>
                <dd className="tabular text-scale-lg font-semibold">
                  <bdi>{n.value}</bdi>
                </dd>
                {n.note ? <dd className="text-[13px] text-fg-subtle">{n.note}</dd> : null}
              </div>
            ))}
          </dl>
          <figure className="grid gap-3 border-t border-border p-5">
            <figcaption className="text-[13px] text-fg-muted">{t("chart")}</figcaption>
            {/* Time runs left to right in both languages, like the charts on the customer's pages. */}
            <ol dir="ltr" className="flex h-28 items-end gap-1 sm:gap-2">
              {stats.days.map((d, i) => (
                <li key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.day}: ${d.requests.toLocaleString("en-US")}`}>
                  <span className="sr-only">
                    {d.day}: {d.requests}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`block rounded-t-[4px] ${i === stats.days.length - 1 ? "bg-primary" : "bg-primary/35 group-hover:bg-primary/60"}`}
                    style={{ height: `${d.requests ? Math.max(3, (d.requests / peak) * 100) : 1}%` }}
                  />
                </li>
              ))}
            </ol>
            <div dir="ltr" className="tabular flex justify-between text-[12px] text-fg-subtle" aria-hidden="true">
              <span dir="auto">{shortDate(new Date(stats.days[0]!.day), locale)}</span>
              <span dir="auto">{t("today")}</span>
            </div>
          </figure>
        </Card>
      </section>

      {ending.length > 0 ? (
        <section aria-labelledby="ending" className="grid gap-4">
          <h2 id="ending" className="text-scale-md font-semibold">
            {t("ending")}
          </h2>
          <Card>
            <ul>
              {ending.map((row) => (
                <li key={row.userId} className="border-t border-border first:border-t-0">
                  <LocaleLink locale={locale} href={`/admin/users/${row.userId}`} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-0.5 px-5 py-2.5 text-[14px] hover:bg-surface-2/60">
                    <LtrIsland className="min-w-0 truncate">{row.email}</LtrIsland>
                    <span className="text-fg-muted">{locale === "ar" ? row.nameAr : row.nameEn}</span>
                    <span className="ms-auto text-fg-muted">{ago(row.expiresAt, locale)}</span>
                  </LocaleLink>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

      <section id="jobs" aria-labelledby="jobs-title" className="grid scroll-mt-20 gap-4">
        <div className="grid gap-1.5">
          <h2 id="jobs-title" className="text-scale-md font-semibold">
            {t("byItself")}
          </h2>
          <p className="max-w-prose text-[14px] leading-7 text-fg-muted">{t("byItselfBody")}</p>
        </div>
        <Card>
          <JobList jobs={jobRows} />
        </Card>
      </section>
    </div>
  );
}
