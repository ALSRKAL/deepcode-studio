/** A gift the way the installed app meets it: its device key, the control answer, then Claim. */
import { afterAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { appNotices, createDatabase, latestSubscription, plans, users, virtualApiKeys } from "@deepcode/db";
import { hashVirtualKey } from "@deepcode/shared/node/keys";
import { GET } from "../src/app/api/v1/client/control/route";
import { POST } from "../src/app/api/v1/client/gift/route";
import { addNotice } from "../src/lib/appControl";
import { db as siteDb } from "../src/lib/db";

const handle = createDatabase(process.env.DATABASE_URL!);
const db = handle.db;
afterAll(async () => {
  await handle.close();
  await siteDb().close();
});

const key = (letter: string) => `sk-dc-${letter.repeat(43)}`;
const auth = (value?: string): Record<string, string> => (value ? { authorization: `Bearer ${value}` } : {});
const notices = async (query: string, value?: string) =>
  ((await (await GET(new Request(`https://site.test/api/v1/client/control?${query}`, { headers: auth(value) }))).json()) as { notices: { id: string }[] }).notices;
const claim = async (body: unknown, value?: string) =>
  (await POST(new Request("https://site.test/api/v1/client/gift", { method: "POST", headers: auth(value), body: JSON.stringify(body) }))).status;

it("reaches only its customer's app and starts the plan when they press Claim", async () => {
  const planId = `route-plan-${Date.now()}`;
  await db.insert(plans).values({ id: planId, tier: "pro", nameEn: "Pro", nameAr: "احترافي", priceCents: 0, creditsPerPeriod: 4_000_000, rpmLimit: 80, maxConcurrentStreams: 2 });
  const person = async (letter: string) => {
    const [user] = await db.insert(users).values({ email: `route-${letter}-${Date.now()}@example.test` }).returning({ id: users.id });
    const pepper = Buffer.from(process.env.KEY_HASH_PEPPER!, "base64");
    await db.insert(virtualApiKeys).values({ userId: user!.id, keyHash: hashVirtualKey(key(letter), pepper).toString("hex"), keyPrefix: "sk-dc-", last4: letter.repeat(4), name: "Desktop" });
    return user!.id;
  };
  const [mine, other] = [await person("m"), await person("o")];
  await addNotice(db, { id: mine }, { textAr: "هدية", textEn: "gift", tone: "info", linkPath: null, days: 30, userId: mine, gift: { planId, days: 30 } });

  expect(await notices("g=1")).toEqual([]);
  expect(await notices("g=1", key("o"))).toEqual([]);
  expect(await notices("v=1", key("m"))).toEqual([]);
  const [gift] = await notices("v=1&b=3&g=1", key("m"));
  expect(gift).toMatchObject({ gift: true, text: { ar: "هدية", en: "gift" } });

  expect(await claim({ id: gift!.id })).toBe(401);
  expect(await claim({ id: gift!.id }, key("o"))).toBe(404);
  expect(await claim({ id: "x" }, key("m"))).toBe(400);
  expect(await latestSubscription(db, mine)).toBeUndefined();
  expect(await claim({ id: gift!.id }, key("m"))).toBe(200);
  expect((await latestSubscription(db, mine))?.p.id).toBe(planId);

  await db.delete(appNotices).where(eq(appNotices.userId, mine));
  for (const id of [mine, other]) await db.delete(users).where(eq(users.id, id));
  await db.delete(plans).where(eq(plans.id, planId));
});
