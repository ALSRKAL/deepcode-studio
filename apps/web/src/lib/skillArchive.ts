import { gunzipSync } from "node:zlib";

/**
 * Skills reach the app as a plain tar with SKILL.md at its root: that is all its
 * unpacker reads. The owner may upload a single SKILL.md, or a tar of the skill's
 * folder; both are rewritten into that one form here, so nothing that the app
 * cannot open is ever stored or signed.
 */
const BLOCK = 512;
const MAX_NAME = 100;
const MAX_UNPACKED = 40 * 1024 * 1024;

export type SkillArchiveError = "archive_format" | "invalid_skill_md";
export type SkillArchive = { ok: true; tar: Buffer; hasExecutables: boolean } | { ok: false; error: SkillArchiveError };

interface Entry {
  name: string;
  data: Buffer;
}

function field(header: Buffer, start: number, length: number): string {
  return header.subarray(start, start + length).toString("utf8").replace(/\0.*$/s, "").trim();
}

function isTar(data: Buffer): boolean {
  return data.length >= BLOCK && data.subarray(257, 262).toString("latin1") === "ustar";
}

function readTar(data: Buffer): Entry[] | null {
  const entries: Entry[] = [];
  for (let offset = 0; offset + BLOCK <= data.length; ) {
    const header = data.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) break;
    const size = Number.parseInt(field(header, 124, 12) || "0", 8);
    if (!Number.isSafeInteger(size) || offset + BLOCK + size > data.length) return null;
    const type = String.fromCharCode(header[156] ?? 0);
    const prefix = field(header, 345, 155);
    const name = `${prefix ? `${prefix}/` : ""}${field(header, 0, 100)}`.replace(/^\.\//, "");
    // Long names come as extra records the app does not read: refuse, do not cut them short.
    if (type === "L" || type === "x") return null;
    if (type === "0" || type === "\0")
      entries.push({ name, data: data.subarray(offset + BLOCK, offset + BLOCK + size) });
    offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return entries;
}

function writeTar(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  for (const { name, data } of [...entries].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const header = Buffer.alloc(BLOCK);
    header.write(name, 0, MAX_NAME, "utf8");
    header.write("0000644\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write("00000000000\0", 136);
    header.write("        ", 148);
    header.write("0", 156);
    header.write("ustar\0", 257);
    header.write("00", 263);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    parts.push(header, data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK));
  }
  return Buffer.concat([...parts, Buffer.alloc(BLOCK * 2)]);
}

/** Programs, scripts that name an interpreter, and nested zips need the owner's explicit yes (§6.4). */
function isExecutable({ name, data }: Entry): boolean {
  const start = data.subarray(0, 4).toString("latin1");
  return (
    /\.(exe|dll|so|dylib|node|bat|cmd|ps1|sh)$/i.test(name) ||
    ["\x7fELF", "MZ", "#!", "PK\x03\x04"].some((magic) => start.startsWith(magic)) ||
    ["feedface", "feedfacf", "cefaedfe", "cffaedfe", "cafebabe"].includes(data.subarray(0, 4).toString("hex"))
  );
}

function isSafeName(name: string): boolean {
  return (
    Buffer.byteLength(name) <= MAX_NAME &&
    !/[\\:\0]/.test(name) &&
    name.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

export function toSkillArchive(upload: Buffer): SkillArchive {
  let data = upload;
  if (data[0] === 0x1f && data[1] === 0x8b) {
    try {
      data = gunzipSync(data, { maxOutputLength: MAX_UNPACKED });
    } catch {
      return { ok: false, error: "archive_format" };
    }
  }
  let entries: Entry[] | null;
  if (isTar(data)) entries = readTar(data);
  else if (data.subarray(0, 3).toString("latin1") === "---") entries = [{ name: "SKILL.md", data }];
  else return { ok: false, error: "archive_format" };
  if (!entries) return { ok: false, error: "archive_format" };

  // macOS adds "._name" files to every tar.
  entries = entries.filter(({ name }) => !/(^|\/)(\._|\.DS_Store$|__MACOSX\/)/.test(name));
  // A tar of the folder itself keeps its name as the first part of every path.
  const top = entries[0]?.name.split("/")[0];
  if (top && !entries.some(({ name }) => name === "SKILL.md") && entries.every(({ name }) => name.startsWith(`${top}/`)))
    entries = entries.map((entry) => ({ ...entry, name: entry.name.slice(top.length + 1) }));
  if (!entries.every(({ name }) => isSafeName(name))) return { ok: false, error: "archive_format" };

  const skillMd = entries.find(({ name }) => name === "SKILL.md")?.data.toString("utf8") ?? "";
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd)?.[1] ?? "";
  if (!/^name:\s*\S/m.test(frontmatter) || !/^description:\s*\S/m.test(frontmatter))
    return { ok: false, error: "invalid_skill_md" };
  return { ok: true, tar: writeTar(entries), hasExecutables: entries.some(isExecutable) };
}
