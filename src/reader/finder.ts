import type { BitMatrix } from "./bit-matrix.ts";
import { distance, type Point } from "./geometry.ts";

/** An observed finder pattern and its estimated module size. */
export interface FinderPattern extends Point {
	/** Estimated width of one QR module in image pixels. */
	moduleSize: number;
	/** Number of scan lines that agreed on this center. */
	count: number;
}

/** Three finder centers ordered by their position in the QR symbol. */
export interface FinderTriple {
	/** Finder at the symbol's top-left corner. */
	topLeft: FinderPattern;
	/** Finder at the symbol's top-right corner. */
	topRight: FinderPattern;
	/** Finder at the symbol's bottom-left corner. */
	bottomLeft: FinderPattern;
}

function isFinderRatio(counts: number[]): boolean {
	const total = counts.reduce((sum, count) => sum + count, 0);
	if (total < 7 || counts.some((count) => count === 0)) return false;

	const module = total / 7;
	const variance = module / 2;

	return (
		Math.abs(module - counts[0]!) < variance &&
		Math.abs(module - counts[1]!) < variance &&
		Math.abs(3 * module - counts[2]!) < 3 * variance &&
		Math.abs(module - counts[3]!) < variance &&
		Math.abs(module - counts[4]!) < variance
	);
}

function centerFromEnd(counts: number[], end: number): number {
	return end - counts[4]! - counts[3]! - counts[2]! / 2;
}

function runs(matrix: BitMatrix, cx: number, cy: number, dx: number, dy: number, limit: number): { counts: number[]; offset: number } | null {
	if (!matrix.get(cx, cy)) return null;

	const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < matrix.width && y < matrix.height;
	const counts = [0, 0, 0, 0, 0];
	let backward = 0;
	let forward = 0;

	let x = cx;
	let y = cy;
	while (inside(x, y) && matrix.get(x, y)) [backward, x, y] = [backward + 1, x - dx, y - dy];
	while (inside(x, y) && !matrix.get(x, y) && counts[1]! <= limit) [counts[1], x, y] = [counts[1]! + 1, x - dx, y - dy];
	if (!inside(x, y) || counts[1]! > limit) return null;
	while (inside(x, y) && matrix.get(x, y) && counts[0]! <= limit) [counts[0], x, y] = [counts[0]! + 1, x - dx, y - dy];
	if (counts[0]! > limit) return null;

	x = cx + dx;
	y = cy + dy;
	while (inside(x, y) && matrix.get(x, y)) [forward, x, y] = [forward + 1, x + dx, y + dy];
	while (inside(x, y) && !matrix.get(x, y) && counts[3]! <= limit) [counts[3], x, y] = [counts[3]! + 1, x + dx, y + dy];
	if (!inside(x, y) || counts[3]! > limit) return null;
	while (inside(x, y) && matrix.get(x, y) && counts[4]! <= limit) [counts[4], x, y] = [counts[4]! + 1, x + dx, y + dy];
	if (counts[4]! > limit) return null;

	counts[2] = backward + forward;

	return { counts, offset: (forward - backward + 1) / 2 + 0.5 };
}

function crossCheck(matrix: BitMatrix, x: number, y: number, dx: number, dy: number, middle: number, total: number): number | null {
	const result = runs(matrix, Math.floor(x), Math.floor(y), dx, dy, middle * 2);
	if (!result || !isFinderRatio(result.counts)) return null;

	const sum = result.counts.reduce((a, b) => a + b, 0);
	const expected = dx !== 0 && dy !== 0 ? total * Math.SQRT2 : total;
	if (Math.abs(sum - expected) * 5 >= 2 * expected && Math.abs(sum - total) * 5 >= 2 * total) return null;

	return result.offset;
}

/** Scans a binary image for the QR finder pattern's 1:1:3:1:1 ratio. */
export function findFinderPatterns(matrix: BitMatrix): FinderPattern[] {
	const found: FinderPattern[] = [];
	const step = Math.max(1, Math.floor(matrix.height / 600));

	const consider = (counts: number[], row: number, end: number) => {
		const total = counts.reduce((a, b) => a + b, 0);
		const centerX = centerFromEnd(counts, end);

		const vertical = crossCheck(matrix, centerX, row, 0, 1, counts[2]!, total);
		if (vertical === null) return;
		const centerY = row + vertical;

		const horizontal = crossCheck(matrix, centerX, centerY, 1, 0, counts[2]!, total);
		if (horizontal === null) return;
		const refinedX = Math.floor(centerX) + horizontal;

		const moduleSize = total / 7;
		const existing = found.find(
			(pattern) =>
				Math.abs(pattern.y - centerY) <= moduleSize &&
				Math.abs(pattern.x - refinedX) <= moduleSize &&
				Math.abs(moduleSize - pattern.moduleSize) <= Math.max(1, pattern.moduleSize),
		);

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

	for (let y = 0; y < matrix.height; y += step) {
		const counts = [0, 0, 0, 0, 0];
		let state = 0;

		for (let x = 0; x < matrix.width; x++) {
			const dark = matrix.get(x, y);

			if (dark) {
				if (state % 2 === 1) state++;
				counts[state]!++;
				continue;
			}

			if (state % 2 === 1) {
				counts[state]!++;
				continue;
			}

			if (state === 4) {
				if (isFinderRatio(counts)) consider(counts, y, x);
				counts.splice(0, 2);
				counts.push(1, 0);
				state = 3;
			} else {
				counts[++state]!++;
			}
		}

		if (state === 4 && isFinderRatio(counts)) consider(counts, y, matrix.width);
	}

	return found;
}

function cross(origin: Point, a: Point, b: Point): number {
	return (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
}

function order(a: FinderPattern, b: FinderPattern, c: FinderPattern): FinderTriple {
	const ab = distance(a, b);
	const bc = distance(b, c);
	const ac = distance(a, c);

	const [topLeft, first, second] = bc >= ab && bc >= ac ? [a, b, c] : ac >= ab && ac >= bc ? [b, a, c] : [c, a, b];

	return cross(topLeft, first, second) > 0 ? { topLeft, topRight: first, bottomLeft: second } : { topLeft, topRight: second, bottomLeft: first };
}

/** Orders plausible finder triples by geometry and observation strength. */
export function finderTriples(patterns: FinderPattern[], limit = 12): FinderTriple[] {
	const candidates = [...patterns].sort((a, b) => b.count - a.count).slice(0, limit);
	const scored: { triple: FinderTriple; score: number }[] = [];

	for (let i = 0; i < candidates.length; i++) {
		for (let j = i + 1; j < candidates.length; j++) {
			for (let k = j + 1; k < candidates.length; k++) {
				const triple = order(candidates[i]!, candidates[j]!, candidates[k]!);
				const sizes = [triple.topLeft.moduleSize, triple.topRight.moduleSize, triple.bottomLeft.moduleSize];
				const sizeRatio = Math.max(...sizes) / Math.min(...sizes);
				if (sizeRatio > 1.6) continue;

				const top = distance(triple.topLeft, triple.topRight);
				const left = distance(triple.topLeft, triple.bottomLeft);
				const diagonal = distance(triple.topRight, triple.bottomLeft);
				const module = sizes.reduce((a, b) => a + b, 0) / 3;
				if (Math.min(top, left) < 7 * module) continue;

				const sideRatio = Math.max(top, left) / Math.min(top, left);
				const rightAngle = Math.abs(diagonal - Math.hypot(top, left)) / diagonal;
				if (sideRatio > 2 || rightAngle > 0.25) continue;

				scored.push({
					triple,
					score:
						(sideRatio - 1) * 2 +
						rightAngle * 4 +
						(sizeRatio - 1) -
						Math.min(1, (triple.topLeft.count + triple.topRight.count + triple.bottomLeft.count) / 30) * 0.2,
				});
			}
		}
	}

	return scored.sort((a, b) => a.score - b.score).map((entry) => entry.triple);
}
