import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const data = fs.readFileSync(file);
    const ext = path.extname(file);
    res.setHeader('Content-Type', ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript' : 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404).end('Not found'); }
});
await new Promise(resolve => server.listen(8000, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('pageerror:', e.stack || e));
  page.on('console', msg => { if (msg.type() === 'error') console.error('browser console error:', msg.text()); });
  page.on('requestfailed', req => console.error('request failed:', req.url(), req.failure()?.errorText));
  await page.goto('http://127.0.0.1:8000/tests/browser/sprite-motion-worker-benchmark.html');
  await page.waitForFunction(() => ['pass', 'fail'].includes(document.body.dataset.status), null, { timeout: 180000 });
  const report = await page.evaluate(() => window.__benchmarkReport);
  const error = await page.evaluate(() => window.__benchmarkError?.stack || null);
  if (error) throw new Error(error);
  fs.mkdirSync('artifacts', { recursive: true });
  fs.writeFileSync('artifacts/sprite-motion-real-worker-benchmark.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  server.close();
}
