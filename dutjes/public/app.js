{
  const L = Logic, $ = id => document.getElementById(id), MIN = L.MIN;
  let store = null, data = null, sure = false, view = 'today', day = null, range = 7, editing = null, pendingImport = null, undo = null, toastTimer, busy = false, restore = null;

  // --- hulpjes ---
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const hm = t => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const dur = m => { m = Math.max(0, Math.round(m)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'u ' + String(m % 60).padStart(2, '0'); };
  const local = t => L.dateKey(t) + 'T' + new Date(t).toTimeString().slice(0, 5);
  const text = (id, s) => { const e = $(id); if (e.textContent !== s) e.textContent = s; };
  const html = (id, s) => { const e = $(id); if (e._h !== s) { e._h = s; e.innerHTML = s; } };
  const show = (id, on) => { $(id).hidden = !on; };
  const name = () => (data && data.baby && data.baby.name) || 'de baby';
  const today = () => L.dayOf(Date.now());
  const dayName = k => {
    const n = Math.round((L.keyDate(k) - L.keyDate(today())) / L.DAY);
    return n === 0 ? 'Vandaag' : n === -1 ? 'Gisteren' : n === 1 ? 'Morgen' : L.keyDate(k).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  function toast(msg, back) {
    const t = $('toast'); t.firstElementChild.textContent = msg; undo = back || null; t.lastElementChild.hidden = !back; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
  }
  // Alles wat opslaat loopt hierdoor: één tegelijk, en een fout is altijd zichtbaar.
  async function save(fn) {
    if (busy) return;
    if (!store) return toast('Niet opgeslagen: geen verbinding met de gegevens.');
    busy = true;
    try { return await fn(); }
    catch (e) { toast(e && e.code === 'invalid_argument' ? 'Niet opgeslagen: je mag hier niets wijzigen. Vraag om rechten als Editor.' : 'Niet opgeslagen. Controleer je verbinding en probeer het opnieuw.'); return undefined; }
    finally { busy = false; render(); }
  }
  function ask(title, body, yes, fn) {
    text('a-title', title); text('a-text', body); text('a-yes', yes);
    $('a-yes').onclick = () => { $('ask').close(); fn(); };
    $('ask').showModal();
  }

  // --- ring: 24 uur, middernacht onderaan ---
  function ring(p, now) {
    const from = L.atTime(day, '00:00'), to = L.atTime(L.addDays(day, 1), '00:00'), R = 128, C = 160;
    const pt = (f, r) => { const a = (f + .5) * 2 * Math.PI; return [C + r * Math.sin(a), C - r * Math.cos(a)].map(x => x.toFixed(1)); };
    const arc = (a, b, cls, w) => {
      const x = (Math.max(a, from) - from) / (to - from), y = (Math.min(b, to) - from) / (to - from);
      if (y <= x) return '';
      const e = Math.min(y, x + .9999), s = pt(x, R), t = pt(e, R);
      return `<path class="${cls}" fill="none" stroke-width="${w}" d="M${s}A${R} ${R} 0 ${e - x > .5 ? 1 : 0} 1 ${t}"/>`;
    };
    let h = `<circle class="track" cx="${C}" cy="${C}" r="${R}" fill="none" stroke-width="22"/>`;
    for (const s of data.sleeps) if (s.end > from && s.start < to) h += arc(s.start, s.end, 'slept', 22);
    if (data.active) h += arc(data.active.start, now, 'slept', 22);
    if (day === today()) for (const x of p.plan || []) h += arc(x.start, x.end || to, 'plan', 14);
    for (const [f, l] of [[0, '0'], [.25, '6'], [.5, '12'], [.75, '18']]) { const [x, y] = pt(f, R - 25); h += `<text x="${x}" y="${y}">${l}</text>`; }
    if (now >= from && now < to) { const [x, y] = pt((now - from) / (to - from), R); h += `<circle class="now" cx="${x}" cy="${y}" r="9"/>`; }
    html('ring', h);
  }

  function renderToday(now) {
    const isToday = day === today(), a = data.active, b = data.baby, skipped = !!data.skips[day];
    const p = L.predict({ ...data, now });
    text('daytitle', dayName(day)); $('next').disabled = day >= L.addDays(today(), 1);
    ring(p, now);
    const st = L.dayStats(data.sleeps, data.skips, day, now);
    let label = '', time = '', sub = '';
    if (!isToday) { label = skipped ? 'Overgeslagen' : 'Geslapen'; time = skipped ? '–' : dur(st.napMin + st.nightMin); sub = skipped ? '' : st.naps + (st.naps === 1 ? ' dutje' : ' dutjes'); }
    else if (a) { label = a.kind === 'night' ? 'Nacht' : 'Slaapt'; time = dur((now - a.start) / MIN); sub = 'sinds ' + hm(a.start) + (p.expectedEnd ? `, wakker rond ${hm(p.expectedEnd)}` : ''); }
    else if (skipped) { label = 'Overgeslagen'; time = '–'; sub = 'Vandaag telt niet mee'; }
    else if (p.status === 'unknown') { label = 'Wakker sinds'; time = '?'; sub = 'Vul het hieronder in'; }
    else if (p.status === 'nightwake') { label = 'Wakker'; time = dur((now - p.wake.at) / MIN); sub = 'Het is nacht'; }
    else if (p.next) {
      const m = (p.next.due - now) / MIN, lead = b.leadMin ?? 15, what = p.next.kind === 'night' ? 'Bedtijd' : 'Dutje';
      label = m < -1 ? what + ' was verwacht' : m <= lead ? 'Bijna tijd: ' + what.toLowerCase() : what + ' over';
      time = m < -1 ? hm(p.next.due) : dur(m);
      sub = (m < -1 ? '' : `rond ${hm(p.next.start)}, `) + 'wakker ' + dur((now - p.wake.at) / MIN);
      if (m < -1) sub = sub[0].toUpperCase() + sub.slice(1);
    }
    text('r-label', label); text('r-time', time); text('r-sub', sub);

    const night = L.isNight(now, b);
    show('actions', isToday && (a || !skipped));
    text('go', a ? 'Wakker, stop slaap' : night ? 'Start nacht' : 'Start dutje'); $('go').dataset.kind = night ? 'night' : 'nap';
    show('alt', !a); text('alt', night ? 'Toch een dutje' : 'Toch een nacht'); $('alt').dataset.kind = night ? 'nap' : 'night';
    show('early', !!a); show('cancel', !!a);
    show('wakeform', isToday && !a && !skipped && p.status === 'unknown');
    show('skipcard', skipped); show('skip', !skipped); show('add', !skipped && day <= today());
    if (skipped) text('skiptext', `Starten staat uit en deze dag telt niet mee in gemiddelden en voorspellingen, voor jullie allebei.${st.sleeps.length ? ' Wat al was ingevoerd, blijft bewaard.' : ''}${day === today() ? ' Vanaf 04:00 vannacht begint de nieuwe dag.' : ''}`);
    text('skip', day === today() ? 'Vandaag overslaan' : day > today() ? 'Morgen overslaan' : 'Deze dag overslaan');

    const plan = isToday && p.plan && p.plan.length ? p.plan : null;
    show('plan', !!plan);
    if (plan) {
      html('planlist', plan.map(x => `<li><div><i class="${x.kind}"></i><span>${x.kind === 'night' ? 'Bedtijd' : 'Dutje'}</span><b>${x.end ? hm(x.start) + ' – ' + hm(x.end) : 'rond ' + hm(x.start)}</b></div></li>`).join(''));
      text('why', `Advies bij ${p.months} ${p.months === 1 ? 'maand' : 'maanden'}: ${dur(p.advice.min)} tot ${dur(p.advice.max)} wakker tussen slaapjes. ` + (p.personal.count ? `Bijgesteld met ${p.personal.count} gemeten wakkertijden van de laatste 10 dagen.` : 'Nog geen eigen patroon; dat groeit vanzelf.'));
    }
    const rows = st.sleeps.map(s => `<li><button data-id="${esc(s.id)}"><i class="${s.kind === 'night' ? 'night' : 'nap'}"></i><span>${s.kind === 'night' ? 'Nacht' : 'Dutje'} ${hm(s.start)} – ${hm(s.end)}</span><b>${dur((s.end - s.start) / MIN)}</b></button></li>`);
    if (a && L.sleepDay(a) === day) rows.push(`<li><button data-id="active"><i class="${a.kind === 'night' ? 'night' : 'nap'}"></i><span>${a.kind === 'night' ? 'Nacht' : 'Dutje'} sinds ${hm(a.start)}</span><b>bezig</b></button></li>`);
    html('list', rows.join('') || '<li><div style="display:block">Nog niets ingevoerd.</div></li>');
    text('daytotal', st.sleeps.length ? `Dutjes ${dur(st.napMin)}, nacht ${dur(st.nightMin)}. Tik op een regel om de tijd aan te passen.` : '');
    document.body.dataset.mode = a ? 'asleep' : 'awake';
  }

  function renderStats(now) {
    const keys = Array.from({ length: range }, (_, i) => L.addDays(today(), -i)), s = L.summary(data.sleeps, data.skips, keys, now);
    const v = x => x == null ? '–' : dur(x), tile = (t, x, sub) => `<div><dt>${t}</dt><dd>${x}</dd><dt>${sub}</dt></div>`;
    const m = L.ageMonths(data.baby, now), ad = m == null ? null : L.advice(m);
    html('tiles', tile('Slaap per etmaal', v(s.total), s.counted ? `gemiddeld over ${s.counted} ${s.counted === 1 ? 'dag' : 'dagen'}` : 'nog geen volledige dag') +
      tile('Wakkertijd', v(s.wake), ad ? `advies ${dur(ad.min)}–${dur(ad.max)}` : '') +
      tile('Dutjes per dag', s.naps == null ? '–' : s.naps.toFixed(1).replace('.', ','), s.day == null ? '' : `samen ${dur(s.day)}`) + tile('Nacht', v(s.night), 'gemiddelde slaap'));
    // Elke rij loopt van 06:00 tot 10:00 de volgende ochtend, zodat een nacht één hele balk blijft.
    const row = d => {
      const f = L.atTime(d.key, '06:00'), t = L.atTime(L.addDays(d.key, 1), '10:00');
      const list = d.key === today() && data.active && L.sleepDay(data.active) === d.key ? [...d.sleeps, { ...data.active, end: now }] : d.sleeps;
      const bars = d.skipped ? '' : list.map(x => { const a = Math.max(x.start, f), b = Math.min(x.end, t); return b <= a ? '' : `<span class="bar ${x.kind === 'night' ? 'night' : ''}" title="${x.kind === 'night' ? 'Nacht' : 'Dutje'} ${hm(x.start)} – ${hm(x.end)}" style="left:${((a - f) / (t - f) * 100).toFixed(2)}%;width:${((b - a) / (t - f) * 100).toFixed(2)}%"></span>`; }).join('');
      const lab = L.keyDate(d.key).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric' }), tot = d.skipped ? '–' : d.sleeps.length ? dur(d.napMin + d.nightMin) : '';
      return `<button class="day" data-day="${d.key}" aria-label="${lab}: ${d.skipped ? 'overgeslagen' : `${d.naps} dutjes, totaal ${tot || 'niets'}`}"><span>${lab}</span><span class="track ${d.skipped ? 'off' : ''}">${bars}</span><span>${tot}</span></button>`;
    };
    html('days', '<div class="axis"><span></span><div>' + [6, 12, 18, 0, 6].map((h, i) => `<span style="left:${(i * 600 / 28).toFixed(1)}%">${h}</span>`).join('') + '</div><span></span></div>' + s.days.map(row).join(''));
  }

  function fillSettings() {
    const b = data.baby || {};
    $('b-name').value = b.name || ''; $('b-birth').value = b.birth || ''; $('b-due').value = b.due || ''; $('b-bed').value = b.bedtime || '19:30'; $('b-lead').value = String(b.leadMin ?? 15);
    $('b-birth').max = L.dateKey(Date.now());
  }
  function renderSettings(now) {
    const m = data.baby ? L.ageMonths(data.baby, now) : null, me = m == null ? null : L.advice(m);
    text('set-title', data.baby ? 'Instellingen' : 'Welkom bij Dutjes');
    show('importcard', !!data.baby); show('agecard', !!data.baby); show('imp-undo', Object.keys(data.imports).length > 0);
    let prev = 0;
    html('ages', L.AGES.map(a => { const l = a.until > 24 ? 'vanaf 24 mnd' : a.until - prev === 1 ? prev + ' mnd' : `${prev}–${a.until - 1} mnd`; prev = a.until; return `<tr class="${a === me ? 'me' : ''}"><td>${l}</td><td>${dur(a.min)} – ${dur(a.max)}</td><td>${a.naps[0] === a.naps[1] ? a.naps[0] : a.naps.join('–')}</td></tr>`; }).join(''));
  }

  function render() {
    if (!data || (!data.baby && !sure)) return;
    const now = Date.now(); day ||= today();
    if (!data.baby && view !== 'settings') { view = 'settings'; fillSettings(); }
    show('v-loading', false); show('nav', !!data.baby);
    for (const v of ['today', 'stats', 'settings']) show('v-' + v, v === view);
    document.querySelectorAll('nav button').forEach(b => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    document.body.dataset.mode = data.active ? 'asleep' : 'awake';
    if (view === 'today') renderToday(now); else if (view === 'stats') renderStats(now); else renderSettings(now);
    document.querySelectorAll('.bn').forEach(e => { e.textContent = name(); });
  }
  function go(v) { view = v; if (v === 'today') day = today(); if (v === 'settings') fillSettings(); render(); scrollTo(0, 0); }

  // --- slaap starten, stoppen, aanpassen ---
  const start = kind => save(async () => {
    if (data.skips[today()]) return;
    if (!await store.start(kind, Date.now())) toast('Er loopt al een slaap, gestart op de andere telefoon.');
    else toast(kind === 'night' ? 'Nacht gestart' : 'Dutje gestart');
  });
  $('go').onclick = () => {
    const a = data.active;
    if (!a) return start($('go').dataset.kind);
    save(async () => {
      const now = Date.now();
      if (now - a.start < MIN) { await store.cancel(); return toast('Korter dan een minuut, niet bewaard'); }
      await store.stop(a, now); toast(`Gestopt na ${dur((now - a.start) / MIN)}`, () => save(() => store.resume(a)));
    });
  };
  $('alt').onclick = () => start($('alt').dataset.kind);
  $('early').onclick = () => save(async () => {
    const a = data.active; if (!a) return;
    const s = a.start - 5 * MIN;
    if (data.sleeps.some(x => x.start < s + 5 * MIN && x.end > s)) return toast('Dan overlapt het met de vorige slaap.');
    await store.setActive({ ...a, start: s });
  });
  $('cancel').onclick = () => { const a = data.active; if (a) save(async () => { await store.cancel(); toast('Niet bewaard', () => save(() => store.setActive(a))); }); };
  $('wakeform').onsubmit = e => {
    e.preventDefault(); let t = L.atTime(L.dateKey(Date.now()), $('wakeat').value);
    if (t > Date.now()) t -= L.DAY;
    if (Date.now() - t > 10 * L.HOUR) return toast('Kies een tijd in de afgelopen 10 uur.');
    save(() => store.wake(t));
  };

  function openSheet(s, isNew) {
    editing = { id: s.id, active: s.id === 'active', isNew, imported: s.imported };
    text('s-title', isNew ? 'Slaap toevoegen' : 'Slaap aanpassen'); $(s.kind === 'night' ? 's-night' : 's-nap').checked = true;
    $('s-start').value = typeof s.start === 'string' ? s.start : local(s.start); $('s-end').value = typeof s.end === 'string' ? s.end : s.end ? local(s.end) : '';
    show('s-endwrap', !editing.active); $('s-end').required = !editing.active; show('s-del', !isNew && !editing.active); text('s-err', '');
    if (!$('sheet').open) $('sheet').showModal();
  }
  $('list').onclick = e => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    if (b.dataset.id === 'active') { if (data.active) openSheet({ ...data.active, id: 'active' }); return; }
    const s = data.sleeps.find(x => x.id === b.dataset.id); if (s) openSheet(s);
  };
  $('add').onclick = () => {
    const now = Date.now(), end = day === today() ? now : L.atTime(day, '13:00');
    openSheet({ id: 'm' + now.toString(36), kind: 'nap', start: end - 60 * MIN, end }, true);
  };
  $('sheetform').onsubmit = e => {
    e.preventDefault(); const now = Date.now(), ed = editing, old = data.sleeps.find(x => x.id === ed.id);
    // Een niet gewijzigd veld houdt zijn exacte tijd (het veld zelf kent alleen minuten).
    const read = (id, was) => was && local(was) === $(id).value ? was : +new Date($(id).value);
    const was = ed.active ? data.active : old;
    const s = { id: ed.id, kind: $('s-night').checked ? 'night' : 'nap', start: read('s-start', was && was.start), end: ed.active ? null : read('s-end', was && was.end) };
    const err = m => text('s-err', m);
    if (ed.active && !data.active) return err('Deze slaap is intussen al gestopt.');
    if (!s.start || (!ed.active && !s.end)) return err('Vul beide tijden in.');
    if (s.start > now || s.end > now) return err('Deze tijd ligt in de toekomst.');
    if (!ed.active && s.end <= s.start) return err('Het einde moet na het begin liggen.');
    if (((s.end || now) - s.start) > 16 * L.HOUR) return err('Dit is langer dan 16 uur. Controleer de datum.');
    if (ed.isNew && data.skips[L.sleepDay(s)]) return err('Deze dag wordt overgeslagen.');
    const others = data.sleeps.filter(x => x.id !== ed.id).concat(!ed.active && data.active ? [data.active] : []), hit = others.find(x => L.overlaps(x, s));
    if (hit) return err(`Dit overlapt met de slaap van ${hm(hit.start)}${hit.end ? ' tot ' + hm(hit.end) : ''}.`);
    $('sheet').close();
    save(async () => { ed.active ? await store.setActive({ ...data.active, kind: s.kind, start: s.start }) : await store.saveSleep(s); toast('Opgeslagen'); });
  };
  $('s-close').onclick = () => $('sheet').close(); $('a-no').onclick = () => $('ask').close();
  $('sheet').onclose = () => { editing = null; };
  $('s-del').onclick = () => { const s = data.sleeps.find(x => x.id === editing.id); $('sheet').close(); if (s) save(async () => { await store.removeSleep(s); toast('Verwijderd', () => save(() => store.saveSleep(s))); }); };
  $('toast').lastElementChild.onclick = () => { $('toast').hidden = true; if (undo) undo(); undo = null; };

  // --- dagen en overslaan ---
  $('prev').onclick = () => { day = L.addDays(day, -1); render(); }; $('next').onclick = () => { day = L.addDays(day, 1); render(); };
  $('skip').onclick = () => {
    const d = day, running = d === today() && data.active;
    ask(`${dayName(d)} overslaan?`, 'Jullie kunnen dan allebei geen slaap starten en deze dag telt niet mee in gemiddelden en voorspellingen. Wat er al staat blijft bewaard.' + (running ? ' De slaap die nu loopt kun je nog wel stoppen.' : ''), 'Overslaan', () => save(() => store.skip(d)));
  };
  $('unskip').onclick = () => { const d = day; save(() => store.unskip(d)); };
  $('days').onclick = e => { const b = e.target.closest('[data-day]'); if (b) { view = 'today'; day = b.dataset.day; render(); scrollTo(0, 0); } };
  document.querySelector('.seg').onclick = e => { const b = e.target.closest('[data-range]'); if (!b) return; range = +b.dataset.range; document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b)); render(); };
  $('nav').onclick = e => { const b = e.target.closest('[data-view]'); if (b) go(b.dataset.view); };

  // --- instellingen en import ---
  $('babyform').onsubmit = e => {
    e.preventDefault(); const b = { name: $('b-name').value.trim(), birth: $('b-birth').value, bedtime: $('b-bed').value, leadMin: +$('b-lead').value };
    if ($('b-due').value) b.due = $('b-due').value;
    const wrong = !b.name ? 'Vul een naam in.' : L.keyDate(b.birth) > Date.now() ? 'De geboortedatum ligt in de toekomst.' : b.bedtime < '16:00' ? 'Kies een bedtijd vanaf 16:00.' : '';
    text('b-err', wrong); if (wrong) return;
    const first = !data.baby;
    save(async () => { await store.saveBaby(b); toast('Opgeslagen'); if (first) view = 'today'; });
  };
  $('file').onchange = async () => {
    const f = $('file').files[0]; pendingImport = null; show('imp-go', false); if (!f) return;
    let r; try { r = L.importCsv(await f.text(), Date.now()); } catch { r = { error: 'Het bestand kon niet worden gelezen.' }; }
    if (r.error) return text('imp-out', r.error);
    const own = data.sleeps.filter(s => !s.imported).concat(data.active || []), ids = new Set(data.sleeps.map(s => s.id));
    const fresh = r.sleeps.filter(s => !ids.has(s.id) && !own.some(o => L.overlaps(o, s))), n = k => fresh.filter(s => s.kind === k).length, d = t => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
    const same = r.sleeps.length - fresh.length;
    text('imp-out', (fresh.length ? `Gevonden: ${n('nap')} dutjes en ${n('night')} nachten, van ${d(fresh[0].start)} tot ${d(fresh.at(-1).start)}.` : 'Geen nieuwe slaap gevonden.') + (same ? ` ${same} staan er al in of overlappen.` : '') + (r.bad ? ` ${r.bad} regels zijn onvolledig of overlappen en gaan niet mee.` : '') + (r.ignored ? ` ${r.ignored} andere regels (zoals voeding) worden overgeslagen.` : ''));
    if (fresh.length) { pendingImport = fresh; show('imp-go', true); }
  };
  $('imp-go').onclick = () => { const l = pendingImport; if (l) save(async () => { text('imp-out', 'Bezig met importeren…'); try { await store.importSleeps(l, data.imports); } catch (e) { text('imp-out', 'Import niet afgerond. Probeer het opnieuw; dubbele regels worden voorkomen.'); throw e; } pendingImport = null; show('imp-go', false); $('file').value = ''; text('imp-out', `Klaar: ${l.length} slaapjes geïmporteerd.`); }); };
  $('imp-undo').onclick = () => ask('Import verwijderen?', 'Alle geïmporteerde slaapjes verdwijnen. Wat jullie zelf hebben ingevoerd of aangepast blijft staan.', 'Verwijderen', () => save(async () => { await store.clearImport(data.imports); text('imp-out', 'Import verwijderd.'); }));

  // --- opstarten; bij een nieuwe versie blijft half ingevulde invoer staan ---
  const FIELDS = ['b-name', 'b-birth', 'b-due', 'b-bed', 'b-lead', 'wakeat'];
  const hot = window.claude && window.claude.hot;
  hot?.snapshot?.(() => ({ view, day, range, form: FIELDS.map(i => $(i).value), sheet: editing && { ...editing, kind: $('s-night').checked ? 'night' : 'nap', start: $('s-start').value, end: $('s-end').value } }));
  function boot(old) {
    if (old && old.view) restore = old;
    openStore((d, s) => {
      data = d; sure = s;
      if (restore && (d.baby || s)) {
        const o = restore; restore = null; view = o.view; day = o.day; range = o.range || 7;
        document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', +x.dataset.range === range));
        render(); FIELDS.forEach((i, n) => { $(i).value = o.form[n]; });
        if (o.sheet) openSheet({ ...o.sheet, id: o.sheet.active ? 'active' : o.sheet.id }, o.sheet.isNew);
      } else render();
    }, why => {
      const n = { slow: 'De gegevens zijn nog niet bereikbaar. Wat je ziet kan verouderd zijn.', lost: 'Verbinding met de gegevens kwijt. Open de app opnieuw.', none: 'De gedeelde gegevens zijn hier niet beschikbaar. Log in bij Claude en open de link opnieuw.' }[why];
      show('note', !!n); text('note', n || '');
    }).then(s => { store = s; render(); });
  }
  let lastDay = today();
  setInterval(() => { const t = today(); if (t !== lastDay) { if (day === lastDay) day = t; lastDay = t; } if (!document.hidden) render(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);
}
