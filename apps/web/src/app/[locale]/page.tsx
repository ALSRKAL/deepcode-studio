import { getTranslations, setRequestLocale } from "next-intl/server";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { catalogModels, plans, releases } from "@deepcode/db";
import { absoluteUrl, pageMetadata } from "@/lib/seo";
import { siteUrl } from "@/lib/siteUrl";
import { JsonLd } from "@/components/json-ld";
import { db } from "@/lib/db";
import { SignedInSwitch } from "@/components/signed-in";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { AppShot, AppWindow } from "@/components/home/app-shot";
import { SplitHero } from "@/components/home/split-hero";
import { ButtonLink } from "@/components/ui/button";
import { PlanTable } from "@/components/plan-table";
import { isFreeSlot } from "@/lib/platformModels";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw === "en" ? "en" : "ar";
  const t = await getTranslations({ locale, namespace: "meta.home" });
  return pageMetadata({ locale, path: "/", title: t("title"), description: t("description") });
}

function contextLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`;
  return `${Math.round(tokens / 1024)}K`;
}

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const shotLocale = locale === "en" ? "en" : "ar";
  const f = await getTranslations("faq");
  const p = await getTranslations("pricing");
  const d = await getTranslations("download");
  const nav = await getTranslations("nav");
  const publicPlans = await db().db.select().from(plans).where(eq(plans.isPublic, true)).orderBy(plans.sortOrder);

  const planName = (plan: (typeof publicPlans)[number]) => (locale === "ar" ? plan.nameAr : plan.nameEn);
  const publicModelIds = [...new Set(publicPlans.flatMap((plan) => plan.allowedModels))];
  const catalogRows = publicModelIds.length
    ? await db()
        .db.select()
        .from(catalogModels)
        .where(and(inArray(catalogModels.id, publicModelIds), eq(catalogModels.status, "active")))
        .orderBy(catalogModels.sortOrder)
    : [];
  const models = catalogRows
    .map((model) => {
      const inPlans = publicPlans.filter((plan) => plan.allowedModels.includes(model.id));
      return {
        id: model.id,
        name: model.displayName,
        context: model.contextWindow ? contextLabel(model.contextWindow) : "",
        free: isFreeSlot(model.id),
        order: publicPlans.indexOf(inPlans[0]!),
        plans: inPlans.length === publicPlans.length ? t("everyPlan") : inPlans.map(planName).join(locale === "ar" ? "، " : ", "),
      };
    })
    .sort((x, y) => Number(y.free) - Number(x.free) || x.order - y.order);

  const releaseRows = await db()
    .db.select()
    .from(releases)
    .where(and(eq(releases.channel, "stable"), isNotNull(releases.publishedAt)))
    .orderBy(desc(sql`${releases.publishedAt}`));
  const latestVersion = releaseRows[0]?.version;
  const latestRows = latestVersion ? releaseRows.filter((row) => row.version === latestVersion) : [];
  const asset = (platform: string, arch: string, fileKind: string) =>
    latestRows.find((row) => row.platform === platform && row.arch === arch && row.fileKind === fileKind)?.url;

  const downloads = [
    { key: "windows", label: d("windows"), detail: "Windows 10/11", href: asset("win", "x64", "exe") },
    { key: "mac-arm", label: `${d("macos")} · ${d("appleSilicon")}`, detail: "macOS 12+", href: asset("mac", "arm64", "dmg") },
    { key: "mac-intel", label: `${d("macos")} · ${d("intel")}`, detail: "macOS 12+", href: asset("mac", "x64", "dmg") },
    { key: "linux", label: d("linux"), detail: "AppImage · deb · rpm", href: asset("linux", "x64", "AppImage") },
  ];

  const faqs: Array<[string, string]> = [
    [f("credit"), f("creditBody")],
    [f("limit"), f("limitBody")],
    [f("byok"), f("byokBody")],
    [f("data"), f("dataBody")],
    [f("refund"), f("refundBody")],
    [f("os"), f("osBody")],
  ];

  const site = siteUrl();
  const softwareJsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "DeepCode Studio",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Windows, macOS, Linux",
    description: t("heroSub"),
    url: absoluteUrl(`/${locale}`),
    ...(latestVersion ? { softwareVersion: latestVersion } : {}),
    offers: publicPlans.map((plan) => ({
      "@type": "Offer",
      name: locale === "ar" ? plan.nameAr : plan.nameEn,
      price: (plan.priceCents / 100).toFixed(2),
      priceCurrency: plan.currency,
      url: `${site}/${locale}/pricing`,
      availability: "https://schema.org/InStock",
    })),
  };
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map(([question, answer]) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };

  return (
    <>
      <JsonLd data={[softwareJsonLd, faqJsonLd]} />
      <SiteHeader />
      <main id="main">
        {/* 1 — Hero: the reader's words on paper, the code on ink, the cyan stem between */}
        <SplitHero>
          <h1 className="text-display font-semibold tracking-[-0.03em] text-balance [html[lang=ar]_&]:tracking-normal">{t("heroTitle")}</h1>
          <p className="mt-6 max-w-xl text-[17px] leading-8 text-fg-muted md:text-[18px]">{t("heroSub")}</p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <ButtonLink href={`/${locale}/download`} size="lg">
              {t("ctaDownload")}
            </ButtonLink>
            <SignedInSwitch
              signedIn={
                <ButtonLink href={`/${locale}/dashboard`} size="lg" variant="secondary">
                  {nav("dashboard")}
                </ButtonLink>
              }
              signedOut={
                <ButtonLink href={`/${locale}/sign-up`} size="lg" variant="secondary">
                  {t("ctaStart")}
                </ButtonLink>
              }
            />
          </div>
          <p className="mt-4 text-[13px] text-fg-subtle">{t("heroNote")}</p>
        </SplitHero>

        {/* 2 — The same request in the real app, then its three moments */}
        <section className="mx-auto max-w-6xl px-4 pt-20 pb-20 md:pt-28 md:pb-28">
          <h2 className="max-w-3xl text-display-sm font-semibold tracking-[-0.02em] [html[lang=ar]_&]:tracking-normal">{t("storyTitle")}</h2>
          <p className="mt-4 max-w-2xl text-[16px] leading-7 text-fg-muted">{t("storySub")}</p>
          <div className="mt-10">
            <AppWindow locale={shotLocale} alt={t("shotApp")} />
          </div>
          <ol className="mt-16 grid gap-14 md:mt-24 md:gap-0">
            {([
              ["ask", 1300, 957],
              ["change", 1046, 590],
              ["tried", 982, 550],
            ] as const).map(([name, width, height]) => (
              <li key={name} className="grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] md:gap-0">
                <div className="md:pe-12">
                  <h3 className="text-scale-lg font-semibold">{t(`story.${name}.title`)}</h3>
                  <p className="mt-3 max-w-md text-[16px] leading-8 text-fg-muted">{t(`story.${name}.body`)}</p>
                </div>
                {/* The stem runs unbroken through the three rows. */}
                <div className="md:border-s-[3px] md:border-primary md:py-8 md:ps-12">
                  <AppShot name={name} locale={shotLocale} width={width} height={height} alt={t(`story.${name}.alt`)} />
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* 3 — What else is in it */}
        <section className="border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-20 md:py-24">
            <h2 className="text-display-sm font-semibold tracking-[-0.02em] [html[lang=ar]_&]:tracking-normal">{t("moreTitle")}</h2>
            <dl className="mt-10 grid gap-x-16 md:grid-cols-2">
              {(["arabic", "phone", "skills", "usage"] as const).map((key) => (
                <div key={key} className="border-t border-border py-7">
                  <dt className="text-[18px] font-semibold">{t(`more.${key}.title`)}</dt>
                  <dd className="mt-2 max-w-md text-[15px] leading-7 text-fg-muted">{t(`more.${key}.body`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* 4 — Models: our names only (owner's rule), and only the ones that work now */}
        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-20 md:py-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
          <div>
            <h2 className="text-display-sm font-semibold tracking-[-0.02em] [html[lang=ar]_&]:tracking-normal">{t("modelsTitle")}</h2>
            <p className="mt-4 text-[16px] leading-8 text-fg-muted">{t("modelsSub")}</p>
            <a href={`/${locale}/docs#models`} className="mt-3 inline-flex min-h-11 items-center text-[14px] font-medium text-primary underline-offset-2 hover:underline">
              {t("modelsAll")}
            </a>
          </div>
          <table className="w-full self-start text-[15px]">
            <caption className="sr-only">{t("modelsTitle")}</caption>
            <thead>
              <tr className="border-b border-border-strong text-[13px] text-fg-subtle">
                <th scope="col" className="py-3 text-start font-medium">{t("colModel")}</th>
                <th scope="col" className="hidden px-4 py-3 text-end font-medium sm:table-cell">{t("colContext")}</th>
                <th scope="col" className="py-3 ps-4 text-start font-medium">{t("colPlan")}</th>
              </tr>
            </thead>
            <tbody>
              {models.map((model) => (
                <tr key={model.id} className="border-b border-border">
                  <th scope="row" className="py-4 text-start font-medium">
                    <bdi dir="ltr">{model.name}</bdi>
                    {model.free ? <span className="ms-2.5 rounded-sm bg-success/8 px-2 py-0.5 text-[12px] text-success">{t("free")}</span> : null}
                  </th>
                  <td className="hidden px-4 py-4 text-end text-fg-muted tabular sm:table-cell"><bdi dir="ltr">{model.context}</bdi></td>
                  <td className="py-4 ps-4 text-fg-muted">{model.plans}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* 5 — Pricing */}
        <section className="border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-20 md:py-28">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-display-sm font-semibold tracking-[-0.02em] [html[lang=ar]_&]:tracking-normal">{t("pricingTitle")}</h2>
                <p className="mt-3 max-w-2xl text-[16px] leading-7 text-fg-muted">{t("pricingSub")}</p>
              </div>
              <a href={`/${locale}/pricing`} className="inline-flex min-h-11 items-center text-[14px] font-medium text-primary hover:underline underline-offset-2">
                {p("allPlans")}
              </a>
            </div>
            <div className="mt-8">
              <PlanTable rows={publicPlans} locale={locale} />
            </div>
          </div>
        </section>

        {/* 6 — FAQ */}
        <section className="mx-auto max-w-3xl px-4 py-20 md:py-28">
          <h2 className="text-display-sm font-semibold tracking-[-0.02em] [html[lang=ar]_&]:tracking-normal">{t("faqTitle")}</h2>
          <p className="mt-3 text-[16px] leading-7 text-fg-muted">{t("faqSub")}</p>
          <div className="mt-8 border-y border-border">
            {faqs.map(([question, answer]) => (
              <details key={question} className="group border-b border-border py-5 last:border-0">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-medium [&::-webkit-details-marker]:hidden">
                  {question}
                  <span aria-hidden="true" className="text-[20px] leading-none text-fg-subtle transition-transform duration-200 group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-[15px] leading-7 text-fg-muted">{answer}</p>
              </details>
            ))}
          </div>
        </section>

        {/* 7 — Download */}
        <section className="bg-ink text-ink-fg">
          <div className="mx-auto max-w-6xl px-4 py-20 md:py-28">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-display-sm font-semibold tracking-[-0.02em] [html[lang=ar]_&]:tracking-normal">{t("downloadTitle")}</h2>
                <p className="mt-3 max-w-2xl text-[16px] leading-7 text-ink-muted">{t("downloadSub")}</p>
                {latestVersion ? <p className="mt-2 text-[13px] text-ink-muted tabular">v{latestVersion}</p> : null}
              </div>
              <a href={`/${locale}/download`} className="inline-flex min-h-11 items-center text-[14px] font-medium text-accent-glow hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-glow">
                {d("allBuilds")}
              </a>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              {downloads.map((option) => (
                <a
                  key={option.key}
                  href={option.href ?? `/${locale}/download`}
                  className="group flex min-h-16 items-center justify-between gap-4 rounded-lg border border-ink-line bg-ink-2 px-5 py-4 hover:border-accent-glow/60 hover:bg-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-glow"
                >
                  <span>
                    <span className="block text-[15px] font-medium text-ink-fg">{option.label}</span>
                    <span className="mt-0.5 block text-[13px] text-ink-muted">{option.detail}</span>
                  </span>
                  <span aria-hidden="true" className="text-ink-muted group-hover:text-accent-glow">↓</span>
                </a>
              ))}
            </div>
            <div className="mt-6 grid gap-2 text-[12px] leading-6 text-ink-muted md:grid-cols-2">
              <p>{d("requirementsBody")}</p>
              <p>{d("unsignedBody")}</p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter flush />
    </>
  );
}

// Rendered per request so the CSP nonce on Next's scripts and our JSON-LD always
// match. Public pages keep no server session read, so this stays cheap.
