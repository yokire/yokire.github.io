// Поддельная база с теми же правилами, что функции quiz_* в SQL, но быстрее
window.makeQuizServer = function (opts) {
  const COUNT = opts.countdown, GAP = opts.gap;
  const nicks = {}, rooms = {};
  function phase(r) {
    if (r.status === 'lobby' || r.status === 'closed') return { phase: r.status, idx: 0, left: 0 };
    let e = (Date.now() - r.started) / 1000 - COUNT;
    if (e < 0) return { phase: 'countdown', idx: 0, left: Math.ceil(-e * 1000) };
    const k = Math.floor(e / (r.secs + GAP));
    if (k >= r.n) return { phase: 'finished', idx: r.n, left: 0 };
    const w = e - k * (r.secs + GAP);
    if (w < r.secs) return { phase: 'question', idx: k, left: Math.ceil((r.secs - w) * 1000) };
    return { phase: 'reveal', idx: k, left: Math.ceil((r.secs + GAP - w) * 1000) };
  }
  const calls = [];
  const fns = {
    quiz_me(u) { return { nick: nicks[u] || null }; },
    quiz_set_nick(u, a) {
      const v = (a.p_nick || '').trim().replace(/\s+/g, ' ');
      if (v.length < 2 || v.length > 20) return { error: 'length' };
      if (Object.keys(nicks).some(k => k !== u && nicks[k].toLowerCase() === v.toLowerCase())) return { error: 'taken' };
      nicks[u] = v; return { nick: v };
    },
    quiz_create(u, a) {
      if (!nicks[u]) return { error: 'nick' };
      const qs = a.p_questions;
      if (!Array.isArray(qs) || qs.length < 3) return { error: 'questions' };
      for (const q of qs) if (!(q.right >= 0 && q.right < q.options.length)) return { error: 'questions' };
      const code = 'K' + Math.random().toString(36).slice(2, 6).toUpperCase();
      rooms[code] = { code, host: u, title: a.p_title, topic: a.p_topic, n: qs.length, secs: opts.secs, status: 'lobby', qs, players: [{ u, score: 0, correct: 0 }], answers: {} };
      return { code };
    },
    quiz_join(u, a) {
      if (!nicks[u]) return { error: 'nick' };
      const r = rooms[(a.p_code || '').toUpperCase()];
      if (!r || r.status === 'closed') return { error: 'notfound' };
      if (r.players.some(p => p.u === u)) return { code: r.code };
      if (r.status !== 'lobby') return { error: 'started' };
      r.players.push({ u, score: 0, correct: 0 }); return { code: r.code };
    },
    quiz_leave(u, a) { const r = rooms[a.p_code]; if (r && r.status === 'lobby') { if (r.host === u) r.status = 'closed'; else r.players = r.players.filter(p => p.u !== u); } return { ok: true }; },
    quiz_start(u, a) { const r = rooms[a.p_code]; if (!r) return { error: 'notfound' }; if (r.host !== u) return { error: 'host' }; if (r.status === 'lobby') { r.status = 'playing'; r.started = Date.now(); } return { ok: true }; },
    quiz_answer(u, a) {
      const r = rooms[a.p_code]; const ph = phase(r);
      if (ph.phase !== 'question' || ph.idx !== a.p_idx) return { error: 'late' };
      const key = u + ':' + a.p_idx; if (r.answers[key]) return { error: 'again' };
      const ok = a.p_choice === r.qs[a.p_idx].right;
      const pts = ok ? 500 + Math.round(500 * ph.left / (r.secs * 1000)) : 0;
      r.answers[key] = { choice: a.p_choice, right: ok, points: pts };
      const p = r.players.find(p => p.u === u); p.score += pts; if (ok) p.correct++;
      return { ok: true };
    },
    quiz_state(u, a) {
      const r = rooms[(a.p_code || '').toUpperCase()];
      if (!r) return { error: 'notfound' };
      if (!r.players.some(p => p.u === u)) return { error: 'notplayer', status: r.status };
      const ph = phase(r); if (ph.phase === 'finished') r.status = 'finished';
      const players = r.players.slice().sort((x, y) => y.score - x.score).map(p => {
        const an = r.answers[p.u + ':' + ph.idx];
        return {
          nick: nicks[p.u], me: p.u === u, host: p.u === r.host, score: p.score, correct: p.correct,
          answered: !!an,
          last: ph.phase === 'reveal' && an ? { right: an.right, points: an.points } : null
        };
      });
      const res = { now: Date.now(), code: r.code, title: r.title, topic: r.topic, n: r.n, secs: r.secs, host: r.host === u, status: r.status, phase: ph.phase, idx: ph.idx, left: ph.left, players };
      if (ph.phase === 'question' || ph.phase === 'reveal') {
        const q = r.qs[ph.idx]; const m = r.answers[u + ':' + ph.idx];
        res.question = { q: q.q, options: q.options };
        res.my = m ? { choice: m.choice, right: ph.phase === 'reveal' ? m.right : null, points: ph.phase === 'reveal' ? m.points : null } : null;
        res.right = ph.phase === 'reveal' ? q.right : null;
      }
      return res;
    },
    quiz_leaders() { return []; },
    quiz_my_rooms() { return []; }
  };
  return {
    rooms, nicks, calls,
    client(u) {
      return { rpc(name, args) { calls.push([u, name]); return new Promise(res => setTimeout(() => res({ data: JSON.parse(JSON.stringify(fns[name](u, args || {}))), error: null }), 30)); } };
    }
  };
};
