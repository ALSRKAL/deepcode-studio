import type { Attention } from "../attention";

/** The owner's phone app is Arabic. */
export function phoneText({ kind, values: v }: Pick<Attention, "kind" | "values">): { title: string; body: string } {
  const text: Record<Attention["kind"], [string, string]> = {
    noKey: ["ديب كود متوقف", "لا يوجد مفتاح يعمل عند المزوّد. طلبات العملاء تفشل الآن."],
    quotaLow: ["رصيد المزوّد يوشك أن ينتهي", `المتبقي ${v.pct}%.`],
    errors: ["أخطاء كثيرة الآن", `${v.pct}% من طلبات آخر ساعة فشلت عند المزوّد.`],
    modelGone: ["نموذج حُذف عند المزوّد", `اختر بديلاً لـ ${v.names}.`],
    payments: ["دفعات تنتظر موافقتك", `العدد: ${v.count}`],
    release: ["إصدار جديد جاهز", `${v.tag} جاهز للنشر متى أردت.`],
    newModels: ["نماذج مدفوعة جديدة", `العدد: ${v.count}. لا تظهر لأحد حتى تضيفها.`],
    rates: ["سعر الصرف لم يتحدّث", "بقي السعر السابق ظاهراً للعملاء. راجعه."],
    jobFailed: ["مهمة تلقائية تعثّرت", `المهمة: ${v.job}`],
  };
  const [title, body] = text[kind];
  return { title, body };
}
