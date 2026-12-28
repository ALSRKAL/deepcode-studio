import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { priceRegions } from "@deepcode/db";
import { listRegions, parseYemenRates, rateProblem, refreshRates, regionalPrices, saveRegion } from "@/lib/exchangeRates";
import { pickRegion, regionFromTimeZone, regionalPrice, roundPrice } from "@/lib/regions";
import { seedWorld } from "./helpers/world.js";

/** Prices by country (owner request 2026-12-28). */
const cell = (v: string) => `<td class="num">${v}</td>`;
const yemenPage = (aden = "1,576", sanaa = "534") => `
  <p>Rates for December 18, 2026<!-- --> · x</p><table><tbody>
  <tr><td>Aden</td>${cell("1,559")}${cell(aden)}${cell("410")}${cell("413")}</tr>
  <tr><td>Sana&#x27;a</td>${cell("531")}${cell(sanaa)}${cell("139.75")}${cell("140.6")}</tr></tbody></table>`;
const openRates = { result: "success", time_last_update_utc: "Mon, 28 Dec 2026 00:02:31 +0000", rates: { INR: 93, SAR: 3.75, YER: 236.5 } };
const web = (page: string | null) =>
  (async (url: string | URL | Request) =>
    String(url).includes("er-api")
      ? Response.json(openRates)
      : page === null
        ? new Response("", { status: 503 })
        : new Response(page)) as typeof fetch;

describe("price conversion", () => {
  const region = (currency: string, perUsd: number | null, markupPct = 0) => ({ id: "X", currency, perUsd, markupPct, enabled: true });
  const plan = { priceCents: 79_900, currency: "INR" };

  it("converts through the dollar and adds the region's markup", () => {
    expect(regionalPrice(plan, region("SAR", 3.75, 30), 93)).toEqual({ amountMinor: 4_200, currency: "SAR" });
    expect(regionalPrice(plan, region("YER", 534, 20), 93)).toEqual({ amountMinor: 555_000, currency: "YER" });
    expect(regionalPrice(plan, region("USD", 1), 93)).toEqual({ amountMinor: 899, currency: "USD" });
    expect(regionalPrice({ priceCents: 1_000, currency: "USD" }, region("SAR", 3.75), null)).toEqual({ amountMinor: 3_800, currency: "SAR" });
  });

  it("gives no price instead of a wrong one when a rate is missing", () => {
    expect(regionalPrice(plan, region("SAR", null), 93)).toBeNull();
    expect(regionalPrice(plan, region("SAR", 3.75), null)).toBeNull();
    expect(regionalPrice({ priceCents: 100, currency: "EUR" }, region("SAR", 3.75), 93)).toBeNull();
    expect(regionalPrice({ priceCents: 0, currency: "INR" }, region("SAR", null), null)).toEqual({ amountMinor: 0, currency: "SAR" });
  });

  it("rounds up, and leaves an already round price alone", () => {
    expect(roundPrice(8.99, "USD")).toBeCloseTo(8.99);
    expect(roundPrice(9, "USD")).toBeCloseTo(9.99);
    expect(roundPrice(48.000000001, "SAR")).toBe(48);
    expect(roundPrice(5_501, "YER")).toBe(5_550);
  });

  it("guesses the country from the time zone and falls back to a region that is on", () => {
    expect(regionFromTimeZone("Asia/Aden")).toBe("YE_SANAA");
    expect(regionFromTimeZone("Asia/Calcutta")).toBe("IN");
    expect(regionFromTimeZone("Europe/Paris")).toBe("WORLD");
    expect(pickRegion("YE_SANAA", ["IN", "YE_ADEN"])).toBe("YE_ADEN");
    expect(pickRegion("WORLD", ["IN", "SA"])).toBe("IN");
  });
});

describe("exchange rates", () => {
  let world: Awaited<ReturnType<typeof seedWorld>>;
  beforeAll(async () => {
    world = await seedWorld({ priceCents: 79_900, currency: "INR" });
  });
  afterAll(async () => {
    await world.handle.close();
  });

  it("reads the dollar sell rate of each Yemeni market", () => {
    expect(parseYemenRates(yemenPage())).toEqual({
      YE_ADEN: { perUsd: 1_576, date: "December 18, 2026" },
      YE_SANAA: { perUsd: 534, date: "December 18, 2026" },
    });
    expect(parseYemenRates("<html>changed</html>")).toEqual({});
  });

  it("refuses the official rial rate and sudden jumps", () => {
    expect(rateProblem("YE_SANAA", 236.5, null)).toBe("out_of_range:236.5");
    expect(rateProblem("YE_ADEN", 3_000, 1_576)).toBe("big_change:3000");
    expect(rateProblem("YE_ADEN", 1_600, 1_576)).toBeNull();
  });

  it("shows only the rupee price until a region is switched on, and keeps the last good rate", async () => {
    const db = world.handle.db;
    await refreshRates(db, web(yemenPage()));
    const byId = async () => Object.fromEntries((await listRegions(db)).map((r) => [r.id, r]));
    expect((await byId()).YE_SANAA).toMatchObject({ perUsd: 534, rateError: null, enabled: false });
    expect((await regionalPrices(db, [world.plan]))[world.plan.id]).toEqual({ IN: "₹799" });

    const actor = { id: world.user.id };
    expect(await saveRegion(db, actor, { id: "SA", enabled: true, autoRate: true, markupPct: 30, perUsd: null })).toEqual({ ok: true });
    expect((await regionalPrices(db, [world.plan]))[world.plan.id]).toEqual({ IN: "₹799", SA: "SAR 42" });

    // Source down, or its page changed: yesterday's rate stays.
    await refreshRates(db, web(null));
    expect((await byId()).YE_ADEN).toMatchObject({ perUsd: 1_576, rateError: "unreachable" });
    await refreshRates(db, web("<html></html>"));
    expect((await byId()).YE_ADEN).toMatchObject({ perUsd: 1_576, rateError: "not_found" });

    // A manual rate is not overwritten, and must be sensible.
    expect(await saveRegion(db, actor, { id: "YE_ADEN", enabled: false, autoRate: false, markupPct: 20, perUsd: 1 })).toEqual({ ok: false, code: "bad_rate" });
    expect(await saveRegion(db, actor, { id: "YE_ADEN", enabled: false, autoRate: false, markupPct: 20, perUsd: 1_620 })).toEqual({ ok: true });
    await refreshRates(db, web(yemenPage()));
    expect((await byId()).YE_ADEN).toMatchObject({ perUsd: 1_620 });
    await db.update(priceRegions).set({ enabled: false }).where(eq(priceRegions.id, "SA"));
  });
});
