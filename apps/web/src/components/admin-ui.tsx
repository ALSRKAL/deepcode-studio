/** Shared pieces of the admin pages (docs/plan/08). */

export function PageHead({ title, intro, children }: { title: string; intro?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="grid max-w-prose gap-1.5">
        <h1 className="text-scale-lg font-semibold">{title}</h1>
        {intro ? <p className="text-[14px] leading-7 text-fg-muted">{intro}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** A form that opens when asked for. The summary line already says what is inside. */
export function Fold({
  summary,
  children,
  open,
  id,
  testId,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  open?: boolean;
  id?: string;
  testId?: string;
}) {
  return (
    <details id={id} open={open} data-testid={testId} className="group border-t border-border first:border-t-0">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{summary}</span>
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-fg-subtle transition-transform duration-200 ease-out group-open:rotate-180">
          <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="px-5 pt-1 pb-5">{children}</div>
    </details>
  );
}

export const adminButton = {
  primary:
    "inline-flex h-10 items-center justify-center rounded-sm bg-primary px-4 text-[14px] font-medium text-primary-fg transition-colors duration-200 ease-out hover:bg-primary-hover disabled:opacity-60",
  secondary:
    "inline-flex h-10 items-center justify-center rounded-sm border border-border-strong px-4 text-[14px] transition-colors duration-200 ease-out hover:bg-surface-2 disabled:opacity-60",
};
