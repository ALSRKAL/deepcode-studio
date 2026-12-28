/** Remote control: what the app is told, who gets a light update, and the owner's guards. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { appNotices, auditLogs, createDatabase, lightUpdates, users } from "@deepcode/db";
import { REMOTE_FEATURE_IDS } from "@deepcode/shared";
import { addNotice, answerFor, readSnapshot, setAgentNote, setFeature, setLightUpdate, setTesters, stopNotice } from "../src/lib/appControl";
import { importLightUpdates } from "../src/lib/lightUpdateImport";

const handle = createDatabase(process.env.DATABASE_URL!);
const db = handle.db;
let admin: { id: string };
const V = "9.9.9-test.1";
const update = (sequence: number, more: Partial<typeof lightUpdates.$inferInsert> = {}) => ({
  id: `t-${sequence}`,
  sequence,
  baseVersion: V,
  manifestUrl: "https://x.test/m.json",
  signatureUrl: "https://x.test/m.sig",
  archiveUrl: "https://x.test/m.dclive",
  ...more,
});
const ask = async (app: Partial<Parameters<typeof answerFor>[1]> = {}) =>
  answerFor(await readSnapshot(db), { version: V, bucket: 50, email: null, ...app });

beforeAll(async () => {
  const [user] = await db.insert(users).values({ email: `control-${Date.now()}@example.test` }).returning({ id: users.id });
  admin = user!;
});
afterAll(async () => {
  await db.delete(lightUpdates).where(eq(lightUpdates.baseVersion, V));
  await setTesters(db, admin, { emails: "" });
  await setAgentNote(db, admin, { text: "" });
  await handle.close();
});

describe("features", () => {
  it("turns one feature off and on without touching the others", async () => {
    await setFeature(db, admin, { id: "browser-use", on: false });
    await Promise.all([setFeature(db, admin, { id: "pdf", on: false }), setFeature(db, admin, { id: "voice-input", on: false })]);
    expect((await ask()).disabled.sort()).toEqual(["browser-use", "pdf", "voice-input"]);
    for (const id of REMOTE_FEATURE_IDS) await setFeature(db, admin, { id, on: true });
    expect((await ask()).disabled).toEqual([]);
    expect(await setFeature(db, admin, { id: "terminal", on: false })).toEqual({ ok: false, code: "invalid_input" });
  });
});

describe("light updates", () => {
  it("goes testers → share → everyone, never straight to customers, and never back from stopped", async () => {
    await db.insert(lightUpdates).values(update(10));
    await setTesters(db, admin, { emails: "Owner@Example.test\nother@example.test" });
    const tester = { email: "owner@example.test", bucket: 99 };
    expect((await ask(tester)).live).toBeNull();
    expect(await setLightUpdate(db, admin, { id: "t-10", status: "live", percent: 100 })).toEqual({ ok: false, code: "testers_first" });

    await setLightUpdate(db, admin, { id: "t-10", status: "testers" });
    expect((await ask(tester)).live?.id).toBe("t-10");
    expect((await ask({ bucket: 0 })).live).toBeNull();

    await setLightUpdate(db, admin, { id: "t-10", status: "live", percent: 25 });
    expect((await ask({ bucket: 24 })).live?.id).toBe("t-10");
    expect((await ask({ bucket: 25 })).live).toBeNull();
    expect((await ask({ bucket: null })).live).toBeNull();
    expect(await setLightUpdate(db, admin, { id: "t-10", status: "live", percent: 33 })).toMatchObject({ ok: false });

    await setLightUpdate(db, admin, { id: "t-10", status: "stopped" });
    const after = await ask({ bucket: 0 });
    expect(after.live).toBeNull();
    expect(after.stopped).toEqual(["t-10"]);
    expect(await setLightUpdate(db, admin, { id: "t-10", status: "testers" })).toEqual({ ok: false, code: "already_stopped" });
  });

  it("offers the newest allowed one, and only for the same full version", async () => {
    await db.insert(lightUpdates).values([
      update(20, { status: "live", percent: 100 }),
      update(21, { status: "live", percent: 10 }),
      update(22, { status: "testers" }),
    ]);
    expect((await ask({ bucket: 5 })).live?.id).toBe("t-21");
    expect((await ask({ bucket: 50 })).live?.id).toBe("t-20");
    expect((await ask({ email: "other@example.test" })).live?.id).toBe("t-22");
    expect(await ask({ version: "1.0.0", email: "other@example.test" })).toMatchObject({ live: null, stopped: [] });
    expect((await ask({ version: null })).live).toBeNull();
  });

  it("lists new packages from GitHub as drafts, once, and skips broken ones", async () => {
    const manifest = {
      format: 1,
      id: "3-abc",
      sequence: 30,
      baseVersion: V,
      notes: { ar: "إصلاح", en: "Fix" },
      archive: { sha256: "a".repeat(64), size: 5 },
      files: [],
    };
    const asset = (id: string, ext: string) => ({ name: `${id}.${ext}`, browser_download_url: `https://gh.test/${id}.${ext}` });
    const full = (id: string) => ({ tag_name: `live-${id}`, assets: [asset(id, "json"), asset(id, "sig"), asset(id, "dclive")] });
    const fetchImpl = (async (url: string) => {
      if (url.includes("api.github.com"))
        return Response.json([full("3-abc"), full("4-liar"), { tag_name: "live-5-half", assets: [asset("5-half", "json")] }, { tag_name: "v1.0.0", assets: [] }]);
      return Response.json(manifest); // 4-liar carries another id inside
    }) as unknown as typeof fetch;
    expect(await importLightUpdates(db, fetchImpl)).toEqual({ added: 1 });
    expect(await importLightUpdates(db, fetchImpl)).toEqual({ added: 0 });
    const [row] = await db.select().from(lightUpdates).where(eq(lightUpdates.id, "3-abc"));
    expect(row).toMatchObject({ status: "draft", percent: 0, sizeBytes: 5, notesAr: "إصلاح" });
    expect((await ask({ email: "other@example.test" })).live?.id).toBe("t-22");
  });
});

describe("announcements and the agent's text", () => {
  it("shows an announcement until it is stopped or its days end", async () => {
    const good = { textAr: "صيانة الليلة", textEn: "Maintenance tonight", tone: "warning" as const, linkPath: "/pricing", days: 2 };
    expect(await addNotice(db, admin, good)).toEqual({ ok: true });
    const [shown] = (await ask()).notices.filter((n) => n.text.en === good.textEn);
    expect(shown).toMatchObject({ tone: "warning", linkPath: "/pricing" });
    const later = await readSnapshot(db, new Date(Date.now() + 3 * 86_400_000));
    expect(later.notices.some((n) => n.id === shown!.id)).toBe(false);
    await stopNotice(db, admin, { id: shown!.id });
    expect((await ask()).notices.some((n) => n.id === shown!.id)).toBe(false);
    for (const linkPath of ["https://evil.test", "//evil.test", "/a/../b", "javascript:1"])
      expect(await addNotice(db, admin, { ...good, linkPath })).toMatchObject({ ok: false });
    await db.delete(appNotices).where(eq(appNotices.id, shown!.id));
  });

  it("keeps the agent's text short, checks tester emails and records every change", async () => {
    expect(await setAgentNote(db, admin, { text: "x".repeat(4001) })).toEqual({ ok: false, code: "too_long" });
    expect(await setAgentNote(db, admin, { text: " قل مرحبًا " })).toEqual({ ok: true });
    expect((await ask()).agentNote).toBe("قل مرحبًا");
    expect(await setTesters(db, admin, { emails: "not-an-email" })).toEqual({ ok: false, code: "bad_email" });
    const rows = await db.select().from(auditLogs).where(eq(auditLogs.actorId, admin.id));
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set(["app_feature.on", "app_feature.off", "app_testers.save", "light_update.testers", "light_update.live", "light_update.stopped", "app_notice.add", "app_notice.stop", "app_agent_note.save"]),
    );
    expect(JSON.stringify(rows)).not.toContain("قل مرحبًا");
  });
});
