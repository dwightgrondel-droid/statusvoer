// Browsertest met twee tabbladen (= twee telefoons) op één opslag. Draaien: node test/ui.js [map voor schermafbeeldingen]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), A = require('assert');
const out = process.argv[2], root = path.join(__dirname, '../public');
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.slice(1)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.setHeader('content-type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)]); r.end(fs.readFileSync(f)); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`;
  const br = await chromium.launch(), cx = await br.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Amsterdam', locale: 'nl-NL' });
  const errs = [], shot = async (p, n) => out && p.screenshot({ path: `${out}/${n}.png`, fullPage: true });
  const open = async () => { const p = await cx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(url); return p; };
  await cx.clock.install({ time: new Date('2026-12-22T08:00:00+01:00') }); // de klok geldt voor alle tabbladen
  const a = await open();
  await a.fill('#b-name', 'Testbaby'); await a.fill('#b-birth', '2026-05-10'); await a.click('#babyform .btn');
  await a.fill('#wakeat', '07:10'); await a.click('#wakeform .btn'); await a.waitForSelector('#plan:not([hidden])');
  const b = await open(); await b.waitForSelector('#go');
  const tick = async m => { await cx.clock.runFor(m * 60000); };
  // import
  let csv = 'start,end,category,createdAt\n';
  for (let i = 1; i < 11; i++) { const d = n => `2026-12-${String(n).padStart(2, '0')}`, x = 22 - i; csv += `${d(x)}T10:15:00+01:00,${d(x)}T11:${10 + i * 3}:00+01:00,NAP,x\n${d(x)}T14:30:00+01:00,${d(x)}T15:40:00+01:00,NAP,x\n${d(x)}T19:20:00+01:00,,BED_TIME,x\n${d(x + 1)}T07:00:00+01:00,,WOKE_UP,x\n`; }
  await a.click('[data-view=settings]'); await a.setInputFiles('#file', { name: 'x-logs.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await a.waitForSelector('#imp-go:not([hidden])'); A.match(await a.textContent('#imp-out'), /20 dutjes en 10 nachten/); await a.click('#imp-go'); await a.waitForFunction(() => /Klaar: 30/.test(document.querySelector('#imp-out').textContent)); await shot(a, 'instellingen');
  await a.click('[data-view=today]'); await tick(60); A.match(await a.textContent('#why'), /Bijgesteld/); await shot(a, 'wakker');
  // A start, B ziet het en stopt; A ziet dat
  await a.click('#go'); await b.waitForFunction(() => document.body.dataset.mode === 'asleep'); await tick(42); await shot(b, 'slaapt');
  await b.click('#go'); await a.waitForFunction(() => document.body.dataset.mode === 'awake'); A.match(await a.textContent('#list'), /42 min/);
  // ongedaan maken en opnieuw stoppen
  await b.click('#toast button'); await a.waitForFunction(() => document.body.dataset.mode === 'asleep'); await a.click('#go'); await b.waitForFunction(() => document.body.dataset.mode === 'awake');
  // aanpassen, met overlapcontrole
  await a.click('#list li:last-child button'); await a.fill('#s-start', '2026-12-22T06:30'); await a.click('#sheetform .btn'); A.match(await a.textContent('#s-err'), /overlapt/); await shot(a, 'aanpassen');
  await a.fill('#s-start', '2026-12-22T08:50'); await a.click('#sheetform .btn'); await a.waitForFunction(() => /08:50/.test(document.querySelector('#list').textContent));
  // geïmporteerd slaapje verwijderen blijft weg
  await a.click('#prev'); await a.click('#list li:first-child button'); await a.click('#s-del'); await a.waitForFunction(() => document.querySelectorAll('#list li').length === 2); await a.click('#toast button'); await a.waitForFunction(() => document.querySelectorAll('#list li').length === 3);
  // overslaan geldt voor beiden
  await a.click('[data-view=today]'); await a.click('#skip'); await a.click('#a-yes'); await b.waitForSelector('#skipcard:not([hidden])'); A.equal(await b.isVisible('#go'), false); await shot(b, 'overgeslagen');
  await a.click('#prev'); await a.click('#prev'); await a.click('#skip'); await a.click('#a-yes'); await a.waitForSelector('#skipcard:not([hidden])');
  await a.click('[data-view=stats]'); await shot(a, 'overzicht'); await b.click('#unskip'); await b.waitForSelector('#go', { state: 'visible' });
  for (const w of [360, 1100]) { await a.setViewportSize({ width: w, height: 800 }); for (const v of ['today', 'stats', 'settings']) { await a.click(`[data-view=${v}]`); A.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v + w); } }
  await a.click('[data-view=today]'); await shot(a, 'breed'); await b.emulateMedia({ colorScheme: 'dark' }); await shot(b, 'donker');
  A.deepEqual(errs, []); console.log('ui ok'); await br.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
