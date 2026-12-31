// One file with many in it: a zip that only stores (nothing is pressed smaller), written by us. Names are UTF-8. Whole in memory, so it has a most.
import zlib from 'node:zlib';
import { Refusal } from './util.ts';

export const MOST_ZIP = 1024 ** 3;
export type InZip = { name: string; bytes: Buffer };
/** two of one name: the second gets a number, so that no file is lost when it is opened */
export function namesApart(files: InZip[]): InZip[] {
  const seen = new Set<string>();
  return files.map((f) => {
    const dot = f.name.lastIndexOf('.'), base = dot > 0 ? f.name.slice(0, dot) : f.name, ext = dot > 0 ? f.name.slice(dot) : '';
    let name = f.name; for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base}-${n}${ext}`;
    seen.add(name.toLowerCase());
    return { ...f, name };
  });
}
export function zipOf(asked: InZip[], at = new Date()): Buffer {
  const files = namesApart(asked), sum = files.reduce((n, f) => n + f.bytes.length, 0);
  if (sum > MOST_ZIP || files.length > 5000) throw new Refusal('ไฟล์รวมกันใหญ่เกิน 1 GB ดาวน์โหลดทีละไฟล์แทน', 413);
  const local = new Date(at.getTime() + 7 * 3_600_000); // the time of Thailand, as on the pages
  const time = (local.getUTCHours() << 11) | (local.getUTCMinutes() << 5) | (local.getUTCSeconds() >> 1), day = ((local.getUTCFullYear() - 1980) << 9) | ((local.getUTCMonth() + 1) << 5) | local.getUTCDate();
  const parts: Buffer[] = [], list: Buffer[] = []; let offset = 0;
  for (const { name, bytes } of files) {
    const said = Buffer.from(name.replace(/[\\/]/g, '-'), 'utf8'), crc = zlib.crc32(bytes), common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(0, 4); common.writeUInt16LE(time, 6); common.writeUInt16LE(day, 8);
    common.writeUInt32LE(crc, 10); common.writeUInt32LE(bytes.length, 14); common.writeUInt32LE(bytes.length, 18); common.writeUInt16LE(said.length, 22);
    const head = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, said]), entry = Buffer.alloc(14);
    entry.writeUInt32LE(offset, 10);
    list.push(Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), common, entry, said]));
    parts.push(head, bytes); offset += head.length + bytes.length;
  }
  const middle = Buffer.concat(list), end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4); end.writeUInt16LE(files.length, 6); end.writeUInt32LE(middle.length, 8); end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, middle, Buffer.from('PK\x05\x06', 'latin1'), end]);
}
