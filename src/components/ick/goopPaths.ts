// The slime, as SVG markup from a few numbers: flat colours, round ends, no
// outlines, gradients or filters. Two layers of drips (a darker one behind),
// and a highlight on the longer ones. Two looks: drips hanging from the top,
// and a slimed window that is wiped clean stripe by stripe.

const f = (n: number) => Math.round(n * 10) / 10;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

export const SLIME = { main: '#bfe320', back: '#93bd0c', deep: '#7ba304', shine: '#e6fa8c', dot: '#a9d012' };

interface Drip {
  x: number;
  /** Half its width. */
  r: number;
  len: number;
}

/** Lower edge of a sheet of slime, left to right: capsules with a round arch between neighbours. */
function edge(drips: Drip[], top: (x: number) => number, x0: number, x1: number): string {
  const c = 0.5523;
  const mid = drips.slice(0, -1).map((a, i) => (a.x + a.r + drips[i + 1].x - drips[i + 1].r) / 2);
  let d = '';
  drips.forEach((k, i) => {
    const ax = i ? mid[i - 1] : x0;
    const bx = mid[i] ?? x1;
    const ay = top(ax);
    const by = top(bx);
    const tip = Math.max(ay, by) + Math.max(k.len, 0.01);
    const ry = Math.min(k.r, k.len / 2);
    const gl = Math.max(k.x - k.r - ax, 0);
    const gr = Math.max(bx - k.x - k.r, 0);
    const al = Math.min(gl, k.len / 2, 26); // arch radius on the left, and on the right
    const ar = Math.min(gr, k.len / 2, 26);
    const l = k.x - k.r;
    const r = k.x + k.r;
    d += `L${f(l - al)} ${f(ay)}C${f(l - al * (1 - c))} ${f(ay)} ${f(l)} ${f(ay + al * (1 - c))} ${f(l)} ${f(ay + al)}V${f(tip - ry)}`;
    d += `C${f(l)} ${f(tip - ry * (1 - c))} ${f(k.x - k.r * c)} ${f(tip)} ${f(k.x)} ${f(tip)}S${f(r)} ${f(tip - ry * (1 - c))} ${f(r)} ${f(tip - ry)}`;
    d += `V${f(by + ar)}C${f(r)} ${f(by + ar * (1 - c))} ${f(r + ar * (1 - c))} ${f(by)} ${f(r + ar)} ${f(by)}L${f(bx)} ${f(by)}`;
  });
  return d;
}

/** One rounded stroke and a dot, on the lit side of each longer drip. */
function shine(drips: Drip[], top: (x: number) => number): string {
  let d = '';
  let w = 0;
  for (const k of drips) {
    if (k.r < 6 || k.len < k.r * 2.4) continue;
    const x = k.x - k.r * 0.42;
    const y = top(k.x) + k.len - k.r * 1.05;
    const long = Math.min(k.len * 0.28, 70);
    w = k.r * 0.3;
    d += `<path d="M${f(x)} ${f(y)}v${f(-long)}M${f(x)} ${f(y - long - k.r * 0.75)}v-.1" stroke-width="${f(w)}"/>`;
  }
  return d && `<g fill="none" stroke="${SLIME.shine}" stroke-linecap="round">${d}</g>`;
}

const dots = (list: [number, number, number][]) => list.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${SLIME.dot}"/>`).join('');

/** Drips on a 1200-wide canvas: x, half width, full length, and the level each starts to grow at. */
const FRONT: [number, number, number, number][] = [
  [14, 36, 430, 0], [96, 19, 176, 0.25], [166, 31, 306, 0.1], [240, 17, 112, 0.35], [316, 38, 204, 0.05], [396, 17, 84, 0.4],
  [470, 28, 58, 0.2], [556, 20, 98, 0.35], [636, 34, 52, 0.1], [722, 18, 92, 0.4], [798, 30, 66, 0.15], [878, 19, 148, 0.3],
  [956, 40, 246, 0], [1036, 17, 330, 0.2], [1104, 28, 168, 0.3], [1184, 36, 500, 0.02],
];
const BEHIND: [number, number, number, number][] = [
  [58, 24, 286, 0.1], [130, 16, 128, 0.3], [206, 26, 214, 0.15], [280, 18, 150, 0.2], [356, 22, 128, 0.2], [434, 24, 92, 0.25],
  [516, 26, 78, 0.2], [598, 18, 92, 0.3], [684, 26, 86, 0.2], [762, 20, 110, 0.3], [840, 24, 118, 0.2], [916, 22, 190, 0.2],
  [998, 22, 236, 0.1], [1068, 24, 272, 0.15], [1144, 26, 330, 0.1],
];
/** Drops that have let go: x, how far under the drip there, size. */
const LOOSE: [number, number, number][] = [[166, 372, 9], [956, 312, 11], [96, 226, 6]];

/** Area the drips must stay out of (the question), in canvas units: they stop above `y` between `x0` and `x1`. */
export interface KeepClear {
  x0: number;
  x1: number;
  y: number;
}

/**
 * Slime hanging from the top of a `width` × `height` canvas. `level`: 1 slimy to 0 gone.
 * `flood`: 0 to 1 lowers the whole sheet past the bottom.
 */
export function dripGoop(level: number, flood: number, width: number, height: number, clear?: KeepClear): string {
  if (level <= 0 && flood <= 0) return '';
  const drop = flood * (height + 160);
  const sheet = lerp(-40, 66, Math.pow(clamp(level), 0.55)) + drop;
  const wide = width / 1200;
  const top = (extra: number) => (x: number) => {
    const u = (x / width) * 2 - 1;
    return sheet + extra * Math.min(1, level) + Math.max(0, level) * 34 * u * u;
  };
  const grow = (list: [number, number, number, number][], line: (x: number) => number): Drip[] =>
    list.map(([at, r, full, from]) => {
      const x = at * wide;
      const g = clamp((level - from * 0.8) / (1 - from * 0.8), 0, 1.1);
      let len = full * smooth(Math.min(g, 1)) * (g > 1 ? g : 1) * lerp(1, 0.45, flood);
      if (clear && x + r > clear.x0 - 14 && x - r < clear.x1 + 14) {
        const room = Math.min(len, Math.max(0, clear.y - 20 - line(x) + drop));
        len = lerp(room, len, clamp(flood * 4));
      }
      return { x, r: r * lerp(0.6, 1, Math.sqrt(clamp(g))), len };
    });
  const front = top(0);
  const back = top(16);
  const a = grow(FRONT, front);
  const b = grow(BEHIND, back);
  const sheetPath = (d: Drip[], line: (x: number) => number, fill: string) => `<path fill="${fill}" d="M-60 -60V${f(line(-60))}${edge(d, line, -60, width + 60)}V-60Z"/>`;
  const loose = level > 0.55 && !flood
    ? LOOSE.map(([x, y, r]) => `<circle cx="${f(x * wide)}" cy="${f(front(x * wide) + y * smooth(clamp(level)))}" r="${r}" fill="${SLIME.main}"/>`).join('')
    : '';
  const spots = level > 0.3 ? dots([[150 * wide, sheet - 22, 9], [178 * wide, sheet - 40, 5], [528 * wide, sheet - 30, 7], [830 * wide, sheet - 26, 10], [856 * wide, sheet - 46, 5], [1090 * wide, sheet - 20, 7]]) : '';
  return sheetPath(b, back, SLIME.back) + sheetPath(a, front, SLIME.main) + loose + spots + shine(a, front);
}

// ---- The slimed window, wiped stripe by stripe. Always drawn at 1200 × 820. ----

/** Middle of each pass at x = 600, how much it bows, and which way it goes. */
const PASSES: [number, number, 1 | -1][] = [[-64, -22, 1], [94, -26, -1], [252, -20, 1], [410, -28, -1], [568, -22, 1], [726, -26, -1], [884, -20, 1]];
/** The order they are wiped in: spread out, so it looks cleaner everywhere at once. */
const ORDER = [1, 4, 2, 5, 3, 0, 6];
export const WIPES = PASSES.length;
const PASS = 176;
const RISE = 0.18;

const passPath = ([y, bow, dir]: [number, number, 1 | -1], dy = 0) => {
  const a = `-140 ${f(y + dy + 740 * RISE)}`;
  const b = `1340 ${f(y + dy - 740 * RISE)}`;
  const m = `600 ${f(y + dy + bow * 2)}`;
  return dir > 0 ? `M${a}Q${m} ${b}` : `M${b}Q${m} ${a}`;
};

const CURTAIN: [number, number, number][] = [
  [20, 34, 330], [98, 19, 150], [170, 32, 236], [246, 18, 92], [322, 38, 128], [402, 18, 60], [476, 30, 96], [558, 20, 150],
  [636, 34, 80], [716, 18, 120], [796, 34, 150], [876, 19, 76], [954, 38, 178], [1034, 18, 290], [1106, 30, 150], [1182, 34, 380],
];
/** x, where it begins, half width, length. */
const RUNS: [number, number, number, number][] = [
  [58, 610, 24, 170], [170, 470, 18, 130], [252, 650, 30, 130], [338, 420, 20, 190], [476, 700, 26, 170], [560, 520, 18, 120],
  [676, 640, 28, 150], [760, 430, 20, 170], [908, 560, 30, 190], [990, 720, 20, 150], [1076, 510, 24, 150], [1160, 680, 28, 180],
];
const SAG: [number, number, number][] = [
  [30, 26, 42], [104, 16, 86], [178, 30, 58], [258, 17, 26], [330, 28, 74], [408, 16, 36], [484, 30, 52], [566, 17, 90],
  [640, 28, 40], [716, 16, 66], [792, 32, 78], [874, 17, 30], [950, 28, 60], [1026, 17, 96], [1100, 30, 44], [1178, 26, 70],
];

/** `wiped`: 0 all slime, 1 all clean; in between, whole stripes and one under way. */
export function wipeGoop(id: string, wiped: number): string {
  const n = clamp(wiped) * WIPES;
  if (n >= WIPES - 0.001) return '';
  const part = ORDER.map((p, i) => [p, clamp(n - i)] as const).filter(([, t]) => t > 0.001);
  const amount = new Map(part);
  const stroke = (p: number, t: number, w: number, color: string, dy = 0) =>
    `<path d="${passPath(PASSES[p], dy)}" pathLength="1" stroke-dasharray="${f(t * 1000) / 1000} 2" stroke="${color}" stroke-width="${w}" fill="none" stroke-linecap="${t < 1 ? 'round' : 'butt'}"/>`;
  const line = (x: number) => 64 + 26 * Math.pow((x - 600) / 600, 2);
  const curtain = CURTAIN.map(([x, r, len]) => ({ x, r, len }));
  const body =
    `<rect width="1200" height="820" fill="${SLIME.back}"/>` +
    `<path fill="${SLIME.main}" d="M-90 -60V${f(line(-90))}${edge(curtain, line, -90, 1290)}V-60Z"/>${shine(curtain, line)}` +
    dots([[232, 30, 11], [260, 52, 6], [700, 26, 9], [1080, 36, 8]]) +
    // Lower down: runs of slime on the darker layer.
    `<g fill="${SLIME.main}">${RUNS.map(([x, y, r, len]) => `<rect x="${x - r}" y="${y}" width="${r * 2}" height="${len}" rx="${r}"/>`).join('')}</g>` +
    shine(RUNS.map(([x, y, r, len]) => ({ x, r, len: y + len })), () => 0) +
    `<g fill="${SLIME.deep}">${[[402, 640, 9], [428, 664, 5], [104, 566, 11], [846, 690, 10], [1130, 610, 7], [612, 770, 6], [1010, 430, 8], [246, 360, 7]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`;
  // A thicker edge where the slime was pushed aside.
  const rims = part.map(([p, t]) => stroke(p, t, PASS + 22, SLIME.shine, 3)).join('');
  // What is left above a stripe sags into it.
  const sags = part.filter(([p]) => p > 0 && (amount.get(p - 1) ?? 0) < 1).map(([p, t]) => {
    const [y, bow] = PASSES[p];
    const line = (x: number) => {
      const u = (x + 140) / 1480;
      return y - PASS / 2 + 4 + 740 * RISE * (1 - 2 * u) + 4 * u * (1 - u) * bow;
    };
    const drops = SAG.map(([x, r], i) => ({ x, r, len: SAG[(i * 5 + p) % SAG.length][2] * lerp(0.45, 1, smooth(clamp(t * 2 - 1))) }));
    let up = '';
    for (let x = 1290; x >= -90; x -= 60) up += `L${x} ${f(line(x) - 20)}`;
    // Only as far as the squeegee has come, and gone again once the stripe above is wiped too.
    return (
      `<mask id="${id}s${p}" maskUnits="userSpaceOnUse" x="-100" y="-100" width="1400" height="1100">${stroke(p, t, PASS + 80, '#fff')}</mask>` +
      `<g mask="url(#${id}s${p})"><path fill="${SLIME.main}" opacity="${f(1 - (amount.get(p - 1) ?? 0))}" d="M-90 ${f(line(-90))}${edge(drops, line, -90, 1290)}${up}Z"/></g>`
    );
  }).join('');
  return `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="820"><rect width="1200" height="820" fill="#fff"/>${part.map(([p, t]) => stroke(p, t, PASS, '#000')).join('')}</mask></defs><g mask="url(#${id})">${body}${rims}</g>${sags}`;
}

/** Button drips: x as a share of the width, half width, length at rest, on hover, and overflowing. */
const BUTTON: [number, number, number, number, number][] = [
  [0.8, 6, 3, 9, 70], [0.87, 5, 7, 19, 110], [0.93, 6.5, 4, 12, 54], [0.985, 5, 10, 27, 96],
];
const OVERFLOW: [number, number, number, number, number][] = [
  [0.05, 9, 0, 0, 66], [0.13, 7, 0, 0, 100], [0.22, 11, 0, 0, 40], [0.31, 7, 0, 0, 84], [0.4, 11, 0, 0, 34], [0.49, 7, 0, 0, 92], [0.58, 10, 0, 0, 46], [0.67, 7, 0, 0, 78],
];

/** Slime over a button's top right corner. `droop`: 0 at rest, 1 on hover. `over`: 0 to 1 swallows the button. */
export function buttonGoop(w: number, h: number, droop: number, over: number): string {
  const small = clamp(w / 300, 0.6, 1); // narrow buttons get finer drips
  const x0 = lerp(w * 0.74, -3, over);
  const thick = lerp(lerp(3.5, 6, droop) * small, h + 10, over);
  const top = () => thick;
  const drips = (over ? [...OVERFLOW, ...BUTTON] : BUTTON)
    .map(([u, r, rest, hover, full]) => ({ x: u * w, r: r * small * lerp(1, 1.5, over), len: lerp(lerp(rest, hover, droop), full, over) * small }))
    .filter((k) => k.x > x0);
  const end = w + 1.5;
  const last = drips[drips.length - 1];
  if (last) last.x = Math.min(last.x, end - last.r);
  const body = (list: Drip[], fill: string) => `<path fill="${fill}" d="M${f(x0)} -1.5C${f(x0 + 7)} -1.5 ${f(x0 + 3)} ${f(thick)} ${f(x0 + 12)} ${f(thick)}${edge(list, top, x0 + 12, end)}V8Q${end} -1.5 ${end - 9.5} -1.5Z"/>`;
  return body(drips, SLIME.main) + shine(drips, top);
}
