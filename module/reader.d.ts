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
import { type ImageLike } from "./reader/binarize.ts";
import type { DecodedSymbol } from "./reader/decode.ts";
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
export declare function readQRCode(image: ImageLike): QRCodeReadResult | null;
