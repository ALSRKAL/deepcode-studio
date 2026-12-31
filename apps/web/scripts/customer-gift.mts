/**
 * A gift for one customer, without signing in to the site and without an app update.
 *
 *   DATABASE_URL=... ADMIN_EMAIL=... node --conditions=@deepcode/source --import tsx scripts/customer-gift.mts show <email>
 *   ... scripts/customer-gift.mts credits <email> <amount> "<reason>"
 *   ... scripts/customer-gift.mts gift <email> <plan id> <plan days> <days to claim> "<arabic>" "<english>"
 *                                                                             a window with Claim and Cancel; Claim starts the plan
 *   ... scripts/customer-gift.mts vip <email> on|off                          the crown before the plan name
 *   ... scripts/customer-gift.mts message <email> <days> "<arabic>" "<english>"  only this customer sees it
 *
 * Uses the same functions as the admin pages, so their rules and audit rows apply.
 */
import { createDatabase, latestSubscription, users } from "@deepcode/db";
import { eq } from "drizzle-orm";
import { adjustCredits, setVip } from "../src/lib/adminActions";
import { addNotice } from "../src/lib/appControl";

const [command = "show", email = "", ...rest] = process.argv.slice(2);
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error("DATABASE_URL is not set");

const { db, close } = createDatabase(url, { max: 1 });
try {
  const byEmail = async (value: string) => (await db.select().from(users).where(eq(users.email, value.trim().toLowerCase())))[0];
  const admin = await byEmail(process.env.ADMIN_EMAIL ?? "");
  if (!admin || admin.role !== "admin") throw new Error("ADMIN_EMAIL must name an admin account");
  const customer = await byEmail(email);
  if (!customer) throw new Error("no account with this email");
  const sub = await latestSubscription(db, customer.id);
  const check = (outcome: { ok: boolean; code?: string }) => {
    if (!outcome.ok) throw new Error(outcome.code);
  };

  if (command === "credits") {
    if (!sub) throw new Error("this account has no plan");
    const [amount = "", reason = ""] = rest;
    check(await adjustCredits(db, { id: admin.id }, { subscriptionId: sub.s.id, deltaCredits: Number(amount), reason }));
  } else if (command === "gift") {
    const [planId = "", planDays = "", days = "", textAr = "", textEn = ""] = rest;
    check(await addNotice(db, { id: admin.id }, { textAr, textEn, tone: "info", linkPath: null, days, userId: customer.id, gift: { planId, days: planDays } }));
  } else if (command === "vip") {
    if (rest[0] !== "on" && rest[0] !== "off") throw new Error("use: vip <email> on|off");
    check(await setVip(db, { id: admin.id }, { userId: customer.id, vip: rest[0] === "on" }));
  } else if (command === "message") {
    const [days = "", textAr = "", textEn = ""] = rest;
    check(await addNotice(db, { id: admin.id }, { textAr, textEn, tone: "info", linkPath: null, days, userId: customer.id }));
  } else if (command !== "show") {
    throw new Error('use: show | credits | gift | vip | message (see the top of this file)');
  }

  const after = await latestSubscription(db, customer.id);
  console.log(after ? `${after.p.nameEn}: used ${after.s.creditsUsed} of ${after.s.creditsLimit}, until ${after.s.expiresAt.toISOString()}` : "no plan");
} finally {
  await close();
}
