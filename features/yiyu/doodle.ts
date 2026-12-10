/** Data-only strokes for a small, real SVG doodle. No raw markup, CSS,
 * URLs, arbitrary path commands, executable attributes or external resources. */
export const DOODLE_SIZE = 256;
export const DOODLE_STROKES = 40;
export const DOODLE_POINTS = 512;
export type DoodlePoint = [number, number];
export interface DoodleStroke {
  color: string;
  width: number;
  points: DoodlePoint[];
}
export type DoodleDrawing = DoodleStroke[];
const coordinate = (n: unknown) =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= DOODLE_SIZE;

export function validDoodle(value: unknown): value is DoodleDrawing {
  if (!Array.isArray(value) || value.length < 1 || value.length > DOODLE_STROKES)
    return false;
  let count = 0;
  for (const s of value) {
    if (!s || typeof s !== "object" || Array.isArray(s) ||
        Object.keys(s).length !== 3 ||
        !Object.keys(s).every(k => ["color", "width", "points"].includes(k)) ||
        typeof s.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(s.color) ||
        !Number.isInteger(s.width) || s.width < 1 || s.width > 12 ||
        !Array.isArray(s.points) || s.points.length < 1 ||
        (count += s.points.length) > DOODLE_POINTS) return false;
    if (!s.points.every((p: unknown) => Array.isArray(p) && p.length === 2 &&
        coordinate(p[0]) && coordinate(p[1]))) return false;
  }
  return true;
}

/** The export is constructed entirely from validated numbers and hex colors.
 * Descriptions, titles and any untrusted markup are never interpolated. */
export function doodleSvg(value: unknown) {
  if (!validDoodle(value)) throw Error("涂鸦格式无效");
  const shapes = value.map(s => s.points.length === 1
    ? '<circle cx="' + s.points[0][0] + '" cy="' + s.points[0][1] +
      '" r="' + s.width / 2 + '" fill="' + s.color + '"/>'
    : '<polyline points="' + s.points.map(p => p.join(",")).join(" ") +
      '" fill="none" stroke="' + s.color + '" stroke-width="' + s.width +
      '" stroke-linecap="round" stroke-linejoin="round"/>').join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">' + shapes + '</svg>';
}
