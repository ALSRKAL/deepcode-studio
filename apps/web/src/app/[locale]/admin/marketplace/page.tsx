import { desc } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { marketplaceMcpPresets, marketplaceSkills } from "@deepcode/db";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { Card, Badge } from "@/components/ui/primitives";
import { MarketplaceForms, MarketplaceSwitch } from "@/components/marketplace-client";
import { PageHead } from "@/components/admin-ui";
import { StatusBadge } from "@/components/admin-status";
import { LtrIsland } from "@/components/ltr-island";

/** Marketplace publisher (docs/plan/03 §6.4): skills upload + MCP presets. */
export default async function AdminMarketplacePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("admin");

  const skills = await db().db.select().from(marketplaceSkills).orderBy(desc(marketplaceSkills.createdAt));
  const presets = await db().db.select().from(marketplaceMcpPresets).orderBy(desc(marketplaceMcpPresets.createdAt));

  const list = [
    { title: t("marketplaceSkills"), kind: "skill" as const, items: skills.map((s) => ({ ...s, detail: s.minTier, risky: s.hasExecutables })) },
    { title: t("marketplaceMcp"), kind: "mcp" as const, items: presets.map((p) => ({ ...p, detail: p.transport, risky: false })) },
  ];

  return (
    <div className="grid gap-8">
      <PageHead title={t("marketplace")} intro={t("marketplaceIntro")} />
      {list.map((group) => (
        <section key={group.kind} className="grid gap-3">
          <h2 className="text-scale-md font-semibold">{group.title}</h2>
          {group.items.length === 0 ? (
            <p className="text-[14px] text-fg-muted">{t("marketplaceEmpty")}</p>
          ) : (
            <Card>
              <ul>
                {group.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-5 py-3 first:border-t-0">
                    <span className="grid min-w-0 flex-1 basis-56">
                      <span className="text-[15px] font-medium">{locale === "ar" ? item.nameAr : item.nameEn}</span>
                      <LtrIsland className="truncate text-[12px] text-fg-subtle">
                        {item.slug} {item.version} · {item.detail}
                      </LtrIsland>
                    </span>
                    {item.risky ? <Badge tone="warning">{t("executables")}</Badge> : null}
                    <StatusBadge status={item.status} />
                    <MarketplaceSwitch kind={group.kind} slug={item.slug} published={item.status === "published"} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      ))}
      <MarketplaceForms />
    </div>
  );
}
