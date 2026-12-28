/**
 * Prices by country: the pure part, shared by the server and the browser.
 * Rates come from lib/exchangeRates.ts; the admin edits regions on /admin/plans.
 */
export const REGION_IDS = ["IN", "SA", "YE_SANAA", "YE_ADEN", "WORLD"] as const;
export type RegionId = (typeof REGION_IDS)[number];

/** Prices shown to a visitor, by region. A region that is off is absent. */
export type RegionPrices = Partial<Record<RegionId, string>>;

export interface RegionRate {
  id: string;
  currency: string;
  perUsd: number | null;
  markupPct: number;
  enabled: boolean;
}

export function isRegionId(value: unknown): value is RegionId {
  return (REGION_IDS as readonly unknown[]).includes(value);
}

/** Rounds up to a price people expect to read in that currency. */
export function roundPrice(amount: number, currency: string): number {
  // Without this, 48.000000001 would round up to 49.
  const value = Number(amount.toFixed(6));
  if (currency === "USD") return Math.max(0.99, Math.ceil(value - 0.99) + 0.99);
  if (currency === "YER") return Math.ceil(value / 50) * 50;
  return Math.ceil(value);
}

/** Price in minor units of the region's currency, or null when it cannot be worked out. */
export function regionalPrice(
  plan: { priceCents: number; currency: string },
  region: RegionRate,
  inrPerUsd: number | null,
): { amountMinor: number; currency: string } | null {
  if (plan.priceCents === 0) return { amountMinor: 0, currency: region.currency };
  const base = plan.currency.toUpperCase();
  const planPerUsd = base === "USD" ? 1 : base === "INR" ? inrPerUsd : null;
  if (!planPerUsd || !region.perUsd) return null;
  const local = (plan.priceCents / 100 / planPerUsd) * region.perUsd * (1 + region.markupPct / 100);
  return { amountMinor: Math.round(roundPrice(local, region.currency) * 100), currency: region.currency };
}

/**
 * The visitor's region from their device's time zone: no address lookup and nothing sent
 * anywhere. Only a first guess; the visitor can change it.
 */
export function regionFromTimeZone(timeZone: string | undefined): RegionId {
  switch (timeZone) {
    case "Asia/Kolkata":
    case "Asia/Calcutta":
      return "IN";
    case "Asia/Riyadh":
      return "SA";
    case "Asia/Aden":
      return "YE_SANAA";
    default:
      return "WORLD";
  }
}

/** A Yemeni visitor falls back to the other Yemeni rate before the INR price. */
export function pickRegion(wanted: RegionId, available: readonly RegionId[]): RegionId {
  if (available.includes(wanted)) return wanted;
  if (wanted === "YE_SANAA" && available.includes("YE_ADEN")) return "YE_ADEN";
  if (wanted === "YE_ADEN" && available.includes("YE_SANAA")) return "YE_SANAA";
  return "IN";
}
