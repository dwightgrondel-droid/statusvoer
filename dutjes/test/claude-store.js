// Test de opslag van de Claude-testversie tegen een nagemaakte database. Draaien: node test/claude-store.js
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), A = require('assert');
const root = path.join(__dirname, '../public');
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.slice(1)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.setHeader('content-type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)]); r.end(fs.readFileSync(f)); });
const mock = () => {
  const docs = window.__docs = {}, subs = []; window.__fail = false;
  const snap = (p, fromCache) => ({ id: p.split('/')[1], exists: p in docs, data: () => docs[p] && Object.freeze({ ...docs[p] }), metadata: { fromCache } });
  const fire = (c, fc = false) => subs.filter(s => s.c === c).forEach(s => s.f({ docs: Object.keys(docs).filter(p => p.startsWith(c + '/')).map(p => snap(p, fc)), metadata: { fromCache: fc } }));
  const w = f => async v => { await 0; if (window.__fail) throw { code: 'invalid_argument' }; f(v); };
  const q = c => ({ orderBy: () => q(c), limit: () => q(c), onSnapshot: f => { subs.push({ c, f }); setTimeout(() => fire(c, true), 20); setTimeout(() => fire(c), 300); } });
  window.claude = { use: async n => n === 'db' ? { collection: q, doc: p => ({ get: async () => snap(p), set: w(v => { docs[p] = JSON.parse(JSON.stringify(v)); fire(p.split('/')[0]); }), delete: w(() => { delete docs[p]; fire(p.split('/')[0]); }) }) } : null, hot: { data: {} } };
};
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const br = await chromium.launch(), p = await br.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(mock); await p.clock.install({ time: new Date('2026-12-22T09:00:00') }); await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.clock.runFor(100); A.equal(await p.isVisible('#babyform'), false, 'geen welkomstscherm op onbevestigde gegevens');
  await p.clock.runFor(400); await p.waitForSelector('#babyform');
  await p.fill('#b-name', 'Test'); await p.fill('#b-birth', '2026-06-01'); await p.click('#babyform .btn');
  await p.click('#go'); await p.waitForFunction(() => document.body.dataset.mode === 'asleep'); await p.clock.runFor(30 * 60000);
  await p.click('#go'); await p.waitForFunction(() => document.body.dataset.mode === 'awake');
  const d = await p.evaluate(() => __docs), k = Object.keys(d); A.equal(k.filter(x => x.startsWith('sleeps/')).length, 1); A.ok(!d['app/active']);
  await p.evaluate(() => { __fail = true; }); await p.click('#go'); await p.waitForFunction(() => /mag hier niets/.test(document.querySelector('#toast').textContent)); A.equal(await p.evaluate(() => document.body.dataset.mode), 'awake');
  A.deepEqual(errs, []); console.log('claude-opslag ok'); await br.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
