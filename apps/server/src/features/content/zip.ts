import { closeSync, createReadStream, createWriteStream, fstatSync, openSync, readSync } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createDeflateRaw, createInflateRaw, inflateRawSync } from 'node:zlib';
import { invalid } from '../../errors.ts';

const MAX32 = 0xffffffff;
const damaged = () => invalid('The ZIP file is damaged or not supported');

// ---------- writing ----------
export type ZipInput = { name: string; data: string } | { name: string; path: string };

/** Streams an archive without a size limit; a single entry must be smaller than 4 GB. */
export async function* writeZip(inputs: Iterable<ZipInput> | AsyncIterable<ZipInput>): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [];
  const at = new Date();
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  let offset = 0;
  for await (const input of inputs) {
    const name = Buffer.from(input.name);
    const start = offset;
    // Fields that the local and the central header share. Sizes follow behind the data (flag 8), names are UTF-8 (flag 0x800).
    const common = Buffer.alloc(26);
    common.writeUInt16LE(45, 0);
    common.writeUInt16LE(0x808, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name]);
    offset += local.length;
    yield local;

    let crc = 0;
    let size = 0;
    let compressed = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        done(null, chunk);
      },
    });
    const packed = createDeflateRaw({ level: 'path' in input ? 1 : 6 });
    const finished = pipeline('path' in input ? createReadStream(input.path) : Readable.from([Buffer.from(input.data)]), count, packed);
    finished.catch(() => {}); // the loop below throws the same error
    for await (const chunk of packed as AsyncIterable<Buffer>) {
      compressed += chunk.length;
      offset += chunk.length;
      yield chunk;
    }
    await finished;
    if (size > MAX32 || compressed > MAX32) throw new Error(`${input.name} is too large for a ZIP file`);
    common.writeUInt32LE(crc, 10);
    common.writeUInt32LE(compressed, 14);
    common.writeUInt32LE(size, 18);
    const descriptor = Buffer.concat([Buffer.from('PK\x07\x08'), common.subarray(10, 22)]);
    offset += descriptor.length;
    yield descriptor;

    const far = start >= MAX32;
    const extra = Buffer.alloc(far ? 12 : 0);
    if (far) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(8, 2);
      extra.writeBigUInt64LE(BigInt(start), 4);
    }
    const rest = Buffer.alloc(14); // comment, disk and attributes stay 0
    rest.writeUInt32LE(far ? MAX32 : start, 10);
    common.writeUInt16LE(extra.length, 24);
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([45, 0]), common, rest, name, extra]));
  }

  const central = Buffer.concat(directory);
  yield central;
  if (directory.length >= 0xffff || offset + central.length >= MAX32) {
    const big = Buffer.alloc(76);
    big.write('PK\x06\x06', 0, 'latin1');
    big.writeBigUInt64LE(44n, 4);
    big.writeUInt16LE(45, 12);
    big.writeUInt16LE(45, 14);
    big.writeBigUInt64LE(BigInt(directory.length), 24);
    big.writeBigUInt64LE(BigInt(directory.length), 32);
    big.writeBigUInt64LE(BigInt(central.length), 40);
    big.writeBigUInt64LE(BigInt(offset), 48);
    big.write('PK\x06\x07', 56, 'latin1');
    big.writeBigUInt64LE(BigInt(offset + central.length), 64);
    big.writeUInt32LE(1, 72);
    yield big;
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(Math.min(directory.length, 0xffff), 8);
  end.writeUInt16LE(Math.min(directory.length, 0xffff), 10);
  end.writeUInt32LE(Math.min(central.length, MAX32), 12);
  end.writeUInt32LE(Math.min(offset, MAX32), 16);
  yield end;
}

// ---------- reading ----------
/** `name` comes from the archive: never use it as a path. */
export interface ZipEntry { name: string; size: number; compressed: number; crc: number; method: number; encrypted: boolean; offset: number }

export class ZipReader {
  readonly entries: ZipEntry[] = [];
  readonly #source: Buffer | string;
  readonly #fd: number | null;
  readonly #size: number;

  /** From memory or from a path; a path needs close(). */
  constructor(source: Buffer | string, maxEntries: number) {
    this.#source = source;
    this.#fd = typeof source === 'string' ? openSync(source, 'r') : null;
    this.#size = typeof source === 'string' ? fstatSync(this.#fd!).size : source.length;
    try {
      this.#readDirectory(maxEntries);
    } catch (error) {
      this.close();
      throw error instanceof RangeError ? damaged() : error;
    }
  }
  close(): void {
    if (this.#fd !== null) closeSync(this.#fd);
  }

  #bytes(offset: number, length: number): Buffer {
    if (!Number.isSafeInteger(offset) || offset < 0 || length < 0 || offset + length > this.#size) throw damaged();
    if (typeof this.#source !== 'string') return this.#source.subarray(offset, offset + length);
    const buffer = Buffer.alloc(length);
    for (let done = 0; done < length; ) {
      const n = readSync(this.#fd!, buffer, done, length - done, offset + done);
      if (n === 0) throw damaged();
      done += n;
    }
    return buffer;
  }

  #readDirectory(maxEntries: number): void {
    const tailStart = Math.max(0, this.#size - 65_557); // the end record may be followed by a comment
    const tail = this.#bytes(tailStart, this.#size - tailStart);
    const at = tail.lastIndexOf('PK\x05\x06');
    if (at < 0) throw damaged();
    let count = tail.readUInt16LE(at + 10);
    let length = tail.readUInt32LE(at + 12);
    let offset = tail.readUInt32LE(at + 16);
    if ((count === 0xffff || length === MAX32 || offset === MAX32) && at >= 20 && tail.toString('latin1', at - 20, at - 16) === 'PK\x06\x07') {
      const big = this.#bytes(Number(tail.readBigUInt64LE(at - 12)), 56);
      count = Number(big.readBigUInt64LE(32));
      length = Number(big.readBigUInt64LE(40));
      offset = Number(big.readBigUInt64LE(48));
    }
    if (count > maxEntries) throw invalid(`The ZIP file has more than ${maxEntries} entries`);
    if (length > maxEntries * 1000) throw damaged();
    const directory = this.#bytes(offset, length);
    for (let p = 0; this.entries.length < count; ) {
      if (directory.toString('latin1', p, p + 4) !== 'PK\x01\x02') throw damaged();
      const flags = directory.readUInt16LE(p + 8);
      const nameEnd = p + 46 + directory.readUInt16LE(p + 28);
      const extraEnd = nameEnd + directory.readUInt16LE(p + 30);
      if (extraEnd > directory.length) throw damaged();
      const entry: ZipEntry = {
        name: decode(directory.subarray(p + 46, nameEnd), 'latin1'), method: directory.readUInt16LE(p + 10), encrypted: (flags & 1) === 1,
        crc: directory.readUInt32LE(p + 16), compressed: directory.readUInt32LE(p + 20), size: directory.readUInt32LE(p + 24), offset: directory.readUInt32LE(p + 42),
      };
      for (let x = nameEnd; x + 4 <= extraEnd; x += 4 + directory.readUInt16LE(x + 2)) {
        if (directory.readUInt16LE(x) !== 1) continue;
        let field = x + 4;
        for (const key of ['size', 'compressed', 'offset'] as const) {
          if (entry[key] !== MAX32) continue;
          entry[key] = Number(directory.readBigUInt64LE(field));
          field += 8;
        }
      }
      this.entries.push(entry);
      p = extraEnd + directory.readUInt16LE(p + 32);
    }
  }

  #start(entry: ZipEntry): number {
    if (entry.encrypted) throw invalid('Encrypted ZIP files are not supported');
    if (entry.method !== 0 && entry.method !== 8) throw damaged();
    const header = this.#bytes(entry.offset, 30);
    if (header.toString('latin1', 0, 4) !== 'PK\x03\x04') throw damaged();
    return entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  }

  /** The sizes in the archive can lie, so `max` also limits what is really unpacked. */
  read(entry: ZipEntry, max: number): Buffer {
    const start = this.#start(entry);
    if (entry.size > max) throw invalid('A file in the ZIP file is too large');
    const raw = this.#bytes(start, entry.compressed);
    let data: Buffer;
    try {
      data = entry.method === 0 ? raw : entry.size === 0 ? Buffer.alloc(0) : inflateRawSync(raw, { maxOutputLength: entry.size });
    } catch {
      throw damaged();
    }
    if (data.length !== entry.size || crc32(data) !== entry.crc) throw damaged();
    return data;
  }

  /** For large files. Needs an archive opened from a path. */
  async extract(entry: ZipEntry, target: string): Promise<void> {
    const start = this.#start(entry);
    if (start + entry.compressed > this.#size) throw damaged();
    let crc = 0;
    let size = 0;
    const check = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        done(size > entry.size ? damaged() : null, chunk);
      },
      flush: (done) => done(size !== entry.size || crc !== entry.crc ? damaged() : null),
    });
    const source = entry.compressed ? createReadStream(this.#source as string, { start, end: start + entry.compressed - 1 }) : Readable.from([]);
    if (entry.method === 0) await pipeline(source, check, createWriteStream(target, { flags: 'wx' }));
    else await pipeline(source, createInflateRaw(), check, createWriteStream(target, { flags: 'wx' }));
  }
}

/** UTF-8 if it is valid, otherwise what older programs write. */
export function decode(bytes: Buffer, fallback: 'latin1' | 'windows-1252' = 'windows-1252'): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(fallback).decode(bytes);
  }
}
