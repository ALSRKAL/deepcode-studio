"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { REGION_IDS, isRegionId, pickRegion, regionFromTimeZone, type RegionId, type RegionPrices } from "@/lib/regions";

/**
 * Prices by country. The server sends every region's price, so public pages stay the same for
 * everyone; the browser shows the visitor's own, from their time zone or their choice.
 * Payment is in rupees over UPI, so a converted price always says what will be charged.
 */
const STORAGE_KEY = "price-region";
const listeners = new Set<() => void>();
let chosen: RegionId | null = null;

function currentRegion(): RegionId {
  if (chosen) return chosen;
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; the time zone still works.
  }
  chosen = isRegionId(saved) ? saved : regionFromTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  return chosen;
}

function chooseRegion(id: RegionId): void {
  chosen = id;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // The choice still holds for this visit.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function available(prices: RegionPrices): RegionId[] {
  return REGION_IDS.filter((id) => prices[id] !== undefined);
}

function useRegion(prices: RegionPrices): RegionId {
  const wanted = useSyncExternalStore<RegionId>(subscribe, currentRegion, () => "IN");
  return pickRegion(wanted, available(prices));
}

/** Keeps "₹299" in order inside an Arabic sentence. */
const isolate = (price: string) => `\u2066${price}\u2069`;

export function RegionalPrice({ prices, className = "", showCharge = false }: { prices: RegionPrices; className?: string; showCharge?: boolean }) {
  const t = useTranslations("pricing");
  const region = useRegion(prices);
  return (
    <>
      <span dir="ltr" className={`tabular ${className}`} data-testid="regional-price">
        {prices[region] ?? prices.IN}
      </span>
      {showCharge && region !== "IN" ? (
        <span className="order-last basis-full text-[12px] text-fg-subtle">{t("chargedInInr", { price: isolate(prices.IN ?? "") })}</span>
      ) : null}
    </>
  );
}

/** Country choice and the note under the plans. Nothing extra when no region is on. */
export function RegionPicker({ prices }: { prices: RegionPrices }) {
  const t = useTranslations("pricing");
  const region = useRegion(prices);
  const options = available(prices);
  if (options.length < 2) return <p>{t("taxNote")}</p>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-fg-muted">
      <label className="flex items-center gap-2">
        {t("priceCountry")}
        <select
          value={region}
          onChange={(event) => {
            if (isRegionId(event.target.value)) chooseRegion(event.target.value);
          }}
          className="h-9 rounded-sm border border-border bg-surface px-2 text-[14px] text-fg"
        >
          {options.map((id) => (
            <option key={id} value={id}>
              {t(`regions.${id}`)}
            </option>
          ))}
        </select>
      </label>
      {region === "IN" ? (
        <p>{t("taxNote")}</p>
      ) : (
        <p>
          {t("convertedNote")}{" "}
          <a href="https://www.exchangerate-api.com" rel="noopener" className="underline underline-offset-2">
            Rates By Exchange Rate API
          </a>
        </p>
      )}
    </div>
  );
}
