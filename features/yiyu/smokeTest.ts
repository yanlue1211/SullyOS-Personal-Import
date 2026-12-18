import { buildDocument, YIYU_SANDBOX, readRpc } from "./runner";
import type { Design, Item } from "./schema";
/** Empty-data startup observation, never a claim that all interactions or visual quality were verified. */
export function smokeTest(
  design: Design,
  signal: AbortSignal,
  sampleItems?: Item[],
): Promise<{ at: number; errors: string[]; notes: string }> {
  signal.throwIfAborted();
  if (typeof document === "undefined")
    return Promise.reject(Error("当前没有浏览器预览环境"));
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe"),
      session = crypto.randomUUID(),
      errors: string[] = [];
    let port: MessagePort | undefined,
      timer: ReturnType<typeof setTimeout>,
      ready = false,
      finished = false,
      loads = 0,
      count = 0;
    const cleanup = () => {
      clearTimeout(timer);
      port?.close();
      frame.remove();
      signal.removeEventListener("abort", abort);
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve({
        at: Date.now(),
        errors: errors.slice(0, 20),
        notes: ready
          ? (sampleItems ? "合成物件启动观察完成；不代表全部交互或视觉效果已验收。" : "空数据启动观察完成；不代表全部交互或视觉效果已验收。")
          : "尚未完成启动观察。",
      });
    };
    const abort = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(signal.reason || new DOMException("预览取消", "AbortError"));
    };
    frame.setAttribute("sandbox", YIYU_SANDBOX);
    frame.referrerPolicy = "no-referrer";
    frame.style.cssText =
      "position:fixed;left:0;top:0;width:360px;height:640px;border:0;pointer-events:none;opacity:0.001;z-index:2147483647";
    frame.setAttribute("aria-hidden", "true");
    frame.allow = "camera 'none'; microphone 'none'; geolocation 'none'";
    frame.onload = () => {
      if (finished) return;
      if (++loads > 1) {
        errors.push("美化尝试离开当前场景，运行已停止");
        finish();
        return;
      }
      const c = new MessageChannel();
      port = c.port1;
      port.onmessage = (e) => {
        const r = readRpc(e.data);
        if (!r || ++count > 60) {
          errors.push("预览接口请求异常");
          finish();
          return;
        }
        let value: unknown;
        if (r.method === "reportError") {
          errors.push(String(r.args[0]).slice(0, 2000));
          value = true;
        } else if (r.method === "reportReady") {
          if (!ready) {
            ready = true;
            clearTimeout(timer);
            timer = setTimeout(finish, 800);
          }
          value = true;
        } else if (r.method === "getSpace")
          value = { name: design.name, description: design.description, view:"current", capacity:design.sceneCapacity ?? 20, charName:"" };
        else if (r.method === "list") value = { items: sampleItems || [] };
        else if (r.method === "photoPreview") value = null;
        else {
          port?.postMessage({
            id: r.id,
            ok: false,
            error: "预览不读取私人内容或执行操作",
          });
          return;
        }
        port?.postMessage({ id: r.id, ok: true, value });
      };
      frame.contentWindow?.postMessage({ yiyuSession: session }, "*", [
        c.port2,
      ]);
    };
    signal.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => {
      errors.push("启动观察超时");
      finish();
    }, 5000);
    try {
      frame.srcdoc = buildDocument(design, session);
      document.body.append(frame);
    } catch (e) {
      finished = true;
      cleanup();
      reject(e);
    }
  });
}
