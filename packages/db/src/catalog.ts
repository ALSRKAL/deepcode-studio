/**
 * Development catalog: upstream provider, model routes, prices and placeholder plans.
 *
 * Sources: https://opencode.ai/docs/go, read 2026-11-14.
 * - Base URLs and the model -> native API mapping come from the docs' endpoint table.
 *   The docs say every text model also works through the other APIs; we route each
 *   model to its native API.
 * - Prices marked `verified: true` are the docs' Go per-token prices. Others are a
 *   conservative PLACEHOLDER and must be replaced before launch.
 * - Tiered prices (Claude Haiku 5.5 and GPT 6 Luna have higher prices above 100K /
 *   272K context) are NOT modelled yet; the lower tier is used.
 * - The Gemini 4 Argon price is a promotional 50% discount "through November 30, 2026".
 *
 * PLANS ARE PLACEHOLDERS for development only (docs/plan/04 §6, decision 5).
 */
import type { UpstreamApiType } from "@deepcode/shared";

export const OPENCODE_GO_PROVIDER = {
  id: "opencode-go",
  displayName: "OpenCode Go",
  baseUrls: {
    "openai-chat-completions": "https://opencode.ai/inference/go/openai/v1",
    "openai-responses": "https://opencode.ai/inference/go/openai/v1",
    "anthropic-messages": "https://opencode.ai/inference/go/anthropic/v1",
    "google-generative-ai": "https://opencode.ai/inference/go/google/v1beta",
  } satisfies Record<UpstreamApiType, string>,
  // The Go usage policy asks clients to send a stable session id in this header.
  sessionHeader: "x-opencode-session",
  // Public model list (no key needed), OpenCode catalog format (admin "Sync models").
  catalogFormat: "opencode",
  modelsUrl: "https://opencode.ai/inference/go/v1/models",
  hideModelPattern: null as string | null,
};

/**
 * Provider presets the admin can enable (seeded disabled). Read 2026-11-15:
 * https://opencode.ai/docs/zen — Zen free chat models "require OpenCode; use paid
 * models or Go from other clients", so they are imported hidden.
 */
export const OPENCODE_ZEN_PROVIDER = {
  id: "opencode-zen",
  displayName: "OpenCode Zen",
  baseUrls: {
    "openai-chat-completions": "https://opencode.ai/inference/openai/v1",
    "openai-responses": "https://opencode.ai/inference/openai/v1",
    "anthropic-messages": "https://opencode.ai/inference/anthropic/v1",
    "google-generative-ai": "https://opencode.ai/inference/google/v1beta",
  } satisfies Record<UpstreamApiType, string>,
  sessionHeader: "x-opencode-session",
  catalogFormat: "opencode",
  modelsUrl: "https://opencode.ai/inference/v1/models",
  hideModelPattern: "(-free$|^big-pickle$)",
};

export const OPENROUTER_PROVIDER = {
  id: "openrouter",
  displayName: "OpenRouter",
  baseUrls: { "openai-chat-completions": "https://openrouter.ai/api/v1" } as Partial<Record<UpstreamApiType, string>>,
  sessionHeader: null as string | null,
  catalogFormat: "openai",
  modelsUrl: "https://openrouter.ai/api/v1/models",
  hideModelPattern: null as string | null,
};

interface CatalogModel {
  id: string;
  apiType: UpstreamApiType;
  /** USD per million tokens: [input, output, cached input]. */
  usd: [number, number, number];
  verified: boolean;
  /** Provider trains on prompts (per the docs' privacy table). Excluded from default plans. */
  trainsOnPrompts?: boolean;
  free?: boolean;
}

const PLACEHOLDER: [number, number, number] = [3, 15, 0.3];

export const CATALOG_MODELS: CatalogModel[] = [
  // OpenAI Responses
  { id: "grok-4.7", apiType: "openai-responses", usd: PLACEHOLDER, verified: false },
  { id: "gpt-6-luna", apiType: "openai-responses", usd: [0.1, 0.5, 0.01], verified: true },
  { id: "gpt-5.6-luna", apiType: "openai-responses", usd: PLACEHOLDER, verified: false },
  { id: "muse-spark-1.3-contributor", apiType: "openai-responses", usd: PLACEHOLDER, verified: false, trainsOnPrompts: true },
  { id: "muse-spark-1.2-contributor", apiType: "openai-responses", usd: PLACEHOLDER, verified: false, trainsOnPrompts: true },
  // Anthropic Messages
  { id: "claude-haiku-5-5", apiType: "anthropic-messages", usd: [0.1, 0.5, 0.01], verified: true },
  { id: "minimax-m3", apiType: "anthropic-messages", usd: PLACEHOLDER, verified: false },
  { id: "qwen3.8-max", apiType: "anthropic-messages", usd: PLACEHOLDER, verified: false },
  { id: "qwen3.8-flash", apiType: "anthropic-messages", usd: PLACEHOLDER, verified: false },
  { id: "qwen3.7-plus", apiType: "anthropic-messages", usd: PLACEHOLDER, verified: false },
  // Google
  { id: "gemini-4-argon", apiType: "google-generative-ai", usd: [2, 10, 0.1], verified: true },
  // OpenAI Chat Completions
  { id: "glm-5.3-flash", apiType: "openai-chat-completions", usd: [0.15, 0.5, 0.03], verified: true },
  { id: "glm-5.3", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "kimi-k3.1-pro", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "kimi-k3", apiType: "openai-chat-completions", usd: [3, 15, 0.3], verified: true },
  { id: "kimi-k2.7-code", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "longcat-2.5", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "hungerg-free", apiType: "openai-chat-completions", usd: [0, 0, 0], verified: true, free: true },
  { id: "deepseek-v4.1-flash", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "deepseek-v4-pro", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "mimo-v2.6-flash", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "mimo-v2.6-pro", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "mimo-v2.5", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "mimo-v2.5-pro", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "minimax-m3.1-flash", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "hy4", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "hy4-preview", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "hy3", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "step-5-preview", apiType: "openai-chat-completions", usd: PLACEHOLDER, verified: false },
  { id: "beam-free", apiType: "openai-chat-completions", usd: [0, 0, 0], verified: true, free: true },
  { id: "iceman-contributor-free", apiType: "openai-chat-completions", usd: [0, 0, 0], verified: true, free: true, trainsOnPrompts: true },
  { id: "longcat-2.5-free", apiType: "openai-chat-completions", usd: [0, 0, 0], verified: true, free: true },
  // Free tier (owner decision 2026-11-23): Hy4 Flash Free costs $0 on Go.
  { id: "hy4-flash-free", apiType: "openai-chat-completions", usd: [0, 0, 0], verified: true, free: true },
];

export const usdPerMTokToCredits = (usd: number) => Math.round(usd * 1_000_000);

/**
 * OpenCode Go allowance pricing (https://opencode.ai/docs/go, read 2026-11-16).
 *
 * A Go subscription is ONE monthly allowance; each model's "monthly limit" says how
 * many dollars of its token price fill that allowance (5-hour window 20%, weekly 50%).
 * $1 of a $15-limit model therefore uses 4x the allowance of $1 of a $60-limit model.
 * Our credit price = Go token price x (60 / model limit), so one Go key carries about
 * GO_KEY_CREDITS credits per month whatever the model mix, and plans can be sized
 * against keys. Peak prices are used where Go has peak/off-peak, the lower context
 * tier where it has tiers. Models that train on prompts are left out on purpose.
 */
export type GoTier = "free" | "economy" | "mid" | "premium";
export interface GoModelPrice {
  /** USD per 1M tokens: input, output, cached read. */
  usd: [number, number, number];
  /** Go monthly limit in USD (Go plan); null = free model. */
  monthlyLimitUsd: number | null;
  tier: GoTier;
}
export const GO_KEY_CREDITS = 60_000_000;
export const GO_MODEL_PRICES: Record<string, GoModelPrice> = {
  "beam-free": { usd: [0, 0, 0], monthlyLimitUsd: null, tier: "free" },
  "hy4-flash-free": { usd: [0, 0, 0], monthlyLimitUsd: null, tier: "free" },
  "longcat-2.5-free": { usd: [0, 0, 0], monthlyLimitUsd: null, tier: "free" },
  "deepseek-v4.1-flash": { usd: [0.3, 1.2, 0.006], monthlyLimitUsd: 100, tier: "economy" },
  "hungerg-free": { usd: [0, 0, 0], monthlyLimitUsd: null, tier: "free" },
  "glm-5.3-flash": { usd: [0.15, 0.5, 0.03], monthlyLimitUsd: 60, tier: "economy" },
  "kimi-k2.7-code": { usd: [0.95, 4, 0.19], monthlyLimitUsd: 60, tier: "economy" },
  "longcat-2.5": { usd: [0.3, 1.2, 0.006], monthlyLimitUsd: 60, tier: "economy" },
  "mimo-v2.6-flash": { usd: [0.14, 0.28, 0.0028], monthlyLimitUsd: 60, tier: "economy" },
  "mimo-v2.5": { usd: [0.14, 0.28, 0.0028], monthlyLimitUsd: 60, tier: "economy" },
  "minimax-m3": { usd: [0.3, 1.2, 0.06], monthlyLimitUsd: 60, tier: "economy" },
  "qwen3.7-plus": { usd: [0.4, 1.6, 0.04], monthlyLimitUsd: 60, tier: "economy" },
  hy4: { usd: [0.834, 2.501, 0.042], monthlyLimitUsd: 60, tier: "economy" },
  hy3: { usd: [0.14, 0.58, 0.035], monthlyLimitUsd: 60, tier: "economy" },
  "qwen3.8-flash": { usd: [0.15, 0.47, 0.016], monthlyLimitUsd: 30, tier: "mid" },
  "hy4-preview": { usd: [0.834, 2.501, 0.042], monthlyLimitUsd: 30, tier: "mid" },
  "gemini-4-argon": { usd: [2, 10, 0.1], monthlyLimitUsd: 30, tier: "mid" },
  "minimax-m3.1-flash": { usd: [0.15, 0.6, 0.015], monthlyLimitUsd: 20, tier: "mid" },
  "glm-5.3": { usd: [1.4, 4.4, 0.26], monthlyLimitUsd: 15, tier: "premium" },
  "kimi-k3.1-pro": { usd: [2, 10, 0.2], monthlyLimitUsd: 15, tier: "premium" },
  "kimi-k3": { usd: [3, 15, 0.3], monthlyLimitUsd: 15, tier: "premium" },
  "step-5-preview": { usd: [1, 2.7, 0.1], monthlyLimitUsd: 15, tier: "premium" },
  "mimo-v2.6-pro": { usd: [0.435, 0.87, 0.003625], monthlyLimitUsd: 15, tier: "premium" },
  "mimo-v2.5-pro": { usd: [0.435, 0.87, 0.003625], monthlyLimitUsd: 15, tier: "premium" },
  "qwen4-max": { usd: [1.5, 4.5, 0.075], monthlyLimitUsd: 15, tier: "premium" },
  "qwen3.8-max": { usd: [2, 6, 0.25], monthlyLimitUsd: 15, tier: "premium" },
  "deepseek-v4-pro": { usd: [1.32, 3.96, 0.044], monthlyLimitUsd: 15, tier: "premium" },
  "grok-4.7": { usd: [2, 6, 0.5], monthlyLimitUsd: 15, tier: "premium" },
  "gpt-6-luna": { usd: [0.1, 0.5, 0.01], monthlyLimitUsd: 15, tier: "premium" },
  "gpt-5.6-luna": { usd: [0.2, 1.2, 0.02], monthlyLimitUsd: 15, tier: "premium" },
  "claude-haiku-5-5": { usd: [0.1, 0.5, 0.01], monthlyLimitUsd: 15, tier: "premium" },
};

/** Credits per 1M tokens [input, output, cached] for a Go model, weighted by its allowance share. */
export function goWeightedCredits(price: GoModelPrice): [number, number, number] {
  const weight = price.monthlyLimitUsd ? 60 / price.monthlyLimitUsd : 0;
  return price.usd.map((usd) => usdPerMTokToCredits(usd * weight)) as [number, number, number];
}

/**
 * Free tier (owner decision 2026-11-23): OpenCode Go only, so free usage never
 * draws down Synthetic. `hy4-flash-free` is $0; `deepseek-v4.1-flash` is the paid
 * fallback for harder tasks and is metered against the free plan's credits.
 */
export const GO_FREE_MODELS = ["hy4-flash-free", "deepseek-v4.1-flash"] as const;
export const GO_FREE_PLAN_CREDITS = 1_500_000;

/**
 * Public models carry DeepCode names (owner decision 2026-12-02): every public plan
 * offers DeepCode Max plus the free slots, and users never see the upstream name. Plans differ
 * by credits, requests per minute and parallel streams. The gateway maps the old
 * upstream ids to these names, so older apps and saved sessions keep working.
 */
export interface PublicBrandedModel {
  id: string;
  displayName: string;
  description: string;
  upstreamModel: string;
  free: boolean;
  contextWindow: number;
  sortOrder: number;
  badge?: "recommended" | "new";
  /** Plans whose users get this name (one tier name per plan). */
  plans: readonly string[];
}
/**
 * One DeepSeek model, a stronger name on each plan (owner request 2026-12-02): an
 * upgrade should feel like an upgrade. Beyond the name the tiers differ for real:
 * reasoning levels in the app (Flow/Plus up to "high", Max/Ultra up to "max"), the
 * plan's output cap (32K / 64K), requests per minute and parallel streams.
 */
export const PUBLIC_BRANDED_MODELS: readonly PublicBrandedModel[] = [
  {
    id: "deepcode-flow",
    displayName: "DeepCode Flow",
    description: "Smart, fast agent model for everyday coding.",
    upstreamModel: "deepseek-v4.1-flash",
    free: false,
    contextWindow: 1_000_000,
    sortOrder: 1,
    badge: "recommended",
    // Not on the Free plan: DeepSeek is for the 24-hour trial and subscribers (2026-12-22).
    plans: ["trial"],
  },
  {
    id: "deepcode-plus",
    displayName: "DeepCode Plus",
    description: "Sharper reasoning for daily development.",
    upstreamModel: "deepseek-v4.1-flash",
    free: false,
    contextWindow: 1_000_000,
    sortOrder: 1,
    badge: "recommended",
    plans: ["starter-monthly"],
  },
  {
    id: "deepcode-max",
    displayName: "DeepCode Max",
    description: "Deep reasoning for complex, multi-file work.",
    upstreamModel: "deepseek-v4.1-flash",
    free: false,
    contextWindow: 1_000_000,
    sortOrder: 1,
    badge: "recommended",
    plans: ["pro-monthly"],
  },
  {
    id: "deepcode-ultra",
    displayName: "DeepCode Ultra",
    description: "Our flagship: maximum reasoning for the hardest tasks.",
    upstreamModel: "deepseek-v4.1-flash",
    free: false,
    contextWindow: 1_000_000,
    sortOrder: 1,
    badge: "recommended",
    plans: ["team-monthly", "owner"],
  },
];
/**
 * Free slots (owner request 2026-12-02): OpenCode Go rotates its free models, so the
 * app ships these fixed ids and the gateway's free-model sync (freeModelSync.ts) puts
 * each current free Go model into one, strongest first. A slot without a model is
 * hidden. Every public plan lists all slots; the catalog decides which ones show.
 */
export const FREE_MODEL_SLOTS: ReadonlyArray<{ id: string; displayName: string }> = [
  { id: "deepcode-swift", displayName: "DeepCode Swift" },
  { id: "deepcode-spark", displayName: "DeepCode Spark" },
  { id: "deepcode-nova", displayName: "DeepCode Nova" },
  { id: "deepcode-pulse", displayName: "DeepCode Pulse" },
  // Room for more free models at once (owner request 2026-12-28); installed apps show any
  // id the server lists, so these need no app update.
  { id: "deepcode-comet", displayName: "DeepCode Comet" },
  { id: "deepcode-orbit", displayName: "DeepCode Orbit" },
  { id: "deepcode-lumen", displayName: "DeepCode Lumen" },
  { id: "deepcode-echo", displayName: "DeepCode Echo" },
];
const FREE_SLOT_IDS = FREE_MODEL_SLOTS.map((s) => s.id);
/** A plan's models: its DeepSeek tier name first (the app's default), then the free slots. */
export function publicModelsFor(planId: string): string[] {
  const tier = PUBLIC_BRANDED_MODELS.find((m) => m.plans.includes(planId));
  return [...(tier ? [tier.id] : []), ...FREE_SLOT_IDS];
}
/** Every public DeepCode name (all tiers and slots). */
export const PUBLIC_MODELS: readonly string[] = [...PUBLIC_BRANDED_MODELS.map((m) => m.id), ...FREE_SLOT_IDS];
/** Upstream id -> its DeepCode names (requests naming the upstream id are mapped to the plan's one). */
export const BRANDED_BY_UPSTREAM: Readonly<Record<string, readonly string[]>> = PUBLIC_BRANDED_MODELS.reduce<Record<string, string[]>>(
  (acc, m) => {
    (acc[m.upstreamModel] ??= []).push(m.id);
    return acc;
  },
  {},
);
/** Requests per minute per public plan (owner decision 2026-12-02). */
export const PUBLIC_PLAN_RPM = { free: 25, trial: 25, "starter-monthly": 45, "pro-monthly": 80, "team-monthly": 150 } as const;
/**
 * Parallel streams per public plan. Free was 1, so a sub-agent or a reconnect that
 * arrived before the dropped stream freed its slot got a 429 and stopped the agent.
 */
export const PUBLIC_PLAN_STREAMS = { free: 2, trial: 2, "starter-monthly": 3, "pro-monthly": 4, "team-monthly": 8 } as const;

/**
 * Go-only plan distribution (owner decision 2026-11-23). Every public plan runs
 * on OpenCode Go; Synthetic is reserved for the owner's private plan.
 *
 * Capacity: one Go key carries GO_KEY_CREDITS (60M) per month. Two active keys
 * carry 120M, enough for 10 users on the top plan (10 x team 10M = 100M).
 */
export const GO_STARTER_MODELS = [
  ...GO_FREE_MODELS,
  "hungerg-free",
  "glm-5.3-flash",
  "longcat-2.5",
  "mimo-v2.6-flash",
  "minimax-m3",
  "qwen3.7-plus",
  "hy4",
  "hy3",
  "kimi-k2.7-code",
] as const;
export const GO_PRO_MODELS = [
  ...GO_STARTER_MODELS,
  "qwen3.8-flash",
  "hy4-preview",
  "gemini-4-argon",
  "minimax-m3.1-flash",
] as const;
export const GO_TEAM_MODELS = [
  ...GO_PRO_MODELS,
  "glm-5.3",
  "kimi-k3.1-pro",
  "kimi-k3",
  "step-5-preview",
  "mimo-v2.6-pro",
  "deepseek-v4-pro",
  "gpt-6-luna",
  "gpt-5.6-luna",
  "claude-haiku-5-5",
  "grok-4.7",
  "qwen4-max",
  "qwen3.8-max",
] as const;

/**
 * Monthly credits for the Go-only public plans. One Go key carries 60M credits;
 * Team is 10M (owner decision 2026-12-02): one key carries 6 Team users; add a
 * Go key per 6 more. Free models (Swift, Spark) cost no credits.
 */
export const GO_PUBLIC_PLAN_CREDITS = {
  "starter-monthly": 2_500_000,
  "pro-monthly": 4_000_000,
  "team-monthly": 10_000_000,
} as const;

/** Private owner plan: Go models plus the Synthetic branded models. */
export const OWNER_PLAN_ID = "owner";
export const OWNER_PLAN_CREDITS = 60_000_000;
export const OWNER_SYNTHETIC_MODELS = [
  "deepcode-default",
  "deepcode-lite",
  "deepcode-general",
  "deepcode-fast-agent",
  "deepcode-mid",
  "deepcode-coder-pro",
  "deepcode-architect",
] as const;
export const OWNER_MODELS = [...new Set<string>([...publicModelsFor("owner"), ...GO_TEAM_MODELS, ...OWNER_SYNTHETIC_MODELS])];

/** Hosted Go-only public plan layout (owner decision 2026-11-23). */
export const GO_PLAN_LAYOUT: Record<string, { creditsPerPeriod: number; allowedModels: string[] }> = {
  "starter-monthly": {
    creditsPerPeriod: GO_PUBLIC_PLAN_CREDITS["starter-monthly"],
    allowedModels: publicModelsFor("starter-monthly"),
  },
  "pro-monthly": {
    creditsPerPeriod: GO_PUBLIC_PLAN_CREDITS["pro-monthly"],
    allowedModels: publicModelsFor("pro-monthly"),
  },
  "team-monthly": {
    creditsPerPeriod: GO_PUBLIC_PLAN_CREDITS["team-monthly"],
    allowedModels: publicModelsFor("team-monthly"),
  },
};

/** Card facts for the website (the desktop gets the same names from GET /v1/models). */
export const GO_FREE_MODEL_CARDS: ReadonlyArray<{
  id: string;
  displayName: string;
  description: string;
  contextWindow: number;
  sortOrder: number;
}> = [
  {
    id: "hy4-flash-free",
    displayName: "Hy4 Flash Free",
    description: "Everyday agent work with images and a 1M context (Hy4 Flash).",
    contextWindow: 1_048_576,
    sortOrder: 45,
  },
  {
    id: "deepseek-v4.1-flash",
    displayName: "DeepSeek Flash",
    description: "Strong reasoning and coding at a low price (DeepSeek V4.1 Flash).",
    contextWindow: 1_000_000,
    sortOrder: 46,
  },
];

export const PLACEHOLDER_PLANS = [
  {
    id: "free",
    tier: "free" as const,
    nameEn: "Free",
    nameAr: "مجاني",
    priceCents: 0,
    creditsPerPeriod: GO_FREE_PLAN_CREDITS,
    rpmLimit: PUBLIC_PLAN_RPM.free,
    maxConcurrentStreams: 2,
    allowedModels: publicModelsFor("free"),
    maxOutputTokens: 32_768,
    maxDevices: 1,
    maxKeys: 1,
    sortOrder: 0,
  },
  {
    id: "starter-monthly",
    tier: "starter" as const,
    nameEn: "Starter",
    nameAr: "المبتدئ",
    priceCents: 1_000,
    creditsPerPeriod: GO_PUBLIC_PLAN_CREDITS["starter-monthly"],
    rpmLimit: PUBLIC_PLAN_RPM["starter-monthly"],
    maxConcurrentStreams: 3,
    allowedModels: publicModelsFor("starter-monthly"),
    maxOutputTokens: 32_768,
    maxDevices: 2,
    sortOrder: 1,
  },
  {
    id: "pro-monthly",
    tier: "pro" as const,
    nameEn: "Pro",
    nameAr: "احترافي",
    priceCents: 3_000,
    creditsPerPeriod: GO_PUBLIC_PLAN_CREDITS["pro-monthly"],
    rpmLimit: PUBLIC_PLAN_RPM["pro-monthly"],
    maxConcurrentStreams: 4,
    allowedModels: publicModelsFor("pro-monthly"),
    maxOutputTokens: 64_000,
    maxDevices: 3,
    sortOrder: 2,
  },
  {
    id: "team-monthly",
    tier: "team" as const,
    nameEn: "Team",
    nameAr: "الفريق",
    priceCents: 8_000,
    creditsPerPeriod: GO_PUBLIC_PLAN_CREDITS["team-monthly"],
    rpmLimit: PUBLIC_PLAN_RPM["team-monthly"],
    maxConcurrentStreams: 8,
    allowedModels: publicModelsFor("team-monthly"),
    maxOutputTokens: 64_000,
    maxDevices: 10,
    sortOrder: 3,
  },
  {
    id: OWNER_PLAN_ID,
    tier: "team" as const,
    nameEn: "Owner",
    nameAr: "المالك",
    priceCents: 0,
    creditsPerPeriod: OWNER_PLAN_CREDITS,
    rpmLimit: 120,
    maxConcurrentStreams: 8,
    allowedModels: [...OWNER_MODELS],
    maxOutputTokens: 64_000,
    maxDevices: 10,
    maxKeys: 10,
    isPublic: false,
    sortOrder: 99,
  },
];

/**
 * Synthetic.new upstream (owner decision 2026-11-16: replaces OpenCode).
 * Docs read 2026-11-16: https://dev.synthetic.new/docs/api/overview,
 * https://dev.synthetic.new/docs/api/models, https://synthetic.new/pricing/models.
 * - One OpenAI-compatible and one Anthropic-compatible base; quotas and web search
 *   live under /v2 on the same host.
 * - Subscriptions have a weekly credit limit drawn at a per-model discounted rate;
 *   our credit price IS that discounted rate (1 credit = $0.000001 of allowance),
 *   so plan credits map 1:1 onto Synthetic's own limit. Cached input is charged at
 *   25% of input (owner decision: 75% discount on cache hits).
 * - `infinite:` aliases do not count against the limit (credit price 0) and must
 *   stream; `fast:` doubles the draw and is mutually exclusive with `infinite:`.
 */
export const SYNTHETIC_PROVIDER = {
  id: "synthetic",
  displayName: "Synthetic",
  baseUrls: {
    "openai-chat-completions": "https://api.synthetic.new/openai/v1",
    "anthropic-messages": "https://api.synthetic.new/anthropic/v1",
  } as Partial<Record<UpstreamApiType, string>>,
  sessionHeader: null as string | null,
  catalogFormat: "manual",
  modelsUrl: null as string | null,
  hideModelPattern: null as string | null,
};

/** Synthetic API origin (quotas, search) derived from a provider base URL. */
export const SYNTHETIC_API_ORIGIN = "https://api.synthetic.new";

export interface BrandedModel {
  id: string;
  displayName: string;
  description: string;
  upstreamModel: string;
  contextWindow: number;
  /** Synthetic subscription-discounted USD per 1M tokens: input, output. */
  usd: [number, number];
  /** Synthetic's discounted cached-input rate (USD per 1M); our cached price never goes below it. */
  cachedUsd: number;
  vision: boolean;
  /** starter = every paid plan; pro = Pro and Team only. */
  minTier: "starter" | "pro";
  sortOrder: number;
  badge?: "recommended" | "new";
}

/** Strongest → lightest. Clients only ever see these ids; upstream targets can rotate. */
export const SYNTHETIC_MODELS: BrandedModel[] = [
  { id: "deepcode-architect", displayName: "DeepCode Architect", description: "Strongest reasoning, architecture and vision (Kimi K3.1 Pro).", upstreamModel: "syn:large:vision", contextWindow: 512_000, usd: [1.0, 7.0], cachedUsd: 0.1, vision: true, minTier: "pro", sortOrder: 10 },
  { id: "deepcode-coder-pro", displayName: "DeepCode Coder Pro", description: "Heavy multi-file coding and complex tool calling (GLM-5.3).", upstreamModel: "hf:zai-org/GLM-5.3", contextWindow: 512_000, usd: [0.4, 2.2], cachedUsd: 0.07, vision: false, minTier: "pro", sortOrder: 20 },
  { id: "deepcode-default", displayName: "DeepCode Default", description: "Best speed and coding for everyday work (DeepSeek V4.1 Flash).", upstreamModel: "syn:large:text", contextWindow: 512_000, usd: [0.06, 0.3], cachedUsd: 0.003, vision: true, minTier: "starter", sortOrder: 30, badge: "recommended" },
  { id: "deepcode-fast-agent", displayName: "DeepCode Fast Agent", description: "Fast interactive agent and quick code edits (GLM-5.3 Flash).", upstreamModel: "hf:zai-org/GLM-5.3-Flash", contextWindow: 512_000, usd: [0.1, 0.25], cachedUsd: 0.02, vision: false, minTier: "starter", sortOrder: 40 },
  { id: "deepcode-mid", displayName: "DeepCode Mid", description: "Unit tests, refactoring and documentation (Qwen3.8 27B).", upstreamModel: "hf:Qwen/Qwen3.8-27B", contextWindow: 256_000, usd: [0.23, 1.1], cachedUsd: 0.05, vision: false, minTier: "starter", sortOrder: 50 },
  { id: "deepcode-lite", displayName: "DeepCode Lite", description: "Light, very high-volume tasks (GLM-4.7 Flash).", upstreamModel: "syn:small:text", contextWindow: 192_000, usd: [0.01, 0.05], cachedUsd: 0.003, vision: false, minTier: "starter", sortOrder: 60 },
  { id: "deepcode-general", displayName: "DeepCode General", description: "Writing, translation and summaries (gpt-oss 120B).", upstreamModel: "hf:openai/gpt-oss-120b", contextWindow: 128_000, usd: [0.01, 0.05], cachedUsd: 0.003, vision: false, minTier: "starter", sortOrder: 70 },
  { id: "deepcode-background", displayName: "DeepCode Background", description: "Free background mode: slower, never uses credits (indexing, commits, summaries).", upstreamModel: "infinite:small:vision", contextWindow: 512_000, usd: [0, 0], cachedUsd: 0, vision: true, minTier: "starter", sortOrder: 80 },
];

/**
 * Credits per 1M tokens [input, output, cached input]. Cached input = 25% of input
 * (75% discount), but never below Synthetic's own cached rate, so a cache hit never
 * costs us more than we charge (the cheapest models cache at 30% of input upstream).
 */
export function syntheticCredits(model: BrandedModel): [number, number, number] {
  const [input, output] = model.usd;
  return [usdPerMTokToCredits(input), usdPerMTokToCredits(output), usdPerMTokToCredits(Math.max(input * 0.25, model.cachedUsd))];
}

/**
 * Plans on Synthetic (owner decision 2026-11-16), sized from a measured Synthetic Go
 * key: $9/month buys $2.10/week ≈ $9.1/month of usage at the discounted rates
 * (measured 2026-11-16 with four controlled requests, all → $2.10/week), i.e.
 * ≈ 9.1M credits of upstream draw per key per month.
 *
 * Credits are charged at exactly Synthetic's discounted rate, except cached input
 * (we charge 25% of input; Synthetic draws 5–10%), so a plan's credits are also the
 * WORST-CASE upstream draw. Prices keep a margin even if every credit is spent
 * without caching; typical coding use (≈40% of credits, heavy prompt caching) costs
 * a fraction of that. Expensive models only appear on the plans that can carry them.
 *
 * Go does NOT include `fast:` or `infinite:` (Synthetic answers 400/402), so
 * deepcode-background is hidden and fast mode is off until the key is on Big.
 */
export const SYNTHETIC_GO_KEY = { usdPerMonth: 9, weeklyDrawCredits: 2_100_000, monthlyDrawCredits: 9_100_000 };

export interface PlanLayout {
  priceCents: number;
  creditsPerPeriod: number;
  rpmLimit: number;
  maxConcurrentStreams: number;
  maxDevices: number;
  maxOutputTokens: number;
  allowedModels: string[];
}

// Trial runs on the same Go free models as the free tier (owner decision 2026-11-23),
// so trial usage never draws down Synthetic's weekly credit.
// The 24-hour trial keeps the two free plan models plus the limited-time HungerG
// Free reasoning model (owner decision 2026-11-24).
const TRIAL_MODELS = publicModelsFor("trial");
// Synthetic layouts are kept for the owner's private plan/reference only; public
// plans are Go-only (GO_PLAN_LAYOUT above).
const STARTER_MODELS = [
  "deepcode-default",
  "deepcode-lite",
  "deepcode-general",
  "deepcode-fast-agent",
];
const PRO_MODELS = [...STARTER_MODELS, "deepcode-mid", "deepcode-coder-pro"];
const TEAM_MODELS = [...PRO_MODELS, "deepcode-architect"];

/** INR prices (paise). */
export const SYNTHETIC_PLAN_LAYOUT: Record<string, PlanLayout> = {
  "starter-monthly": { priceCents: 29_900, creditsPerPeriod: 2_500_000, rpmLimit: 20, maxConcurrentStreams: 2, maxDevices: 2, maxOutputTokens: 32_000, allowedModels: STARTER_MODELS },
  "pro-monthly": { priceCents: 79_900, creditsPerPeriod: 7_000_000, rpmLimit: 40, maxConcurrentStreams: 4, maxDevices: 3, maxOutputTokens: 64_000, allowedModels: PRO_MODELS },
  "team-monthly": { priceCents: 199_900, creditsPerPeriod: 20_000_000, rpmLimit: 60, maxConcurrentStreams: 8, maxDevices: 10, maxOutputTokens: 64_000, allowedModels: TEAM_MODELS },
};

/** Which branded models each plan offers (kept for callers that only need the lists). */
export const SYNTHETIC_PLAN_MODELS: Record<string, string[]> = Object.fromEntries(
  Object.entries(SYNTHETIC_PLAN_LAYOUT).map(([id, p]) => [id, p.allowedModels]),
);

/**
 * Free trial: every new account gets 24 hours of DeepCode Flow and the free models.
 * After it the account continues on the Free plan with the free models only (owner
 * decision 2026-12-22). 1.5M credits covers roughly 200 typical Hy4 requests; Hy4 Flash Free itself
 * costs nothing upstream, so the trial has no fixed cost.
 */
export const TRIAL_HOURS = 24;
export const TRIAL_PLAN = {
  id: "trial",
  tier: "free" as const,
  nameEn: "Free trial",
  nameAr: "تجربة مجانية",
  priceCents: 0,
  currency: "INR",
  creditsPerPeriod: 1_500_000,
  rpmLimit: PUBLIC_PLAN_RPM.trial,
  maxConcurrentStreams: PUBLIC_PLAN_STREAMS.trial,
  maxKeys: 1,
  maxDevices: 1,
  maxOutputTokens: 32_768,
  allowedModels: TRIAL_MODELS,
  isPublic: false,
  sortOrder: 0,
};

/** Branded models hidden because the current Synthetic plan cannot serve them. */
export const SYNTHETIC_UNAVAILABLE_MODELS: Record<string, string> = {
  "deepcode-background": "Needs Synthetic Big (infinite mode); the Go key answers 402.",
};

/**
 * Catalog family of DeepCode models the admin added from the admin page (2026-12-22).
 * Together with PUBLIC_MODELS they are the names users see.
 */
export const ADDED_MODEL_FAMILY = "deepcode-added";
