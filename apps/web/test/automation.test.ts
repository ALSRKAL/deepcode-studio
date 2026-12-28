import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { automations, OPENCODE_GO_PROVIDER, plans, releases, subscriptions, upiPayments, upstreamPoolKeys, upstreamProviders, users } from "@deepcode/db";
import { listAttention } from "@/lib/attention";
import { listJobs, runDueJobs, runJob, setJobEnabled } from "@/lib/automation";
import { isNewerVersion } from "@/lib/releasePublish";
import { seedWorld } from "./helpers/world.js";

const HOUR = 3_600_000;
const NOW = new Date("2027-03-01T10:00:00Z");
const TAG = "v9.9.9";
const SUM = "a".repeat(64);
// As in real releases: the file carries the app's own number, not the tag.
const VERSION = "3.16.2-20270228.900";
const FILE = `DeepCode-Studio-${VERSION}-linux-x64.AppImage`;

/** GitHub as the release importer sees it. */
const github = (async (url: string | URL | Request) =>
  String(url).startsWith("https://api.github.com")
    ? Response.json({
        tag_name: TAG,
        assets: [
          { name: FILE, size: 10, browser_download_url: `https://github.com/o/r/releases/download/${TAG}/${FILE}` },
          { name: "SHA256SUMS.txt", size: 1, browser_download_url: "https://example.test/sums" },
        ],
      })
    : new Response(`${SUM}  ${FILE}\n`)) as typeof fetch;

/** Jobs that run by themselves, and the list of what only the owner can do (docs/plan/08). */
describe("automation", () => {
  let world: Awaited<ReturnType<typeof seedWorld>>;
  const db = () => world.handle.db;
  const job = async (id: string) => (await listJobs(db())).find((j) => j.id === id)!;

  beforeAll(async () => {
    world = await seedWorld();
  });
  beforeEach(async () => {
    await db().delete(automations);
  });
  afterAll(async () => {
    await db().delete(automations);
    await db().delete(releases).where(eq(releases.version, VERSION));
    await world.handle.close();
  });

  it("jobs that reach customers start off", async () => {
    const off = (await listJobs(db())).filter((j) => !j.enabled).map((j) => j.id);
    expect(off).toEqual(["release_publish", "reminders"]);
  });

  it("runs when due, not before, and only once for two servers", async () => {
    expect(await Promise.all([runJob(db(), "payments", { now: NOW }), runJob(db(), "payments", { now: NOW })])).toContain(null);
    expect(await runJob(db(), "payments", { now: new Date(NOW.getTime() + 60_000) })).toBeNull();
    expect(await runJob(db(), "payments", { now: new Date(NOW.getTime() + HOUR) })).toBe(true);
    await setJobEnabled(db(), "payments", false);
    expect(await runJob(db(), "payments", { now: new Date(NOW.getTime() + 5 * HOUR) })).toBeNull();
    expect(await runJob(db(), "payments", { now: new Date(NOW.getTime() + 5 * HOUR), force: true })).toBe(true);
  });

  it("runs on request whatever time the database holds", async () => {
    await runJob(db(), "payments", { now: NOW });
    // Postgres keeps microseconds, a JS date does not.
    await db().update(automations).set({ lastRunAt: sql`now() + interval '1 microsecond'` });
    expect(await runJob(db(), "payments", { force: true })).toBe(true);
  });

  it("closes unpaid requests past their time", async () => {
    const [p] = await db()
      .insert(upiPayments)
      .values({ userId: world.user.id, planId: world.plan.id, reference: "DCAUTO01", amountMinor: 100, currency: "INR", expiresAt: new Date(NOW.getTime() - 1) })
      .returning();
    await runJob(db(), "payments", { now: NOW });
    expect((await db().select().from(upiPayments).where(eq(upiPayments.id, p!.id)))[0]!.status).toBe("expired");
    expect((await job("payments")).detail.closed).toBeGreaterThanOrEqual(1);
    await db().delete(upiPayments).where(eq(upiPayments.id, p!.id));
  });

  it("notices a new build and leaves publishing to the owner until they switch it on", async () => {
    await runJob(db(), "releases", { now: NOW, fetchImpl: github });
    expect((await job("releases")).detail).toEqual({ tag: TAG });
    expect(await db().select().from(releases).where(eq(releases.version, VERSION))).toHaveLength(0);
    expect((await listAttention(db(), NOW)).find((a) => a.kind === "release")?.values.tag).toBe(TAG);

    await setJobEnabled(db(), "release_publish", true);
    await runJob(db(), "releases", { now: NOW, fetchImpl: github, force: true });
    const [row] = await db().select().from(releases).where(eq(releases.version, VERSION));
    expect(row?.publishedAt).toBeInstanceOf(Date);
    expect((await listAttention(db(), NOW)).some((a) => a.kind === "release")).toBe(false);
  });

  it("a failed job keeps what it knew and asks for a look", async () => {
    await runJob(db(), "releases", { now: NOW, fetchImpl: github });
    const down = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await runJob(db(), "releases", { now: NOW, fetchImpl: down, force: true })).toBe(false);
    expect(await job("releases")).toMatchObject({ ok: false, detail: { tag: TAG } });
    expect((await listAttention(db(), NOW)).find((a) => a.kind === "jobFailed")?.values.job).toBe("releases");
  });

  it("reminds a paying customer once per period, and tries again when the mail fails", async () => {
    const [plan] = await db().insert(plans).values({ ...world.plan, id: "auto-paid", priceCents: 500 }).onConflictDoNothing().returning();
    const [before] = await db().select().from(users).where(eq(users.id, world.user.id));
    await db().update(users).set({ emailVerified: true, locale: "en" }).where(eq(users.id, world.user.id));
    const kept = await db().select().from(subscriptions).where(eq(subscriptions.userId, world.user.id));
    await db().update(subscriptions).set({ status: "canceled" }).where(eq(subscriptions.userId, world.user.id));
    const [sub] = await db()
      .insert(subscriptions)
      .values({
        userId: world.user.id,
        planId: plan!.id,
        status: "active",
        currentPeriodStart: new Date(NOW.getTime() - 28 * 24 * HOUR),
        expiresAt: new Date(NOW.getTime() + 2 * 24 * HOUR),
        creditsLimit: 1,
      })
      .returning();
    await setJobEnabled(db(), "reminders", true);
    const sent: { to: string; date?: string; locale: string }[] = [];
    const broken = async () => {
      throw new Error("smtp");
    };
    expect(await runJob(db(), "reminders", { now: NOW, mail: broken })).toBe(false);
    const mail = async (m: (typeof sent)[number]) => void sent.push(m);
    await runJob(db(), "reminders", { now: new Date(NOW.getTime() + 6 * HOUR), mail });
    await runJob(db(), "reminders", { now: new Date(NOW.getTime() + 12 * HOUR), mail });
    expect(sent).toEqual([expect.objectContaining({ to: world.user.email, date: "2027-03-03", locale: "en" })]);

    await db().delete(subscriptions).where(eq(subscriptions.id, sub!.id));
    for (const s of kept) await db().update(subscriptions).set({ status: s.status }).where(eq(subscriptions.id, s.id));
    await db().update(users).set({ emailVerified: before!.emailVerified, locale: before!.locale }).where(eq(users.id, world.user.id));
    await db().delete(plans).where(eq(plans.id, "auto-paid"));
  });

  it("rings the phone once for a problem, and again if it returns", async () => {
    await db().insert(upstreamProviders).values(OPENCODE_GO_PROVIDER).onConflictDoNothing();
    const all = await db().select({ id: upstreamProviders.id, enabled: upstreamProviders.enabled }).from(upstreamProviders);
    await db()
      .insert(upstreamPoolKeys)
      .values({ providerId: all[0]!.id, label: "auto-test", keyCiphertext: Buffer.from("x"), keyNonce: Buffer.from("auto"), keyFingerprint: "autotest" });
    const keys = await db().select({ id: upstreamPoolKeys.id, status: upstreamPoolKeys.status }).from(upstreamPoolKeys);
    const setKeys = async (on: boolean) => {
      for (const k of keys) await db().update(upstreamPoolKeys).set({ status: on ? k.status : "auth_failed" }).where(eq(upstreamPoolKeys.id, k.id));
    };
    const titles: string[] = [];
    const push = async (m: { title: string }) => (titles.push(m.title), true);
    let at = NOW.getTime();
    const tick = () => runJob(db(), "alerts", { now: new Date((at += 11 * 60_000)), push });
    await db().update(upstreamProviders).set({ enabled: true });
    await db().update(upstreamPoolKeys).set({ quotaRemainingPct: null });
    await setKeys(true);
    await tick();
    titles.length = 0;
    await setKeys(false);
    await tick();
    await tick();
    expect(titles).toEqual(["ديب كود متوقف"]);
    await setKeys(true);
    await tick();
    await setKeys(false);
    await tick();
    expect(titles).toEqual(["ديب كود متوقف", "ديب كود متوقف"]);
    await setKeys(true);
    await db().delete(upstreamPoolKeys).where(eq(upstreamPoolKeys.label, "auto-test"));
    await db().update(upstreamProviders).set({ enabled: false }).where(inArray(upstreamProviders.id, [...all.filter((p) => !p.enabled).map((p) => p.id), "-"]));
  });

  it("one broken job does not stop the others", async () => {
    const dead = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await setJobEnabled(db(), "models", false);
    await setJobEnabled(db(), "rates", false);
    expect(await runDueJobs(db(), { now: NOW, fetchImpl: dead, push: async () => true })).toEqual(["payments", "releases", "alerts"]);
  });

  it("compares versions as numbers", () => {
    expect(isNewerVersion("v0.1.10", "0.1.9")).toBe(true);
    expect(isNewerVersion("v0.1.9", "0.1.10")).toBe(false);
    expect(isNewerVersion("v0.1.9", "0.1.9")).toBe(false);
    expect(isNewerVersion("v0.2.0-beta.1", "0.1.9")).toBe(false);
    expect(isNewerVersion("v0.1.0", null)).toBe(true);
  });
});
