import { and, eq, ne } from "drizzle-orm";
import { upstreamProviders, type Database } from "@deepcode/db";
import { invalidateGateway } from "./gateway";
import { offerFreeModelsInEveryPlan } from "./platformModels";
import { syncProviderModels, type FetchJson } from "./modelCatalog/sync";

/**
 * The hourly model check (owner request 2026-12-22): free names are in every plan, new
 * paid models wait for the admin,
 * and models a provider removed leave the plans by themselves. Names, prices and other
 * choices are left alone (that stays the manual "Sync models now").
 */
const INTERVAL_MS = 60 * 60_000;
let lastCheck = 0;

const quickFetch: FetchJson = async (url) => {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "deepcode-studio-catalog/1.0" },
    signal: AbortSignal.timeout(6_000),
    redirect: "error",
  });
  if (!res.ok) throw new Error(`models list returned HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 10 * 1024 * 1024) throw new Error("models list is too large");
  return JSON.parse(text) as unknown;
};

/** At most once an hour per server; a provider that does not answer is skipped. */
export async function checkForNewModels(
  handle: Database,
  deps: { fetchJson?: FetchJson; now?: number; force?: boolean; strict?: boolean; onChange?: () => Promise<void> } = {},
): Promise<number> {
  const now = deps.now ?? Date.now();
  if (!deps.force && now - lastCheck < INTERVAL_MS) return 0;
  lastCheck = now;
  const providers = await handle
    .select({ id: upstreamProviders.id })
    .from(upstreamProviders)
    .where(and(eq(upstreamProviders.enabled, true), ne(upstreamProviders.catalogFormat, "manual")));
  let added = 0;
  let failed = 0;
  let changed = (await offerFreeModelsInEveryPlan(handle)).length > 0;
  for (const { id } of providers) {
    try {
      const report = await syncProviderModels(handle, id, { fetchJson: deps.fetchJson ?? quickFetch, automatic: true, now: new Date(now) });
      added += report.added.length;
      changed ||= report.retired.length + report.removedFromPlans.length + report.restored.length > 0;
    } catch (error) {
      failed += 1;
      console.warn(`[models] could not check ${id} for new models: ${error instanceof Error ? error.message : "error"}`);
    }
  }
  if (changed) await (deps.onChange ?? (() => invalidateGateway({ reloadCatalog: true })))();
  // The hourly job says so when no list could be read; a page view does not care.
  if (deps.strict && failed > 0 && failed === providers.length) throw new Error("models_list_unavailable");
  return added;
}
