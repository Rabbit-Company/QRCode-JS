import { describe, expect, test } from "bun:test";

import { ECI, ErrorCorrectionLevel, QRCode } from "../src/qrcode.ts";
import { readQRCode } from "../src/reader.ts";
import { correct, encode } from "../src/reed-solomon.ts";
import fixtures from "./fixtures/segno.json";
import { render, seeded, type RenderOptions } from "./support/render.ts";

const levels = [ErrorCorrectionLevel.LOW, ErrorCorrectionLevel.MEDIUM, ErrorCorrectionLevel.QUARTILE, ErrorCorrectionLevel.HIGH];
const totp = "otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub";

const rows = (fixture: { rows: string[] }) => fixture.rows.map((row) => [...row].map((cell) => cell === "1"));
const read = (matrix: boolean[][], options: RenderOptions = {}) => readQRCode(render(matrix, options))?.text ?? null;

describe("Reed-Solomon correction", () => {
	test.each([
		[19, 7],
		[16, 10],
		[13, 13],
		[9, 17],
		[15, 30],
		[122, 30],
	])("repairs up to half the error correction codewords in %d + %d blocks", (dataLength, eccLength) => {
		const random = seeded(dataLength * 100 + eccLength);

		for (let trial = 0; trial < 60; trial++) {
			const data = Uint8Array.from({ length: dataLength }, () => Math.floor(random() * 256));
			const block = new Uint8Array([...data, ...encode(data, eccLength)]);
			const errors = Math.floor(random() * (Math.floor(eccLength / 2) + 1));
			const damaged = block.slice();
			const positions = new Set<number>();
			while (positions.size < errors) positions.add(Math.floor(random() * block.length));
			for (const position of positions) damaged[position]! ^= 1 + Math.floor(random() * 255);

			expect(correct(damaged, eccLength)).toBe(errors);
			expect(damaged).toEqual(block);
		}
	});

	test("reports blocks with too many errors instead of guessing", () => {
		const random = seeded(7);
		let refused = 0;

		for (let trial = 0; trial < 100; trial++) {
			const data = Uint8Array.from({ length: 16 }, () => Math.floor(random() * 256));
			const block = new Uint8Array([...data, ...encode(data, 10)]);
			for (let i = 0; i < 8; i++) block[i * 3]! ^= 0x5a;
			if (correct(block, 10) === -1) refused++;
		}

		expect(refused).toBe(100);
	});
});

describe("codes from this library", () => {
	test.each(Array.from({ length: 40 }, (_, index) => index + 1))("reads version %d at every error correction level", (version) => {
		for (const level of levels) {
			const text = `v${version}${level}`;
			const qr = QRCode.encode(text, { errorCorrectionLevel: level, minVersion: version, maxVersion: version });

			expect(read(qr.toArray(), { scale: version > 20 ? 2 : 3 })).toBe(text);
		}
	});

	test.each([0, 1, 2, 3, 4, 5, 6, 7])("reads mask %d", (mask) => {
		expect(read(QRCode.encode(totp, { mask }).toArray())).toBe(totp);
	});

	test.each([
		["numbers", "0123456789".repeat(8)],
		["upper case", "HELLO WORLD $%*+-./:"],
		["unicode", "č ž š Ünïcödé 日本語 🔑"],
		["a full sentence", "The quick brown fox jumps over the lazy dog, 1234567890 times!"],
	])("reads %s", (_name, text) => {
		expect(read(QRCode.encode(text).toArray())).toBe(text);
	});

	test("reads Latin-2 bytes declared with ECI", () => {
		const latin2: Record<string, number> = { č: 0xe8, š: 0xb9, ž: 0xbe };
		const text = "Plačilo položnice, čšž";
		const bytes = Uint8Array.from([...text].map((character) => latin2[character] ?? character.charCodeAt(0)));

		expect(read(QRCode.encodeBinary(bytes, { eci: ECI.ISO_8859_2 }).toArray())).toBe(text);
	});

	test("reads UTF-8 text declared with ECI", () => {
		const text = "Grüße aus Ljubljana 🔑";

		expect(read(QRCode.encode(text, { eci: ECI.UTF_8 }).toArray())).toBe(text);
	});

	test("reports the symbol details", () => {
		const qr = QRCode.encode(totp, { errorCorrectionLevel: ErrorCorrectionLevel.QUARTILE, mask: 3 });
		const result = readQRCode(render(qr.toArray()));

		expect(result).toMatchObject({ text: totp, version: qr.version, errorCorrectionLevel: ErrorCorrectionLevel.QUARTILE, mask: 3 });
		expect(new TextDecoder().decode(result!.bytes)).toBe(totp);
	});
});

describe("codes from another encoder", () => {
	test.each(fixtures.map((fixture) => [`version ${fixture.version}${fixture.error} mask ${fixture.mask}`, fixture] as const))("reads %s", (_name, fixture) => {
		const matrix = rows(fixture);

		expect(read(matrix, { scale: fixture.version > 20 ? 2 : 4 })).toBe(fixture.text);
		expect(read(matrix, { scale: fixture.version > 20 ? 2 : 4, rotate: 90 })).toBe(fixture.text);
	});
});

describe("photos and screenshots", () => {
	const qr = QRCode.encode(totp, { errorCorrectionLevel: ErrorCorrectionLevel.MEDIUM });
	const matrix = qr.toArray();

	test.each([0, 5, 17, 33, 45, 60, 90, 135, 180, 200, 270, 315])("reads a code rotated by %d degrees", (rotate) => {
		expect(read(matrix, { rotate, scale: 4 })).toBe(totp);
	});

	test.each([1.7, 2.3, 3.5, 6.2, 11])("reads a code at %d pixels per module", (scale) => {
		expect(read(matrix, { scale })).toBe(totp);
	});

	test.each([1, 2, 3, 4, 5])("reads a code photographed at an angle (seed %d)", (seed) => {
		expect(read(matrix, { scale: 5, tilt: 0.12, rotate: seed * 11, random: seeded(seed) })).toBe(totp);
	});

	test("reads light codes on a dark background", () => {
		expect(read(matrix, { invert: true })).toBe(totp);
	});

	test("reads codes on a transparent background", () => {
		expect(read(matrix, { transparent: true })).toBe(totp);
	});

	test("reads codes without a quiet zone", () => {
		expect(read(matrix, { quiet: 0, padding: 0 })).toBe(totp);
	});

	test("reads low contrast and noisy codes", () => {
		expect(read(matrix, { contrast: [90, 170] })).toBe(totp);
		expect(read(matrix, { noise: 40, random: seeded(3) })).toBe(totp);
	});

	test("reads a code inside a busy screenshot", () => {
		expect(read(matrix, { scale: 3, padding: 300, clutter: true, rotate: 8, random: seeded(4) })).toBe(totp);
	});

	test("reads a mirrored code", () => {
		expect(read(matrix.map((row) => [...row].reverse()))).toBe(totp);
	});

	test("reads a small code in a very large image", () => {
		const started = performance.now();

		expect(read(matrix, { scale: 7, padding: 1100 })).toBe(totp);
		expect(performance.now() - started).toBeLessThan(5000);
	});
});

describe("damaged codes", () => {
	const qr = QRCode.encode(totp, { errorCorrectionLevel: ErrorCorrectionLevel.HIGH });
	const size = qr.size;
	const isFinder = (x: number, y: number) => (x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8);

	test("are repaired by error correction", () => {
		const random = seeded(11);
		const damaged = qr.toArray().map((row) => [...row]);
		let flipped = 0;

		while (flipped < 40) {
			const x = Math.floor(random() * size);
			const y = Math.floor(random() * size);
			if (isFinder(x, y)) continue;
			damaged[y]![x] = !damaged[y]![x];
			flipped++;
		}

		expect(read(damaged)).toBe(totp);
	});

	test("read format and version information with damaged bits", () => {
		const large = QRCode.encode(totp, { minVersion: 10, maxVersion: 10 });
		const n = large.size;
		const damaged = large.toArray().map((row) => [...row]);
		const flip = (x: number, y: number) => (damaged[y]![x] = !damaged[y]![x]);

		flip(8, 1);
		flip(2, 8);
		flip(n - 2, 8);
		flip(8, n - 3);
		flip(n - 11, 0);
		flip(n - 10, 3);
		flip(0, n - 11);
		flip(3, n - 10);

		expect(read(damaged, { scale: 3 })).toBe(totp);
	});

	test("give no result rather than wrong text when they are beyond repair", () => {
		const random = seeded(12);

		for (let trial = 0; trial < 20; trial++) {
			const damaged = qr.toArray().map((row, y) => row.map((dark, x) => (isFinder(x, y) ? dark : random() < 0.5)));
			const text = read(damaged);

			expect(text === null || text === totp).toBe(true);
		}
	});
});

describe("images without a QR code", () => {
	test("give no result", () => {
		const random = seeded(21);

		for (let trial = 0; trial < 12; trial++) {
			const width = 80 + Math.floor(random() * 300);
			const height = 80 + Math.floor(random() * 300);
			const data = new Uint8ClampedArray(width * height * 4);
			for (let i = 0; i < width * height; i++) {
				const x = i % width;
				const y = Math.floor(i / width);
				const value =
					trial % 3 === 0
						? random() * 255
						: trial % 3 === 1
							? ((Math.floor(x / 3) + Math.floor(y / 3)) % 2) * 255
							: Math.sin(x / 7) * Math.cos(y / 5) > 0.2
								? 0
								: 255;
				data.set([value, value, value, 255], i * 4);
			}

			expect(readQRCode({ width, height, data })).toBeNull();
		}
	});

	test("refuse pixel data that does not match the size", () => {
		expect(() => readQRCode({ width: 10, height: 10, data: new Uint8ClampedArray(10) })).toThrow(RangeError);
		expect(() => readQRCode({ width: 0, height: 10, data: new Uint8ClampedArray(0) })).toThrow(RangeError);
	});
});
