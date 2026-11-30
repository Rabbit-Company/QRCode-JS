/**
 * Reed-Solomon error correction over GF(2^8).
 *
 * QR codes use the field defined by the primitive polynomial
 * x^8 + x^4 + x^3 + x^2 + 1 (0x11D), with generator element 2.
 */

/** The field's reducing polynomial, without its x^8 term. */
const PRIMITIVE = 0x11d;

/** Antilog table: EXP[i] is 2^i in the field. */
const EXP = new Uint8Array(256);

/** Log table: LOG[EXP[i]] is i. LOG[0] is undefined and never read. */
const LOG = new Uint8Array(256);

// Building the tables once at module load turns every later multiply into two
// lookups and an add, instead of a bitwise carry-less multiplication.
{
	let value = 1;
	for (let i = 0; i < 255; i++) {
		EXP[i] = value;
		LOG[value] = i;
		value <<= 1;
		if (value & 0x100) value ^= PRIMITIVE;
	}
}

/** Multiplies two field elements. */
export function multiply(a: number, b: number): number {
	if (a === 0 || b === 0) return 0;
	return EXP[((LOG[a] as number) + (LOG[b] as number)) % 255] as number;
}

/**
 * Builds the generator polynomial of the given degree.
 *
 * It is the product of (x - 2^i) for i in [0, degree), whose roots are exactly
 * what the decoder checks the received codewords against.
 */
function generatorPolynomial(degree: number): Uint8Array {
	const result = new Uint8Array(degree);
	// Coefficients are stored highest-power-first, with the leading 1 implied.
	result[degree - 1] = 1;

	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < degree; j++) {
			result[j] = multiply(result[j] as number, root);
			if (j + 1 < degree) result[j] = (result[j] as number) ^ (result[j + 1] as number);
		}
		root = multiply(root, 2);
	}

	return result;
}

/** Cache of generator polynomials, which depend only on the degree. */
const generators = new Map<number, Uint8Array>();

/**
 * Returns the generator polynomial of a degree, computing it once.
 *
 * @param degree - Number of error correction codewords per block.
 * @returns The cached polynomial. Shared, so callers must not modify it.
 */
function generator(degree: number): Uint8Array {
	let polynomial = generators.get(degree);
	if (polynomial === undefined) {
		polynomial = generatorPolynomial(degree);
		generators.set(degree, polynomial);
	}
	return polynomial;
}

/**
 * Computes the error correction codewords for one block.
 *
 * This is the remainder of the data polynomial divided by the generator
 * polynomial, computed with a shift register.
 */
export function encode(data: Uint8Array, eccLength: number): Uint8Array {
	const divisor = generator(eccLength);
	const result = new Uint8Array(eccLength);

	for (const byte of data) {
		const factor = byte ^ (result[0] as number);
		result.copyWithin(0, 1);
		result[eccLength - 1] = 0;
		for (let i = 0; i < eccLength; i++) {
			result[i] = (result[i] as number) ^ multiply(divisor[i] as number, factor);
		}
	}

	return result;
}

function power(exponent: number): number {
	return EXP[((exponent % 255) + 255) % 255] as number;
}

function inverse(value: number): number {
	return EXP[(255 - (LOG[value] as number)) % 255] as number;
}

function evaluate(coefficients: number[], x: number): number {
	let result = 0;
	for (let i = coefficients.length - 1; i >= 0; i--) result = multiply(result, x) ^ (coefficients[i] as number);
	return result;
}

/**
 * Corrects a block of data and error correction codewords in place.
 *
 * @returns The number of corrected codewords, or -1 when the block has more
 * errors than its error correction codewords can repair.
 */
export function correct(block: Uint8Array, eccLength: number): number {
	const length = block.length;
	const syndromes: number[] = [];

	for (let j = 0; j < eccLength; j++) {
		let value = 0;
		for (const codeword of block) value = multiply(value, power(j)) ^ codeword;
		syndromes.push(value);
	}

	if (syndromes.every((value) => value === 0)) return 0;

	let locator = [1];
	let previous = [1];
	let errors = 0;
	let shift = 1;
	let lastDiscrepancy = 1;

	for (let n = 0; n < eccLength; n++) {
		let discrepancy = syndromes[n] as number;
		for (let i = 1; i <= errors; i++) discrepancy ^= multiply(locator[i] ?? 0, syndromes[n - i] as number);

		if (discrepancy === 0) {
			shift++;
			continue;
		}

		const factor = multiply(discrepancy, inverse(lastDiscrepancy));
		const next = locator.slice();
		for (let i = 0; i < previous.length; i++) {
			const index = i + shift;
			next[index] = (next[index] ?? 0) ^ multiply(factor, previous[i] as number);
		}

		if (2 * errors <= n) {
			previous = locator;
			errors = n + 1 - errors;
			lastDiscrepancy = discrepancy;
			shift = 1;
		} else {
			shift++;
		}

		locator = next;
	}

	while (locator.length > 1 && locator[locator.length - 1] === 0) locator.pop();
	if (locator.length - 1 !== errors || 2 * errors > eccLength) return -1;

	const positions: number[] = [];
	for (let i = 0; i < length; i++) {
		if (evaluate(locator, power(-(length - 1 - i))) === 0) positions.push(i);
	}
	if (positions.length !== errors) return -1;

	const evaluator: number[] = new Array(eccLength).fill(0);
	for (let i = 0; i < eccLength; i++) {
		for (let j = 0; j <= i && j < locator.length; j++) evaluator[i] = (evaluator[i] as number) ^ multiply(locator[j] as number, syndromes[i - j] as number);
	}

	const derivative = locator.map((coefficient, index) => (index % 2 === 1 ? coefficient : 0)).slice(1);

	for (const position of positions) {
		const x = power(length - 1 - position);
		const xInverse = inverse(x);
		const denominator = evaluate(derivative, xInverse);
		if (denominator === 0) return -1;

		const magnitude = multiply(x, multiply(evaluate(evaluator, xInverse), inverse(denominator)));
		block[position] = (block[position] as number) ^ magnitude;
	}

	return errors;
}
