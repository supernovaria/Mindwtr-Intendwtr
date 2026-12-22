// The slime, as SVG markup from a few numbers: no images, no filters. One
// outline (a sheet with hanging drips) is drawn as a shadow plus three offset
// copies clipped to itself, which gives the rim, the darker lower edge and the
// body, and then shine strokes on top.

const f = (n: number) => Math.round(n * 10) / 10;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

interface Drip {
  x: number;
  /** Bulb radius. */
  r: number;
  /** Neck width as a share of the bulb. */
  n: number;
  len: number;
  lean: number;
}
interface Outline {
  d: string;
  shine: [string, string];
  glow: [string, string];
}

/** Lower edge of the goop, left to right, hanging from the line `top(x)`. */
function contour(drips: Drip[], top: (x: number) => number, x0: number, x1: number): Outline {
  let d = '';
  const shine: [string, string] = ['', ''];
  const glow: [string, string] = ['', ''];
  const mids = drips.slice(0, -1).map((a, i) => {
    const b = drips[i + 1];
    const m = (a.x + a.r + b.x - b.r) / 2;
    return { x: m, y: top(m) };
  });
  drips.forEach((k, i) => {
    const a = i ? mids[i - 1] : { x: x0, y: top(x0) };
    const b = mids[i] ?? { x: x1, y: top(x1) };
    const r = k.r;
    const len = Math.max(k.len, 0.01);
    const tip = Math.max(a.y, b.y) + len;
    const bulb = Math.min(r, len * 0.5); // short drips are shallow humps
    const long = clamp((len - 2.2 * r) / (3 * r)); // 0 a hump, 1 a string with a bulb
    const n = r * lerp(1, k.n, smooth(long));
    const lx = k.x - k.lean;
    const by = tip - bulb;
    const ny = lerp(by, by - r * 2, smooth(long));
    const sL = Math.max(lx - n - a.x, 2);
    const sR = Math.max(b.x - (lx + n), 2);
    const fl = Math.min(Math.max(ny - a.y, 1) * 0.8, sL * 1.5 + 10);
    const fr = Math.min(Math.max(ny - b.y, 1) * 0.8, sR * 1.5 + 10);
    const c = 0.5523;
    // Out of the sheet, down the neck, round the bulb, and back up.
    d += `C${f(a.x + sL * 0.62)} ${f(a.y)} ${f(lx - n)} ${f(a.y + fl * 0.35)} ${f(lx - n)} ${f(a.y + fl)}`;
    d += `C${f(lx - n)} ${f(lerp(a.y + fl, ny, 0.5))} ${f(k.x - n)} ${f(lerp(a.y + fl, ny, 0.6))} ${f(k.x - n)} ${f(ny)}`;
    d += `C${f(k.x - n)} ${f(lerp(ny, by, 0.5))} ${f(k.x - r)} ${f(lerp(ny, by, 0.55))} ${f(k.x - r)} ${f(by)}`;
    d += `C${f(k.x - r)} ${f(by + bulb * c)} ${f(k.x - r * c)} ${f(tip)} ${f(k.x)} ${f(tip)}`;
    d += `C${f(k.x + r * c)} ${f(tip)} ${f(k.x + r)} ${f(by + bulb * c)} ${f(k.x + r)} ${f(by)}`;
    d += `C${f(k.x + r)} ${f(lerp(ny, by, 0.55))} ${f(k.x + n)} ${f(lerp(ny, by, 0.5))} ${f(k.x + n)} ${f(ny)}`;
    d += `C${f(k.x + n)} ${f(lerp(b.y + fr, ny, 0.6))} ${f(lx + n)} ${f(lerp(b.y + fr, ny, 0.5))} ${f(lx + n)} ${f(b.y + fr)}`;
    d += `C${f(lx + n)} ${f(b.y + fr * 0.35)} ${f(b.x - sR * 0.62)} ${f(b.y)} ${f(b.x)} ${f(b.y)}`;
    if (len < 14) return;
    const w = r < 17 ? 0 : 1;
    const nx = k.x - n * 0.45;
    const bx = k.x - r * 0.52;
    const y0 = lerp(by - bulb * 0.25, lerp(a.y + fl, ny, 0.55), smooth(long));
    shine[w] += `M${f(nx)} ${f(y0)}C${f(nx)} ${f(lerp(y0, by, 0.6))} ${f(bx)} ${f(lerp(y0, by, 0.7))} ${f(bx)} ${f(by)}Q${f(bx)} ${f(by + bulb * 0.3)} ${f(k.x - r * 0.36)} ${f(by + bulb * 0.5)}`;
    if (long > 0.6) shine[w] += `M${f(lerp(lx, k.x, 0.4) - n * 0.45)} ${f(y0 - r * 0.9)}v${f(-r * 0.5)}`;
    glow[w] += `M${f(k.x + r * 0.6)} ${f(by + bulb * 0.02)}Q${f(k.x + r * 0.56)} ${f(by + bulb * 0.5)} ${f(k.x + r * 0.1)} ${f(by + bulb * 0.62)}`;
  });
  return { d, shine, glow };
}

function paint(id: string, { d, shine, glow }: Outline, scale: number, gradient: [number, number], extra = ''): string {
  const s = scale;
  return (
    `<defs><path id="${id}" d="${d}"/><clipPath id="${id}c"><use href="#${id}"/></clipPath>` +
    `<linearGradient id="${id}g" x1="0" y1="${f(gradient[0])}" x2="0" y2="${f(gradient[1])}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#a6c506"/><stop offset=".35" stop-color="#b9d912"/><stop offset="1" stop-color="#c8e52c"/></linearGradient></defs>` +
    `<use href="#${id}" transform="translate(${2 * s} ${7 * s})" fill="#3f4d00" opacity=".12"/>` +
    `<g clip-path="url(#${id}c)"><use href="#${id}" fill="#677f00"/><use href="#${id}" transform="translate(${-1.4 * s} ${-2.6 * s})" fill="#90ad00"/><use href="#${id}" transform="translate(${-3.6 * s} ${-7 * s})" fill="url(#${id}g)"/>${extra}` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${glow[0]}" stroke="#e2f765" stroke-width="${2.2 * s}" opacity=".8"/><path d="${glow[1]}" stroke="#e2f765" stroke-width="${5 * s}" opacity=".75"/><path d="${shine[0]}" stroke="#f6ffc4" stroke-width="${2.2 * s}"/><path d="${shine[1]}" stroke="#f6ffc4" stroke-width="${4.6 * s}"/></g></g>`
  );
}

const bubble = (x: number, y: number, r: number) =>
  `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="#d7ef55" fill-opacity=".45" stroke="#7f9a00" stroke-opacity=".55" stroke-width="1.2"/><path d="M${f(x - r * 0.55)} ${f(y - r * 0.05)}A${f(r * 0.58)} ${f(r * 0.58)} 0 0 1 ${f(x - r * 0.02)} ${f(y - r * 0.56)}" fill="none" stroke="#fbffe0" stroke-width="${f(Math.max(1.3, r * 0.2))}" stroke-linecap="round"/>`;
const sheen = (x: number, y: number, w: number, h: number, rot = 0) =>
  `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${w}" ry="${h}" transform="rotate(${rot} ${f(x)} ${f(y)})" fill="#eaff8a" opacity=".55"/>`;

/** Window drips as laid out on a 1200-wide canvas: x, bulb radius, neck, full length, lean, and the level it starts to grow at. */
const WINDOW: [number, number, number, number, number, number][] = [
  [22, 30, 0.62, 455, 0, 0], [84, 13, 0.5, 214, 3, 0.25], [136, 25, 0.66, 322, -5, 0.12], [210, 19, 0.7, 118, 2, 0.3],
  [262, 36, 0.76, 206, 4, 0.05], [326, 11, 0.5, 92, 0, 0.45], [388, 24, 0.85, 54, 0, 0.2], [470, 15, 0.7, 30, 0, 0.5],
  [532, 32, 0.85, 62, -3, 0.1], [606, 10, 0.5, 98, 0, 0.4], [668, 21, 0.8, 38, 0, 0.3], [752, 28, 0.8, 70, 3, 0.15],
  [812, 12, 0.55, 136, -2, 0.35], [884, 22, 0.75, 84, 0, 0.25], [946, 38, 0.72, 238, -6, 0], [1014, 13, 0.5, 372, 4, 0.2],
  [1068, 20, 0.7, 176, 0, 0.3], [1122, 29, 0.64, 300, 5, 0.08], [1180, 24, 0.6, 520, 0, 0.02],
];

/** Area the drips must stay out of (the question), in canvas units: they stop above `y` between `x0` and `x1`. */
export interface KeepClear {
  x0: number;
  x1: number;
  y: number;
}

/**
 * Goop hanging from the top of a `width` × `height` canvas. `level`: 1 slimy to 0 gone.
 * `flood`: 0 to 1 lowers the whole sheet past the bottom. Drips keep their size
 * and spread over the width.
 */
export function windowGoop(id: string, level: number, flood: number, width: number, height: number, clear?: KeepClear): string {
  if (level <= 0 && flood <= 0) return '';
  const sheet = lerp(-26, 84, Math.pow(clamp(level), 0.55)) + flood * (height + 160);
  const top = (x: number) => {
    const u = (x / width) * 2 - 1;
    return sheet + level * (46 * u * u) + level * 5 * Math.sin(x / 61);
  };
  const wide = width / 1200;
  const drips = WINDOW.map(([at, r, n, full, lean, from]) => {
    const x = at * wide;
    const g = clamp((level - from * 0.8) / (1 - from * 0.8));
    const radius = r * lerp(0.55, 1, Math.sqrt(g));
    let len = full * smooth(g) * lerp(1, 0.45, flood);
    if (clear && x + r > clear.x0 - 14 && x - r < clear.x1 + 14) {
      const room = Math.min(len, Math.max(0, clear.y - 18 - top(x) + flood * (height + 160)));
      len = lerp(room, len, clamp(flood * 4));
    }
    return { x, r: radius, n, lean: lean * g, len };
  });
  const c = contour(drips, top, -20, width + 22);
  const extra =
    level > 0.3
      ? bubble(168 * wide, sheet - 44, 9) + bubble(190 * wide, sheet - 30, 5) + bubble(702 * wide, sheet - 34, 7) + bubble(1040 * wide, sheet - 28, 10) + bubble(1064 * wide, sheet - 46, 5) + bubble(452 * wide, sheet - 52, 5) +
        sheen(330 * wide, sheet - 44, 62, 5, -2) + sheen(416 * wide, sheet - 42, 11, 4) + sheen(842 * wide, sheet - 46, 46, 4.5, 2) + sheen(560 * wide, sheet - 24, 26, 3.5, -1)
      : '';
  return paint(id, { ...c, d: `M-20 -40V${f(top(-20))}${c.d}V-40Z` }, 1, [Math.min(0, sheet - 90), sheet + 420], extra);
}

/** Button drips: x as a share of the width, radius, neck, length at rest, on hover, and overflowing. */
const BUTTON: [number, number, number, number, number, number][] = [
  [0.67, 4, 0.6, 2, 9, 84], [0.72, 7.5, 0.8, 5, 17, 40], [0.775, 4, 0.5, 4, 33, 120], [0.83, 9.5, 0.8, 8, 25, 58],
  [0.885, 4.5, 0.5, 5, 49, 140], [0.935, 8.5, 0.68, 12, 37, 92], [0.978, 5, 0.55, 8, 61, 66],
];
const OVERFLOW: [number, number, number, number, number, number][] = [
  [0.05, 7, 0.6, 0, 0, 70], [0.12, 11, 0.7, 0, 0, 38], [0.2, 5, 0.5, 0, 0, 96], [0.28, 12, 0.75, 0, 0, 30],
  [0.36, 6, 0.5, 0, 0, 64], [0.44, 10, 0.7, 0, 0, 44], [0.52, 5, 0.5, 0, 0, 110], [0.6, 11, 0.75, 0, 0, 36],
];

/** Goop over a button's top right corner. `droop`: 0 at rest, 1 on hover. `over`: 0 to 1 swallows the button. */
export function buttonGoop(id: string, w: number, h: number, droop: number, over: number): string {
  const small = clamp(w / 300, 0.5, 1); // narrow buttons get finer drips
  const x0 = lerp(w * 0.6, -3, over);
  const thick = lerp(lerp(6, 11, droop) * small, h + 10, over);
  const top = (x: number) =>
    over ? thick + 1.2 * Math.sin(x / 13) : lerp(0.5, thick, smooth(clamp((x - x0 - 6) / (64 * small)))) + 1.1 * Math.sin(x / 13) * clamp((x - x0) / 60);
  const drips = (over ? [...OVERFLOW, ...BUTTON] : BUTTON).map(([u, r, n, rest, hover, full]) => ({
    x: u * w,
    r: r * small * lerp(lerp(0.8, 1, droop), 1.25, over),
    n,
    len: lerp(lerp(rest, hover, droop), full, over) * small,
    lean: 0,
  }));
  const c = contour(drips.filter((k) => k.x > x0), top, x0, w + 2);
  const d =
    `M${f(x0)} ${over ? `4V${f(top(x0))}` : `-2.5Q${f(x0 - 4)} -1 ${f(x0)} ${f(top(x0))}`}${c.d}` +
    `Q${w + 4} ${f(top(w) * 0.4)} ${w + 2} 2Q${w} -4 ${w - 9} -4` +
    (over ? `H${f(x0 + 9)}Q${f(x0)} -4 ${f(x0)} 4Z` : `Q${f(w * 0.86)} -6 ${f(w * 0.76)} -4T${f(x0)} -2.5Z`);
  return paint(id, { ...c, d }, 0.5, [0, h * (1 + over * 2)]);
}
