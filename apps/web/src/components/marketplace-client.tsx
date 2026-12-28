"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Fold } from "@/components/admin-ui";
import { Card } from "@/components/ui/primitives";
import {
  uploadSkillAction,
  publishSkillAction,
  unpublishSkillAction,
  saveMcpPresetAction,
  publishMcpPresetAction,
  unpublishMcpPresetAction,
  type MarketplaceState,
} from "@/actions/marketplace";

const input =
  "h-10 w-full min-w-0 rounded-sm border border-border bg-surface px-3 text-[14px] placeholder:text-fg-subtle disabled:opacity-50";
const label = "grid gap-1.5 text-[14px]";

function Feedback({ state }: { state: MarketplaceState }) {
  const t = useTranslations("admin");
  if (state.error === "executables_need_confirmation") {
    return <p role="alert" className="text-[13px] text-warning">{t("archiveExecutables")}</p>;
  }
  const known = { archive_format: "archiveFormat", invalid_skill_md: "archiveSkillMd" } as const;
  const text = known[state.error as keyof typeof known];
  if (state.error) return <p role="alert" className="text-[13px] text-danger">{text ? t(text) : state.error}</p>;
  if (state.ok) return <p role="status" className="text-[13px] text-success">✓</p>;
  return null;
}

export function MarketplaceForms() {
  const t = useTranslations("admin");
  const c = useTranslations("common");
  const [upload, uploadAction] = useActionState<MarketplaceState, FormData>(uploadSkillAction, {});
  const [preset, presetAction] = useActionState<MarketplaceState, FormData>(saveMcpPresetAction, {});

  return (
    <Card>
      <Fold summary={<span className="text-[15px] font-medium">{t("uploadSkill")}</span>}>
        <form action={uploadAction} className="grid max-w-2xl gap-3">
          <Feedback state={upload} />
          <label className={label}>
            <span className="text-fg-muted">slug</span>
            <input name="slug" required pattern="[a-z0-9][a-z0-9-]*" className={input} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              <span className="text-fg-muted">{t("nameEn")}</span>
              <input name="nameEn" required className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("nameAr")}</span>
              <input name="nameAr" required className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("descriptionEn")}</span>
              <input name="descriptionEn" required className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("descriptionAr")}</span>
              <input name="descriptionAr" required className={input} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              <span className="text-fg-muted">{t("version")}</span>
              <input name="version" required defaultValue="1.0.0" className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("minTier")}</span>
              <select name="minTier" className={input} defaultValue="free">
                <option value="free">free</option>
                <option value="starter">starter</option>
                <option value="pro">pro</option>
                <option value="team">team</option>
              </select>
            </label>
          </div>
          <label className={label}>
            <span className="text-fg-muted">{t("archive")}</span>
            <input name="archive" type="file" accept=".md,.tar,.tgz,.gz" required className={input} />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-fg-muted">
            <input name="hasExecutables" type="checkbox" value="confirmed" />
            {t("archiveExecutables")}
          </label>
          <button type="submit" className="h-9 rounded-sm bg-primary px-4 text-[14px] text-primary-fg font-medium hover:bg-primary-hover justify-self-start">
            {t("uploadSkill")}
          </button>
        </form>
      </Fold>
      <Fold summary={<span className="text-[15px] font-medium">{t("addMcp")}</span>}>
        <form action={presetAction} className="grid max-w-2xl gap-3">
          <Feedback state={preset} />
          <label className={label}>
            <span className="text-fg-muted">slug</span>
            <input name="slug" required pattern="[a-z0-9][a-z0-9-]*" className={input} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              <span className="text-fg-muted">{t("nameEn")}</span>
              <input name="nameEn" required className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("nameAr")}</span>
              <input name="nameAr" required className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("descriptionEn")}</span>
              <input name="descriptionEn" required className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("descriptionAr")}</span>
              <input name="descriptionAr" required className={input} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={label}>
              <span className="text-fg-muted">{t("version")}</span>
              <input name="version" required defaultValue="1.0.0" className={input} />
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("minTier")}</span>
              <select name="minTier" className={input} defaultValue="free">
                <option value="free">free</option>
                <option value="starter">starter</option>
                <option value="pro">pro</option>
                <option value="team">team</option>
              </select>
            </label>
            <label className={label}>
              <span className="text-fg-muted">{t("mcpTransport")}</span>
              <select name="transport" className={input} defaultValue="stdio">
                <option value="stdio">stdio</option>
                <option value="sse">sse</option>
                <option value="http">http</option>
              </select>
            </label>
          </div>
          <label className={label}>
            <span className="text-fg-muted">{t("mcpCommand")}</span>
            <input name="command" dir="ltr" className={`${input} font-mono`} placeholder="command (stdio)" />
          </label>
          <label className={label}>
            <span className="text-fg-muted">args</span>
            <input name="args" dir="ltr" className={`${input} font-mono`} placeholder="--flag value" />
          </label>
          <label className={label}>
            <span className="text-fg-muted">url (sse/http)</span>
            <input name="url" dir="ltr" className={`${input} font-mono`} />
          </label>
          <label className={label}>
            <span className="text-fg-muted">{t("mcpEnv")}</span>
            <input name="envNames" dir="ltr" className={`${input} font-mono`} placeholder="API_KEY, API_SECRET" />
          </label>
          <button type="submit" className="h-9 rounded-sm bg-primary px-4 text-[14px] text-primary-fg font-medium hover:bg-primary-hover justify-self-start">
            {c("save")}
          </button>
        </form>
      </Fold>
    </Card>
  );
}

/** Publish or hide the item of this row. */
export function MarketplaceSwitch({ kind, slug, published }: { kind: "skill" | "mcp"; slug: string; published: boolean }) {
  const t = useTranslations("admin");
  const run = kind === "skill" ? (published ? unpublishSkillAction : publishSkillAction) : published ? unpublishMcpPresetAction : publishMcpPresetAction;
  const [state, action, pending] = useActionState<MarketplaceState, FormData>(run, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="slug" value={slug} />
      <button type="submit" disabled={pending} className="inline-flex h-9 items-center rounded-sm border border-border-strong px-3 text-[13px] hover:bg-surface-2 disabled:opacity-60">
        {published ? t("unpublish") : t("publish")}
      </button>
      {state.error ? <Feedback state={state} /> : null}
    </form>
  );
}
