import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "storage-"));
vi.mock("@/lib/env", () => ({ env: { STORAGE_DIR: join(dir, "not-there-yet") } }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it("stores the first skill on a server that has no storage folder yet", async () => {
  const { readArchive, saveArchive } = await import("@/lib/storage");
  const { relativePath, size } = await saveArchive(Buffer.from("skill"));
  expect(size).toBe(5);
  expect((await readArchive(relativePath)).toString()).toBe("skill");
  await expect(readArchive("../outside")).rejects.toThrow("path traversal");
});
