import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLogs, desktopAuthCodes, devices, subscriptions, trialClaims, users } from "@deepcode/db";
import { codeHash, exchangeDesktopCode } from "@/lib/desktopAuth";
import { seedWorld } from "./helpers/world.js";

/**
 * One free trial per computer (2026-12-02): people opened new accounts on the same
 * machine to restart the trial. The first account whose trial reaches a computer claims
 * its fingerprint; a later account's trial ends there. The claim outlives the account.
 */
describe("one free trial per computer", () => {
  let a: Awaited<ReturnType<typeof seedWorld>>;
  let b: Awaited<ReturnType<typeof seedWorld>>;
  const verifier = "abcdefghijklmnopqrstuvwxyz1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ_-";
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  const pc1 = createHash("sha256").update(`pc-1-${randomUUID()}`).digest("hex");
  const pc2 = createHash("sha256").update(`pc-2-${randomUUID()}`).digest("hex");

  beforeAll(async () => {
    a = await seedWorld({ maxDevices: 5 });
    b = await seedWorld({ maxDevices: 5 });
    for (const w of [a, b]) {
      await w.handle.db.update(subscriptions).set({ status: "trialing" }).where(eq(subscriptions.id, w.sub.id));
    }
  });

  afterAll(async () => {
    await a.handle.close();
    await b.handle.close();
  });

  async function signIn(w: typeof a, fingerprint?: string) {
    const code = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
    await w.handle.db.insert(desktopAuthCodes).values({
      codeHash: codeHash(code),
      userId: w.user.id,
      state: `state-${randomUUID()}`,
      codeChallenge: challenge,
      expiresAt: new Date(Date.now() + 60_000),
    });
    return exchangeDesktopCode(w.handle.db, {
      code,
      codeVerifier: verifier,
      device: { name: "PC", os: "linux-x64", fingerprint },
    });
  }

  async function status(w: typeof a) {
    const [row] = await w.handle.db.select().from(subscriptions).where(eq(subscriptions.id, w.sub.id));
    return row!.status;
  }

  it("the first account's trial claims the computer and keeps running", async () => {
    const r = await signIn(a, pc1);
    expect(r.ok).toBe(true);
    expect(await status(a)).toBe("trialing");
    const [claim] = await a.handle.db.select().from(trialClaims).where(eq(trialClaims.fingerprint, pc1));
    expect(claim!.userId).toBe(a.user.id);
    const [device] = await a.handle.db.select().from(devices).where(eq(devices.userId, a.user.id));
    expect(device!.fingerprint).toBe(pc1);
  });

  it("the same account signing in again on that computer keeps its trial", async () => {
    expect((await signIn(a, pc1)).ok).toBe(true);
    expect(await status(a)).toBe("trialing");
  });

  it("a second account's trial ends on a computer already claimed, and the sign-in still succeeds", async () => {
    const r = await signIn(b, pc1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.id).toBe("none");
    expect(await status(b)).toBe("expired");
    const logs = await b.handle.db.select().from(auditLogs).where(eq(auditLogs.targetId, b.sub.id));
    expect(logs.some((l) => l.action === "trial.denied_same_computer")).toBe(true);
  });

  it("an app without a fingerprint changes nothing at sign-in (the gateway gates its use)", async () => {
    const c = await seedWorld({ maxDevices: 5 });
    await c.handle.db.update(subscriptions).set({ status: "trialing" }).where(eq(subscriptions.id, c.sub.id));
    expect((await signIn(c, undefined)).ok).toBe(true);
    expect(await status(c)).toBe("trialing");
    await c.handle.close();
  });

  it("deleting the account that claimed a computer does not free it for a new trial", async () => {
    const d = await seedWorld({ maxDevices: 5 });
    await d.handle.db.update(subscriptions).set({ status: "trialing" }).where(eq(subscriptions.id, d.sub.id));
    expect((await signIn(d, pc2)).ok).toBe(true);
    await d.handle.db.delete(users).where(eq(users.id, d.user.id));
    const [claim] = await d.handle.db.select().from(trialClaims).where(eq(trialClaims.fingerprint, pc2));
    expect(claim).toBeDefined();
    expect(claim!.userId).toBeNull();

    const e = await seedWorld({ maxDevices: 5 });
    await e.handle.db.update(subscriptions).set({ status: "trialing" }).where(eq(subscriptions.id, e.sub.id));
    expect((await signIn(e, pc2)).ok).toBe(true);
    const [row] = await e.handle.db.select().from(subscriptions).where(eq(subscriptions.id, e.sub.id));
    expect(row!.status).toBe("expired");
    await d.handle.close();
    await e.handle.close();
  });
});
