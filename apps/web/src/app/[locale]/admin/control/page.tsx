import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { REMOTE_FEATURE_IDS } from "@deepcode/shared";
import { Fold, PageHead } from "@/components/admin-ui";
import {
  AgentNoteForm,
  FeatureSwitches,
  FindLightUpdates,
  LightUpdateSteps,
  NoticeForm,
  StopNotice,
  TestersForm,
} from "@/components/control-client";
import { Badge, Card } from "@/components/ui/primitives";
import { LIGHT_SHARES, readSnapshot } from "@/lib/appControl";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";

const SHOWN_UPDATES = 10;

function Section({ title, hint, aside, children }: { title: string; hint: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid max-w-prose gap-1">
          <h2 className="text-scale-md font-semibold">{title}</h2>
          <p className="text-[14px] leading-7 text-fg-muted">{hint}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One page for changing the customers' app without a full version. */
export default async function AdminControlPage() {
  await requireAdmin();
  const t = await getTranslations("adminControl");
  const format = await getFormatter();
  const arabic = (await getLocale()) === "ar";
  const { control, notices, updates } = await readSnapshot(db().db);

  return (
    <div className="grid gap-10">
      <PageHead title={t("title")} intro={t("intro")} />

      <Section title={t("features")} hint={t("featuresHint")}>
        <Card>
          <FeatureSwitches features={REMOTE_FEATURE_IDS.map((id) => ({ id, on: !control.disabled.includes(id) }))} />
        </Card>
      </Section>

      <Section title={t("light")} hint={t("lightHint")} aside={<FindLightUpdates />}>
        <Card>
          {updates.length === 0 ? <p className="px-5 py-4 text-[14px] text-fg-muted">{t("lightNone")}</p> : null}
          <ul>
            {updates.slice(0, SHOWN_UPDATES).map((u) => {
              const everyone = u.status === "live" && u.percent === 100;
              return (
                <li key={u.id} data-testid={`light-${u.id}`} className="grid gap-3 border-t border-border px-5 py-4 first:border-t-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <bdi dir="ltr" className="font-mono text-[14px] font-medium">
                      {u.id}
                    </bdi>
                    <Badge tone={u.status === "live" ? "success" : u.status === "stopped" ? "danger" : "warning"}>
                      {everyone ? t("state.all") : t(`state.${u.status}`, { percent: u.percent })}
                    </Badge>
                    <span className="text-[13px] text-fg-subtle">
                      {t.rich("lightFor", { version: () => <bdi dir="ltr">{u.baseVersion}</bdi> })} · {t("lightSize", { size: (u.sizeBytes / 1024 / 1024).toFixed(1) })}
                    </span>
                  </div>
                  {u.notesAr || u.notesEn ? <p className="text-[14px] leading-7 text-fg-muted">{(arabic ? u.notesAr : u.notesEn) ?? u.notesAr ?? u.notesEn}</p> : null}
                  {u.status === "stopped" ? null : (
                    <LightUpdateSteps id={u.id} status={u.status} shares={LIGHT_SHARES.filter((s) => s > u.percent)} />
                  )}
                </li>
              );
            })}
          </ul>
          <Fold
            testId="testers"
            summary={
              <span className="text-[14px]">
                {t("testers")}{" "}
                <span className="text-fg-muted">
                  {control.testers.length ? t("testersCount", { count: control.testers.length }) : t("testersEmpty")}
                </span>
              </span>
            }
          >
            <TestersForm emails={control.testers} />
          </Fold>
        </Card>
      </Section>

      <Section title={t("notices")} hint={t("noticesHint")}>
        <Card>
          {notices.length === 0 ? <p className="px-5 py-4 text-[14px] text-fg-muted">{t("noticeNone")}</p> : null}
          <ul>
            {notices.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-3 border-t border-border px-5 py-3 first:border-t-0">
                <span className="grid min-w-0 flex-1 basis-64 gap-0.5">
                  <span className="text-[15px]">
                    <bdi>{n.textAr}</bdi>
                  </span>
                  <span className="text-[13px] text-fg-muted">
                    <bdi>{n.textEn}</bdi>
                  </span>
                </span>
                {n.userId ? <Badge tone="neutral">{t("noticeOne")}</Badge> : null}
                <Badge tone={n.tone === "warning" ? "warning" : "neutral"}>{n.tone === "warning" ? t("toneWarning") : t("toneInfo")}</Badge>
                {n.endsAt ? (
                  <span className="text-[13px] text-fg-subtle">{t("noticeUntil", { date: format.dateTime(n.endsAt, { dateStyle: "medium" }) })}</span>
                ) : null}
                <StopNotice id={n.id} />
              </li>
            ))}
          </ul>
          <Fold testId="notice-new" summary={<span className="text-[14px]">{t("noticeNew")}</span>}>
            <NoticeForm />
          </Fold>
        </Card>
      </Section>

      <Card>
        <Fold
          testId="agent-note"
          summary={
            <span className="text-[15px] font-medium">
              {t("note")}{" "}
              <span className="text-[14px] font-normal text-fg-muted">{control.agentNote ? t("noteSet") : t("noteEmpty")}</span>
            </span>
          }
        >
          <AgentNoteForm value={control.agentNote} />
        </Fold>
      </Card>
    </div>
  );
}
