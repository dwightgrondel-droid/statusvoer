/* Opslag. Twee uitvoeringen met dezelfde functies:
   - ClaudeStore: gedeelde database van de Claude-testversie
   - LocalStore:  alleen deze browser, voor ontwikkelen (localhost of file)
   De gehoste versie krijgt hier een derde uitvoering bij, die met de eigen server praat.

   Documenten: app/baby, app/active, app/wake, sleeps/<id>, skips/<jjjj-mm-dd>, imports/<jjjj-mm>.
   Er is één document voor de lopende slaap, dus twee telefoons kunnen nooit twee slaapjes tegelijk hebben lopen. */
(function () {
  // Voegt import en eigen invoer samen; eigen invoer (ook een verwijdering) wint.
  function merge(raw) {
    const map = new Map();
    for (const m of Object.values(raw.imports)) for (const s of m.sleeps || []) map.set(s.id, { ...s, imported: true });
    for (const [id, s] of Object.entries(raw.sleeps)) if (s.deleted) map.delete(id); else map.set(id, { id, ...s });
    const sleeps = [...map.values()].filter(s => s.start && s.end).sort((a, b) => a.start - b.start);
    const a = raw.app.active;
    return {
      baby: raw.app.baby || null, wakeAt: raw.app.wake ? raw.app.wake.at : null, sleeps, skips: raw.skips, imports: raw.imports,
      active: a && a.start && !raw.sleeps[a.id] ? a : null
    };
  }
  const COLS = ['app', 'sleeps', 'skips', 'imports'];

  function claudeStore(db, onChange, onProblem) {
    const raw = { app: {}, sleeps: {}, skips: {}, imports: {} }, seen = {}, sure = {};
    const push = () => { if (COLS.every(c => seen[c])) onChange(merge(raw), COLS.every(c => sure[c])); };
    const timer = setTimeout(() => onProblem('slow'), 10000);
    for (const c of COLS) {
      const q = c === 'sleeps' ? db.collection(c).orderBy('start', 'desc').limit(1000) : db.collection(c);
      q.onSnapshot(s => {
        raw[c] = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
        seen[c] = true;
        if (!s.metadata.fromCache) sure[c] = true;
        if (COLS.every(x => sure[x])) { clearTimeout(timer); onProblem(null); }
        push();
      }, () => { clearTimeout(timer); onProblem('lost'); });
    }
    return {
      get: async p => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; },
      set: (p, v) => db.doc(p).set(v),
      del: p => db.doc(p).delete()
    };
  }

  function localStore(onChange) {
    const KEY = 'dutjes-dev';
    const read = () => ({ app: {}, sleeps: {}, skips: {}, imports: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') });
    const push = () => onChange(merge(read()), true);
    const change = (p, f) => { const r = read(), [c, id] = p.split('/'); f(r[c], id); localStorage.setItem(KEY, JSON.stringify(r)); push(); };
    addEventListener('storage', push);
    setTimeout(push);
    return {
      get: async p => { const [c, id] = p.split('/'); return read()[c][id] || null; },
      set: async (p, v) => change(p, (o, id) => { o[id] = v; }),
      del: async p => change(p, (o, id) => { delete o[id]; })
    };
  }

  // Handelingen die beide uitvoeringen delen.
  function actions(s) {
    return {
      saveBaby: b => s.set('app/baby', b),
      async start(kind, at) {
        const a = await s.get('app/active');
        if (a && a.start && !(await s.get('sleeps/' + a.id))) return false; // de ander was eerder
        await s.set('app/active', { id: 's' + at.toString(36) + Math.random().toString(36).slice(2, 6), kind, start: at });
        return true;
      },
      setActive: a => s.set('app/active', { id: a.id, kind: a.kind, start: a.start }),
      async stop(a, at) { await s.set('sleeps/' + a.id, { kind: a.kind, start: a.start, end: at }); await s.del('app/active'); },
      async resume(a) { await s.del('sleeps/' + a.id); await s.set('app/active', a); },
      cancel: () => s.del('app/active'),
      saveSleep: x => s.set('sleeps/' + x.id, { kind: x.kind, start: x.start, end: x.end }),
      removeSleep: x => x.imported || /^n\d/.test(x.id) ? s.set('sleeps/' + x.id, { start: x.start, deleted: true }) : s.del('sleeps/' + x.id),
      wake: at => s.set('app/wake', { at }),
      skip: day => s.set('skips/' + day, { at: Date.now() }),
      unskip: day => s.del('skips/' + day),
      async importSleeps(list, current) {
        const months = {};
        for (const x of list) (months[Logic.dateKey(x.start).slice(0, 7)] ||= []).push({ id: x.id, kind: x.kind, start: x.start, end: x.end });
        for (const [m, add] of Object.entries(months)) {
          const by = new Map(((current[m] || {}).sleeps || []).map(x => [x.id, x]));
          add.forEach(x => by.set(x.id, x));
          await s.set('imports/' + m, { sleeps: [...by.values()] });
        }
      },
      async clearImport(current) { for (const m of Object.keys(current)) await s.del('imports/' + m); }
    };
  }

  window.openStore = async function (onChange, onProblem) {
    const local = location.protocol === 'file:' || location.hostname === 'localhost';
    if (local) return actions(localStore(onChange));
    const db = window.claude && await window.claude.use('db');
    if (!db) { onProblem('none'); return null; }
    return actions(claudeStore(db, onChange, onProblem));
  };
})();
