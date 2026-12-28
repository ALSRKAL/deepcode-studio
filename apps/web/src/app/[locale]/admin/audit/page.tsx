import { desc, eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { auditLogs, users } from "@deepcode/db";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guards";
import { Card } from "@/components/ui/primitives";
import { PageHead } from "@/components/admin-ui";
import { ago } from "@/lib/ago";
import { LtrIsland } from "@/components/ltr-island";

export default async function AdminAuditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin();
  const t = await getTranslations("adminAudit");

  const rows = await db()
    .db.select({
      id: auditLogs.id,
      action: auditLogs.action,
      targetId: auditLogs.targetId,
      actorEmail: users.email,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(200);

  return (
    <div className="grid gap-6">
      <PageHead title={t("title")} intro={t("intro")} />
      {rows.length === 0 ? (
        <p className="text-[14px] text-fg-muted">{t("empty")}</p>
      ) : (
        <Card>
          <ul>
            {rows.map((r) => {
              const key = r.action.replaceAll(".", "_");
              return (
                <li key={r.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-t border-border px-5 py-3 text-[14px] first:border-t-0">
                  <span className="font-medium">{t.has(`actions.${key}`) ? t(`actions.${key}`) : <LtrIsland className="text-[13px]">{r.action}</LtrIsland>}</span>
                  <LtrIsland className="text-[12px] text-fg-subtle">{r.targetId && r.targetId.length > 24 ? `${r.targetId.slice(0, 8)}…` : (r.targetId ?? "")}</LtrIsland>
                  <span className="ms-auto text-[13px] text-fg-subtle">
                    <bdi>{r.actorEmail ?? t("system")}</bdi> · <span title={r.createdAt.toISOString()}>{ago(r.createdAt, locale)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
