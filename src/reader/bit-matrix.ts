/** Row-major binary image used during finder detection and QR decoding. */
export class BitMatrix {
	/** One byte per pixel: 1 for dark and 0 for light. */
	readonly data: Uint8Array;

	/** Creates a binary image, optionally using an existing pixel buffer. */
	constructor(
		/** Width in pixels. */
		readonly width: number,
		/** Height in pixels. */
		readonly height: number,
		data?: Uint8Array,
	) {
		this.data = data ?? new Uint8Array(width * height);
	}

	/** Reads a pixel; coordinates outside the image are light. */
	get(x: number, y: number): boolean {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
		return this.data[y * this.width + x] === 1;
	}

	/** Sets a pixel to dark or light. */
	set(x: number, y: number, dark: boolean): void {
		this.data[y * this.width + x] = dark ? 1 : 0;
	}

	/** Returns a new matrix with its x and y axes swapped. */
	transposed(): BitMatrix {
		const result = new BitMatrix(this.height, this.width);
		for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) result.set(y, x, this.get(x, y));
		return result;
	}
}
