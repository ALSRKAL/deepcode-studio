"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BrandMark } from "@/components/brand";

export interface AdminNavGroup {
  title: string | null;
  items: { href: string; label: string; count?: number }[];
}

/**
 * The split D as a frame (docs/plan/08): an ink strip and one cyan line beside the paper page.
 * On a phone the strip folds into a bar with a menu.
 */
export function AdminNav({
  home,
  title,
  groups,
  labels,
  footer,
}: {
  home: string;
  title: string;
  groups: AdminNavGroup[];
  labels: { nav: string; open: string; close: string; waiting: string };
  footer: React.ReactNode;
}) {
  const path = usePathname();
  // The menu belongs to the page it was opened on: following a link closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const waiting = groups.some((g) => g.items.some((i) => i.count));
  const isHere = (href: string) => (href === home ? path === home : path === href || path.startsWith(`${href}/`));
  return (
    <aside className="z-30 bg-ink text-ink-fg max-lg:sticky max-lg:top-0 max-lg:border-b-2 max-lg:border-accent-glow lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-e-2 lg:border-accent-glow">
      <div className="flex h-14 items-center justify-between gap-3 px-4 lg:h-16 lg:px-5">
        <Link href={home} className="flex items-center gap-2.5 text-[15px] font-semibold focus-visible:outline-accent-glow">
          <BrandMark size={22} />
          {title}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="admin-nav"
          onClick={() => setOpenOn(open ? null : path)}
          className="relative inline-flex h-11 items-center rounded-sm border border-ink-line px-4 text-[14px] focus-visible:outline-accent-glow lg:hidden"
        >
          {open ? labels.close : labels.open}
          {waiting && !open ? <span className="absolute -top-1 -end-1 size-2.5 rounded-full bg-accent-glow" role="img" aria-label={labels.waiting} /> : null}
        </button>
      </div>
      <nav
        id="admin-nav"
        aria-label={labels.nav}
        className={`${open ? "grid" : "hidden"} max-h-[calc(100dvh-3.5rem)] content-start gap-5 overflow-y-auto px-3 pb-5 lg:grid lg:max-h-none lg:flex-1 lg:pt-2`}
      >
        {groups.map((group, i) => (
          <div key={group.title ?? i} className="grid gap-0.5">
            {group.title ? <p className="px-3 pb-1 text-[12px] text-ink-muted">{group.title}</p> : null}
            {group.items.map((item) => {
              const here = isHere(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={here ? "page" : undefined}
                  className={`flex min-h-11 items-center justify-between gap-3 rounded-sm px-3 text-[14px] transition-colors duration-200 ease-out focus-visible:outline-accent-glow lg:min-h-10 ${
                    here ? "bg-ink-3 font-medium text-white" : "text-ink-fg/85 hover:bg-ink-2 hover:text-white"
                  }`}
                >
                  {item.label}
                  {item.count ? (
                    <span className="tabular min-w-6 rounded-full bg-accent-glow px-1.5 text-center text-[12px] font-semibold leading-5 text-ink">
                      {item.count}
                      <span className="sr-only"> {labels.waiting}</span>
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
        <div className="border-t border-ink-line px-3 pt-4 lg:mt-auto">{footer}</div>
      </nav>
    </aside>
  );
}
