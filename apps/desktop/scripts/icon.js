import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';

// Renders assets/logo.svg to icon.ico, mac/icon.png and trayTemplate.png (black strokes only, macOS colours them),
// and the taskbar counters to badges.png (100 cells of 32 px: 1 to 99, then "99+").
const assets = new URL('../assets/', import.meta.url);
const SIZES = [16, 20, 24, 32, 48, 64, 128, 256];
const svg = readFileSync(new URL('logo.svg', assets), 'utf8');
const glyph = svg.replace('0 0 32 32', '6 6 20 20').replace(/<rect.*?>/, '').replace('stroke="#fff"', 'stroke="#000"');
const base64 = (/** @type {string} */ text) => Buffer.from(text).toString('base64');

// Not at the top level: Electron only becomes ready after this module has finished.
void app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  /** @type {{ icons: string[]; badges: string; mac: string; tray: string[] }} */
  const { icons, badges, mac, tray } = await win.webContents.executeJavaScript(`(async () => {
    const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    const png = (c) => c.toDataURL('image/png').split(',')[1];
    const load = async (data) => {
      const image = new Image();
      image.src = 'data:image/svg+xml;base64,' + data;
      await image.decode();
      return image;
    };
    const render = (image, size, margin = 0) => {
      const c = canvas(size, size);
      c.getContext('2d').drawImage(image, margin, margin, size - 2 * margin, size - 2 * margin);
      return png(c);
    };
    const logo = await load('${base64(svg)}');
    const glyph = await load('${base64(glyph)}');
    const icons = ${JSON.stringify(SIZES)}.map((size) => render(logo, size));
    const mac = render(logo, 1024, 100); // margin of Apple's icon grid
    const tray = [16, 32].map((size) => render(glyph, size));
    const strip = canvas(3200, 32);
    const g = strip.getContext('2d');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 100; i++) {
      const text = i === 99 ? '99+' : String(i + 1);
      g.fillStyle = '#c72d31';
      g.beginPath();
      g.arc(i * 32 + 16, 16, 16, 0, 7);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold ' + [0, 24, 20, 14][text.length] + 'px "Segoe UI"';
      g.fillText(text, i * 32 + 16, 17);
    }
    return { icons, badges: png(strip), mac, tray };
  })()`);

  const images = icons.map((data) => Buffer.from(data, 'base64'));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(SIZES[i] % 256, at); // 0 means 256
    header.writeUInt8(SIZES[i] % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(image.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += image.length;
});
writeFileSync(new URL('icon.ico', assets), Buffer.concat([header, ...images]));
writeFileSync(new URL('badges.png', assets), Buffer.from(badges, 'base64'));
writeFileSync(new URL('mac/icon.png', assets), Buffer.from(mac, 'base64'));
writeFileSync(new URL('trayTemplate.png', assets), Buffer.from(tray[0], 'base64'));
writeFileSync(new URL('trayTemplate@2x.png', assets), Buffer.from(tray[1], 'base64'));
app.quit();
});
