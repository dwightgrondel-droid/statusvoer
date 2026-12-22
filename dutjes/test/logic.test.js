process.env.TZ = 'Europe/Amsterdam';
const { test } = require('node:test'), A = require('node:assert'), L = require('../public/logic.js');
const T = (d, h) => L.atTime(d, h), baby = { birth: '2026-05-10', bedtime: '19:30' }; // 7 maanden
const S = (id, kind, d, a, b, d2) => ({ id, kind, start: T(d, a), end: T(d2 || d, b) });
const night = (d, a = '19:30', b = '07:00') => S('x' + d, 'night', d, a, b, L.addDays(d, 1));
const run = (o, d, h) => L.predict({ baby, sleeps: [], skips: {}, active: null, wakeAt: null, now: T(d, h), ...o });
const days = (n, f) => Array.from({ length: n }, (_, i) => f(L.addDays('2026-12-22', i - n))).flat();

test('leeftijd, ook gecorrigeerd bij vroeggeboorte', () => {
  A.equal(L.ageMonths(baby, T('2026-12-22', '12:00')), 7);
  A.equal(L.ageMonths({ birth: '2026-05-10', due: '2026-07-10' }, T('2026-12-22', '12:00')), 5);
  A.equal(L.ageMonths({ birth: '2026-05-10', due: '2026-05-20' }, T('2026-12-22', '12:00')), 7);
});
test('voorspelling blijft binnen de leeftijdsmarge en eindigt met bedtijd', () => {
  const r = run({ sleeps: [night('2026-12-21')] }, '2026-12-22', '08:00');
  A.equal(r.status, 'awake');
  const w = (r.next.start - T('2026-12-22', '07:00')) / L.MIN;
  A.ok(w >= 150 && w <= 210, String(w));
  A.equal(r.plan.at(-1).kind, 'night');
  A.ok(r.plan.length >= 3 && r.plan.length <= 4);
  const bed = T('2026-12-22', '19:30');
  A.ok(Math.abs(r.plan.at(-1).start - bed) <= 60 * L.MIN);
});
test('elke leeftijd geeft op elk moment een geldig, oplopend plan', () => {
  for (let m = 0; m < 30; m++) for (let h = 6; h < 21; h++) {
    const d = new Date(2026, 11 - m, 10), b = { birth: L.dateKey(d), bedtime: '19:30' }, now = T('2026-12-22', h + ':00');
    const r = run({ baby: b, wakeAt: now - 20 * L.MIN }, '2026-12-22', h + ':00');
    if (r.status !== 'awake') continue;
    let p = now - 20 * L.MIN;
    for (const x of r.plan) { A.ok(x.start > p, m + ' mnd ' + h + 'u'); p = x.end || x.start; }
    A.equal(r.plan.at(-1).kind, 'night', m + ' mnd ' + h + 'u');
  }
});
test('eigen patroon verschuift de voorspelling, begrensd', () => {
  const mk = first => days(8, d => [S('a' + d, 'nap', d, first, '11:30'), S('b' + d, 'nap', d, '14:45', '16:00'), night(d)]);
  const one = run({ sleeps: [night('2026-12-21')] }, '2026-12-22', '08:00').next.start;
  const late = run({ sleeps: mk('10:30') }, '2026-12-22', '08:00');
  A.ok(late.next.start > one);
  A.ok(late.next.start <= T('2026-12-22', '10:30'));
});
test('overgeslagen dagen tellen nergens mee', () => {
  const sl = days(4, d => [S('a' + d, 'nap', d, '10:00', '11:00'), S('b' + d, 'nap', d, '14:00', '15:00'), night(d)]);
  const now = T('2026-12-22', '12:00'), keys = [4, 3, 2, 1].map(n => L.addDays('2026-12-22', -n));
  const all = L.summary(sl, {}, keys, now), some = L.summary(sl, { '2026-12-19': 1 }, keys, now);
  A.equal(all.counted, 4); A.equal(some.counted, 3);
  A.ok(L.wakeWindows(sl, { '2026-12-19': 1 }).every(w => w.day !== '2026-12-19'));
  A.equal(run({ sleeps: sl, skips: { '2026-12-22': 1 } }, '2026-12-22', '12:00').status, 'skipped');
});
test('na een overgeslagen dag vraagt de app wanneer de baby wakker werd', () => {
  A.equal(run({ sleeps: [night('2026-12-19')] }, '2026-12-22', '08:00').status, 'unknown');
  A.equal(run({ wakeAt: T('2026-12-22', '07:10') }, '2026-12-22', '08:00').status, 'awake');
});
test('nacht hoort bij de avond ervoor, ook na middernacht', () => {
  A.equal(L.sleepDay({ kind: 'night', start: T('2026-12-22', '05:00') }), '2026-12-21');
  A.equal(L.sleepDay({ kind: 'night', start: T('2026-12-22', '19:00') }), '2026-12-22');
});
test('import van Napper-export', () => {
  const r = L.importCsv('start,end,category,createdAt,comment\n' +
    '2026-12-20T09:30:00+01:00,2026-12-20T10:30:00+01:00,NAP,x,"moe, hoor"\n' +
    '2026-12-20T18:30:00.000Z,,BED_TIME,x,\n2026-12-20T20:00:00Z,2026-12-20T20:10:00Z,NURSING,x,\n' +
    '2026-12-21T06:00:00Z,,WOKE_UP,x,\n2026-12-21T19:00:00Z,,BED_TIME,x,\n', T('2026-12-22', '12:00'));
  A.deepEqual(r.sleeps.map(s => [s.kind, (s.end - s.start) / L.MIN]), [['nap', 60], ['night', 690]]);
  A.equal(r.ignored, 1); A.equal(r.bad, 1);
  A.ok(L.importCsv('a,b\n1,2', 0).error);
  const e = L.importCsv('date,event_type,start_time,end_time\n2026-12-20,NAP,13:10,14:45\n2026-12-20,BED_TIME,19:30,\n2026-12-21,WOKE_UP,07:00,\n', T('2026-12-22', '12:00'));
  A.equal(e.sleeps.length, 2);
});
