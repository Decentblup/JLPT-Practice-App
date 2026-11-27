(function(){
"use strict";
/* ---------- data ---------- */
const POINTS = window.N2 || [];
const BYID = {};
function parseQ(raw){
  const k = raw.indexOf('#');
  const jp = (k < 0 ? raw : raw.slice(0, k)).trim();
  const en = k < 0 ? '' : raw.slice(k + 1).trim();
  let ai = -1, ans = '', alt = null;
  const parts = jp.split('/').map((s, i) => {
    const m = s.match(/^\[(.+)\]$/);
    if (m) { ai = i; const o = m[1].split('|'); ans = o[0]; if (o.length > 1) alt = o.slice(1); return ans; }
    return s;
  });
  return { parts, ai, ans, alt, en };
}
POINTS.forEach((p, i) => { p.i = i; p.qs = p.q.map(parseQ); BYID[p.id] = p; });

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const now = () => Date.now();
const MIN = 60e3;

/* ---------- state + persistence ---------- */
const DEFAULT_SETTINGS = { newPerDay: 10, resetHour: 4, orderPct: 35, showEn: true };
let S = null;
let store = { kind: 'none', ref: null };
function freshState(){ return { v: 1, cards: {}, days: {}, settings: { ...DEFAULT_SETTINGS } }; }
function normalize(s){
  if (!s || typeof s !== 'object' || !s.cards) return freshState();
  s.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  s.days = s.days || {};
  return s;
}
const LS_KEY = 'n2-grammar-srs-v1';
function lsGet(){ try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch(e){ return null; } }
function lsSet(v){ try { localStorage.setItem(LS_KEY, JSON.stringify(v)); } catch(e){} }

async function initStore(){
  store = { kind: 'local', ref: null };
  S = normalize(lsGet());
}
let saveTimer = null, saving = false, dirty = false;
function save(){ dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 700); }
async function flush(){
  if (!dirty || saving) return;
  dirty = false;
  const json = JSON.stringify(S);
  if (store.kind === 'db') {
    saving = true;
    try { await store.ref.set({ json, updatedAt: now() }); }
    catch(e){ console.warn('save failed', e); dirty = true; lsSet(S); }
    saving = false;
    if (dirty) save();
  } else lsSet(S);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

/* ---------- day + scheduling ---------- */
function dayNum(t = now()){
  const d = new Date(t - S.settings.resetHour * 3600e3);
  return Math.floor((d.getTime() - d.getTimezoneOffset() * MIN) / 864e5);
}
function dayRec(day = dayNum()){ return S.days[day] || (S.days[day] = { n: 0, r: 0, c: 0, extra: 0 }); }
function card(id){ return S.cards[id]; }
function newCard(){ return { st: 'n', step: 0, due: 0, dd: 0, ivl: 0, ef: 2.5, reps: 0, lapses: 0, seen: [] }; }
const LSTEPS = [1, 10];   // minutes
const RSTEP = 10;         // relearn step, minutes
function fuzz(ivl){ if (ivl < 3) return Math.round(ivl); const f = Math.max(1, Math.round(ivl * 0.05)); return Math.round(ivl) + rnd(2 * f + 1) - f; }
function graduate(c, ivl){ c.st = 'r'; c.ivl = ivl; c.dd = dayNum() + ivl; c.step = 0; }

function grade(id, g){
  let c = card(id); if (!c) c = S.cards[id] = newCard();
  const t = now(), today = dayNum(), rec = dayRec(today);
  rec.r++; if (g > 1) rec.c++;
  c.reps++; c.last = t;
  if (c.st === 'n') { c.st = 'l'; c.step = 0; rec.n++; }
  if (c.st === 'l' || c.st === 'rl') {
    const relearn = c.st === 'rl';
    if (g === 1) { c.step = 0; c.due = t + (relearn ? RSTEP : LSTEPS[0]) * MIN; }
    else if (g === 2) { c.due = t + (relearn ? RSTEP : (c.step === 0 ? 6 : LSTEPS[c.step])) * MIN; }
    else if (g === 3) {
      c.step++;
      if (!relearn && c.step < LSTEPS.length) c.due = t + LSTEPS[c.step] * MIN;
      else graduate(c, relearn ? Math.max(1, c.ivl) : 1);
    } else graduate(c, relearn ? Math.max(2, c.ivl + 1) : 4);
  } else if (c.st === 'r') {
    const late = Math.max(0, today - c.dd);
    if (g === 1) {
      c.lapses++; c.ef = Math.max(1.3, c.ef - 0.2); c.ivl = Math.max(1, Math.round(c.ivl * 0.5));
      c.st = 'rl'; c.step = 0; c.due = t + RSTEP * MIN;
    } else {
      let ivl;
      if (g === 2) { ivl = Math.max(c.ivl + 1, c.ivl * 1.2); c.ef = Math.max(1.3, c.ef - 0.15); }
      else if (g === 3) ivl = Math.max(c.ivl + 1, (c.ivl + late / 2) * c.ef);
      else { ivl = Math.max(c.ivl + 2, (c.ivl + late) * c.ef * 1.3); c.ef += 0.15; }
      c.ivl = Math.max(1, fuzz(Math.min(ivl, 3650))); c.dd = today + c.ivl;
    }
  }
  save();
}
// preview label for a grade button
function preview(id, g){
  const c = card(id) || newCard();
  const fmtD = d => d < 1 ? '<1d' : d < 30 ? d + 'd' : d < 365 ? (d / 30).toFixed(1).replace('.0','') + 'mo' : (d / 365).toFixed(1) + 'y';
  if (c.st === 'n' || c.st === 'l') {
    if (g === 1) return '1m';
    if (g === 2) return (c.step === 0 ? 6 : LSTEPS[c.step] || 10) + 'm';
    if (g === 3) return (c.st === 'n' || c.step + 1 < LSTEPS.length) ? (LSTEPS[Math.min(c.st === 'n' ? 1 : c.step + 1, 1)]) + 'm' : '1d';
    return '4d';
  }
  if (c.st === 'rl') return g === 1 ? RSTEP + 'm' : g === 2 ? RSTEP + 'm' : g === 3 ? fmtD(Math.max(1, c.ivl)) : fmtD(Math.max(2, c.ivl + 1));
  if (g === 1) return RSTEP + 'm';
  if (g === 2) return fmtD(Math.round(Math.max(c.ivl + 1, c.ivl * 1.2)));
  if (g === 3) return fmtD(Math.round(Math.max(c.ivl + 1, c.ivl * c.ef)));
  return fmtD(Math.round(Math.max(c.ivl + 2, c.ivl * c.ef * 1.3)));
}

function newLeftToday(){
  const rec = dayRec();
  const unseen = POINTS.filter(p => !card(p.id) || card(p.id).st === 'n').length;
  return Math.max(0, Math.min(unseen, S.settings.newPerDay + (rec.extra || 0) - rec.n));
}
function nextNewPoint(){ return POINTS.find(p => !card(p.id) || card(p.id).st === 'n') || null; }
function counts(){
  const t = now(), today = dayNum(); let learn = 0, rev = 0, learnLater = 0;
  for (const p of POINTS) { const c = card(p.id); if (!c) continue;
    if (c.st === 'l' || c.st === 'rl') { if (c.due <= t + 20 * MIN) learn++; else if (dayNum(c.due) <= today) learnLater++; }
    else if (c.st === 'r' && c.dd <= today) rev++;
  }
  return { learn, rev, learnLater, neu: newLeftToday() };
}

/* ---------- question building ---------- */
function orderWindows(q){
  const n = q.parts.length, all = [];
  if (n < 5 || q.ai < 0) return [];
  for (let s = Math.max(0, q.ai - 3); s <= Math.min(q.ai, n - 4); s++) all.push(s);
  const both = all.filter(s => s > 0 && s + 4 < n);
  if (both.length) return both;
  return all.filter(s => s > 0 || s + 4 < n);
}
function pickVariant(p, c){
  const seen = c ? c.seen || [] : [];
  const opts = [];
  p.qs.forEach((q, i) => { opts.push({ i, mode: 'f' }); if (orderWindows(q).length) opts.push({ i, mode: 'o' }); });
  const keep = Math.min(7, p.qs.length - 3);
  const recent = new Set(seen.slice(-keep));
  let pool = opts.filter(o => !recent.has(o.i));
  if (!pool.length) pool = opts;
  const wantOrder = Math.random() * 100 < S.settings.orderPct;
  let pool2 = pool.filter(o => (o.mode === 'o') === wantOrder);
  if (!pool2.length) pool2 = pool;
  return pool2[rnd(pool2.length)];
}
function buildQuestion(p, v){
  const q = p.qs[v.i];
  if (v.mode === 'f') {
    const pool = (q.alt || p.x).filter(x => x !== q.ans);
    const options = shuffle([q.ans, ...shuffle(pool).slice(0, 3)]);
    return { mode: 'f', p, q, i: v.i, options, correct: options.indexOf(q.ans) };
  }
  const ws = orderWindows(q); const s = ws[rnd(ws.length)];
  const chunks = q.parts.slice(s, s + 4);
  const star = [2, 2, 1, 3, 2, 0][rnd(6)]; // the real test most often stars the 3rd slot
  const options = shuffle(chunks.map((t, k) => ({ t, k })));
  return { mode: 'o', p, q, i: v.i, s, star, chunks, options: options.map(o => o.t), correct: options.findIndex(o => o.k === star) };
}

/* ---------- views ---------- */
let view = 'home';
let sess = null; // {mode:'srs'|'cram', cur, phase:'intro'|'ask'|'shown', picked, sinceNew, cramList, cramDone, cramRight}
function setView(v){
  view = v;
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', String(b.dataset.v === v || (v === 'detail' && b.dataset.v === 'browse'))));
  render();
  window.scrollTo(0, 0);
}
$('#nav').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.v === 'study' && (!sess || sess.mode !== 'srs')) startSrs(); setView(b.dataset.v); });
function render(){
  const m = $('#main');
  if (view === 'home') m.innerHTML = homeHTML();
  else if (view === 'study') m.innerHTML = studyHTML();
  else if (view === 'browse') m.innerHTML = browseHTML();
  else if (view === 'detail') m.innerHTML = detailHTML();
  else if (view === 'settings') m.innerHTML = settingsHTML();
  if (view === 'browse') { const s = $('#q'); s.value = browseQuery; s.addEventListener('input', () => { browseQuery = s.value; $('#blist').innerHTML = listItems(); }); }
}

function statusOf(p){ const c = card(p.id); if (!c || c.st === 'n') return 'n'; if (c.st === 'l' || c.st === 'rl') return 'l'; return c.ivl >= 21 ? 'm' : 'r'; }

function homeHTML(){
  const k = counts(), rec = dayRec(), total = POINTS.length;
  let nL = 0, nR = 0, nM = 0; POINTS.forEach(p => { const s = statusOf(p); if (s === 'l') nL++; else if (s === 'r') nR++; else if (s === 'm') nM++; });
  const nN = total - nL - nR - nM;
  const due = k.learn + k.rev + k.neu;
  const acc = rec.r ? Math.round(rec.c / rec.r * 100) : null;
  // 7-day forecast
  const today = dayNum(); const fc = [0,0,0,0,0,0,0];
  POINTS.forEach(p => { const c = card(p.id); if (c && c.st === 'r') { const d = Math.max(0, c.dd - today); if (d < 7) fc[d]++; } });
  const fmax = Math.max(1, ...fc);
  const dn = ['Today','Tmrw','+2','+3','+4','+5','+6'];
  const pct = n => (n / total * 100).toFixed(2) + '%';
  return `<div class="stack" style="margin-top:20px">
  <section class="sheet stack">
    <div class="qhead"><h2 style="font-family:var(--mincho);font-size:22px">今日の学習 <span class="muted small" style="font-family:var(--gothic);font-weight:400">Today</span></h2>
      <span class="muted small">${streak()} day streak${acc !== null ? ` · ${acc}% correct today` : ''}</span></div>
    <div class="today">
      <div class="c-new"><b>${k.neu}</b><span>New</span></div>
      <div class="c-learn"><b>${k.learn + k.learnLater}</b><span>Learning</span></div>
      <div class="c-rev"><b>${k.rev}</b><span>Review</span></div>
    </div>
    <div class="row">
      ${due ? `<button class="btn primary big" onclick="N2App.study()">Start studying <span class="kbd">Enter</span></button>`
            : `<span class="muted">${k.learnLater ? `All caught up for now. ${k.learnLater} learning card${k.learnLater>1?'s':''} come back later today.` : 'Done for today. New cards unlock after the daily reset.'}</span>`}
      ${!k.neu && nN ? `<button class="btn" onclick="N2App.moreNew(5)">Learn 5 more new</button>` : ''}
      ${(nR + nM + nL) ? `<button class="btn" onclick="N2App.cramLearned()">Extra practice</button>` : ''}
    </div>
    <p class="muted small" style="margin:0">Reviewed ${rec.r} question${rec.r===1?'':'s'} today · ${rec.n} new point${rec.n===1?'':'s'} introduced · day resets at ${S.settings.resetHour}:00</p>
  </section>
  <section class="sheet stack">
    <h3 style="font-size:16px">Progress through ${total} N2 grammar points</h3>
    <div class="meter" role="img" aria-label="${nM} mastered, ${nR} in review, ${nL} learning, ${nN} not started">
      <i style="width:${pct(nM)};background:var(--accent)"></i><i style="width:${pct(nR)};background:var(--ok)"></i><i style="width:${pct(nL)};background:var(--red)"></i>
    </div>
    <div class="legend"><span><i style="background:var(--accent)"></i>Mastered (21d+) ${nM}</span><span><i style="background:var(--ok)"></i>Review ${nR}</span><span><i style="background:var(--red)"></i>Learning ${nL}</span><span><i style="border:1.5px solid var(--muted)"></i>Not started ${nN}</span></div>
    <div>
      <div class="muted small" style="margin-bottom:6px">Reviews coming up</div>
      <div class="forecast">${fc.map((n, d) => `<div><span>${n}</span><em style="height:${n / fmax * 60}px"></em><span>${dn[d]}</span></div>`).join('')}</div>
    </div>
  </section>
  <p class="note small">Progress is saved in this browser. Clearing your browsing data erases it, so use Settings → Copy progress now and then as a backup.</p>
  <section class="sheet stack small">
    <h3 style="font-size:16px">How it works</h3>
    <p style="margin:0">Each grammar point is one card. A new point opens with its explanation, then you answer real-format questions: <b>問題7</b> (pick the form that fits the blank) and <b>問題8</b> (put four pieces in order and choose the one in the ★ slot). Every point has at least ten different sentences, and each review draws a sentence you haven't seen recently, in either format, with the options reshuffled, so you have to know the grammar instead of the question.</p>
    <p style="margin:0">Wrong answers bring the point back in a few minutes. Right answers push it further out, Anki-style. Shortcuts: <span class="kbd">1</span>–<span class="kbd">4</span> pick an option, <span class="kbd">Enter</span> continues.</p>
  </section></div>`;
}
function streak(){
  let d = dayNum(), n = 0;
  if (!(S.days[d] && S.days[d].r)) d--;
  while (S.days[d] && S.days[d].r) { n++; d--; }
  return n;
}

/* ---------- study session ---------- */
function startSrs(){ sess = { mode: 'srs', cur: null, phase: null, sinceNew: 0 }; advance(); }
function startCram(ids, label){
  sess = { mode: 'cram', label, cramList: shuffle(ids), cramIdx: 0, cramRight: 0, cur: null, phase: null };
  advance(); setView('study');
}
function pickSrs(){
  const t = now(), today = dayNum();
  const learnDue = POINTS.filter(p => { const c = card(p.id); return c && (c.st === 'l' || c.st === 'rl') && c.due <= t; })
    .sort((a, b) => card(a.id).due - card(b.id).due);
  if (learnDue.length) return { p: learnDue[0] };
  const revDue = shuffle(POINTS.filter(p => { const c = card(p.id); return c && c.st === 'r' && c.dd <= today; }));
  const np = newLeftToday() > 0 ? nextNewPoint() : null;
  if (revDue.length && (!np || sess.sinceNew < 3)) { sess.sinceNew++; return { p: revDue[0] }; }
  if (np) { sess.sinceNew = 0; return { p: np, isNew: true }; }
  const ahead = POINTS.filter(p => { const c = card(p.id); return c && (c.st === 'l' || c.st === 'rl') && c.due <= t + 20 * MIN; })
    .sort((a, b) => card(a.id).due - card(b.id).due);
  if (ahead.length) return { p: ahead[0] };
  return null;
}
function advance(){
  if (sess.mode === 'srs') {
    // learn every new point for today first, then move on to questions
    const np = newLeftToday() > 0 ? nextNewPoint() : null;
    if (np) {
      const rec = dayRec();
      const ex = shuffle(np.qs.map((_, i) => i)).slice(0, 2);
      sess.cur = { p: np, ex, num: rec.n + 1, total: rec.n + newLeftToday() }; sess.phase = 'intro';
      return;
    }
    const pick = pickSrs();
    if (!pick) { sess.cur = null; sess.phase = 'done'; return; }
    const c = card(pick.p.id) || (S.cards[pick.p.id] = newCard());
    ask(pick.p, c);
  } else {
    if (sess.cramIdx >= sess.cramList.length) { sess.cur = null; sess.phase = 'done'; return; }
    const p = BYID[sess.cramList[sess.cramIdx]];
    ask(p, card(p.id) || null);
  }
}
function ask(p, c){
  const v = pickVariant(p, c);
  if (c) { c.seen = (c.seen || []).concat(v.i).slice(-10); }
  sess.cur = buildQuestion(p, v); sess.phase = 'ask'; sess.picked = null; sess.override = false;
}
function stateTag(p){
  const c = card(p.id);
  if (sess.mode === 'cram') return `<span class="tag">Practice · ${sess.cramIdx + 1}/${sess.cramList.length}</span>`;
  if (!c || c.st === 'n') return '<span class="tag new">New</span>';
  if (c.st === 'l') return '<span class="tag learn">Learning</span>';
  if (c.st === 'rl') return '<span class="tag learn">Relearning</span>';
  return `<span class="tag rev">Review · ${c.ivl}d</span>`;
}
function studyHTML(){
  if (!sess) startSrs();
  const k = counts();
  const top = sess.mode === 'srs'
    ? `<div class="row small muted" style="margin-top:20px;justify-content:space-between"><span><b style="color:var(--accent)">${k.neu}</b> new · <b style="color:var(--red)">${k.learn}</b> learning · <b style="color:var(--ok)">${k.rev}</b> review</span><button class="linkish" onclick="N2App.home()">Back to Today</button></div>`
    : `<div class="row small muted" style="margin-top:20px;justify-content:space-between"><span>Extra practice: ${esc(sess.label)} · doesn't change your schedule</span><button class="linkish" onclick="N2App.endCram()">End practice</button></div>`;
  if (sess.phase === 'done') return top + doneHTML(k);
  if (sess.phase === 'intro') return top + introHTML(sess.cur);
  return top + questionHTML(sess.cur);
}
function doneHTML(k){
  if (sess.mode === 'cram') {
    const n = sess.cramList.length;
    return `<section class="sheet stack center pop" style="margin-top:12px"><div class="done-mark">${sess.cramRight}/${n}</div>
      <p style="margin:0">Practice round finished.</p>
      <div class="row" style="justify-content:center"><button class="btn primary" onclick="N2App.restartCram()">Another round</button><button class="btn" onclick="N2App.endCram()">Back to Today</button></div></section>`;
  }
  const t = now();
  const next = POINTS.map(p => card(p.id)).filter(c => c && (c.st === 'l' || c.st === 'rl')).map(c => c.due).sort((a, b) => a - b)[0];
  return `<section class="sheet stack center pop" style="margin-top:12px">
    <div class="done-mark">◎</div>
    <h2 style="font-family:var(--mincho)">お疲れさまでした</h2>
    <p style="margin:0" class="muted">${next ? `Next learning card is due in ${Math.max(1, Math.round((next - t) / MIN))} min.` : 'Nothing else is due today.'}</p>
    <div class="row" style="justify-content:center">
      ${next ? `<button class="btn" onclick="N2App.studyAhead()">Study it now</button>` : ''}
      ${POINTS.some(p => statusOf(p) === 'n') ? `<button class="btn" onclick="N2App.moreNew(5)">Learn 5 more new</button>` : ''}
      <button class="btn primary" onclick="N2App.home()">Back to Today</button>
    </div></section>`;
}
function filledSentence(q, cls = 'mark'){
  return q.parts.map((t, i) => i === q.ai ? `<mark>${esc(t)}</mark>` : esc(t)).join('');
}
function explainHTML(p){
  return `<div class="explain">
    <div class="row" style="justify-content:space-between"><div class="gname">${esc(p.g)}</div><button class="linkish" onclick="N2App.open('${p.id}')">All examples →</button></div>
    <dl class="kv">
      <dt>Meaning</dt><dd>${esc(p.m)}</dd>
      <dt>Form</dt><dd class="form">${esc(p.f)}</dd>
      <dt>Notes</dt><dd>${esc(p.n)}</dd>
    </dl></div>`;
}
function introHTML(cur){
  const p = cur.p;
  return `<section class="sheet stack pop" style="margin-top:12px">
    <div class="qhead"><span class="mondai"><b>新しい文法</b>New grammar point ${cur.num} of ${cur.total}</span><span class="tag new">New</span></div>
    <div class="gname" style="font-size:32px">${esc(p.g)}</div>
    <dl class="kv">
      <dt>Meaning</dt><dd>${esc(p.m)}</dd>
      <dt>Form</dt><dd class="form">${esc(p.f)}</dd>
      <dt>Notes</dt><dd>${esc(p.n)}</dd>
    </dl>
    <div><div class="muted small" style="margin-bottom:8px">Examples</div>
    <ul class="examples">${cur.ex.map(i => { const q = p.qs[i]; return `<li><div class="jp">${filledSentence(q)}</div><div class="en">${esc(q.en)}</div></li>`; }).join('')}</ul></div>
    <div class="row"><button class="btn primary big" onclick="N2App.introDone()">${cur.num < cur.total ? 'Next grammar point' : 'Start the questions'} <span class="kbd">Enter</span></button>
      <span class="muted small">${cur.num < cur.total ? `Questions start after all ${cur.total} new points.` : 'That was the last new point for today.'}</span></div>
  </section>`;
}
function questionHTML(cur){
  const shown = sess.phase === 'shown';
  const { p, q } = cur;
  let head, text;
  if (cur.mode === 'f') {
    head = `<span class="mondai"><b>問題7</b>次の文の（　　）に入れるのに最もよいものを、1・2・3・4から一つ選びなさい。</span>`;
    text = q.parts.map((t, i) => i === q.ai ? `<span class="blank">${shown ? `<span style="color:var(--red)">${esc(t)}</span>` : '　'}</span>` : esc(t)).join('');
  } else {
    head = `<span class="mondai"><b>問題8</b>次の文の ★ に入る最もよいものを、1・2・3・4から一つ選びなさい。</span>`;
    const pre = q.parts.slice(0, cur.s).join(''), post = q.parts.slice(cur.s + 4).join('');
    const slots = [0,1,2,3].map(k => `<span class="slot${k === cur.star ? ' star' : ''}">${shown ? `<span style="font-size:15px">${esc(cur.chunks[k])}</span>` : (k === cur.star ? '★' : '　')}</span>`).join('');
    text = esc(pre) + slots + esc(post);
  }
  const opts = cur.options.map((o, k) => {
    let cls = '';
    if (shown) { if (k === cur.correct) cls = 'right'; else if (k === sess.picked) cls = 'wrong'; }
    return `<button class="opt ${cls}" ${shown ? 'disabled' : ''} onclick="N2App.pick(${k})"><span class="num">${k + 1}</span><span>${esc(o)}</span></button>`;
  }).join('');
  let after = '';
  if (shown) {
    const ok = sess.picked === cur.correct;
    const full = cur.mode === 'f' ? filledSentence(q)
      : esc(q.parts.slice(0, cur.s).join('')) + cur.chunks.map((t, k) => `<span class="chunk${k === cur.star ? ' star' : ''}">${k === cur.star ? '★' : ''}${esc(t)}</span>`).join('') + esc(q.parts.slice(cur.s + 4).join(''));
    const mark = ok
      ? `<svg class="mark" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="15" fill="none" stroke="currentColor" stroke-width="3.5"/></svg>`
      : `<svg class="mark" viewBox="0 0 40 40" aria-hidden="true"><path d="M10 10 L30 30 M30 10 L10 30" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>`;
    after = `<div class="stack pop">
      <div class="verdict ${ok ? 'ok' : 'ng'}">${mark}${ok ? '正解' : '不正解'} <span class="small muted" style="font-family:var(--gothic);font-weight:400">${ok ? 'Correct' : 'Answer: ' + (cur.correct + 1) + '. ' + esc(cur.options[cur.correct])}</span></div>
      <div class="answer">${full}</div>
      ${S.settings.showEn && q.en ? `<div class="en">${esc(q.en)}</div>` : ''}
      ${explainHTML(p)}
      ${gradesHTML(p, ok)}
    </div>`;
  }
  return `<section class="sheet stack" style="margin-top:12px">
    <div class="qhead">${head}</div>
    <div class="qtext">${text}</div>
    <div class="opts">${opts}</div>
    ${after}
  </section>`;
}
function gradesHTML(p, ok){
  if (sess.mode === 'cram') return `<div class="row"><button class="btn primary big" onclick="N2App.next()">Next <span class="kbd">Enter</span></button></div>`;
  const correct = ok || sess.override;
  const btn = (g, label) => `<button class="g${g}" ${!correct && g > 1 ? 'disabled' : ''} onclick="N2App.grade(${g})">${label}<small>${preview(p.id, g)}</small></button>`;
  return `<div class="grades">${btn(1, 'Again')}${btn(2, 'Hard')}${btn(3, 'Good')}${btn(4, 'Easy')}</div>
    <div class="row small muted" style="justify-content:space-between"><span><span class="kbd">Enter</span> = ${correct ? 'Good' : 'Again'}</span>
    ${!ok && !sess.override ? `<button class="linkish" onclick="N2App.override()">My answer was also correct</button>` : ''}</div>`;
}

/* ---------- browse ---------- */
let browseQuery = '', detailId = null;
function listItems(){
  const q = browseQuery.trim().toLowerCase();
  const items = POINTS.filter(p => !q || (p.g + ' ' + p.m + ' ' + p.id + ' ' + p.f).toLowerCase().includes(q));
  if (!items.length) return `<div class="item muted">No grammar point matches “${esc(browseQuery)}”.</div>`;
  return items.map(p => `<button class="item" onclick="N2App.open('${p.id}')"><span class="dot ${statusOf(p)}"></span><span class="g">${esc(p.g)}</span><span class="m">${esc(p.m)}</span></button>`).join('');
}
function browseHTML(){
  return `<div class="stack" style="margin-top:20px">
    <div class="row" style="justify-content:space-between"><h2 style="font-family:var(--mincho);font-size:22px">文法一覧 <span class="muted small" style="font-family:var(--gothic);font-weight:400">${POINTS.length} points</span></h2>
    <button class="btn" onclick="N2App.cramAll()">Practice 10 random</button></div>
    <input class="search" id="q" type="search" placeholder="Search: ものの, although, にもかかわらず…" autocomplete="off">
    <div class="legend"><span><i style="border:1.5px solid var(--muted)"></i>Not started</span><span><i style="background:var(--red)"></i>Learning</span><span><i style="background:var(--ok)"></i>Review</span><span><i style="background:var(--accent)"></i>Mastered</span></div>
    <div class="list" id="blist">${listItems()}</div></div>`;
}
function detailHTML(){
  const p = BYID[detailId]; if (!p) return '';
  const c = card(p.id);
  const st = !c || c.st === 'n' ? 'Not started' : c.st === 'r' ? `In review · next in ${Math.max(0, c.dd - dayNum())}d · interval ${c.ivl}d · lapses ${c.lapses}` : 'Learning';
  return `<div class="stack" style="margin-top:20px">
    <div class="row" style="justify-content:space-between"><button class="linkish" onclick="N2App.browse()">← All grammar</button><span class="muted small">${st}</span></div>
    <section class="sheet stack">
      <div class="gname" style="font-size:32px">${esc(p.g)}</div>
      <dl class="kv"><dt>Meaning</dt><dd>${esc(p.m)}</dd><dt>Form</dt><dd class="form">${esc(p.f)}</dd><dt>Notes</dt><dd>${esc(p.n)}</dd></dl>
      <div class="row"><button class="btn primary" onclick="N2App.cramOne('${p.id}')">Practice this point</button>
      ${!c || c.st === 'n' ? `<button class="btn" onclick="N2App.learnNow('${p.id}')">Add to today's new cards</button>` : ''}</div>
    </section>
    <section class="sheet stack"><h3 style="font-size:16px">Example sentences <span class="muted small" style="font-weight:400">(the questions are built from these)</span></h3>
      <ul class="examples">${p.qs.map(q => `<li><div class="jp">${filledSentence(q)}</div><div class="en">${esc(q.en)}</div></li>`).join('')}</ul></section>
  </div>`;
}

/* ---------- settings ---------- */
function settingsHTML(){
  const s = S.settings;
  return `<div class="stack" style="margin-top:20px">
  <section class="sheet stack">
    <h2 style="font-family:var(--mincho);font-size:22px">設定 <span class="muted small" style="font-family:var(--gothic);font-weight:400">Settings</span></h2>
    <div class="field"><label for="s-new">New grammar points per day</label><input id="s-new" type="number" min="0" max="50" value="${s.newPerDay}" onchange="N2App.set('newPerDay', this.value)"><span class="muted small">With ${POINTS.length} points, ${s.newPerDay}/day covers everything in about ${s.newPerDay ? Math.ceil(POINTS.length / s.newPerDay) : '∞'} days.</span></div>
    <div class="field"><label for="s-reset">New day starts at</label><select id="s-reset" onchange="N2App.set('resetHour', this.value)">${Array.from({length: 24}, (_, h) => `<option value="${h}" ${h == s.resetHour ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></div>
    <div class="field"><label for="s-order">Share of 問題8 ★ ordering questions</label><select id="s-order" onchange="N2App.set('orderPct', this.value)">${[0, 20, 35, 50].map(v => `<option value="${v}" ${v == s.orderPct ? 'selected' : ''}>${v}%</option>`).join('')}</select></div>
    <div class="field"><label><input id="s-en" type="checkbox" ${s.showEn ? 'checked' : ''} onchange="N2App.set('showEn', this.checked)"> Show English translation after answering</label></div>
  </section>
  <section class="sheet stack">
    <h3 style="font-size:16px">Backup</h3>
    <p class="muted small" style="margin:0">${store.kind === 'db' ? 'Your progress is saved to your claude.ai account automatically.' : 'Progress is saved in this browser only.'} You can also copy it as text and restore it later.</p>
    <div class="row"><button class="btn" onclick="N2App.copyBackup()">Copy progress</button><span id="copied" class="muted small"></span></div>
    <textarea id="restore" placeholder="Paste a copied backup here to restore it"></textarea>
    <div class="row"><button class="btn" onclick="N2App.restore()">Restore from pasted text</button><span id="restored" class="muted small"></span></div>
  </section>
  <section class="sheet stack">
    <h3 style="font-size:16px">Start over</h3>
    <div class="row" id="resetbox"><button class="btn" onclick="N2App.askReset()">Reset all progress…</button></div>
  </section></div>`;
}

/* ---------- actions ---------- */
const A = window.N2App = {
  home(){ setView('home'); },
  browse(){ setView('browse'); },
  study(){ startSrs(); setView('study'); },
  open(id){ detailId = id; setView('detail'); },
  introDone(){
    const p = sess.cur.p; const c = card(p.id) || (S.cards[p.id] = newCard());
    c.st = 'l'; c.step = 0; c.due = now(); c.seen = sess.cur.ex.slice();
    dayRec().n++; save(); advance(); render(); window.scrollTo(0, 0);
  },
  pick(k){
    if (sess.phase !== 'ask') return;
    sess.picked = k; sess.phase = 'shown';
    if (sess.mode === 'cram' && k === sess.cur.correct) sess.cramRight++;
    render();
  },
  override(){ sess.override = true; render(); },
  grade(g){
    if (sess.phase !== 'shown') return;
    const ok = sess.picked === sess.cur.correct || sess.override;
    if (!ok && g > 1) return;
    grade(sess.cur.p.id, g); advance(); render(); window.scrollTo(0, 0);
  },
  next(){ sess.cramIdx++; advance(); render(); window.scrollTo(0, 0); },
  moreNew(n){ dayRec().extra = (dayRec().extra || 0) + n; save(); startSrs(); setView('study'); },
  learnNow(id){
    // move this point to the front of the new queue
    const i = POINTS.findIndex(p => p.id === id); if (i < 0) return;
    const [p] = POINTS.splice(i, 1); POINTS.unshift(p);
    const rec = dayRec(); if (newLeftToday() === 0) rec.extra = (rec.extra || 0) + 1;
    save(); startSrs(); setView('study');
  },
  studyAhead(){
    const t = now();
    POINTS.forEach(p => { const c = card(p.id); if (c && (c.st === 'l' || c.st === 'rl') && c.due > t) c.due = Math.min(c.due, t); });
    startSrs(); render();
  },
  cramOne(id){ startCram(Array(5).fill(id), BYID[id].g); },
  cramAll(){ startCram(shuffle(POINTS.map(p => p.id)).slice(0, 10), '10 random points'); },
  cramLearned(){
    const ids = POINTS.filter(p => statusOf(p) !== 'n').map(p => p.id);
    // weight towards weak points
    ids.sort((a, b) => ((card(b).lapses || 0) - (card(a).lapses || 0)) || (card(a).ivl - card(b).ivl));
    startCram(shuffle(ids.slice(0, 20)).slice(0, 10), 'points you have studied');
  },
  restartCram(){ sess.cramList = shuffle(sess.cramList); sess.cramIdx = 0; sess.cramRight = 0; advance(); render(); },
  endCram(){ sess = null; setView('home'); },
  set(k, v){
    if (k === 'newPerDay') v = Math.max(0, Math.min(50, parseInt(v, 10) || 0));
    if (k === 'resetHour' || k === 'orderPct') v = parseInt(v, 10) || 0;
    S.settings[k] = v; save(); render();
  },
  async copyBackup(){
    const txt = JSON.stringify(S);
    try { await navigator.clipboard.writeText(txt); $('#copied').textContent = 'Copied.'; }
    catch(e){ const t = $('#restore'); t.value = txt; t.select(); $('#copied').textContent = 'Clipboard blocked: the backup is in the box below, selected. Copy it from there.'; }
  },
  restore(){
    try { const v = JSON.parse($('#restore').value); if (!v.cards) throw 0; S = normalize(v); save(); $('#restored').textContent = 'Restored.'; render(); }
    catch(e){ $('#restored').textContent = 'That text is not a valid backup. Paste the whole copied text.'; }
  },
  askReset(){ $('#resetbox').innerHTML = `<span>Erase all progress for every grammar point? This can't be undone.</span><button class="btn" style="border-color:var(--red);color:var(--red)" onclick="N2App.doReset()">Erase progress</button><button class="btn" onclick="N2App.home()">Cancel</button>`; },
  doReset(){ const st = S.settings; S = freshState(); S.settings = st; save(); sess = null; setView('home'); }
};

document.addEventListener('keydown', e => {
  if (e.target.matches('input,textarea,select')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (view === 'home' && e.key === 'Enter') { const c = counts(); if (c.learn + c.rev + c.neu) { e.preventDefault(); A.study(); } return; }
  if (view !== 'study' || !sess) return;
  if (sess.phase === 'intro' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); A.introDone(); return; }
  if (sess.phase === 'ask' && /^[1-4]$/.test(e.key)) { e.preventDefault(); A.pick(+e.key - 1); return; }
  if (sess.phase === 'shown') {
    if (sess.mode === 'cram') { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); A.next(); } return; }
    const ok = sess.picked === sess.cur.correct || sess.override;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); A.grade(ok ? 3 : 1); }
    else if (/^[1-4]$/.test(e.key)) { e.preventDefault(); A.grade(+e.key); }
  }
});

initStore().then(() => { setView('home'); });
})();
