import type { Item } from "./schema";
import {validDoodle,validDrawingCaption,type DoodleArtwork} from "./doodle";
export type Action =
  | {
      action: "leave";
      items: Array<{ type: Item["type"]; title?: string; text: string; drawing?: DoodleArtwork; caption?:string }>;
    }
  | {
      action: "browse";
      view?: "current" | "history";
      cursor?: [number, string];
      query?: string;
    }
  | { action: "read"; ids: string[] }
  | {
      action: "pin" | "unpin" | "archive" | "display" | "collect" | "uncollect";
      id: string;
    };
export function readAction(value: unknown): Action {
  const v = value as any;
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("一隅动作格式无效");
  if (v.action === "browse") {
    if (
      (v.view !== undefined && !["current", "history"].includes(v.view)) ||
      (v.query !== undefined &&
        (typeof v.query !== "string" || v.query.length > 200)) ||
      (v.cursor !== undefined &&
        (!Array.isArray(v.cursor) ||
          v.cursor.length !== 2 ||
          !Number.isFinite(v.cursor[0]) ||
          typeof v.cursor[1] !== "string" ||
          v.cursor[1].length > 1000))
    )
      throw Error("目录参数无效");
    return { action: "browse", view: v.view, cursor: v.cursor, query: v.query };
  }
  if (v.action === "leave") {
    if (!Array.isArray(v.items) || !v.items.length || v.items.length > 5)
      throw Error("每次可留下1至5件内容");
    const items = v.items.map((i: any) => {
      if (
        !i ||
        !["text", "photo", "video", "doodle", "object"].includes(i.type) ||
        typeof i.text !== "string" ||
        !i.text.trim() ||
        i.text.length > 16000 ||
        (i.drawing !== undefined && (i.type !== "doodle" || !validDoodle(i.drawing))) ||
        (i.caption!==undefined&&(i.type!=="doodle"||!i.drawing||!validDrawingCaption(i.caption))) ||
        (i.title !== undefined &&
          (typeof i.title !== "string" || i.title.length > 300))
      )
        throw Error("一隅内容格式无效或媒体类型尚未支持");
      return { type: i.type, text: i.text, title: i.title || "", ...(i.drawing !== undefined ? {drawing:i.drawing} : {}),...(i.caption!==undefined?{caption:i.caption}: {}) };
    });
    return { action: "leave", items };
  }
  if (v.action === "read") {
    if (
      !Array.isArray(v.ids) ||
      !v.ids.length ||
      v.ids.length > 4 ||
      v.ids.some((id: any) => typeof id !== "string" || id.length > 1000) ||
      new Set(v.ids).size !== v.ids.length
    )
      throw Error("每次可读取1至4件内容");
    return { action: "read", ids: v.ids };
  }
  if (
    ["pin", "unpin", "archive", "display", "collect", "uncollect"].includes(
      v.action,
    ) &&
    typeof v.id === "string" &&
    v.id.length <= 1000
  )
    return { action: v.action, id: v.id } as Action;
  throw Error("不支持的一隅动作");
}
