import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { plans, priceRegions, type Database } from "@deepcode/db";
import { audit } from "./audit";
import { formatPrice } from "./money";
import { REGION_IDS, isRegionId, regionalPrice, type RegionId, type RegionPrices } from "./regions";

/**
 * Exchange rates for prices by country (owner request 2026-12-28).
 *
 * INR and SAR come from open.er-api.com (daily; its terms ask for a credit link on the page).
 * Its rial rate is the unused official one, so Yemen comes from sarfrates.com, which lists the
 * cash-market sell rates of Sana'a and Aden separately. That is a page, not an API: a value is
 * accepted only inside sane limits and near the last one, else the old rate stays and the
 * admin sees why.
 */
export type PriceRegion = typeof priceRegions.$inferSelect;
type Fetch = typeof fetch;

const OPEN_RATES_URL = "https://open.er-api.com/v6/latest/USD";
const YEMEN_RATES_URL = "https://sarfrates.com/yemen";
const FETCH_TIMEOUT_MS = 15_000;
const MAX_BODY_CHARS = 2_000_000;
/** A bigger move in one step is treated as a reading mistake; the admin can still set it. */
const MAX_STEP = 0.25;

const LIMITS: Record<RegionId, readonly [number, number]> = {
  IN: [50, 200],
  SA: [3.6, 3.9],
  YE_SANAA: [300, 1_200],
  YE_ADEN: [700, 5_000],
  WORLD: [1, 1],
};

export interface FoundRate {
  perUsd: number;
  date: string | null;
}

export function parseYemenRates(html: string): Partial<Record<"YE_SANAA" | "YE_ADEN", FoundRate>> {
  const text = html.replace(/<!--.*?-->/g, "").replace(/&#x27;|&#39;|&apos;|’/g, "'");
  const date = /Rates for ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(text)?.[1] ?? null;
  const out: Partial<Record<"YE_SANAA" | "YE_ADEN", FoundRate>> = {};
  for (const [id, city] of [["YE_ADEN", "Aden"], ["YE_SANAA", "Sana'a"]] as const) {
    // Table row: city, dollar buy, dollar sell, riyal buy, riyal sell.
    const row = new RegExp(`<tr[^>]*><td[^>]*>${city}</td><td[^>]*>[\\d,.]+</td><td[^>]*>([\\d,.]+)</td>`).exec(text);
    const perUsd = Number(row?.[1]?.replace(/,/g, ""));
    if (Number.isFinite(perUsd) && perUsd > 0) out[id] = { perUsd, date };
  }
  return out;
}

/** Why a fetched rate must not be used, or null when it is fine. */
export function rateProblem(id: RegionId, next: number, current: number | null): string | null {
  const [low, high] = LIMITS[id];
  if (!(next >= low && next <= high)) return `out_of_range:${next}`;
  if (current && Math.abs(next - current) / current > MAX_STEP) return `big_change:${next}`;
  return null;
}

async function read(url: string, fetchImpl: Fetch): Promise<string> {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "user-agent": "exchange-rate-check/1.0" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`http_${response.status}`);
  return (await response.text()).slice(0, MAX_BODY_CHARS);
}

async function fetchOpenRates(fetchImpl: Fetch): Promise<Partial<Record<RegionId, FoundRate>>> {
  const body = z
    .object({ result: z.literal("success"), time_last_update_utc: z.string(), rates: z.object({ INR: z.number(), SAR: z.number() }) })
    .parse(JSON.parse(await read(OPEN_RATES_URL, fetchImpl)));
  const date = new Date(body.time_last_update_utc);
  const day = Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
  return { IN: { perUsd: body.rates.INR, date: day }, SA: { perUsd: body.rates.SAR, date: day } };
}

export async function listRegions(handle: Database): Promise<PriceRegion[]> {
  const rows = await handle.select().from(priceRegions).orderBy(asc(priceRegions.id));
  return REGION_IDS.map((id) => rows.find((r) => r.id === id)).filter((r): r is PriceRegion => Boolean(r));
}

/** Reads both sources; a failed one leaves its regions at their last good rate. */
export async function refreshRates(handle: Database, fetchImpl: Fetch = fetch, now = new Date()): Promise<void> {
  const [open, yemen] = await Promise.allSettled([
    fetchOpenRates(fetchImpl),
    read(YEMEN_RATES_URL, fetchImpl).then(parseYemenRates),
  ]);
  for (const region of await listRegions(handle)) {
    if (!region.autoRate || !isRegionId(region.id) || region.id === "WORLD") continue;
    const source = region.id.startsWith("YE_") ? yemen : open;
    const found = source.status === "fulfilled" ? (source.value as Partial<Record<RegionId, FoundRate>>)[region.id] : undefined;
    const problem = found ? rateProblem(region.id, found.perUsd, region.perUsd) : source.status === "rejected" ? "unreachable" : "not_found";
    await handle
      .update(priceRegions)
      .set(problem || !found ? { rateError: problem, checkedAt: now } : { perUsd: found.perUsd, rateDate: found.date, rateError: null, checkedAt: now })
      // The admin may have switched to a manual rate while the pages loaded.
      .where(eq(priceRegions.id, region.id));
  }
}

/** Every plan's price in each region that is switched on, ready to show. */
export async function regionalPrices(
  handle: Database,
  rows: Array<Pick<typeof plans.$inferSelect, "id" | "priceCents" | "currency">>,
  opts: { includeOff?: boolean } = {},
): Promise<Record<string, RegionPrices>> {
  const regions = await listRegions(handle);
  const inrPerUsd = regions.find((r) => r.id === "IN")?.perUsd ?? null;
  const shown = regions.filter((r) => r.id !== "IN" && (r.enabled || opts.includeOff));
  return Object.fromEntries(
    rows.map((plan) => {
      const prices: RegionPrices = { IN: formatPrice(plan.priceCents, plan.currency) };
      for (const region of shown) {
        const price = regionalPrice(plan, region, inrPerUsd);
        if (price && isRegionId(region.id)) prices[region.id] = formatPrice(price.amountMinor, price.currency);
      }
      return [plan.id, prices];
    }),
  );
}

const RegionInput = z.object({
  id: z.enum(REGION_IDS),
  enabled: z.boolean(),
  autoRate: z.boolean(),
  markupPct: z.number().int().min(0).max(200),
  /** Used only when autoRate is off. */
  perUsd: z.number().positive().nullable(),
});

export async function saveRegion(
  handle: Database,
  actor: { id: string; ip?: string },
  input: z.input<typeof RegionInput>,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const parsed = RegionInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { id, enabled, markupPct, perUsd } = parsed.data;
  const autoRate = id === "WORLD" ? false : parsed.data.autoRate;
  const [low, high] = LIMITS[id];
  if (!autoRate && id !== "WORLD" && (perUsd === null || perUsd < low || perUsd > high)) return { ok: false, code: "bad_rate" };
  await handle
    .update(priceRegions)
    .set({
      enabled,
      markupPct,
      autoRate,
      ...(!autoRate && id !== "WORLD" ? { perUsd, rateDate: null, rateError: null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(priceRegions.id, id));
  await audit(handle, { actorId: actor.id, action: "price_region.save", targetType: "price_region", targetId: id, metadata: { enabled, markupPct, autoRate, perUsd }, ip: actor.ip });
  return { ok: true };
}
