import { access, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const candidates = [process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
let executablePath;
for (const candidate of candidates) {
  if (await access(candidate).then(() => true, () => false)) {
    executablePath = candidate;
    break;
  }
}
if (!executablePath) throw new Error('Chrome or Chromium is required to render the fixed view');

const server = await createServer({
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  plugins: [{
    name: 'profile-render-page',
    configureServer({ middlewares }) {
      middlewares.use('/__render-car-profile', (_request, response) => {
        response.setHeader('Content-Type', 'text/html');
        response.end('<!doctype html><title>Car profile render</title>');
      });
    },
  }],
});
let browser;
try {
  await server.listen();
  browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.goto(new URL('__render-car-profile', server.resolvedUrls.local[0]).href);
  const image = await page.evaluate(async () => {
    const { drawCarProfile } = await import('/src/web/carModel.ts');
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 360;
    drawCarProfile(canvas.getContext('2d'), canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.90);
  });
  if (!image.startsWith('data:image/webp;base64,')) throw new Error('Chromium could not encode WebP');
  const output = new URL('../src/web/assets/car-profile.webp', import.meta.url);
  await writeFile(output, Buffer.from(image.split(',')[1], 'base64'));
  console.log('Rendered src/web/assets/car-profile.webp');
} finally {
  await browser?.close();
  await server.close();
}
