import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 配るファーム。apps/voice/firmware/latest.json と、その横の .bin を置く。
 * latest.json：{ "version": "2.6.1", "board": "atoms3r-echo-base", "file": "atoms3r-echo-base-2.6.1.bin" }
 */
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../firmware");

export type Firmware = { version: string; board: string; file: string };

export function latestFirmware(): Firmware | undefined {
  const p = path.join(DIR, "latest.json");
  if (!existsSync(p)) return undefined;
  try {
    const f = JSON.parse(readFileSync(p, "utf8")) as Firmware;
    if (!f.version || !f.file || !existsSync(path.join(DIR, f.file))) return undefined;
    return f;
  } catch {
    return undefined;
  }
}

/** /firmware/<name> で配るファイル。latest.json に書いたものだけ */
export function firmwareFile(name: string): Buffer | undefined {
  const f = latestFirmware();
  if (!f || name !== f.file) return undefined;
  return readFileSync(path.join(DIR, f.file));
}
