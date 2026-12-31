import { getTranslations, setRequestLocale } from "next-intl/server";
import { and, eq } from "drizzle-orm";
import { plans } from "@deepcode/db";
import { db } from "@/lib/db";
import { absoluteUrl, pageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { PricingCards } from "@/components/pricing-cards";
import { RegionPicker } from "@/components/regional-price";
import { regionalPrices } from "@/lib/exchangeRates";
import { SectionTitle } from "@/components/ui/primitives";
import { FreeOffer } from "@/components/free-offer";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw === "en" ? "en" : "ar";
  const t = await getTranslations({ locale, namespace: "meta.pricing" });
  return pageMetadata({ locale, path: "/pricing", title: t("title"), description: t("description") });
}

export default async function PricingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pricing");
  const publicPlans = await db()
    .db.select()
    .from(plans)
    .where(and(eq(plans.isPublic, true)))
    .orderBy(plans.sortOrder);

  const regionPrices = await regionalPrices(db().db, publicPlans);

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "DeepCode Studio",
    description: t("sub"),
    brand: { "@type": "Brand", name: "DeepCode Studio" },
    url: absoluteUrl(`/${locale}/pricing`),
    offers: publicPlans.map((plan) => ({
      "@type": "Offer",
      name: locale === "ar" ? plan.nameAr : plan.nameEn,
      price: (plan.priceCents / 100).toFixed(2),
      priceCurrency: plan.currency,
      availability: "https://schema.org/InStock",
      url: absoluteUrl(`/${locale}/pricing`),
    })),
  };

  return (
    <>
      <JsonLd data={productJsonLd} />
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-4 py-16">
        <SectionTitle as="h1" sub={t("sub")}>
          {t("title")}
        </SectionTitle>
        <FreeOffer locale={locale} />
        <div className="mt-8">
          <PricingCards plans={publicPlans} locale={locale} />
        </div>
        <div className="mt-4 grid gap-1 text-[13px] text-fg-subtle">
          <RegionPicker prices={regionPrices[publicPlans[0]?.id ?? ""] ?? {}} />
          <p>{t("cancelNote")}</p>
        </div>
        <section className="mt-16 border-t border-border pt-10">
          <h2 className="text-scale-lg font-semibold">{t("howTitle")}</h2>
          <dl className="mt-6 grid gap-x-16 gap-y-8 md:grid-cols-3">
            {(["credits", "runOut", "renew"] as const).map((key) => (
              <div key={key}>
                <dt className="text-[16px] font-semibold">{t(`how.${key}.title`)}</dt>
                <dd className="mt-2 text-[15px] leading-7 text-fg-muted">{t(`how.${key}.body`)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6">
            <a href={`/${locale}/docs#models`} className="inline-flex min-h-11 items-center text-[14px] font-medium text-primary underline-offset-2 hover:underline">
              {t("perModelPrices")}
            </a>
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

// Rendered per request so the CSP nonce on Next's scripts stays valid.
