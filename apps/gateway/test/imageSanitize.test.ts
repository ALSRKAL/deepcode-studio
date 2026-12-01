import { describe, expect, it } from "vitest";
import {
  IMAGE_STRIPPED_NOTE,
  IMAGE_UNSUPPORTED_NOTE,
  isImageRejection,
  sanitizeImages,
  sniffImageFormat,
} from "../src/imageSanitize.js";

const b64 = (bytes: number[]) => Buffer.from(Uint8Array.from([...bytes, ...new Array(24).fill(0)])).toString("base64");
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = b64([0xff, 0xd8, 0xff, 0xe0]);
const GIF = b64([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const WEBP = b64([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString("base64");
const BMP = b64([0x42, 0x4d, 0, 0]);

describe("sniffImageFormat", () => {
  it("recognises the four formats providers accept", () => {
    for (const [data, format] of [
      [PNG, "png"],
      [JPEG, "jpeg"],
      [GIF, "gif"],
      [WEBP, "webp"],
    ] as const) {
      expect(sniffImageFormat(Buffer.from(data, "base64"))).toBe(format);
    }
  });
  it("rejects svg, bmp and empty data", () => {
    expect(sniffImageFormat(Buffer.from(SVG, "base64"))).toBeNull();
    expect(sniffImageFormat(Buffer.from(BMP, "base64"))).toBeNull();
    expect(sniffImageFormat(new Uint8Array())).toBeNull();
  });
});

describe("sanitizeImages (OpenAI chat)", () => {
  const body = () => ({
    model: "m",
    messages: [
      { role: "user", content: [{ type: "text", text: "hi" }, { type: "image_url", image_url: { url: `data:image/png;base64,${PNG}` } }] },
      { role: "user", content: [{ type: "image_url", image_url: { url: `data:image/svg+xml;base64,${SVG}` } }] },
      { role: "user", content: [{ type: "image_url", image_url: { url: `data:image/png;base64,${JPEG}` } }] },
      { role: "user", content: [{ type: "image_url", image_url: { url: "https://example.com/a.png" } }] },
      { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64," } }] },
    ],
  });

  it("keeps valid images, removes unsupported/empty ones, fixes a wrong declared type", () => {
    const b = body();
    expect(sanitizeImages(b)).toEqual({ removed: 2, retyped: 1 });
    expect(b.messages[0]!.content[1]).toEqual({ type: "image_url", image_url: { url: `data:image/png;base64,${PNG}` } });
    expect(b.messages[1]!.content[0]).toEqual({ type: "text", text: IMAGE_UNSUPPORTED_NOTE });
    expect((b.messages[2]!.content[0] as { image_url: { url: string } }).image_url.url).toBe(`data:image/jpeg;base64,${JPEG}`);
    // A remote URL is left for the upstream to fetch.
    expect((b.messages[3]!.content[0] as { image_url: { url: string } }).image_url.url).toBe("https://example.com/a.png");
    expect(b.messages[4]!.content[0]).toEqual({ type: "text", text: IMAGE_UNSUPPORTED_NOTE });
  });

  it("strip mode removes every image, remote ones included", () => {
    const b = body();
    expect(sanitizeImages(b, "strip").removed).toBe(5);
    expect(JSON.stringify(b)).not.toContain("image_url");
    expect(b.messages[0]!.content[1]).toEqual({ type: "text", text: IMAGE_STRIPPED_NOTE });
  });

  it("leaves a body without images untouched", () => {
    const b = { messages: [{ role: "user", content: "hello" }] };
    expect(sanitizeImages(b)).toEqual({ removed: 0, retyped: 0 });
    expect(b).toEqual({ messages: [{ role: "user", content: "hello" }] });
  });
});

describe("sanitizeImages (other protocols)", () => {
  it("Anthropic: fixes media_type, removes bmp, also inside tool_result blocks", () => {
    const b = {
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: GIF } },
            { type: "tool_result", tool_use_id: "t1", content: [{ type: "image", source: { type: "base64", media_type: "image/bmp", data: BMP } }] },
          ],
        },
      ],
    };
    expect(sanitizeImages(b)).toEqual({ removed: 1, retyped: 1 });
    expect((b.messages[0]!.content[0] as { source: { media_type: string } }).source.media_type).toBe("image/gif");
    expect((b.messages[0]!.content[1] as { content: unknown[] }).content[0]).toEqual({ type: "text", text: IMAGE_UNSUPPORTED_NOTE });
  });

  it("Responses: input_image becomes input_text when unsupported", () => {
    const b = { input: [{ role: "user", content: [{ type: "input_image", image_url: `data:image/x-icon;base64,${b64([0, 0, 1, 0])}` }] }] };
    expect(sanitizeImages(b).removed).toBe(1);
    expect(b.input[0]!.content[0]).toEqual({ type: "input_text", text: IMAGE_UNSUPPORTED_NOTE });
  });

  it("Google: fixes mimeType, removes svg, ignores PDFs", () => {
    const b = {
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: "image/png", data: WEBP } },
            { inlineData: { mimeType: "image/svg+xml", data: SVG } },
            { inlineData: { mimeType: "application/pdf", data: "JVBERi0x" } },
          ],
        },
      ],
    };
    expect(sanitizeImages(b)).toEqual({ removed: 1, retyped: 1 });
    expect((b.contents[0]!.parts[0] as { inlineData: { mimeType: string } }).inlineData.mimeType).toBe("image/webp");
    expect(b.contents[0]!.parts[1]).toEqual({ text: IMAGE_UNSUPPORTED_NOTE });
    expect((b.contents[0]!.parts[2] as { inlineData: { mimeType: string } }).inlineData.mimeType).toBe("application/pdf");
  });
});

describe("isImageRejection", () => {
  it("matches the reported Synthetic error and common wordings", () => {
    expect(
      isImageRejection(
        "[invalid_request_error] .messages[72]: You have uploaded an unsupported image. Please make sure your image is valid and has one of the following formats: webp, png, jpeg, and gif.",
      ),
    ).toBe(true);
    expect(isImageRejection("Invalid image data")).toBe(true);
    expect(isImageRejection("Unrecognized request argument supplied: thinking")).toBe(false);
  });
});
