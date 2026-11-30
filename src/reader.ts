/**
 * Read a QR code from RGBA image pixels.
 *
 * @example Read pixels from a canvas
 * ```typescript
 * import { readQRCode } from "@rabbit-company/qrcode/reader";
 *
 * const canvas = document.querySelector("canvas")!;
 * const context = canvas.getContext("2d")!;
 * const image = context.getImageData(0, 0, canvas.width, canvas.height);
 * const result = readQRCode(image);
 * if (result) console.log(result.text);
 * ```
 *
 * @module
 */

import { binarize, binarizeGlobal, downscale, luminance, upscale, type ImageLike } from "./reader/binarize.ts";
import { detect } from "./reader/detect.ts";
import type { DecodedSymbol } from "./reader/decode.ts";
import { finderTriples, findFinderPatterns } from "./reader/finder.ts";

/** The RGBA image shape accepted by {@link readQRCode}. */
export type { ImageLike };

/**
 * The decoded content and QR symbol settings returned by {@link readQRCode}.
 *
 * @example
 * ```typescript
 * import { readQRCode, type QRCodeReadResult } from "@rabbit-company/qrcode/reader";
 *
 * const canvas = document.querySelector("canvas")!;
 * const image = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
 * const result: QRCodeReadResult | null = readQRCode(image);
 * if (result) {
 *   console.log(result.text, result.version, result.errorCorrectionLevel);
 * }
 * ```
 */
export type QRCodeReadResult = DecodedSymbol;

const MAX_TRIPLES = 6;

/**
 * Finds and decodes a QR code in an image.
 *
 * @param image - RGBA pixels, for example the `ImageData` of a canvas.
 * @returns The decoded text and symbol details, or `null` when no readable QR code was found.
 * @throws {RangeError} when the dimensions are invalid or the pixel buffer is too short.
 *
 * @example
 * ```typescript
 * import { readQRCode } from "@rabbit-company/qrcode/reader";
 *
 * const canvas = document.querySelector("canvas")!;
 * const context = canvas.getContext("2d")!;
 * const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
 * const result = readQRCode(pixels);
 * if (result !== null) console.log(result.text, result.bytes);
 * ```
 */
export function readQRCode(image: ImageLike): QRCodeReadResult | null {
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
					if (symbol) return symbol;
				}
			}
		}
	}

	return null;
}
