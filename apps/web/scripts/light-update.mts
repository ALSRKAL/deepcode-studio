/**
 * Send or stop a light update, exactly like the buttons on /admin/control, without signing in to the site.
 *
 *   DATABASE_URL=... ADMIN_EMAIL=... node --conditions=@deepcode/source --import tsx scripts/light-update.mts list
 *   ... scripts/light-update.mts send <id> <10|25|50|100>
 *   ... scripts/light-update.mts only <id> "<emails>"      these accounts and nobody else
 *   ... scripts/light-update.mts stop <id>
 *
 * Uses the same functions as the page, so its rules and audit rows apply. Ask the owner before every send.
 */
import { createDatabase, lightUpdates, users } from "@deepcode/db";
import { desc, eq } from "drizzle-orm";
import { setLightUpdate, setTesters } from "../src/lib/appControl";
import { importLightUpdates } from "../src/lib/lightUpdateImport";

const [command = "list", id = "", percent = ""] = process.argv.slice(2);
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error("DATABASE_URL is not set");

const { db, close } = createDatabase(url, { max: 1 });
try {
  const [admin] = await db.select().from(users).where(eq(users.email, (process.env.ADMIN_EMAIL ?? "").toLowerCase()));
  if (!admin || admin.role !== "admin") throw new Error("ADMIN_EMAIL must name an admin account");
  const set = async (input: Parameters<typeof setLightUpdate>[2]) => {
    const outcome = await setLightUpdate(db, { id: admin.id }, input);
    if (!outcome.ok) throw new Error(`${input.status}: ${outcome.code}`);
  };
  if (command === "list") {
    console.log(`new: ${(await importLightUpdates(db)).added}`);
  } else if (command === "send") {
    const [row] = await db.select().from(lightUpdates).where(eq(lightUpdates.id, id));
    // The page has the same two steps: test accounts first, then a share of customers.
    if (row?.status === "draft") await set({ id, status: "testers" });
    await set({ id, status: "live", percent: Number(percent) });
  } else if (command === "only") {
    if (!percent.includes("@")) throw new Error("name at least one email");
    const outcome = await setTesters(db, { id: admin.id }, { emails: percent });
    if (!outcome.ok) throw new Error(outcome.code);
    await set({ id, status: "testers" });
  } else if (command === "stop") {
    await set({ id, status: "stopped" });
  } else {
    throw new Error("use: list | send <id> <percent> | only <id> <emails> | stop <id>");
  }
  for (const u of await db.select().from(lightUpdates).orderBy(desc(lightUpdates.sequence)).limit(5))
    console.log(`${u.id} for ${u.baseVersion}: ${u.status} ${u.percent}%`);
} finally {
  await close();
}
