// Renders an SVG icon to icon.png (256) and icon.ico (16–256) with Electron's
// own Chromium, so no image tools are needed. Run with:
//   npx electron scripts/make-icons.cjs <in.svg> <out-dir>
// `npm run icons` does it for build-resources/icon.svg into src/public.
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { resolve, join } = require('node:path');

const [input, outDir] = process.argv.slice(-2).map((p) => resolve(p));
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

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = readFileSync(input, 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<body></body>');
  const render = (size) =>
    win.webContents.executeJavaScript(`new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = ${size};
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, ${size}, ${size});
        ok(c.toDataURL('image/png').split(',')[1]);
      };
      img.onerror = fail;
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
    })`);
  mkdirSync(outDir, { recursive: true });
  const pngs = [];
  for (const size of ICO_SIZES) pngs.push({ size, data: Buffer.from(await render(size), 'base64') });
  writeFileSync(join(outDir, 'icon.png'), pngs.find((p) => p.size === 256).data);
  writeFileSync(join(outDir, 'icon.ico'), encodeIco(pngs));
  console.log(`wrote icon.png and icon.ico to ${outDir}`);
  app.quit();
});
