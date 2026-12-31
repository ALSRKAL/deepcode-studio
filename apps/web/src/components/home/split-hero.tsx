import { getTranslations } from "next-intl/server";
import { LtrIsland } from "@/components/ltr-island";

/**
 * The brand mark at full size (docs/brand/identity.md): the reader's language on paper, the
 * code on ink, and the cyan stem between them. The code is the change shown in the app
 * pictures further down, so the page tells one story.
 */
const LINES: Array<[string, "" | "+" | "-"]> = [
  ["button.addEventListener(\"click\", () => {", ""],
  ["  items.concat(button.dataset.add);", "-"],
  ["  items.push(button.dataset.add);", "+"],
  ["  badge.textContent = `${label}: ${items.length}`;", ""],
  ["});", ""],
];

/** The request, the change it made and the result: one figure, shared with the account pages. */
export async function RequestFigure({ className = "" }: { className?: string }) {
  const t = await getTranslations("home");
  return (
    <figure className={`min-w-0 ${className}`}>
      <p className="text-[13px] text-ink-muted">{t("heroRequestLabel")}</p>
      <p className="mt-2 text-[19px] leading-9">{t("heroRequest")}</p>
      <div className="mt-8 flex items-baseline justify-between gap-4 border-b border-ink-line pb-2.5 text-[13px]">
        <bdi dir="ltr" className="font-mono text-ink-fg">cart.js</bdi>
        <bdi dir="ltr" className="font-mono">
          <span className="text-code-add">+1</span> <span className="text-code-del">−1</span>
        </bdi>
      </div>
      <LtrIsland as="pre" tabIndex={0} className="overflow-x-auto py-4 font-mono text-[13px] leading-7 focus-visible:outline-accent-glow xl:text-[14px]">
        {LINES.map(([code, mark], i) => (
          <span
            key={i}
            className={`block w-max min-w-full px-2 ${mark === "+" ? "bg-code-add/12 text-code-add" : mark === "-" ? "bg-code-del/12 text-code-del" : "text-ink-fg/85"}`}
          >
            <span className="inline-block w-5 select-none">{mark === "-" ? "−" : mark}</span>
            {code}
          </span>
        ))}
      </LtrIsland>
      <figcaption className="border-t border-ink-line pt-4 text-[15px] leading-7 text-ink-fg">{t("heroResult")}</figcaption>
    </figure>
  );
}

export function SplitHero({ children }: { children: React.ReactNode }) {
  return (
    <section
      className="grid grid-cols-[minmax(0,1fr)] border-b border-border lg:min-h-[600px] lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]"
      data-testid="hero"
    >
      {/* Both outer edges line up with the header, whose content is 72rem wide. */}
      <div className="flex items-center px-4 pt-14 pb-14 lg:ps-[max(1rem,calc(50vw-35rem))] lg:pe-14 lg:pt-10">
        <div className="w-full min-w-0">{children}</div>
      </div>
      <div className="flex items-center border-t-[3px] border-accent-glow bg-ink text-ink-fg lg:border-t-0 lg:border-s-[5px]">
        <RequestFigure className="w-full px-4 py-12 lg:ps-12 lg:pe-[max(1rem,calc(50vw-35rem))]" />
      </div>
    </section>
  );
}
