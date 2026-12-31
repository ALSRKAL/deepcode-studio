import { eq } from "drizzle-orm";
import { users } from "@deepcode/db";
import { ClientControlQuerySchema, ClientControlResponseSchema } from "@deepcode/shared";
import { answerFor, readSnapshot, type ControlSnapshot } from "@/lib/appControl";
import { db } from "@/lib/db";
import { authenticateVirtualKey } from "@/lib/virtualKeyAuth";

/**
 * GET /api/v1/client/control — what the owner changed for the installed app. Open to every app:
 * a broken feature must be stoppable for signed-out users too. A device key is used only to
 * recognise testers and customers who have a message of their own.
 */
const CACHE_MS = 15_000;
let cached: { until: number; snapshot: Promise<ControlSnapshot> } | null = null;

function snapshot(): Promise<ControlSnapshot> {
  const now = Date.now();
  if (!cached || cached.until <= now) {
    const pending = readSnapshot(db().db);
    const entry = { until: now + CACHE_MS, snapshot: pending };
    cached = entry;
    pending.catch(() => {
      if (cached === entry) cached = null;
    });
  }
  return cached.snapshot;
}

export async function GET(request: Request): Promise<Response> {
  const query = ClientControlQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  const headers = { "content-type": "application/json", "cache-control": "no-store" };
  if (!query.success) return new Response(JSON.stringify({ error: { code: "bad_request" } }), { status: 400, headers });
  const state = await snapshot();
  let email: string | null = null;
  let userId: string | null = null;
  // Only when the answer can depend on who asks: every other request stays free of key lookups.
  const personal = state.control.testers.length > 0 || state.notices.some((n) => n.userId !== null);
  if (personal && request.headers.has("authorization")) {
    const key = await authenticateVirtualKey(request);
    if (key?.userStatus === "active") {
      const [user] = await db().db.select({ email: users.email }).from(users).where(eq(users.id, key.userId));
      email = user?.email ?? null;
      userId = key.userId;
    }
  }
  const body = ClientControlResponseSchema.parse(
    answerFor(state, { version: query.data.v ?? null, bucket: query.data.b ?? null, email, userId, gifts: query.data.g === "1" }),
  );
  return new Response(JSON.stringify(body), { status: 200, headers });
}
