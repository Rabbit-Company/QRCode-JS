import { perspective, type Point } from "../../src/reader/geometry.ts";

export interface RenderOptions {
	scale?: number;
	quiet?: number;
	rotate?: number;
	tilt?: number;
	invert?: boolean;
	transparent?: boolean;
	contrast?: [number, number];
	noise?: number;
	padding?: number;
	clutter?: boolean;
	random?: () => number;
}

export function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function render(rows: boolean[][], options: RenderOptions = {}) {
	const {
		scale = 4,
		quiet = 4,
		rotate = 0,
		tilt = 0,
		invert = false,
		transparent = false,
		contrast = [0, 255],
		noise = 0,
		padding = 0,
		clutter = false,
		random = seeded(1),
	} = options;
	const size = rows.length;
	const extent = size + quiet * 2;
	const angle = (rotate * Math.PI) / 180;
	const half = (extent * scale) / 2;

	const corners: Point[] = [
		{ x: -half, y: -half },
		{ x: half, y: -half },
		{ x: half, y: half },
		{ x: -half, y: half },
	].map(({ x, y }) => ({
		x: x * Math.cos(angle) - y * Math.sin(angle) + (random() - 0.5) * tilt * extent * scale,
		y: x * Math.sin(angle) + y * Math.cos(angle) + (random() - 0.5) * tilt * extent * scale,
	}));

	const minX = Math.min(...corners.map((c) => c.x)) - padding;
	const minY = Math.min(...corners.map((c) => c.y)) - padding;
	const width = Math.ceil(Math.max(...corners.map((c) => c.x)) - minX + padding);
	const height = Math.ceil(Math.max(...corners.map((c) => c.y)) - minY + padding);
	const placed = corners.map((c) => ({ x: c.x - minX, y: c.y - minY })) as [Point, Point, Point, Point];
	const toModules = perspective(placed, [
		{ x: -quiet, y: -quiet },
		{ x: size + quiet, y: -quiet },
		{ x: size + quiet, y: size + quiet },
		{ x: -quiet, y: size + quiet },
	])!;

	const data = new Uint8ClampedArray(width * height * 4);
	const [low, high] = contrast;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let darkness = 0;
			let inside = 0;
			for (const [sx, sy] of [
				[0.25, 0.25],
				[0.75, 0.25],
				[0.25, 0.75],
				[0.75, 0.75],
			] as const) {
				const module = toModules(x + sx, y + sy);
				if (module.x >= -quiet && module.y >= -quiet && module.x < size + quiet && module.y < size + quiet) inside++;
				if (rows[Math.floor(module.y)]?.[Math.floor(module.x)] === true) darkness++;
			}

			let value = inside === 0 && clutter ? (random() < 0.08 ? random() * 120 : 200 + random() * 55) : 255 - (darkness / 4) * 255;
			value = low + (value / 255) * (high - low) + (random() - 0.5) * 2 * noise;
			value = Math.max(0, Math.min(255, invert ? 255 - value : value));

			const offset = (y * width + x) * 4;
			if (transparent) {
				data[offset + 3] = 255 - value;
			} else {
				data[offset] = data[offset + 1] = data[offset + 2] = value;
				data[offset + 3] = 255;
			}
		}
	}

	return { width, height, data };
}
