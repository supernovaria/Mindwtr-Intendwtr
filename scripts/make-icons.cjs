// Renders the icons with Electron's own Chromium, so no image tools are needed.
//   npx electron scripts/make-icons.cjs <in.svg> <out-dir> [tray.svg]
// `npm run icons` does it for build-resources/icon.svg into src/public.
//   <out-dir>/icon.png (256), icon.ico (16–256)
//   with tray.svg, also what macOS and Linux need:
//     <out-dir>/trayTemplate.png and @2x   macOS menu bar (18 and 36 px, black)
//     next to tray.svg: icon.png (512)     Linux packages
//                       icon.icns          macOS app
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { dirname, resolve, join } = require('node:path');

const [input, outDir, trayInput] = process.argv.slice(process.argv.findIndex((a) => a.endsWith('make-icons.cjs')) + 1).map((p) => resolve(p));
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

/** An .ico file whose entries are PNGs (Windows Vista and later read these). */
function encodeIco(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header[e] = size >= 256 ? 0 : size;
    header[e + 1] = size >= 256 ? 0 : size;
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

/** An .icns file: each entry is a type, its length and a PNG. */
const ICNS_TYPES = { ic11: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 };
async function encodeIcns(render) {
  const entries = [];
  for (const [type, size] of Object.entries(ICNS_TYPES)) {
    const png = await render(size);
    const head = Buffer.alloc(8);
    head.write(type, 'latin1');
    head.writeUInt32BE(png.length + 8, 4);
    entries.push(head, png);
  }
  const body = Buffer.concat(entries);
  const head = Buffer.alloc(8);
  head.write('icns', 'latin1');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<body></body>');
  /** `margin`: empty space on each side, as a share of the size. */
  const render = async (file, size, margin = 0) =>
    Buffer.from(await win.webContents.executeJavaScript(`new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = ${size};
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        const m = ${size * margin};
        g.drawImage(img, m, m, ${size} - 2 * m, ${size} - 2 * m);
        ok(c.toDataURL('image/png').split(',')[1]);
      };
      img.onerror = fail;
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(readFileSync(file).toString('base64'))};
    })`), 'base64');
  mkdirSync(outDir, { recursive: true });
  const pngs = [];
  for (const size of ICO_SIZES) pngs.push({ size, data: await render(input, size) });
  writeFileSync(join(outDir, 'icon.png'), pngs.find((p) => p.size === 256).data);
  writeFileSync(join(outDir, 'icon.ico'), encodeIco(pngs));
  if (trayInput) {
    const packaging = dirname(trayInput);
    writeFileSync(join(outDir, 'trayTemplate.png'), await render(trayInput, 18));
    writeFileSync(join(outDir, 'trayTemplate@2x.png'), await render(trayInput, 36));
    writeFileSync(join(packaging, 'icon.png'), await render(input, 512));
    // Apple's icon grid: the tile is 824 of 1024.
    writeFileSync(join(packaging, 'icon.icns'), await encodeIcns((size) => render(input, size, 100 / 1024)));
  }
  console.log(`wrote the icons to ${outDir}`);
  app.quit();
});
