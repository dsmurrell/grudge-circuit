// node tools/shot.mjs out.png "query" [advanceSeconds] [WxH] — render a deterministic frame headlessly
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const jobs = process.argv.slice(2).map(s => s.split('|')); // out|query|secs|WxH
await Promise.all(jobs.map(async ([out, q, secs = '4', wh = '1600x900']) => { const [width, height] = wh.split('x').map(Number); const p = await b.newPage({ viewport: { width, height } }); const seen = new Set(); p.on('console', m => { const t = m.text().slice(0, 600); if (['error', 'warning'].includes(m.type()) && !seen.has(t) && seen.size < 6) { seen.add(t); console.log(out, m.type(), t); } }); p.on('pageerror', e => console.log(out, 'PAGEERR', String(e.stack).slice(0, 600)));
  await p.goto('http://127.0.0.1:5199/?hold&' + q); try { await p.waitForFunction('window.ready||window.fail', null, { timeout: 60000 }); const f = await p.evaluate('window.fail'); if (f) console.log(out, 'FAIL', f); else { await p.evaluate(`G.adv(${secs})`); await p.waitForTimeout(500); await p.evaluate('G.v.render()'); await p.waitForTimeout(300); await p.screenshot({ path: out }); } } catch (e) { console.log(out, 'ERR', e.message.slice(0, 300)); } await p.close(); }));
await b.close();
