import { ErrorCorrectionLevel } from "../types.ts";
import { BitMatrix } from "./bit-matrix.ts";
/** Data recovered from a QR symbol after error correction. */
export interface DecodedSymbol {
    /** Decoded text, using the symbol's character set indicators. */
    text: string;
    /** Payload bytes: source bytes for byte and Kanji segments, UTF-8 for numeric and alphanumeric segments. */
    bytes: Uint8Array;
    /** QR version, from 1 to 40. */
    version: number;
    /** Error correction level encoded in the symbol. */
    errorCorrectionLevel: ErrorCorrectionLevel;
    /** Mask pattern encoded in the symbol, from 0 to 7. */
    mask: number;
}
/** A decoded symbol, a corrected sample size, or a failed decode. */
export type MatrixResult = {
    symbol: DecodedSymbol;
} | {
    resize: number;
} | null;
/** Decodes a sampled QR module grid and requests resampling if its version differs. */
export declare function decodeMatrix(matrix: BitMatrix): MatrixResult;
