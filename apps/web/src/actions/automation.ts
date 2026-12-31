"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { isJobId, runJob, setJobEnabled } from "@/lib/automation";
import { db } from "@/lib/db";
import { clientIp, requireAdmin } from "@/lib/guards";

export interface JobActionState {
  ok?: boolean;
  error?: string;
}

export async function setJobAction(_prev: JobActionState, formData: FormData): Promise<JobActionState> {
  const admin = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const enabled = formData.get("enabled") === "true";
  if (!isJobId(id)) return { error: "invalid_input" };
  await setJobEnabled(db().db, id, enabled);
  await audit(db().db, { actorId: admin.id, action: enabled ? "job.on" : "job.off", targetType: "job", targetId: id, ip: await clientIp() });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function runJobAction(_prev: JobActionState, formData: FormData): Promise<JobActionState> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!isJobId(id)) return { error: "invalid_input" };
  const ok = await runJob(db().db, id, { force: true });
  revalidatePath("/", "layout");
  return ok === false ? { error: "failed" } : { ok: true };
}
