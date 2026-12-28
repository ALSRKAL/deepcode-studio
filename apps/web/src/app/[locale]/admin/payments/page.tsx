import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { listPaymentsForAdmin } from "@/lib/billing/upi";
import { utrSeenInSmmDeposits } from "@/lib/firebaseAdmin";
import { formatPrice } from "@/lib/money";
import { reviewUpiPaymentAction } from "@/actions/admin";
import { Card } from "@/components/ui/primitives";
import { PageHead, adminButton } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import { ago } from "@/lib/ago";
import { LtrIsland } from "@/components/ltr-island";
import { LocaleLink } from "@/components/locale-link";

/** UPI payments (owner decision 2026-11-15): web fallback for the phone app. */
export default async function AdminPaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ filter?: string }>;
}) {
  const { locale } = await params;
  const { filter } = await searchParams;
  await requireAdmin();
  const t = await getTranslations("adminPayments");
  const view = filter === "all" ? "all" : "submitted";
  const rows = await listPaymentsForAdmin(db().db, view, 100, utrSeenInSmmDeposits);

  return (
    <div className="grid gap-6">
      <PageHead title={t("title")} intro={t("checkFirst")} />
      <nav className="flex gap-1" aria-label={t("title")}>
        {(["submitted", "all"] as const).map((v) => (
          <LocaleLink
            key={v}
            locale={locale}
            href={v === "all" ? "/admin/payments?filter=all" : "/admin/payments"}
            className={`inline-flex h-11 items-center rounded-sm px-3 text-[14px] ${v === view ? "bg-ink font-medium text-white" : "text-fg-muted hover:bg-surface-2 hover:text-fg"}`}
          >
            {t(v === "all" ? "all" : "pending")}
          </LocaleLink>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Card className="p-6 text-[14px] text-fg-muted">{t("none")}</Card>
      ) : (
        <div className="grid gap-3">
          {rows.map((r) => (
            <Card key={r.id} className="grid gap-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex flex-wrap items-baseline gap-x-3">
                  <bdi className="tabular text-scale-md font-semibold">{formatPrice(r.amountMinor, r.currency)}</bdi>
                  <span className="text-[14px]">{locale === "ar" ? r.planNameAr : r.planNameEn}</span>
                </p>
                <span className="flex items-center gap-3 text-[13px] text-fg-subtle">
                  {ago(new Date(r.submittedAt ?? r.createdAt), locale)}
                  <StatusBadge status={r.status} />
                </span>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
                <dt className="text-fg-subtle">{t("user")}</dt>
                <dd className="min-w-0 break-all">
                  <LtrIsland>{r.userEmail}</LtrIsland>
                </dd>
                <dt className="text-fg-subtle">{t("utr")}</dt>
                <dd>
                  <LtrIsland className="font-medium">{r.utr ?? "—"}</LtrIsland>
                </dd>
                <dt className="text-fg-subtle">{t("reference")}</dt>
                <dd>
                  <LtrIsland>{r.reference}</LtrIsland>
                </dd>
                {r.rejectReason ? (
                  <>
                    <dt className="text-fg-subtle">{t("rejectedFor")}</dt>
                    <dd>
                      <bdi>{r.rejectReason}</bdi>
                    </dd>
                  </>
                ) : null}
              </dl>
              {r.utrSeenElsewhere ? (
                <p role="alert" className="rounded-sm border border-danger/40 bg-danger/5 p-2 text-[13px] text-danger">
                  {t("utrSeenElsewhere")}
                </p>
              ) : null}
              {r.status === "submitted" ? (
                <div className="flex flex-wrap items-start gap-3 border-t border-border pt-4">
                  <form action={reviewUpiPaymentAction}>
                    <input type="hidden" name="paymentId" value={r.id} />
                    <input type="hidden" name="decision" value="approve" />
                    <button type="submit" className={adminButton.primary}>
                      {t("approve")}
                    </button>
                  </form>
                  <details>
                    <summary className={`${adminButton.secondary} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{t("reject")}</summary>
                    <form action={reviewUpiPaymentAction} className="mt-3 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="paymentId" value={r.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <label className="grid gap-1 text-[13px] text-fg-muted">
                        {t("reason")}
                        <input name="reason" maxLength={300} className="h-10 w-64 max-w-full rounded-sm border border-border-strong bg-surface px-3 text-[14px] text-fg" />
                      </label>
                      <button type="submit" className="inline-flex h-10 items-center rounded-sm border border-danger/40 px-4 text-[14px] text-danger hover:bg-danger/10">
                        {t("rejectNow")}
                      </button>
                    </form>
                  </details>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
