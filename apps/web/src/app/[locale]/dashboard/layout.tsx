import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requireUser } from "@/lib/guards";
import { LocaleLink } from "@/components/locale-link";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { NavLinks } from "@/components/nav-links";
import { BrandMark, BrandWordmark } from "@/components/brand";
import { SignOutButton } from "@/components/dashboard-shell";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function DashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const user = await requireUser();
  const t = await getTranslations("dashboard");
  const n = await getTranslations("nav");
  const items = [
    { href: "/dashboard", label: t("overview") },
    { href: "/dashboard/usage", label: t("usage") },
    { href: "/dashboard/keys", label: t("keys") },
    { href: "/dashboard/devices", label: t("devices") },
    { href: "/dashboard/billing", label: t("billing") },
    { href: "/dashboard/settings", label: t("settings") },
  ];
  return (
    <div className="min-h-dvh">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <LocaleLink locale={locale} href="/" className="flex shrink-0 items-center gap-2">
            <BrandMark size={20} />
            <BrandWordmark className="hidden whitespace-nowrap text-[15px] font-semibold tracking-[-0.01em] sm:inline" />
          </LocaleLink>
          <nav aria-label={t("title")} className="flex min-w-0 items-center gap-1 overflow-x-auto">
            <NavLinks links={items.map((i) => ({ href: `/${locale}${i.href}`, label: i.label, exact: i.href === "/dashboard" }))} />
          </nav>
          <div className="ms-auto flex shrink-0 items-center gap-2">
            {user.role === "admin" ? (
              <LocaleLink locale={locale} href="/admin" className="hidden h-11 items-center px-3 text-[14px] font-medium text-primary underline-offset-2 hover:underline lg:inline-flex">
                {n("admin")}
              </LocaleLink>
            ) : null}
            <div className="hidden md:block">
              <LocaleSwitcher />
            </div>
            <SignOutButton label={n("signOut")} />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}

// Per-user pages: never cached, whatever the parent layout allows (see [locale]/layout.tsx).
export const dynamic = "force-dynamic";
