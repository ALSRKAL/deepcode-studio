import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../src/i18n/messages/ar.json";
import en from "../src/i18n/messages/en.json";

type Tree = { [key: string]: string | Tree };
const SRC = join(import.meta.dirname, "../src");
const flat = (tree: Tree, prefix = ""): [string, string][] =>
  Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [[prefix + k, v] as [string, string]] : flat(v, `${prefix}${k}.`)));
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));

/** Any argument a message asks for, and any tag, so only a broken message can fail. */
const anything = new Proxy({}, { get: (_, key) => (typeof key === "string" ? (chunks: unknown) => chunks : undefined), has: () => true });
const valuesFor = (text: string) =>
  Object.fromEntries([...text.matchAll(/\{(\w+)[,}]/g)].map((m) => [m[1]!, 3]).concat([...text.matchAll(/<(\w+)>(?=[\s\S]*<\/\1>)/g)].map((m) => [m[1]!, (anything as Record<string, unknown>)[m[1]!]]) as never));

/** Visitors once read "docs.authBody" on the page: a broken or missing message shows its own name. */
describe.each([
  ["ar", ar as unknown as Tree],
  ["en", en as unknown as Tree],
])("messages in %s", (locale, messages) => {
  const all = flat(messages);

  it("can all be shown", () => {
    const broken: string[] = [];
    for (const [key, text] of all) {
      const t = createTranslator({ locale, messages: messages as never, onError: (e) => broken.push(`${key}: ${e.message.split("\n")[0]}`) });
      (t.rich as unknown as (k: string, v: object) => unknown)(key, valuesFor(text));
    }
    expect(broken).toEqual([]);
  });

  it("exist for every text the pages ask for", () => {
    const known = new Set(all.map(([k]) => k));
    const missing: string[] = [];
    for (const file of files(SRC)) {
      const code = readFileSync(file, "utf8");
      const spaces = new Map<string, Set<string>>();
      for (const m of code.matchAll(/const (\w+) = (?:await )?(?:getTranslations|useTranslations)\((?:"([\w.]+)"|\{[^}]*namespace: "([\w.]+)"[^}]*\})?\)/g)) {
        spaces.set(m[1]!, (spaces.get(m[1]!) ?? new Set()).add(m[2] ?? m[3] ?? ""));
      }
      for (const [name, set] of spaces) {
        for (const m of code.matchAll(new RegExp(`(?<![\\w.])${name}(?:\\.rich)?\\(\\s*"([\\w.]+)"`, "g"))) {
          if (![...set].some((ns) => known.has(ns ? `${ns}.${m[1]}` : m[1]!))) missing.push(`${file.slice(SRC.length)} ${m[1]}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
