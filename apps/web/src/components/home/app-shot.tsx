/**
 * Pictures of the real desktop app, one set per language, in public/shots. They were taken
 * from the running app with a small demo project; nothing in them is drawn.
 */
export function AppShot({
  name,
  locale,
  width,
  height,
  alt,
}: {
  name: "ask" | "change" | "tried";
  locale: string;
  width: number;
  height: number;
  alt: string;
}) {
  return (
    <picture>
      {/* The permission card is wide: phones get its readable half. */}
      {name === "ask" ? <source media="(max-width: 700px)" srcSet={`/shots/ask-phone-${locale}.webp`} width={1075} height={724} /> : null}
      <img
        src={`/shots/${name}-${locale}.webp`}
        width={width}
        height={height}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="h-auto w-full rounded-lg border border-ink-line"
      />
    </picture>
  );
}

/** The whole window; phones get only the conversation, so its text stays readable. */
export function AppWindow({ locale, alt }: { locale: string; alt: string }) {
  return (
    <picture>
      <source media="(max-width: 700px)" srcSet={`/shots/app-phone-${locale}.webp`} width={1100} height={1122} />
      <img
        src={`/shots/app-${locale}-1200.webp`}
        srcSet={`/shots/app-${locale}-1200.webp 1200w, /shots/app-${locale}-2400.webp 2400w`}
        sizes="(max-width: 1184px) calc(100vw - 32px), 1152px"
        width={2400}
        height={1497}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="h-auto w-full rounded-xl shadow-stage"
      />
    </picture>
  );
}
