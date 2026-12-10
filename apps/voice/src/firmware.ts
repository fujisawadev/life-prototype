import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 配るファーム。apps/voice/firmware/latest.json と、その横の .bin を置く。
 * ボードごとに1つずつ並べる：
 * [
 *   { "version": "2.6.2", "board": "atoms3r-echo-base", "file": "atoms3r-echo-base-2.6.2.bin" },
 *   { "version": "2.6.2", "board": "esp32-s3-audio-board", "file": "esp32-s3-audio-board-2.6.2.bin" }
 * ]
 * board は本体が OTA で送ってくる board.type と同じ名前にする。
 */
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../firmware");

export type Firmware = { version: string; board: string; file: string };

export function allFirmware(): Firmware[] {
  const p = path.join(DIR, "latest.json");
  if (!existsSync(p)) return [];
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Firmware | Firmware[];
    const list = Array.isArray(raw) ? raw : [raw];
    return list.filter((f) => f.version && f.board && f.file && existsSync(path.join(DIR, f.file)));
  } catch {
    return [];
  }
}

/** そのボード向けに配っている最新のファーム。ボードが分からなければ配らない */
export function latestFirmware(board: string | undefined): Firmware | undefined {
  if (!board) return undefined;
  return allFirmware().find((f) => f.board === board);
}

/** /firmware/<name> で配るファイル。latest.json に書いたものだけ */
export function firmwareFile(name: string): Buffer | undefined {
  const f = allFirmware().find((x) => x.file === name);
  if (!f) return undefined;
  return readFileSync(path.join(DIR, f.file));
}
