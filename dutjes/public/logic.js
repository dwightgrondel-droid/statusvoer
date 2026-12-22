/* Rekenwerk van Dutjes: leeftijdsadvies, voorspelling, statistiek en import.
   Geen DOM en geen opslag, zodat het los te testen is (node --test). */
(function (root) {
  const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

  // Tot leeftijd (maanden), wakkertijd min/max (minuten), dutjes min/max, gebruikelijke dutjesduur.
  // Gangbare richtlijnen; bronnen verschillen onderling. Ruime marges zijn bewust.
  const AGES = [
    { until: 1, min: 35, max: 60, naps: [5, 8], nap: 60 },
    { until: 2, min: 45, max: 90, naps: [4, 6], nap: 60 },
    { until: 3, min: 60, max: 105, naps: [4, 5], nap: 60 },
    { until: 4, min: 75, max: 120, naps: [4, 5], nap: 55 },
    { until: 5, min: 90, max: 135, naps: [3, 4], nap: 60 },
    { until: 6, min: 120, max: 165, naps: [3, 4], nap: 65 },
    { until: 7, min: 135, max: 180, naps: [2, 3], nap: 70 },
    { until: 9, min: 150, max: 210, naps: [2, 3], nap: 75 },
    { until: 10, min: 165, max: 225, naps: [2, 2], nap: 80 },
    { until: 13, min: 180, max: 270, naps: [2, 2], nap: 80 },
    { until: 18, min: 210, max: 330, naps: [1, 2], nap: 100 },
    { until: 24, min: 270, max: 360, naps: [1, 1], nap: 110 },
    { until: 1000, min: 300, max: 390, naps: [0, 1], nap: 90 }
  ];

  const pad = n => String(n).padStart(2, '0');
  const dateKey = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const keyDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = keyDate(k); d.setDate(d.getDate() + n); return dateKey(d); };
  const atTime = (k, hhmm) => { const d = keyDate(k), [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return +d; };
  // De dag begint om 04:00, zodat een late avond nog bij dezelfde dag hoort.
  const DAY_START = '04:00';
  const dayOf = t => { const k = dateKey(t); return t < atTime(k, DAY_START) ? addDays(k, -1) : k; };
  // Een nachtslaap (ook een stuk na een nachtwakker) hoort bij de avond waarop de nacht begon.
  const sleepDay = s => {
    if (s.kind !== 'night') return dayOf(s.start);
    const k = dateKey(s.start);
    return new Date(s.start).getHours() < 12 ? addDays(k, -1) : k;
  };
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // Bij vroeggeboorte (meer dan 3 weken) telt tot 2 jaar de gecorrigeerde leeftijd.
  function ageMonths(baby, now) {
    if (!baby || !baby.birth) return null;
    let from = keyDate(baby.birth);
    if (baby.due) {
      const due = keyDate(baby.due);
      if (due - from > 21 * DAY && now - from < 730 * DAY) from = due;
    }
    const n = new Date(now);
    let m = (n.getFullYear() - from.getFullYear()) * 12 + n.getMonth() - from.getMonth();
    if (n.getDate() < from.getDate()) m--;
    return Math.max(0, m);
  }
  const advice = months => AGES.find(a => months < a.until);

  // Binnen de marge: eerste wakkertijd van de dag korter, latere langer.
  const adviceFrac = (i, a) => clamp(0.35 + 0.3 * i / Math.max(1, a.naps[1]), 0.35, 0.65);

  const isNight = (t, baby) => {
    const bed = baby.bedtime || '19:30', k = dateKey(t);
    return t >= atTime(k, bed) - 60 * MIN || t < atTime(k, '05:00');
  };

  // Gemeten wakkertijden overdag: tussen twee opeenvolgende slaapjes op een meetellende dag.
  function wakeWindows(sleeps, skips) {
    const s = sleeps.filter(x => x.end).sort((a, b) => a.start - b.start), out = [];
    let idx = 0;
    for (let i = 1; i < s.length; i++) {
      const p = s[i - 1], q = s[i], day = dayOf(p.end);
      idx = p.kind === 'night' ? 0 : idx + 1;
      const midNight = p.kind === 'night' && q.kind === 'night' && sleepDay(p) === sleepDay(q);
      const len = (q.start - p.end) / MIN;
      if (midNight || skips[day] || skips[sleepDay(p)] || skips[sleepDay(q)] || len <= 0 || dayOf(q.start) !== day) continue;
      out.push({ day, idx, len, at: q.start });
    }
    return out;
  }

  // Hoeveel de baby afwijkt van het leeftijdsadvies, en hoe zwaar dat mag tellen.
  function personal(sleeps, skips, a, now) {
    const since = now - 10 * DAY;
    const w = wakeWindows(sleeps, skips).filter(x => x.at > since && x.at <= now && x.len > a.min * 0.5 && x.len < a.max * 1.5);
    const dev = median(w.map(x => (x.len - a.min) / (a.max - a.min) - adviceFrac(x.idx, a))) || 0;
    const naps = sleeps.filter(s => s.kind === 'nap' && s.end && s.start > since && !skips[sleepDay(s)]).map(s => (s.end - s.start) / MIN).filter(m => m >= 10);
    const wn = Math.min(1, naps.length / 10) * 0.7;
    return { dev, weight: Math.min(1, w.length / 12) * 0.7, count: w.length, nap: Math.round(a.nap * (1 - wn) + (median(naps) || a.nap) * wn) };
  }

  function windowFor(idx, a, p, lastNapMin) {
    let m = a.min + (a.max - a.min) * clamp(adviceFrac(idx, a) + p.dev * p.weight, 0, 1);
    if (lastNapMin != null && lastNapMin < 35) m = Math.max(a.min, m * 0.85);
    return Math.round(m);
  }

  // Laatste keer wakker geworden, als dat nog bruikbaar is.
  function lastWake(sleeps, wakeAt, now) {
    let w = null, sleep = null;
    for (const s of sleeps) if (s.end && s.end <= now && (!w || s.end > w)) { w = s.end; sleep = s; }
    if (wakeAt && wakeAt <= now && (!w || wakeAt > w)) { w = wakeAt; sleep = null; }
    return w && now - w < 10 * HOUR ? { at: w, sleep } : null;
  }

  /* Plan voor de rest van de dag.
     Geeft {status, wake, next, plan:[{kind,start,end,window}], advice, personal}. */
  function predict({ baby, sleeps, skips, active, wakeAt, now }) {
    const months = ageMonths(baby, now);
    if (months == null) return { status: 'setup' };
    const a = advice(months), p = personal(sleeps, skips, a, now), today = dayOf(now);
    const base = { months, advice: a, personal: p, plan: [] };
    if (active && active.kind === 'night') return { ...base, status: 'night' };
    if (skips[today]) return { ...base, status: 'skipped' };
    const done = sleeps.filter(s => s.kind === 'nap' && s.end && sleepDay(s) === today);
    const bed = atTime(today, baby.bedtime || '19:30');
    let idx, t, lastNap = null, wake = null;
    const plan = [];
    if (active) {
      const end = Math.max(active.start + p.nap * MIN, now);
      idx = done.length + 1; t = end; lastNap = (end - active.start) / MIN;
      base.expectedEnd = active.start + p.nap * MIN;
    } else {
      wake = lastWake(sleeps, wakeAt, now);
      if (!wake) return { ...base, status: 'unknown' };
      const h = new Date(now).getHours();
      if (now > bed + 90 * MIN || h < 5) return { ...base, status: 'nightwake', wake };
      t = wake.at; idx = done.length;
      if (wake.sleep && wake.sleep.kind === 'nap') lastNap = (wake.sleep.end - wake.sleep.start) / MIN;
    }
    for (let n = 0; n < 9; n++) {
      const w = windowFor(idx, a, p, lastNap);
      const due = t + w * MIN, start = Math.max(due, now); // al voorbij? dan zo snel mogelijk
      const latestEnd = bed + 30 * MIN - a.min * MIN; // daarna is er te weinig tijd tot bedtijd
      const len = Math.min(p.nap, (latestEnd - start) / MIN);
      if (start >= bed - 60 * MIN || len < 20) {
        plan.push({ kind: 'night', start: Math.max(now, clamp(start, bed - 60 * MIN, Math.max(bed + 45 * MIN, t + a.min * MIN))), due, window: w });
        break;
      }
      plan.push({ kind: 'nap', start, end: start + len * MIN, due, window: w });
      t = start + len * MIN; lastNap = len; idx++;
    }
    return { ...base, status: active ? 'nap' : 'awake', wake, plan, next: plan[0] };
  }

  // Totalen per dag. complete = telt mee in gemiddelden.
  function dayStats(sleeps, skips, key, now) {
    const own = sleeps.filter(s => s.end && sleepDay(s) === key).sort((x, y) => x.start - y.start);
    const naps = own.filter(s => s.kind === 'nap'), night = own.filter(s => s.kind === 'night');
    const sum = l => l.reduce((n, s) => n + (s.end - s.start) / MIN, 0);
    return { key, naps: naps.length, napMin: sum(naps), nightMin: sum(night), skipped: !!skips[key], complete: !skips[key] && key < dayOf(now) && night.length > 0 && naps.length > 0, sleeps: own };
  }
  function summary(sleeps, skips, keys, now) {
    const days = keys.map(k => dayStats(sleeps, skips, k, now)), c = days.filter(d => d.complete);
    const avg = l => l.length ? l.reduce((x, y) => x + y, 0) / l.length : null;
    const set = new Set(keys), w = wakeWindows(sleeps, skips).filter(x => set.has(x.day));
    return { days, counted: c.length, total: avg(c.map(d => d.napMin + d.nightMin)), day: avg(c.map(d => d.napMin)), night: avg(c.map(d => d.nightMin)), naps: avg(c.map(d => d.naps)), wake: avg(w.map(x => x.len)) };
  }

  const overlaps = (a, b) => a.start < (b.end || Infinity) && b.start < (a.end || Infinity);

  // --- Import (CSV uit Napper: Instellingen > Export data, of eigen CSV met start,end,category) ---
  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim()));
  }
  function importCsv(text, now) {
    const rows = parseCsv(text);
    const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
    const col = (...n) => n.map(x => head.indexOf(x)).find(i => i >= 0) ?? -1;
    const cs = col('start', 'start_time'), ce = col('end', 'end_time'), cc = col('category', 'event_type', 'type'), cd = col('date'), ck = col('skipped');
    if (cs < 0 || cc < 0) return { error: 'Ik herken dit bestand niet. Verwacht wordt een CSV met de kolommen start, end en category.' };
    const time = (v, day) => {
      v = (v || '').trim(); if (!v) return null;
      if (/^\d{1,2}:\d{2}/.test(v)) return day ? atTime(day, v) : null;
      const t = Date.parse(v.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, '$1T$2').replace(/\[.*\]$/, ''));
      return isNaN(t) ? null : t;
    };
    const ev = []; let bad = 0, ignored = 0;
    for (const r of rows) {
      const cat = (r[cc] || '').trim().toUpperCase().replace(/[ -]/g, '_');
      if (!['NAP', 'BED_TIME', 'BEDTIME', 'WOKE_UP', 'NIGHT', 'NIGHT_SLEEP'].includes(cat) || (ck >= 0 && /^true$/i.test(r[ck]))) { ignored++; continue; }
      const day = cd >= 0 ? r[cd].trim() : null, start = time(r[cs], day);
      let end = time(r[ce], day);
      if (end && start && end < start && day) end += DAY;
      if (!start || start > now) { bad++; continue; }
      ev.push({ cat, start, end });
    }
    ev.sort((a, b) => a.start - b.start);
    const found = [];
    const add = (kind, start, end) => {
      const len = end - start;
      if (!end || end > now || len < MIN || len > (kind === 'nap' ? 6 : 16) * HOUR) { bad++; return; }
      const s = { id: 'n' + start, kind, start, end };
      if (found.some(x => overlaps(x, s))) { bad++; return; }
      found.push(s);
    };
    const wakes = ev.filter(e => e.cat === 'WOKE_UP');
    for (const e of ev) {
      if (e.cat === 'NAP') add('nap', e.start, e.end);
      else if (e.cat !== 'WOKE_UP') {
        const w = e.end && e.end - e.start > HOUR ? e.end : (wakes.find(x => x.start > e.start && x.start - e.start < 16 * HOUR) || {}).start;
        add('night', e.start, w);
      }
    }
    return { sleeps: found.sort((a, b) => a.start - b.start), bad, ignored };
  }

  const api = { MIN, HOUR, DAY, AGES, dateKey, keyDate, addDays, atTime, dayOf, sleepDay, median, ageMonths, advice, isNight, wakeWindows, personal, lastWake, predict, dayStats, summary, overlaps, importCsv };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
