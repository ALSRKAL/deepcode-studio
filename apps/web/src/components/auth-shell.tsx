import { getTranslations } from "next-intl/server";
import { AuthBrand } from "./auth-brand";
import { LocaleLink } from "./locale-link";
import { LocaleSwitcher } from "./locale-switcher";
import { RequestFigure } from "./home/split-hero";

/** Shared auth shell: the form on paper; on wide screens the home page's figure on ink beside it. */
export async function AuthShell({ locale, children }: { locale: string; children: React.ReactNode }) {
  const t = await getTranslations("footer");
  return (
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <main id="main" className="mx-auto grid w-full max-w-md grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 py-8 sm:content-center">
      <div className="flex items-center justify-between gap-4">
        <AuthBrand locale={locale} />
        <LocaleSwitcher />
      </div>
      {children}
      <nav aria-label={t("legal")} className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-[13px] text-fg-subtle">
        <LocaleLink locale={locale} href="/legal/terms" className="hover:text-fg">
          {t("terms")}
        </LocaleLink>
        <LocaleLink locale={locale} href="/legal/privacy" className="hover:text-fg">
          {t("privacy")}
        </LocaleLink>
      </nav>
    </main>
    <aside className="hidden items-center border-s-[5px] border-accent-glow bg-ink text-ink-fg lg:flex">
      <RequestFigure className="mx-auto w-full max-w-lg px-10" />
    </aside>
    </div>
  );
}
