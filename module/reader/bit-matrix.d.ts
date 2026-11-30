/** Row-major binary image used during finder detection and QR decoding. */
export declare class BitMatrix {
    /** Width in pixels. */
    readonly width: number;
    /** Height in pixels. */
    readonly height: number;
    /** One byte per pixel: 1 for dark and 0 for light. */
    readonly data: Uint8Array;
    /** Creates a binary image, optionally using an existing pixel buffer. */
    constructor(
    /** Width in pixels. */
    width: number, 
    /** Height in pixels. */
    height: number, data?: Uint8Array);
    /** Reads a pixel; coordinates outside the image are light. */
    get(x: number, y: number): boolean;
    /** Sets a pixel to dark or light. */
    set(x: number, y: number, dark: boolean): void;
    /** Returns a new matrix with its x and y axes swapped. */
    transposed(): BitMatrix;
}
