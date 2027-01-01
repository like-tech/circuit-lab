/*
 * Multisim .ms14/.ms13/.ms12 container decoder.
 * The PKWARE DCL "implode" decompressor is a TypeScript port of Mark Adler's
 * blast.c, distributed under the zlib license:
 *   Copyright (C) 2003 Mark Adler
 * This file is a derivative work and remains under the zlib license.
 */

const MAX_BITS = 13;
const LITERAL_CODE = [
  11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8, 9, 7, 6, 7, 8, 7, 6, 55,
  8, 23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5, 7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11,
  8, 11, 9, 12, 8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27, 44, 253, 253,
  253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45, 44, 173,
];
const LENGTH_CODE = [2, 35, 36, 53, 38, 23];
const DISTANCE_CODE = [2, 20, 53, 230, 247, 151, 248];
const LENGTH_BASE = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];

interface HuffmanTable {
  count: number[];
  symbol: number[];
}

function buildTable(representation: number[]): HuffmanTable {
  const lengths: number[] = [];
  for (const byte of representation) {
    const repeat = (byte >> 4) + 1;
    const length = byte & 15;
    for (let index = 0; index < repeat; index += 1) lengths.push(length);
  }
  const count = new Array<number>(MAX_BITS + 1).fill(0);
  for (const length of lengths) count[length] += 1;
  const offsets = new Array<number>(MAX_BITS + 2).fill(0);
  for (let length = 1; length < MAX_BITS; length += 1) offsets[length + 1] = offsets[length] + count[length];
  const symbol = new Array<number>(lengths.length).fill(0);
  lengths.forEach((length, value) => {
    if (length) symbol[offsets[length]++] = value;
  });
  return { count, symbol };
}

const literalTable = buildTable(LITERAL_CODE);
const lengthTable = buildTable(LENGTH_CODE);
const distanceTable = buildTable(DISTANCE_CODE);

function explode(source: Uint8Array, outputSize: number): Uint8Array {
  let position = 0;
  let bitBuffer = 0;
  let bitCount = 0;
  let next = 0;
  const output = new Uint8Array(outputSize);

  const needByte = (): number => {
    if (position >= source.length) throw new Error('压缩数据提前结束');
    return source[position++];
  };

  const readBits = (count: number): number => {
    let value = bitBuffer;
    while (bitCount < count) {
      value |= needByte() << bitCount;
      bitCount += 8;
    }
    bitBuffer = value >> count;
    bitCount -= count;
    return value & ((1 << count) - 1);
  };

  const decode = (table: HuffmanTable): number => {
    let buffer = bitBuffer;
    let left = bitCount;
    let code = 0;
    let first = 0;
    let index = 0;
    let length = 1;
    let tableIndex = 1;

    for (;;) {
      while (left--) {
        code |= (buffer & 1) ^ 1;
        buffer >>= 1;
        const count = table.count[tableIndex++] ?? 0;
        if (code < first + count) {
          bitBuffer = buffer;
          bitCount = (bitCount - length) & 7;
          return table.symbol[index + (code - first)];
        }
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
        length += 1;
      }
      left = MAX_BITS + 1 - length;
      if (left === 0) break;
      buffer = needByte();
      if (left > 8) left = 8;
    }
    throw new Error('压缩数据损坏');
  };

  const literal = readBits(8);
  const dictionary = readBits(8);
  if (literal > 1 || dictionary < 4 || dictionary > 6) throw new Error('不是 PKWARE 压缩数据');

  for (;;) {
    if (readBits(1)) {
      const symbol = decode(lengthTable);
      let length = LENGTH_BASE[symbol] + readBits(LENGTH_EXTRA[symbol]);
      if (length === 519) break;
      const shift = length === 2 ? 2 : dictionary;
      const distance = ((decode(distanceTable) << shift) + readBits(shift)) + 1;
      if (distance > next) throw new Error('压缩数据损坏（距离）');
      if (next + length > outputSize) throw new Error('压缩数据超过头信息声明的长度');
      while (length--) {
        output[next] = output[next - distance];
        next += 1;
      }
    } else {
      if (next >= outputSize) throw new Error('压缩数据超过头信息声明的长度');
      output[next++] = literal ? decode(literalTable) : readBits(8);
    }
  }

  if (next !== outputSize) {
    throw new Error(`压缩块解出 ${next} 字节，头信息声明为 ${outputSize} 字节。`);
  }
  return output;
}

export function decodeMs14(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 40));
  let position: number;

  if (head.startsWith('MSMCompressedElectronicsWorkbenchXML')) position = 36;
  else if (head.startsWith('CompressedElectronicsWorkbenchXML')) position = 33;
  else if (head.startsWith('<?xml')) return new TextDecoder('latin1').decode(bytes);
  else throw new Error('不是 Multisim .ms14/.ms13/.ms12 文件。');

  if (bytes.length < position + 16) throw new Error('Multisim 文件不完整。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = view.getUint32(position, true);
  position += 8;
  if (!total || total > 512 * 1024 * 1024) throw new Error('Multisim 文件头无效。');

  const output = new Uint8Array(total);
  let written = 0;
  while (position < bytes.length && written < total) {
    if (position + 8 > bytes.length) throw new Error('Multisim 文件不完整。');
    const uncompressedSize = view.getUint32(position, true);
    const compressedSize = view.getUint32(position + 4, true);
    position += 8;
    if (position + compressedSize > bytes.length) throw new Error('Multisim 文件不完整。');
    if (written + uncompressedSize > total) throw new Error('Multisim 文件头无效。');
    const block = explode(bytes.subarray(position, position + compressedSize), uncompressedSize);
    output.set(block, written);
    written += block.length;
    position += compressedSize;
  }
  if (written !== total) throw new Error('Multisim 文件不完整。');
  return new TextDecoder('latin1').decode(output);
}
