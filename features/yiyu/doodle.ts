import {isStaticDrawing, staticDrawingSvg, type StaticDrawing} from "./staticDrawing";
/** Legacy User/Char hand strokes remain unchanged. Static Char artwork is
 * independently validated by the shared staticDrawing parser. */
export const DOODLE_SIZE = 256;
export const DOODLE_STROKES = 40;
export const DOODLE_POINTS = 512;
export type DoodlePoint = [number, number];
export interface DoodleStroke {
  shape?: "ellipse"|"curve"|"polygon";
  fill?: string;
  opacity?: number;
  layer?: number;
  sketch?: boolean;
  ratio?: "wide"|"tall";
  color: string;
  width: number;
  points: DoodlePoint[];
}
export type DoodleDrawing = DoodleStroke[];
export type DoodleArtwork = DoodleDrawing | StaticDrawing;
/** Optional short human-facing line; never inferred from the actual description. */
export function validDrawingCaption(value:unknown):value is string {
  return typeof value==="string"&&Array.from(value).length<=120&&!/[\x00-\x1f\x7f]/.test(value);
}
export function hasRealCharDrawing(i:{type:string;author:string;drawing?:unknown}){
  return i.type==="doodle"&&i.author==="char"&&validDoodle(i.drawing);
}
const coordinate = (n: unknown) =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= DOODLE_SIZE;

export function validDoodle(value: unknown): value is DoodleArtwork {
  if(!Array.isArray(value))return isStaticDrawing(value);
  if (value.length < 1 || value.length > DOODLE_STROKES)
    return false;
  let count = 0;
  for (const s of value) {
    if (!s || typeof s !== "object" || Array.isArray(s) ||
        (s.shape!==undefined && !["ellipse","curve","polygon"].includes(s.shape)) ||
        (s.fill!==undefined && (typeof s.fill!=="string"||!/^#[0-9a-f]{6}$/i.test(s.fill))) ||
        (s.opacity!==undefined && (!Number.isFinite(s.opacity)||s.opacity<0||s.opacity>1)) ||
        (s.layer!==undefined && (!Number.isInteger(s.layer)||Math.abs(s.layer)>40)) ||
        (s.sketch!==undefined && typeof s.sketch!=="boolean") ||
        (s.ratio!==undefined && !["wide","tall"].includes(s.ratio)) ||
        !Object.keys(s).every(k => ["color","width","points","shape","fill","opacity","layer","sketch","ratio"].includes(k)) ||
        typeof s.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(s.color) ||
        !Number.isInteger(s.width) || s.width < 1 || s.width > 12 ||
        !Array.isArray(s.points) || s.points.length < 1 ||
        (s.shape==="ellipse" && s.points.length!==2) ||
        (s.shape==="curve" && s.points.length!==4) ||
        (s.shape==="polygon" && s.points.length<3) ||
        (count += s.points.length) > DOODLE_POINTS) return false;
    if (!s.points.every((p: unknown) => Array.isArray(p) && p.length === 2 &&
        coordinate(p[0]) && coordinate(p[1]))) return false;
  }
  return true;
}

/** Export only validated/reconstructed markup, never descriptions, titles or raw unchecked SVG. */
export function doodleSvg(value: unknown) {
  if (!validDoodle(value)) throw Error("涂鸦格式无效");
  if(!Array.isArray(value))return staticDrawingSvg(value.svg);
  const [w,h]=value[0].ratio==="wide"?[384,256]:value[0].ratio==="tall"?[256,384]:[256,256];
  const shapes=[...value].sort((a,b)=>(a.layer??0)-(b.layer??0)).map(s=>{
    const points=s.points.map(([x,y])=>[x*w/256,y*h/256]);
    const [a,b]=points;
    const coords=points.map(p=>p.join(",")).join(" ");
    const attrs=`fill="${s.fill??"none"}" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"`;
    const shape=s.shape==="ellipse"
      ? `<ellipse cx="${(a[0]+b[0])/2}" cy="${(a[1]+b[1])/2}" rx="${Math.abs(b[0]-a[0])/2}" ry="${Math.abs(b[1]-a[1])/2}" ${attrs}/>`
      : s.shape==="curve" ? `<path d="M${a.join(",")} C${points.slice(1).map(p=>p.join(",")).join(" ")}" ${attrs}/>`
      : points.length===1 ? `<circle cx="${a[0]}" cy="${a[1]}" r="${s.width/2}" fill="${s.color}"/>`
      : `<${s.shape==="polygon"?"polygon":"polyline"} points="${coords}" ${attrs}/>`;
    return `<g opacity="${s.opacity??1}">${shape}${s.sketch?'<g opacity=".32" transform="translate(1 -1) rotate(.6 128 128)">'+shape+'</g>':""}</g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${shapes}</svg>`;
}
