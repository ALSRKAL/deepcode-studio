"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  addNoticeAction,
  findLightUpdatesAction,
  setAgentNoteAction,
  setFeatureAction,
  setLightUpdateAction,
  setTestersAction,
  stopNoticeAction,
  type ControlState,
} from "@/actions/control";
import { adminButton } from "@/components/admin-ui";

type Action = (prev: ControlState, form: FormData) => Promise<ControlState>;

const field = "w-full rounded-sm border border-border bg-surface px-3 text-[14px] placeholder:text-fg-subtle";
const label = "grid gap-1.5 text-[14px]";
const small =
  "inline-flex h-9 items-center rounded-sm border border-border-strong px-3 text-[13px] transition-colors duration-200 ease-out hover:bg-surface-2 disabled:opacity-60";

function Outcome({ state, done }: { state: ControlState; done?: string }) {
  const t = useTranslations("adminControl");
  if (state.error) {
    return (
      <p role="alert" className="text-[13px] text-danger">
        {t.has(`errors.${state.error}`) ? t(`errors.${state.error}`) : t("errors.invalid_input")}
      </p>
    );
  }
  return state.ok && done ? (
    <p role="status" className="text-[13px] text-success">
      {done}
    </p>
  ) : null;
}

export function FeatureSwitches({ features }: { features: { id: string; on: boolean }[] }) {
  return (
    <ul className="grid overflow-hidden sm:grid-cols-2">
      {features.map((feature) => (
        <Feature key={feature.id} {...feature} />
      ))}
    </ul>
  );
}

function Feature({ id, on }: { id: string; on: boolean }) {
  const t = useTranslations("adminControl");
  const [state, action, pending] = useActionState<ControlState, FormData>(setFeatureAction, {});
  const labelId = `feature-${id}`;
  return (
    <li className="-mt-px flex items-center gap-4 border-t border-border px-5 py-3" data-testid={labelId}>
      <div className="grid min-w-0 flex-1">
        <span id={labelId} className="text-[15px] font-medium">
          {t(`feature.${id}`)}
        </span>
        <span className={`text-[13px] ${on ? "text-fg-subtle" : "text-danger"}`}>{on ? t("on") : t("off")}</span>
        <Outcome state={state} />
      </div>
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="on" value={String(!on)} />
        <button
          type="submit"
          role="switch"
          aria-checked={on}
          aria-labelledby={labelId}
          disabled={pending}
          className={`relative h-7 w-12 rounded-full border transition-colors duration-200 ease-out disabled:opacity-60 ${
            on ? "border-primary bg-primary" : "border-border-strong bg-surface-2"
          }`}
        >
          <span
            className={`absolute top-1/2 size-5 -translate-y-1/2 rounded-full transition-[inset-inline-start] duration-200 ease-out ${
              on ? "start-[1.45rem] bg-white" : "start-[0.15rem] bg-fg-subtle"
            }`}
          />
        </button>
      </form>
    </li>
  );
}

export function FindLightUpdates() {
  const t = useTranslations("adminControl");
  const [state, action, pending] = useActionState<ControlState, FormData>(findLightUpdatesAction, {});
  return (
    <form action={action} className="grid justify-items-start gap-2">
      <button type="submit" disabled={pending} aria-busy={pending} className={adminButton.secondary}>
        {pending ? t("lightFinding") : t("lightFind")}
      </button>
      <Outcome state={state} done={t("lightFound", { count: state.added ?? 0 })} />
    </form>
  );
}

/** Only the steps that make sense from here: testers, then a bigger share, or stop. */
export function LightUpdateSteps({ id, status, shares }: { id: string; status: "draft" | "testers" | "live"; shares: number[] }) {
  const t = useTranslations("adminControl");
  const [state, action, pending] = useActionState<ControlState, FormData>(setLightUpdateAction, {});
  const step = (values: { status: string; percent?: number }, text: string, strong = false) => (
    <form action={action} key={text}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={values.status} />
      <input type="hidden" name="percent" value={values.percent ?? 0} />
      <button type="submit" disabled={pending} className={strong ? adminButton.primary : small}>
        {text}
      </button>
    </form>
  );
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" ? step({ status: "testers" }, t("toTesters"), true) : null}
        {status !== "draft"
          ? shares.map((percent, i) =>
              step({ status: "live", percent }, percent === 100 ? t("toAll") : t("toShare", { percent }), i === 0),
            )
          : null}
        {status !== "draft" ? step({ status: "stopped" }, t("stop")) : null}
      </div>
      <Outcome state={state} />
    </div>
  );
}

function TextForm({ action, name, value, rows, ltr, hint }: { action: Action; name: string; value: string; rows: number; ltr?: boolean; hint: string }) {
  const t = useTranslations("adminControl");
  const [state, submit, pending] = useActionState<ControlState, FormData>(action, {});
  return (
    <form action={submit} className="grid gap-3">
      <label className={label}>
        <span className="text-[13px] leading-6 text-fg-muted">{hint}</span>
        <textarea name={name} defaultValue={value} rows={rows} dir={ltr ? "ltr" : "auto"} className={`${field} py-2 leading-7`} />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} aria-busy={pending} className={adminButton.primary}>
          {t("save")}
        </button>
        <Outcome state={state} done={t("saved")} />
      </div>
    </form>
  );
}

export function TestersForm({ emails }: { emails: string[] }) {
  const t = useTranslations("adminControl");
  return <TextForm action={setTestersAction} name="emails" value={emails.join("\n")} rows={4} ltr hint={t("testersHint")} />;
}

export function AgentNoteForm({ value }: { value: string }) {
  const t = useTranslations("adminControl");
  return <TextForm action={setAgentNoteAction} name="text" value={value} rows={7} hint={t("noteHint")} />;
}

export function NoticeForm() {
  const t = useTranslations("adminControl");
  const [state, action, pending] = useActionState<ControlState, FormData>(addNoticeAction, {});
  return (
    <form action={action} className="grid gap-3">
      <label className={label}>
        <span className="text-fg-muted">{t("noticeAr")}</span>
        <input name="textAr" dir="rtl" required minLength={3} maxLength={300} className={`${field} h-10`} />
      </label>
      <label className={label}>
        <span className="text-fg-muted">{t("noticeEn")}</span>
        <input name="textEn" dir="ltr" required minLength={3} maxLength={300} className={`${field} h-10`} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          <span className="text-fg-muted">{t("noticeTone")}</span>
          <select name="tone" defaultValue="info" className={`${field} h-10`}>
            <option value="info">{t("toneInfo")}</option>
            <option value="warning">{t("toneWarning")}</option>
          </select>
        </label>
        <label className={label}>
          <span className="text-fg-muted">{t("noticeDays")}</span>
          <input name="days" type="number" min={1} max={90} defaultValue={7} required className={`${field} h-10`} />
        </label>
        <label className={label}>
          <span className="text-fg-muted">{t("noticeLink")}</span>
          <input name="linkPath" dir="ltr" placeholder="/pricing" className={`${field} h-10`} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} aria-busy={pending} className={adminButton.primary}>
          {t("noticeAdd")}
        </button>
        <Outcome state={state} done={t("saved")} />
      </div>
    </form>
  );
}

export function StopNotice({ id }: { id: string }) {
  const t = useTranslations("adminControl");
  const [state, action, pending] = useActionState<ControlState, FormData>(stopNoticeAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={small}>
        {t("noticeStop")}
      </button>
      <Outcome state={state} />
    </form>
  );
}
