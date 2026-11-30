import type { BitMatrix } from "./bit-matrix.ts";
import { type Point } from "./geometry.ts";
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
/** Scans a binary image for the QR finder pattern's 1:1:3:1:1 ratio. */
export declare function findFinderPatterns(matrix: BitMatrix): FinderPattern[];
/** Orders plausible finder triples by geometry and observation strength. */
export declare function finderTriples(patterns: FinderPattern[], limit?: number): FinderTriple[];
