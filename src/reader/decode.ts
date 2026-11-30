import {
	ALPHANUMERIC_CHARSET,
	ECC_BLOCKS,
	ECC_CODEWORDS_PER_BLOCK,
	ECC_FORMAT_BITS,
	ECC_ORDER,
	alignmentPositions,
	eccIndex,
	rawDataModules,
	versionGroup,
} from "../constants.ts";
import { correct } from "../reed-solomon.ts";
import { ErrorCorrectionLevel } from "../types.ts";
import { BitMatrix } from "./bit-matrix.ts";

/** Data recovered from a QR symbol after error correction. */
export interface DecodedSymbol {
	/** Decoded text, using the symbol's character set indicators. */
	text: string;
	/** Payload bytes: source bytes for byte and Kanji segments, UTF-8 for numeric and alphanumeric segments. */
	bytes: Uint8Array;
	/** QR version, from 1 to 40. */
	version: number;
	/** Error correction level encoded in the symbol. */
	errorCorrectionLevel: ErrorCorrectionLevel;
	/** Mask pattern encoded in the symbol, from 0 to 7. */
	mask: number;
}

/** A decoded symbol, a corrected sample size, or a failed decode. */
export type MatrixResult = { symbol: DecodedSymbol } | { resize: number } | null;

const formatCodes: { bits: number; level: ErrorCorrectionLevel; mask: number }[] = [];
for (const level of ECC_ORDER) {
	for (let mask = 0; mask < 8; mask++) {
		const data = (ECC_FORMAT_BITS[level] << 3) | mask;
		let remainder = data;
		for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
		formatCodes.push({ bits: ((data << 10) | remainder) ^ 0x5412, level, mask });
	}
}

const versionCodes: { bits: number; version: number }[] = [];
for (let version = 7; version <= 40; version++) {
	let remainder = version;
	for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
	versionCodes.push({ bits: (version << 12) | remainder, version });
}

function hamming(a: number, b: number): number {
	let value = a ^ b;
	let count = 0;
	while (value) {
		count += value & 1;
		value >>>= 1;
	}
	return count;
}

function closest<T extends { bits: number }>(codes: T[], reads: number[]): T | null {
	let best: T | null = null;
	let bestDistance = 4;

	for (const read of reads) {
		for (const code of codes) {
			const distance = hamming(read, code.bits);
			if (distance < bestDistance) [best, bestDistance] = [code, distance];
		}
	}

	return best;
}

function readFormat(matrix: BitMatrix): { level: ErrorCorrectionLevel; mask: number } | null {
	const size = matrix.width;
	let first = 0;
	let second = 0;
	const bit = (dark: boolean, index: number) => (dark ? 1 << index : 0);

	for (let i = 0; i <= 5; i++) first |= bit(matrix.get(8, i), i);
	first |= bit(matrix.get(8, 7), 6) | bit(matrix.get(8, 8), 7) | bit(matrix.get(7, 8), 8);
	for (let i = 9; i < 15; i++) first |= bit(matrix.get(14 - i, 8), i);

	for (let i = 0; i < 8; i++) second |= bit(matrix.get(size - 1 - i, 8), i);
	for (let i = 8; i < 15; i++) second |= bit(matrix.get(8, size - 15 + i), i);

	return closest(formatCodes, [first, second]);
}

function readVersion(matrix: BitMatrix): number | null {
	const size = matrix.width;
	if (size < 45) return (size - 17) / 4;

	let first = 0;
	let second = 0;
	for (let i = 0; i < 18; i++) {
		const a = size - 11 + (i % 3);
		const b = Math.floor(i / 3);
		if (matrix.get(a, b)) first |= 1 << i;
		if (matrix.get(b, a)) second |= 1 << i;
	}

	return closest(versionCodes, [first, second])?.version ?? null;
}

function functionModules(version: number): BitMatrix {
	const size = version * 4 + 17;
	const reserved = new BitMatrix(size, size);
	const fill = (x0: number, y0: number, width: number, height: number) => {
		for (let y = y0; y < y0 + height; y++) for (let x = x0; x < x0 + width; x++) if (x >= 0 && y >= 0 && x < size && y < size) reserved.set(x, y, true);
	};

	fill(0, 0, 9, 9);
	fill(size - 8, 0, 8, 9);
	fill(0, size - 8, 9, 8);
	fill(6, 0, 1, size);
	fill(0, 6, size, 1);

	const positions = alignmentPositions(version);
	const last = positions.length - 1;
	for (let i = 0; i <= last; i++) {
		for (let j = 0; j <= last; j++) {
			if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
			fill(positions[i]! - 2, positions[j]! - 2, 5, 5);
		}
	}

	if (version >= 7) {
		fill(size - 11, 0, 3, 6);
		fill(0, size - 11, 6, 3);
	}

	return reserved;
}

function maskAt(pattern: number, x: number, y: number): boolean {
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
			return ((x * y) % 2) + ((x * y) % 3) === 0;
		case 6:
			return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
		default:
			return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
	}
}

function readCodewords(matrix: BitMatrix, version: number, mask: number): Uint8Array {
	const size = matrix.width;
	const reserved = functionModules(version);
	const codewords = new Uint8Array(Math.floor(rawDataModules(version) / 8));
	let index = 0;

	for (let right = size - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;

		for (let step = 0; step < size; step++) {
			for (let column = 0; column < 2; column++) {
				const x = right - column;
				const upward = ((right + 1) & 2) === 0;
				const y = upward ? size - 1 - step : step;
				if (reserved.get(x, y)) continue;

				if (index < codewords.length * 8 && matrix.get(x, y) !== maskAt(mask, x, y)) codewords[index >>> 3]! |= 1 << (7 - (index % 8));
				index++;
			}
		}
	}

	return codewords;
}

function correctBlocks(codewords: Uint8Array, version: number, level: ErrorCorrectionLevel): Uint8Array | null {
	const ecc = eccIndex(level);
	const blockCount = ECC_BLOCKS[ecc]![version]!;
	const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[ecc]![version]!;
	const shortLength = Math.floor(codewords.length / blockCount) - eccPerBlock;
	const longCount = codewords.length % blockCount;
	const lengths = Array.from({ length: blockCount }, (_, i) => shortLength + (i >= blockCount - longCount ? 1 : 0));
	const blocks = lengths.map((length) => new Uint8Array(length + eccPerBlock));

	let index = 0;
	for (let column = 0; column < shortLength + (longCount > 0 ? 1 : 0); column++) {
		blocks.forEach((block, i) => {
			if (column < lengths[i]!) block[column] = codewords[index++]!;
		});
	}
	for (let column = 0; column < eccPerBlock; column++) {
		blocks.forEach((block, i) => (block[lengths[i]! + column] = codewords[index++]!));
	}

	const data: number[] = [];
	for (let i = 0; i < blocks.length; i++) {
		if (correct(blocks[i]!, eccPerBlock) < 0) return null;
		data.push(...blocks[i]!.subarray(0, lengths[i]));
	}

	return Uint8Array.from(data);
}

class BitReader {
	private position = 0;

	constructor(private readonly bytes: Uint8Array) {}

	get remaining(): number {
		return this.bytes.length * 8 - this.position;
	}

	read(count: number): number {
		if (count > this.remaining) throw new RangeError("Not enough data.");
		let value = 0;
		for (let i = 0; i < count; i++, this.position++) value = (value << 1) | ((this.bytes[this.position >>> 3]! >>> (7 - (this.position % 8))) & 1);
		return value;
	}
}

const eciCharsets: Record<number, string> = {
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
	30: "euc-kr",
};

function decodeBytes(bytes: number[], charset: string | null): string {
	const data = Uint8Array.from(bytes);
	if (charset) return new TextDecoder(charset).decode(data);

	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(data);
	} catch {
		return new TextDecoder("iso-8859-1").decode(data);
	}
}

function decodeSegments(data: Uint8Array, version: number): { text: string; bytes: Uint8Array } | null {
	const reader = new BitReader(data);
	const group = versionGroup(version);
	const parts: string[] = [];
	const raw: number[] = [];
	let charset: string | null = null;

	try {
		while (reader.remaining >= 4) {
			const mode = reader.read(4);
			if (mode === 0) break;

			if (mode === 0b0111) {
				const first = reader.read(8);
				const assignment =
					(first & 0x80) === 0 ? first : (first & 0xc0) === 0x80 ? ((first & 0x3f) << 8) | reader.read(8) : ((first & 0x1f) << 16) | reader.read(16);
				charset = eciCharsets[assignment] ?? null;
				if (charset === null) return null;
			} else if (mode === 0b0001) {
				let count = reader.read([10, 12, 14][group]!);
				let digits = "";
				for (; count >= 3; count -= 3) {
					const value = reader.read(10);
					if (value > 999) return null;
					digits += String(value).padStart(3, "0");
				}
				if (count === 2) {
					const value = reader.read(7);
					if (value > 99) return null;
					digits += String(value).padStart(2, "0");
				} else if (count === 1) {
					const value = reader.read(4);
					if (value > 9) return null;
					digits += String(value);
				}
				parts.push(digits);
				raw.push(...new TextEncoder().encode(digits));
			} else if (mode === 0b0010) {
				let count = reader.read([9, 11, 13][group]!);
				let text = "";
				for (; count >= 2; count -= 2) {
					const value = reader.read(11);
					if (value >= 45 * 45) return null;
					text += ALPHANUMERIC_CHARSET[Math.floor(value / 45)]! + ALPHANUMERIC_CHARSET[value % 45]!;
				}
				if (count === 1) {
					const value = reader.read(6);
					if (value >= 45) return null;
					text += ALPHANUMERIC_CHARSET[value]!;
				}
				parts.push(text);
				raw.push(...new TextEncoder().encode(text));
			} else if (mode === 0b0100) {
				const count = reader.read([8, 16, 16][group]!);
				const bytes: number[] = [];
				for (let i = 0; i < count; i++) bytes.push(reader.read(8));
				parts.push(decodeBytes(bytes, charset));
				raw.push(...bytes);
			} else if (mode === 0b1000) {
				const count = reader.read([8, 10, 12][group]!);
				const bytes: number[] = [];
				for (let i = 0; i < count; i++) {
					const value = reader.read(13);
					const assembled = Math.floor(value / 0xc0) * 0x100 + (value % 0xc0);
					const code = assembled + (assembled < 0x1f00 ? 0x8140 : 0xc140);
					bytes.push(code >> 8, code & 0xff);
				}
				parts.push(new TextDecoder("shift_jis").decode(Uint8Array.from(bytes)));
				raw.push(...bytes);
			} else if (mode === 0b0011) {
				reader.read(16);
			} else if (mode === 0b0101) {
				continue;
			} else if (mode === 0b1001) {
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

/** Decodes a sampled QR module grid and requests resampling if its version differs. */
export function decodeMatrix(matrix: BitMatrix): MatrixResult {
	const size = matrix.width;
	if (size < 21 || size > 177 || (size - 17) % 4 !== 0) return null;

	const version = readVersion(matrix);
	if (version === null) return null;
	if (version * 4 + 17 !== size) return { resize: version * 4 + 17 };

	const format = readFormat(matrix);
	if (!format) return null;

	const data = correctBlocks(readCodewords(matrix, version, format.mask), version, format.level);
	if (!data) return null;

	const decoded = decodeSegments(data, version);
	if (!decoded) return null;

	return { symbol: { ...decoded, version, errorCorrectionLevel: format.level, mask: format.mask } };
}
