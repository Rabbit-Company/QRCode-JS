import { BitMatrix } from "./bit-matrix.ts";
import { decodeMatrix, type DecodedSymbol } from "./decode.ts";
import type { FinderTriple } from "./finder.ts";
import { distance, perspective, type Point, type Transform } from "./geometry.ts";

function sample(matrix: BitMatrix, transform: Transform, dimension: number): BitMatrix {
	const grid = new BitMatrix(dimension, dimension);

	for (let y = 0; y < dimension; y++) {
		for (let x = 0; x < dimension; x++) {
			const point = transform(x + 0.5, y + 0.5);
			grid.set(x, y, matrix.get(Math.floor(point.x), Math.floor(point.y)));
		}
	}

	return grid;
}

function findAlignment(matrix: BitMatrix, estimate: Point, axisX: Point, axisY: Point, moduleSize: number): Point | null {
	const template = (center: Point) => {
		let score = 0;
		for (let j = -2; j <= 2; j++) {
			for (let i = -2; i <= 2; i++) {
				const dark = Math.max(Math.abs(i), Math.abs(j)) !== 1;
				const x = Math.floor(center.x + i * axisX.x + j * axisY.x);
				const y = Math.floor(center.y + i * axisX.y + j * axisY.y);
				if (matrix.get(x, y) === dark) score++;
			}
		}
		return score;
	};

	const step = Math.max(1, moduleSize / 4);

	for (const allowance of [4, 8, 16]) {
		const radius = allowance * moduleSize;
		let best: Point | null = null;
		let bestScore = 0;
		let bestDistance = Infinity;

		for (let dy = -radius; dy <= radius; dy += step) {
			for (let dx = -radius; dx <= radius; dx += step) {
				const candidate = { x: estimate.x + dx, y: estimate.y + dy };
				const score = template(candidate);
				const away = Math.hypot(dx, dy);
				if (score > bestScore || (score === bestScore && away < bestDistance)) [best, bestScore, bestDistance] = [candidate, score, away];
			}
		}

		if (best && bestScore >= 23) return best;
	}

	return null;
}

function attempt(matrix: BitMatrix, triple: FinderTriple, dimension: number): DecodedSymbol | number | null {
	const { topLeft, topRight, bottomLeft } = triple;
	const between = dimension - 7;
	const axisX = { x: (topRight.x - topLeft.x) / between, y: (topRight.y - topLeft.y) / between };
	const axisY = { x: (bottomLeft.x - topLeft.x) / between, y: (bottomLeft.y - topLeft.y) / between };
	const bottomRight = { x: topRight.x - topLeft.x + bottomLeft.x, y: topRight.y - topLeft.y + bottomLeft.y };
	const moduleSize = (Math.hypot(axisX.x, axisX.y) + Math.hypot(axisY.x, axisY.y)) / 2;

	const corners: [Point, Point, Point, Point][] = [];

	if (dimension > 21) {
		const correction = 1 - 3 / between;
		const estimate = { x: topLeft.x + correction * (bottomRight.x - topLeft.x), y: topLeft.y + correction * (bottomRight.y - topLeft.y) };
		const alignment = findAlignment(matrix, estimate, axisX, axisY, moduleSize);
		if (alignment) corners.push([topLeft, topRight, alignment, bottomLeft]);
	}
	corners.push([topLeft, topRight, bottomRight, bottomLeft]);

	for (const [index, target] of corners.entries()) {
		const fourth = index === 0 && corners.length === 2 ? dimension - 6.5 : dimension - 3.5;
		const transform = perspective(
			[
				{ x: 3.5, y: 3.5 },
				{ x: dimension - 3.5, y: 3.5 },
				{ x: fourth, y: fourth },
				{ x: 3.5, y: dimension - 3.5 },
			],
			target,
		);
		if (!transform) continue;

		const grid = sample(matrix, transform, dimension);

		for (const candidate of [grid, grid.transposed()]) {
			const result = decodeMatrix(candidate);
			if (result && "symbol" in result) return result.symbol;
			if (result && "resize" in result) return result.resize;
		}
	}

	return null;
}

/** Samples and decodes a QR symbol around a candidate finder triple. */
export function detect(matrix: BitMatrix, triple: FinderTriple): DecodedSymbol | null {
	const moduleSize = (triple.topLeft.moduleSize + triple.topRight.moduleSize + triple.bottomLeft.moduleSize) / 3;
	const estimate = (distance(triple.topLeft, triple.topRight) + distance(triple.topLeft, triple.bottomLeft)) / 2 / moduleSize + 7;
	const nearest = Math.round((estimate - 17) / 4);
	const tried = new Set<number>();

	for (const version of [nearest, nearest + 1, nearest - 1, nearest + 2, nearest - 2]) {
		if (version < 1 || version > 40) continue;

		let dimension = version * 4 + 17;
		for (let pass = 0; pass < 2 && !tried.has(dimension); pass++) {
			tried.add(dimension);
			const result = attempt(matrix, triple, dimension);
			if (result === null) break;
			if (typeof result !== "number") return result;
			dimension = result;
		}
	}

	return null;
}
