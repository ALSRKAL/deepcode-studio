"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { refreshRatesAction, saveRegionAction, type RegionActionState } from "@/actions/regions";
import type { RegionId } from "@/lib/regions";

export interface RegionFormValue {
  id: RegionId;
  currency: string;
  perUsd: number | null;
  markupPct: number;
  enabled: boolean;
  autoRate: boolean;
  rateDate: string | null;
  rateError: string | null;
  /** The plans' prices in this region, even while it is off. */
  preview: string[];
}

const input = "h-9 w-28 rounded-sm border border-border bg-surface px-2 text-[14px] disabled:opacity-60";
const button = "inline-flex h-9 items-center rounded-sm border border-border px-3 text-[14px] hover:bg-surface-2 disabled:opacity-60";

export function RegionForm({ region }: { region: RegionFormValue }) {
  const t = useTranslations("priceRegions");
  const p = useTranslations("pricing");
  const [state, action, pending] = useActionState<RegionActionState, FormData>(saveRegionAction, {});
  const fixed = region.id === "WORLD";
  return (
    <form action={action} className="grid gap-3 border-t border-border py-4 first:border-t-0" data-testid={`region-${region.id}`}>
      <input type="hidden" name="id" value={region.id} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[14px] font-medium">{p(`regions.${region.id}`)}</p>
        <p className="text-[13px] text-fg-muted" dir="ltr">
          {region.preview.join(" · ") || "—"}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4 text-[13px]">
        {fixed ? null : (
          <label className="grid gap-1">
            <span className="text-fg-muted">{t("rate", { currency: region.currency })}</span>
            <input name="perUsd" type="number" step="any" min="0" dir="ltr" className={input} defaultValue={region.perUsd ?? ""} key={region.perUsd} />
          </label>
        )}
        <label className="grid gap-1">
          <span className="text-fg-muted">{t("markup")}</span>
          <input name="markupPct" type="number" min="0" max="200" step="1" dir="ltr" className={input} defaultValue={region.markupPct} disabled={region.id === "IN"} />
        </label>
        {fixed ? null : (
          <label className="flex h-9 items-center gap-2">
            <input type="checkbox" name="autoRate" defaultChecked={region.autoRate} className="size-4" /> {t("auto")}
          </label>
        )}
        {region.id === "IN" ? null : (
          <label className="flex h-9 items-center gap-2">
            <input type="checkbox" name="enabled" defaultChecked={region.enabled} className="size-4" /> {t("show")}
          </label>
        )}
        <button type="submit" className={button} disabled={pending}>
          {t("save")}
        </button>
        {state.ok ? <span role="status" className="self-center text-success">✓ {t("saved")}</span> : null}
        {state.error ? <span role="alert" className="self-center text-danger">{t(state.error === "bad_rate" ? "badRate" : "failed")}</span> : null}
      </div>
      {region.rateDate ? <p className="text-[12px] text-fg-subtle">{t("rateDate", { date: region.rateDate })}</p> : null}
      {region.rateError ? (
        <p className="text-[12px] text-danger">
          {t("rateProblem")} <bdi dir="ltr">{region.rateError}</bdi>
        </p>
      ) : null}
    </form>
  );
}

export function RefreshRatesButton() {
  const t = useTranslations("priceRegions");
  const [state, action, pending] = useActionState<RegionActionState, FormData>(refreshRatesAction, {});
  return (
    <form action={action} className="flex items-center gap-3">
      <button type="submit" className={button} disabled={pending}>
        {t("refresh")}
      </button>
      {state.ok ? <span role="status" className="text-[13px] text-success">✓</span> : null}
    </form>
  );
}
