import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import {
  catalogModels,
  modelPrices,
  modelRoutes,
  plans,
  upstreamProviders,
  type Database,
} from "@deepcode/db";
import type { UpstreamApiType } from "@deepcode/shared";
import { parseCatalog, usdPerMTokToCredits, type CatalogFormat, type NormalizedModel } from "./parse";

/**
 * Model sync (owner request 2026-11-15): pull a provider's model list and update
 * the DeepCode catalog. Rules that keep the owner in control:
 *  - New models are imported but are NOT added to any plan: users see a model
 *    only after the admin ticks it for a plan.
 *  - Our credit price is created once, at the upstream list price; it is never
 *    overwritten (admin edits win). Cost changes are reported, not applied.
 *  - Admin choices survive syncs: status hidden, badge, order, display name.
 *  - Ids matching the provider's hide pattern (Zen free models: OpenCode-client
 *    only) are imported hidden with a note.
 *  - Models the provider stopped listing become `retired`, their route from this
 *    provider is disabled and they leave every plan (owner request 2026-12-22). The
 *    rows stay, for usage history.
 *  - DeepCode names (`deepcode-*`) are never retired by a sync: they keep their route
 *    and the admin page asks for a replacement.
 */
export interface SyncReport {
  providerId: string;
  fetched: number;
  added: string[];
  updated: number;
  hidden: string[];
  retired: string[];
  /** Retired models taken out of at least one plan. */
  removedFromPlans: string[];
  restored: string[];
  skipped: Array<{ id: string; reason: string }>;
  costChanged: Array<{ id: string; upstreamInput: number; ourInputCredits: number }>;
}

export type FetchJson = (url: string) => Promise<unknown>;

export const defaultFetchJson: FetchJson = async (url) => {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "deepcode-studio-catalog/1.0" },
    signal: AbortSignal.timeout(30_000),
    redirect: "error",
  });
  if (!res.ok) throw new Error(`models list returned HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 10 * 1024 * 1024) throw new Error("models list is too large");
  return JSON.parse(text) as unknown;
};

/** An automatic check removes a model only after it has been missing this long. */
const AUTOMATIC_GRACE_MS = 3 * 60 * 60_000;
const PLATFORM_PREFIX = "deepcode-";

/** Note of a model that arrived and the admin has not decided about yet. */
export const NEW_MODEL_NOTE = "New model: not offered to users yet";

export async function syncProviderModels(
  handle: Database,
  providerId: string,
  /** `automatic`: the unattended check. It adds, restores, removes and refreshes facts; names, status and prices stay. */
  deps: { fetchJson?: FetchJson; now?: Date; automatic?: boolean } = {},
): Promise<SyncReport> {
  const now = deps.now ?? new Date();
  const [provider] = await handle.select().from(upstreamProviders).where(eq(upstreamProviders.id, providerId));
  if (!provider) throw new Error(`unknown provider ${providerId}`);
  if (provider.catalogFormat === "manual" || !provider.modelsUrl) {
    throw new Error("this provider has no models list (format manual or no models URL)");
  }
  if (!provider.modelsUrl.startsWith("https://")) throw new Error("models URL must use https");

  const supported = Object.keys(provider.baseUrls) as UpstreamApiType[];
  const defaultApi: UpstreamApiType = supported.includes("openai-chat-completions")
    ? "openai-chat-completions"
    : (supported[0] ?? "openai-chat-completions");
  const payload = await (deps.fetchJson ?? defaultFetchJson)(provider.modelsUrl);
  const parsed = parseCatalog(provider.catalogFormat as CatalogFormat, payload, defaultApi);
  const hide = provider.hideModelPattern ? safeRegex(provider.hideModelPattern) : null;

  const report: SyncReport = {
    providerId,
    fetched: parsed.models.length,
    added: [],
    updated: 0,
    hidden: [],
    retired: [],
    removedFromPlans: [],
    restored: [],
    skipped: [...parsed.skipped],
    costChanged: [],
  };

  const usable: Array<{ model: NormalizedModel; apiType: UpstreamApiType }> = [];
  for (const model of parsed.models) {
    // Prefer the model's native format; it must be one the provider has a base URL for.
    const api = model.apis.find((a) => supported.includes(a.apiType));
    if (!api) {
      report.skipped.push({ id: model.id, reason: `no base URL for ${model.apis.map((a) => a.apiType).join("/")}` });
      continue;
    }
    usable.push({ model, apiType: api.apiType });
  }

  await handle.transaction(async (tx) => {
    const ids = usable.map((u) => u.model.id);
    const existing = ids.length
      ? await tx.select().from(catalogModels).where(inArray(catalogModels.id, ids))
      : [];
    const byId = new Map(existing.map((e) => [e.id, e]));
    const latestPrices = ids.length
      ? await tx
          .select()
          .from(modelPrices)
          .where(inArray(modelPrices.model, ids))
          .orderBy(modelPrices.model, desc(modelPrices.effectiveFrom))
      : [];
    const priceById = new Map<string, (typeof latestPrices)[number]>();
    for (const p of latestPrices) if (!priceById.has(p.model)) priceById.set(p.model, p);

    for (const { model, apiType } of usable) {
      const prior = byId.get(model.id);
      const hiddenBySync = hide?.test(model.id) ?? false;
      const facts = {
        description: model.description,
        family: model.family,
        contextWindow: model.contextWindow,
        maxOutputTokens: model.maxOutputTokens,
        inputModalities: model.inputModalities,
        capabilities: model.capabilities,
        upstreamCostUsd: model.cost,
        isFree: model.isFree,
        trainsOnData: model.trainsOnData,
        lastSeenAt: now,
        updatedAt: now,
      };
      if (!prior) {
        await tx.insert(catalogModels).values({
          id: model.id,
          displayName: model.displayName,
          ...facts,
          status: hiddenBySync ? "hidden" : "active",
          note: hiddenBySync
            ? `Hidden by the ${provider.displayName} sync rule`
            : model.trainsOnData
              ? null
              : NEW_MODEL_NOTE,
          sourceProviderId: provider.id,
        });
        report.added.push(model.id);
      } else if (deps.automatic && prior.status !== "retired") {
        // Limits, cost and whether prompts are trained on are the provider's facts, not a choice.
        const { updatedAt: _unchanged, ...seen } = facts;
        await tx.update(catalogModels).set(seen).where(eq(catalogModels.id, model.id));
        continue;
      } else {
        const status = prior.status === "retired" ? (hiddenBySync ? "hidden" : "active") : prior.status;
        if (prior.status === "retired") report.restored.push(model.id);
        await tx
          .update(catalogModels)
          .set({
            ...facts,
            status,
            // Back after being removed: it left every plan, so ask the admin again.
            ...(prior.status === "retired" && status === "active" ? { note: deps.automatic ? NEW_MODEL_NOTE : null } : {}),
            sourceProviderId: prior.sourceProviderId ?? provider.id,
            // A name still equal to the id was never customised: take the upstream name.
            ...(prior.displayName === prior.id ? { displayName: model.displayName } : {}),
          })
          .where(eq(catalogModels.id, model.id));
        report.updated += 1;
      }
      if (hiddenBySync) report.hidden.push(model.id);

      await tx
        .insert(modelRoutes)
        .values({ model: model.id, providerId: provider.id, apiType, upstreamModel: model.id, priority: 0, enabled: true })
        .onConflictDoUpdate({
          target: [modelRoutes.model, modelRoutes.providerId],
          set: { apiType, upstreamModel: model.id, enabled: true },
        });

      const price = priceById.get(model.id);
      if (!price && model.cost) {
        await tx.insert(modelPrices).values({
          model: model.id,
          inputPerMTok: usdPerMTokToCredits(model.cost.input),
          outputPerMTok: usdPerMTokToCredits(model.cost.output),
          cachedInputPerMTok: usdPerMTokToCredits(model.cost.cacheRead ?? model.cost.input),
          effectiveFrom: now,
        });
      } else if (price && model.cost && Number(price.inputPerMTok) !== usdPerMTokToCredits(model.cost.input)) {
        report.costChanged.push({
          id: model.id,
          upstreamInput: model.cost.input,
          ourInputCredits: Number(price.inputPerMTok),
        });
      }
    }

    // Models this provider used to serve but no longer lists.
    // Compare the upstream id, not our public name: DeepCode names (deepcode-max, the
    // free slots) route to a differently named upstream model and must not be retired
    // while that model is still listed (2026-12-02).
    const served = await tx
      .select({ model: modelRoutes.model, upstream: modelRoutes.upstreamModel, lastSeenAt: catalogModels.lastSeenAt })
      .from(modelRoutes)
      .leftJoin(catalogModels, eq(catalogModels.id, modelRoutes.model))
      .where(and(eq(modelRoutes.providerId, provider.id), eq(modelRoutes.enabled, true)));
    const listed = new Set(ids);
    const own = served.filter((r) => !r.model.startsWith(PLATFORM_PREFIX));
    let gone = own.filter((r) => !listed.has(r.upstream));
    // A broken or cut-off list must never empty the plans.
    if (ids.length === 0 || (deps.automatic && gone.length > 1 && gone.length > own.length / 2)) {
      gone = [];
    } else if (deps.automatic) {
      gone = gone.filter((r) => !r.lastSeenAt || now.getTime() - r.lastSeenAt.getTime() >= AUTOMATIC_GRACE_MS);
    }
    for (const { model } of gone) {
      await tx
        .update(modelRoutes)
        .set({ enabled: false })
        .where(and(eq(modelRoutes.model, model), eq(modelRoutes.providerId, provider.id)));
      // Retire the catalog entry only when no other enabled provider still serves it.
      const [other] = await tx
        .select({ model: modelRoutes.model })
        .from(modelRoutes)
        .innerJoin(upstreamProviders, eq(upstreamProviders.id, modelRoutes.providerId))
        .where(and(eq(modelRoutes.model, model), eq(modelRoutes.enabled, true), eq(upstreamProviders.enabled, true)))
        .limit(1);
      if (!other) {
        await tx
          .update(catalogModels)
          .set({ status: "retired", note: `No longer listed by ${provider.displayName}`, updatedAt: now })
          .where(eq(catalogModels.id, model));
        report.retired.push(model);
      }
    }

    // Removed models leave every plan, including ones retired before.
    const stale = await tx
      .select({ id: catalogModels.id })
      .from(catalogModels)
      .where(
        and(
          eq(catalogModels.status, "retired"),
          notInArray(sql`left(${catalogModels.id}, ${sql.raw(String(PLATFORM_PREFIX.length))})`, [PLATFORM_PREFIX]),
          sql`exists (select 1 from ${plans} where ${catalogModels.id} = any(${plans.allowedModels}))`,
        ),
      );
    for (const { id } of stale) {
      await tx
        .update(plans)
        .set({ allowedModels: sql`array_remove(${plans.allowedModels}, ${id})`, updatedAt: now })
        .where(sql`${id} = any(${plans.allowedModels})`);
      report.removedFromPlans.push(id);
    }

    await tx.update(upstreamProviders).set({ lastSyncedAt: now, updatedAt: now }).where(eq(upstreamProviders.id, provider.id));
  });

  return report;
}

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}
