"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { refreshRates, saveRegion } from "@/lib/exchangeRates";
import { clientIp, requireAdmin } from "@/lib/guards";
import type { RegionId } from "@/lib/regions";

/** Prices by country, edited on /admin/plans (lib/exchangeRates.ts). */
export interface RegionActionState {
  ok?: boolean;
  error?: string;
}

export async function saveRegionAction(_prev: RegionActionState, f: FormData): Promise<RegionActionState> {
  const admin = await requireAdmin();
  const rate = String(f.get("perUsd") ?? "").trim();
  const id = String(f.get("id") ?? "") as RegionId;
  const result = await saveRegion(db().db, { id: admin.id, ip: await clientIp() }, {
    id,
    enabled: id === "IN" || f.get("enabled") === "on",
    autoRate: f.get("autoRate") === "on",
    markupPct: id === "IN" ? 0 : Number(f.get("markupPct")),
    perUsd: rate ? Number(rate) : null,
  });
  if (!result.ok) return { error: result.code };
  revalidatePath("/admin/plans");
  return { ok: true };
}

export async function refreshRatesAction(): Promise<RegionActionState> {
  await requireAdmin();
  await refreshRates(db().db);
  revalidatePath("/admin/plans");
  return { ok: true };
}
