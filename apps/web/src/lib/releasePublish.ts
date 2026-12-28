import { and, desc, eq, isNotNull } from "drizzle-orm";
import { releases, type Database } from "@deepcode/db";
import { DEFAULT_DESKTOP_RELEASE_REPO, fetchGithubRelease } from "./releaseImport";

export const releaseRepo = () => process.env.DESKTOP_RELEASE_REPO || DEFAULT_DESKTOP_RELEASE_REPO;

/** Registers and publishes every installer of a GitHub release: downloads and auto-update go live. */
export async function publishGithubRelease(
  db: Database,
  input: { tag: string | null; channel: "stable" | "preview"; fetchImpl?: typeof fetch },
): Promise<{ tag: string; files: number; repo: string }> {
  const repo = releaseRepo();
  const { tag, builds } = await fetchGithubRelease(repo, input.tag, input.fetchImpl);
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const b of builds) {
      await tx
        .insert(releases)
        .values({ ...b, channel: input.channel, publishedAt: now })
        .onConflictDoUpdate({
          target: [releases.version, releases.channel, releases.platform, releases.arch, releases.fileKind],
          set: { url: b.url, sha256: b.sha256, sizeBytes: b.sizeBytes, publishedAt: now },
        });
    }
  });
  return { tag, files: builds.length, repo };
}

/** Numbers compared as numbers: 0.1.10 is newer than 0.1.9. A pre-release never counts as newer. */
export function isNewerVersion(candidate: string, current: string | null): boolean {
  const parts = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
  const a = parts(candidate);
  if (!a) return false;
  const b = current ? parts(current) : undefined;
  if (!b) return true;
  const i = a.findIndex((n, at) => n !== b[at]);
  return i >= 0 && a[i]! > b[i]!;
}

/** The tag GitHub files its download under. */
export function tagOfDownload(url: string): string | null {
  const tag = /\/releases\/download\/([^/]+)\//.exec(url)?.[1];
  return tag ? decodeURIComponent(tag) : null;
}

/**
 * The GitHub tag customers download now. Installers carry the app's own number
 * (3.16.2-20261223.490), which cannot be compared with a tag (v0.1.27).
 */
export async function publishedTag(db: Database): Promise<string | null> {
  const [row] = await db
    .select({ url: releases.url })
    .from(releases)
    .where(and(eq(releases.channel, "stable"), isNotNull(releases.publishedAt)))
    .orderBy(desc(releases.publishedAt))
    .limit(1);
  return row ? tagOfDownload(row.url) : null;
}
