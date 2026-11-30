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

const BLOCK = 8;
const MIN_DYNAMIC_RANGE = 24;

/** Converts RGBA pixels to luminance, compositing transparency over white. */
export function luminance(image: ImageLike): Luminance {
	const { width, height, data } = image;
	if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || data.length < width * height * 4) {
		throw new RangeError("Image data must contain width * height RGBA pixels.");
	}

	const values = new Uint8Array(width * height);
	for (let i = 0; i < values.length; i++) {
		const offset = i * 4;
		const alpha = data[offset + 3] as number;
		const gray = ((data[offset] as number) * 77 + (data[offset + 1] as number) * 150 + (data[offset + 2] as number) * 29) >> 8;
		values[i] = (gray * alpha + 255 * (255 - alpha)) / 255;
	}

	return { width, height, values };
}

/** Shrinks an image so its longest side is at most `maxSide` pixels. */
export function downscale(source: Luminance, maxSide: number): Luminance {
	const factor = Math.max(source.width, source.height) / maxSide;
	if (factor <= 1) return source;

	const width = Math.max(1, Math.floor(source.width / factor));
	const height = Math.max(1, Math.floor(source.height / factor));
	const values = new Uint8Array(width * height);

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const fromX = Math.floor(x * factor);
			const fromY = Math.floor(y * factor);
			const toX = Math.max(fromX + 1, Math.floor((x + 1) * factor));
			const toY = Math.max(fromY + 1, Math.floor((y + 1) * factor));
			let sum = 0;
			for (let sy = fromY; sy < toY; sy++) for (let sx = fromX; sx < toX; sx++) sum += source.values[sy * source.width + sx] as number;
			values[y * width + x] = sum / ((toX - fromX) * (toY - fromY));
		}
	}

	return { width, height, values };
}

/** Applies a local threshold to find dark modules under uneven lighting. */
export function binarize(image: Luminance, invert = false): BitMatrix {
	const { width, height, values } = image;
	const columns = Math.ceil(width / BLOCK);
	const rows = Math.ceil(height / BLOCK);
	const averages = new Float32Array(columns * rows);

	for (let row = 0; row < rows; row++) {
		for (let column = 0; column < columns; column++) {
			let min = 255;
			let max = 0;
			let sum = 0;
			let count = 0;

			for (let y = row * BLOCK; y < Math.min(height, (row + 1) * BLOCK); y++) {
				for (let x = column * BLOCK; x < Math.min(width, (column + 1) * BLOCK); x++) {
					const value = values[y * width + x] as number;
					sum += value;
					count++;
					if (value < min) min = value;
					if (value > max) max = value;
				}
			}

			let average = sum / count;
			if (max - min <= MIN_DYNAMIC_RANGE) {
				average = min / 2;
				if (row > 0 && column > 0) {
					const neighbours =
						((averages[(row - 1) * columns + column] as number) +
							2 * (averages[row * columns + column - 1] as number) +
							(averages[(row - 1) * columns + column - 1] as number)) /
						4;
					if (min < neighbours) average = neighbours;
				}
			}

			averages[row * columns + column] = average;
		}
	}

	const matrix = new BitMatrix(width, height);

	for (let row = 0; row < rows; row++) {
		for (let column = 0; column < columns; column++) {
			const fromColumn = Math.min(Math.max(column, 2), Math.max(columns - 3, 2));
			const fromRow = Math.min(Math.max(row, 2), Math.max(rows - 3, 2));
			let sum = 0;
			let count = 0;

			for (let dy = -2; dy <= 2; dy++) {
				for (let dx = -2; dx <= 2; dx++) {
					const r = fromRow + dy;
					const c = fromColumn + dx;
					if (r < 0 || c < 0 || r >= rows || c >= columns) continue;
					sum += averages[r * columns + c] as number;
					count++;
				}
			}

			const threshold = sum / count;

			for (let y = row * BLOCK; y < Math.min(height, (row + 1) * BLOCK); y++) {
				for (let x = column * BLOCK; x < Math.min(width, (column + 1) * BLOCK); x++) {
					const dark = (values[y * width + x] as number) <= threshold;
					matrix.set(x, y, dark !== invert);
				}
			}
		}
	}

	return matrix;
}

/** Enlarges a small image with bilinear interpolation before detection. */
export function upscale(source: Luminance, factor: number): Luminance {
	const width = source.width * factor;
	const height = source.height * factor;
	const values = new Uint8Array(width * height);

	for (let y = 0; y < height; y++) {
		const sy = Math.min(source.height - 1, Math.max(0, (y + 0.5) / factor - 0.5));
		const y0 = Math.floor(sy);
		const y1 = Math.min(source.height - 1, y0 + 1);
		const fy = sy - y0;

		for (let x = 0; x < width; x++) {
			const sx = Math.min(source.width - 1, Math.max(0, (x + 0.5) / factor - 0.5));
			const x0 = Math.floor(sx);
			const x1 = Math.min(source.width - 1, x0 + 1);
			const fx = sx - x0;
			const top = (source.values[y0 * source.width + x0] as number) * (1 - fx) + (source.values[y0 * source.width + x1] as number) * fx;
			const bottom = (source.values[y1 * source.width + x0] as number) * (1 - fx) + (source.values[y1 * source.width + x1] as number) * fx;
			values[y * width + x] = top * (1 - fy) + bottom * fy;
		}
	}

	return { width, height, values };
}

/** Applies one whole-image threshold, useful when local thresholds fail. */
export function binarizeGlobal(image: Luminance, invert = false): BitMatrix {
	const histogram = new Array<number>(256).fill(0);
	for (const value of image.values) histogram[value]!++;

	const total = image.values.length;
	let sum = 0;
	for (let i = 0; i < 256; i++) sum += i * histogram[i]!;

	let background = 0;
	let backgroundSum = 0;
	let best = 0;
	let threshold = 127;

	for (let i = 0; i < 256; i++) {
		background += histogram[i]!;
		if (background === 0) continue;
		const foreground = total - background;
		if (foreground === 0) break;

		backgroundSum += i * histogram[i]!;
		const meanBackground = backgroundSum / background;
		const meanForeground = (sum - backgroundSum) / foreground;
		const between = background * foreground * (meanBackground - meanForeground) ** 2;
		if (between > best) [best, threshold] = [between, i];
	}

	const matrix = new BitMatrix(image.width, image.height);
	for (let i = 0; i < image.values.length; i++) matrix.data[i] = (image.values[i] as number) <= threshold !== invert ? 1 : 0;

	return matrix;
}
