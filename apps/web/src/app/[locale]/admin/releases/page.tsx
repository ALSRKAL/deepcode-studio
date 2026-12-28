import { desc } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { releases } from "@deepcode/db";
import { Fold, PageHead } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import { LocaleLink } from "@/components/locale-link";
import { ImportReleaseForm, PublishBuildButton, ReleaseForms } from "@/components/releases-client";
import { Badge, Card } from "@/components/ui/primitives";
import { ago } from "@/lib/ago";
import { listJobs } from "@/lib/automation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { isNewerVersion, publishedVersion } from "@/lib/releasePublish";

/** App releases: what customers download now, and the one press that publishes the next (docs/plan/08). */
export default async function AdminReleasesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminReleases");
  const handle = db().db;
  const [rows, jobs, live] = await Promise.all([handle.select().from(releases).orderBy(desc(releases.createdAt)), listJobs(handle), publishedVersion(handle)]);
  const found = jobs.find((j) => j.id === "releases")?.detail.tag;
  const ready = typeof found === "string" && isNewerVersion(found, live) ? found : null;
  const auto = jobs.find((j) => j.id === "release_publish")?.enabled ?? false;
  const versions = [...new Map(rows.map((r) => [`${r.version}:${r.channel}`, rows.filter((x) => x.version === r.version && x.channel === r.channel)])).values()];

  return (
    <div className="grid gap-8">
      <PageHead title={t("title")} intro={t("intro")} />
      <Card className="grid gap-4 p-5" accent>
        <p className="text-[15px] leading-7">
          {live ? t("live", { version: live }) : t("none")} {ready ? <strong className="font-semibold">{t("ready", { tag: ready })}</strong> : t("upToDate")}
        </p>
        <ImportReleaseForm ready={ready} />
        <p className="text-[13px] leading-6 text-fg-muted">
          {auto ? t("autoOn") : t("autoOff")}{" "}
          <LocaleLink locale={locale} href="/admin#jobs" className="text-primary underline-offset-4 hover:underline">
            {t("autoChange")}
          </LocaleLink>
        </p>
      </Card>
      {versions.length > 0 ? (
        <Card>
          {versions.map((builds) => {
            const first = builds[0]!;
            return (
              <Fold
                key={first.id}
                summary={
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <bdi className="tabular text-[15px] font-medium">{first.version}</bdi>
                    {first.channel === "stable" ? null : <Badge tone="warning">{t("preview")}</Badge>}
                    <StatusBadge status={builds.every((b) => b.publishedAt) ? "published" : "draft"} />
                    <span className="text-[13px] text-fg-muted">
                      {t("files", { count: builds.length })} · {ago(first.publishedAt ?? first.createdAt, locale)}
                    </span>
                  </span>
                }
              >
                <ul className="grid gap-2 text-[14px]">
                  {builds.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <bdi dir="ltr" className="font-mono text-[13px]">
                        {b.platform} {b.arch} .{b.fileKind}
                      </bdi>
                      <bdi dir="ltr" className="tabular text-[13px] text-fg-muted">
                        {(Number(b.sizeBytes) / 1024 / 1024).toFixed(1)} MB
                      </bdi>
                      <bdi dir="ltr" className="font-mono text-[12px] text-fg-subtle" title={b.sha256}>
                        {b.sha256.slice(0, 12)}…
                      </bdi>
                      {b.publishedAt ? null : <PublishBuildButton id={b.id} />}
                    </li>
                  ))}
                </ul>
              </Fold>
            );
          })}
        </Card>
      ) : null}
      <Card>
        <Fold summary={<span className="text-[14px] text-fg-muted">{t("manual")}</span>}>
          <ReleaseForms />
        </Fold>
      </Card>
    </div>
  );
}
