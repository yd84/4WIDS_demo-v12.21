// World coordinates are east/north. Three.js uses (east, elevation, -north).
export const START_HEADING = .88 + Math.PI / 2;
export const GRID = .32;
const c = Math.cos(START_HEADING), s = Math.sin(START_HEADING);
export function routeToWorld(f, l) { return {X: c*f-s*l, Y:s*f+c*l}; }
export function worldToRoute(X,Y) { return {f:c*X+s*Y,l:-s*X+c*Y}; }
