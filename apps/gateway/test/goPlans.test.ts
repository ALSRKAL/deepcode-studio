import { describe, expect, it } from "vitest";
import {
  BRANDED_BY_UPSTREAM,
  GO_KEY_CREDITS,
  GO_MODEL_PRICES,
  GO_PLAN_LAYOUT,
  GO_PUBLIC_PLAN_CREDITS,
  OWNER_MODELS,
  OWNER_SYNTHETIC_MODELS,
  PLACEHOLDER_PLANS,
  PUBLIC_BRANDED_MODELS,
  PUBLIC_MODELS,
  PUBLIC_PLAN_RPM,
  TRIAL_PLAN,
} from "@deepcode/db";

/**
 * Public plans (owner decision 2026-12-02): every public plan offers the same three
 * DeepCode-named models on OpenCode Go; plans differ by credits, RPM and streams.
 * The owner keeps Synthetic and the full Go list on a private plan.
 */
describe("public plan distribution", () => {
  it("public plans offer DeepCode Max plus the free slots, never Synthetic or upstream names", () => {
    expect([...PUBLIC_MODELS]).toEqual(["deepcode-max", "deepcode-swift", "deepcode-spark", "deepcode-nova", "deepcode-pulse"]);
    const synthetic = new Set<string>(OWNER_SYNTHETIC_MODELS);
    for (const layout of Object.values(GO_PLAN_LAYOUT)) expect(layout.allowedModels).toEqual([...PUBLIC_MODELS]);
    expect([...TRIAL_PLAN.allowedModels]).toEqual([...PUBLIC_MODELS]);
    for (const plan of PLACEHOLDER_PLANS.filter((p) => p.isPublic !== false && p.id !== "owner")) {
      for (const id of plan.allowedModels) {
        expect(synthetic.has(id)).toBe(false);
        expect(PUBLIC_MODELS).toContain(id);
      }
    }
  });

  it("each DeepCode name maps to a priced Go model; DeepCode Max is DeepSeek V4.1 Flash", () => {
    for (const m of PUBLIC_BRANDED_MODELS) {
      expect(GO_MODEL_PRICES[m.upstreamModel]).toBeDefined();
      expect(BRANDED_BY_UPSTREAM[m.upstreamModel]).toBe(m.id);
      expect(m.displayName).not.toMatch(/deepseek|hy4|hunger/i);
    }
    expect(PUBLIC_BRANDED_MODELS.find((m) => m.id === "deepcode-max")!.upstreamModel).toBe("deepseek-v4.1-flash");
  });

  it("RPM steps 25 / 45 / 80 / 150 and Team has 10M credits", () => {
    expect([PUBLIC_PLAN_RPM.free, PUBLIC_PLAN_RPM["starter-monthly"], PUBLIC_PLAN_RPM["pro-monthly"], PUBLIC_PLAN_RPM["team-monthly"]]).toEqual([25, 45, 80, 150]);
    expect(GO_PUBLIC_PLAN_CREDITS["team-monthly"]).toBe(10_000_000);
  });

  it("one Go key carries 6 Team users", () => {
    expect(GO_PUBLIC_PLAN_CREDITS["team-monthly"] * 6).toBeLessThanOrEqual(GO_KEY_CREDITS);
  });

  it("the owner keeps the public names, Synthetic and the full Go list", () => {
    for (const id of [...PUBLIC_MODELS, ...OWNER_SYNTHETIC_MODELS, "deepseek-v4.1-flash", "glm-5.3"]) expect(OWNER_MODELS).toContain(id);
  });
});
