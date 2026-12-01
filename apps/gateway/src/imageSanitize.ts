/**
 * Images the upstream will reject, fixed or removed before they are sent (2026-12-02).
 *
 * Customer report: "[invalid_request_error] .messages[72]: You have uploaded an unsupported
 * image. Please make sure your image is valid and has one of the following formats: webp,
 * png, jpeg, and gif." One bad image in the history (an SVG/BMP/ICO the agent read, a
 * screenshot whose declared type does not match its bytes, a truncated paste) made every
 * later turn fail: the conversation was dead and the agent stopped.
 *
 * For every base64 image this reads the first bytes (magic numbers) and:
 *  - keeps it when it is png/jpeg/gif/webp, correcting a wrong declared media type;
 *  - replaces it with a short text note when it is another format, empty or undecodable.
 * Remote (http) images are left alone; the upstream fetches them.
 */

export type ImageFormat = "png" | "jpeg" | "gif" | "webp";

export const IMAGE_UNSUPPORTED_NOTE =
  "[An image was removed: its format is not supported (only png, jpeg, gif and webp are).]";
export const IMAGE_STRIPPED_NOTE = "[An image was removed because the model provider rejected it.]";

const MEDIA_TYPE: Record<ImageFormat, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** Detect the real format from the first bytes; null for anything else. */
export function sniffImageFormat(bytes: Uint8Array): ImageFormat | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

/** Decode just enough base64 to sniff the header (no full decode of large images). */
function headBytes(base64: string): Uint8Array | null {
  const head = base64.replace(/\s+/g, "").slice(0, 32);
  if (head.length < 4) return null;
  try {
    const usable = head.slice(0, head.length - (head.length % 4));
    return Uint8Array.from(Buffer.from(usable, "base64"));
  } catch {
    return null;
  }
}

function classify(base64: string): ImageFormat | null {
  const head = headBytes(base64);
  return head ? sniffImageFormat(head) : null;
}

const DATA_URL = /^data:([^;,]*)(?:;[^,]*)?;base64,(.*)$/s;

type Json = Record<string, unknown>;
export interface SanitizeResult {
  removed: number;
  retyped: number;
}

/** Returns the text part that replaces an image, in the protocol's own text shape. */
function note(original: Json, text: string): Json {
  return { type: original.type === "input_image" ? "input_text" : "text", text };
}

/**
 * Walk every message/content array and fix or remove base64 images in place.
 * `mode: "strip"` removes every image (used once after an upstream image rejection).
 */
export function sanitizeImages(body: unknown, mode: "check" | "strip" = "check"): SanitizeResult {
  const result: SanitizeResult = { removed: 0, retyped: 0 };
  const visit = (list: unknown[]): void => {
    for (let i = 0; i < list.length; i += 1) {
      const part = list[i];
      if (!part || typeof part !== "object") continue;
      const p = part as Json;
      const replaced = fixPart(p, mode, result);
      if (replaced) {
        list[i] = replaced;
        continue;
      }
      // Nested content: messages, Anthropic tool_result blocks, Google `parts`.
      for (const key of ["content", "parts"]) {
        const child = p[key];
        if (Array.isArray(child)) visit(child);
      }
    }
  };
  const root = (body ?? {}) as Json;
  for (const key of ["messages", "input", "contents"]) {
    const list = root[key];
    if (Array.isArray(list)) visit(list);
  }
  return result;
}

/** Fix the part in place, or return its replacement when the image must go. */
function fixPart(p: Json, mode: "check" | "strip", result: SanitizeResult): Json | null {
  const drop = (text: string): Json => {
    result.removed += 1;
    return note(p, text);
  };

  // OpenAI chat: { type: "image_url", image_url: { url } }; Responses: { type: "input_image", image_url }.
  if (p.type === "image_url" || p.type === "input_image") {
    const holder = p.type === "image_url" ? (p.image_url as Json | undefined) : p;
    const url = holder && typeof holder === "object" ? (p.type === "image_url" ? holder.url : holder.image_url) : undefined;
    if (mode === "strip") return drop(IMAGE_STRIPPED_NOTE);
    if (typeof url !== "string" || !url.startsWith("data:")) return null; // remote URL: leave it
    const m = DATA_URL.exec(url);
    const format = m ? classify(m[2]!) : null;
    if (!m || !format) return drop(IMAGE_UNSUPPORTED_NOTE);
    if (m[1] !== MEDIA_TYPE[format]) {
      const fixed = `data:${MEDIA_TYPE[format]};base64,${m[2]}`;
      if (p.type === "image_url") (holder as Json).url = fixed;
      else p.image_url = fixed;
      result.retyped += 1;
    }
    return null;
  }

  // Anthropic: { type: "image", source: { type: "base64", media_type, data } }.
  if (p.type === "image") {
    const source = p.source as Json | undefined;
    if (mode === "strip") return drop(IMAGE_STRIPPED_NOTE);
    if (!source || source.type !== "base64") return null;
    const format = typeof source.data === "string" ? classify(source.data) : null;
    if (!format) return drop(IMAGE_UNSUPPORTED_NOTE);
    if (source.media_type !== MEDIA_TYPE[format]) {
      source.media_type = MEDIA_TYPE[format];
      result.retyped += 1;
    }
    return null;
  }

  // Google: { inlineData: { mimeType, data } } (or inline_data / mime_type).
  const inline = (p.inlineData ?? p.inline_data) as Json | undefined;
  if (inline && typeof inline === "object") {
    const mime = (inline.mimeType ?? inline.mime_type) as unknown;
    // Only images are ours to judge; PDFs and audio pass through.
    if (typeof mime === "string" && !mime.startsWith("image/")) return null;
    if (mode === "strip") {
      result.removed += 1;
      return { text: IMAGE_STRIPPED_NOTE };
    }
    const format = typeof inline.data === "string" ? classify(inline.data) : null;
    if (!format) {
      result.removed += 1;
      return { text: IMAGE_UNSUPPORTED_NOTE };
    }
    const key = "mimeType" in inline ? "mimeType" : "mime_type";
    if (inline[key] !== MEDIA_TYPE[format]) {
      inline[key] = MEDIA_TYPE[format];
      result.retyped += 1;
    }
    return null;
  }
  return null;
}

/** True when an upstream 4xx body is an image rejection (any provider's wording). */
export function isImageRejection(text: string): boolean {
  return /unsupported image|image (format|type)|invalid image|could not process image|image.*(not supported|is not valid|could not be decoded)|media_type/i.test(
    text,
  );
}
