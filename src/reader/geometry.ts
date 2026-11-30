/** A point in image or module coordinates. */
export interface Point {
	/** Horizontal coordinate. */
	x: number;
	/** Vertical coordinate. */
	y: number;
}

/** Returns the Euclidean distance between two points. */
export function distance(a: Point, b: Point): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Maps one plane's coordinates to another through a perspective transform. */
export type Transform = (x: number, y: number) => Point;

/** Finds the perspective mapping between four corresponding corner points. */
export function perspective(from: [Point, Point, Point, Point], to: [Point, Point, Point, Point]): Transform | null {
	const rows: number[][] = [];

	for (let i = 0; i < 4; i++) {
		const { x, y } = from[i] as Point;
		const { x: u, y: v } = to[i] as Point;
		rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
		rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
	}

	for (let column = 0; column < 8; column++) {
		let pivot = column;
		for (let row = column + 1; row < 8; row++) if (Math.abs(rows[row]![column]!) > Math.abs(rows[pivot]![column]!)) pivot = row;
		if (Math.abs(rows[pivot]![column]!) < 1e-12) return null;
		[rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];

		for (let row = 0; row < 8; row++) {
			if (row === column) continue;
			const factor = rows[row]![column]! / rows[column]![column]!;
			for (let k = column; k < 9; k++) rows[row]![k]! -= factor * rows[column]![k]!;
		}
	}

	const h = rows.map((row, index) => row[8]! / row[index]!);

	return (x, y) => {
		const denominator = h[6]! * x + h[7]! * y + 1;
		return { x: (h[0]! * x + h[1]! * y + h[2]!) / denominator, y: (h[3]! * x + h[4]! * y + h[5]!) / denominator };
	};
}
