/** A point in image or module coordinates. */
export interface Point {
    /** Horizontal coordinate. */
    x: number;
    /** Vertical coordinate. */
    y: number;
}
/** Returns the Euclidean distance between two points. */
export declare function distance(a: Point, b: Point): number;
/** Maps one plane's coordinates to another through a perspective transform. */
export type Transform = (x: number, y: number) => Point;
/** Finds the perspective mapping between four corresponding corner points. */
export declare function perspective(from: [Point, Point, Point, Point], to: [Point, Point, Point, Point]): Transform | null;
