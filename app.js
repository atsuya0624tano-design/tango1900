'use strict';
(() => {
// =====================================================================
//  基本
// =====================================================================
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lc = s => String(s || '').trim().toLowerCase();
const ic = (name, cls = '') => (window.icon ? window.icon(name, cls) : '');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// 日付（端末の日付。UTCを使わない）
const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const pd = t => { const [y, m, d] = t.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => fmt(new Date());
const addTo = (t, k) => { const d = pd(t); d.setDate(d.getDate() + k); return fmt(d); };
const plus = k => addTo(today(), k);
const diff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const later = (a, b) => (a > b ? a : b);
const dlabel = t => { const x = pd(t); return `${x.getMonth() + 1}/${x.getDate()}（${'日月火水木金土'[x.getDay()]}）`; };

// =====================================================================
//  単語データ
// =====================================================================
// 単語リスト：設定で読み込んだリスト（この端末に保存）があればそれを、なければ words.js を使う
const WKEY = 'w1900-words-v1';
const IMPORTED = (() => { try { const a = JSON.parse(localStorage.getItem(WKEY) || 'null'); return Array.isArray(a) && a.length ? a : null; } catch (e) { return null; } })();
const WORDS = (IMPORTED || window.WORDS || [])
  .map(r => Array.isArray(r) ? { n: +r[0], w: String(r[1] || '').trim(), m: String(r[2] || '').trim() } : { n: +r.n, w: String(r.w || '').trim(), m: String(r.m || '').trim() })
  .filter(e => e.n > 0 && e.w && e.m)
  .sort((a, b) => a.n - b.n);
const BYN = {}, BYW = {};
for (const e of WORDS) { BYN[e.n] = e; if (!BYW[lc(e.w)]) BYW[lc(e.w)] = e; }
const MINN = WORDS.length ? WORDS[0].n : 1, MAXN = WORDS.length ? WORDS[WORDS.length - 1].n : 1;
const EX = window.EXAMPLES || {};
const APP = window.APP_NAME || '単語1900';
document.title = APP;

// =====================================================================
//  保存（この端末のブラウザの中）
// =====================================================================
const KEY = 'w1900-state-v1';
const CYC = [1, 3, 7, 14, 28];          // 覚えた日を0日目とした復習の日
const DEF = () => ({
  v: 1,
  prog: {},              // { 番号: {start, box, due, done, nw, reg} }
  weak: (window.WEAK_START || []).map(lc).filter(w => BYW[w]),
  log: {},               // { 日付: [ {t:'new'|'rev'|'test'|'reg', a, b, c, ok, k} ] }
  plan: { test: plusDays(30), from: MINN, to: MAXN, daily: 0, final: 3 },
  knownEx: false,
  miss: {},             // { 番号: 間違えた回数 }
  cont: {},             // 途中のもの { id: {k, at, lab, sub, …} }
  set: { auto: true, voice: 'rec', rate: 0.9, size: 10, order: 'r', inc: false, dir: 'ej', retry: true, fit: true, lorder: 's', wsort: 'n' },
  rng: { learn: [MINN, Math.min(MAXN, MINN + 99)], test: [MINN, Math.min(MAXN, MINN + 99)], weak: [MINN, MAXN], lis: [MINN, Math.min(MAXN, MINN + 99)] },
  lis: { pat: 'eje', rep: 1, gap: 'm', ord: 's', tg: 'all', loop: false, rate: 1 },   // 聞く
});
function plusDays(k) { const d = new Date(); d.setDate(d.getDate() + k); return fmt(d); }
let S = load();
function load() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r && r.v === 1) return fillState(r);
  } catch (e) {}
  return DEF();
}
function fillState(r) { const d = DEF(); return { ...d, ...r, plan: { ...d.plan, ...r.plan }, set: { ...d.set, ...r.set }, rng: { ...d.rng, ...r.rng }, lis: { ...d.lis, ...r.lis } }; }
// 保存は2か所：すぐ読める場所（localStorage）と、広い場所（IndexedDB）。片方が消えたり、いっぱいになったりしても、もう片方から戻す
const kv = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => { try { const r = indexedDB.open('w1900-data', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => res(r && r.result); t.onerror = t.onabort = () => rej(t.error); }));
  return { get: k => tx('readonly', st => st.get(k)), set: (k, v) => tx('readwrite', st => st.put(v, k)), del: k => tx('readwrite', st => st.delete(k)) };
})();
let kvOn = false, kvT = 0, savedAt = 0;   // kvOn：起動時の読み込みが終わるまでは、広い場所へ書かない
function save(local) {   // local：この端末の中だけ（聞くモードのように続けて何度も保存するとき）
  S.t = Date.now(); let ok = true;
  try { localStorage.setItem(KEY, JSON.stringify(S)); savedAt = S.t; } catch (e) { ok = false; }
  if (local === true && ok) return;
  if (kvOn) { clearTimeout(kvT); kvT = setTimeout(() => saveKv(ok), ok ? 400 : 0); }
  syncSoon();
}
function saveKv(ok = true) {
  clearTimeout(kvT); if (!kvOn) return Promise.resolve();
  return kv.set('state', JSON.stringify(S)).then(() => { savedAt = S.t; }, () => { if (!ok) toast('保存できませんでした。設定の「バックアップを保存」を押してください'); });
}
async function startKv() {   // 起動時：2か所を比べて、足りないほうを直す
  let st, wd, on;
  try { [st, wd, on] = await Promise.all([kv.get('state'), kv.get('words'), kv.get('online')]); } catch (e) { return; }
  if (wd && wd.length && !IMPORTED) {   // 単語リストが消えていたら戻す
    let again = false; try { again = !!sessionStorage.getItem('w1900-fix'); sessionStorage.setItem('w1900-fix', '1'); } catch (e) {}
    if (!again) { try { localStorage.setItem(WKEY, JSON.stringify(wd)); if (st) localStorage.setItem(KEY, st); return location.reload(); } catch (e) {} }
  }
  try { const r = st && JSON.parse(st); if (r && r.v === 1 && (r.t || 0) > (S.t || 0)) { S = fillState(r); bkI = -1; if (!Z) render(); } } catch (e) {}
  if (on) ONLINE = { ...on, ...ONLINE };
  kvOn = true;
  if (IMPORTED && !wd) kv.set('words', IMPORTED).catch(() => {});
  try { const [y, bs] = await Promise.all([kv.get('sync'), kv.get('syncBase')]); if (!SY && y) SY = JSON.parse(y); if (bs) syBase = JSON.parse(bs); if (SY && !bs) SY.rev = ''; if (SY) { syKeep(); if (tab === 'settings' && !Z) renderSettings(); syncNow(); } } catch (e) {}
  saveKv(); onlineSave();
  if (tab === 'book' && !Z && !bkQ) render();
  if (IMPORTED) askPersist();
}
// =====================================================================
//  ID でそろえる（預ける・取り出す）。中身のやりとりは cloud.js
// =====================================================================
const IKEY = 'w1900-id-v1';
// SY = { id, pw, rev：最後にそろえた記録の版, wt：単語リストの版, wd：単語リストをこの端末で変えた, at：最後にそろえた時刻, gone }
let SY = (() => { try { return JSON.parse(localStorage.getItem(IKEY) || 'null'); } catch (e) { return null; } })();
let syBase = null, syBusy = false, syAgain = false, syT = 0, syFirst = 0, syMsg = '', syRun = Promise.resolve();
const syKeep = () => { const j = SY ? JSON.stringify(SY) : null; try { j ? localStorage.setItem(IKEY, j) : localStorage.removeItem(IKEY); } catch (e) {} if (kvOn) (j ? kv.set('sync', j) : kv.del('sync')).catch(() => {}); };
const syWords = () => { if (SY) { SY.wd = true; syKeep(); } };
const sj = o => o && typeof o === 'object' ? Array.isArray(o) ? '[' + o.map(sj).join() + ']' : '{' + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + sj(o[k])).join() + '}' : String(JSON.stringify(o));
const same = (a, b) => sj(a) === sj(b);
const LOCAL = ['hq', 'voice', 'off', 'offg'];
function syState() { const o = JSON.parse(JSON.stringify(S)); delete o.t; for (const k of LOCAL) delete o.set[k]; return o; }   // 音声の設定は端末ごと
// 3つを比べて合わせる：b＝前にそろえた時、l＝この端末、c＝預けたデータ。片方だけ変わった所は変わったほう、両方なら合わせる
function merge3(b, l, c, pref = 'l', key = '') {
  if (same(l, c) || same(c, b)) return l; if (same(l, b)) return c;
  const obj = x => x && typeof x === 'object' && !Array.isArray(x);
  if (key === 'miss#') return Math.max(0, (l || 0) + (c || 0) - (b || 0));
  if (obj(l) && obj(c) && key !== 'prog#') {
    const o = {}, sub = key === 'prog' || key === 'miss' ? key + '#' : null;
    for (const k of new Set([...Object.keys(c), ...Object.keys(l)])) { const v = merge3(obj(b) ? b[k] : undefined, l[k], c[k], pref, sub || k); if (v !== undefined) o[k] = v; }
    return o;
  }
  if (key === 'weak') { const B = b || []; return [...new Set([...c, ...l])].filter(w => !(B.includes(w) && !(l.includes(w) && c.includes(w)))); }
  if (Array.isArray(l) && Array.isArray(c) && l.concat(c).some(obj)) { const B = (b || []).map(sj), C = c.map(sj); return c.filter(x => !(x.at && B.includes(sj(x)) && l.some(y => y.at === x.at && y.t === x.t && !same(x, y)))).concat(l.filter(x => { const j = sj(x); return !B.includes(j) && !C.includes(j); })); }
  return l === undefined ? c : c === undefined ? l : pref === 'c' ? c : l;
}
function syApply(m) {
  S = fillState({ ...m, set: { ...m.set, ...Object.fromEntries(LOCAL.filter(k => S.set[k] !== undefined).map(k => [k, S.set[k]])) } }); save();
  const a = document.activeElement; if (!Z && tab !== 'book' && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { const y = scrollY; render(); scrollTo(0, y); }
}
function sySay(m) { syMsg = m; const el = $('y-msg'); if (el) el.textContent = m; }
const syErr = e => ({ offline: 'つながりませんでした。次に開いたときにそろえます', busy: '預け先が混んでいます。あとで自動でもう一度そろえます', changed: 'ほかの端末が保存中です。すぐにもう一度そろえます', 'no-crypto': 'このブラウザでは使えません', 'old-browser': 'ブラウザが古いため取り出せません。新しくしてください' })[e && e.code] || 'そろえられませんでした。あとで自動でもう一度そろえます';
function syncSoon() {   // 変えたあと少し待ってまとめて預ける（ずっと続くときも1分に1回）
  if (!SY || !kvOn || SY.gone) return; const now = Date.now(); if (!syFirst) syFirst = now;
  clearTimeout(syT); syT = setTimeout(() => syncNow(), Math.max(0, Math.min(4000, syFirst + 60000 - now)));
}
function syncNow(manual) {
  if (!SY || (SY.gone && !manual)) return Promise.resolve();
  if (syBusy) { syAgain = true; return syRun; }
  clearTimeout(syT); syFirst = 0; syBusy = true; sySay('そろえています…');
  return (syRun = syncOnce(manual).then(() => {
    if (!SY) return; SY.at = Date.now(); delete SY.gone; syKeep(); sySay(''); const el = $('y-at'); if (el) el.textContent = hm(SY.at);
  }, e => { if (e && e.message === 'stopped') return; if (e && e.code === 'moved') { SY = null; syBase = null; syMsg = '別の端末でIDが変わりました。新しいIDとパスワードで取り出してください'; syKeep(); toast('IDが変わりました。設定で入れ直してください'); if (tab === 'settings' && !Z) render(); return; }
    if (e && e.code === 'gone') { SY.gone = true; syKeep(); sySay('預けたデータが見つかりません。「今すぐそろえる」で、この端末のデータをもう一度預けます'); return; } sySay(syErr(e)); if (e && e.code === 'changed') syAgain = true; })
    .finally(() => { syBusy = false; if (syAgain) { syAgain = false; syncSoon(); } }));
}
async function syncOnce(manual, take) {   // take：この端末ではじめて取り出すとき
  const me = SY, k = await window.CLOUD.open(me.id, me.pw), h = await k.head(), stop = () => { if (SY !== me) throw new Error('stopped'); };
  stop(); if (h && h.moved) throw Object.assign(new Error(), { code: 'moved' }); if (!h && SY.rev && !manual) throw Object.assign(new Error(), { code: 'gone' });
  const nh = { v: 1, s: h && h.s, w: h && h.w }; let up = false, reload = false;
  // 単語リスト
  if (h && h.w && h.w.g !== SY.wt && (!SY.wd || take)) {
    const w = await k.get('w', h.w); stop();
    if (!same(w, IMPORTED)) { localStorage.setItem(WKEY, JSON.stringify(w)); await kv.set('words', w).catch(() => {}); reload = true; }
    SY.wt = h.w.g; SY.wd = false;
  } else if (IMPORTED && (SY.wd || !h || !h.w)) { nh.w = await k.put('w', IMPORTED, nh.w); stop(); SY.wt = nh.w.g; SY.wd = false; up = true; }
  // 学習の記録
  let now = null;
  if (h && h.s && h.s.g !== SY.rev) {
    const c = await k.get('s', h.s); stop();
    const l = syState(), fresh = take && !Object.keys(l.prog).length && !Object.keys(l.log).length, m = fresh ? c : merge3(syBase, l, c, take ? 'c' : 'l');
    if (!same(m, l)) syApply(m);
    if (same(m, c)) { SY.rev = h.s.g; syBase = c; } else now = m;
  } else { const l = syState(); if (!h || !h.s || !same(l, syBase)) now = l; }
  if (now) { nh.s = await k.put('s', now, nh.s); stop(); up = true; }
  if (up) { await k.setHead(nh); stop(); if (now) { SY.rev = nh.s.g; syBase = now; } }
  await kv.set('syncBase', JSON.stringify(syBase)).catch(() => {}); syKeep();
  if (reload) { await saveKv(); SY.at = Date.now(); syKeep(); setTimeout(() => location.reload(), 300); }
}
// IDとパスワードの入力欄（作る・取り出す・変えるで共通）
const idForm = btns => `<form id="y-form" autocomplete="on"><label class="field" for="y-in">ID（好きな名前・3文字以上）</label><input id="y-in" name="username" autocapitalize="off" autocorrect="off" autocomplete="username" spellcheck="false" maxlength="60" class="wide">
  <label class="field" for="y-ps" style="margin-top:12px">パスワード（6文字以上）</label><div class="flex" style="flex-wrap:nowrap"><input id="y-ps" name="password" type="password" autocapitalize="off" autocorrect="off" autocomplete="current-password" spellcheck="false" maxlength="100" style="flex:1;min-width:0"><button class="btn sm" type="button" id="y-eye" style="min-height:44px">見る</button></div>
  <div class="flex" style="margin-top:12px">${btns}</div></form>`;
const hm = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
// ブラウザに「勝手に消さないで」と頼む（断られることもある）
async function askPersist() { try { return (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch (e) { return null; } }
const packAll = () => JSON.stringify({ app: 'tango1900', v: 2, at: today(), state: S, words: IMPORTED });
function unpackAll(text) {   // バックアップを読む（前の形の、学習データだけのものも読める）
  const r = JSON.parse(text), st = r && r.v === 2 ? r.state : r;
  if (!st || st.v !== 1 || typeof st.prog !== 'object') throw new Error('bad');
  const words = r.v === 2 && Array.isArray(r.words) && r.words.length && r.words.every(x => Array.isArray(x) && +x[0] > 0 && x[1] && x[2]) ? r.words : null;
  return { st, words };
}

// =====================================================================
//  採点（助詞まで完全一致。；で区切った意味のどれか1つでOK）
// =====================================================================
function expand(p, depth = 0) {   // ［ ］は直前の言葉の言い換え
  const m = p.match(/([一-龯々〆ヵヶ]+[ぁ-ゖ]*|[ァ-ヴー]+|[ぁ-ゖ]+|[A-Za-z]+)\[([^\]]+)\]/);
  if (!m || depth > 4) return [p.replace(/\[[^\]]*\]/g, '')];
  const alts = [m[1], ...m[2].split(/[・\/]/).filter(Boolean)], out = [];
  for (const a of alts) out.push(...expand(p.slice(0, m.index) + a + p.slice(m.index + m[0].length), depth + 1));
  return out.slice(0, 64);
}
function variants(m) {
  const parts = m.normalize('NFKC').split(/[;；,，、\/]/).map(s => s.trim()).filter(Boolean), out = new Set();
  for (const p of parts) {
    const a = p.replace(/[～〜~\s]/g, '');
    for (const x of [...expand(a), a.replace(/\[[^\]]*\]/g, '').replace(/[\[\]]/g, '')]) {
      out.add(x.replace(/[()]/g, ''));
      out.add(x.replace(/\([^)]*\)/g, ''));
    }
  }
  out.add(m.normalize('NFKC').replace(/[～〜~\s]/g, ''));
  out.delete(''); return out;
}
const spellOk = (input, w) => { const n = t => String(t).normalize('NFKC').toLowerCase().replace(/[～〜~]/g, '').replace(/\s+/g, ' ').trim(); return n(input) !== '' && n(input) === n(w); };
const correct = (input, m) => { const x = String(input).normalize('NFKC').replace(/[～〜~\s]/g, ''); return x !== '' && variants(m).has(x); };

// =====================================================================
//  進み具合
// =====================================================================
const isWeak = w => S.weak.includes(lc(w));
const known = e => !!S.prog[e.n] || (S.knownEx && !isWeak(e.w));
const learned = e => { const p = S.prog[e.n]; return (p && p.done) || (!p && S.knownEx && !isWeak(e.w)); };
function setProg(n, v) { S.prog[n] = { ...v }; save(); }
function delProg(n) { delete S.prog[n]; save(); }
function addWeak(w) { w = lc(w); if (!w || S.weak.includes(w)) return false; S.weak.push(w); save(); return true; }
const weakTgl = w => { const on = isWeak(w); on ? delWeak(w) : addWeak(w); toast(on ? '苦手から外しました' : '苦手に入れました'); return !on; };   // 入れる ⇔ 取り消す
function delWeak(w) { w = lc(w); const i = S.weak.indexOf(w); if (i < 0) return; S.weak.splice(i, 1); save(); }
const dueList = () => { const t = today(); return Object.entries(S.prog).filter(([n, p]) => !p.done && p.due && p.due <= t && BYN[n]).map(([n]) => +n); };
// 4色の覚え具合：0 まだ（赤）・1 うっすら（黄）・2 ほぼ（緑）・3 覚えた（青）
const LV = [{ k: 'lv0', t: 'まだ' }, { k: 'lv1', t: 'うっすら' }, { k: 'lv2', t: 'ほぼ' }, { k: 'lv3', t: '覚えた' }];
function level(e) {
  if (learned(e)) return 3;
  const p = S.prog[e.n]; if (!p) return 0;
  const b = p.box || 0;
  if (b === 0 && isWeak(e.w)) return 0;
  return b >= 2 ? 2 : 1;
}
const lvChip = e => { const l = LV[level(e)]; return `<span class="lv ${l.k}"><i></i>${l.t}</span>`; };
const lvDot = e => `<i class="dot ${LV[level(e)].k}" title="${LV[level(e)].t}"></i>`;
function missAdd(e, k = 1) { if (!S.miss) S.miss = {}; const v = (S.miss[e.n] || 0) + k; if (v > 0) S.miss[e.n] = v; else delete S.miss[e.n]; save(); }
const missOf = e => (S.miss && S.miss[e.n]) || 0;
// テストの日に合わせる：次の復習がテストの日以降になるときは、テストの前日に入れる
function fitDue(d, from) {
  const P = S.plan; from = from || today();
  if (P.off || !S.set.fit || !P.test || d < P.test) return d;
  const eve = addTo(P.test, -1);
  return addTo(from, 1) <= eve ? eve : d;
}
const nextDue = (st, b) => fitDue(later(addTo(st, CYC[b]), plus(1)));
function logAdd(it) {
  const t = today(), d = (S.log[t] = S.log[t] || []), last = d[d.length - 1]; it.at = Date.now();
  if (it.t === 'new' && last && last.t === 'new' && last.b + 1 >= it.a && last.a <= it.a) { last.b = Math.max(last.b, it.b); last.c += it.c; last.at = it.at; }
  else d.push(it);
  save();
}
const LT = { new: '新規暗記', rev: '復習', test: 'テスト', lis: '聞く', reg: '登録' };
const logLine = i => i.t === 'rev' ? `復習 ${i.c}語（正解 ${i.ok}）` : i.t === 'test' ? `${i.lab || `テスト No.${i.a}〜${i.b}`} ${i.c}問（正解 ${i.ok}）` : i.t === 'lis' ? `聞く No.${i.a}〜${i.b}（${i.c}語）` : `${i.t === 'reg' ? i.k : '新規暗記'} No.${i.a}〜${i.b}（${i.c}語）`;
function recent(types, n = 2) {
  const out = [];
  for (const k of Object.keys(S.log).sort().reverse()) { const its = S.log[k]; for (let i = its.length - 1; i >= 0; i--) if (types.includes(its[i].t)) { out.push({ d: k, ...its[i] }); if (out.length >= n) return out; } }
  return out;
}
function streak() {
  let d = today(), c = 0;
  if (!(S.log[d] && S.log[d].length)) d = addTo(d, -1);
  while (S.log[d] && S.log[d].length) { c++; d = addTo(d, -1); }
  return c;
}

// =====================================================================
//  プラン
// =====================================================================
function makePlan() {
  const P = S.plan, t = today(), days = P.test ? diff(t, P.test) : 0;
  const inR = n => n >= P.from && n <= P.to;
  const unl = WORDS.filter(e => inR(e.n) && !known(e)).map(e => e.n);
  const learnedToday = Object.entries(S.prog).filter(([n, p]) => p.nw === t && inR(+n)).length;
  if (P.off) return { err: '', rows: [], left: unl.length, days: 0, off: true };
  if (!P.test || days <= 0) return { err: 'テストの日を「設定」で決めると、毎日の予定が出ます。', rows: [], left: unl.length, days };
  const learnDays = days - P.final;
  const per = P.daily > 0 ? P.daily : (learnDays > 0 ? Math.ceil((unl.length + learnedToday) / learnDays) : 0);
  const rev = {}; const addRev = d => { if (d < P.test) rev[d] = (rev[d] || 0) + 1; };
  for (const p of Object.values(S.prog)) { if (p.done) continue; const st = p.start || t, ds = new Set(); for (let k = p.box || 0; k < CYC.length; k++) { let d = k === (p.box || 0) ? (p.due || addTo(st, CYC[k])) : addTo(st, CYC[k]); if (d < t) d = t; ds.add(fitDue(d, t)); } ds.forEach(addRev); }
  let idx = 0; const chunk = P.final ? Math.ceil((P.to - P.from + 1) / P.final) : 0, rows = [];
  for (let i = 0; i < days; i++) {
    const d = addTo(t, i); let nw = [];
    if (i < learnDays) { const k = i === 0 ? Math.max(0, per - learnedToday) : per; nw = unl.slice(idx, idx + k); idx += nw.length; for (const n of nw) { const ds = new Set(); for (const c of CYC) ds.add(fitDue(addTo(d, c), d)); ds.forEach(addRev); } }
    const fi = i - learnDays; const fin = fi >= 0 && P.final ? [P.from + fi * chunk, Math.min(P.to, P.from + (fi + 1) * chunk - 1)] : null;
    rows.push({ d, nw, rev: 0, fin });
  }
  for (const r of rows) r.rev = rev[r.d] || 0;
  const lastNew = [...rows].reverse().find(r => r.nw.length), notDone = unl.length - idx;
  let err = '';
  if (notDone > 0) err = `このペースだとテストまでに${notDone}語残ります。「1日の新しい単語」を増やしてください。`;
  else if (learnDays <= 0 && unl.length) err = '最後の総復習の日数を減らさないと、新しい単語を覚える日がありません。';
  return { rows, per, left: unl.length, days, learnDays, lastNew, err };
}
// 計画なし（自分のテンポ）：選んだ番号から、まだの単語を選んだ数だけ
const OWN = [5, 10, 20, 30, 50, 100];
function ownList() {
  const P = S.plan, un = WORDS.filter(e => e.n >= P.from && e.n <= P.to && !known(e)), l = un.filter(e => e.n >= (S.set.ownAt || 0));
  return (l.length ? l : un).slice(0, S.set.ownN || 10);
}
function startOwn() {
  const l = ownList(); if (!l.length) return toast('まだの単語はもうありません');
  startNew(l[0].n, l[l.length - 1].n, false); S.set.ownAt = l[0].n; save();   // 途中でやめても、次は残りから出る
  Z.more = ownMore;
}
const ownMore = () => { const k = ownList(); return k.length ? [`つづけて${k.length}語覚える`, startOwn] : null; };
function startOwnRev() {
  const n = S.set.ownR === undefined ? 20 : S.set.ownR; startReview(null, n); if (!Z) return;
  Z.more = () => { const k = dueList().length; return k ? [`つづけて${n ? Math.min(n, k) : k}語復習する`, startOwnRev] : null; };
}
const ownNew = () => { const l = ownList(), un = WORDS.filter(e => !known(e)).length; return `<div class="group"><h2>新しく覚える</h2><div class="card pad">${l.length ? `
    <div class="lf lf2"><label class="field">はじめの番号<input id="o-at" type="number" inputmode="numeric" value="${l[0].n}"></label><label class="field">何語<select id="o-n">${opt(OWN.map(v => [v, v + '語']), S.set.ownN || 10)}</select></label></div>
    <p class="sub small" id="o-msg" style="margin:16px 0">${rng(l.map(e => e.n))}（まだの単語 ${l.length}語）</p>
    <button class="btn pri wide" id="o-go">${ic('play')}覚える</button>` : `<p class="sub" style="margin:0">${un ? '設定した範囲に、まだの単語はもうありません' : '全部の単語を覚え始めました'}</p>`}</div></div>`; };
const ownRev = () => { const d = dueList().length, n = S.set.ownR === undefined ? 20 : S.set.ownR; return `<div class="group"><h2>復習</h2><div class="card pad">
    <p style="margin:0 0 ${d ? 16 : 0}px;font-weight:800">${d ? `忘れかけるころの単語が ${d}語` : '今、復習がいる単語はありません'}</p>
    ${d ? `<label class="field">何語<select id="o-r">${opt([10, 20, 30, 50].map(v => [v, v + '語']).concat([[0, '全部']]), n)}</select></label><button class="btn pri wide" id="o-rgo" style="margin-top:16px">${ic('play')}復習する</button>` : ''}</div>
    ${d ? '<div class="foot">期限はありません。残った分は、いつやっても大丈夫です。</div>' : ''}</div>`; };
function ownWire() {
  const msg = () => { const l = ownList(); $('o-msg').textContent = `${rng(l.map(e => e.n))}（まだの単語 ${l.length}語）`; };
  if ($('o-go')) {
    $('o-at').oninput = () => { S.set.ownAt = Math.max(0, +$('o-at').value || 0); save(); msg(); }; $('o-at').onchange = () => { const l = ownList(); if (l.length) $('o-at').value = l[0].n; };
    $('o-n').onchange = () => { S.set.ownN = +$('o-n').value; save(); msg(); }; $('o-go').onclick = startOwn;
  }
  if ($('o-rgo')) { $('o-r').onchange = () => { S.set.ownR = +$('o-r').value; save(); }; $('o-rgo').onclick = startOwnRev; }
}
const rng = a => !a.length ? '' : a.length === 1 ? `No.${a[0]}` : `No.${a[0]}〜${a[a.length - 1]}`;

// =====================================================================
//  音声（クラウドで録音した声 → 無ければ端末の英語の声）
// =====================================================================
const canTTS = (() => { try { return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'; } catch (e) { return false; } })();
const MALE = /Andrew|Brian|Guy|Christopher|Eric|Roger|Steffan|Davis|Jason|Tony|Aaron|Evan|Nathan|Reed|\bTom\b|\bAlex\b|Fred|Daniel|Arthur|Oliver|Rishi|English Male|en-us-x-(iom|tpd|iol)/i;
const BEST = [/(Andrew|Brian|Guy|Christopher|Eric|Roger|Steffan|Davis).*Natural/i, /Evan|Nathan|Aaron|Reed/i, /\bTom\b|\bAlex\b/i, /en-us-x-(iom|tpd|iol)/i, /English Male/i];
const enVoices = () => { try { return speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); } catch (e) { return []; } };
function bestVoice() { const vs = enVoices(), us = vs.filter(v => /^en[-_]US/i.test(v.lang)); for (const re of BEST) { const v = us.find(v => re.test(v.name)) || vs.find(v => re.test(v.name)); if (v) return v; } return us.find(v => MALE.test(v.name)) || us[0] || vs[0] || null; }
// 録音がある物の一覧（audio/list.txt）。w：単語、x・e・t：例文の英語（notes.js・examples.js・sents.txt）、xj・ej・tj：その和訳
const HAS = { w: new Set(), x: new Set(), xj: new Set(), ej: new Set(), t: new Set(), tj: new Set(), ok: false };
const hasReady = fetch('audio/list.txt').then(r => (r.ok ? r.text() : '')).then(t => { for (const l of t.split('\n')) { const i = l.indexOf(' '), k = l.slice(0, i); if (i > 0 && HAS[k] instanceof Set) HAS[k].add(l.slice(i + 1).trim()); } HAS.ok = HAS.w.size > 0; }).catch(() => {});
let SENT = null;   // 例文と和訳 → 録音の場所
// Tatoeba から前もって選んだ例文（sents.txt：単語|英文|和訳）。どれも録音がある
const SX = {};
const sxReady = fetch('sents.txt').then(r => (r.ok ? r.text() : '')).then(t => { for (const l of t.split('\n')) { const p = l.split('|'); if (p.length === 3) SX[p[0]] = { en: p[1], ja: p[2] }; } SENT = null; }).catch(() => {});
const ownEx = k => { const x = EX[k], n = NOTES[k]; return x && x.ex && x.ex[0] ? x.ex[0] : n && n.en ? { en: n.en, ja: n.ja } : null; };
const exOf = w => { const k = lc(w), o = ONLINE[k]; return ownEx(k) || SX[k] || (o && o.ex && o.ex[0]) || null; };
const sentMap = () => {
  if (SENT) return SENT; SENT = new Map(); const put = (t, k, n) => { if (t && !SENT.has(t)) SENT.set(t, [k, n]); };
  for (const [k, v] of Object.entries(EX)) (v.ex || []).forEach((x, i) => { put(x.en, 'e', `${k}-${i + 1}`); put(x.ja, 'ej', `${k}-${i + 1}`); });
  for (const [k, v] of Object.entries(window.NOTES || {})) { put(v.en, 'x', k); put(v.ja, 'xj', k); } for (const [k, v] of Object.entries(SX)) { put(v.en, 't', k); put(v.ja, 'tj', k); } return SENT;
};
const sentSrc = t => { const h = sentMap().get(String(t).trim()); return h && (h[0] === 'e' || HAS[h[0]].has(h[1])) ? `audio/${h[0]}/${encodeURIComponent(h[1])}.mp3` : null; };
function recSrc(text) {
  const t = String(text).trim(), w = lc(t);
  if (EX[w] || HAS.w.has(w)) return 'audio/w/' + encodeURIComponent(w) + '.mp3';
  return sentSrc(t);
}
const BLOB = {}, BURL = {};
const player = (() => { try { const a = new Audio(); a.preload = 'auto'; return a; } catch (e) { return null; } })();
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
let unlocked = false;
function unlock() { if (unlocked || !player) return; unlocked = true; try { player.src = SILENT; const p = player.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
addEventListener('pointerdown', unlock, { once: true, capture: true });
addEventListener('keydown', unlock, { once: true, capture: true });
// 録音を取ってくる。一度取った物は端末に残して、次からはネットなしで鳴らす
const audBox = () => (window.caches ? caches.open('w1900-audio').catch(() => null) : Promise.resolve(null));
async function audGet(src, tries = 3) {
  const c = await audBox(), hit = c && await c.match(src).catch(() => null); if (hit) return hit.blob();
  for (let i = 0; ; i++) {
    try { const r = await fetch(src); if (r.ok) { if (c) await c.put(src, r.clone()).catch(() => {}); return r.blob(); } if (r.status === 404 || i >= tries - 1) throw Object.assign(new Error(r.status), { stop: true }); }
    catch (e) { if (e.stop || i >= tries - 1) throw e; }
    await new Promise(r => setTimeout(r, 600 * (i + 1) ** 2));
  }
}
// 単語の意味の録音（audio/j/）。単語リストを公開しないように、暗号にして置いてある。
// 開く鍵は「単語＋意味」から作るので、同じ単語リストを持っている人の端末でだけ開ける。一覧は audio/j.txt
const MJ = { ids: new Set(), k: null, t: 0 }, DEC = {};
const mjReady = fetch('audio/j.txt').then(r => (r.ok ? r.text() : '')).then(t => { for (const l of t.split('\n')) if (l) MJ.ids.add(l.trim()); }).catch(() => {});
const mjNorm = e => (lc(e.w) + '\n' + e.m).normalize('NFKC').replace(/[ \t]+/g, '');
const hex = u => [...u].map(x => x.toString(16).padStart(2, '0')).join('');
async function mjSrc(e) {   // 録音の場所。なければ null
  await mjReady; if (!MJ.ids.size || !window.crypto || !crypto.subtle) return null; if (!MJ.k) MJ.k = (await kv.get('mj').catch(() => null)) || {};
  const t = mjNorm(e); let r = MJ.k[t];
  if (!r) { const b = new TextEncoder(), k = await crypto.subtle.importKey('raw', b.encode(t), 'PBKDF2', false, ['deriveBits']), u = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b.encode('tango1900-ja-v1'), iterations: 4000 }, k, 384)); r = MJ.k[t] = hex(u); clearTimeout(MJ.t); MJ.t = setTimeout(() => kv.set('mj', MJ.k).catch(() => {}), 1500); }
  const id = r.slice(0, 16); if (!MJ.ids.has(id)) return null; const src = `audio/j/${id}.bin`; DEC[src] = r.slice(32); return src;
}
async function mjOpen(src, blob) {
  const u = new Uint8Array(await blob.arrayBuffer()), k = await crypto.subtle.importKey('raw', new Uint8Array(DEC[src].match(/../g).map(x => parseInt(x, 16))), 'AES-GCM', false, ['decrypt']);
  return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, k, u.slice(12))], { type: 'audio/mpeg' });
}
// 録音を端末に保存する（64個ずつ同時に）。途中でやめても、できた分は残る
// a：単語と意味、b：例文（英語と和訳）
const OFF = { run: '', stop: false, n: 0, all: 0, bad: 0 }, OFFN = { a: '単語と意味', b: '例文' };
async function offList(g) {
  const o = new Set();
  if (g === 'a') { for (const e of WORDS) { const r = recSrc(e.w); if (r) o.add(r); } for (let i = 0; i < WORDS.length; i += 50) for (const r of await Promise.all(WORDS.slice(i, i + 50).map(e => mjSrc(e).catch(() => null)))) if (r) o.add(r); }
  else for (const e of WORDS) { const x = ownEx(lc(e.w)) || SX[lc(e.w)]; if (x) for (const r of [sentSrc(x.en), sentSrc(x.ja)]) if (r) o.add(r); }
  return [...o];
}
const offMB = l => Math.max(1, Math.round(l.reduce((a, u) => a + (u.includes('/w/') ? 5 : u.includes('/j/') ? 12.5 : 13.5), 0) / 1024));
async function offLeft(g) { await Promise.all([hasReady, sxReady]); const c = await audBox(); if (!c) return null; const have = new Set((await c.keys()).map(r => new URL(r.url).pathname)), l = await offList(g); return { all: l.length, left: l.filter(u => !have.has(new URL(u, location.href).pathname)) }; }
const offMsg = (g, t) => { const el = $('off-msg-' + g); if (el) el.textContent = t; for (const k of 'ab') { const b = $('off-go-' + k); if (b) { b.textContent = OFF.run === k ? 'とめる' : '保存'; b.disabled = !!OFF.run && OFF.run !== k; } } };
async function offRun(g, quiet) {
  if (OFF.run) return; OFF.run = g; OFF.stop = false; OFF.bad = 0; offMsg(g, '確認しています…');
  const q = await offLeft(g).catch(() => null); if (!q) { OFF.run = ''; return offMsg(g, 'このブラウザでは保存できません'); }
  OFF.all = q.all; OFF.n = q.all - q.left.length; const left = q.left.slice(), t0 = Date.now(), msg = () => offMsg(g, `保存しています ${OFF.n} / ${OFF.all}`); msg();
  await Promise.all(Array.from({ length: quiet ? 6 : 64 }, async () => { while (left.length && !OFF.stop && OFF.bad < 30) { const u = left.shift(); try { await audGet(u); OFF.n++; } catch (e) { OFF.bad++; } msg(); } }));
  OFF.run = ''; const done = OFF.n >= OFF.all; offShow(); if (!quiet) toast(done ? `${OFFN[g]}を全部保存しました（${Math.max(1, Math.round((Date.now() - t0) / 1000))}秒）` : OFF.stop ? 'とめました（保存した分は残っています）' : '一部を保存できませんでした。もう一度「保存」を押してください');
}
async function offShow() {
  for (const g of 'ab') {
    if (OFF.run === g) { offMsg(g, `保存しています ${OFF.n} / ${OFF.all}`); continue; }
    const q = await offLeft(g).catch(() => null); if (!$('off-msg-' + g)) return; if (OFF.run === g) continue;
    offMsg(g, !q ? 'このブラウザでは保存できません' : !q.all ? '録音の一覧を取れませんでした。ネットにつないで開き直してください' : q.left.length ? `${q.all}個のうち ${q.all - q.left.length}個を保存済み（残り 約${offMB(q.left)}MB）` : `${q.all}個を全部保存済み。ネットなしで鳴ります`);
    const b = $('off-go-' + g); if (b) b.classList.toggle('hide', !!q && !!q.all && !q.left.length);
  }
}
function getBlob(src) {
  if (!BLOB[src]) BLOB[src] = audGet(src).then(b => (DEC[src] ? mjOpen(src, b) : b)).then(b => (BURL[src] = URL.createObjectURL(b))).catch(e => { delete BLOB[src]; throw e; });
  return BLOB[src];
}
function preload(words) { for (const e of (words || []).slice(0, 20)) { const r = recSrc(e.w || e); if (r) getBlob(r).catch(() => {}); } try { hqPrefetch((words || []).map(e => e.w || e)); (words || []).slice(0, 12).forEach(e => { if (e && e.w && !EX[lc(e.w)]) onlineInfo(e.w).catch(() => {}); }); } catch (x) {} for (const e of words || []) { const w = lc(e.w || e); if (EX[w]) { getBlob('audio/w/' + encodeURIComponent(w) + '.mp3').catch(() => {}); (EX[w].ex || []).forEach((x, i) => getBlob(`audio/e/${encodeURIComponent(w)}-${i + 1}.mp3`).catch(() => {})); } } }
let sayId = 0;
function stopAudio() { try { speechSynthesis.cancel(); } catch (e) {} try { if (player) player.pause(); } catch (e) {} }
function ttsSay(text, id) {
  if (!canTTS || id !== sayId) return;
  try {
    const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = S.set.rate || 0.9;
    const vs = enVoices(), name = S.set.voice.startsWith('v:') ? S.set.voice.slice(2) : '';
    const v = vs.find(v => v.name === name) || bestVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    speechSynthesis.speak(u);
  } catch (e) {}
}
// ---- 高品質の声（Kokoro）をブラウザの中で作る。作った音声は端末に保存して使い回す
const HQ = { worker: null, state: 'off', loaded: 0, total: 0, err: '', wait: {}, seq: 0, bulk: null };
const idb = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => { try { const r = indexedDB.open('w1900', 1); r.onupgradeneeded = () => r.result.createObjectStore('audio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction('audio', mode), st = t.objectStore('audio'), r = fn(st); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }));
  return { get: k => tx('readonly', st => st.get(k)).catch(() => null), put: (k, v) => tx('readwrite', st => st.put(v, k)).catch(() => null), count: () => tx('readonly', st => st.count()).catch(() => 0), clear: () => tx('readwrite', st => st.clear()).catch(() => null) };
})();
const hqKey = t => 'am_michael|' + String(t).trim();
function hqStart() {
  if (HQ.worker || !('Worker' in window)) return;
  try {
    HQ.worker = new Worker('tts-worker.js', { type: 'module' });
    HQ.state = 'loading'; HQ.err = '';
    const files = {};
    HQ.worker.onmessage = e => {
      const m = e.data || {};
      if (m.type === 'progress') { files[m.file] = [m.loaded, m.total]; HQ.loaded = Object.values(files).reduce((s, f) => s + f[0], 0); HQ.total = Object.values(files).reduce((s, f) => s + f[1], 0); hqUI(); }
      else if (m.type === 'ready') { HQ.state = 'ready'; S.set.hq = true; save(); hqUI(); }
      else if (m.type === 'error') { HQ.state = 'error'; HQ.err = m.message; HQ.worker.terminate(); HQ.worker = null; hqUI(); }
      else if (m.type === 'audio') { idb.put(hqKey(m.text), m.blob); const w = HQ.wait[m.id]; delete HQ.wait[m.id]; if (w) w.res(m.blob); }
      else if (m.type === 'genError') { const w = HQ.wait[m.id]; delete HQ.wait[m.id]; if (w) w.rej(new Error(m.message)); }
    };
    HQ.worker.onerror = () => { HQ.state = 'error'; HQ.err = 'この端末では高品質の声を動かせませんでした'; hqUI(); };
    HQ.worker.postMessage({ type: 'load' });
  } catch (e) { HQ.state = 'error'; HQ.err = String(e.message || e); }
}
const hqPending = {};
function hqMake(text) {   // 保存済みならそれを、なければ作る
  const k = hqKey(text);
  if (hqPending[k]) return hqPending[k];
  return (hqPending[k] = idb.get(k).then(b => {
    if (b) return b;
    if (!HQ.worker) throw new Error('not ready');
    return new Promise((res, rej) => { const id = ++HQ.seq; HQ.wait[id] = { res, rej }; HQ.worker.postMessage({ type: 'gen', id, text: String(text).trim(), voice: 'am_michael', speed: 0.9 }); });
  }).finally(() => { delete hqPending[k]; }));
}
function hqPrefetch(texts) { if (HQ.worker) for (const t of texts) if (t && !recSrc(t)) hqMake(t).catch(() => {}); }
function hqUI() { if (tab === 'settings' && !Z) { const el = $('hq-status'); if (el) el.innerHTML = hqStatusText(); const b = $('hq-go'); if (b) { b.disabled = HQ.state === 'loading'; b.textContent = HQ.state === 'ready' ? '使えます' : HQ.state === 'error' ? 'もう一度' : 'ダウンロード（約90MB）'; } } }
function hqStatusText() {
  if (HQ.state === 'ready') return '<span class="ok">使えます</span>';
  if (HQ.state === 'loading') return HQ.total ? `ダウンロード中 ${Math.round(HQ.loaded / 1048576)} / ${Math.round(HQ.total / 1048576)}MB` : '準備中…';
  if (HQ.state === 'error') return `<span class="warn">使えませんでした（${esc(HQ.err).slice(0, 80)}）</span>`;
  return 'まだダウンロードしていません';
}
function playBlobUrl(url, text, id, onFail) {
  if (id !== sayId || !player) return;
  let settled = false; const fb = () => { if (settled || id !== sayId) return; settled = true; onFail(); };
  try {
    player.pause(); player.src = url; player.playbackRate = Math.max(0.5, Math.min(1.5, (S.set.rate || 0.9) / 0.9));
    player.onplaying = () => { settled = true; }; player.onerror = fb;
    const p = player.play(); if (p && p.catch) p.catch(fb);
    setTimeout(fb, 2500);
  } catch (e) { fb(); }
}
function say(text) {
  if (!text) return; const id = ++sayId; stopAudio();
  const device = () => ttsSay(text, id);
  if (S.set.voice !== 'rec' || !player) return device();
  const src = recSrc(text);
  if (src) { if (BURL[src]) playBlobUrl(BURL[src], text, id, device); else getBlob(src).then(u => playBlobUrl(u, text, id, device)).catch(device); return; }
  // 録音がない単語：端末に保存した高品質の声 → 作る → だめなら端末の声
  idb.get(hqKey(text)).then(b => {
    if (id !== sayId) return;
    if (b) return playBlobUrl(URL.createObjectURL(b), text, id, device);
    if (HQ.state !== 'ready') { if (S.set.hq && HQ.state === 'off') hqStart(); return device(); }
    let done = false; const t = setTimeout(() => { if (!done) { done = true; device(); } }, 7000);
    hqMake(text).then(bl => { if (done || id !== sayId) return; done = true; clearTimeout(t); playBlobUrl(URL.createObjectURL(bl), text, id, device); }).catch(() => { if (!done) { done = true; clearTimeout(t); device(); } });
  });
}
const autoSay = w => { if (S.set.auto) say(w); };

// =====================================================================
//  例文（Tatoeba：人が書いた英文と日本語訳）と英語の辞書（Free Dictionary API / Wiktionary）
// =====================================================================
const OKEY = 'w1900-online-v1';
let ONLINE = (() => { try { return JSON.parse(localStorage.getItem(OKEY) || '{}'); } catch (e) { return {}; } })(), onT = 0;
// 調べた例文は広い場所だけに置く（学習の記録の保存場所をふさがないように）
const onlineSave = () => { if (!kvOn) return; clearTimeout(onT); onT = setTimeout(() => kv.set('online', ONLINE).then(() => { try { localStorage.removeItem(OKEY); } catch (e) {} }, () => {}), 800); };
const onlinePending = {};
const POS = { noun: '名詞', verb: '動詞', adjective: '形容詞', adverb: '副詞', preposition: '前置詞', conjunction: '接続詞', pronoun: '代名詞', interjection: '間投詞' };
async function getTatoeba(w) {
  await sxReady; if (SX[w]) return [SX[w]];   // 前もって選んで録音した例文
  const pick = d => (d || []).map(s => ({ en: s.text, ja: ((s.translations || []).flat().find(t => t && t.lang === 'jpn') || {}).text, lic: s.license }))
    .filter(x => x.en && x.ja && x.lic !== 'PROBLEM').map(x => ({ ...x, n: x.en.split(/\s+/).length }))
    .sort((a, b) => Math.abs(a.n - 9) - Math.abs(b.n - 9)).slice(0, 2).map(({ en, ja }) => ({ en, ja }));
  const q = async query => { const r = await fetch('https://api.tatoeba.org/v1/sentences?' + new URLSearchParams({ lang: 'eng', q: query, 'trans:lang': 'jpn', showtrans: 'matching', sort: 'relevance', limit: '30' })); if (!r.ok) throw new Error(r.status); return pick((await r.json()).data); };
  let ex = await q('=' + w); if (ex.length < 2) { const more = await q(w); for (const x of more) if (ex.length < 2 && !ex.some(y => y.en === x.en)) ex.push(x); }
  return ex;
}
async function getDict(w) {
  const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(w));
  if (r.status === 404) return { pos: [], syn: [] };
  if (!r.ok) throw new Error(r.status);
  const j = await r.json(), pos = [], syn = new Set();
  for (const ent of j || []) for (const m of ent.meanings || []) {
    if (pos.length < 3 && !pos.some(p => p.p === m.partOfSpeech) && m.definitions && m.definitions[0]) pos.push({ p: m.partOfSpeech, d: m.definitions[0].definition });
    for (const x of [...(m.synonyms || []), ...((m.definitions || []).flatMap(d => d.synonyms || []))]) if (syn.size < 6 && x.toLowerCase() !== w) syn.add(x);
  }
  return { pos, syn: [...syn] };
}
// ---------- 語源・つくり ----------
const AFX = (() => {
  const A = window.AFFIX || { pre: [], suf: [], root: [] };
  const mk = l => l.flatMap(x => x.a.split('/').map(v => ({ v, m: x.m }))).sort((a, b) => b.v.length - a.v.length);
  return { pre: mk(A.pre), suf: mk(A.suf), root: mk(A.root) };
})();
const deacc = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const WEAKSUF = ['er', 'or', 'en', 'y', 'ure', 'age', 'th', 'ee', 'ish', 'ary', 'ory', 'ery'];   // 短くてまちがえやすいので、つづりからは分けない
const SAFESUF = ['ation', 'ition', 'tion', 'sion', 'ion', 'ment', 'ness', 'ity', 'able', 'ible', 'ful', 'less', 'ize', 'ise', 'ify', 'ous', 'ious', 'ive', 'ance', 'ence', 'ship', 'hood', 'ist', 'ism', 'ly'];
function sufChain(t, depth = 0) {   // 後ろの部分を接尾辞だけに分けられるか
  if (!t) return [];
  if (depth > 2) return null;
  for (const x of AFX.suf) if (!WEAKSUF.includes(x.v) && t.endsWith(x.v)) { const r = sufChain(t.slice(0, -x.v.length), depth + 1); if (r) return [...r, x]; }
  return null;
}
// つづりから分けた目安（Wiktionary が使えないとき）
function guessParts(word) {
  if (/\s/.test(word.trim())) return null;
  const w = deacc(word).replace(/[^a-z]/g, ''); if (w.length < 5) return null;
  let best = null;
  for (const r of AFX.root) {
    if (r.v.length < 3) continue;
    for (let i = w.indexOf(r.v); i >= 0; i = w.indexOf(r.v, i + 1)) {
      const head = w.slice(0, i);
      let pres = head ? [AFX.pre.find(p => p.v === head)].filter(Boolean) : [];
      if (head && !pres.length) for (const p1 of AFX.pre) if (head.startsWith(p1.v)) { const p2 = AFX.pre.find(p => p.v === head.slice(p1.v.length)); if (p2) { pres = [p1, p2]; break; } }
      if (head && !pres.length) continue;
      const pre = pres[pres.length - 1] || null;
      const tail = w.slice(i + r.v.length);
      for (let k = 0; k <= 2 && k <= tail.length; k++) {
        const suf = sufChain(tail.slice(k)); if (!suf) continue;
        if (!pre && !suf.length && r.v.length < 4) continue;
        if (r.v.length < 4 && !suf.length && !(pre && pre.v.length >= 3)) continue;
        const score = (pre ? 3 : 0) + r.v.length * 2 + (suf.length ? 1 : 0) - k;
        if (!best || score > best.score) best = { score, parts: [...pres.map(p => ({ a: p.v + '-', m: p.m })), { a: r.v + tail.slice(0, k), m: r.m }, ...suf.map(x => ({ a: '-' + x.v, m: x.m }))].filter(Boolean) };
        break;
      }
    }
  }
  if (best) return best.parts;
  for (const x of AFX.suf) if (SAFESUF.includes(x.v) && w.endsWith(x.v) && w.length - x.v.length >= 4) return [{ a: w.slice(0, -x.v.length), m: '' }, { a: '-' + x.v, m: x.m }];
  return null;
}
function partMeaning(a) {
  const s = deacc(a).replace(/[^a-z-]/g, '');
  if (s.endsWith('-') && !s.startsWith('-')) { const x = AFX.pre.find(p => p.v === s.slice(0, -1)); return x ? x.m : ''; }
  if (s.startsWith('-')) { const x = AFX.suf.find(p => p.v === s.slice(1)); return x ? x.m : ''; }
  const x = AFX.root.find(r => r.v.length >= 3 && s.startsWith(r.v) && s.length - r.v.length <= 4) || AFX.root.find(r => r.v === s);
  return x ? x.m : '';
}
const wikiClean = t => String(t || '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'''?/g, '').replace(/^[a-z-]+:/i, '').trim();
function parseEtym(txt) {
  const out = { parts: [], plang: '', chain: [] };
  const i = txt.indexOf('==English=='); if (i < 0) return out;
  let eng = txt.slice(i + 11); const j = eng.search(/\n==[^=\n][^\n]*==[ \t]*\n/); if (j >= 0) eng = eng.slice(0, j);
  const m = eng.match(/===+[ \t]*Etymology[^=\n]*===+[ \t]*\n([\s\S]*?)(?=\n=|$)/); if (!m) return out;
  const AFF = ['af', 'affix', 'prefix', 'pre', 'suffix', 'suf', 'confix', 'con', 'compound', 'com'], ORG = ['inh', 'inh+', 'der', 'der+', 'bor', 'bor+', 'lbor', 'slbor', 'ubor', 'uder', 'cal'];
  let cand = [];
  for (const t of m[1].matchAll(/\{\{([^{}]+)\}\}/g)) {
    const ps = t[1].split('|'), name = ps[0].trim(), pos = [], nm = {};
    for (const p of ps.slice(1)) { const q = p.match(/^\s*([a-z]+[0-9]*)\s*=(.*)$/i); if (q) nm[q[1]] = q[2].trim(); else pos.push(p.trim()); }
    if (AFF.includes(name)) {
      const lang = pos[0], a = pos.slice(1).map(wikiClean).filter(Boolean); if (a.length < 2) continue;
      if (name.startsWith('pre')) a[0] = a[0].replace(/-?$/, '-');
      if (name.startsWith('suf')) a[a.length - 1] = a[a.length - 1].replace(/^-?/, '-');
      cand.push({ lang, parts: a.map((x, k) => ({ a: x, g: wikiClean(nm['t' + (k + 1)] || nm['gloss' + (k + 1)] || '') })) });
    } else if (ORG.includes(name) && pos[0] === 'en' && pos[1] && pos[2] && !/-pro$/.test(pos[1]) && !out.chain.some(c => c.lang === pos[1])) {
      out.chain.push({ lang: pos[1], w: wikiClean(pos[2]), g: wikiClean(pos[4] || nm.t || nm.gloss || '') });
    }
  }
  const b = cand.find(c => c.lang === 'en') || cand[0];
  if (b) { out.parts = b.parts; out.plang = b.lang; }
  out.chain = out.chain.slice(0, 4);
  return out;
}
async function getEtym(w) {
  const u = 'https://en.wiktionary.org/w/api.php?' + new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', format: 'json', formatversion: '2', origin: '*', titles: w });
  const r = await fetch(u); if (!r.ok) throw new Error(r.status);
  const j = await r.json(), pg = j && j.query && j.query.pages && j.query.pages[0];
  const rv = pg && pg.revisions && pg.revisions[0];
  return parseEtym((rv && ((rv.slots && rv.slots.main && rv.slots.main.content) || rv.content)) || '');
}
const etymPending = {};
function etymInfo(word) {
  const w = lc(word), k = '@' + w, c = ONLINE[k];
  if (c && c.t > Date.now() - 1000 * 60 * 60 * 24 * 60) return Promise.resolve(c.et);
  if (etymPending[w]) return etymPending[w];
  return (etymPending[w] = getEtym(w).then(et => { ONLINE[k] = { t: Date.now(), et }; onlineSave(); return et; }).finally(() => { delete etymPending[w]; }));
}
// 成り立ちの説明（origins.js）。派生語は、もとの単語の説明に接頭辞・接尾辞を足す
const ORG = window.ORIGINS || {};
const DSUF = [['ation', '〜すること'], ['tion', '〜すること'], ['ion', '〜すること'], ['ment', '〜すること・したもの'], ['ness', '〜であること'], ['ance', '〜すること'], ['ence', '〜すること'], ['ability', '〜できること'], ['able', '〜できる'], ['ity', '〜な性質'], ['ive', '〜な性質の'], ['ful', '〜に満ちた'], ['less', '〜がない'], ['ally', '〜に（副詞）'], ['ly', '〜に（副詞）'], ['al', '〜の・〜すること'], ['or', '〜する人・物'], ['er', '〜する人・物'], ['ant', '〜する・〜する人'], ['ing', '〜している'], ['ed', '〜された']];
const DPRE = [['un', '〜でない'], ['in', '〜でない'], ['im', '〜でない'], ['ir', '〜でない'], ['dis', '〜でない・反対'], ['re', 'もう一度'], ['inter', '互いに'], ['over', '〜しすぎる'], ['mis', 'まちがって']];
function originOf(word, depth = 0) {
  const w = lc(word); if (ORG[w]) return { parts: ORG[w].parts, steps: ORG[w].steps, base: w, add: [] };
  if (depth > 1 || /[^a-z]/.test(w)) return null;
  for (const [x, m] of DSUF) {
    if (!w.endsWith(x) || w.length - x.length < 4) continue;
    const st = w.slice(0, -x.length), c = [st, st + 'e', st.replace(/i$/, 'y')]; if (/^(ion|ation|ive)$/.test(x)) c.push(st + 'ate');
    for (const y of c) { const r = originOf(y, depth + 1); if (r) return { ...r, add: [...r.add, { a: '-' + x, m }] }; }
  }
  for (const [x, m] of DPRE) if (w.startsWith(x) && w.length - x.length >= 5) { const r = originOf(w.slice(x.length), depth + 1); if (r) return { ...r, add: [{ a: x + '-', m }, ...r.add] }; }
  return null;
}
// 部品が接頭辞か接尾辞かを見分ける（頭に続く接頭辞 → 真ん中の語根 → 「〜」で始まる意味の接尾辞）
const PRES = new Set('a ab abs ac ad af ag al an ana ante anti ap apo ar as at auto be bene bi circum co col com con contra cor counter de di dia dif dis e ec ef em en enter ex exo extra extro fore il im in infra inter intel intra intro ir mal meta micro mis mono multi non ob oc of op out over para per post pre pro re se semi sub suc suf sup super sur sus sym syn tele trans tri ultra un under uni with amb ambi contro epi for hypo i indi met o par peri proto pur su sug tra'.split(' '));
const NOPRE = /^(ac=とがった|ag=行う|sur=手|tri=試す|post=置かれた|e=（|re=もの|se=6|inter=内側|peri=試す)/;
function affix(parts) {
  let head = true;
  return parts.map((p, i) => {
    if (p.a.startsWith('-') || p.a.endsWith('-')) return { ...p, k: p.a.endsWith('-') ? '接頭辞' : '接尾辞' };
    if (head && i < parts.length - 1 && PRES.has(p.a) && !NOPRE.test(`${p.a}=${p.m}`)) return { ...p, k: '接頭辞' };
    head = false; return i && (/^(〜|より〜|くり返し〜)/.test(p.m) || (/^(こと|もの|状態|場所|集まり|小さい|わざ|学問|病気|はたらき)/.test(p.m) && p.a.length < 6)) ? { ...p, k: '接尾辞' } : p;
  });
}
function etymHTML(e, et, state) {   // state: 'wait' 調べ中 / 'off' 取れなかった / 'ok'
  const chips = l => `<div class="parts">${affix(l).map(p => `<span class="part">${p.k ? `<i class="afx">${p.k}</i>` : ''}<b>${esc(p.a)}</b>${p.m ? `<small>${esc(p.m)}</small>` : ''}</span>`).join('<span class="plus">＋</span>')}</div>`;
  const flow = l => `<ol class="flow">${l.map((t, i) => `<li${i === l.length - 1 ? ' class="now"' : ''}>${i ? '<span class="ar" aria-hidden="true">→</span>' : ''}<span>${esc(t)}</span></li>`).join('')}</ol>`;
  const H = '<h3>語源と成り立ち</h3>', o = originOf(e.w);
  if (o && !o.add.length) return H + chips(o.parts) + flow(o.steps);
  if (o) return H + chips(o.parts) + flow([...o.steps.slice(0, -1), `${o.base}：${o.steps[o.steps.length - 1]}`]) +
    `<p class="syn" style="margin:12px 0 8px">これに ${o.add.map(x => `<b>${esc(x.a)}</b>（${esc(x.m)}）`).join(' と ')} が付いて</p>` + flow([`${e.w}：${e.m}`]);
  // 説明を書いていない単語：部品の意味をつないで目安を出す
  const wk = et && et.parts && et.parts.length ? et.parts.map(p => ({ a: p.a, m: partMeaning(p.a) || p.g })) : null;
  const parts = wk && wk.every(p => p.m) ? wk : guessParts(e.w);
  if (parts && parts.length > 1 && parts.every(p => p.m)) {
    const core = parts.filter(p => !p.a.startsWith('-')).map(p => '「' + p.m.split('・')[0].split('／')[0] + '」').join('＋');
    return H + chips(parts) + flow([core, e.m]) + '<p class="sub small" style="margin:8px 0 0">部品の意味から自動でつないだ目安です</p>';
  }
  const c = et && et.chain && et.chain[et.chain.length - 1];
  if (c) return H + `<p class="syn">${esc(LANGJA[c.lang] || c.lang)}の <b>${esc(c.w)}</b>${c.g ? `（${esc(c.g)}）` : ''} から来た単語です。</p><p class="sub small" style="margin:0"><a href="https://en.wiktionary.org/wiki/${encodeURIComponent(e.w)}" target="_blank" rel="noopener">Wiktionary</a>（CC BY-SA）</p>`;
  return H + `<p class="sub" style="margin:0">${state === 'wait' ? '語源を調べています…' : state === 'off' ? '語源を取得できませんでした（ネットにつながっていないかもしれません）。' : 'この単語は、部品に分けて説明できる語源が見つかりませんでした。'}</p>`;
}
function paintEtym(e) {
  const el = $('z-et'); if (!el) return;
  const k = '@' + lc(e.w), c = ONLINE[k];
  el.innerHTML = etymHTML(e, c && c.et, c ? 'ok' : 'wait');
  if (!c && !originOf(e.w)) etymInfo(e.w).then(et => { const x = $('z-et'); if (x && x.dataset.w === e.w) x.innerHTML = etymHTML(e, et, 'ok'); }).catch(() => { const x = $('z-et'); if (x && x.dataset.w === e.w) x.innerHTML = etymHTML(e, null, 'off'); });
}
function onlineInfo(word) {
  const w = lc(word);
  if (ONLINE[w] && ONLINE[w].t > Date.now() - 1000 * 60 * 60 * 24 * 60) return Promise.resolve(ONLINE[w]);
  if (onlinePending[w]) return onlinePending[w];
  return (onlinePending[w] = Promise.allSettled([getTatoeba(w), getDict(w)]).then(([a, b]) => {
    const v = { t: Date.now(), ex: a.status === 'fulfilled' ? a.value : null, dict: b.status === 'fulfilled' ? b.value : null };
    if (v.ex || v.dict) { ONLINE[w] = v; onlineSave(); }
    if (v.ex) hqPrefetch(v.ex.map(x => x.en));
    return v;
  }).finally(() => { delete onlinePending[w]; }));
}

// 単語リストの読み取り（「1 create — を創り出す」「1\tcreate\t意味」「1,create,意味」など）
function parseWords(text) {
  const out = [], seen = new Set();
  for (let line of String(text).split(/\r?\n/)) {
    line = line.replace(/^\s*\d+\t(?=\d)/, '').trim(); if (!line) continue;   // 先頭の行番号（コピー時に付くもの）を外す
    let m = line.match(/^(\d{1,5})[\s.,:：、]+([A-Za-z][A-Za-z'’.\- ]*?)\s*(?:—|–|―|-{1,2}|:|：|\t|,|\s{2,})\s*(.+)$/);
    if (!m) m = line.match(/^(\d{1,5})\s+([A-Za-z][A-Za-z'’\-]*)\s+(.+)$/);
    if (!m) continue;
    const n = +m[1], w = m[2].trim(), mean = m[3].trim();
    if (!n || !w || !mean || seen.has(n)) continue; seen.add(n); out.push([n, w, mean]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// =====================================================================
//  小物
// =====================================================================
let toastT = 0;
function toast(msg) { let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = msg; t.classList.remove('hide'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hide'), 2400); }
const num = (id, def) => { const v = parseInt($(id).value, 10); return Number.isFinite(v) ? v : def; };
const clampN = n => Math.max(MINN, Math.min(MAXN, n));
function readRange(a, b) { let x = clampN(num(a, MINN)), y = clampN(num(b, MAXN)); if (x > y) [x, y] = [y, x]; return [x, y]; }

// =====================================================================
//  画面の切り替え（タブ）
// =====================================================================
const TABS = ['home', 'learn', 'book', 'weak', 'stats', 'settings'];
let tab = 'home', learnSeg = 'new';
function route() {
  const h = location.hash.replace('#', '');
  tab = TABS.includes(h) ? h : 'home';
  for (const t of TABS) $('s-' + t).classList.toggle('hide', t !== tab);
  for (const b of document.querySelectorAll('.tabbar button')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  render();
  window.scrollTo(0, 0);
}
function go(t, seg) { if (seg) learnSeg = seg; if (location.hash === '#' + t) route(); else location.hash = t; }
function render() {
  const due = dueList().length, b = $('badge-home');
  b.textContent = due > 99 ? '99+' : due; b.classList.toggle('hide', !due || !!S.plan.off);
  ({ home: renderHome, learn: renderLearn, book: renderBook, weak: renderWeak, stats: renderStats, settings: renderSettings })[tab]();
  if (window.lucideFill) window.lucideFill();
}

// =====================================================================
//  単語帳（1語1ページ。横にめくる・検索・一覧）
// =====================================================================
const NOTES = window.NOTES || {};
let bkQ = '', bkList = false, bkI = -1, bkT = 0, bkS = 0, bkV = 0, bkGo = false;
// ページが変わったら、その単語を自動で読む（続けてめくっている間は待つ）。次の単語の音も先に用意する
function bookSay(i) {
  clearTimeout(bkV); stopAudio();
  bkV = setTimeout(() => {
    if (tab !== 'book' || Z || bkI !== i || !WORDS[i]) return; autoSay(WORDS[i].w);
    for (const e of [WORDS[i + 1], WORDS[i + 2], WORDS[i + 3], WORDS[i - 1]]) if (e) { const r = recSrc(e.w); if (r) getBlob(r).catch(() => {}); else hqPrefetch([e.w]); }
  }, 220);
}
const bkMean = m => String(m).replace(/(^|[；;，,]\s*)(?=[をにとへ](?!おい|じ込)[^；;，,])/g, '$1〜');
const bkHl = (w, t) => {
  const b = w.replace(/[^A-Za-z]/g, ''); if (!b || /\s/.test(w)) return esc(t);
  const st = /e$/i.test(b) ? b.slice(0, -1) : /[^aeiou]y$/i.test(b) ? b.slice(0, -1) + '(?:y|i)' : b;
  return esc(t).replace(new RegExp('\\b(' + st + '\\w*)', 'gi'), '<mark>$1</mark>');
};
// 使い方を書いていない単語：読み込んだ意味の形から、品詞と使い方の目安を出す
const POSX = {};   // 意味の形だけではまちがえる単語
for (const [k, v] of [['形容詞。名詞の前か、be動詞の後ろに置く。', 'familiar widespread meaningful immune grateful inclined hostile disabled apt conspicuous vacant punctual ubiquitous intelligible humid dizzy eager alert ashamed'], ['名詞として使う。', 'depression drought trick luxury'], ['副詞。動詞・形容詞・文全体を説明する。', 'nevertheless nonetheless somewhat forth'], ['前置詞。後ろに名詞を置く。', 'versus via']]) for (const w of v.split(' ')) POSX[w] = k;
function autoUse(e) {
  if (POSX[lc(e.w)]) return POSX[lc(e.w)];
  const m = e.m.normalize('NFKC').split(/[;；,，]/)[0].trim().replace(/^[~〜～]\s*/, '');
  if (/^を/.test(m)) return `他動詞。すぐ後ろに「〜を」にあたる名詞を置く（${e.w} ＋ 名詞）。`;
  if (/^[にと].+[うくぐすつぬぶむる]$/.test(m)) return `日本語で「〜${m[0]}」となる動詞。前置詞が要るかどうかを、例文で確かめて覚える。`;
  if (/^\([~〜～]?[^)]{0,3}[をにとでへ]\)/.test(m)) return `かっこの中（${m.match(/^\(([^)]*)\)/)[1]}）にあたる語は、前置詞を付けて続けることが多い。`;
  if (/(的な|な|しい|ない)$/.test(m)) return `形容詞。名詞の前か、be動詞の後ろに置く。`;
  if (/.に$/.test(m)) return `副詞。動詞・形容詞・文全体を説明する。`;
  // ここから下は、ネットの辞書がなくても出せる目安
  const t = m.replace(/[(\[〔].*?[)\]〕]/g, '').trim();
  const all = e.m.normalize('NFKC').replace(/[(\[〔].*?[)\]〕]/g, '').split(/[;；,，、]/).map(x => x.trim());
  if (/(の|な|い|た)$/.test(t) || (all.some(x => /[^も]の$|[的なた]$/.test(x)) && !all.some(x => /^[をに]/.test(x)) && /(ble|ant|ent|ing|ous|ive|al|ic|ful|re|ile)$/.test(lc(e.w)))) return '形容詞。名詞の前か、be動詞の後ろに置く。';
  return /[うくぐすつぬぶむる]$/.test(t) && t.length > 1 ? '動詞として使う。' : '名詞として使う。';
}
function bookPage(e) {
  const k = lc(e.w), x = EX[k], nt = NOTES[k] || {}, on = ONLINE[k], et = ONLINE['@' + k];
  const own = ownEx(k), ex = exOf(k);
  const use = [x && x.use, nt.use].filter(Boolean).join(' '), au = use ? '' : autoUse(e), wk = isWeak(e.w);
  const off = navigator.onLine === false;
  return `<header><div class="ttl"><div class="no">No.${e.n}${lvChip(e)}</div><h2 class="${e.w.length > 11 ? 'long' : ''}">${esc(e.w)}</h2></div>
      <button class="icon-btn plain" data-weak aria-pressed="${wk}" aria-label="${wk ? '苦手から外す' : '苦手に入れる'}">${ic(wk ? 'bookmark-check' : 'bookmark-plus')}</button>
      <button class="icon-btn" data-say="${esc(e.w)}" aria-label="発音を聞く">${ic('volume-2')}</button></header>
    <div class="bk-body">
      <div class="bk-2"><div class="mean">${bkMean(e.m).split(/[；;]/).map(t => t.trim()).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')}</div>
        ${use || au ? `<div class="use"><h3>使い方${au ? '（目安）' : ''}</h3>${(use || au).split(/(?<=。)/).map(t => t.trim()).filter(Boolean).map(t => `<p>${bkEn(t)}</p>`).join('')}</div>` : ''}</div>
      ${nt.rare ? `<div class="rare"><h3>点差がつく意味</h3><ul>${nt.rare.split('／').map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
      ${bookEtym(e, et && et.et, et ? 'ok' : off ? 'off' : 'wait')}
      <section class="exm"><h3>例文${ex && !own ? '<span class="src">（<a href="https://tatoeba.org" target="_blank" rel="noopener">Tatoeba</a> CC BY 2.0 FR）</span>' : ''}</h3>${ex ? `<div class="exl"><div><p class="en">${bkHl(e.w, ex.en)}</p><p class="ja">${esc(ex.ja)}</p></div><button class="icon-btn plain" data-say="${esc(ex.en)}" aria-label="例文を聞く">${ic('volume-2')}</button></div>`
      : `<p class="sub small">${on && on.ex ? 'この単語の例文は見つかりませんでした。' : off || (on && !on.ex) ? '例文を取得できませんでした（ネットにつながっていないかもしれません）。' : '例文を探しています…'}</p>`}</section>
    </div>`;
}
// 使い方の中の英語の形（advise A to do など）を太くして、目に入りやすくする
const bkEn = t => esc(t).replace(/[A-Za-z][A-Za-z'’ \-\/()&#;0-9]*[A-Za-z)]|[A-Za-z]/g, m => `<b>${m}</b>`);
// 語源を短くまとめた形（部品 → 組み合わさった意味 → 今の意味 を1つの流れで）
function bookEtym(e, et, state) {
  const chip = p => `<span class="pt">${p.k ? `<i class="afx">${p.k}</i>` : ''}<b>${esc(p.a)}</b>${p.m ? esc(p.m.replace(/（[^）]*詞）/g, '')) : ''}</span>`;
  const box = (parts, steps, note = '') => `<section class="ety"><h3>語源と成り立ち${note}</h3>${parts ? `<p class="pts">${affix(parts).map((p, i) => i ? `<span class="pw"><i>＋</i>${chip(p)}</span>` : chip(p)).join('')}</p>` : ''}${steps.join('→').split('／').map(l => l.split('→').filter(Boolean)).map(l => `<p class="stp">${l.map((t, i) => i === l.length - 1 ? `<b>${esc(t)}</b>` : esc(t)).join('<i>→</i>')}</p>`).join('')}</section>`;
  const o = originOf(e.w), short = bkMean(e.m).split(/[；;]/).slice(0, 2).join('・');
  if (o) return box([...o.add.filter(x => x.a.endsWith('-')), ...o.parts, ...o.add.filter(x => !x.a.endsWith('-'))], o.add.length ? [...o.steps.slice(0, -1), `${o.steps[o.steps.length - 1]}（${o.base}）`, short] : o.steps);
  const wk = et && et.parts && et.parts.length ? et.parts.map(p => ({ a: p.a, m: partMeaning(p.a) || p.g })) : null;
  const parts = wk && wk.every(p => p.m) ? wk : guessParts(e.w);
  if (parts && parts.length > 1 && parts.every(p => p.m)) return box(parts, [short], '（目安）');
  const c = et && et.chain && et.chain[et.chain.length - 1];
  if (c) return box(null, [`${LANGJA[c.lang] || c.lang}の ${c.w}${c.g ? `（${c.g}）` : ''}`, short], `<span class="src">（<a href="https://en.wiktionary.org/wiki/${encodeURIComponent(e.w)}" target="_blank" rel="noopener">Wiktionary</a> CC BY-SA）</span>`);
  return state === 'wait' ? '<section class="ety"><h3>語源と成り立ち</h3><p class="sub small">調べています…</p></section>' : '';
}
// 1ページに全部収まるように、入りきらない単語だけ中身を少しずつ小さくする
const BKFIT = [1, .96, .92, .88, .84, .8];
function bookFit(pg) {
  const b = pg.querySelector('.bk-body'); if (!b || !pg.clientHeight) return;
  const fits = () => pg.scrollHeight <= pg.clientHeight + 1;
  for (const tight of [false, true]) {   // tight：画面が小さくて入りきらないときだけ、接頭辞・接尾辞の見出しを省いて詰める
    pg.classList.toggle('tight', tight);
    for (const k of pg.clientHeight >= 600 ? [1.1, 1.05, ...BKFIT] : BKFIT) { b.style.zoom = k; if (fits()) return; }
  }
}
function bookFind(q) {
  q = q.normalize('NFKC').trim().toLowerCase(); if (!q) return WORDS;
  if (/^(no\.?)?\s*\d+$/.test(q)) { const d = q.replace(/\D/g, ''); return WORDS.filter(e => String(e.n).startsWith(d)).sort((a, b) => (String(b.n) === d) - (String(a.n) === d) || a.n - b.n); }
  const a = [], b = [], c = [], en = /^[a-z]/.test(q);
  for (const e of WORDS) {
    const w = lc(e.w), nt = NOTES[w];
    if (en ? w.startsWith(q) : e.m.normalize('NFKC').includes(q)) a.push(e);
    else if (en ? w.includes(q) : false) b.push(e);
    else if (!en && nt && nt.rare && nt.rare.normalize('NFKC').includes(q)) c.push(e);
  }
  if (en) a.sort((x, y) => (lc(y.w) === q) - (lc(x.w) === q) || x.n - y.n);
  return [...a, ...b, ...c];
}
function renderBook() {
  const el = $('s-book');
  el.innerHTML = `<h1 class="vh">単語帳</h1>
    <div class="bk-top"><div class="bk-search">${ic('search')}<input id="bk-q" type="text" inputmode="search" enterkeyhint="search" placeholder="検索" aria-label="単語・意味・番号で検索" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(bkQ)}"><button class="icon-btn plain hide" id="bk-x" aria-label="検索を消す">${ic('x')}</button></div>
      <button class="btn sm" id="bk-solo"></button><button class="btn sm" id="bk-mode"></button></div>
    ${IMPORTED ? '' : '<p class="sub small bk-note">今はサンプルの単語です。<a href="#settings">設定で単語リストを読み込む</a></p>'}
    <div class="bk-list hide" id="bk-list"></div>
    <div class="bk-pages" id="bk-pages" tabindex="0" aria-label="単語のページ。左右にめくれます">${WORDS.map((e, i) => `<article class="info bk-page" data-i="${i}" aria-label="No.${e.n} ${esc(e.w)}"></article>`).join('')}</div>
    <div class="bk-nav" id="bk-nav"><button class="icon-btn" id="bk-prev" aria-label="前の単語">${ic('arrow-left')}</button><span id="bk-pos"></span><button class="icon-btn" id="bk-next" aria-label="次の単語">${ic('arrow-right')}</button></div>`;
  const pages = $('bk-pages'), list = $('bk-list'), P = pages.children;
  const step = () => (P.length > 1 ? P[1].getBoundingClientRect().left - P[0].getBoundingClientRect().left : 1) || 1;
  const wire = pg => {
    const e = WORDS[+pg.dataset.i];
    pg.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say));
    pg.querySelector('[data-weak]').onclick = () => { if (isWeak(e.w)) { delWeak(e.w); toast('苦手から外しました'); } else { addWeak(e.w); toast('苦手に入れました'); } const t = pg.scrollTop; fill(pg, true); pg.scrollTop = t; };
  };
  const fill = (pg, force) => { if (!pg || (pg.firstChild && !force)) return; pg.innerHTML = bookPage(WORDS[+pg.dataset.i]); wire(pg); bookFit(pg); };
  const show = i => {   // 今のページと前後だけ中身を入れる
    i = Math.max(0, Math.min(P.length - 1, i));
    const r = Math.ceil(pages.clientWidth / step() / 2) + 1;
    for (let k = i - r; k <= i + r; k++) fill(P[k]);
    if (i === bkI) return;
    for (const pg of [...pages.querySelectorAll('.bk-page:not(:empty)')]) if (Math.abs(+pg.dataset.i - i) > r + 4) pg.replaceChildren();
    if (bkI >= 0 && P[bkI]) P[bkI].scrollTop = 0;
    const moved = bkI >= 0 || bkGo; bkGo = false; bkI = i; const e = WORDS[i];
    if (moved) bookSay(i);
    $('bk-pos').textContent = `${i + 1} / ${WORDS.length}`; $('bk-prev').disabled = !i; $('bk-next').disabled = i === P.length - 1;
    clearTimeout(bkT); bkT = setTimeout(() => { S.book = e.n; save(); online(i); }, 400);
  };
  const online = i => {   // 書いてある例文や語源がない単語だけ、ネットで調べる
    const e = WORDS[i], k = lc(e.w), again = () => { if (tab === 'book' && P[i] && P[i].firstChild) { const t = P[i].scrollTop; fill(P[i], true); P[i].scrollTop = t; } };
    if (!ONLINE[k] && !exOf(k)) sxReady.then(() => (exOf(k) ? 0 : onlineInfo(e.w))).then(again).catch(() => {});
    if (!originOf(e.w) && !ONLINE['@' + k]) etymInfo(e.w).then(again).catch(() => {});
  };
  const jump = i => { pages.scrollLeft = i * step(); show(i); };
  const view = () => {
    const l = bkList || !!bkQ.trim();
    list.classList.toggle('hide', !l); pages.classList.toggle('hide', l); $('bk-nav').classList.toggle('hide', l); $('bk-solo').classList.toggle('hide', l);
    $('bk-x').classList.toggle('hide', !bkQ);
    $('bk-mode').innerHTML = bkList ? ic('book-open') + 'めくる' : ic('list') + '一覧';
    if (!l) { const n = bkI; bkI = -1; jump(n); for (const pg of pages.querySelectorAll('.bk-page:not(:empty)')) bookFit(pg); return; }
    const hit = bookFind(bkQ);
    list.innerHTML = hit.length ? `<p class="sub small cnt">${bkQ.trim() ? `${hit.length}語見つかりました` : `全部で${hit.length}語`}</p><div class="card">${hit.map(e => `<button class="row" data-n="${e.n}"><span class="no">${e.n}</span>${lvDot(e)}<span class="grow"><b>${esc(e.w)}</b><span>${esc(bkMean(e.m))}</span></span></button>`).join('')}</div>` : `<p class="sub bk-none">「${esc(bkQ.trim())}」に合う単語はありません。つづりか番号で探してみてください。</p>`;
    if (!bkQ.trim() && bkI > 0) { const b = list.querySelector(`[data-n="${WORDS[bkI].n}"]`); if (b) b.scrollIntoView({ block: 'center' }); } else list.scrollTop = 0;
  };
  const open = n => { bkGo = true; bkI = Math.max(0, WORDS.findIndex(e => e.n === n)); bkQ = ''; bkList = false; $('bk-q').value = ''; $('bk-q').blur(); view(); };
  list.onclick = ev => { const b = ev.target.closest('[data-n]'); if (b) open(+b.dataset.n); };
  $('bk-q').oninput = () => { bkQ = $('bk-q').value; view(); };
  $('bk-q').onkeydown = ev => { if (ev.key === 'Enter' && !ev.isComposing && bkQ.trim()) { const h = bookFind(bkQ); if (h.length) open(h[0].n); } else if (ev.key === 'Escape') { bkQ = ''; $('bk-q').value = ''; view(); } };
  $('bk-x').onclick = () => { bkQ = ''; $('bk-q').value = ''; view(); $('bk-q').focus(); };
  $('bk-mode').onclick = () => { if (bkQ) { bkQ = ''; $('bk-q').value = ''; } bkList = !bkList; view(); };
  const solo = () => { pages.classList.toggle('solo', !!S.set.solo); $('bk-solo').textContent = S.set.solo ? '隣を出す' : '隣を隠す'; };
  solo(); $('bk-solo').onclick = () => { const i = bkI; S.set.solo = !S.set.solo; save(); solo(); pages.scrollLeft = i * step(); for (const pg of pages.querySelectorAll('.bk-page:not(:empty)')) bookFit(pg); };
  $('bk-prev').onclick = () => jump(Math.max(0, bkI - 1)); $('bk-next').onclick = () => jump(Math.min(P.length - 1, bkI + 1));
  pages.addEventListener('scroll', () => { cancelAnimationFrame(bkS); bkS = requestAnimationFrame(() => { if (!pages.classList.contains('hide')) show(Math.round(pages.scrollLeft / step())); }); }, { passive: true });
  if (!WORDS.length) return;
  if (bkI < 0 || bkI >= WORDS.length) bkI = Math.max(0, WORDS.findIndex(e => e.n === S.book));
  view();
}
addEventListener('resize', () => { if (tab !== 'book' || Z) return; const p = $('bk-pages'); if (p && !p.classList.contains('hide') && p.children.length > 1) { p.scrollLeft = bkI * (p.children[1].getBoundingClientRect().left - p.children[0].getBoundingClientRect().left); for (const pg of p.querySelectorAll('.bk-page:not(:empty)')) bookFit(pg); } });
addEventListener('keydown', ev => {
  if (tab !== 'book' || Z || /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName)) return;
  const b = ev.key === 'ArrowRight' ? $('bk-next') : ev.key === 'ArrowLeft' ? $('bk-prev') : null;
  if (b && b.offsetParent) { ev.preventDefault(); b.click(); }
});

// =====================================================================
//  ホーム
// =====================================================================
function renderHome() {
  const el = $('s-home');
  if (!WORDS.length) { el.innerHTML = `<h1>${esc(APP)}</h1>${emptyWords()}`; return; }
  const PL = makePlan(), r0 = PL.rows[0], r1 = PL.rows[1], due = dueList().length;
  const all = WORDS.length, lvc = [0, 0, 0, 0]; for (const e of WORDS) lvc[level(e)]++;
  const rc = recent(['new', 'rev', 'test', 'lis', 'reg'], 2);
  const todayNew = r0 ? r0.nw : [], fin = r0 && r0.fin;
  const off = !!S.plan.off, tl = S.log[today()] || [], sum = k => tl.reduce((a, i) => a + (i.t === k ? i.c : 0), 0);
  el.innerHTML = `
  <h1>${esc(APP)}</h1>
  <div class="seg" role="group" aria-label="計画">${[[0, '計画あり'], [1, '計画なし']].map(([k, t]) => `<button data-off="${k}" aria-pressed="${off === !!k}">${t}</button>`).join('')}</div>
  ${IMPORTED ? '' : `<div class="group"><div class="card pad"><p style="margin:0 0 4px;font-weight:800">今はサンプルの${WORDS.length}語です</p><p class="sub" style="margin:0 0 12px">「設定 → 単語リスト」で自分のリストを読み込むと、全部の機能がそのまま使えます。</p><div class="flex"><button class="btn pri" id="h-import">${ic('upload')}単語リストを読み込む</button><button class="btn" id="h-id">IDで取り出す</button></div></div></div>`}
  ${contHTML()}
  ${off ? `<div class="hero own">
    <div class="date">今日 ${dlabel(today())}</div>
    <div class="count"><div><b>${sum('new')}</b><span>今日覚えた</span></div><div><b>${sum('rev')}</b><span>今日復習した</span></div><div><b>${WORDS.filter(known).length}</b><span>始めた単語</span></div></div>
  </div>${ownNew()}${ownRev()}` : `<div class="hero">
    <div class="date">今日 ${dlabel(today())}${S.plan.test && PL.days > 0 ? `　テストまであと${PL.days}日` : ''}</div>
    <div class="count">
      <div class="${due ? 'todo' : ''}"><b>${due}</b><span>復習</span></div>
      <div class="${todayNew.length ? 'todo' : ''}"><b>${todayNew.length}</b><span>新しく覚える</span></div>
      <div><b>${streak()}</b><span>連続日数</span></div>
    </div>
    ${due || todayNew.length || fin ? `<div class="range">${ic('clock')}目安 約${Math.max(1, Math.round(due * 0.25 + todayNew.length * 0.6 + (fin ? (fin[1] - fin[0] + 1) * 0.25 : 0)))}分</div>` : ''}
    ${todayNew.length ? `<div class="range">新しく覚える：${rng(todayNew)}</div>` : ''}
    ${fin ? `<div class="range">総復習：No.${fin[0]}〜${fin[1]}（テスト形式）</div>` : ''}
    ${PL.err ? `<p class="warn small" style="margin:0 0 12px">${esc(PL.err)}</p>` : ''}
    <button class="btn pri wide" id="h-go" ${!due && !todayNew.length && !fin ? 'disabled' : ''}>${ic('play')}${!due && !todayNew.length && !fin ? '今日の分は終わりました' : '今日の分をはじめる'}</button>
  </div>
  <div class="group"><h2>明日 ${r1 ? dlabel(r1.d) : ''}</h2>
    <div class="card">${r1 ? `<div class="row"><span class="grow">復習</span><span class="val">${r1.rev}語</span></div><div class="row"><span class="grow">新しく覚える</span><span class="val">${r1.nw.length ? r1.nw.length + '語 ' + rng(r1.nw) : r1.fin ? '総復習 No.' + r1.fin[0] + '〜' + r1.fin[1] : '-'}</span></div>` : '<div class="row sub">予定はありません</div>'}</div>
  </div>`}
  <div class="group"><h2>ぜんたいの進み具合</h2>
    <div class="card pad">
      <div class="meter">${[3, 2, 1, 0].map(i => `<i class="${LV[i].k}" style="width:${lvc[i] / all * 100}%"></i>`).join('')}</div>
      <div class="legend">${[3, 2, 1, 0].map(i => `<span><i class="${LV[i].k}"></i>${LV[i].t} ${lvc[i]}</span>`).join('')}<span>苦手 ${S.weak.length}</span></div>
    </div>
  </div>
  <div class="group"><h2>直近にやったこと</h2>
    <div class="card">${rc.length ? rc.map(i => `<div class="row"><span class="grow">${esc(logLine(i))}</span><span class="val small">${dlabel(i.d)}</span></div>`).join('') : '<div class="row sub">まだありません</div>'}</div>
  </div>`;
  contWire(el);
  for (const b of el.querySelectorAll('[data-off]')) b.onclick = () => { S.plan.off = b.dataset.off === '1'; save(); render(); };
  if (off) ownWire(); else $('h-go').onclick = () => startToday();
  if ($('h-id')) $('h-id').onclick = () => { go('settings'); setTimeout(() => { const i = $('y-in') || $('y-now'); if (i) { i.scrollIntoView({ block: 'center' }); if (i.tagName === 'INPUT') i.focus(); } }, 50); };
  if ($('h-import')) $('h-import').onclick = () => { go('settings'); setTimeout(() => { const b = $('w-open'); if (b) { b.click(); $('w-box').scrollIntoView({ block: 'center' }); } }, 50); };
}
function emptyWords() {
  return `<div class="group"><div class="card pad"><p style="margin:0 0 6px;font-weight:800">単語がまだ入っていません</p><p class="sub" style="margin:0">words.js に単語を入れると使えるようになります。書き方は words.js の上に書いてあります。</p></div></div>`;
}
function startToday() {
  const PL = makePlan(), r0 = PL.rows[0];
  const next = () => {
    const r = makePlan().rows[0];
    if (r && r.nw.length) startNew(r.nw[0], r.nw[r.nw.length - 1], false);
    else if (r && r.fin) { S.rng.test = [r.fin[0], r.fin[1]]; save(); startTestRange(r.fin[0], r.fin[1], 'r'); }
    else { closeSession(); toast('今日の分は終わりました'); }
  };
  if (dueList().length) startReview(r0 && (r0.nw.length || r0.fin) ? next : null);
  else next();
}

// =====================================================================
//  学習タブ（覚える／復習／テスト／記録する）
// =====================================================================
function renderLearn() {
  const el = $('s-learn');
  if (!WORDS.length) { el.innerHTML = `<h1>学習</h1>${emptyWords()}`; return; }
  const seg = (k, t) => `<button data-seg="${k}" aria-pressed="${learnSeg === k}">${t}</button>`;
  let body = '';
  if (learnSeg === 'lis') body = lisForm();
  else if (learnSeg === 'new') {
    const [a, b] = S.rng.learn, rc = recent(['new'], 2);
    body = `<div class="group"><h2>新しく覚える</h2><div class="card pad">
      <p class="sub" style="margin:0 0 12px">まだ覚えていない単語を、1セットずつ「見る → 答える」で進めます。範囲の最後まで自動で続きます。</p>
      <div class="flex" style="align-items:flex-end">
        <label class="field">はじめ<input id="l-a" type="number" inputmode="numeric" value="${a}"></label>
        <label class="field">おわり<input id="l-b" type="number" inputmode="numeric" value="${b}"></label>
        <label class="field">1セット<select id="l-size">${[5, 10, 20].map(v => `<option value="${v}" ${S.set.size == v ? 'selected' : ''}>${v}語</option>`).join('')}</select></label>
        <label class="field">見る順<select id="l-ord"><option value="s" ${S.set.lorder !== 'r' ? 'selected' : ''}>番号順</option><option value="r" ${S.set.lorder === 'r' ? 'selected' : ''}>バラバラ</option></select></label>
      </div>
      <div class="row" style="padding:12px 0 0;min-height:0"><label for="l-inc">覚え始めた単語も出す</label><input type="checkbox" class="switch" id="l-inc" ${S.set.inc ? 'checked' : ''}></div>
      <button class="btn pri wide" id="l-go" style="margin-top:14px">${ic('play')}スタート</button>
    </div>${rc.length ? `<div class="foot">直近：${rc.map(i => `${dlabel(i.d)} ${esc(logLine(i))}`).join('　／　')}</div>` : ''}</div>`;
  } else if (learnSeg === 'rev') {
    const due = dueList().length, ing = Object.values(S.prog).filter(p => !p.done).length;
    body = S.plan.off ? ownRev() : `<div class="group"><h2>今日の復習</h2><div class="card pad">
      <p class="sub" style="margin:0 0 12px">覚えた日を0日目として、1・3・7・14・28日目に出ます。5回とも正解で「覚えた」。間違えたらその日からやり直しで、苦手単語帳に入ります。${S.set.fit && S.plan.test ? `次の復習がテストの日（${dlabel(S.plan.test)}）より後になる単語は、テストの前日に入れます。` : ''}</p>
      <div class="kpis" style="margin-bottom:14px"><div class="kpi" style="background:var(--card2)"><b>${due}</b><span>今日の復習</span></div><div class="kpi" style="background:var(--card2)"><b>${ing}</b><span>覚え中</span></div><div class="kpi" style="background:var(--card2)"><b>${WORDS.filter(learned).length}</b><span>覚えた</span></div></div>
      <button class="btn pri wide" id="r-go" ${due ? '' : 'disabled'}>${ic('play')}${due ? '復習スタート' : '今日の復習はありません'}</button>
    </div></div>`;
  } else if (learnSeg === 'test') {
    const [a, b] = S.rng.test, rc = recent(['test'], 2);
    body = `<div class="group"><h2>範囲テスト</h2><div class="card pad">
      <p class="sub" style="margin:0 0 12px">番号の範囲を決めて、答えを打ち込むテスト。「意味 → 英語」ではつづりを打ちます。結果は記録に残ります。</p>
      <div class="flex" style="align-items:flex-end">
        <label class="field">はじめ<input id="t-a" type="number" inputmode="numeric" value="${a}"></label>
        <label class="field">おわり<input id="t-b" type="number" inputmode="numeric" value="${b}"></label>
        <label class="field">順番<select id="t-o"><option value="r" ${S.set.order === 'r' ? 'selected' : ''}>バラバラ</option><option value="s" ${S.set.order === 's' ? 'selected' : ''}>番号順</option></select></label>
        <label class="field">出し方<select id="t-d"><option value="ej" ${S.set.dir !== 'je' ? 'selected' : ''}>英語 → 意味</option><option value="je" ${S.set.dir === 'je' ? 'selected' : ''}>意味 → 英語</option></select></label>
      </div>
      <button class="btn pri wide" id="t-go" style="margin-top:14px">${ic('play')}スタート</button>
    </div>${rc.length ? `<div class="foot">直近：${rc.map(i => `${dlabel(i.d)} ${esc(logLine(i))}`).join('　／　')}</div>` : ''}</div>`;
  } else {
    const PL = makePlan(), r0 = PL.rows[0], dn = r0 && r0.nw.length ? [r0.nw[0], r0.nw[r0.nw.length - 1]] : S.rng.learn;
    body = `<div class="group"><h2>今日やった範囲を登録</h2><div class="card pad">
      <p class="sub" style="margin:0 0 12px">紙の単語帳などで勉強した範囲と結果を入れると、復習${S.plan.off ? 'に入ります' : 'の予定と計画が変わります'}。</p>
      <div class="flex" style="align-items:flex-end">
        <label class="field">はじめ<input id="g-a" type="number" inputmode="numeric" value="${dn[0]}"></label>
        <label class="field">おわり<input id="g-b" type="number" inputmode="numeric" value="${dn[1]}"></label>
        <label class="field">結果<select id="g-r">
          <option value="new">新規暗記</option><option value="perfect">完璧に覚えた</option><option value="weak">苦手単語以外はできた</option><option value="more">まだまだ</option><option value="zero">1ミリも出来てない</option></select></label>
      </div>
      <p class="sub small" id="g-info" style="margin:10px 0 0"></p>
      <button class="btn pri wide" id="g-go" style="margin-top:14px">${ic('check')}登録</button>
    </div></div>
    <div class="group"><h2>もう覚えている範囲</h2><div class="card pad">
      <div class="flex" style="align-items:flex-end">
        <label class="field">はじめ<input id="k-a" type="number" inputmode="numeric" value="${MINN}"></label>
        <label class="field">おわり<input id="k-b" type="number" inputmode="numeric" value="${Math.min(MAXN, MINN + 99)}"></label>
        <label class="field">どのくらい<select id="k-r"><option value="part">だいたい覚えた（復習に入れる）</option><option value="done">完ぺき（復習しない）</option></select></label>
      </div>
      <div class="flex" style="margin-top:14px"><button class="btn pri" id="k-go">${ic('check')}登録</button><button class="btn" id="k-del">登録を消す</button></div>
    </div><div class="foot">たくさん登録したときは、最初の復習を最大7日に分けて出します。</div></div>`;
  }
  el.innerHTML = `<h1>学習</h1><div class="seg" role="group" aria-label="学習の種類">${seg('new', '覚える')}${seg('rev', '復習')}${seg('test', 'テスト')}${seg('lis', '聞く')}${seg('reg', '記録する')}</div>${{ new: contHTML(['new']), test: contHTML(['test']), lis: contHTML(['listen']) }[learnSeg] || ''}${body}`;
  contWire(el);
  if (learnSeg === 'lis') lisWire();
  for (const b of el.querySelectorAll('[data-seg]')) b.onclick = () => { learnSeg = b.dataset.seg; renderLearn(); window.lucideFill && window.lucideFill(); };
  if (learnSeg === 'new') {
    $('l-go').onclick = () => { const [a, b] = readRange('l-a', 'l-b'); S.rng.learn = [a, b]; S.set.size = +$('l-size').value; S.set.lorder = $('l-ord').value; S.set.inc = $('l-inc').checked; save(); startNew(a, b, S.set.inc); };
  } else if (learnSeg === 'rev') {
    if (S.plan.off) ownWire(); else $('r-go').onclick = () => startReview(null);
  } else if (learnSeg === 'test') {
    $('t-go').onclick = () => { const [a, b] = readRange('t-a', 't-b'); S.rng.test = [a, b]; S.set.order = $('t-o').value; S.set.dir = $('t-d').value; save(); startTestRange(a, b, S.set.order); };
  } else if (learnSeg === 'reg') {
    const INFO = { new: '今日はじめて覚えた単語として、明日（1日目）から復習に入れます。', perfect: '3日目の復習から始めます（1日目は飛ばす）。', weak: '苦手単語帳の単語は明日から、それ以外は3日目から復習します。', more: '全部、明日（1日目）から復習します。', zero: '覚えた記録を消して苦手単語帳に入れ、「新しく覚える」にもう一度入れます。' };
    const info = () => { $('g-info').textContent = '→ ' + INFO[$('g-r').value]; }; $('g-r').onchange = info; info();
    $('g-go').onclick = () => {
      const [a, b] = readRange('g-a', 'g-b'), r = $('g-r').value, t = today(), tg = WORDS.filter(e => e.n >= a && e.n <= b);
      if (!tg.length) return toast('その範囲の単語がありません');
      const easy = { start: t, box: 1, due: addTo(t, 3), done: false, nw: t }, hard = { start: t, box: 0, due: plus(1), done: false, nw: t };
      for (const e of tg) {
        if (r === 'perfect') S.prog[e.n] = { ...easy };
        else if (r === 'weak') S.prog[e.n] = { ...(isWeak(e.w) ? hard : easy) };
        else if (r === 'more' || r === 'new') S.prog[e.n] = { ...hard };
        else { delete S.prog[e.n]; addWeak(e.w); }
      }
      save();
      logAdd(r === 'new' ? { t: 'new', a, b, c: tg.length } : { t: 'reg', a, b, c: tg.length, k: $('g-r').selectedOptions[0].textContent });
      toast(`No.${a}〜${b}（${tg.length}語）を登録しました`); render();
    };
    $('k-go').onclick = () => {
      const [a, b] = readRange('k-a', 'k-b'), kind = $('k-r').value, t = today(), tg = WORDS.filter(e => e.n >= a && e.n <= b);
      const sp = Math.max(1, Math.min(7, Math.ceil(tg.length / 50))); let c = 0;
      for (const e of tg) { const st = addTo(t, c % sp); c++; S.prog[e.n] = kind === 'done' ? { start: t, box: CYC.length, due: '', done: true, reg: true } : { start: st, box: 0, due: addTo(st, 1), done: false, reg: true }; }
      save(); toast(`No.${a}〜${b}（${c}語）を登録しました`); render();
    };
    $('k-del').onclick = () => { const [a, b] = readRange('k-a', 'k-b'); let c = 0; for (const k of Object.keys(S.prog)) if (+k >= a && +k <= b) { delete S.prog[k]; c++; } save(); toast(`${c}語の記録を消しました`); render(); };
  }
}

// =====================================================================
//  苦手タブ
// =====================================================================
let weakQ = '';
function renderWeak() {
  const el = $('s-weak');
  const q = lc(weakQ);
  const byMiss = S.set.wsort === 'm', [wa, wb] = S.rng.weak || [MINN, MAXN];
  const rows = S.weak.map(w => ({ w, e: BYW[w] })).filter(r => !q || r.w.includes(q) || (r.e && r.e.m.includes(weakQ.trim()))).sort((a, b) => (byMiss && a.e && b.e ? missOf(b.e) - missOf(a.e) : 0) || (a.e ? a.e.n : 1e9) - (b.e ? b.e.n : 1e9));
  el.innerHTML = `<h1>苦手</h1><p class="lead">${S.weak.length}語　テストや復習で間違えると自動で入ります</p>
    <div class="group"><h2>範囲の中の苦手だけ復習</h2><div class="card pad">
      <div class="flex" style="align-items:flex-end">
        <label class="field">はじめ<input id="w-a" type="number" inputmode="numeric" value="${wa}"></label>
        <label class="field">おわり<input id="w-b" type="number" inputmode="numeric" value="${wb}"></label>
        <button class="btn sm" id="w-all" type="button">全部</button>
      </div>
      <div class="flex" style="margin-top:12px"><label class="field">出し方<select id="w-dir"><option value="ej" ${S.set.dir !== 'je' ? 'selected' : ''}>英語 → 意味</option><option value="je" ${S.set.dir === 'je' ? 'selected' : ''}>意味 → 英語</option></select></label></div>
      <p class="sub small" id="w-cnt" style="margin:10px 0 12px"></p>
      <div class="flex"><button class="btn pri" id="w-test">${ic('play')}テスト</button><button class="btn" id="w-learn">${ic('eye')}見て覚え直す</button></div>
    </div></div>
    <div class="flex" style="margin:-4px 0 14px"><label class="field">並べ方<select id="w-sort"><option value="n" ${!byMiss ? 'selected' : ''}>番号順</option><option value="m" ${byMiss ? 'selected' : ''}>間違えた回数が多い順</option></select></label></div>
    <div class="group"><div class="card">
      <div class="row">${ic('search')}<input id="w-q" type="search" placeholder="さがす（英語・日本語）" value="${esc(weakQ)}" style="flex:1;border:0;background:transparent;padding-left:0" aria-label="苦手単語をさがす"></div>
      <div class="row">${ic('plus')}<input id="w-add" placeholder="英単語を追加" style="flex:1;border:0;background:transparent;padding-left:0" autocapitalize="off" aria-label="苦手単語を追加"><button class="btn sm" id="w-addb">追加</button></div>
    </div></div>
    <div class="group"><div class="card wlist">${rows.length ? rows.map(r => `<div class="row"><span class="no">${r.e ? r.e.n : '-'}</span>${r.e ? lvDot(r.e) : ''}<div class="grow"><div class="w">${esc(r.e ? r.e.w : r.w)}${r.e && missOf(r.e) ? `<span class="miss">×${missOf(r.e)}</span>` : ''}</div><div class="m">${r.e ? esc(r.e.m) : '<span class="warn">リストにない単語</span>'}</div></div><button class="icon-btn plain" data-say="${esc(r.e ? r.e.w : r.w)}" aria-label="発音を聞く">${ic('volume-2')}</button><button class="icon-btn plain" data-del="${esc(r.w)}" aria-label="苦手から外す" style="color:var(--sub)">${ic('trash-2')}</button></div>`).join('') : '<div class="row sub">' + (q ? '見つかりません' : 'まだありません') + '</div>'}</div></div>`;
  const add = () => { const v = $('w-add').value.trim(); if (!v) return; toast(addWeak(v) ? `「${v}」を追加しました` : `「${v}」はもう入っています`); renderWeak(); window.lucideFill && window.lucideFill(); };
  $('w-addb').onclick = add; $('w-add').onkeydown = e => { if (e.key === 'Enter') add(); };
  $('w-q').oninput = () => { weakQ = $('w-q').value; const pos = $('w-q').selectionStart; renderWeak(); window.lucideFill && window.lucideFill(); const i = $('w-q'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} };
  el.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { delWeak(b.dataset.del); toast('苦手から外しました'); renderWeak(); window.lucideFill && window.lucideFill(); });
  $('w-dir').onchange = () => { S.set.dir = $('w-dir').value; save(); };
  $('w-sort').onchange = () => { S.set.wsort = $('w-sort').value; save(); renderWeak(); window.lucideFill && window.lucideFill(); };
  const inRange = () => { const [a, b] = readRange('w-a', 'w-b'); return { a, b, items: S.weak.map(w => BYW[w]).filter(e => e && e.n >= a && e.n <= b).sort((x, y) => x.n - y.n) }; };
  const upd = () => { const { a, b, items } = inRange(); $('w-cnt').textContent = `No.${a}〜${b} の苦手：${items.length}語`; $('w-test').disabled = $('w-learn').disabled = !items.length; };
  $('w-a').oninput = $('w-b').oninput = upd; upd();
  $('w-all').onclick = () => { $('w-a').value = MINN; $('w-b').value = MAXN; upd(); };
  const keep = r => { S.rng.weak = [r.a, r.b]; save(); return r; };
  const lab = r => r.a === MINN && r.b === MAXN ? '苦手テスト' : `苦手テスト No.${r.a}〜${r.b}`;
  $('w-test').onclick = () => { const r = keep(inRange()); startTest(shuffle(r.items.slice()), lab(r)); };
  $('w-learn').onclick = () => { const r = keep(inRange()); startSee(r.items); };
}

// =====================================================================
//  記録タブ
// =====================================================================
let statSeg = 'sum', histK = 'all', histN = 30, histOpen = '';
const statHead = () => `<h1>記録</h1><div class="seg" role="group" aria-label="記録の種類">${[['sum', 'まとめ'], ['hist', '履歴']].map(([k, t]) => `<button data-stat="${k}" aria-pressed="${statSeg === k}">${t}</button>`).join('')}</div>`;
const statWire = el => { for (const b of el.querySelectorAll('[data-stat]')) b.onclick = () => { statSeg = b.dataset.stat; render(); scrollTo(0, 0); }; };
const accColor = v => v >= 90 ? 'var(--green)' : v >= 70 ? 'var(--orange)' : 'var(--red)';
const histTitle = i => i.t === 'test' ? i.lab || `テスト No.${i.a}〜${i.b}` : i.t === 'rev' ? '復習' : i.t === 'lis' ? i.lab || `聞く No.${i.a}〜${i.b}` : i.t === 'new' ? `覚える No.${i.a}〜${i.b}` : `登録 No.${i.a}〜${i.b}`;
function histSub(i) {
  const d = i.at ? new Date(i.at) : null, o = d ? [`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`] : [];
  if (i.t === 'test' && i.dir) o.push(i.dir === 'je' ? '意味 → 英語' : '英語 → 意味', i.ord === 's' ? '番号順' : 'バラバラ');
  if (i.t === 'lis' && i.ls) o.push((LP[i.ls.pat] || [''])[0], i.ls.ord === 'r' ? 'バラバラ' : '番号順'); if (i.t === 'lis' && i.rd > 1) o.push(`${i.rd}周`);
  if (i.t === 'reg') o.push(i.k); return o.filter(Boolean).join('・');
}
function histBody(i) {
  const wr = (i.wr || []).map(w => BYW[w]).filter(Boolean), scored = i.t === 'test' || i.t === 'rev', bt = [];
  if (i.t === 'test') bt.push(['again', 'もう一度']); if (wr.length) bt.push(['wrong', `間違えた${wr.length}語だけテスト`]); if (i.t === 'new' || i.t === 'reg') bt.push(['range', 'この範囲をテスト']); if (i.t === 'lis' && i.ls) bt.push(['lis', 'もう一度聞く']);
  return `<div class="hist-b">${scored ? (i.wr ? (wr.length ? `<p class="sub small">間違えた単語</p><ul>${wr.slice(0, histOpen.endsWith('+') ? 9999 : 30).map(e => `<li><b>${esc(e.w)}</b><span class="sub">${esc(e.m)}</span></li>`).join('')}</ul>${wr.length > 30 && !histOpen.endsWith('+') ? `<button class="btn sm" data-hact="all">ほかの${wr.length - 30}語も見る</button>` : ''}` : '<p class="sub small">間違えた単語はありません</p>') : '<p class="sub small">この記録には、間違えた単語が残っていません（前の版での記録）</p>') : ''}
    <div class="flex">${bt.map(([k, t], n) => `<button class="btn sm ${n ? '' : 'pri'}" data-hact="${k}">${t}</button>`).join('')}</div></div>`;
}
function histGo(i, act) {
  const pick = l => l.map(w => BYW[w]).filter(Boolean), rs = WORDS.filter(e => e.n >= i.a && e.n <= i.b);
  if (act === 'wrong') startTest(shuffle(pick(i.wr)), `間違えた${i.wr.length}語のテスト`, null, i.dir);
  else if (act === 'again') { const l = i.ws ? pick(i.ws) : rs; startTest(i.ord === 's' ? l : shuffle(l.slice()), histTitle(i), [i.a, i.b], i.dir); }
  else if (act === 'range') startTest(shuffle(rs), `テスト No.${i.a}〜${i.b}`, [i.a, i.b]);
  else if (act === 'lis') { S.lis = { ...S.lis, ...i.ls }; S.rng.lis = [...i.ab]; save(); const l = lisItems(i.ab[0], i.ab[1], S.lis.tg); l.length ? lisStart(l) : toast('あてはまる単語が、もうありません'); }
}
function renderHist() {
  const el = $('s-stats'), t = today(), ks = Object.keys(S.log).sort().reverse(), rows = []; let more = false;
  for (const d of ks) { const l = (S.log[d] || []).map((i, n) => [`${d}#${n}`, i]).filter(([, i]) => histK === 'all' || i.t === histK).reverse(); if (!l.length) continue; if (rows.length >= histN) { more = true; break; } rows.push([d, l]); }
  el.innerHTML = `${statHead()}${contHTML()}
    <div class="seg hist-k" role="group" aria-label="履歴の種類">${[['all', '全部'], ['test', 'テスト'], ['new', '覚える'], ['rev', '復習'], ['lis', '聞く']].map(([k, x]) => `<button data-hk="${k}" aria-pressed="${histK === k}">${x}</button>`).join('')}</div>
    ${rows.length ? rows.map(([d, l]) => `<div class="group"><h2>${dlabel(d)}${d === t ? '（今日）' : d === addTo(t, -1) ? '（昨日）' : ''}</h2><div class="card">${l.map(([id, i]) => {
      const on = histOpen.replace('+', '') === id, sc = i.t === 'test' || i.t === 'rev', p = sc && i.c ? Math.round(i.ok / i.c * 100) : 0;
      return `<div class="hist"><button class="row" data-hid="${id}" aria-expanded="${on}"><span class="grow"><b>${esc(histTitle(i))}</b><span class="sub small">${esc(histSub(i))}</span></span><span class="hist-s">${sc ? `<b style="color:${accColor(p)}">${p}%</b><span class="sub small">${i.ok}/${i.c}</span>` : `<b>${i.c}語</b>`}</span>${ic(on ? 'chevron-up' : 'chevron-down')}</button>${on ? histBody(i) : ''}</div>`;
    }).join('')}</div></div>`).join('') : `<div class="group"><div class="card pad"><p class="sub" style="margin:0">${histK === 'all' ? 'まだありません。学習すると自動で残ります。' : 'この種類の履歴は、まだありません。'}</p></div></div>`}
    ${more ? '<button class="btn wide" id="hist-more">もっと前の履歴を見る</button>' : ''}`;
  statWire(el); contWire(el);
  for (const b of el.querySelectorAll('[data-hk]')) b.onclick = () => { histK = b.dataset.hk; histOpen = ''; render(); };
  for (const b of el.querySelectorAll('[data-hid]')) b.onclick = () => { histOpen = histOpen.replace('+', '') === b.dataset.hid ? '' : b.dataset.hid; render(); };
  for (const b of el.querySelectorAll('[data-hact]')) b.onclick = () => { if (b.dataset.hact === 'all') { histOpen += '+'; return render(); } const [d, n] = histOpen.replace('+', '').split('#'), i = (S.log[d] || [])[+n]; if (i) histGo(i, b.dataset.hact); };
  if (more) $('hist-more').onclick = () => { histN += 30; render(); };
}
function renderStats() {
  if (statSeg === 'hist') return renderHist();
  const el = $('s-stats'), t = today(), days = [];
  for (let i = 13; i >= 0; i--) days.push(addTo(t, -i));
  const per = days.map(d => { const its = S.log[d] || []; let nw = 0, rv = 0, ans = 0, ok = 0; for (const i of its) { if (i.t === 'new') nw += i.c; if (i.t === 'rev') { rv += i.c; ans += i.c; ok += i.ok; } if (i.t === 'test') { ans += i.c; ok += i.ok; } } return { d, nw, rv, ans, ok }; });
  const mx = Math.max(10, ...per.map(p => p.nw + p.rv));
  let A = 0, O = 0, N = 0; for (const its of Object.values(S.log)) for (const i of its) { if (i.t === 'rev' || i.t === 'test') { A += i.c; O += i.ok; } if (i.t === 'new') N += i.c; }
  const all = WORDS.length || 1, done = WORDS.filter(learned).length;
  el.innerHTML = `${statHead()}
    <div class="kpis" style="margin-bottom:22px">
      <div class="kpi"><b>${Math.round(done / all * 100)}%</b><span>覚えた（${done}/${WORDS.length}）</span></div>
      <div class="kpi"><b>${A ? Math.round(O / A * 100) + '%' : '-'}</b><span>正答率（${A}問）</span></div>
      <div class="kpi"><b>${streak()}日</b><span>連続日数</span></div>
    </div>
    <div class="group"><h2>この2週間に学習した単語の数</h2><div class="card pad">
      <div class="bars" role="img" aria-label="14日間の新規暗記と復習の数">${per.map(p => `<div class="b" title="${dlabel(p.d)} 新規${p.nw} 復習${p.rv}"><i style="height:${p.nw / mx * 100}%;background:var(--blue)"></i><i style="height:${p.rv / mx * 100}%;background:var(--green)"></i></div>`).join('')}</div>
      <div class="bars-x">${per.map((p, i) => `<span>${i % 2 === 1 || i === 13 ? pd(p.d).getDate() : ''}</span>`).join('')}</div>
      <div class="legend"><span><i style="background:var(--blue)"></i>新規暗記</span><span><i style="background:var(--green)"></i>復習</span><span>最大 ${mx}語</span></div>
      <h2 style="font-size:13px;color:var(--sub);margin:16px 0 0">正答率（復習・テスト）</h2>
      <div class="acc">${per.map(p => p.ans ? `<span style="color:${accColor(Math.round(p.ok / p.ans * 100))}">${Math.round(p.ok / p.ans * 100)}</span>` : '<span class="sub">-</span>').join('')}</div>
    </div><div class="foot">合計：新規暗記 ${N}語 ／ 復習とテスト ${A}問</div></div>`;
  statWire(el);
}

// =====================================================================
//  設定タブ
// =====================================================================
function renderSettings() {
  const el = $('s-settings'), P = S.plan, PL = WORDS.length ? makePlan() : null;
  const vs = enVoices();
  el.innerHTML = `<h1>設定</h1>
    <div class="group"><h2>ID（どの端末からでも取り出す）</h2><div class="card">
      ${SY ? `<div class="pad"><div class="sub small">あなたのID</div><div class="myid" id="y-id">${esc(SY.id)}</div>
        ${SY.pw ? `<div class="sub small">パスワード</div><div class="flex" style="margin:4px 0 12px"><span class="myid" id="y-pw" style="margin:0">••••••••</span><button class="btn sm" id="y-show">見る</button></div>` : ''}
        <div class="flex">${SY.pw ? '' : `<button class="btn sm pri" id="y-copy">${ic('copy')}コピー</button>`}<button class="btn sm" id="y-now">今すぐそろえる</button></div><p class="sub small" style="margin:12px 0 0">自動でそろえています（最後 <span id="y-at">${SY.at ? hm(SY.at) : 'まだ'}</span>）</p><p class="small warn" id="y-msg" role="status" style="margin:4px 0 0">${esc(syMsg)}</p></div>
      <div class="row" style="border-top:1px solid var(--sep)"><div class="grow">${SY.pw ? 'IDとパスワードを変える' : '好きなIDに変える'}<div class="sub small">ほかの端末では、新しいIDで取り出し直します</div></div><button class="btn sm ${SY.pw ? '' : 'pri'}" id="y-chg">変える</button></div>
      <div class="pad hide" id="y-cbox" style="border-top:1px solid var(--sep)">${idForm('<button class="btn sm pri" type="submit" id="y-chgo">これに変える</button>')}</div>
      <div class="row" style="border-top:1px solid var(--sep)"><div class="grow">この端末からIDを外す<div class="sub small">預けたデータと、この端末のデータは残ります</div></div><button class="btn sm" id="y-off">外す</button></div>
      <div class="row"><div class="grow warn">預けたデータを消す<div class="sub small">この端末のデータは残ります</div></div><button class="btn sm bad" id="y-del">消す</button></div>`
      : `<div class="pad">${idForm('<button class="btn sm pri" type="submit" id="y-new">新しく作る</button><button class="btn sm" type="button" id="y-get">取り出す</button>')}<p class="small warn" id="y-msg" role="status" style="margin:8px 0 0">${esc(syMsg)}</p></div>`}
    </div><div class="foot">${SY ? `ほかの端末で「設定 → ID」を開き、${SY.pw ? '同じIDとパスワード' : 'このID'}を入れて「取り出す」を押すと、単語リスト・記録・苦手が出てきます。${SY.pw ? 'パスワードを忘れると取り出せないので、メモを残してください。' : 'IDを知っている人はだれでも見られるので、人に教えないでください。'}` : '好きなIDとパスワードを決めて「新しく作る」。ほかの端末では、同じものを入れて「取り出す」。単語リスト・記録・苦手・設定が出てきます。ほかのサイトで使っているパスワードは入れないでください。前に作った16文字のIDは、パスワードを空のままで「取り出す」を押してください。'}データは暗号にしてから、外部の無料サービス（MantleDB）に預けます。</div></div>
    <div class="group"><h2>${P.off ? '進め方' : 'テストと計画'}</h2><div class="card">
      <div class="row"><div class="grow"><label for="p-on">毎日の計画を立てる</label><div class="sub small">切ると、自分のテンポで進める「計画なし」になります</div></div><input type="checkbox" class="switch" id="p-on" ${P.off ? '' : 'checked'}></div>
      ${P.off ? '' : `<div class="row"><label for="p-test">テストの日</label><input id="p-test" type="date" value="${esc(P.test)}"></div>`}
      <div class="row"><label>範囲</label><input id="p-a" type="number" inputmode="numeric" value="${P.from}" aria-label="範囲のはじめ"><span class="sub">〜</span><input id="p-b" type="number" inputmode="numeric" value="${P.to}" aria-label="範囲のおわり"></div>
      ${P.off ? '' : `<div class="row"><label for="p-d">1日の新しい単語</label><input id="p-d" type="number" inputmode="numeric" placeholder="自動" value="${P.daily || ''}"></div>
      <div class="row"><label for="p-f">最後の総復習</label><select id="p-f">${[0, 2, 3, 5, 7].map(v => `<option value="${v}" ${P.final == v ? 'selected' : ''}>${v ? v + '日' : 'なし'}</option>`).join('')}</select></div>`}
      <div class="row"><label for="p-kx">苦手単語以外は全部覚えた</label><input type="checkbox" class="switch" id="p-kx" ${S.knownEx ? 'checked' : ''}></div>
      ${P.off ? '' : `<div class="row"><label for="p-fit">最後の復習をテストの前日に入れる</label><input type="checkbox" class="switch" id="p-fit" ${S.set.fit ? 'checked' : ''}></div>`}
      <div class="row"><label for="p-re">間違えた単語を最後にもう一度出す</label><input type="checkbox" class="switch" id="p-re" ${S.set.retry ? 'checked' : ''}></div>
    </div><div class="foot">${P.off ? `まだ覚えていない ${PL ? PL.left : 0}語。計画なしなので、ホームで番号と数を選んで進めます。` : `${PL ? (PL.err ? `<span class="warn">${esc(PL.err)}</span>` : `まだ覚えていない ${PL.left}語 → 1日 ${PL.per}語ずつ${PL.lastNew ? `、${dlabel(PL.lastNew.d)}に新しい単語が終わります` : ''}。`) : ''}「1日の新しい単語」を空欄にすると、テストの日に合わせて自動で割り振ります。`}</div></div>
    ${PL && PL.rows.length ? `<div class="group"><h2>テストまでの予定</h2><div class="card">${PL.rows.map((r, i) => `<div class="row"><span style="width:6.6em;flex:none;font-weight:${i < 2 ? 900 : 600};color:${i === 0 ? 'var(--blue)' : 'inherit'}">${dlabel(r.d)}</span><span class="grow sub small">${r.nw.length ? `新しく ${r.nw.length}語 ${rng(r.nw)}` : r.fin ? `総復習 No.${r.fin[0]}〜${r.fin[1]}` : '新しい単語なし'}</span><span class="val">${r.nw.length + r.rev}語</span></div>`).join('')}</div><div class="foot">右の数は、その日の新しい単語と復習の合計です。</div></div>` : ''}
    <div class="group"><h2>単語リスト</h2><div class="card">
      <div class="row"><span class="grow" style="flex:none">今のリスト</span><span class="val" style="flex:1;text-align:right">${IMPORTED ? '読み込んだリスト' : 'サンプル'}・${WORDS.length}語（No.${MINN}〜${MAXN}）</span></div>
      <div class="row"><span class="grow">単語リストを読み込む</span><button class="btn sm pri" id="w-open">${ic('upload')}読み込む</button></div>
      ${IMPORTED ? `<div class="row"><span class="grow">サンプルに戻す</span><button class="btn sm" id="w-clear">戻す</button></div>` : ''}
    </div><div class="foot">「1 create — を創り出す；を引き起こす」のように1行1語で貼ります。番号・英単語・意味の間は「—」「タブ」「スペース」どれでもOK。リストはこの端末の中だけに保存されます。</div>
    <div id="w-box" class="card pad hide" style="margin-top:10px">
      <textarea id="w-text" rows="8" placeholder="1 create — を創り出す；を引き起こす&#10;2 increase — 増加する；を増やす" aria-label="単語リスト"></textarea>
      <div class="flex" style="margin-top:10px"><label class="btn sm" style="cursor:pointer">${ic('file-up')}ファイルを選ぶ<input id="w-pick" type="file" accept=".txt,.csv,.tsv,text/plain" class="hide"></label><button class="btn sm pri" id="w-load">このリストを使う</button></div>
      <p class="sub small" id="w-msg" style="margin:10px 0 0"></p>
    </div></div>
    <div class="group"><h2>音声</h2><div class="card">
      <div class="row"><label for="v-auto">単語を自動で読み上げる</label><input type="checkbox" class="switch" id="v-auto" ${S.set.auto ? 'checked' : ''}></div>
      <div class="row"><label for="v-sel">声</label><select id="v-sel" style="max-width:60%"><option value="rec">高品質の男性の声（Michael）</option>${vs.map(v => `<option value="v:${esc(v.name)}">${esc(v.name.replace(/Microsoft |Online |\(Natural\)/g, '').trim())}${MALE.test(v.name) ? '（男性）' : ''}</option>`).join('')}</select></div>
      <div class="row"><label for="v-rate">速さ</label><select id="v-rate">${[[0.7, 'ゆっくり'], [0.9, 'ふつう'], [1.1, '少し速い']].map(([v, t]) => `<option value="${v}" ${Math.abs((S.set.rate || 0.9) - v) < .01 ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="row"><span class="grow">試しに聞く</span><button class="btn sm" id="v-test">${ic('volume-2')}produce</button><button class="btn sm" id="v-test2">${ic('volume-2')}explore</button></div>
${['a', 'b'].map(g => `      <div class="row"><div class="grow">${OFFN[g]}の音声を保存<div class="sub small" id="off-msg-${g}" role="status">確認しています…</div></div><button class="btn sm pri" id="off-go-${g}">${OFF.run === g ? 'とめる' : '保存'}</button></div>`).join('\n')}
      <div class="row"><div class="grow">録音がない分も同じ声にする<div class="sub small" id="hq-status">${hqStatusText()}</div></div><button class="btn sm" id="hq-go" ${HQ.state === 'loading' ? 'disabled' : ''}>${HQ.state === 'ready' ? '使えます' : 'ダウンロード（約90MB）'}</button></div>
    </div><div class="foot">単語・意味・例文は、前もって録音した声で鳴ります。「保存」を押しておくと、ネットなしでもすぐ鳴ります（Wi-Fiがおすすめ）。録音がない一部の単語と例文だけは、端末の声で読みます。英語もそこまで同じ声にしたいときだけ、「ダウンロード」を押してください。日本語の声：VOICEVOX:冥鳴ひまり</div></div>
    <div class="group"><h2>この端末への保存</h2><div class="card">
      <div class="row"><div class="grow">この端末に自動で保存<div class="sub small" id="d-when"></div></div><span class="ok">${ic('circle-check')}</span></div>
      <div class="row"><div class="grow">消えにくくする<div class="sub small" id="d-pmsg">確認しています…</div></div><button class="btn sm hide" id="d-persist">オンにする</button></div>
      <div class="row"><div class="grow">バックアップを保存<div class="sub small">単語リスト・記録・苦手・設定を1つのファイルにします</div></div><button class="btn sm" id="d-exp">${ic('download')}保存</button></div>
      <div class="row"><div class="grow">バックアップから戻す<div class="sub small">ほかの端末に移すときもこれを使います</div></div><button class="btn sm" id="d-imp">${ic('upload')}戻す</button></div>
      <div class="row"><span class="grow warn">学習データを全部消す</span><button class="btn sm bad" id="d-reset">消す</button></div>
    </div>
    <div id="d-box" class="card pad hide" style="margin-top:10px"><div class="flex"><label class="btn sm pri" style="cursor:pointer">${ic('file-up')}ファイルを選ぶ<input id="d-pick" type="file" accept=".json,application/json,text/plain" class="hide"></label><button class="btn sm" id="d-copy">${ic('copy')}今のデータをコピー</button></div><p class="sub small" style="margin:12px 0 4px">コピーした文字を貼って戻すこともできます</p><textarea id="d-text" rows="4" aria-label="バックアップの文字"></textarea><button class="btn sm" id="d-load" style="margin-top:10px">貼った文字から戻す</button></div>
    <div class="foot">保存先はこの端末のブラウザの中です。Safari で開いた画面と、ホーム画面に追加したアプリでは、保存先が別になることがあります。いつも同じほうで開いてください。</div></div>
    <div class="group"><h2>使い方</h2><div class="card pad"><ol style="margin:0;padding-left:1.3em;font-weight:600;line-height:1.8">
      ${P.off ? '<li>ホームで、はじめの番号と数を選んで「覚える」を押す</li>' : '<li>「設定」でテストの日と1日の新しい単語の数を決める</li>'}
      <li>もう覚えている単語は「学習 → 記録する」で登録する</li>
      ${P.off ? '<li>好きなときに、ホームの「復習する」を押す</li>' : '<li>毎日ホームの「今日の分をはじめる」を押す（復習 → 新しい単語の順）</li>'}
      <li>紙で勉強した日は「学習 → 記録する」で範囲と結果を入れる</li>
      <li>手がふさがっているときは「学習 → 聞く」で、範囲と読み方を選んで流す</li>
      <li>「前へ」で、前に答えた問題に戻れる。自分の答えと正解がそのまま見えて、「正解にする」もあとから直せる</li>
      <li>前にやったテストの結果と間違えた単語は「記録 → 履歴」で見て、そこからもう一度できる</li>
      <li>途中でやめても、ホームの「途中のもの → つづきから」で、同じ順番のまま再開できる</li>
      <li>間違えた単語は「苦手」にたまるので、「苦手だけテスト」で仕上げる</li>
    </ol><p class="sub small" style="margin:12px 0 0">キーボード：Enter で答え合わせ・次へ、← → で前後、Space で発音、Esc でやめる。スマホは「見る」の画面を左右にスワイプ。</p></div></div>
    <div class="group"><h2>アプリ</h2><div class="card"><div class="row"><div class="grow">${esc(verLabel(VER))}<div class="sub small" id="u-msg">新しい版が出ると、開いたときに自動で切りかわります</div></div><button class="btn sm" id="u-go">確かめる</button></div></div></div>`;
  $('v-sel').value = S.set.voice; if ($('v-sel').value !== S.set.voice) $('v-sel').value = 'rec';
  const P2 = () => { const [a, b] = readRange('p-a', 'p-b'); S.plan = { ...S.plan, from: a, to: b, ...(S.plan.off ? {} : { test: $('p-test').value, daily: Math.max(0, num('p-d', 0)), final: +$('p-f').value }) }; save(); render(); };
  ['p-test', 'p-a', 'p-b', 'p-d', 'p-f'].forEach(id => { if ($(id)) $(id).onchange = P2; });
  $('p-on').onchange = () => { S.plan.off = !$('p-on').checked; save(); render(); };
  $('p-kx').onchange = () => { S.knownEx = $('p-kx').checked; save(); toast(S.knownEx ? '苦手単語だけを新しく覚えるようにしました' : '元に戻しました'); render(); };
  $('v-auto').onchange = () => { S.set.auto = $('v-auto').checked; save(); };
  if ($('p-fit')) $('p-fit').onchange = () => { S.set.fit = $('p-fit').checked; save(); };
  $('p-re').onchange = () => { S.set.retry = $('p-re').checked; save(); };
  $('v-sel').onchange = () => { S.set.voice = $('v-sel').value; save(); say('produce'); };
  $('v-rate').onchange = () => { S.set.rate = +$('v-rate').value; save(); say('produce'); };
  $('v-test').onclick = () => say('produce');
  $('v-test2').onclick = () => say('explore');
  $('hq-go').onclick = () => { if (HQ.state === 'off' && S.set.hq) toast('準備しています…'); if (HQ.state === 'ready') return say('explore'); if (HQ.state === 'error') { HQ.worker = null; HQ.state = 'off'; } S.set.hq = true; save(); hqStart(); hqUI(); };
  for (const g of 'ab') $('off-go-' + g).onclick = () => { if (OFF.run === g) { OFF.stop = true; S.set.offg = { ...S.set.offg, [g]: false }; save(); return; } S.set.offg = { ...S.set.offg, [g]: true }; save(); askPersist(); offRun(g); };
  offShow();
  $('w-open').onclick = () => { $('w-box').classList.remove('hide'); $('w-text').focus(); };
  if ($('w-clear')) $('w-clear').onclick = async () => { try { localStorage.removeItem(WKEY); } catch (e) {} try { await kv.del('words'); } catch (e) {} location.reload(); };
  $('w-pick').onchange = () => { const f = $('w-pick').files[0]; if (f) f.text().then(t => { $('w-text').value = t; $('w-msg').textContent = 'ファイルを読みました。「このリストを使う」を押してください'; }); };
  $('w-load').onclick = () => {
    const got = parseWords($('w-text').value);
    if (got.length < 1) { $('w-msg').innerHTML = '<span class="warn">読み込めませんでした。「1 create — を創り出す」のように、番号・英単語・意味を1行ずつ書いてください。</span>'; return; }
    try { localStorage.setItem(WKEY, JSON.stringify(got)); } catch (e) { $('w-msg').innerHTML = '<span class="warn">保存できませんでした（ブラウザの保存領域が足りません）</span>'; return; }
    const ns = new Set(got.map(r => r[0])), max = Math.max(...ns), miss = []; for (let i = 1; i <= max; i++) if (!ns.has(i)) miss.push(i);
    $('w-msg').textContent = `${got.length}語を読み込みました${miss.length ? `（抜けている番号：${miss.slice(0, 5).join(', ')}${miss.length > 5 ? ' ほか' + (miss.length - 5) + '個' : ''}）` : ''}。画面を読み込み直します…`;
    S.plan.from = Math.min(...ns); S.plan.to = max; S.rng.learn = [S.plan.from, Math.min(max, S.plan.from + 99)]; S.rng.test = [...S.rng.learn]; S.rng.lis = [...S.rng.learn]; save();
    syWords(); askPersist(); Promise.race([Promise.allSettled([kv.set('words', got), saveKv()]), new Promise(r => setTimeout(r, 2000))]).then(() => setTimeout(() => { location.hash = 'home'; location.reload(); }, 900));
  };
  const box = $('d-box');
  $('d-when').textContent = `${IMPORTED ? `単語リスト${WORDS.length}語と学習の記録` : '学習の記録'}${savedAt || S.t ? `（最後の保存 ${hm(savedAt || S.t)}）` : ''}`;
  const pmsg = (on, asked) => { if (!$('d-pmsg')) return; $('d-pmsg').textContent = on ? 'オンになっています' : on === null ? 'このブラウザでは設定できません。ときどきバックアップを保存してください' : asked ? 'ブラウザに断られました。ホーム画面に追加して使うと、オンにできることがあります' : 'ブラウザが古いデータを片づけるときに、消されにくくします'; $('d-persist').classList.toggle('hide', on !== false); };
  (navigator.storage && navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(null)).then(v => pmsg(v), () => pmsg(null));
  $('d-persist').onclick = () => askPersist().then(v => pmsg(v, true));
  const eye = (btn, f) => { if ($(btn)) $(btn).onclick = () => { const on = $(btn).textContent === '見る'; $(btn).textContent = on ? '隠す' : '見る'; f(on); }; };
  eye('y-eye', on => { $('y-ps').type = on ? 'text' : 'password'; });
  eye('y-show', on => { $('y-pw').textContent = on ? SY.pw : '••••••••'; });
  const net = e => e && e.code === 'offline' ? 'つながりませんでした。ネットを確かめて、もう一度押してください' : syErr(e);
  if (SY) {
    if ($('y-copy')) $('y-copy').onclick = () => { const pick = () => { const r = document.createRange(); r.selectNodeContents($('y-id')); const g = getSelection(); g.removeAllRanges(); g.addRange(r); toast('選択したので、コピーしてください'); }; navigator.clipboard ? navigator.clipboard.writeText(SY.id).then(() => toast('IDをコピーしました'), pick) : pick(); };
    $('y-now').onclick = () => { const b = $('y-now'); b.disabled = true; syncNow(true).then(() => { if ($('y-now')) $('y-now').disabled = false; if (!syMsg) toast('そろえました'); }); };
    $('y-chg').onclick = () => { $('y-cbox').classList.toggle('hide'); if (!$('y-cbox').classList.contains('hide')) $('y-in').focus(); };
    $('y-form').onsubmit = async ev => {   // IDを変える：今の分をそろえる → 新しい場所に預ける → 前の場所を片づける
      ev.preventDefault(); const id = $('y-in').value.trim(), pw = $('y-ps').value, bad = window.CLOUD.check(id, pw); if (bad) return sySay(bad);
      const b = $('y-chgo'), old = SY; b.disabled = true; b.textContent = '変えています…'; sySay('');
      try {
        const nk = await window.CLOUD.open(id, pw), nh = await nk.head(); if (nh && !nh.moved) { b.disabled = false; b.textContent = 'これに変える'; return sySay('このIDとパスワードはもう使われています。どちらかを変えてください'); }
        await syncNow(true); if (SY !== old) return; if (syMsg && !old.gone) throw Object.assign(new Error(), { code: 'offline' });
        const ob = syBase; SY = { id, pw, rev: '', wt: '' }; syBase = null; syBusy = true;
        try { await syncOnce(true); } catch (e) { SY = old; syBase = ob; syKeep(); throw e; } finally { syBusy = false; }
        SY.at = Date.now(); syMsg = ''; syKeep(); render(); toast('IDを変えました');
        window.CLOUD.open(old.id, old.pw).then(k => k.wipe(true)).catch(() => {});
      } catch (e) { b.disabled = false; b.textContent = 'これに変える'; sySay(net(e)); }
    };
    $('y-off').onclick = () => { const b = $('y-off'); if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'もう一度押す'; toast(SY.pw ? 'IDとパスワードを覚えていますか？' : 'IDをメモしましたか？ なくすと取り出せません'); return; } SY = null; syBase = null; syMsg = ''; syKeep(); render(); toast('この端末からIDを外しました'); };
    $('y-del').onclick = async () => { const b = $('y-del'); if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'もう一度押すと消えます'; return; } b.disabled = true; const me = SY; try { me.gone = true; await syRun; await (await window.CLOUD.open(me.id, me.pw)).wipe(); SY = null; syBase = null; syMsg = ''; syKeep(); render(); toast('預けたデータを消しました'); } catch (e) { delete me.gone; b.disabled = false; sySay('消せませんでした。ネットにつながっているか確かめてください'); } };
  } else {
    const lock = on => { $('y-new').disabled = $('y-get').disabled = on; };
    $('y-form').onsubmit = async ev => {
      ev.preventDefault(); const id = $('y-in').value.trim(), pw = $('y-ps').value, bad = window.CLOUD.check(id, pw); if (bad) return sySay(bad);
      lock(true); sySay('預けています…');
      try {
        const h = await (await window.CLOUD.open(id, pw)).head(); if (h && !h.moved) { lock(false); return sySay('このIDとパスワードのデータはもうあります。「取り出す」を押してください'); }
        SY = { id, pw, rev: '', wt: '' }; syBase = null; syBusy = true; if (h) await (await window.CLOUD.open(id, pw)).wipe(); await syncOnce(true); SY.at = Date.now(); syMsg = ''; syKeep(); render(); toast('IDを作りました');
      } catch (e) { SY = null; syKeep(); lock(false); sySay(net(e)); } finally { syBusy = false; }
    };
    $('y-get').onclick = async () => {
      const id = $('y-in').value.trim(), pw = $('y-ps').value, auto = !pw && window.CLOUD.valid(id); if (!id) return sySay('IDを入れてください'); if (!pw && !auto) return sySay('パスワードを入れてください');
      lock(true); sySay('探しています…');
      try {
        const h = await (await window.CLOUD.open(id, pw)).head(); if (!h || h.moved) { lock(false); return sySay(h ? 'このIDは別のIDに変わっています。新しいほうを入れてください' : auto ? 'このIDのデータが見つかりません。文字を確かめてください' : 'IDかパスワードが違うようです。もう一度確かめてください'); }
        SY = auto ? { id: window.CLOUD.show(id), rev: '', wt: '' } : { id, pw, rev: '', wt: '' }; syBase = null; syBusy = true; await syncOnce(true, true); SY.at = Date.now(); syMsg = ''; syKeep(); toast('取り出しました'); if (!Z) render();
      } catch (e) { SY = null; syKeep(); lock(false); sySay(net(e)); } finally { syBusy = false; }
    };
  }
  $('u-go').onclick = async () => { $('u-msg').textContent = '確かめています…'; const r = await upCheck(true); if ($('u-msg')) $('u-msg').textContent = r ? '新しい版に切りかえています…' : r === null ? 'つながりませんでした。ネットを確かめてください' : '最新の版です'; };
  $('d-exp').onclick = async () => {
    const name = `tango1900-backup-${today()}.json`, file = new File([packAll()], name, { type: 'application/json' });
    try { if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] }); } catch (e) { if (e && e.name === 'AbortError') return; }
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('バックアップを保存しました'); } catch (e) { box.classList.remove('hide'); toast('ファイルにできませんでした。「今のデータをコピー」を使ってください'); }
  };
  $('d-imp').onclick = () => { box.classList.toggle('hide'); if (!box.classList.contains('hide')) box.scrollIntoView({ block: 'center' }); };
  $('d-copy').onclick = () => { const v = packAll(), man = () => { $('d-text').value = v; $('d-text').select(); toast('選択したので、コピーしてください'); }; navigator.clipboard ? navigator.clipboard.writeText(v).then(() => toast('コピーしました'), man) : man(); };
  const back = async text => {
    let r; try { r = unpackAll(text); } catch (e) { return toast('戻せませんでした。このアプリのバックアップか確かめてください'); }
    const js = JSON.stringify({ ...r.st, t: Date.now() });
    try { if (r.words) localStorage.setItem(WKEY, JSON.stringify(r.words)); localStorage.setItem(KEY, js); } catch (e) { return toast('保存できませんでした（ブラウザの保存領域が足りません）'); }
    S = fillState(JSON.parse(js)); clearTimeout(kvT); kvOn = false;
    try { if (r.words) await kv.set('words', r.words); await kv.set('state', js); } catch (e) {}
    if (r.words) syWords(); toast(r.words ? `単語リスト${r.words.length}語と記録を戻しました` : '記録を戻しました'); setTimeout(() => { location.hash = 'home'; location.reload(); }, 900);
  };
  $('d-pick').onchange = () => { const f = $('d-pick').files[0]; if (f) f.text().then(back); };
  $('d-load').onclick = () => back($('d-text').value);
  $('d-reset').onclick = () => { const b = $('d-reset'); if (b.dataset.sure) { S = DEF(); save(); toast('学習データを消しました'); render(); } else { b.dataset.sure = '1'; b.textContent = 'もう一度押すと消えます'; if (SY) toast('IDでそろえているので、ほかの端末の記録も消えます'); } };
}

// =====================================================================
//  学習セッション（全画面）
// =====================================================================
let Z = null;   // 今のセッション
const sess = $('session');
function openSession() { if (Z && !Z.past) Object.assign(Z, { past: [], at: null }); sess.classList.remove('hide'); document.body.style.overflow = 'hidden'; }
function closeSession() { Z = null; stopAudio(); sess.classList.add('hide'); sess.innerHTML = ''; document.body.style.overflow = ''; render(); upGo(); }

// 途中のもの：やめても、残りの単語・順番・ここまでの結果を覚えておいて、つづきから再開する
// （復習は、やめても残りの単語だけが次に出るので入れない）
const CONTMAX = 8, nums = l => l.map(e => e.n), sorted = l => l.every((n, i) => !i || l[i - 1] < n);
function contSave(local) {
  if (!Z || !['new', 'test', 'see', 'listen'].includes(Z.kind) || Z.phase === 'end') return;
  const L = Z.kind === 'listen' ? LS : null, R0 = Z.R;
  if (L ? !(L.i || L.round > 1) : !(Z.i || Z.ans || (R0 && R0.done))) return;   // まだ1語も進んでいない
  if (!S.cont) S.cont = {};
  const c = { k: Z.kind, at: Date.now() };
  if (L) {
    const q = nums(L.items); Object.assign(c, { lab: Z.lab, sub: `${L.pat[0]}・${S.lis.ord === 'r' ? 'バラバラ' : '番号順'}`, set: q, i: L.i, rd: L.round, ls: { ...S.lis }, ab: [...S.rng.lis], now: L.i + 1, all: q.length, w: lc(L.items[L.i].w) });
  } else {
    const set = nums(Z.set), ask = Z.phase === 'ask';
    Object.assign(c, { set, ph: Z.phase, i: Z.i || 0, w: lc(Z.set[0].w) });
    if (ask) Object.assign(c, { dir: Z.dir, q: nums(Z.queue), wr: nums(Z.wrong), tr: [...Z.tried], ans: Z.ans, tot: Z.total });
    if (Z.kind === 'new') Object.assign(c, { lab: `覚える No.${R0.a}〜${R0.b}`, sub: `${R0.no}セット目・${S.set.lorder === 'r' ? 'バラバラ' : '番号順'}`, now: R0.done, all: R0.all, own: !!Z.more, R: { ...R0, seen: [...R0.seen] } });
    else if (Z.kind === 'test') Object.assign(c, { lab: Z.label, sub: `${Z.dir === 'je' ? '意味 → 英語' : '英語 → 意味'}・${sorted(set) ? '番号順' : 'バラバラ'}`, res: Z.results.map(r => [r.e.n, r.v, r.ok ? 1 : 0]), now: Z.results.length, all: Z.total });
    else Object.assign(c, { lab: '苦手の見直し', sub: '見るだけ', now: Z.i + 1, all: set.length });
    if (Z.past.length) c.pa = Z.past.slice(-100).map(p => [p.e.n, p.v, (p.ok ? 1 : 0) | (p.again ? 2 : 0) | (p.self ? 4 : 0) | (p.set !== Z.set ? 8 : 0)]);   // 「前へ」で見られるように、答えた問題も残す
  }
  if (!Z.cid) {
    Z.cid = Date.now().toString(36);
    if (Z.kind !== 'test') for (const [k, v] of Object.entries(S.cont)) if (v.k === c.k && v.lab === c.lab) delete S.cont[k];   // 同じ範囲のものは新しい方だけ残す
  }
  S.cont[Z.cid] = c;
  const ks = Object.keys(S.cont).sort((a, b) => S.cont[b].at - S.cont[a].at); for (const k of ks.slice(CONTMAX)) delete S.cont[k];
  save(local);
}
function contDel(id) { if (id && S.cont && S.cont[id]) { delete S.cont[id]; save(); } }
// 単語リストを入れかえて、中身が変わったものは出さない
const contOk = c => c && Array.isArray(c.set) && c.set.length && c.set.every(n => BYN[n]) && lc(BYN[c.k === 'listen' ? c.set[c.i] : c.set[0]].w) === c.w;
const contList = k => Object.entries(S.cont || {}).filter(([, c]) => contOk(c) && (!k || k.includes(c.k))).sort((a, b) => b[1].at - a[1].at);
const contAt = t => { const d = new Date(t), k = fmt(d); return k === today() ? `今日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : k === addTo(today(), -1) ? '昨日' : dlabel(k); };
let contAll = false;
function contHTML(k) {
  const l = contList(k); if (!l.length) return ''; const v = contAll ? l : l.slice(0, 3);
  return `<div class="group"><h2>途中のもの</h2><div class="card cont">${v.map(([id, c]) => `<div class="row"><div class="grow"><b>${esc(c.lab)}</b><div class="sub small">${contAt(c.at)}・${c.now}/${c.all}語まで</div><div class="sub small">${esc(c.sub)}</div></div><button class="btn sm pri" data-cont="${id}">つづきから</button><button class="icon-btn plain" data-cdel="${id}" aria-label="${esc(c.lab)}を一覧から消す">${ic('trash-2')}</button></div>`).join('')}${l.length > v.length ? `<div class="row"><button class="btn sm" id="c-all">ほかの${l.length - v.length}件も見る</button></div>` : ''}</div></div>`;
}
function contWire(el) {
  for (const b of el.querySelectorAll('[data-cont]')) b.onclick = () => contGo(b.dataset.cont);
  for (const b of el.querySelectorAll('[data-cdel]')) b.onclick = () => { if (b.dataset.sure) { contDel(b.dataset.cdel); return render(); } b.dataset.sure = '1'; b.classList.add('warn'); b.textContent = '消す'; };
  if ($('c-all')) $('c-all').onclick = () => { contAll = true; render(); };
}
// つづきから始めたときも、前に答えた問題へ戻れるようにする（前の版で残したものは、結果から作る）
function pastOf(c) {
  const R = new Map((Z.results || []).map(r => [r.e.n, r])), again = Z.kind === 'new' || S.set.retry;
  const l = c.pa || (c.res || []).map(([n, v, ok]) => [n, v, !BYN[n] ? 0 : (Z.dir === 'je' ? spellOk(v, BYN[n].w) : correct(v, BYN[n].m)) ? 1 : ok ? 4 : 0]);
  return l.filter(x => BYN[x[0]]).map(([n, v, f]) => ({ e: BYN[n], v, ok: !!(f & 1), again: !!(f & 2), self: !!(f & 4), set: f & 8 ? null : Z.set, dir: Z.dir, r: f & 2 ? null : R.get(n), was: f & 4 ? { i: again ? 1e9 : -1, ans: -1, wr: f & 2 ? -1 : 1e9 } : null }));
}
function contGo(id) {
  const c = S.cont && S.cont[id]; if (!contOk(c)) return toast('単語リストが変わったので、つづきから始められません');
  const E = l => (l || []).map(n => BYN[n]).filter(Boolean), set = E(c.set);
  if (c.k === 'listen') { S.lis = { ...S.lis, ...c.ls }; S.rng.lis = [...c.ab]; save(); return lisStart(set, { id, i: c.i, round: c.rd, lab: c.lab }); }
  const ask = { queue: E(c.q), wrong: E(c.wr), tried: new Set(c.tr || []), ans: c.ans || 0, total: c.tot || set.length, done: false };
  if (c.k === 'see') Z = { kind: 'see', phase: 'see', set, i: Math.min(c.i, set.length - 1), results: [], cid: id };
  else if (c.k === 'test') Z = { kind: 'test', label: c.lab, dir: c.dir, phase: 'ask', set, ...ask, results: (c.res || []).map(r => ({ e: BYN[r[0]], v: r[1], ok: !!r[2] })), cid: id };
  else {
    Z = { kind: 'new', R: { ...c.R, seen: new Set(c.R.seen) }, results: [], dir: 'ej', phase: c.ph, set, i: Math.min(c.i, set.length - 1), ...ask, cid: id }; if (c.own) Z.more = ownMore;
    if (!c.R.inc && set.some(known)) { Z.past = pastOf(c); openSession(); if (!nextSet()) { contDel(id); closeSession(); toast('この範囲は、もう全部覚え始めています'); } return; }   // ほかで先に覚えたセットは飛ばす
  }
  Z.at = null; Z.past = pastOf(c);
  preload((Z.phase === 'ask' ? Z.queue : set.slice(Z.i)).slice(0, 20)); openSession();
  if (Z.phase === 'ask' && !Z.queue.length) return finishAsk();
  draw();
}

// 新しく覚える：範囲を1セットずつ「見る → 答える」、最後まで自動で続ける
function startNew(a, b, inc) {
  const R = { a, b, size: S.set.size || 10, inc, done: 0, no: 0, seen: new Set() };
  R.all = WORDS.filter(e => e.n >= a && e.n <= b && (inc || !known(e))).length;
  if (!R.all) return toast('この範囲の単語はもう全部覚え始めています（「覚え始めた単語も出す」で出せます）');
  Z = { kind: 'new', R, results: [], after: Z && Z.after };
  openSession(); nextSet();
}
function nextSet() {
  const R = Z.R, set = WORDS.filter(e => e.n >= R.a && e.n <= R.b && (R.inc ? !R.seen.has(e.n) : !known(e))).slice(0, R.size);
  if (!set.length) return false;
  for (const e of set) R.seen.add(e.n);
  if (S.set.lorder === 'r') shuffle(set);
  R.no++; Object.assign(Z, { dir: 'ej', phase: 'see', set, i: 0, queue: shuffle(set.slice()), total: set.length, wrong: [], done: false, tried: new Set(), ans: 0, at: null, keep: false, draft: null });
  preload(set); preload(WORDS.filter(e => e.n > set[set.length - 1].n && e.n <= R.b).slice(0, R.size));
  draw(); contSave(); return true;
}
// 見るだけ（苦手の見直し）
function startSee(items) { if (!items.length) return; Z = { kind: 'see', phase: 'see', set: items, i: 0, results: [] }; preload(items.slice(0, 20)); openSession(); draw(); }
// 復習
function startReview(after, max) {   // max：計画なしのとき、古い順にこの数だけ（0は全部）
  let l = dueList(); if (max) l = l.sort((a, b) => (S.prog[a].due < S.prog[b].due ? -1 : S.prog[a].due > S.prog[b].due ? 1 : a - b)).slice(0, max);
  const items = shuffle(l.map(n => BYN[n]));
  if (!items.length) { if (after) after(); return; }
  Z = { kind: 'rev', dir: 'ej', phase: 'ask', set: items, queue: items.slice(), total: items.length, wrong: [], results: [], done: false, after, tried: new Set(), ans: 0 };
  preload(items.slice(0, 20)); openSession(); draw();
}
// テスト
function startTestRange(a, b, order) { let items = WORDS.filter(e => e.n >= a && e.n <= b); if (order === 'r') shuffle(items); startTest(items, `テスト No.${a}〜${b}`, [a, b]); }
function startTest(items, label, ab, dir) {
  if (!items.length) return toast('出題できる単語がありません');
  Z = { kind: 'test', label, ab, dir: (dir || S.set.dir) === 'je' ? 'je' : 'ej', phase: 'ask', set: items, queue: items.slice(), total: items.length, wrong: [], results: [], done: false, tried: new Set(), ans: 0 };
  preload(items.slice(0, 20)); openSession(); draw();
}

function draw() {
  if (!Z) return;
  const c = Z.at != null ? Z.past[Z.at] : null;   // c：「前へ」で見ている、答え終わった問題
  if (!c && Z.phase === 'end') return drawEnd();
  const see = !c && Z.phase === 'see', e = c ? c.e : see ? Z.set[Z.i] : Z.queue[0], back = c ? Z.past.length - 1 - Z.at + (Z.done ? 0 : 1) : 0;
  const R = Z.R;
  let title, pct;
  if (see) { title = `見る ${Z.i + 1} / ${Z.set.length}`; pct = (Z.i + 1) / Z.set.length; }
  else { const left = Z.queue.length, again = !c && Z.tried && Z.tried.has(e.n); title = `${Z.kind === 'rev' ? '復習' : Z.kind === 'test' ? 'テスト' : '思い出す'}　残り ${left}語${again ? '（もう一度）' : ''}`; pct = Z.phase === 'see' ? (Z.i + 1) / Z.set.length : (Z.ans || 0) / ((Z.ans || 0) + left || 1); }
  if (back) title = `前の問題（${back}つ前）`;
  const je = !see && (c || Z).dir === 'je';
  const sub = R ? `No.${R.a}〜${R.b}　${R.done}/${R.all}語済み・${R.no}セット目` : (Z.label || '');
  const steps = Z.kind === 'new' ? `<div class="steps"><span class="${see ? 'on' : ''}">1 見る</span><span>›</span><span class="${see ? '' : 'on'}">2 答える</span></div>` : `<div class="steps"><span class="on">${Z.kind === 'rev' ? '復習' : Z.kind === 'test' ? 'テスト' : '見直し'}</span></div>`;
  sess.innerHTML = `
  <div class="top"><button class="icon-btn" id="z-x" aria-label="やめる">${ic('x')}</button><div class="t">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>${back > 1 ? `<button class="btn sm" id="z-now">${Z.phase === 'end' ? '結果へ' : Z.phase === 'see' ? '今の単語へ' : '今の問題へ'}</button>` : ''}</div>
  <div class="progress"><i style="width:${Math.round(pct * 100)}%"></i></div>
  <div class="stage">
    <div class="fcard" id="z-card">
      ${steps}
      <div class="no">No.${e.n}　${lvChip(e)}</div>
      ${je ? `<div class="word je" id="z-word">${esc(e.m)}</div>` : `<div class="word">${esc(e.w)}</div>`}
      <button class="icon-btn ${je ? 'hide' : ''}" id="z-say" aria-label="発音を聞く">${ic('volume-2')}</button>
      ${see ? `<div class="mean">${esc(e.m)}</div>
        <div class="acts"><button class="btn" id="z-prev" ${canPrev() ? '' : 'disabled'}>${ic('arrow-left')}前へ</button><button class="btn pri" id="z-next">${Z.i === Z.set.length - 1 ? (Z.kind === 'new' ? ic('square-pen') + '答えるへ' : ic('check') + 'おわる') : ic('arrow-right') + '次へ'}</button></div>`
      : `<form id="z-form" autocomplete="off"><input id="z-in" placeholder="${je ? '英単語を入力' : '意味を入力'}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="${je ? '英単語を入力' : '意味を入力'}" ${je ? 'lang="en" inputmode="latin"' : ''}></form>
        <div class="res" id="z-res"></div><div class="ans" id="z-ans"></div>
        <div class="acts hide" id="z-judge"><button class="btn hide" id="z-fix">${ic('circle-check')}正解にする</button>
          <button class="btn hide" id="z-unfix">${ic('x')}やっぱり不正解にする</button>
          <button class="btn bad hide" id="z-add">${ic('bookmark-plus')}苦手に入れる</button></div>
        <div class="acts"><button class="btn" id="z-prev" ${canPrev() ? '' : 'disabled'}>${ic('arrow-left')}前へ</button>
          <button class="btn pri" id="z-check">${ic('check')}答え合わせ</button>
          <button class="btn pri hide" id="z-next">${ic('arrow-right')}次へ</button></div>`}
      <div class="keys">${see ? '<kbd>←</kbd><kbd>→</kbd> 前後　<kbd>Space</kbd> 発音　<kbd>Esc</kbd> やめる' : '<kbd>Enter</kbd> 答え合わせ・次へ　<kbd>←</kbd> 前へ　<kbd>Esc</kbd> やめる'}</div>
    </div>
    <aside class="info" id="z-info"></aside>
  </div>`;
  window.lucideFill && window.lucideFill();
  $('z-x').onclick = quit; $('z-say').onclick = () => say(e.w); $('z-prev').onclick = prev; $('z-next').onclick = next;
  if ($('z-now')) $('z-now').onclick = () => { Z.at = Z.past.length - 1; if (Z.done) draw(); else next(); };
  if (!je || c) autoSay(e.w);
  if (see) {
    showInfo(e);
    swipe($('z-card'));
    $('z-next').focus({ preventScroll: true });
  } else {
    $('z-form').onsubmit = ev => { ev.preventDefault(); check(); };
    $('z-check').onclick = check; $('z-fix').onclick = fix; $('z-unfix').onclick = unfix;
    $('z-add').onclick = () => { const p = Z.past[Z.at]; weakTgl(p.e.w); paintDone(p); $('z-next').focus({ preventScroll: true }); };
    if (c) { paintDone(c); swipe($('z-card')); showInfo(e); return $('z-next').focus({ preventScroll: true }); }
    $('z-info').classList.add('hide');
    const inp = $('z-in'); if (Z.draft && Z.draft.n === e.n) inp.value = Z.draft.v;   // 「前へ」を押す前に打ちかけていた答え
    inp.focus({ preventScroll: true }); try { inp.scrollIntoView({ block: 'center' }); } catch (x) {}
  }
}
function showInfo(e) {
  const box = $('z-info'); if (!box) return; box.classList.remove('hide');
  const v = EX[lc(e.w)];
  const re = new RegExp('\\b(' + e.w.replace(/[^a-z]/gi, '') + '\\w*)', 'gi'), hl = t => esc(t).replace(re, '<mark>$1</mark>');
  if (!v) {
    const paint = o => {
      if (!$('z-info') || box !== $('z-info') || box.dataset.w !== e.w) return;
      const own = exOf(e.w), ex = own ? [own] : o && o.ex, d = o && o.dict;
      box.innerHTML = `<div id="z-et" data-w="${esc(e.w)}"></div><h3>例文</h3>${!o && !ex ? '<p class="sub" style="margin:0">例文を探しています…</p>' : ex && ex.length ? ex.map(x => `<div class="en">${hl(x.en)}<button class="icon-btn plain" data-say="${esc(x.en)}" aria-label="例文を聞く">${ic('volume-2')}</button></div><p class="ja">${esc(x.ja)}</p>`).join('') : `<p class="sub" style="margin:0">${ex ? 'この単語の例文は見つかりませんでした。' : '例文を取得できませんでした（ネットにつながっていないかもしれません）。'}</p>`}
        ${d && d.pos.length ? `<h3>英語の意味</h3>${d.pos.map(p => `<p class="syn"><b>${esc(POS[p.p] || p.p)}</b>：${esc(p.d)}</p>`).join('')}` : ''}
        ${d && d.syn.length ? `<h3>似た単語（英語）</h3><p class="syn">${d.syn.map(x => `<button class="btn sm" data-say="${esc(x)}" style="margin:0 6px 6px 0">${esc(x)}</button>`).join('')}</p>` : ''}
        <p class="sub small" style="margin-top:12px">例文：<a href="https://tatoeba.org" target="_blank" rel="noopener">Tatoeba</a>（CC BY 2.0 FR）　英語の意味：<a href="https://dictionaryapi.dev" target="_blank" rel="noopener">Free Dictionary API</a>（Wiktionary, CC BY-SA）</p>`;
      box.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say));
      paintEtym(e);
    };
    box.dataset.w = e.w; paint(ONLINE[lc(e.w)] || null);
    if (!ONLINE[lc(e.w)]) onlineInfo(e.w).then(paint).catch(() => paint({ ex: null, dict: null }));
    return;
  }
  box.dataset.w = e.w;
  box.innerHTML = `<div id="z-et" data-w="${esc(e.w)}"></div><h3>例文</h3>${(v.ex || []).map(x => `<div class="en">${hl(x.en)}<button class="icon-btn plain" data-say="${esc(x.en)}" aria-label="例文を聞く">${ic('volume-2')}</button></div><p class="ja">${esc(x.ja)}</p>`).join('')}
    ${v.use ? `<h3>使い方</h3><p style="margin:0;font-weight:600">${esc(v.use)}</p>` : ''}
    ${(v.syn || []).length ? `<h3>似た単語との違い</h3>${v.syn.map(x => `<p class="syn"><b>${esc(x.w)}</b>：${esc(x.diff)}</p>`).join('')}` : ''}`;
  box.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say));
  paintEtym(e);
  window.lucideFill && window.lucideFill();
}
// 答え終わった問題は Z.past に順番に残す。Z.at：いま見ている番号（null は、まだ答えていない今の問題）
const canPrev = () => Z.at != null ? Z.at > 0 : Z.phase === 'see' ? Z.i > 0 || !!Z.past.length : !!Z.past.length || (Z.kind === 'new' && !Z.ans);
function prev() {
  if (!Z) return;
  if (Z.at != null) { if (Z.at > 0) { Z.at--; draw(); } return; }
  if (Z.phase === 'see' && Z.i > 0) { Z.i--; draw(); return contSave(); }
  if (Z.phase === 'ask') {
    Z.draft = { n: Z.queue[0].n, v: $('z-in').value };
    if (Z.kind === 'new' && !Z.ans) { Z.phase = 'see'; Z.i = Z.set.length - 1; Z.keep = true; draw(); return contSave(); }   // 1問目の前は「見る」の最後。出る順番は変えない
  }
  if (Z.past.length) { Z.at = Z.past.length - 1; draw(); }
}
function next() {
  if (!Z) return;
  if (Z.at != null) {
    if (Z.at < Z.past.length - 1) { Z.at++; return draw(); }
    Z.at = null; Z.done = false;
    return Z.phase === 'ask' && !Z.queue.length ? finishAsk() : draw();
  }
  if (Z.phase === 'see') {
    if (Z.i < Z.set.length - 1) { Z.i++; draw(); return contSave(); }
    if (Z.kind === 'new') { Z.phase = 'ask'; if (!Z.keep) Z.queue = shuffle(Z.set.slice()); draw(); return contSave(); }
    contDel(Z.cid); return closeSession();
  }
  check();
}
function check() {
  if (!Z || Z.phase !== 'ask') return;
  if (Z.at != null) return next();
  const e = Z.queue[0], v = $('z-in').value, je = Z.dir === 'je';
  const ok = je ? spellOk(v, e.w) : correct(v, e.m);
  const again = Z.tried.has(e.n); Z.tried.add(e.n); Z.ans = (Z.ans || 0) + 1;
  const c = { e, v, ok, again, dir: Z.dir, set: Z.set, prev: S.prog[e.n] ? { ...S.prog[e.n] } : null, wasWeak: isWeak(e.w) };
  Z.done = true; Z.draft = null;
  Z.queue.shift();
  if (!ok && !again) missAdd(e);
  if (!ok && Z.kind !== 'new' && S.set.retry) { Z.queue.push(e); Z.retried = true; }
  if (again) {   // もう一度のときは、記録や予定は変えない
    if (!ok && Z.kind === 'new') Z.queue.push(e);
  } else if (Z.kind === 'rev') {
    const p = S.prog[e.n] || { box: 0, start: today() }, st = p.start || today();
    if (ok) { const b = (p.box || 0) + 1; setProg(e.n, b >= CYC.length ? { ...p, start: st, box: b, due: '', done: true } : { ...p, start: st, box: b, due: nextDue(st, b), done: false }); }
    else { setProg(e.n, { start: today(), box: 0, due: plus(1), done: false }); addWeak(e.w); Z.wrong.push(e); }
  } else if (!ok) { if (Z.kind === 'new') Z.queue.push(e); Z.wrong.push(e); }
  if (!again) Z.results.push(c.r = { e, v, ok });
  Z.past.push(c); Z.at = Z.past.length - 1;
  if (je) say(e.w);
  paintDone(c); swipe($('z-card')); showInfo(e);
  $('z-next').focus({ preventScroll: true });
  contSave();
}
// 答え終わった問題の見た目。答えた直後も、「前へ」で戻ってきたときも、ここで同じ形にする
function paintDone(c) {
  const e = c.e, good = c.ok || c.self, mine = c.set === Z.set, inb = isWeak(e.w), left = Z.phase === 'ask' && mine && Z.queue.includes(e), set = (id, on) => $(id).classList.toggle('hide', !on);
  const note = good ? '' : Z.kind === 'rev' && !c.again ? `（${inb ? '苦手に入れました。' : ''}${left ? '最後にもう一度と、' : ''}明日また出ます）` : left && (c.again || Z.kind !== 'new') ? '（最後にもう一度出ます）' : '';
  $('z-in').value = c.v; $('z-in').disabled = true; if (!c.v) $('z-in').placeholder = '（空欄）';
  $('z-res').textContent = c.self ? '正解（自分で判定）' : c.ok ? '正解' : '不正解'; $('z-res').className = 'res ' + (good ? 'ok' : 'ng');
  $('z-ans').textContent = '正解：' + (c.dir === 'je' ? e.w + '（' + e.m + '）' : e.m) + note;
  $('z-say').classList.remove('hide'); set('z-check', false); set('z-next', true); $('z-prev').disabled = !canPrev();
  set('z-fix', !good && mine); set('z-unfix', !!c.self && mine);
  const add = !c.ok && !c.again && (!c.self || inb); set('z-add', add); set('z-judge', mine ? !c.ok : add);
  $('z-add').classList.toggle('bad', !inb); $('z-add').innerHTML = inb ? ic('bookmark-check') + '苦手から外す' : ic('bookmark-plus') + '苦手に入れる';
  window.lucideFill && window.lucideFill();
}
function fix() {   // 漢字の変換ミスなど、自分で正解と判断したとき（前の問題に戻って押してもよい）
  const c = Z && Z.at != null && Z.past[Z.at]; if (!c || c.ok || c.self || c.set !== Z.set) return;
  const e = c.e, i = Z.phase === 'ask' ? Z.queue.lastIndexOf(e) : -1;
  c.self = true; c.was = { i, ans: Z.ans, wr: c.again ? -1 : Z.wrong.indexOf(e), prog: S.prog[e.n] ? { ...S.prog[e.n] } : null, weak: isWeak(e.w) };   // 「やっぱり不正解にする」で、ここに戻す
  if (i >= 0) Z.queue.splice(i, 1);
  if (!c.again) {
    missAdd(e, -1); Z.wrong = Z.wrong.filter(x => x !== e); if (c.r) c.r.ok = true;
    if (Z.kind === 'rev') {
      const p = c.prev || { box: 0, start: today() }, st = p.start || today(), b = (p.box || 0) + 1;
      setProg(e.n, b >= CYC.length ? { ...p, start: st, box: b, due: '', done: true } : { ...p, start: st, box: b, due: nextDue(st, b), done: false });
      if (!c.wasWeak) delWeak(e.w);
    }
  }
  judged(c);
}
function unfix() {   // 「正解にする」を取り消して、押す前の状態に戻す
  const c = Z && Z.at != null && Z.past[Z.at], w = c && c.was; if (!w || !c.self || c.set !== Z.set) return;
  const e = c.e; c.self = false; c.was = null;
  if (w.i >= 0 && Z.phase === 'ask' && !Z.queue.includes(e)) Z.queue.splice(w.ans === Z.ans ? w.i : Z.queue.length, 0, e);   // そのあと進んでいたら、最後にもう一度出す
  if (!c.again) {
    missAdd(e); if (c.r) c.r.ok = false; if (w.wr >= 0 && !Z.wrong.includes(e)) Z.wrong.splice(w.wr, 0, e);
    if (Z.kind === 'rev') { if (w.prog) S.prog[e.n] = w.prog; else delete S.prog[e.n]; if (w.weak) addWeak(e.w); else delWeak(e.w); save(); }
  }
  judged(c);
}
function judged(c) {
  const L = Z.phase === 'end' && Z.lg && (S.log[Z.lg.d] || []).find(i => i.at === Z.lg.at && i.t === Z.kind);   // 結果が出たあとに直したら、履歴の点数も直す
  if (L) { L.ok = L.c - Z.wrong.length; L.wr = ws(Z.wrong); save(); }
  paintDone(c); $('z-next').focus({ preventScroll: true }); contSave();
}
function finishAsk() {
  if (Z.kind === 'new') {
    const t = today(); for (const e of Z.set) setProg(e.n, { start: t, box: 0, due: plus(1), done: false, nw: t });
    Z.R.done += Z.set.length; const ns = Z.set.map(e => e.n); logAdd({ t: 'new', a: Math.min(...ns), b: Math.max(...ns), c: ns.length });
    if (nextSet()) return;
  } else if (Z.kind === 'rev') revLog();
  else if (Z.kind === 'test') testLog();
  contDel(Z.cid); Z.phase = 'end'; draw();
}
const lgSet = () => { const d = today(), l = S.log[d]; Z.lg = { d, at: l[l.length - 1].at }; };
// 履歴に残す。wr：間違えた単語、ws：番号の範囲ぜんぶではないテスト（苦手テストなど）の単語
const ws = l => l.map(e => lc(e.w));
function revLog() { const c = Z.results.length; if (c) logAdd({ t: 'rev', c, ok: c - Z.wrong.length, wr: ws(Z.wrong) }); if (c) lgSet(); }
function testLog() {
  const ns = nums(Z.set), a = Math.min(...ns), b = Math.max(...ns), part = WORDS.filter(e => e.n >= a && e.n <= b).length !== ns.length;
  logAdd({ t: 'test', a, b, c: Z.total, ok: Z.total - Z.wrong.length, wr: ws(Z.wrong), dir: Z.dir, ord: sorted(ns) ? 's' : 'r', ...(part || !/^テスト No/.test(Z.label || '') ? { lab: Z.label, ws: ws(Z.set) } : {}) }); lgSet();
}
function drawEnd() {
  const k = Z.kind, wrong = k === 'new' ? [] : Z.wrong;
  const big = k === 'new' ? `${Z.R.done}語` : `${Z.total - Z.wrong.length}/${Z.total}`;
  const msg = k === 'new' ? `No.${Z.R.a}〜${Z.R.b} が終わりました。${S.plan.off ? '忘れかけるころに、復習に出ます。' : '明日から復習に出ます。'}` : k === 'rev' ? (!wrong.length ? '全部正解です。' : (wrong.every(e => isWeak(e.w)) ? '間違えた単語は苦手に入れました。' : '間違えた単語は、') + (S.plan.off ? 'あとでまた復習に出ます。' : '明日また出ます。')) : (!wrong.length ? '全部正解です。' : wrong.every(e => isWeak(e.w)) ? '間違えた単語は、全部苦手に入っています。' : '間違えた単語を苦手に入れておきましょう。');
  const more = Z.more && S.plan.off ? Z.more() : null;
  sess.innerHTML = `<div class="done-card">
    <div class="sub">${k === 'new' ? '新しく覚える' : k === 'rev' ? '復習' : esc(Z.label || 'テスト')}</div>
    <div class="big" style="margin:8px 0">${big}</div>
    <p style="font-weight:700">${msg}</p>
    ${wrong.length ? `<table><tbody>${wrong.map((e, i) => `<tr><td style="width:3em" class="sub">${e.n}</td><td><b>${esc(e.w)}</b>${missOf(e) > 1 ? `<span class="miss">×${missOf(e)}</span>` : ''}<div class="sub small">${esc(e.m)}</div><div class="warn small">${esc((Z.results.find(r => r.e === e) || {}).v || '（空欄）')}</div></td><td style="width:1%;white-space:nowrap"><button class="btn sm ${isWeak(e.w) ? '' : 'bad'}" data-w="${i}" aria-label="${esc(e.w)}を苦手${isWeak(e.w) ? 'から外す' : 'に入れる'}">${isWeak(e.w) ? ic('bookmark-check') + '外す' : ic('bookmark-plus') + '入れる'}</button></td></tr>`).join('')}</tbody></table>` : ''}
    <div class="flex" style="justify-content:center;margin-top:18px">
      ${wrong.length && wrong.some(e => !isWeak(e.w)) ? `<button class="btn bad" id="e-all">${ic('bookmark-plus')}全部苦手に入れる</button>` : Z.bulk && wrong.length ? `<button class="btn" id="e-none">${ic('undo-2')}全部入れたのを取り消す</button>` : ''}
      ${Z.after ? `<button class="btn pri" id="e-after">${ic('arrow-right')}今日の新しい単語へ</button>` : ''}
      ${more ? `<button class="btn pri" id="e-more">${ic('play')}${more[0]}</button>` : ''}
      <button class="btn ${Z.after || more ? '' : 'pri'}" id="e-home">${ic('house')}ホームに戻る</button>
      ${Z.past.length ? `<button class="btn" id="e-back">${ic('arrow-left')}前の問題へ</button>` : ''}
    </div></div>`;
  window.lucideFill && window.lucideFill();
  sess.scrollTop = 0; if ($('e-back')) $('e-back').onclick = prev;
  const again = () => { const t = sess.scrollTop; drawEnd(); sess.scrollTop = t; };
  sess.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { weakTgl(wrong[+b.dataset.w].w); again(); });
  if ($('e-all')) $('e-all').onclick = () => { Z.bulk = [...new Set([...(Z.bulk || []), ...wrong.filter(e => addWeak(e.w))])]; again(); };
  if ($('e-none')) $('e-none').onclick = () => { Z.bulk.forEach(e => delWeak(e.w)); Z.bulk = null; again(); };   // まとめて入れた分だけ外す（前から苦手だった単語は残す）
  if ($('e-after')) $('e-after').onclick = () => { const f = Z.after; Z.after = null; f(); };
  if (more) $('e-more').onclick = () => more[1]();
  $('e-home').onclick = () => { closeSession(); go('home'); };
  (more ? $('e-more') : $('e-home')).focus({ preventScroll: true });
}
function quit() {
  if (Z && Z.kind === 'rev' && Z.phase !== 'end') revLog();   // 復習は、途中でやめても答えた分を履歴に残す
  const c = Z && Z.cid && S.cont && S.cont[Z.cid]; closeSession();
  if (c) toast('保存しました。「途中のもの」からつづきができます');
}
function swipe(el) {
  let x0 = null, y0 = 0;
  el.addEventListener('touchstart', ev => { const t = ev.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
  el.addEventListener('touchend', ev => { if (x0 == null) return; const t = ev.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : prev)(); }, { passive: true });
}
addEventListener('keydown', ev => {
  if (!Z || sess.classList.contains('hide')) return;
  const inInput = ev.target && ev.target.id === 'z-in';
  if (Z.kind === 'listen') return;
  if (ev.key === 'Escape') { ev.preventDefault(); return quit(); }
  const btn = ev.target && ev.target.tagName === 'BUTTON';
  if (Z.at != null || Z.phase === 'see') {
    if (ev.key === 'ArrowRight' || (ev.key === 'Enter' && !(Z.at != null && btn))) { ev.preventDefault(); next(); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); prev(); }
    else if (ev.key === ' ' && !(Z.at != null && btn)) { ev.preventDefault(); say((Z.at != null ? Z.past[Z.at].e : Z.set[Z.i]).w); }
  } else if (ev.key === 'ArrowLeft' && Z.phase === 'ask' && !ev.isComposing && !(inInput && ev.target.value)) { ev.preventDefault(); prev(); }
});

// =====================================================================
//  聞く（読み聞かせ）：範囲の単語を、選んだ順番で自動で読み続ける
// =====================================================================
const LP = {   // 読み方。en：英語、ja：日本語、ex：例文、xj：例文の訳、th：考える間
  eje: ['英語 → 日本語 → 英語', ['en', 'ja', 'en']], ej: ['英語 → 日本語', ['en', 'ja']], je: ['日本語 →（考える間）→ 英語', ['ja', 'th', 'en']],
  ejx: ['英語 → 日本語 → 例文', ['en', 'ja', 'ex']], ex: ['英語 → 例文', ['en', 'ex']], ejxx: ['英語 → 日本語 → 例文 → 例文の訳', ['en', 'ja', 'ex', 'xj']],
  jex: ['日本語 →（考える間）→ 英語 → 例文', ['ja', 'th', 'en', 'ex']], xx: ['例文 → 例文の訳', ['ex', 'xj']], e: ['英語だけ', ['en']]
};
const LG = { s: ['短い', 350], m: ['ふつう', 800], l: ['長い', 1800] };
const opt = (o, v) => o.map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${t}</option>`).join('');
const jaVoices = () => { try { return speechSynthesis.getVoices().filter(v => /^ja/i.test(v.lang)); } catch (e) { return []; } };
function jaVoice() { const vs = jaVoices(); return vs.find(v => /Natural|Premium|Enhanced|プレミアム|拡張/i.test(v.name)) || vs.find(v => /O-?Ren|Kyoko|Hattori|Otoya|Nanami|Keita|Google/i.test(v.name)) || vs[0] || null; }
// 意味を読み上げやすい文にする：（with）など英語の注は読まない、［ ］は言いかえとして続けて読む
const jaNote = t => {   // 〔 〕の注。～s → 複数形で、the ～ → ザをつけて
  const x = t.replace(/^(通例|しばしば) */, ''), h = x === t ? '' : t.startsWith('通例') ? '通例、' : 'しばしば、';
  if (!/[A-Za-z]/.test(x)) return t.replace(/[~・]/g, '') + '、';
  if (/^the [A-Z][-~]$/.test(x)) return h + 'ザをつけて、大文字で、'; if (/^the ~(\(s\))?$/.test(x)) return h + 'ザをつけて、'; if (/^[A-Z]~$/.test(x)) return h + '大文字で、'; if (/^a ~$/.test(x)) return h + 'アをつけて、'; if (/^one's ~/.test(x)) return h + "one'sをつけて、"; if (/^the ~[a-z]+$/.test(x)) return h + 'ザをつけた複数形で、'; if (/^~[a-z]+$/.test(x)) return h + '複数形で、';
  return h + x.replace(/~/g, '').replace(/ *\/ */g, '、').replace(/ {2,}/g, ' ').trim() + '、';
};
// ［ ］は言いかえ：「を調査［研究］する」→「を調査する、研究する」
const jaSwap = t => { const base = t.replace(/\[[^\]]*\]/g, ''), out = [base]; t.replace(/\[([^\]]*)\]/g, (m, b, k) => { const rest = t.slice(k + m.length).replace(/\[[^\]]*\]/g, ''); for (const y of b.split('、')) out.push(y.replace(/など$/, '') + rest); }); return out.join('、'); };
const jaRead = m => String(m).normalize('NFKC').replace(/〜/g, '~').replace(/〔([^〕]*)〕/g, (_, t) => '〔' + jaNote(t)).split(';').map(x => x.replace(/\([^)]*[A-Za-z][^)]*\)/g, '').replace(/\[[^\]]*\]/g, b => b.replace(/,/g, '、')).split(',').map(y => { const k = y.lastIndexOf('〔') < 0 ? 0 : y.lastIndexOf('、', y.indexOf('[') < 0 ? y.length : y.indexOf('[')) + 1; return y.slice(0, k) + jaSwap(y.slice(k)); }).join('、').replace(/[()~…「」〔]/g, '').replace(/、{2,}/g, '、').replace(/、+$/, '').trim()).filter(Boolean).join('。');
const lisEx = e => exOf(e.w);
const lisItems = (a, b, tg) => WORDS.filter(e => e.n >= a && e.n <= b && (tg === 'weak' ? isWeak(e.w) : tg === 'yet' ? !learned(e) : true));
function lisForm() {
  const L = S.lis, [a, b] = S.rng.lis;
  return `<div class="group"><h2>聞く（自動で読み上げ）</h2><div class="card pad">
    <div class="lf lf3"><label class="field">はじめ<input id="i-a" type="number" inputmode="numeric" value="${a}"></label><label class="field">おわり<input id="i-b" type="number" inputmode="numeric" value="${b}"></label><label class="field">単語<select id="i-tg">${opt([['all', '全部'], ['weak', '苦手だけ'], ['yet', 'まだ覚えてない']], L.tg)}</select></label></div>
    <label class="field lf1">読み方<select id="i-pat">${opt(Object.entries(LP).map(([k, v]) => [k, v[0]]), L.pat)}</select></label>
    <div class="lf"><label class="field">1語を<select id="i-rep">${opt([[1, '1回'], [2, '2回'], [3, '3回']], L.rep)}</select></label><label class="field">順番<select id="i-ord">${opt([['s', '番号順'], ['r', 'バラバラ']], L.ord)}</select></label><label class="field">間（ま）<select id="i-gap">${opt(Object.entries(LG).map(([k, v]) => [k, v[0]]), L.gap)}</select></label><label class="field">速さ<select id="i-rate">${opt([[0.8, 'ゆっくり'], [1, 'ふつう'], [1.25, '速い'], [1.5, 'もっと速い']], L.rate)}</select></label></div>
    <div class="row" style="padding:14px 0 0;min-height:0"><label for="i-loop">最後まで行ったら、くり返す</label><input type="checkbox" class="switch" id="i-loop" ${L.loop ? 'checked' : ''}></div>
    <p class="sub small" id="i-cnt" style="margin:10px 0"></p><button class="btn pri wide" id="i-go">${ic('play')}聞きはじめる</button></div>
    <div class="foot">英語も日本語も、前もって録音した声で読みます（日本語の声：VOICEVOX:冥鳴ひまり）。流している間は画面が自動で消えません。ロックしたり、ほかのアプリに移ったりすると、止まることがあります。</div></div>`;
}
function lisWire() {
  const read = () => { const [a, b] = readRange('i-a', 'i-b'); S.rng.lis = [a, b]; Object.assign(S.lis, { tg: $('i-tg').value, pat: $('i-pat').value, rep: +$('i-rep').value, ord: $('i-ord').value, gap: $('i-gap').value, rate: +$('i-rate').value, loop: $('i-loop').checked }); return lisItems(a, b, S.lis.tg); };
  const upd = () => {
    const it = read(), P = LP[S.lis.pat][1], g = LG[S.lis.gap][1] / 1000, len = it.reduce((t, e) => t + jaRead(e.m).length, 0) / (it.length || 1), sec = it.length * (S.lis.rep * (P.reduce((t, k) => t + (k === 'th' ? lisThink() / 1000 - g : { en: 1, ja: len / 5.5 + .3, ex: 2.4, xj: 2.8 }[k] / S.lis.rate), 0) + g * P.length) + g / 2), mi = Math.round(sec / 60);
    $('i-cnt').textContent = it.length ? `${it.length}語・約${mi < 1 ? '1分' : mi < 60 ? mi + '分' : Math.floor(mi / 60) + '時間' + (mi % 60 ? mi % 60 + '分' : '')}${S.lis.loop ? '（くり返し）' : ''}` : 'この範囲に、あてはまる単語がありません'; $('i-go').disabled = !it.length;
  };
  for (const id of ['i-a', 'i-b', 'i-tg', 'i-pat', 'i-rep', 'i-ord', 'i-gap', 'i-rate', 'i-loop']) $(id).addEventListener(id === 'i-a' || id === 'i-b' ? 'input' : 'change', () => { upd(); if (id !== 'i-a' && id !== 'i-b') save(); });
  $('i-go').onclick = () => { const it = read(); save(); if (it.length) lisStart(it); };
  upd();
}
const lisThink = () => Math.max(1500, LG[S.lis.gap][1] * 2.5);
let LS = null, lisU = null, lisLock = null;   // LS = { items, i, r, tok, on, pat, round }
const lisWait = (ms, tok) => new Promise(r => setTimeout(r, ms)).then(() => !!LS && LS.tok === tok);
function lisTTS(text, lang) {   // 端末の声。終わりの知らせが来ない端末のために、時間でも進める
  return new Promise(res => {
    if (!canTTS || !text) return res(); let done = false; const end = () => { if (!done) { done = true; clearTimeout(t); res(); } };
    const rt = S.lis.rate || 1, t = setTimeout(end, (text.length * (lang === 'ja' ? 260 : 110) + 3500) / Math.min(1, rt));
    try {
      const u = lisU = new SpeechSynthesisUtterance(text), v = lang === 'ja' ? jaVoice() : (S.set.voice.startsWith('v:') && enVoices().find(x => x.name === S.set.voice.slice(2))) || bestVoice();
      u.lang = lang === 'ja' ? 'ja-JP' : 'en-US'; if (v) { u.voice = v; u.lang = v.lang; } u.rate = Math.max(.5, Math.min(2, rt * (lang === 'ja' ? 1.05 : .9))); u.onend = u.onerror = end; speechSynthesis.speak(u);
    } catch (e) { end(); }
  });
}
function lisRec(url, tok) {   // 録音を最後まで流す。鳴らせなければ false
  return new Promise(res => {
    let done = false; const end = ok => { if (done) return; done = true; clearTimeout(t); player.onended = player.onerror = player.onpause = player.onplaying = null; res(ok); }, t = setTimeout(() => end(true), 20000);
    try {
      player.onended = player.onerror = player.onpause = null; player.pause(); player.src = url; player.playbackRate = player.defaultPlaybackRate = S.lis.rate || 1; player.onended = () => end(true); player.onerror = () => end(false);
      player.onplaying = () => { player.onpause = () => { if (!player.ended && LS && LS.tok === tok && LS.on) { end(true); lisPause(); } }; };   // イヤホンが抜けた、電話が来たなど
      const p = player.play(); if (p && p.catch) p.catch(() => end(false));
    } catch (e) { end(false); }
  });
}
async function lisJa(text, src, tok) {   // 日本語：録音 → なければ端末の声
  if (src && player) { let url = null; try { url = BURL[src] || await Promise.race([getBlob(src), new Promise((_, j) => setTimeout(() => j(new Error('slow')), 5000))]); } catch (e) {} if (!LS || LS.tok !== tok) return; if (url && await lisRec(url, tok)) return; if (!LS || LS.tok !== tok) return; }
  return lisTTS(text, 'ja');
}
async function lisEn(text, tok) {
  if (S.set.voice === 'rec' && player) {
    const src = recSrc(text); let url = null;
    try { if (src) url = BURL[src] || await Promise.race([getBlob(src), new Promise((_, j) => setTimeout(() => j(new Error('slow')), 5000))]); else { const b = await idb.get(hqKey(text)); if (b) url = URL.createObjectURL(b); } } catch (e) {}
    if (!LS || LS.tok !== tok) return; if (url && await lisRec(url, tok)) return; if (!LS || LS.tok !== tok) return;
  }
  return lisTTS(text, 'en');
}
function lisStart(items, c) {   // c：つづきから（items は前の順番のまま）
  ++sayId; stopAudio(); LS = { base: items, items: !c && S.lis.ord === 'r' ? shuffle(items.slice()) : items.slice(), i: c ? Math.min(c.i, items.length - 1) : 0, r: 0, tok: 0, on: false, pat: LP[S.lis.pat], round: c ? c.round || 1 : 1, r0: c ? c.round || 1 : 1 };
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) {}   // iPhone は、押した瞬間に一度使うと、あとから自動で話せる
  Z = { kind: 'listen', phase: 'listen', cid: c && c.id, lab: c ? c.lab : `聞く No.${S.rng.lis[0]}〜${S.rng.lis[1]}${{ weak: '（苦手だけ）', yet: '（まだの単語）' }[S.lis.tg] || ''}` }; openSession(); lisDraw(); lisPlay();
  try { const m = navigator.mediaSession; if (m) for (const [k, f] of [['play', lisPlay], ['pause', lisPause], ['nexttrack', () => lisMove(1)], ['previoustrack', () => lisMove(-1)]]) m.setActionHandler(k, f); } catch (e) {}
}
async function lisWake(on) { try { if (on && navigator.wakeLock && !lisLock) { lisLock = await navigator.wakeLock.request('screen'); lisLock.addEventListener('release', () => { lisLock = null; }); if (!LS || !LS.on) lisWake(false); } else if (!on && lisLock) { const l = lisLock; lisLock = null; await l.release(); } } catch (e) {} }
function lisDraw() {
  const [a, b] = S.rng.lis, e = LS.items[LS.i], P = LS.pat[1], x = P.includes('ex') || P.includes('xj') ? lisEx(e) : null, hid = P[0] === 'ja', wk = isWeak(e.w);
  sess.innerHTML = `<div class="top"><button class="icon-btn" id="z-x" aria-label="やめる">${ic('x')}</button><div class="t">聞く ${LS.i + 1} / ${LS.items.length}${LS.round > 1 ? `（${LS.round}周目）` : ''}<small>No.${a}〜${b}・${esc(LS.pat[0])}</small></div></div>
    <div class="progress"><i style="width:${(LS.i + 1) / LS.items.length * 100}%"></i></div>
    <div class="lis" id="i-card"><div class="lis-h"><span class="no">No.${e.n}</span>${lvChip(e)}<span class="grow"></span><button class="icon-btn plain" id="i-wk" aria-pressed="${wk}" aria-label="${wk ? '苦手から外す' : '苦手に入れる'}">${ic(wk ? 'bookmark-check' : 'bookmark-plus')}</button></div>
      <div class="lw ${hid ? 'wait' : ''}" data-p="en">${esc(e.w)}</div>
      ${P.includes('ja') || P.includes('en') ? `<div class="lm" data-p="ja">${esc(bkMean(e.m))}</div>` : ''}
      ${P.includes('ex') || P.includes('xj') ? `<div class="lx"><p class="le ${hid ? 'wait' : ''}" data-p="ex">${x ? bkHl(e.w, x.en) : '例文を探しています…'}</p><p class="lj" data-p="xj">${x ? esc(x.ja) : ''}</p></div>` : ''}</div>
    <div class="lis-c"><button class="icon-btn" id="i-prev" aria-label="前の単語">${ic('skip-back')}</button><button class="icon-btn big" id="i-pp"></button><button class="icon-btn" id="i-next" aria-label="次の単語">${ic('skip-forward')}</button></div>`;
  $('z-x').onclick = lisClose; $('i-prev').onclick = () => lisMove(-1); $('i-next').onclick = () => lisMove(1); $('i-pp').onclick = () => (LS.on ? lisPause() : lisPlay());
  $('i-wk').onclick = () => { const w = !weakTgl(e.w); $('i-wk').innerHTML = ic(w ? 'bookmark-plus' : 'bookmark-check'); $('i-wk').setAttribute('aria-pressed', !w); };
  let x0 = null, y0 = 0; const c = $('i-card'); c.addEventListener('touchstart', v => { x0 = v.touches[0].clientX; y0 = v.touches[0].clientY; }, { passive: true }); c.addEventListener('touchend', v => { if (x0 == null) return; const dx = v.changedTouches[0].clientX - x0, dy = v.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) lisMove(dx < 0 ? 1 : -1); }, { passive: true });
  contSave(LS.i % 10 !== 0); lisBtn(); try { if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: e.w, artist: bkMean(e.m), album: APP, artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] }); } catch (err) {}
}
function lisBtn() { const b = $('i-pp'); if (!b || !LS) return; b.innerHTML = ic(LS.on ? 'pause' : 'play'); b.setAttribute('aria-label', LS.on ? '止める' : '再生'); try { if (navigator.mediaSession) navigator.mediaSession.playbackState = LS.on ? 'playing' : 'paused'; } catch (e) {} }
const lisMark = p => { for (const el of sess.querySelectorAll('[data-p]')) { const on = el.dataset.p === p; el.classList.toggle('on', on); if (on) el.classList.remove('wait'); } };
async function lisPlay() {
  if (!LS || LS.on) return; const L = LS, tok = ++L.tok, ok = () => LS === L && L.tok === tok, gap = LG[S.lis.gap][1]; L.on = true; lisBtn(); lisWake(true); await Promise.race([Promise.all([hasReady, sxReady, mjReady]), new Promise(r => setTimeout(r, 4000))]); if (!ok()) return;
  while (ok()) {
    const e = L.items[L.i], P = L.pat[1], needX = P.includes('ex') || P.includes('xj');
    for (const n of L.items.slice(L.i, L.i + 4)) {   // 次の音声と例文を先に用意
      const r = recSrc(n.w); if (r) getBlob(r).catch(() => {}); if (P.includes('ja')) mjSrc(n).then(y => y && getBlob(y)).catch(() => {}); if (!needX) continue; const x = lisEx(n); if (x) for (const y of [recSrc(x.en), P.includes('xj') && sentSrc(x.ja)]) if (y) getBlob(y).catch(() => {}); if (!x && navigator.onLine !== false && !ONLINE[lc(n.w)]) onlineInfo(n.w).catch(() => {});
    }
    for (; L.r < S.lis.rep; L.r++) {
      for (let j = 0; j < P.length; j++) {
        const p = P[j]; if (p === 'th') { if (!await lisWait(lisThink() - gap, tok)) return; continue; }
        let x = needX ? lisEx(e) : null;
        if ((p === 'ex' || p === 'xj') && !x) { for (let t = 0; t < 8 && !x && navigator.onLine !== false && !ONLINE[lc(e.w)]; t++) { if (!await lisWait(300, tok)) return; x = lisEx(e); } if (!x) { const q = sess.querySelector('[data-p=ex]'); if (q) q.textContent = 'この単語の例文はありません'; continue; } sess.querySelector('[data-p=ex]').innerHTML = bkHl(e.w, x.en); sess.querySelector('[data-p=xj]').textContent = x.ja; }
        lisMark(p);
        if (p === 'en') await lisEn(e.w, tok); else if (p === 'ex') await lisEn(x.en, tok); else if (p === 'xj') await lisJa(x.ja, sentSrc(x.ja), tok); else { const src = await mjSrc(e).catch(() => null); if (!ok()) return; await lisJa(jaRead(e.m), src, tok); }
        if (!ok()) return; lisMark(''); if (!await lisWait(gap, tok)) return;
      }
    }
    L.r = 0; if (!await lisWait(gap * .5, tok)) return;
    if (L.i < L.items.length - 1) L.i++; else if (S.lis.loop) { L.i = 0; L.round++; if (S.lis.ord === 'r') shuffle(L.items); } else return lisEnd();
    lisDraw();
  }
}
function lisPause() { if (!LS || !LS.on) return; LS.on = false; LS.tok++; if (player) player.onpause = null; stopAudio(); lisMark(''); lisBtn(); lisWake(false); }
function lisMove(d) { if (!LS) return; const on = LS.on, n = LS.items.length; lisPause(); LS.r = 0; LS.i = S.lis.loop ? (LS.i + d + n) % n : Math.max(0, Math.min(n - 1, LS.i + d)); lisDraw(); if (on) setTimeout(() => { if (LS && !LS.on) lisPlay(); }, 120); }
function lisEnd() {
  LS.on = false; LS.tok++; lisWake(false); lisBtn(); const it = LS.base; lisLog(LS.round - LS.r0 + 1); contDel(Z && Z.cid); if (Z) { Z.cid = null; Z.phase = 'end'; }
  sess.innerHTML = `<div class="done-card"><div class="big">${it.length}語</div><p class="sub" style="margin:8px 0 20px">最後まで聞きました</p><div class="flex" style="justify-content:center"><button class="btn pri" id="e-home">ホームに戻る</button><button class="btn" id="i-again">${ic('play')}もう1周聞く</button></div></div>`;
  $('e-home').onclick = () => { lisClose(); go('home'); }; $('i-again').onclick = () => lisStart(it);
}
function lisLog(k) { const ns = nums(LS.base); logAdd({ t: 'lis', a: Math.min(...ns), b: Math.max(...ns), c: ns.length, rd: k, lab: Z && Z.lab, ls: { ...S.lis }, ab: [...S.rng.lis] }); }
function lisClose() { if (LS && Z && Z.phase !== 'end' && LS.round > LS.r0) lisLog(LS.round - LS.r0); contSave(); const kept = Z && Z.cid && S.cont && S.cont[Z.cid]; if (LS) { LS.tok++; LS.on = false; } LS = null; if (player) player.onended = player.onpause = player.onerror = null; lisWake(false); try { const m = navigator.mediaSession; if (m) { m.metadata = null; m.playbackState = 'none'; for (const k of ['play', 'pause', 'nexttrack', 'previoustrack']) m.setActionHandler(k, null); } } catch (e) {} closeSession(); if (kept) toast('保存しました。「途中のもの」からつづきができます'); }
addEventListener('keydown', ev => {
  if (!LS || !Z || Z.kind !== 'listen' || (ev.target.tagName === 'BUTTON' && ev.key === ' ')) return;
  const f = { ' ': () => (LS.on ? lisPause() : lisPlay()), ArrowRight: () => lisMove(1), ArrowLeft: () => lisMove(-1), Escape: lisClose }[ev.key]; if (f && $('i-pp')) { ev.preventDefault(); f(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && LS && LS.on) lisWake(true); });

// =====================================================================
//  新しい版：開いたとき・アプリに戻ったときに確かめて、あれば自動で読み込み直す
// =====================================================================
const VER = String(window.APP_VER || '').startsWith('__') ? '' : window.APP_VER || '';
let upAt = 0, upNew = '';
const verLabel = v => { const m = String(v).match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/); return m ? hm(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) + ' の版' : 'お試し版'; };
async function upCheck(manual) {
  if (!VER || (!manual && Date.now() - upAt < 30000)) return false; upAt = Date.now();
  try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return false; upNew = (await r.json()).v || ''; } catch (e) { return null; }
  if (!upNew || upNew === VER) return false;
  upGo(manual); return true;
}
async function upGo(manual) {   // 学習中・入力中はじゃませず、終わってから
  if (!upNew || upNew === VER) return; const a = document.activeElement;
  if (!manual && (Z || (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value))) return;
  try { if (!manual && sessionStorage.getItem('w1900-up') === upNew) return; sessionStorage.setItem('w1900-up', upNew); } catch (e) { if (!manual) return; }
  await saveKv(); location.reload();
}

// =====================================================================
//  はじめる
// =====================================================================
document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => go(b.dataset.tab));
addEventListener('hashchange', route);
try { speechSynthesis.addEventListener('voiceschanged', () => { if (tab === 'settings' && !Z) renderSettings(); if (tab === 'learn' && learnSeg === 'lis' && !Z && document.activeElement === document.body) render(); }); } catch (e) {}
// 日付が変わったら表示を更新
let lastDay = today();
setInterval(() => { if (today() !== lastDay) { lastDay = today(); if (!Z) render(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && today() !== lastDay) { lastDay = today(); if (!Z) render(); } });
if (S.set.offg) setTimeout(async () => { for (const g of 'ab') if (S.set.offg[g]) await offRun(g, true); }, 3000);   // 前に「保存」を押していたら、増えた分もあとから静かに保存
route();
startKv();
for (const ev of ['pagehide', 'visibilitychange']) addEventListener(ev, () => { if (ev === 'pagehide' || document.hidden) { saveKv(); if (syFirst) syncNow(); } else { upCheck(); if (SY && kvOn && Date.now() - (SY.at || 0) > 20000) syncNow(); } });
addEventListener('online', () => { if (SY && kvOn) syncNow(); });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
upCheck();
})();
