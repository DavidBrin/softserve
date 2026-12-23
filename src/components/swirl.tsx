import { useId } from "react";

export type SwirlState = "idle" | "pouring" | "waiting" | "halted" | "done" | "cut-short";

/** Six coils and a tip: one layer for each of the seven stages. */
const COILS = [
  { y: 183, w: 63, h: 33 }, { y: 163, w: 55, h: 31 }, { y: 144, w: 47, h: 29 },
  { y: 126, w: 39, h: 27 }, { y: 109, w: 31, h: 25 }, { y: 94, w: 23, h: 22 },
];
const TIP = "M82 86 C80 74 92 70 97 61 C100 55 98 49 104 43 C107 52 116 58 118 70 C120 82 112 88 100 89 C91 90 84 91 82 86 Z";
const TIP_RIPPLE = "M82 86 C90 84 98 79 103 70 C106 64 107 57 106 48 C109 56 116 60 118 70 C120 82 112 88 100 89 C91 90 84 91 82 86 Z";

function coil({ y, w, h }: { y: number; w: number; h: number }) {
  const l = 100 - w, r = 100 + w, t = y - h / 2, b = y + h / 2;
  return `M${l} ${y + 5} C${l - 3} ${y - 7} ${l + 12} ${t} ${l + 26} ${t} L${r - 16} ${t - 5} C${r} ${t - 5} ${r + 5} ${y - 2} ${r - 3} ${y + 5} C${r - 14} ${b} ${100 + w / 3} ${b + 2} 100 ${b + 2} C${100 - w / 2} ${b + 2} ${l + 3} ${b} ${l} ${y + 5} Z`;
}
function ripple({ y, w, h }: { y: number; w: number; h: number }) {
  const l = 100 - w, r = 100 + w, b = y + h / 2;
  return `M${l - 4} ${y + 3} C${100 - w / 3} ${y + 7} ${100 + w / 3} ${y + 2} ${r + 5} ${y - h / 2 + 2} L${r + 5} ${b + 6} L${l - 4} ${b + 6} Z`;
}

export function Swirl({ layers, state }: { layers: number; state: SwirlState }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const current = state === "done" || state === "cut-short" || state === "idle" ? -1 : layers;
  const landing = current >= 6 ? 50 : (COILS[current]?.y ?? 0) - 12;

  // How far across its coil the current layer has been laid: it never closes until the stage is over.
  const half = COILS[current]?.w ?? 10;
  const front = { "--from": `${half * 0.3}px`, "--to": `${half * 0.8}px` } as React.CSSProperties;
  const edge = (shape: string) => <g clipPath={`url(#${id}${shape})`}><path className="swirl-front swirl-line" style={front} d="M99 0 V220" /></g>;

  return (
    <svg className={`swirl swirl-${state}`} viewBox="0 0 200 284" aria-hidden="true" focusable="false" data-layers={layers} data-state={state}>
      <defs>
        {COILS.map((c, i) => <clipPath key={i} id={`${id}c${i}`}><path d={coil(c)} /></clipPath>)}
        <clipPath id={`${id}part`}><rect className="swirl-front" style={front} x="-100" y="0" width="200" height="220" /></clipPath>
        <clipPath id={`${id}tip`}><path d={TIP} /></clipPath>
        <clipPath id={`${id}stream`}><rect x="91" y="22" width="18" height={Math.max(0, landing - 14)} /></clipPath>
        <clipPath id={`${id}cup`}><path d="M46 206 H154 L142 272 Q141 278 135 278 H65 Q59 278 58 272 Z" /></clipPath>
      </defs>

      <g className="swirl-nozzle"><path d="M70 0 H130 V11 Q130 15 126 16 L115 19 V26 H85 V19 L74 16 Q70 15 70 11 Z" /></g>

      {state === "pouring" && (
        <g clipPath={`url(#${id}stream)`}>
          <rect className="swirl-vanilla-flat" x="91" y="20" width="18" height="200" />
          <path className="swirl-stream" d={`M91 -28 ${Array.from({ length: 12 }, (_, i) => `q18 ${7} 9 ${14} q-9 7 -9 14`).join(" ")}`} />
          <path className="swirl-line" d="M91 20 V220 M109 20 V220" />
        </g>
      )}

      <g className="swirl-ice">
        {COILS.map((c, i) => {
          if (i > layers || (i === layers && current !== i)) return <path key={i} className="swirl-ghost" d={coil(c)} />;
          return (
            <g key={i} clipPath={i === current ? `url(#${id}part)` : undefined}>
              <path className="swirl-vanilla-flat" d={coil(c)} />
              <path className="swirl-ripple" d={ripple(c)} clipPath={`url(#${id}c${i})`} />
              <path className="swirl-line" d={coil(c)} />
              {i === current && edge(`c${i}`)}
            </g>
          );
        })}
        {layers < 7 && current !== 6 ? <path className="swirl-ghost" d={TIP} /> : (
          <g clipPath={current === 6 ? `url(#${id}part)` : undefined}>
            <path className="swirl-vanilla-flat" d={TIP} /><path className="swirl-ripple" d={TIP_RIPPLE} /><path className="swirl-line" d={TIP} />{current === 6 && edge("tip")}
          </g>
        )}
      </g>

      <path className="swirl-wafer" d="M46 206 H154 L142 272 Q141 278 135 278 H65 Q59 278 58 272 Z" />
      <path className="swirl-grid" clipPath={`url(#${id}cup)`} d="M40 226 L92 284 M52 204 L124 284 M80 204 L150 282 M110 204 L160 260 M160 226 L108 284 M148 204 L76 284 M120 204 L50 282 M90 204 L40 260" />
      <path className="swirl-line" d="M46 206 H154 L142 272 Q141 278 135 278 H65 Q59 278 58 272 Z" />
      <rect className="swirl-rim" x="37" y="194" width="126" height="15" rx="5" />
    </svg>
  );
}
