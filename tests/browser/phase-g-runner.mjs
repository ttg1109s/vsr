import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const root=process.cwd();
const server=http.createServer((req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const file=path.resolve(root,'.'+pathname);if(!file.startsWith(root)){res.writeHead(403).end();return;}try{const data=fs.readFileSync(file);const ext=path.extname(file);res.setHeader('Content-Type',ext==='.html'?'text/html':ext==='.js'?'text/javascript':'application/octet-stream');res.end(data);}catch{res.writeHead(404).end('Not found');}});
await new Promise(resolve=>server.listen(8000,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true});
try{const page=await browser.newPage();page.on('pageerror',error=>{throw error;});await page.goto('http://127.0.0.1:8000/tests/browser/phase-g-motion-lut.html');await page.waitForFunction(()=>document.body.dataset.status==='pass',{timeout:15000});console.log(await page.locator('body').textContent());}finally{await browser.close();server.close();}
