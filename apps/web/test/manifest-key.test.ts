import { execFileSync } from "node:child_process";
import { createPublicKey, verify } from "node:crypto";
import { expect, it, vi } from "vitest";

// Made the way infra/gen-staging-env.sh and infra/render/gen-secrets.sh make the real one.
const key = execFileSync("openssl", ["genpkey", "-algorithm", "ED25519", "-outform", "DER"]).toString("base64");
vi.mock("@/lib/env", () => ({ env: { MANIFEST_SIGNING_KEY: key, MANIFEST_KEY_ID: "test" } }));

it("signs with a key in the form our setup scripts write", async () => {
  const { canonicalJson, signPayload, signingKeyPair } = await import("@/lib/manifest");
  const payload = { version: "1.0.0", id: "skill" };
  const publicKey = createPublicKey({
    key: Buffer.from(signingKeyPair()!.publicKeyBase64, "base64"),
    format: "der",
    type: "spki",
  });
  expect(verify(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signPayload(payload)!, "base64"))).toBe(true);
});
