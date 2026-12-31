/**
 * Free OpenCode Go models, offered automatically under DeepCode names (owner request
 * 2026-12-02).
 *
 * OpenCode Go rotates its free models: on 2026-12-02 `hy4-flash-free` and
 * `hungerg-free` were gone (DeepCode Swift and Spark answered nothing) and two new
 * free models had appeared. The app ships a fixed set of free slots (FREE_MODEL_SLOTS)
 * that every public plan lists; this job reads Go's model list and puts each current
 * free model into a slot:
 *  - a slot keeps its model while Go still lists it as free (stable for users);
 *  - new free models fill empty slots, strongest first;
 *  - a slot with no model is switched off (route disabled, catalog hidden), so the app
 *    simply does not show it;
 *  - slots are ordered by strength, and each one's description says what it is good at.
 * A failed or empty fetch changes nothing.
 */
import { and, eq, inArray } from "drizzle-orm";
import {
  catalogModels,
  FREE_MODEL_SLOTS,
  modelPrices,
  modelRoutes,
  OPENCODE_GO_PROVIDER,
  upstreamProviders,
  type Database,
} from "@deepcode/db";
import type { UpstreamApiType } from "@deepcode/shared";
import type { Logger } from "./logger.js";

export interface FreeCandidate {
  id: string;
  apiType: UpstreamApiType;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  vision: boolean;
  reasoning: boolean;
  efforts: string[];
  structuredOutput: boolean;
  /** OpenCode or the model's maker may train on what users send. */
  trains: boolean;
  releaseDate: string;
  score: number;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : undefined);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const API_TYPES: Record<string, UpstreamApiType> = {
  "chat-completions": "openai-chat-completions",
  messages: "anthropic-messages",
  responses: "openai-responses",
};

/** Higher is stronger: reasoning depth, context, images, recency. */
export function scoreCandidate(c: Omit<FreeCandidate, "score">): number {
  let s = 0;
  if (c.reasoning) s += 30;
  s += Math.min(c.efforts.length, 5) * 4;
  s += Math.min((c.contextWindow ?? 0) / 1_048_576, 1) * 25;
  if (c.vision) s += 10;
  if (c.structuredOutput) s += 5;
  const t = Date.parse(c.releaseDate);
  if (Number.isFinite(t)) s += Math.max(0, Math.min(10, (t - Date.UTC(2026, 0, 1)) / (30 * 86_400_000)));
  return Math.round(s * 100) / 100;
}

/** Free chat models with tool calling from an OpenCode `/v1/models` payload, strongest first. */
export function freeCandidates(payload: unknown): FreeCandidate[] {
  const list = Array.isArray(obj(payload)?.data) ? (obj(payload)!.data as unknown[]) : [];
  const out: FreeCandidate[] = [];
  for (const raw of list) {
    const m = obj(raw);
    if (!m || typeof m.id !== "string" || m.id.length === 0 || m.id.length > 128) continue;
    if (m.type !== undefined && m.type !== "chat") continue;
    const cost = obj(m.cost);
    const text = obj(cost?.text) ?? cost;
    const input = num(obj(text?.input)?.price ?? text?.input);
    const output = num(obj(text?.output)?.price ?? text?.output);
    if (input !== 0 || output !== 0) continue;
    const caps = obj(m.capabilities) ?? {};
    if (obj(caps.tools)?.supported !== true) continue;
    const apis = Object.keys(obj(m.api) ?? {});
    const recommended = typeof m.recommended_api === "string" ? m.recommended_api : undefined;
    const apiKey = (recommended && API_TYPES[recommended] ? recommended : apis.find((a) => API_TYPES[a])) ?? null;
    if (!apiKey) continue;
    const modalities = Array.isArray(obj(m.modalities)?.input) ? (obj(m.modalities)!.input as unknown[]) : [];
    const reasoning = obj(caps.reasoning);
    const efforts = Array.isArray(reasoning?.effort) ? (reasoning!.effort as unknown[]).filter((e): e is string => typeof e === "string") : [];
    const base = {
      id: m.id,
      apiType: API_TYPES[apiKey]!,
      contextWindow: num(obj(m.limit)?.context),
      maxOutputTokens: num(obj(m.limit)?.output),
      vision: modalities.some((x) => typeof x === "string" && x.startsWith("image")),
      reasoning: reasoning?.supported === true,
      efforts,
      structuredOutput: caps.structured_output === true,
      trains: typeof obj(m.go)?.training === "boolean" ? obj(m.go)!.training === true : /contributor/i.test(m.id),
      releaseDate: typeof m.release_date === "string" ? m.release_date : "",
    };
    out.push({ ...base, score: scoreCandidate(base) });
  }
  return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** One line telling the user what the model is good at (never the upstream name). */
export function strengthLine(c: FreeCandidate): string {
  const parts = ["Free"];
  if (c.reasoning && c.efforts.length >= 3) parts.push("deep reasoning");
  else if (c.reasoning) parts.push("reasoning");
  else parts.push("fast");
  const ctx = c.contextWindow ?? 0;
  if (ctx >= 1_000_000) parts.push("1M context");
  else if (ctx >= 200_000) parts.push(`${Math.round(ctx / 1024)}K context`);
  if (c.vision) parts.push("sees images");
  // People choose what code to send, so they are told where they choose the model.
  if (c.trains) parts.push("chats may be used for training");
  return parts.join(" · ");
}

/**
 * Slot → model. Existing assignments stay while their model is still free; the rest
 * of the candidates (strongest first) fill empty slots. Extra candidates wait.
 */
export function assignSlots(
  slots: readonly string[],
  current: ReadonlyMap<string, string | null>,
  candidates: readonly FreeCandidate[],
): Map<string, FreeCandidate | null> {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const result = new Map<string, FreeCandidate | null>();
  const used = new Set<string>();
  for (const slot of slots) {
    const keep = current.get(slot);
    const c = keep ? byId.get(keep) : undefined;
    if (c && !used.has(c.id)) {
      result.set(slot, c);
      used.add(c.id);
    } else {
      result.set(slot, null);
    }
  }
  const waiting = candidates.filter((c) => !used.has(c.id));
  for (const slot of slots) {
    if (result.get(slot) === null && waiting.length > 0) {
      const c = waiting.shift()!;
      result.set(slot, c);
      used.add(c.id);
    }
  }
  return result;
}

export interface FreeSyncReport {
  fetched: number;
  free: number;
  assigned: Record<string, string | null>;
  changed: boolean;
}

export async function syncFreeModels(deps: {
  db: Database;
  fetchJson: (url: string) => Promise<unknown>;
  log: Logger;
  now: () => number;
  /** Called when routes or the catalog changed, to reload every gateway instance. */
  onChange?: () => Promise<void>;
}): Promise<FreeSyncReport | null> {
  const db = deps.db;
  const [provider] = await db.select().from(upstreamProviders).where(eq(upstreamProviders.id, OPENCODE_GO_PROVIDER.id));
  if (!provider?.enabled || !provider.modelsUrl?.startsWith("https://")) return null;

  let payload: unknown;
  try {
    payload = await deps.fetchJson(provider.modelsUrl);
  } catch (err) {
    deps.log.warn("free model sync: fetch failed; nothing changed", { err: err instanceof Error ? err.message : "error" });
    return null;
  }
  const fetched = Array.isArray(obj(payload)?.data) ? (obj(payload)!.data as unknown[]).length : 0;
  // An empty or broken list must never switch every free model off.
  if (fetched === 0) {
    deps.log.warn("free model sync: empty model list; nothing changed");
    return null;
  }
  const candidates = freeCandidates(payload);
  const slotIds = FREE_MODEL_SLOTS.map((s) => s.id);

  const routes = await db
    .select()
    .from(modelRoutes)
    .where(and(eq(modelRoutes.providerId, provider.id), inArray(modelRoutes.model, slotIds)));
  const current = new Map<string, string | null>(slotIds.map((id) => [id, null]));
  for (const r of routes) if (r.enabled) current.set(r.model, r.upstreamModel);

  const plan = assignSlots(slotIds, current, candidates);
  // Strongest assigned slot first in the menu (after DeepCode Max, which is 1).
  const order = [...plan.entries()]
    .filter(([, c]) => c !== null)
    .sort((a, b) => b[1]!.score - a[1]!.score)
    .map(([slot]) => slot);

  let changed = false;
  const now = new Date(deps.now());
  await db.transaction(async (tx) => {
    for (const slot of FREE_MODEL_SLOTS) {
      const c = plan.get(slot.id) ?? null;
      const prior = routes.find((r) => r.model === slot.id);
      if (!c) {
        if (prior?.enabled) {
          await tx
            .update(modelRoutes)
            .set({ enabled: false })
            .where(and(eq(modelRoutes.model, slot.id), eq(modelRoutes.providerId, provider.id)));
          changed = true;
        }
        await tx
          .insert(catalogModels)
          .values({ id: slot.id, displayName: slot.displayName, isFree: true, status: "hidden", family: "deepcode", sortOrder: 90, sourceProviderId: provider.id })
          .onConflictDoUpdate({ target: catalogModels.id, set: { status: "hidden", note: "No free OpenCode Go model right now", updatedAt: now } });
        continue;
      }
      if (!prior || !prior.enabled || prior.upstreamModel !== c.id || prior.apiType !== c.apiType) changed = true;
      await tx
        .insert(modelRoutes)
        .values({ model: slot.id, providerId: provider.id, apiType: c.apiType, upstreamModel: c.id, priority: 0, enabled: true })
        .onConflictDoUpdate({
          target: [modelRoutes.model, modelRoutes.providerId],
          set: { apiType: c.apiType, upstreamModel: c.id, enabled: true },
        });
      // The name is not in `facts`: an admin's rename must survive the next sync.
      const facts = {
        description: strengthLine(c),
        family: "deepcode",
        contextWindow: c.contextWindow,
        maxOutputTokens: c.maxOutputTokens,
        inputModalities: c.vision ? ["text", "image"] : ["text"],
        capabilities: { tools: true, reasoning: c.reasoning, vision: c.vision, structuredOutput: c.structuredOutput, efforts: c.efforts },
        isFree: true,
        trainsOnData: c.trains,
        status: "active" as const,
        badge: null,
        sortOrder: 2 + order.indexOf(slot.id),
        note: null,
        lastSeenAt: now,
        updatedAt: now,
      };
      await tx
        .insert(catalogModels)
        .values({ id: slot.id, displayName: slot.displayName, ...facts, sourceProviderId: provider.id })
        .onConflictDoUpdate({ target: catalogModels.id, set: facts });
      await tx
        .insert(modelPrices)
        .values({ model: slot.id, inputPerMTok: 0, outputPerMTok: 0, cachedInputPerMTok: 0, effectiveFrom: new Date(0) })
        .onConflictDoUpdate({
          target: [modelPrices.model, modelPrices.effectiveFrom],
          set: { inputPerMTok: 0, outputPerMTok: 0, cachedInputPerMTok: 0 },
        });
    }
  });

  const assigned = Object.fromEntries([...plan.entries()].map(([slot, c]) => [slot, c?.id ?? null]));
  // Always reload: descriptions and order may change even when routes do not.
  await deps.onChange?.();
  deps.log.info("free model sync", { fetched, free: candidates.length, assigned, changed });
  return { fetched, free: candidates.length, assigned, changed };
}

/**
 * The upstream's real reasoning levels for a free slot: drop `reasoning_effort` the
 * model does not accept, or move it to the nearest level it does (the app sends one
 * fixed set of levels for every slot).
 */
const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
export function fitReasoningEffort(body: Record<string, unknown>, efforts: readonly string[] | undefined): void {
  // The responses format nests the level.
  const nested = obj(body.reasoning);
  if (typeof nested?.effort === "string") {
    const inner: Record<string, unknown> = { reasoning_effort: nested.effort };
    fitReasoningEffort(inner, efforts);
    const { effort: _dropped, ...rest } = nested;
    const next = typeof inner.reasoning_effort === "string" ? { ...rest, effort: inner.reasoning_effort } : rest;
    if (Object.keys(next).length > 0) body.reasoning = next;
    else delete body.reasoning;
  }
  const want = body.reasoning_effort;
  if (typeof want !== "string") return;
  if (!efforts || efforts.length === 0) {
    delete body.reasoning_effort;
    return;
  }
  if (efforts.includes(want)) return;
  if (want === "none") {
    delete body.reasoning_effort;
    return;
  }
  const rank = (e: string) => LEVELS.indexOf(e);
  const below = efforts.filter((e) => rank(e) >= 0 && rank(e) <= rank(want) && e !== "none").sort((a, b) => rank(b) - rank(a));
  const above = efforts.filter((e) => rank(e) > rank(want)).sort((a, b) => rank(a) - rank(b));
  const pick = below[0] ?? above[0];
  if (pick) body.reasoning_effort = pick;
  else delete body.reasoning_effort;
}
