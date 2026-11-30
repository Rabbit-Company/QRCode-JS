// src/reader/bit-matrix.ts
class BitMatrix {
  width;
  height;
  data;
  constructor(width, height, data) {
    this.width = width;
    this.height = height;
    this.data = data ?? new Uint8Array(width * height);
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height)
      return false;
    return this.data[y * this.width + x] === 1;
  }
  set(x, y, dark) {
    this.data[y * this.width + x] = dark ? 1 : 0;
  }
  transposed() {
    const result = new BitMatrix(this.height, this.width);
    for (let y = 0;y < this.height; y++)
      for (let x = 0;x < this.width; x++)
        result.set(y, x, this.get(x, y));
    return result;
  }
}

// src/reader/binarize.ts
var BLOCK = 8;
var MIN_DYNAMIC_RANGE = 24;
function luminance(image) {
  const { width, height, data } = image;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || data.length < width * height * 4) {
    throw new RangeError("Image data must contain width * height RGBA pixels.");
  }
  const values = new Uint8Array(width * height);
  for (let i = 0;i < values.length; i++) {
    const offset = i * 4;
    const alpha = data[offset + 3];
    const gray = data[offset] * 77 + data[offset + 1] * 150 + data[offset + 2] * 29 >> 8;
    values[i] = (gray * alpha + 255 * (255 - alpha)) / 255;
  }
  return { width, height, values };
}
function downscale(source, maxSide) {
  const factor = Math.max(source.width, source.height) / maxSide;
  if (factor <= 1)
    return source;
  const width = Math.max(1, Math.floor(source.width / factor));
  const height = Math.max(1, Math.floor(source.height / factor));
  const values = new Uint8Array(width * height);
  for (let y = 0;y < height; y++) {
    for (let x = 0;x < width; x++) {
      const fromX = Math.floor(x * factor);
      const fromY = Math.floor(y * factor);
      const toX = Math.max(fromX + 1, Math.floor((x + 1) * factor));
      const toY = Math.max(fromY + 1, Math.floor((y + 1) * factor));
      let sum = 0;
      for (let sy = fromY;sy < toY; sy++)
        for (let sx = fromX;sx < toX; sx++)
          sum += source.values[sy * source.width + sx];
      values[y * width + x] = sum / ((toX - fromX) * (toY - fromY));
    }
  }
  return { width, height, values };
}
function binarize(image, invert = false) {
  const { width, height, values } = image;
  const columns = Math.ceil(width / BLOCK);
  const rows = Math.ceil(height / BLOCK);
  const averages = new Float32Array(columns * rows);
  for (let row = 0;row < rows; row++) {
    for (let column = 0;column < columns; column++) {
      let min = 255;
      let max = 0;
      let sum = 0;
      let count = 0;
      for (let y = row * BLOCK;y < Math.min(height, (row + 1) * BLOCK); y++) {
        for (let x = column * BLOCK;x < Math.min(width, (column + 1) * BLOCK); x++) {
          const value = values[y * width + x];
          sum += value;
          count++;
          if (value < min)
            min = value;
          if (value > max)
            max = value;
        }
      }
      let average = sum / count;
      if (max - min <= MIN_DYNAMIC_RANGE) {
        average = min / 2;
        if (row > 0 && column > 0) {
          const neighbours = (averages[(row - 1) * columns + column] + 2 * averages[row * columns + column - 1] + averages[(row - 1) * columns + column - 1]) / 4;
          if (min < neighbours)
            average = neighbours;
        }
      }
      averages[row * columns + column] = average;
    }
  }
  const matrix = new BitMatrix(width, height);
  for (let row = 0;row < rows; row++) {
    for (let column = 0;column < columns; column++) {
      const fromColumn = Math.min(Math.max(column, 2), Math.max(columns - 3, 2));
      const fromRow = Math.min(Math.max(row, 2), Math.max(rows - 3, 2));
      let sum = 0;
      let count = 0;
      for (let dy = -2;dy <= 2; dy++) {
        for (let dx = -2;dx <= 2; dx++) {
          const r = fromRow + dy;
          const c = fromColumn + dx;
          if (r < 0 || c < 0 || r >= rows || c >= columns)
            continue;
          sum += averages[r * columns + c];
          count++;
        }
      }
      const threshold = sum / count;
      for (let y = row * BLOCK;y < Math.min(height, (row + 1) * BLOCK); y++) {
        for (let x = column * BLOCK;x < Math.min(width, (column + 1) * BLOCK); x++) {
          const dark = values[y * width + x] <= threshold;
          matrix.set(x, y, dark !== invert);
        }
      }
    }
  }
  return matrix;
}
function upscale(source, factor) {
  const width = source.width * factor;
  const height = source.height * factor;
  const values = new Uint8Array(width * height);
  for (let y = 0;y < height; y++) {
    const sy = Math.min(source.height - 1, Math.max(0, (y + 0.5) / factor - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(source.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0;x < width; x++) {
      const sx = Math.min(source.width - 1, Math.max(0, (x + 0.5) / factor - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(source.width - 1, x0 + 1);
      const fx = sx - x0;
      const top = source.values[y0 * source.width + x0] * (1 - fx) + source.values[y0 * source.width + x1] * fx;
      const bottom = source.values[y1 * source.width + x0] * (1 - fx) + source.values[y1 * source.width + x1] * fx;
      values[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return { width, height, values };
}
function binarizeGlobal(image, invert = false) {
  const histogram = new Array(256).fill(0);
  for (const value of image.values)
    histogram[value]++;
  const total = image.values.length;
  let sum = 0;
  for (let i = 0;i < 256; i++)
    sum += i * histogram[i];
  let background = 0;
  let backgroundSum = 0;
  let best = 0;
  let threshold = 127;
  for (let i = 0;i < 256; i++) {
    background += histogram[i];
    if (background === 0)
      continue;
    const foreground = total - background;
    if (foreground === 0)
      break;
    backgroundSum += i * histogram[i];
    const meanBackground = backgroundSum / background;
    const meanForeground = (sum - backgroundSum) / foreground;
    const between = background * foreground * (meanBackground - meanForeground) ** 2;
    if (between > best)
      [best, threshold] = [between, i];
  }
  const matrix = new BitMatrix(image.width, image.height);
  for (let i = 0;i < image.values.length; i++)
    matrix.data[i] = image.values[i] <= threshold !== invert ? 1 : 0;
  return matrix;
}

// src/constants.ts
var MIN_VERSION = 1;
var MAX_VERSION = 40;
var ECC_ORDER = ["L" /* LOW */, "M" /* MEDIUM */, "Q" /* QUARTILE */, "H" /* HIGH */];
var ECC_FORMAT_BITS = {
  ["L" /* LOW */]: 1,
  ["M" /* MEDIUM */]: 0,
  ["Q" /* QUARTILE */]: 3,
  ["H" /* HIGH */]: 2
};
function eccIndex(level) {
  return ECC_ORDER.indexOf(level);
}
var ECC_CODEWORDS_PER_BLOCK = [
  [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
];
var ECC_BLOCKS = [
  [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
];
var CHAR_COUNT_BITS = {
  numeric: [10, 12, 14],
  alphanumeric: [9, 11, 13],
  byte: [8, 16, 16]
};
var MODE_BITS = {
  numeric: 1,
  alphanumeric: 2,
  byte: 4
};
var ECI_MODE_BITS = 7;
var MAX_ECI = 999999;
var ALPHANUMERIC_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
function rawDataModules(version) {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const alignCount = Math.floor(version / 7) + 2;
    result -= (25 * alignCount - 10) * alignCount - 55;
    if (version >= 7)
      result -= 36;
  }
  return result;
}
function dataCodewords(version, level) {
  const ecc = eccIndex(level);
  return Math.floor(rawDataModules(version) / 8) - (ECC_CODEWORDS_PER_BLOCK[ecc]?.[version] ?? 0) * (ECC_BLOCKS[ecc]?.[version] ?? 0);
}
function alignmentPositions(version) {
  if (version === 1)
    return [];
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = version === 32 ? 26 : Math.ceil((size - 13) / (2 * count - 2)) * 2;
  const positions = [6];
  for (let pos = size - 7;positions.length < count; pos -= step) {
    positions.splice(1, 0, pos);
  }
  return positions;
}
function versionGroup(version) {
  if (version <= 9)
    return 0;
  if (version <= 26)
    return 1;
  return 2;
}

// src/reed-solomon.ts
var PRIMITIVE = 285;
var EXP = new Uint8Array(256);
var LOG = new Uint8Array(256);
{
  let value = 1;
  for (let i = 0;i < 255; i++) {
    EXP[i] = value;
    LOG[value] = i;
    value <<= 1;
    if (value & 256)
      value ^= PRIMITIVE;
  }
}
function multiply(a, b) {
  if (a === 0 || b === 0)
    return 0;
  return EXP[(LOG[a] + LOG[b]) % 255];
}
function generatorPolynomial(degree) {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0;i < degree; i++) {
    for (let j = 0;j < degree; j++) {
      result[j] = multiply(result[j], root);
      if (j + 1 < degree)
        result[j] = result[j] ^ result[j + 1];
    }
    root = multiply(root, 2);
  }
  return result;
}
var generators = new Map;
function generator(degree) {
  let polynomial = generators.get(degree);
  if (polynomial === undefined) {
    polynomial = generatorPolynomial(degree);
    generators.set(degree, polynomial);
  }
  return polynomial;
}
function encode(data, eccLength) {
  const divisor = generator(eccLength);
  const result = new Uint8Array(eccLength);
  for (const byte of data) {
    const factor = byte ^ result[0];
    result.copyWithin(0, 1);
    result[eccLength - 1] = 0;
    for (let i = 0;i < eccLength; i++) {
      result[i] = result[i] ^ multiply(divisor[i], factor);
    }
  }
  return result;
}
function power(exponent) {
  return EXP[(exponent % 255 + 255) % 255];
}
function inverse(value) {
  return EXP[(255 - LOG[value]) % 255];
}
function evaluate(coefficients, x) {
  let result = 0;
  for (let i = coefficients.length - 1;i >= 0; i--)
    result = multiply(result, x) ^ coefficients[i];
  return result;
}
function correct(block, eccLength) {
  const length = block.length;
  const syndromes = [];
  for (let j = 0;j < eccLength; j++) {
    let value = 0;
    for (const codeword of block)
      value = multiply(value, power(j)) ^ codeword;
    syndromes.push(value);
  }
  if (syndromes.every((value) => value === 0))
    return 0;
  let locator = [1];
  let previous = [1];
  let errors = 0;
  let shift = 1;
  let lastDiscrepancy = 1;
  for (let n = 0;n < eccLength; n++) {
    let discrepancy = syndromes[n];
    for (let i = 1;i <= errors; i++)
      discrepancy ^= multiply(locator[i] ?? 0, syndromes[n - i]);
    if (discrepancy === 0) {
      shift++;
      continue;
    }
    const factor = multiply(discrepancy, inverse(lastDiscrepancy));
    const next = locator.slice();
    for (let i = 0;i < previous.length; i++) {
      const index = i + shift;
      next[index] = (next[index] ?? 0) ^ multiply(factor, previous[i]);
    }
    if (2 * errors <= n) {
      previous = locator;
      errors = n + 1 - errors;
      lastDiscrepancy = discrepancy;
      shift = 1;
    } else {
      shift++;
    }
    locator = next;
  }
  while (locator.length > 1 && locator[locator.length - 1] === 0)
    locator.pop();
  if (locator.length - 1 !== errors || 2 * errors > eccLength)
    return -1;
  const positions = [];
  for (let i = 0;i < length; i++) {
    if (evaluate(locator, power(-(length - 1 - i))) === 0)
      positions.push(i);
  }
  if (positions.length !== errors)
    return -1;
  const evaluator = new Array(eccLength).fill(0);
  for (let i = 0;i < eccLength; i++) {
    for (let j = 0;j <= i && j < locator.length; j++)
      evaluator[i] = evaluator[i] ^ multiply(locator[j], syndromes[i - j]);
  }
  const derivative = locator.map((coefficient, index) => index % 2 === 1 ? coefficient : 0).slice(1);
  for (const position of positions) {
    const x = power(length - 1 - position);
    const xInverse = inverse(x);
    const denominator = evaluate(derivative, xInverse);
    if (denominator === 0)
      return -1;
    const magnitude = multiply(x, multiply(evaluate(evaluator, xInverse), inverse(denominator)));
    block[position] = block[position] ^ magnitude;
  }
  return errors;
}

// src/reader/decode.ts
var formatCodes = [];
for (const level of ECC_ORDER) {
  for (let mask = 0;mask < 8; mask++) {
    const data = ECC_FORMAT_BITS[level] << 3 | mask;
    let remainder = data;
    for (let i = 0;i < 10; i++)
      remainder = remainder << 1 ^ (remainder >>> 9) * 1335;
    formatCodes.push({ bits: (data << 10 | remainder) ^ 21522, level, mask });
  }
}
var versionCodes = [];
for (let version = 7;version <= 40; version++) {
  let remainder = version;
  for (let i = 0;i < 12; i++)
    remainder = remainder << 1 ^ (remainder >>> 11) * 7973;
  versionCodes.push({ bits: version << 12 | remainder, version });
}
function hamming(a, b) {
  let value = a ^ b;
  let count = 0;
  while (value) {
    count += value & 1;
    value >>>= 1;
  }
  return count;
}
function closest(codes, reads) {
  let best = null;
  let bestDistance = 4;
  for (const read of reads) {
    for (const code of codes) {
      const distance = hamming(read, code.bits);
      if (distance < bestDistance)
        [best, bestDistance] = [code, distance];
    }
  }
  return best;
}
function readFormat(matrix) {
  const size = matrix.width;
  let first = 0;
  let second = 0;
  const bit = (dark, index) => dark ? 1 << index : 0;
  for (let i = 0;i <= 5; i++)
    first |= bit(matrix.get(8, i), i);
  first |= bit(matrix.get(8, 7), 6) | bit(matrix.get(8, 8), 7) | bit(matrix.get(7, 8), 8);
  for (let i = 9;i < 15; i++)
    first |= bit(matrix.get(14 - i, 8), i);
  for (let i = 0;i < 8; i++)
    second |= bit(matrix.get(size - 1 - i, 8), i);
  for (let i = 8;i < 15; i++)
    second |= bit(matrix.get(8, size - 15 + i), i);
  return closest(formatCodes, [first, second]);
}
function readVersion(matrix) {
  const size = matrix.width;
  if (size < 45)
    return (size - 17) / 4;
  let first = 0;
  let second = 0;
  for (let i = 0;i < 18; i++) {
    const a = size - 11 + i % 3;
    const b = Math.floor(i / 3);
    if (matrix.get(a, b))
      first |= 1 << i;
    if (matrix.get(b, a))
      second |= 1 << i;
  }
  return closest(versionCodes, [first, second])?.version ?? null;
}
function functionModules(version) {
  const size = version * 4 + 17;
  const reserved = new BitMatrix(size, size);
  const fill = (x0, y0, width, height) => {
    for (let y = y0;y < y0 + height; y++)
      for (let x = x0;x < x0 + width; x++)
        if (x >= 0 && y >= 0 && x < size && y < size)
          reserved.set(x, y, true);
  };
  fill(0, 0, 9, 9);
  fill(size - 8, 0, 8, 9);
  fill(0, size - 8, 9, 8);
  fill(6, 0, 1, size);
  fill(0, 6, size, 1);
  const positions = alignmentPositions(version);
  const last = positions.length - 1;
  for (let i = 0;i <= last; i++) {
    for (let j = 0;j <= last; j++) {
      if (i === 0 && j === 0 || i === 0 && j === last || i === last && j === 0)
        continue;
      fill(positions[i] - 2, positions[j] - 2, 5, 5);
    }
  }
  if (version >= 7) {
    fill(size - 11, 0, 3, 6);
    fill(0, size - 11, 6, 3);
  }
  return reserved;
}
function maskAt(pattern, x, y) {
  switch (pattern) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return x * y % 2 + x * y % 3 === 0;
    case 6:
      return (x * y % 2 + x * y % 3) % 2 === 0;
    default:
      return ((x + y) % 2 + x * y % 3) % 2 === 0;
  }
}
function readCodewords(matrix, version, mask) {
  const size = matrix.width;
  const reserved = functionModules(version);
  const codewords = new Uint8Array(Math.floor(rawDataModules(version) / 8));
  let index = 0;
  for (let right = size - 1;right >= 1; right -= 2) {
    if (right === 6)
      right = 5;
    for (let step = 0;step < size; step++) {
      for (let column = 0;column < 2; column++) {
        const x = right - column;
        const upward = (right + 1 & 2) === 0;
        const y = upward ? size - 1 - step : step;
        if (reserved.get(x, y))
          continue;
        if (index < codewords.length * 8 && matrix.get(x, y) !== maskAt(mask, x, y))
          codewords[index >>> 3] |= 1 << 7 - index % 8;
        index++;
      }
    }
  }
  return codewords;
}
function correctBlocks(codewords, version, level) {
  const ecc = eccIndex(level);
  const blockCount = ECC_BLOCKS[ecc][version];
  const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[ecc][version];
  const shortLength = Math.floor(codewords.length / blockCount) - eccPerBlock;
  const longCount = codewords.length % blockCount;
  const lengths = Array.from({ length: blockCount }, (_, i) => shortLength + (i >= blockCount - longCount ? 1 : 0));
  const blocks = lengths.map((length) => new Uint8Array(length + eccPerBlock));
  let index = 0;
  for (let column = 0;column < shortLength + (longCount > 0 ? 1 : 0); column++) {
    blocks.forEach((block, i) => {
      if (column < lengths[i])
        block[column] = codewords[index++];
    });
  }
  for (let column = 0;column < eccPerBlock; column++) {
    blocks.forEach((block, i) => block[lengths[i] + column] = codewords[index++]);
  }
  const data = [];
  for (let i = 0;i < blocks.length; i++) {
    if (correct(blocks[i], eccPerBlock) < 0)
      return null;
    data.push(...blocks[i].subarray(0, lengths[i]));
  }
  return Uint8Array.from(data);
}

class BitReader {
  bytes;
  position = 0;
  constructor(bytes) {
    this.bytes = bytes;
  }
  get remaining() {
    return this.bytes.length * 8 - this.position;
  }
  read(count) {
    if (count > this.remaining)
      throw new RangeError("Not enough data.");
    let value = 0;
    for (let i = 0;i < count; i++, this.position++)
      value = value << 1 | this.bytes[this.position >>> 3] >>> 7 - this.position % 8 & 1;
    return value;
  }
}
var eciCharsets = {
  1: "iso-8859-1",
  3: "iso-8859-1",
  4: "iso-8859-2",
  5: "iso-8859-3",
  6: "iso-8859-4",
  7: "iso-8859-5",
  8: "iso-8859-6",
  9: "iso-8859-7",
  10: "iso-8859-8",
  13: "iso-8859-11",
  15: "iso-8859-13",
  17: "iso-8859-15",
  20: "shift_jis",
  21: "windows-1250",
  22: "windows-1251",
  23: "windows-1252",
  24: "windows-1256",
  25: "utf-16be",
  26: "utf-8",
  28: "big5",
  29: "gb18030",
  30: "euc-kr"
};
function decodeBytes(bytes, charset) {
  const data = Uint8Array.from(bytes);
  if (charset)
    return new TextDecoder(charset).decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("iso-8859-1").decode(data);
  }
}
function decodeSegments(data, version) {
  const reader = new BitReader(data);
  const group = versionGroup(version);
  const parts = [];
  const raw = [];
  let charset = null;
  try {
    while (reader.remaining >= 4) {
      const mode = reader.read(4);
      if (mode === 0)
        break;
      if (mode === 7) {
        const first = reader.read(8);
        const assignment = (first & 128) === 0 ? first : (first & 192) === 128 ? (first & 63) << 8 | reader.read(8) : (first & 31) << 16 | reader.read(16);
        charset = eciCharsets[assignment] ?? null;
        if (charset === null)
          return null;
      } else if (mode === 1) {
        let count = reader.read([10, 12, 14][group]);
        let digits = "";
        for (;count >= 3; count -= 3) {
          const value = reader.read(10);
          if (value > 999)
            return null;
          digits += String(value).padStart(3, "0");
        }
        if (count === 2) {
          const value = reader.read(7);
          if (value > 99)
            return null;
          digits += String(value).padStart(2, "0");
        } else if (count === 1) {
          const value = reader.read(4);
          if (value > 9)
            return null;
          digits += String(value);
        }
        parts.push(digits);
        raw.push(...new TextEncoder().encode(digits));
      } else if (mode === 2) {
        let count = reader.read([9, 11, 13][group]);
        let text = "";
        for (;count >= 2; count -= 2) {
          const value = reader.read(11);
          if (value >= 45 * 45)
            return null;
          text += ALPHANUMERIC_CHARSET[Math.floor(value / 45)] + ALPHANUMERIC_CHARSET[value % 45];
        }
        if (count === 1) {
          const value = reader.read(6);
          if (value >= 45)
            return null;
          text += ALPHANUMERIC_CHARSET[value];
        }
        parts.push(text);
        raw.push(...new TextEncoder().encode(text));
      } else if (mode === 4) {
        const count = reader.read([8, 16, 16][group]);
        const bytes = [];
        for (let i = 0;i < count; i++)
          bytes.push(reader.read(8));
        parts.push(decodeBytes(bytes, charset));
        raw.push(...bytes);
      } else if (mode === 8) {
        const count = reader.read([8, 10, 12][group]);
        const bytes = [];
        for (let i = 0;i < count; i++) {
          const value = reader.read(13);
          const assembled = Math.floor(value / 192) * 256 + value % 192;
          const code = assembled + (assembled < 7936 ? 33088 : 49472);
          bytes.push(code >> 8, code & 255);
        }
        parts.push(new TextDecoder("shift_jis").decode(Uint8Array.from(bytes)));
        raw.push(...bytes);
      } else if (mode === 3) {
        reader.read(16);
      } else if (mode === 5) {
        continue;
      } else if (mode === 9) {
        reader.read(8);
      } else {
        return null;
      }
    }
  } catch {
    return null;
  }
  return { text: parts.join(""), bytes: Uint8Array.from(raw) };
}
function decodeMatrix(matrix) {
  const size = matrix.width;
  if (size < 21 || size > 177 || (size - 17) % 4 !== 0)
    return null;
  const version = readVersion(matrix);
  if (version === null)
    return null;
  if (version * 4 + 17 !== size)
    return { resize: version * 4 + 17 };
  const format = readFormat(matrix);
  if (!format)
    return null;
  const data = correctBlocks(readCodewords(matrix, version, format.mask), version, format.level);
  if (!data)
    return null;
  const decoded = decodeSegments(data, version);
  if (!decoded)
    return null;
  return { symbol: { ...decoded, version, errorCorrectionLevel: format.level, mask: format.mask } };
}

// src/reader/geometry.ts
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function perspective(from, to) {
  const rows = [];
  for (let i = 0;i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let column = 0;column < 8; column++) {
    let pivot = column;
    for (let row = column + 1;row < 8; row++)
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column]))
        pivot = row;
    if (Math.abs(rows[pivot][column]) < 0.000000000001)
      return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    for (let row = 0;row < 8; row++) {
      if (row === column)
        continue;
      const factor = rows[row][column] / rows[column][column];
      for (let k = column;k < 9; k++)
        rows[row][k] -= factor * rows[column][k];
    }
  }
  const h = rows.map((row, index) => row[8] / row[index]);
  return (x, y) => {
    const denominator = h[6] * x + h[7] * y + 1;
    return { x: (h[0] * x + h[1] * y + h[2]) / denominator, y: (h[3] * x + h[4] * y + h[5]) / denominator };
  };
}

// src/reader/detect.ts
function sample(matrix, transform, dimension) {
  const grid = new BitMatrix(dimension, dimension);
  for (let y = 0;y < dimension; y++) {
    for (let x = 0;x < dimension; x++) {
      const point = transform(x + 0.5, y + 0.5);
      grid.set(x, y, matrix.get(Math.floor(point.x), Math.floor(point.y)));
    }
  }
  return grid;
}
function findAlignment(matrix, estimate, axisX, axisY, moduleSize) {
  const template = (center) => {
    let score = 0;
    for (let j = -2;j <= 2; j++) {
      for (let i = -2;i <= 2; i++) {
        const dark = Math.max(Math.abs(i), Math.abs(j)) !== 1;
        const x = Math.floor(center.x + i * axisX.x + j * axisY.x);
        const y = Math.floor(center.y + i * axisX.y + j * axisY.y);
        if (matrix.get(x, y) === dark)
          score++;
      }
    }
    return score;
  };
  const step = Math.max(1, moduleSize / 4);
  for (const allowance of [4, 8, 16]) {
    const radius = allowance * moduleSize;
    let best = null;
    let bestScore = 0;
    let bestDistance = Infinity;
    for (let dy = -radius;dy <= radius; dy += step) {
      for (let dx = -radius;dx <= radius; dx += step) {
        const candidate = { x: estimate.x + dx, y: estimate.y + dy };
        const score = template(candidate);
        const away = Math.hypot(dx, dy);
        if (score > bestScore || score === bestScore && away < bestDistance)
          [best, bestScore, bestDistance] = [candidate, score, away];
      }
    }
    if (best && bestScore >= 23)
      return best;
  }
  return null;
}
function attempt(matrix, triple, dimension) {
  const { topLeft, topRight, bottomLeft } = triple;
  const between = dimension - 7;
  const axisX = { x: (topRight.x - topLeft.x) / between, y: (topRight.y - topLeft.y) / between };
  const axisY = { x: (bottomLeft.x - topLeft.x) / between, y: (bottomLeft.y - topLeft.y) / between };
  const bottomRight = { x: topRight.x - topLeft.x + bottomLeft.x, y: topRight.y - topLeft.y + bottomLeft.y };
  const moduleSize = (Math.hypot(axisX.x, axisX.y) + Math.hypot(axisY.x, axisY.y)) / 2;
  const corners = [];
  if (dimension > 21) {
    const correction = 1 - 3 / between;
    const estimate = { x: topLeft.x + correction * (bottomRight.x - topLeft.x), y: topLeft.y + correction * (bottomRight.y - topLeft.y) };
    const alignment = findAlignment(matrix, estimate, axisX, axisY, moduleSize);
    if (alignment)
      corners.push([topLeft, topRight, alignment, bottomLeft]);
  }
  corners.push([topLeft, topRight, bottomRight, bottomLeft]);
  for (const [index, target] of corners.entries()) {
    const fourth = index === 0 && corners.length === 2 ? dimension - 6.5 : dimension - 3.5;
    const transform = perspective([
      { x: 3.5, y: 3.5 },
      { x: dimension - 3.5, y: 3.5 },
      { x: fourth, y: fourth },
      { x: 3.5, y: dimension - 3.5 }
    ], target);
    if (!transform)
      continue;
    const grid = sample(matrix, transform, dimension);
    for (const candidate of [grid, grid.transposed()]) {
      const result = decodeMatrix(candidate);
      if (result && "symbol" in result)
        return result.symbol;
      if (result && "resize" in result)
        return result.resize;
    }
  }
  return null;
}
function detect(matrix, triple) {
  const moduleSize = (triple.topLeft.moduleSize + triple.topRight.moduleSize + triple.bottomLeft.moduleSize) / 3;
  const estimate = (distance(triple.topLeft, triple.topRight) + distance(triple.topLeft, triple.bottomLeft)) / 2 / moduleSize + 7;
  const nearest = Math.round((estimate - 17) / 4);
  const tried = new Set;
  for (const version of [nearest, nearest + 1, nearest - 1, nearest + 2, nearest - 2]) {
    if (version < 1 || version > 40)
      continue;
    let dimension = version * 4 + 17;
    for (let pass = 0;pass < 2 && !tried.has(dimension); pass++) {
      tried.add(dimension);
      const result = attempt(matrix, triple, dimension);
      if (result === null)
        break;
      if (typeof result !== "number")
        return result;
      dimension = result;
    }
  }
  return null;
}

// src/reader/finder.ts
function isFinderRatio(counts) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total < 7 || counts.some((count) => count === 0))
    return false;
  const module = total / 7;
  const variance = module / 2;
  return Math.abs(module - counts[0]) < variance && Math.abs(module - counts[1]) < variance && Math.abs(3 * module - counts[2]) < 3 * variance && Math.abs(module - counts[3]) < variance && Math.abs(module - counts[4]) < variance;
}
function centerFromEnd(counts, end) {
  return end - counts[4] - counts[3] - counts[2] / 2;
}
function runs(matrix, cx, cy, dx, dy, limit) {
  if (!matrix.get(cx, cy))
    return null;
  const inside = (x, y) => x >= 0 && y >= 0 && x < matrix.width && y < matrix.height;
  const counts = [0, 0, 0, 0, 0];
  let backward = 0;
  let forward = 0;
  let x = cx;
  let y = cy;
  while (inside(x, y) && matrix.get(x, y))
    [backward, x, y] = [backward + 1, x - dx, y - dy];
  while (inside(x, y) && !matrix.get(x, y) && counts[1] <= limit)
    [counts[1], x, y] = [counts[1] + 1, x - dx, y - dy];
  if (!inside(x, y) || counts[1] > limit)
    return null;
  while (inside(x, y) && matrix.get(x, y) && counts[0] <= limit)
    [counts[0], x, y] = [counts[0] + 1, x - dx, y - dy];
  if (counts[0] > limit)
    return null;
  x = cx + dx;
  y = cy + dy;
  while (inside(x, y) && matrix.get(x, y))
    [forward, x, y] = [forward + 1, x + dx, y + dy];
  while (inside(x, y) && !matrix.get(x, y) && counts[3] <= limit)
    [counts[3], x, y] = [counts[3] + 1, x + dx, y + dy];
  if (!inside(x, y) || counts[3] > limit)
    return null;
  while (inside(x, y) && matrix.get(x, y) && counts[4] <= limit)
    [counts[4], x, y] = [counts[4] + 1, x + dx, y + dy];
  if (counts[4] > limit)
    return null;
  counts[2] = backward + forward;
  return { counts, offset: (forward - backward + 1) / 2 + 0.5 };
}
function crossCheck(matrix, x, y, dx, dy, middle, total) {
  const result = runs(matrix, Math.floor(x), Math.floor(y), dx, dy, middle * 2);
  if (!result || !isFinderRatio(result.counts))
    return null;
  const sum = result.counts.reduce((a, b) => a + b, 0);
  const expected = dx !== 0 && dy !== 0 ? total * Math.SQRT2 : total;
  if (Math.abs(sum - expected) * 5 >= 2 * expected && Math.abs(sum - total) * 5 >= 2 * total)
    return null;
  return result.offset;
}
function findFinderPatterns(matrix) {
  const found = [];
  const step = Math.max(1, Math.floor(matrix.height / 600));
  const consider = (counts, row, end) => {
    const total = counts.reduce((a, b) => a + b, 0);
    const centerX = centerFromEnd(counts, end);
    const vertical = crossCheck(matrix, centerX, row, 0, 1, counts[2], total);
    if (vertical === null)
      return;
    const centerY = row + vertical;
    const horizontal = crossCheck(matrix, centerX, centerY, 1, 0, counts[2], total);
    if (horizontal === null)
      return;
    const refinedX = Math.floor(centerX) + horizontal;
    const moduleSize = total / 7;
    const existing = found.find((pattern) => Math.abs(pattern.y - centerY) <= moduleSize && Math.abs(pattern.x - refinedX) <= moduleSize && Math.abs(moduleSize - pattern.moduleSize) <= Math.max(1, pattern.moduleSize));
    if (existing) {
      const weight = existing.count + 1;
      existing.x = (existing.x * existing.count + refinedX) / weight;
      existing.y = (existing.y * existing.count + centerY) / weight;
      existing.moduleSize = (existing.moduleSize * existing.count + moduleSize) / weight;
      existing.count = weight;
    } else {
      found.push({ x: refinedX, y: centerY, moduleSize, count: 1 });
    }
  };
  for (let y = 0;y < matrix.height; y += step) {
    const counts = [0, 0, 0, 0, 0];
    let state = 0;
    for (let x = 0;x < matrix.width; x++) {
      const dark = matrix.get(x, y);
      if (dark) {
        if (state % 2 === 1)
          state++;
        counts[state]++;
        continue;
      }
      if (state % 2 === 1) {
        counts[state]++;
        continue;
      }
      if (state === 4) {
        if (isFinderRatio(counts))
          consider(counts, y, x);
        counts.splice(0, 2);
        counts.push(1, 0);
        state = 3;
      } else {
        counts[++state]++;
      }
    }
    if (state === 4 && isFinderRatio(counts))
      consider(counts, y, matrix.width);
  }
  return found;
}
function cross(origin, a, b) {
  return (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
}
function order(a, b, c) {
  const ab = distance(a, b);
  const bc = distance(b, c);
  const ac = distance(a, c);
  const [topLeft, first, second] = bc >= ab && bc >= ac ? [a, b, c] : ac >= ab && ac >= bc ? [b, a, c] : [c, a, b];
  return cross(topLeft, first, second) > 0 ? { topLeft, topRight: first, bottomLeft: second } : { topLeft, topRight: second, bottomLeft: first };
}
function finderTriples(patterns, limit = 12) {
  const candidates = [...patterns].sort((a, b) => b.count - a.count).slice(0, limit);
  const scored = [];
  for (let i = 0;i < candidates.length; i++) {
    for (let j = i + 1;j < candidates.length; j++) {
      for (let k = j + 1;k < candidates.length; k++) {
        const triple = order(candidates[i], candidates[j], candidates[k]);
        const sizes = [triple.topLeft.moduleSize, triple.topRight.moduleSize, triple.bottomLeft.moduleSize];
        const sizeRatio = Math.max(...sizes) / Math.min(...sizes);
        if (sizeRatio > 1.6)
          continue;
        const top = distance(triple.topLeft, triple.topRight);
        const left = distance(triple.topLeft, triple.bottomLeft);
        const diagonal = distance(triple.topRight, triple.bottomLeft);
        const module = sizes.reduce((a, b) => a + b, 0) / 3;
        if (Math.min(top, left) < 7 * module)
          continue;
        const sideRatio = Math.max(top, left) / Math.min(top, left);
        const rightAngle = Math.abs(diagonal - Math.hypot(top, left)) / diagonal;
        if (sideRatio > 2 || rightAngle > 0.25)
          continue;
        scored.push({
          triple,
          score: (sideRatio - 1) * 2 + rightAngle * 4 + (sizeRatio - 1) - Math.min(1, (triple.topLeft.count + triple.topRight.count + triple.bottomLeft.count) / 30) * 0.2
        });
      }
    }
  }
  return scored.sort((a, b) => a.score - b.score).map((entry) => entry.triple);
}

// src/reader.ts
var MAX_TRIPLES = 6;
function readQRCode(image) {
  const full = luminance(image);
  const longest = Math.max(full.width, full.height);
  const sizes = longest > 1600 ? [() => downscale(full, 1200), () => full] : longest < 600 ? [() => full, () => upscale(full, 2)] : [() => full];
  for (const size of sizes) {
    const source = size();
    for (const threshold of [binarize, binarizeGlobal]) {
      for (const invert of [false, true]) {
        const matrix = threshold(source, invert);
        const triples = finderTriples(findFinderPatterns(matrix)).slice(0, MAX_TRIPLES);
        for (const triple of triples) {
          const symbol = detect(matrix, triple);
          if (symbol)
            return symbol;
        }
      }
    }
  }
  return null;
}
export {
  readQRCode
};
