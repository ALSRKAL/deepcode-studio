import { z } from "zod";
import { claimGift } from "@/lib/appControl";
import { db } from "@/lib/db";
import { authenticateVirtualKey } from "@/lib/virtualKeyAuth";

/** POST /api/v1/client/gift {id} — the customer pressed Claim in the app. Only their own gift, once. */
const BodySchema = z.object({ id: z.uuid() });

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  const key = await authenticateVirtualKey(request);
  if (key?.userStatus !== "active") return answer(401, { error: { code: "invalid_api_key" } });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer(400, { error: { code: "bad_request" } });
  const outcome = await claimGift(db().db, { id: body.data.id, userId: key.userId });
  return outcome.ok ? answer(200, { ok: true }) : answer(404, { error: { code: outcome.code } });
}
