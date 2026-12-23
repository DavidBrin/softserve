import { inScript } from "./document";

/* One isolated frame. Messages count only from this frame and with this frame's nonce. */

export type Message = { t: string } & Record<string, any>;
export interface Frame { send(m: Message): void; close(): void }

// connect-src here is for JSON modules, which count as connections.
const BASE = "default-src 'none'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; worker-src data: blob:; form-action 'none'; connect-src data: blob:";
const CDN = "https://cdn.jsdelivr.net";
export const policy = (python = false) =>
  `<meta http-equiv="Content-Security-Policy" content="${BASE}${python ? ` ${CDN}` : ""}; script-src 'unsafe-inline' data: blob:${python ? ` 'wasm-unsafe-eval' ${CDN}` : ""}">`;

export const SANDBOX = "allow-scripts allow-forms";
export const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
export const bootScript = (code: string, cfg: object) => `<script>${code.replace("CFG", () => inScript(cfg))}</script>`;

export function openFrame(srcdoc: string, id: string, onMessage: (m: Message) => void): Frame {
  const el = document.createElement("iframe");
  el.setAttribute("sandbox", SANDBOX);
  el.setAttribute("aria-hidden", "true");
  el.tabIndex = -1;
  el.title = "Test run";
  // Transparent and behind the page, not off to the side: browsers pause animation frames outside the viewport.
  el.style.cssText = "position:fixed;left:0;top:0;width:1024px;height:768px;max-width:none;border:0;opacity:0;z-index:-1;pointer-events:none";
  const listen = (e: MessageEvent) => {
    if (e.source === el.contentWindow && e.source && e.data?.ss === id && typeof e.data.t === "string") onMessage(e.data);
  };
  window.addEventListener("message", listen);
  const focused = document.activeElement;
  el.srcdoc = srcdoc;
  document.body.append(el);
  return {
    send: (m) => el.contentWindow?.postMessage({ ss: id, ...m }, "*"),
    close: () => {
      window.removeEventListener("message", listen);
      const took = document.activeElement === el;
      el.remove();
      if (took && focused instanceof HTMLElement && focused !== document.body) focused.focus({ preventScroll: true }); // the app under test grabbed it
    },
  };
}
