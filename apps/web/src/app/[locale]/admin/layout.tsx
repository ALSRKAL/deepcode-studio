import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { signOutAction } from "@/actions/auth";
import { AdminNav } from "@/components/admin-frame";
import { navCounts } from "@/lib/attention";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";

/** Admin frame (docs/plan/08): one strip, four groups, a count only where something waits. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminNav");
  const nav = await getTranslations("nav");
  const counts = await navCounts(db().db);
  const at = (path: string) => `/${locale}/admin${path}`;
  const link = "inline-flex min-h-11 items-center text-[13px] text-ink-muted hover:text-white focus-visible:outline-accent-glow lg:min-h-8";
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <AdminNav
        home={at("")}
        title={t("title")}
        labels={{ nav: t("title"), open: nav("menu"), close: t("close"), waiting: t("waiting") }}
        groups={[
          { title: null, items: [{ href: at(""), label: t("home") }] },
          {
            title: t("customers"),
            items: [
              { href: at("/users"), label: t("users") },
              { href: at("/payments"), label: t("payments"), count: counts.payments },
            ],
          },
          {
            title: t("selling"),
            items: [
              { href: at("/plans"), label: t("plans") },
              { href: at("/models"), label: t("models"), count: counts.models },
            ],
          },
          {
            title: t("running"),
            items: [
              { href: at("/providers"), label: t("source") },
              { href: at("/control"), label: t("control") },
              { href: at("/releases"), label: t("releases") },
              { href: at("/marketplace"), label: t("marketplace") },
              { href: at("/audit"), label: t("audit") },
            ],
          },
        ]}
        footer={
          <div className="grid">
            <a href={`/${locale}`} className={link}>
              {t("viewSite")}
            </a>
            <form action={signOutAction}>
              <button type="submit" className={link}>
                {nav("signOut")}
              </button>
            </form>
          </div>
        }
      />
      <main id="main" className="mx-auto w-full min-w-0 max-w-5xl px-4 py-8 lg:px-10 lg:py-10 [&>.grid]:grid-cols-[minmax(0,1fr)]">
        {children}
      </main>
    </div>
  );
}

// Per-user pages: never cached, whatever the parent layout allows (see [locale]/layout.tsx).
export const dynamic = "force-dynamic";
