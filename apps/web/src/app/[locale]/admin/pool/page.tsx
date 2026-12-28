import { redirect } from "next/navigation";

/** Keys now live inside their provider (docs/plan/08); old bookmarks still land right. */
export default async function AdminPoolPage({ params }: { params: Promise<{ locale: string }> }) {
  redirect(`/${(await params).locale}/admin/providers`);
}
