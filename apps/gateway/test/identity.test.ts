import { describe, expect, it } from "vitest";
import { addIdentityNote, DEEPCODE_DISPLAY_NAMES, identityNote, rewriteModelName } from "../src/identity.js";

describe("DeepCode model identity", () => {
  it("knows every public name", () => {
    expect(DEEPCODE_DISPLAY_NAMES["deepcode-ultra"]).toBe("DeepCode Ultra");
    expect(DEEPCODE_DISPLAY_NAMES["deepcode-swift"]).toBe("DeepCode Swift");
    expect(DEEPCODE_DISPLAY_NAMES["glm-5.3"]).toBeUndefined();
  });

  it("prepends one fixed system note (chat) and never twice", () => {
    const body: Record<string, unknown> = { messages: [{ role: "system", content: "agent rules" }, { role: "user", content: "hi" }] };
    addIdentityNote(body, "openai-chat-completions", "DeepCode Max");
    addIdentityNote(body, "openai-chat-completions", "DeepCode Max");
    const msgs = body.messages as Array<{ role: string; content: string }>;
    expect(msgs).toHaveLength(3);
    expect(msgs[0]).toEqual({ role: "system", content: identityNote("DeepCode Max") });
    expect(msgs[1]!.content).toBe("agent rules");
  });

  it("adds the note to Anthropic system text or blocks", () => {
    const a: Record<string, unknown> = { system: "rules", messages: [] };
    addIdentityNote(a, "anthropic-messages", "DeepCode Spark");
    expect(a.system).toBe(`${identityNote("DeepCode Spark")}\n\nrules`);
    const b: Record<string, unknown> = { system: [{ type: "text", text: "rules" }], messages: [] };
    addIdentityNote(b, "anthropic-messages", "DeepCode Spark");
    expect((b.system as unknown[])[0]).toEqual({ type: "text", text: identityNote("DeepCode Spark") });
  });

  it("replaces the upstream model id in JSON and SSE text", () => {
    const sse = 'data: {"id":"x","model":"deepseek-v4.1-flash","choices":[]}\n\n';
    expect(rewriteModelName(sse, "deepseek-v4.1-flash", "deepcode-max")).toBe('data: {"id":"x","model":"deepcode-max","choices":[]}\n\n');
    expect(rewriteModelName('{"model" : "a.b"}', "a.b", "deepcode-swift")).toBe('{"model" : "deepcode-swift"}');
    // Only the model field: text that mentions the id elsewhere is untouched.
    expect(rewriteModelName('{"content":"deepseek-v4.1-flash"}', "deepseek-v4.1-flash", "deepcode-max")).toBe('{"content":"deepseek-v4.1-flash"}');
  });
});
