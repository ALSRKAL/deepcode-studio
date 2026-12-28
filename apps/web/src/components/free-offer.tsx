import { getTranslations } from "next-intl/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { catalogModels, FREE_PLAN_ID, plans } from "@deepcode/db";
import { db } from "@/lib/db";
import { SignedInSwitch } from "./signed-in";

/** What an account has without paying, by name. Nothing is shown when no free model is on. */
export async function FreeOffer({ locale }: { locale: string }) {
  const t = await getTranslations("pricing");
  const [free] = await db().db.select({ allowed: plans.allowedModels }).from(plans).where(eq(plans.id, FREE_PLAN_ID));
  if (!free?.allowed.length) return null;
  const models = await db()
    .db.select({ name: catalogModels.displayName })
    .from(catalogModels)
    .where(and(inArray(catalogModels.id, free.allowed), eq(catalogModels.status, "active")))
    .orderBy(asc(catalogModels.sortOrder));
  if (models.length === 0) return null;
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(models.map((m) => m.name));
  return (
    <div data-testid="free-offer" className="mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-s-[3px] border-primary bg-surface px-5 py-4 text-[15px] leading-8">
      <p>
        <strong className="font-semibold">{t("freeTitle")}</strong> {t("freeBody", { models: names })}
      </p>
      <SignedInSwitch
        signedIn={null}
        signedOut={
          <a href={`/${locale}/sign-up`} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-2 hover:underline">
            {t("freeCta")}
          </a>
        }
      />
    </div>
  );
}
