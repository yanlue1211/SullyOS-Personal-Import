import workerSource from "./themeWorker.bundle.js?raw";
import rendererSource from "./renderBootstrap.js?raw";
import { readDesign, type Design } from "./schema";
export const YIYU_SANDBOX = "allow-scripts";
export const METHODS = [
  "getSpace",
  "list",
  "openItem",
  "openActions",
  "photoPreview", // trusted renderer only; never forwarded from theme worker
  "openDoodleOriginal", // trusted expanded artwork button only
  "doodlePreview", // trusted renderer only; validated static SVG as an inert image
  "openView",
  "reportError",
  "reportReady",
] as const;
export function readRpc(value: unknown) {
  const v = value as any;
  try {
    if (
      !v ||
      typeof v !== "object" ||
      !/^\d{1,10}$/.test(v.id) ||
      !METHODS.includes(v.method) ||
      !Array.isArray(v.args) ||
      v.args.length > 1 ||
      JSON.stringify(v).length > 4000
    )
      return;
    return v as { id: string; method: (typeof METHODS)[number]; args: any[] };
  } catch {
    return;
  }
}
/** Only trusted boot code runs in the iframe. Theme JS runs in a CSP-confined
 * dedicated worker and can send only filtered DOM snapshots or narrow RPCs. */
export function buildDocument(design: Design, session: string) {
  const safeDesign = readDesign(design);
  const nonce = session.replace(/[^a-zA-Z0-9]/g, '') || 'preview';
  const csp = `default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; media-src 'none'; font-src 'none'; connect-src 'none'; worker-src blob:; child-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const config = JSON.stringify({ session, design: safeDesign, worker: workerSource }).replace(/</g, "\\u003c");
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp +
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;min-height:100%;font-family:system-ui}*{box-sizing:border-box}img,video,svg{max-width:100%}button{touch-action:manipulation}</style><style id="yy-style"></style></head><body><div id="yy-root"></div><script nonce="' + nonce + '">' + rendererSource + '\nstartYiyuRenderer(' + config + ');</script></body></html>';
}
