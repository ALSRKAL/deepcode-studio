"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { adminButton } from "@/components/admin-ui";
import {
  registerReleaseAction,
  publishReleaseAction,
  importGithubReleaseAction,
  type ReleaseState,
} from "@/actions/releases";

const input =
  "h-10 rounded-sm border border-border bg-surface px-3 text-[14px] placeholder:text-fg-subtle disabled:opacity-50";
const label = "grid gap-1.5 text-[14px]";

/** One press publishes the build the hourly check found; any other version is a field away. */
export function ImportReleaseForm({ ready }: { ready: string | null }) {
  const t = useTranslations("adminReleases");
  const a = useTranslations("admin");
  const [state, action, pending] = useActionState<ReleaseState, FormData>(importGithubReleaseAction, {});
  return (
    <div className="grid gap-3">
      {ready ? (
        <form action={action}>
          <input type="hidden" name="tag" value={ready} />
          <input type="hidden" name="channel" value="stable" />
          <button type="submit" disabled={pending} aria-busy={pending} className={adminButton.primary}>
            {pending ? t("publishing") : t("publish", { tag: ready })}
          </button>
        </form>
      ) : null}
      <details>
        <summary className="w-fit cursor-pointer text-[14px] text-fg-muted underline-offset-4 hover:text-fg hover:underline">{t("other")}</summary>
        <form action={action} className="mt-3 flex flex-wrap items-end gap-3">
          <label className={label}>
            <span className="text-fg-muted">{t("tag")}</span>
            <input name="tag" required placeholder="v0.1.0" className={`${input} w-40 font-mono`} dir="ltr" />
          </label>
          <label className={label}>
            <span className="text-fg-muted">{a("channel")}</span>
            <select name="channel" className={input} defaultValue="stable">
              <option value="stable">{t("stable")}</option>
              <option value="preview">{t("preview")}</option>
            </select>
          </label>
          <button type="submit" disabled={pending} className={adminButton.secondary}>
            {t("publishOther")}
          </button>
        </form>
      </details>
      {state.error ? (
        <p role="alert" className="text-[13px] text-danger">
          {a.has(`errors.${state.error}`) ? a(`errors.${state.error}`) : state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p role="status" className="text-[13px] text-success">
          {a("importReleaseDone", { count: state.imported ?? 0, tag: state.tag ?? "" })}
        </p>
      ) : null}
    </div>
  );
}

export function PublishBuildButton({ id }: { id: string }) {
  const t = useTranslations("admin");
  const [state, action, pending] = useActionState<ReleaseState, FormData>(publishReleaseAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="inline-flex h-9 items-center rounded-sm border border-border-strong px-3 text-[13px] hover:bg-surface-2 disabled:opacity-60">
        {t("publish")}
      </button>
      {state.error ? <span className="text-[13px] text-danger">{state.error}</span> : null}
    </form>
  );
}

export function ReleaseForms() {
  const t = useTranslations("admin");
  const [reg, regAction] = useActionState<ReleaseState, FormData>(registerReleaseAction, {});
  return (
      <form action={regAction} className="grid gap-3 max-w-2xl">
        {reg.error ? <p role="alert" className="text-[13px] text-danger">{reg.error}</p> : null}
        {reg.ok ? <p role="status" className="text-[13px] text-success">✓</p> : null}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className={label}>
            <span className="text-fg-muted">{t("version")}</span>
            <input name="version" required placeholder="1.0.0" className={`${input} font-mono`} />
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("channel")}</span>
            <select name="channel" className={input} defaultValue="stable">
              <option value="stable">stable</option>
              <option value="preview">preview</option>
            </select>
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("platform")}</span>
            <select name="platform" className={input} defaultValue="linux">
              <option value="win">win</option>
              <option value="mac">mac</option>
              <option value="linux">linux</option>
            </select>
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("arch")}</span>
            <select name="arch" className={input} defaultValue="x64">
              <option value="x64">x64</option>
              <option value="arm64">arm64</option>
            </select>
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("fileKind")}</span>
            <select name="fileKind" className={input} defaultValue="AppImage">
              <option value="exe">exe</option>
              <option value="dmg">dmg</option>
              <option value="zip">zip</option>
              <option value="AppImage">AppImage</option>
              <option value="deb">deb</option>
            </select>
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("size")}</span>
            <input name="sizeBytes" type="number" min={0} required className={input} />
          </label>
          <label className={`${label} col-span-2`}>
            <span className="text-fg-muted">{t("url")}</span>
            <input name="url" required dir="ltr" className={`${input} font-mono`} placeholder="https://cdn.example/…/.AppImage" />
          </label>
          <label className={`${label} col-span-2`}>
            <span className="text-fg-muted">{t("sha")}</span>
            <input name="sha256" required pattern="[0-9a-f]{64}" dir="ltr" className={`${input} font-mono`} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            <span className="text-fg-muted">{t("notes")} (en)</span>
            <input name="notesEn" className={input} />
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("notes")} (ar)</span>
            <input name="notesAr" className={input} />
          </label>
        </div>
        <button type="submit" className="h-9 rounded-sm bg-primary px-4 text-[14px] text-primary-fg font-medium hover:bg-primary-hover justify-self-start">
          {t("registerRelease")}
        </button>
      </form>
  );
}
