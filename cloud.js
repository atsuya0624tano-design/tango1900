// =====================================================================
//  ID でデータを預ける・取り出す
//  ・ID から「置き場所の名前」と「暗号の鍵」を作り、端末の中で暗号化してから預けます。
//    預け先（MantleDB https://mantledb.sh 無料・登録なし）には、暗号になった文字だけが届きます。
//  ・ID を知っていれば、どの端末からでも取り出せます。ID をなくすと、だれにも（作った人にも）戻せません。
// =====================================================================
window.CLOUD = (() => {
  const BASE = 'https://mantledb.sh/v2/', AB = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', LEN = 16, PART = 45000;   // 1つ64KBまでなので分けて置く
  const te = new TextEncoder(), td = new TextDecoder();
  const norm = s => String(s || '').normalize('NFKC').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  const valid = s => { const x = norm(s); return x.length === LEN && [...x].every(c => AB.includes(c)); };
  const show = s => (norm(s).match(/.{1,4}/g) || []).join('-');
  const newId = () => show([...crypto.getRandomValues(new Uint8Array(LEN))].map(b => AB[b & 31]).join(''));
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const pipe = async (u, S) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(S)).arrayBuffer());
  const err = (code, msg) => Object.assign(new Error(msg || code), { code });
  const cache = {};
  async function open(id) {
    const n = norm(id); if (!valid(n)) throw err('bad-id'); if (cache[n]) return cache[n];
    if (!(window.crypto && crypto.subtle)) throw err('no-crypto');
    const k0 = await crypto.subtle.importKey('raw', te.encode(n), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('tango1900-sync-v1'), iterations: 200000 }, k0, 384));
    const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const url = BASE + 't19-' + [...bits.slice(32)].map(x => x.toString(16).padStart(2, '0')).join('') + '/';
    const req = async (path, opt = {}) => {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000); let r;
      try { r = await fetch(url + path, { cache: 'no-store', ...opt, signal: ac.signal }); } catch (e) { throw err('offline'); } finally { clearTimeout(tm); }
      if (r.status === 404) return null;
      if (!r.ok) throw err(r.status === 429 ? 'busy' : 'server', String(r.status));
      return r.json();
    };
    const post = (path, o) => req(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
    const seal = async o => {
      let u = te.encode(JSON.stringify(o)), z = 0; if (window.CompressionStream) { u = await pipe(u, new CompressionStream('gzip')); z = 1; }
      const p = new Uint8Array(u.length + 1); p[0] = z; p.set(u, 1);
      const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, p));
      const all = new Uint8Array(12 + c.length); all.set(iv); all.set(c, 12); return b64(all);
    };
    const unseal = async s => {
      const a = un64(s), p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: a.subarray(0, 12) }, key, a.subarray(12)));
      let u = p.subarray(1); if (p[0] === 1) { if (!window.DecompressionStream) throw err('old-browser'); u = await pipe(u, new DecompressionStream('gzip')); }
      return JSON.parse(td.decode(u));
    };
    const h = {
      id: show(n),
      head: () => req('head'),                          // { v, s:{g,n}, w:{g,n} }　g：版の印、n：分けた数
      setHead: o => post('head', o),
      async put(kind, o, old) {   // old：前に置いた物の目印（余ったかけらを消す）
        const s = await seal(o), g = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), n = Math.ceil(s.length / PART);
        for (let i = 0; i < n; i++) await post(kind + i, { g, d: s.slice(i * PART, (i + 1) * PART) });
        for (let i = n; i < ((old || {}).n || 0); i++) await req(kind + i, { method: 'DELETE' });
        return { g, n };
      },
      async get(kind, m) {
        let s = ''; for (let i = 0; i < m.n; i++) { const r = await req(kind + i); if (!r || r.g !== m.g) throw err('changed'); s += r.d; }   // 途中で書き直されたら、次にやり直す
        return unseal(s);
      },
      async wipe() { const o = await req('head'); if (!o) return; for (const k of ['s', 'w']) for (let i = 0; i < ((o[k] || {}).n || 0); i++) await req(k + i, { method: 'DELETE' }); await req('head', { method: 'DELETE' }); }
    };
    return (cache[n] = h);
  }
  return { newId, valid, show, open };
})();
