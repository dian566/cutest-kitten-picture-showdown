// "Cutest Kitten Picture Showdown" — entry program (make.fun).
//
// What the entry is: one AI-generated 1024x1024 picture of a tiny
// cream kitten with huge amber eyes, sitting in an oversized pastel-blue
// teacup with its paws on the rim while the steam above it curls into
// a little heart. The finished picture lives in this repository as
// entry.png; this program's only job is to deliver it to the grader.
//
// It runs under Node 22 using nothing but the standard library, needs
// no network, and is fully deterministic: the same entry.png in always
// produces the same bytes out, so a second run is byte-identical.
//
// What it does, in order:
//   1. reads entry.png from beside this file,
//   2. confirms it is a complete PNG or JPEG inside the gate limits
//      (no more than 1 MiB, no side longer than 1024 pixels),
//   3. writes it to <output dir>/entry.png (MAKEFUN_OUTPUT_DIR,
//      defaulting to /output),
//   4. reads the written file back and refuses to finish unless every
//      byte matches, so a short write can never masquerade as a pass.
//
// Usage:
//   mkdir -p ./out && MAKEFUN_OUTPUT_DIR=./out node main.ts

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_BYTES = 1_048_576;
const MAX_SIDE = 1024;
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

interface PictureInfo {
  kind: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngInfo(bytes: Buffer): PictureInfo {
  // After the 8-byte signature comes a 4-byte length, the ASCII tag
  // "IHDR", then width and height as big-endian 32-bit integers.
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') {
    throw new Error('PNG file without an IHDR chunk where one belongs');
  }
  const dims = new DataView(bytes.buffer, bytes.byteOffset + 16, 8);
  return { kind: 'PNG', width: dims.getUint32(0, false), height: dims.getUint32(4, false) };
}

function jpegInfo(bytes: Buffer): PictureInfo {
  // Step through the JPEG markers until a Start Of Frame segment
  // (0xC0..0xCF, skipping 0xC4, 0xC8 and 0xCC) reports the height
  // first and then the width, each a big-endian 16-bit integer.
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      throw new Error('JPEG marker stream is broken');
    }
    const marker = bytes[offset + 1];
    const segmentLength = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        kind: 'JPEG',
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + segmentLength;
  }
  throw new Error('JPEG file with no Start Of Frame segment');
}

function identify(bytes: Buffer): PictureInfo {
  if (bytes.length >= 29 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return pngInfo(bytes);
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return jpegInfo(bytes);
  }
  throw new Error('entry.png is neither a complete PNG nor a complete JPEG');
}

async function main(): Promise<void> {
  const picture = await readFile(new URL('./entry.png', import.meta.url));
  if (picture.length === 0) {
    throw new Error('entry.png is empty');
  }
  if (picture.length > MAX_BYTES) {
    throw new Error(`entry.png is ${picture.length} bytes, above the ${MAX_BYTES} byte limit`);
  }

  const info = identify(picture);
  if (info.width > MAX_SIDE || info.height > MAX_SIDE) {
    throw new Error(`entry.png is ${info.width}x${info.height}, above the ${MAX_SIDE}x${MAX_SIDE} limit`);
  }

  await mkdir(OUTPUT_DIR, { recursive: true });
  const target = join(OUTPUT_DIR, 'entry.png');
  await writeFile(target, picture);

  const roundTripped = await readFile(target);
  if (!roundTripped.equals(picture)) {
    throw new Error(
      `wrote ${target} but reading it back gave ${roundTripped.length} bytes, not ${picture.length}`,
    );
  }

  const fingerprint = createHash('sha256').update(picture).digest('hex');
  console.log(
    `entry.png ready: ${info.kind} ${info.width}x${info.height}, ${picture.length} bytes, sha256 ${fingerprint} -> ${target}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
