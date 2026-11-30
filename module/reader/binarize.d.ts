import { BitMatrix } from "./bit-matrix.ts";
/**
 * RGBA pixels in row-major order, compatible with browser `ImageData`.
 *
 * @example
 * ```typescript
 * import { readQRCode, type ImageLike } from "@rabbit-company/qrcode/reader";
 *
 * const canvas = document.querySelector("canvas")!;
 * const context = canvas.getContext("2d")!;
 * const image: ImageLike = context.getImageData(0, 0, canvas.width, canvas.height);
 * const result = readQRCode(image);
 * ```
 */
export interface ImageLike {
    /** Image width in pixels. */
    width: number;
    /** Image height in pixels. */
    height: number;
    /** Four bytes per pixel in red, green, blue, alpha order. */
    data: Uint8ClampedArray | Uint8Array;
}
/** One grayscale byte per image pixel. */
export interface Luminance {
    /** Image width in pixels. */
    width: number;
    /** Image height in pixels. */
    height: number;
    /** Row-major luminance values from 0 (black) to 255 (white). */
    values: Uint8Array;
}
/** Converts RGBA pixels to luminance, compositing transparency over white. */
export declare function luminance(image: ImageLike): Luminance;
/** Shrinks an image so its longest side is at most `maxSide` pixels. */
export declare function downscale(source: Luminance, maxSide: number): Luminance;
/** Applies a local threshold to find dark modules under uneven lighting. */
export declare function binarize(image: Luminance, invert?: boolean): BitMatrix;
/** Enlarges a small image with bilinear interpolation before detection. */
export declare function upscale(source: Luminance, factor: number): Luminance;
/** Applies one whole-image threshold, useful when local thresholds fail. */
export declare function binarizeGlobal(image: Luminance, invert?: boolean): BitMatrix;
