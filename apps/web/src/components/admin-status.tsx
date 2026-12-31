import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/primitives";

const TONES = {
  active: "success",
  trialing: "primary",
  past_due: "warning",
  canceled: "neutral",
  expired: "neutral",
  suspended: "danger",
  disabled: "neutral",
  auth_failed: "danger",
  awaiting_payment: "neutral",
  submitted: "warning",
  approved: "success",
  rejected: "danger",
  published: "success",
  draft: "warning",
  unpublished: "neutral",
  hidden: "neutral",
  retired: "danger",
} as const;

/** One word per state, in the page's language; an unknown one is shown as it is. */
export async function StatusBadge({ status }: { status: string }) {
  const t = await getTranslations("adminStatus");
  const tone = (TONES as Record<string, (typeof TONES)[keyof typeof TONES]>)[status] ?? "neutral";
  return <Badge tone={tone}>{t.has(status) ? t(status as "active") : status}</Badge>;
}
