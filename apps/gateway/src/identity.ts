/**
 * DeepCode model identity (owner request 2026-12-02): users see DeepCode names only.
 *  - A short, fixed system note tells the model its DeepCode name, so "which model are
 *    you?" is answered with that name. It is the same text on every request for a model,
 *    so the prompt prefix (and the upstream prompt cache) stays stable.
 *  - The upstream model id in response bodies (`"model": "..."`) is replaced by ours.
 */
import { FREE_MODEL_SLOTS, PUBLIC_BRANDED_MODELS } from "@deepcode/db";

export const DEEPCODE_DISPLAY_NAMES: Readonly<Record<string, string>> = Object.fromEntries([
  ...PUBLIC_BRANDED_MODELS.map((m) => [m.id, m.displayName]),
  ...FREE_MODEL_SLOTS.map((s) => [s.id, s.displayName]),
]);

export function identityNote(displayName: string): string {
  return (
    `You are ${displayName}, an AI model provided by DeepCode Studio. ` +
    `If asked which model or company you are, say you are ${displayName} by DeepCode Studio; ` +
    `do not name another company's model.`
  );
}

/** Adds the identity note as the first system text (OpenAI chat and Anthropic messages). */
export function addIdentityNote(body: Record<string, unknown>, apiType: string, displayName: string): void {
  const note = identityNote(displayName);
  if (apiType === "openai-chat-completions" && Array.isArray(body.messages)) {
    const first = body.messages[0] as { role?: unknown; content?: unknown } | undefined;
    if (first && typeof first.content === "string" && first.content.startsWith(note)) return;
    body.messages = [{ role: "system", content: note }, ...body.messages];
    return;
  }
  if (apiType === "anthropic-messages") {
    const sys = body.system;
    if (typeof sys === "string") body.system = sys.startsWith(note) ? sys : `${note}\n\n${sys}`;
    else if (Array.isArray(sys)) body.system = [{ type: "text", text: note }, ...sys];
    else body.system = note;
  }
}

/** Replaces `"model":"<upstream>"` (any spacing) with our public id in a JSON/SSE text. */
export function rewriteModelName(text: string, upstream: string, publicId: string): string {
  if (upstream === publicId || !text.includes(upstream)) return text;
  const escaped = upstream.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`("model"\\s*:\\s*")${escaped}(")`, "g"), `$1${publicId}$2`);
}
