import { and, eq, ne } from "drizzle-orm";
import { upstreamProviders, type Database } from "@deepcode/db";
import { syncProviderModels, type FetchJson } from "./modelCatalog/sync";

/**
 * Looks for models the providers added, so the admin page can ask what to do with them
 * (owner request 2026-12-22). It only adds rows that no plan offers; it never changes or
 * retires a model users already have (that stays the manual "Sync models now").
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
  deps: { fetchJson?: FetchJson; now?: number; force?: boolean } = {},
): Promise<number> {
  const now = deps.now ?? Date.now();
  if (!deps.force && now - lastCheck < INTERVAL_MS) return 0;
  lastCheck = now;
  const providers = await handle
    .select({ id: upstreamProviders.id })
    .from(upstreamProviders)
    .where(and(eq(upstreamProviders.enabled, true), ne(upstreamProviders.catalogFormat, "manual")));
  let added = 0;
  for (const { id } of providers) {
    try {
      added += (await syncProviderModels(handle, id, { fetchJson: deps.fetchJson ?? quickFetch, onlyNew: true })).added.length;
    } catch (error) {
      console.warn(`[models] could not check ${id} for new models: ${error instanceof Error ? error.message : "error"}`);
    }
  }
  return added;
}
