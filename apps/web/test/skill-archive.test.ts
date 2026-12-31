import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { toSkillArchive } from "@/lib/skillArchive";

const MD = "---\nname: my-skill\ndescription: Helps\n---\n\nBody\n";
const dir = mkdtempSync(join(tmpdir(), "skill-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** What the system's own tar sees in the stored file. */
function unpack(tar: Buffer): Record<string, string> {
  const path = join(dir, "out.tar");
  writeFileSync(path, tar);
  const names = execFileSync("tar", ["tf", path], { encoding: "utf8" }).trim().split("\n");
  return Object.fromEntries(names.map((name) => [name, execFileSync("tar", ["xOf", path, name], { encoding: "utf8" })]));
}

function folderTar(): Buffer {
  const folder = join(dir, "my-skill");
  mkdirSync(join(folder, "scripts"), { recursive: true });
  writeFileSync(join(folder, "SKILL.md"), MD);
  writeFileSync(join(folder, "notes.md"), "x".repeat(700));
  writeFileSync(join(folder, "scripts", "run.py"), "print(1)\n");
  execFileSync("tar", ["cf", join(dir, "in.tar"), "-C", dir, "my-skill"]);
  return readFileSync(join(dir, "in.tar"));
}

describe("skill uploads", () => {
  it("takes one SKILL.md as it is", () => {
    const result = toSkillArchive(Buffer.from(MD));
    expect(result).toMatchObject({ ok: true, hasExecutables: false });
    expect(unpack((result as { tar: Buffer }).tar)).toEqual({ "SKILL.md": MD });
  });

  it("takes a tar of the skill's folder, packed or not, with SKILL.md moved to the root", () => {
    for (const upload of [folderTar(), gzipSync(folderTar())]) {
      const result = toSkillArchive(upload);
      expect(result.ok).toBe(true);
      expect(unpack((result as { tar: Buffer }).tar)).toEqual({
        "SKILL.md": MD,
        "notes.md": "x".repeat(700),
        "scripts/run.py": "print(1)\n",
      });
    }
  });

  it("marks programs and scripts, so the owner has to confirm them", () => {
    const folder = join(dir, "my-skill");
    folderTar();
    writeFileSync(join(folder, "tool"), "#!/bin/sh\necho hi\n");
    execFileSync("tar", ["cf", join(dir, "in.tar"), "-C", dir, "my-skill"]);
    expect(toSkillArchive(readFileSync(join(dir, "in.tar")))).toMatchObject({ ok: true, hasExecutables: true });
  });

  it("refuses what the app cannot open, and says why", () => {
    expect(toSkillArchive(Buffer.from("PK\x03\x04zip"))).toEqual({ ok: false, error: "archive_format" });
    expect(toSkillArchive(Buffer.from([0x1f, 0x8b, 1, 2]))).toEqual({ ok: false, error: "archive_format" });
    expect(toSkillArchive(Buffer.from("---\nname: x\n---\n"))).toEqual({ ok: false, error: "invalid_skill_md" });
    const outside = folderTar();
    const at = outside.indexOf("my-skill/notes.md");
    outside.write("../../x/notes.md\0", at);
    expect(toSkillArchive(outside)).toEqual({ ok: false, error: "archive_format" });
  });
});
