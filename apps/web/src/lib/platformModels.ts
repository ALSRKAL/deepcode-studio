import { and, asc, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  ADDED_MODEL_FAMILY,
  OWNER_SYNTHETIC_MODELS,
  PUBLIC_BRANDED_MODELS,
  PUBLIC_MODELS,
  catalogModels,
  modelPrices,
  modelRoutes,
  plans,
  upstreamProviders,
  type Database,
} from "@deepcode/db";
import { audit } from "./audit";
import { setModelPlans, type Actor } from "./modelAdmin";
import { NEW_MODEL_NOTE } from "./modelCatalog/sync";

/**
 * The DeepCode names users see (owner request 2026-12-22): from the admin page the owner
 * renames them and chooses the real model behind each plan's name. The ids never change,
 * so installed apps and saved sessions keep working; only what is behind them does.
 *
 * Free slots are filled automatically by the gateway (freeModelSync.ts), so only their
 * name can be changed here.
 */

/**
 * Only the chat-completions format: the app files each model under the wire format the
 * gateway reports, so changing it would break the model saved in existing sessions.
 */
const SWAP_API_TYPE = "openai-chat-completions" as const;

const FREE_SLOTS = new Set<string>(PUBLIC_MODELS.filter((id) => !PUBLIC_BRANDED_MODELS.some((m) => m.id === id)));
/** Never a model behind a public name: our own names and the owner's private provider. */
const NOT_A_SOURCE = new Set<string>([...PUBLIC_MODELS, ...OWNER_SYNTHETIC_MODELS]);
/** Added models sit after the plan's own model and the free ones, so the default stays. */
const ADDED_SORT_ORDER = 10;

export interface UpstreamChoice {
  /** Catalog id of the real model. */
  id: string;
  displayName: string;
  providerId: string;
  apiType: (typeof modelRoutes.$inferSelect)["apiType"];
  upstreamModel: string;
  contextWindow: number | null;
  vision: boolean;
  price: { input: number; output: number; cached: number };
}

export interface PlatformModelRow {
  id: string;
  kind: "tier" | "free";
  displayName: string;
  description: string | null;
  status: "active" | "hidden" | "retired";
  /** The real model behind the name right now (null: none, so it is not offered). */
  current: { providerId: string; upstreamModel: string } | null;
  upstreamRemoved: boolean;
  planIds: string[];
}

async function latestPrices(handle: Database, ids: string[]) {
  const latest = new Map<string, { input: number; output: number; cached: number }>();
  if (ids.length === 0) return latest;
  const rows = await handle
    .select()
    .from(modelPrices)
    .where(and(inArray(modelPrices.model, ids), lte(modelPrices.effectiveFrom, new Date())))
    .orderBy(modelPrices.model, desc(modelPrices.effectiveFrom));
  for (const p of rows) {
    if (latest.has(p.model)) continue;
    latest.set(p.model, { input: Number(p.inputPerMTok), output: Number(p.outputPerMTok), cached: Number(p.cachedInputPerMTok) });
  }
  return latest;
}

/**
 * Real models that can sit behind a DeepCode name: active, routed, priced and private.
 * Replacing the model behind an existing name needs the chat format (SWAP_API_TYPE);
 * a new name may use any format.
 */
export async function listUpstreamChoices(handle: Database): Promise<UpstreamChoice[]> {
  const rows = await handle
    .select({ m: catalogModels, r: modelRoutes, priority: upstreamProviders.priority })
    .from(modelRoutes)
    .innerJoin(catalogModels, eq(catalogModels.id, modelRoutes.model))
    .innerJoin(upstreamProviders, eq(upstreamProviders.id, modelRoutes.providerId))
    .where(
      and(
        eq(modelRoutes.enabled, true),
        eq(upstreamProviders.enabled, true),
        eq(catalogModels.status, "active"),
        eq(catalogModels.trainsOnData, false),
      ),
    )
    .orderBy(asc(upstreamProviders.priority), asc(catalogModels.id));
  const usable = rows.filter(
    (row) => !NOT_A_SOURCE.has(row.m.id) && row.m.family !== ADDED_MODEL_FAMILY && row.r.providerId !== "synthetic",
  );
  const prices = await latestPrices(handle, [...new Set(usable.map((row) => row.m.id))]);

  const byId = new Map<string, UpstreamChoice>();
  for (const { m, r } of usable) {
    const price = prices.get(m.id);
    // The first row per model is its highest-priority provider.
    if (!price || byId.has(m.id)) continue;
    byId.set(m.id, {
      id: m.id,
      displayName: m.displayName,
      providerId: r.providerId,
      apiType: r.apiType,
      upstreamModel: r.upstreamModel,
      contextWindow: m.contextWindow,
      vision: m.capabilities.vision === true,
      price,
    });
  }
  return [...byId.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function listPlatformModels(handle: Database): Promise<PlatformModelRow[]> {
  const models = await handle
    .select()
    .from(catalogModels)
    .where(or(inArray(catalogModels.id, [...PUBLIC_MODELS]), eq(catalogModels.family, ADDED_MODEL_FAMILY)))
    .orderBy(asc(catalogModels.sortOrder), asc(catalogModels.id));
  const ids = [...PUBLIC_MODELS, ...models.filter((m) => m.family === ADDED_MODEL_FAMILY).map((m) => m.id)];
  const routes = await handle
    .select({ r: modelRoutes, priority: upstreamProviders.priority })
    .from(modelRoutes)
    .innerJoin(upstreamProviders, eq(upstreamProviders.id, modelRoutes.providerId))
    .where(and(inArray(modelRoutes.model, ids), eq(modelRoutes.enabled, true)))
    .orderBy(asc(upstreamProviders.priority));
  const planRows = await handle.select({ id: plans.id, allowed: plans.allowedModels }).from(plans).orderBy(asc(plans.sortOrder));
  const byId = new Map(models.map((m) => [m.id, m]));
  const behind = routes.map((row) => row.r.upstreamModel);
  const removed = new Set(
    behind.length
      ? (
          await handle
            .select({ id: catalogModels.id })
            .from(catalogModels)
            .where(and(inArray(catalogModels.id, behind), eq(catalogModels.status, "retired")))
        ).map((m) => m.id)
      : [],
  );

  return ids.flatMap((id) => {
    const m = byId.get(id);
    if (!m) return [];
    const route = routes.find((row) => row.r.model === id)?.r;
    return [
      {
        id,
        kind: FREE_SLOTS.has(id) ? ("free" as const) : ("tier" as const),
        displayName: m.displayName,
        description: m.description,
        status: m.status,
        current: route ? { providerId: route.providerId, upstreamModel: route.upstreamModel } : null,
        /** The provider no longer lists the model behind this name. */
        upstreamRemoved: route ? removed.has(route.upstreamModel) : false,
        planIds: planRows.filter((p) => p.allowed.includes(id)).map((p) => p.id),
      },
    ];
  });
}

export const PlatformModelSchema = z.object({
  id: z.string().min(1).max(128),
  displayName: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200),
  /** Catalog id of the model to put behind the name; empty keeps the current one. */
  source: z.string().max(128),
});

export async function savePlatformModel(
  handle: Database,
  actor: Actor,
  input: z.input<typeof PlatformModelSchema>,
): Promise<{ ok: true; swapped: boolean } | { ok: false; code: string }> {
  const parsed = PlatformModelSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { id, displayName, description, source } = parsed.data;
  const tier = !FREE_SLOTS.has(id);
  const row = (await listPlatformModels(handle)).find((m) => m.id === id);
  if (!row) return { ok: false, code: "not_found" };

  let choice: UpstreamChoice | undefined;
  if (source) {
    if (!tier) return { ok: false, code: "automatic" };
    choice = (await listUpstreamChoices(handle)).find((c) => c.id === source && c.apiType === SWAP_API_TYPE);
    if (!choice) return { ok: false, code: "unavailable_source" };
  }
  // Choosing the model already behind the name changes nothing (and keeps a manual price).
  const swap =
    choice && (row.current?.providerId !== choice.providerId || row.current.upstreamModel !== choice.upstreamModel)
      ? choice
      : undefined;
  const [facts] = swap ? await handle.select().from(catalogModels).where(eq(catalogModels.id, swap.id)) : [];
  const now = new Date();

  await handle.transaction(async (tx) => {
    await tx
      .update(catalogModels)
      .set({
        displayName,
        // A free slot's description is written by the automatic sync.
        ...(tier ? { description: description || null } : {}),
        ...(swap && facts
          ? {
              contextWindow: facts.contextWindow,
              maxOutputTokens: facts.maxOutputTokens,
              inputModalities: facts.inputModalities,
              capabilities: facts.capabilities,
              sourceProviderId: swap.providerId,
              status: sql`case when ${catalogModels.status} = 'retired' then 'active' else ${catalogModels.status} end`,
              note: null,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(catalogModels.id, id));
    if (!swap) return;
    // Used now, so it leaves the "new models" list.
    await tx.update(catalogModels).set({ note: null }).where(and(eq(catalogModels.id, swap.id), eq(catalogModels.note, NEW_MODEL_NOTE)));
    await tx.update(modelRoutes).set({ enabled: false }).where(eq(modelRoutes.model, id));
    const route = { apiType: SWAP_API_TYPE, upstreamModel: swap.upstreamModel, priority: 0, enabled: true };
    await tx
      .insert(modelRoutes)
      .values({ model: id, providerId: swap.providerId, ...route })
      .onConflictDoUpdate({ target: [modelRoutes.model, modelRoutes.providerId], set: route });
    // Users are charged what the real model is priced at; earlier usage keeps its price.
    await tx.insert(modelPrices).values({
      model: id,
      inputPerMTok: swap.price.input,
      outputPerMTok: swap.price.output,
      cachedInputPerMTok: swap.price.cached,
      effectiveFrom: now,
    });
  });
  await audit(handle, {
    actorId: actor.id,
    action: "model.platform",
    targetType: "model",
    targetId: id,
    metadata: {
      displayName,
      upstream: swap ? { providerId: swap.providerId, model: swap.upstreamModel, was: row.current } : null,
    },
    ip: actor.ip,
  });
  return { ok: true, swapped: Boolean(swap) };
}


/**
 * Free models belong to every plan (owner request 2026-12-28): a plan that misses a free
 * name gets it. An empty name shows nothing, so listing it early is harmless. Paid models
 * are never added here; only the admin puts them in a plan.
 */
export async function offerFreeModelsInEveryPlan(handle: Database): Promise<string[]> {
  const slots = [...FREE_SLOTS];
  const rows = await handle.select({ id: plans.id, allowed: plans.allowedModels }).from(plans);
  const changed: string[] = [];
  for (const plan of rows) {
    const missing = slots.filter((id) => !plan.allowed.includes(id));
    if (missing.length === 0) continue;
    for (const id of missing) {
      // One guarded append per name, so an admin edit made meanwhile is not overwritten.
      await handle
        .update(plans)
        .set({ allowedModels: sql`array_append(${plans.allowedModels}, ${id})`, updatedAt: new Date() })
        .where(and(eq(plans.id, plan.id), sql`not (${id} = any(${plans.allowedModels}))`));
    }
    changed.push(plan.id);
  }
  return changed;
}

/** How many models each plan really offers now: a free name with nothing behind it is not one. */
export async function countOfferedModels(
  handle: Database,
  rows: Array<Pick<typeof plans.$inferSelect, "id" | "allowedModels">>,
): Promise<Record<string, number>> {
  const ids = [...new Set(rows.flatMap((plan) => plan.allowedModels))];
  const active = new Set(
    ids.length
      ? (
          await handle
            .select({ id: catalogModels.id })
            .from(catalogModels)
            .where(and(inArray(catalogModels.id, ids), eq(catalogModels.status, "active")))
        ).map((m) => m.id)
      : [],
  );
  return Object.fromEntries(rows.map((plan) => [plan.id, plan.allowedModels.filter((id) => active.has(id)).length]));
}

/** Whether the server itself decides which plans show this model. */
export const isFreeSlot = (id: string): boolean => FREE_SLOTS.has(id);

/** Puts another model behind an existing name, keeping the name and description. */
export async function replaceBehind(handle: Database, actor: Actor, input: { id: string; source: string }) {
  const row = (await listPlatformModels(handle)).find((m) => m.id === input.id);
  if (!row) return { ok: false as const, code: "not_found" };
  return savePlatformModel(handle, actor, {
    id: row.id,
    displayName: row.displayName,
    description: row.description ?? "",
    source: input.source,
  });
}

export const NewPlatformModelSchema = z.object({
  source: z.string().min(1).max(128),
  displayName: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200),
  planIds: z.array(z.string().max(100)).max(50),
});

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/deepcode/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/**
 * A new DeepCode model next to the existing ones. Installed apps need no update: they
 * show any id the server lists, under the name the server sends.
 */
export async function addPlatformModel(
  handle: Database,
  actor: Actor,
  input: z.input<typeof NewPlatformModelSchema>,
): Promise<{ ok: true; id: string } | { ok: false; code: string }> {
  const parsed = NewPlatformModelSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { source, displayName, description, planIds } = parsed.data;
  const choice = (await listUpstreamChoices(handle)).find((c) => c.id === source);
  if (!choice) return { ok: false, code: "unavailable_source" };
  const existing = await listPlatformModels(handle);
  if (existing.some((m) => m.displayName.toLowerCase() === displayName.toLowerCase())) return { ok: false, code: "name_taken" };
  const [facts] = await handle.select().from(catalogModels).where(eq(catalogModels.id, choice.id));
  if (!facts) return { ok: false, code: "not_found" };

  const taken = new Set((await handle.select({ id: catalogModels.id }).from(catalogModels)).map((m) => m.id));
  const base = `deepcode-${slug(displayName) || "model"}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  const now = new Date();

  await handle.transaction(async (tx) => {
    await tx.insert(catalogModels).values({
      id,
      displayName,
      description: description || null,
      family: ADDED_MODEL_FAMILY,
      contextWindow: facts.contextWindow,
      maxOutputTokens: facts.maxOutputTokens,
      inputModalities: facts.inputModalities,
      capabilities: facts.capabilities,
      isFree: facts.isFree,
      status: "active",
      sortOrder: ADDED_SORT_ORDER,
      sourceProviderId: choice.providerId,
    });
    await tx
      .insert(modelRoutes)
      .values({ model: id, providerId: choice.providerId, apiType: choice.apiType, upstreamModel: choice.upstreamModel, priority: 0, enabled: true });
    await tx.insert(modelPrices).values({
      model: id,
      inputPerMTok: choice.price.input,
      outputPerMTok: choice.price.output,
      cachedInputPerMTok: choice.price.cached,
      effectiveFrom: now,
    });
    await tx.update(catalogModels).set({ note: null }).where(and(eq(catalogModels.id, choice.id), eq(catalogModels.note, NEW_MODEL_NOTE)));
  });
  await setModelPlans(handle, actor, { id, planIds });
  await audit(handle, {
    actorId: actor.id,
    action: "model.platform.add",
    targetType: "model",
    targetId: id,
    metadata: { displayName, providerId: choice.providerId, upstream: choice.upstreamModel, planIds },
    ip: actor.ip,
  });
  return { ok: true, id };
}

export interface NewModelRow {
  id: string;
  displayName: string;
  contextWindow: number | null;
  vision: boolean;
  isFree: boolean;
  price: UpstreamChoice["price"];
  /** Whether it can replace the model behind an existing name (chat format only). */
  canReplace: boolean;
}

/** Models that arrived from a provider and the admin has not decided about. */
export async function listNewModels(handle: Database): Promise<NewModelRow[]> {
  const fresh = await handle
    .select({ id: catalogModels.id, isFree: catalogModels.isFree })
    .from(catalogModels)
    .where(sql`${catalogModels.note} = ${NEW_MODEL_NOTE}`)
    .orderBy(desc(catalogModels.createdAt));
  if (fresh.length === 0) return [];
  const choices = new Map((await listUpstreamChoices(handle)).map((c) => [c.id, c]));
  return fresh.flatMap(({ id, isFree }) => {
    const c = choices.get(id);
    if (!c) return [];
    return [
      {
        id,
        displayName: c.displayName,
        contextWindow: c.contextWindow,
        vision: c.vision,
        isFree,
        price: c.price,
        canReplace: c.apiType === SWAP_API_TYPE,
      },
    ];
  });
}

/** Stop reminding about these (or about all new models). The models stay in the catalog. */
export async function dismissNewModels(handle: Database, actor: Actor, id?: string): Promise<{ ok: true; count: number }> {
  const rows = await handle
    .update(catalogModels)
    .set({ note: null, updatedAt: new Date() })
    .where(id ? and(eq(catalogModels.id, id), eq(catalogModels.note, NEW_MODEL_NOTE)) : eq(catalogModels.note, NEW_MODEL_NOTE))
    .returning({ id: catalogModels.id });
  await audit(handle, { actorId: actor.id, action: "model.new.dismiss", targetType: "model", targetId: id ?? "all", metadata: { count: rows.length }, ip: actor.ip });
  return { ok: true, count: rows.length };
}
