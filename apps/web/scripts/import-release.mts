/**
 * Publish a desktop release to users (downloads + auto-update), exactly like the
 * "Import" button on /admin/releases, without signing in to the site.
 *
 *   DATABASE_URL=... ADMIN_EMAIL=... node --conditions=@deepcode/source --import tsx scripts/import-release.mts v0.1.24
 *   ... scripts/import-release.mts v0.1.24 --dry-run
 *
 * Reads the GitHub Release (installers + SHA256SUMS.txt), upserts one `releases` row
 * per installer on the stable channel, published now, and writes an audit row
 * attributed to ADMIN_EMAIL.
 */
import { eq } from "drizzle-orm";
import { auditLogs, createDatabase, releases, users } from "@deepcode/db";
import { DEFAULT_DESKTOP_RELEASE_REPO, fetchGithubRelease } from "../src/lib/releaseImport";

const tag = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? null;
const dryRun = process.argv.includes("--dry-run");
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error("DATABASE_URL is not set");
const repo = process.env.DESKTOP_RELEASE_REPO || DEFAULT_DESKTOP_RELEASE_REPO;

const { db, close } = createDatabase(url, { max: 1 });
try {
  const [admin] = await db.select().from(users).where(eq(users.email, (process.env.ADMIN_EMAIL ?? "").toLowerCase()));
  if (!admin || admin.role !== "admin") throw new Error("ADMIN_EMAIL must name an admin account");
  const imported = await fetchGithubRelease(repo, tag);
  for (const b of imported.builds) console.log(`${b.platform}-${b.arch} ${b.fileKind} ${b.version} ${b.sizeBytes} bytes`);
  if (dryRun) {
    console.log(`dry run: ${imported.builds.length} installers in ${imported.tag}; nothing written`);
  } else {
    const now = new Date();
    for (const b of imported.builds) {
      await db
        .insert(releases)
        .values({ ...b, channel: "stable", publishedAt: now })
        .onConflictDoUpdate({
          target: [releases.version, releases.channel, releases.platform, releases.arch, releases.fileKind],
          set: { url: b.url, sha256: b.sha256, sizeBytes: b.sizeBytes, publishedAt: now },
        });
    }
    await db.insert(auditLogs).values({
      actorId: admin.id,
      action: "release.import",
      targetType: "release",
      targetId: `${imported.tag}-stable`,
      metadata: { repo, files: imported.builds.length, via: "scripts/import-release.mts" },
    });
    console.log(`published ${imported.builds.length} installers of ${imported.tag} on stable`);
  }
} finally {
  await close();
}
