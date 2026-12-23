// 中職熱血棒球 — 連線對戰（Firebase Realtime Database REST + 串流，不需要 SDK）
(function (root) {
'use strict';
function baseUrl() {
  let u = '';
  try { u = new URLSearchParams(location.search).get('db') || ''; } catch (e) { /* ignore */ }
  return (u || root.CPBL_DB_URL || '').replace(/\/+$/, '');
}
const Net = {
  available: () => !!baseUrl() && typeof EventSource !== 'undefined',
  room: null, me: null, es: null, onMsg: null, onStatus: null,
  seen: new Set(), cseq: 0, pend: {}, rtt: 0.35, hb: null, lastOpp: 0, oppSeen: false, closed: true, meta: null,

  async req(method, path, body) {
    const r = await fetch(`${baseUrl()}/cpbl/${path}.json`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? undefined : { 'Content-Type': 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  },
  // 建立房間：回傳 4 位數房號
  async create(meta) {
    for (let i = 0; i < 10; i++) {
      const code = String(1000 + Math.floor(Math.random() * 9000));
      const ex = await this.req('GET', code + '/meta');
      if (ex && typeof ex.t === 'number' && Date.now() - ex.t < 2 * 3600e3) continue;
      if (ex) { try { await this.req('DELETE', code); } catch (e) { continue; } }
      await this.req('PUT', code + '/meta', Object.assign({}, meta, { t: { '.sv': 'timestamp' } }));
      this.open(code, 'h');
      return code;
    }
    throw new Error('找不到空房間');
  },
  async peek(code) { return this.req('GET', code + '/meta'); },
  async join(code) { const m = await this.peek(code); if (!m) throw new Error('沒有這個房間'); this.open(code, 'g'); return m; },
  open(code, me) {
    this.close();
    this.room = code; this.me = me; this.closed = false; this.seen = new Set(); this.pend = {}; this.lastOpp = Date.now(); this.oppSeen = false;
    const es = new EventSource(`${baseUrl()}/cpbl/${code}.json`);
    this.es = es;
    const handle = (e, patch) => {
      let j; try { j = JSON.parse(e.data); } catch (er) { return; }
      if (!j) return;
      if (patch) { for (const k in j.data) this.ingest((j.path === '/' ? '' : j.path) + '/' + k, j.data[k]); }
      else this.ingest(j.path, j.data);
    };
    es.addEventListener('put', e => handle(e, false));
    es.addEventListener('patch', e => handle(e, true));
    es.onerror = () => { this.onStatus && this.onStatus('error'); };
    es.onopen = () => { this.onStatus && this.onStatus('open'); };
    this.hb = setInterval(() => this.beat(), 4000);
    this.beat();
  },
  beat() { if (this.closed) return; this.req('PUT', `${this.room}/hb/${this.me}`, { '.sv': 'timestamp' }).catch(() => {}); },
  ingest(path, data) {
    if (path === '/' || path === '') {
      if (!data) return;
      if (data.meta) this.meta = data.meta;
      if (data.hb) for (const w in data.hb) this.ingest('/hb/' + w, data.hb[w]);
      if (data.m) Object.keys(data.m).sort().forEach(id => this.msg(id, data.m[id]));
      return;
    }
    const p = path.split('/').filter(Boolean);
    if (p[0] === 'm') {
      if (p.length === 1) { if (data) Object.keys(data).sort().forEach(id => this.msg(id, data[id])); }
      else if (p.length === 2) this.msg(p[1], data);
    } else if (p[0] === 'hb') {
      if (p.length === 1) { if (data) for (const w in data) this.ingest('/hb/' + w, data[w]); }
      else if (p[1] !== this.me && data) { this.lastOpp = Date.now(); this.oppSeen = true; }
    } else if (p[0] === 'meta') this.meta = data;
  },
  msg(id, m) {
    if (!m || this.seen.has(id)) return;
    this.seen.add(id);
    if (m.f === this.me) {
      const t0 = this.pend[m.c];
      if (t0) { const r = (performance.now() - t0) / 1000; this.rtt = this.rtt * 0.7 + Math.min(r, 3) * 0.3; delete this.pend[m.c]; }
      return;
    }
    this.lastOpp = Date.now(); this.oppSeen = true;
    let d = null; try { d = JSON.parse(m.d); } catch (e) { return; }
    this.onMsg && this.onMsg(m.k, d);
  },
  send(k, d) {
    if (this.closed) return;
    const c = ++this.cseq;
    this.pend[c] = performance.now();
    const body = { f: this.me, k, c, d: JSON.stringify(d) };
    const tryPost = n => this.req('POST', `${this.room}/m`, body).catch(() => { if (n > 0 && !this.closed) setTimeout(() => tryPost(n - 1), 600); });
    tryPost(4);
  },
  // 投手端要多等的時間（讓打者端的結果先傳回來）
  lag() { return Math.min(1.2, Math.max(0.25, this.rtt * 2 + 0.1)); },
  oppGone() { return !this.closed && Date.now() - this.lastOpp > 20000; },
  close() {
    this.closed = true;
    if (this.es) { this.es.close(); this.es = null; }
    if (this.hb) { clearInterval(this.hb); this.hb = null; }
  },
  async destroy() { const r = this.room; this.close(); if (r) { try { await this.req('DELETE', r); } catch (e) { /* ignore */ } } },
};
root.Net = Net;
})(typeof window !== 'undefined' ? window : globalThis);
