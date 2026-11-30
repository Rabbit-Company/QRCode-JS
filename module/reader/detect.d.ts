import { BitMatrix } from "./bit-matrix.ts";
import { type DecodedSymbol } from "./decode.ts";
import type { FinderTriple } from "./finder.ts";
/** Samples and decodes a QR symbol around a candidate finder triple. */
export declare function detect(matrix: BitMatrix, triple: FinderTriple): DecodedSymbol | null;
