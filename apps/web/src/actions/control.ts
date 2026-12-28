"use server";

import { revalidatePath } from "next/cache";
import type { AdminOutcome } from "@/lib/adminActions";
import { addNotice, setAgentNote, setFeature, setLightUpdate, setTesters, stopNotice } from "@/lib/appControl";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { clientIp, requireAdmin } from "@/lib/guards";
import { importLightUpdates } from "@/lib/lightUpdateImport";

export interface ControlState {
  ok?: boolean;
  error?: string;
  added?: number;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

async function run(act: (admin: { id: string; ip: string }) => Promise<AdminOutcome>): Promise<ControlState> {
  const admin = await requireAdmin();
  const outcome = await act({ id: admin.id, ip: await clientIp() });
  if (!outcome.ok) return { error: outcome.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setFeatureAction(_prev: ControlState, form: FormData): Promise<ControlState> {
  return run((admin) => setFeature(db().db, admin, { id: text(form, "id"), on: text(form, "on") === "true" }));
}

export async function setAgentNoteAction(_prev: ControlState, form: FormData): Promise<ControlState> {
  return run((admin) => setAgentNote(db().db, admin, { text: text(form, "text") }));
}

export async function setTestersAction(_prev: ControlState, form: FormData): Promise<ControlState> {
  return run((admin) => setTesters(db().db, admin, { emails: text(form, "emails") }));
}

export async function addNoticeAction(_prev: ControlState, form: FormData): Promise<ControlState> {
  return run((admin) =>
    addNotice(db().db, admin, {
      textAr: text(form, "textAr"),
      textEn: text(form, "textEn"),
      tone: text(form, "tone") === "warning" ? "warning" : "info",
      linkPath: text(form, "linkPath").trim() || null,
      days: text(form, "days"),
    }),
  );
}

export async function stopNoticeAction(_prev: ControlState, form: FormData): Promise<ControlState> {
  return run((admin) => stopNotice(db().db, admin, { id: text(form, "id") }));
}

export async function setLightUpdateAction(_prev: ControlState, form: FormData): Promise<ControlState> {
  const status = text(form, "status");
  if (status !== "testers" && status !== "live" && status !== "stopped") return { error: "invalid_input" };
  return run((admin) => setLightUpdate(db().db, admin, { id: text(form, "id"), status, percent: Number(text(form, "percent")) }));
}

export async function findLightUpdatesAction(_prev: ControlState, _form: FormData): Promise<ControlState> {
  const admin = await requireAdmin();
  try {
    const { added } = await importLightUpdates(db().db);
    await audit(db().db, { actorId: admin.id, action: "light_update.find", targetType: "light_update", metadata: { added }, ip: await clientIp() });
    revalidatePath("/", "layout");
    return { ok: true, added };
  } catch {
    return { error: "github_error" };
  }
}
