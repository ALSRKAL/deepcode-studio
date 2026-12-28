import { lightUpdates, type Database } from "@deepcode/db";
import { z } from "zod";
import { ReleaseImportError } from "./releaseImport";
import { releaseRepo } from "./releasePublish";

/**
 * Finds light updates the desktop CI put on GitHub (pre-releases tagged `live-<id>`) and lists them as
 * drafts. The app checks the signature itself: this site can offer an update, never make one.
 */
const ManifestSchema = z.object({
  format: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,78}$/),
  sequence: z.number().int().positive(),
  baseVersion: z.string().min(1).max(60),
  notes: z.object({ ar: z.string().max(500), en: z.string().max(500) }),
  archive: z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().positive() }),
});

const ReleaseListSchema = z.array(
  z.object({
    tag_name: z.string(),
    draft: z.boolean().optional(),
    assets: z.array(z.object({ name: z.string(), browser_download_url: z.string() })),
  }),
);

export async function importLightUpdates(db: Database, fetchImpl: typeof fetch = fetch): Promise<{ added: number }> {
  const res = await fetchImpl(`https://api.github.com/repos/${releaseRepo()}/releases?per_page=50`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "deepcode-studio-admin" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ReleaseImportError("github_error");
  const list = ReleaseListSchema.safeParse(await res.json());
  if (!list.success) throw new ReleaseImportError("github_error");
  const known = new Set((await db.select({ id: lightUpdates.id }).from(lightUpdates)).map((u) => u.id));
  let added = 0;
  for (const release of list.data) {
    const id = /^live-(.+)$/.exec(release.tag_name)?.[1];
    if (!id || release.draft || known.has(id)) continue;
    const url = (name: string) => release.assets.find((a) => a.name === name)?.browser_download_url;
    const [manifestUrl, signatureUrl, archiveUrl] = [url(`${id}.json`), url(`${id}.sig`), url(`${id}.dclive`)];
    if (!manifestUrl || !signatureUrl || !archiveUrl) continue;
    const answer = await fetchImpl(manifestUrl, { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) throw new ReleaseImportError("github_error");
    const manifest = ManifestSchema.safeParse(await answer.json().catch(() => null));
    if (!manifest.success || manifest.data.id !== id) continue;
    const m = manifest.data;
    const rows = await db
      .insert(lightUpdates)
      .values({
        id,
        sequence: m.sequence,
        baseVersion: m.baseVersion,
        manifestUrl,
        signatureUrl,
        archiveUrl,
        sizeBytes: m.archive.size,
        notesAr: m.notes.ar || null,
        notesEn: m.notes.en || null,
      })
      .onConflictDoNothing()
      .returning({ id: lightUpdates.id });
    added += rows.length;
  }
  return { added };
}
