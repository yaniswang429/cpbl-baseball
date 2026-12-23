// 中職熱血棒球 — 畫面、操作、音效、選單、連線流程
(function () {
'use strict';
const C = window.Core, Net = window.Net;
const { TEAMS, ROSTERS, PITCHES, DIFF, BASE, FPOS, FIELDERS, ZONE, clamp, lerp } = C;
const W = 960, H = 540, DEG = Math.PI / 180;
const FONT = '"Microsoft JhengHei","PingFang TC","Noto Sans TC","Heiti TC",sans-serif';
const cv = document.getElementById('c'), mainCtx = cv.getContext('2d');
let ctx = mainCtx;
let pxScale = 1;
function fit() {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  cv.width = Math.max(320, Math.round(r.width * dpr)); cv.height = Math.max(180, Math.round(r.height * dpr));
  pxScale = cv.width / W;
  bgCache = {};
}
let bgCache = {};
window.addEventListener('resize', () => setTimeout(fit, 50));

// ───────────────────────── 小工具 ─────────────────────────
const F = (size, w) => `${w || 900} ${size}px ${FONT}`;
function txt(s, x, y, size, color, align, opt) {
  opt = opt || {};
  ctx.font = F(size, opt.w); ctx.textAlign = align || 'center'; ctx.textBaseline = opt.base || 'middle';
  if (opt.stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = opt.stroke; ctx.strokeStyle = opt.sc || 'rgba(0,0,0,.75)'; ctx.strokeText(s, x, y); }
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}
function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function shade(hex, k) { // k<0 變暗，k>0 變亮
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = n >> 8 & 255, b = n & 255;
  if (k < 0) { r *= 1 + k; g *= 1 + k; b *= 1 + k; } else { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; }
const ease = t => t * t * (3 - 2 * t);
const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

// ───────────────────────── 3D 攝影機 ─────────────────────────
function makeCam(eye, tgt, Fl, cx, cy) {
  let f = { x: tgt.x - eye.x, y: tgt.y - eye.y, z: tgt.z - eye.z }; const fl = Math.hypot(f.x, f.y, f.z); f = { x: f.x / fl, y: f.y / fl, z: f.z / fl };
  let r = { x: f.z, y: 0, z: -f.x }; const rl = Math.hypot(r.x, r.z) || 1; r = { x: r.x / rl, y: 0, z: r.z / rl };
  const u = { x: f.y * r.z - f.z * r.y, y: f.z * r.x - f.x * r.z, z: f.x * r.y - f.y * r.x };
  return { e: eye, f, r, u, F: Fl, cx, cy };
}
function pj(c, x, y, z) {
  const dx = x - c.e.x, dy = y - c.e.y, dz = z - c.e.z;
  const cz = dx * c.f.x + dy * c.f.y + dz * c.f.z;
  if (cz < 0.4) return null;
  const s = c.F / cz;
  return { x: c.cx + (dx * c.r.x + dy * c.r.y + dz * c.r.z) * s, y: c.cy - (dx * c.u.x + dy * c.u.y + dz * c.u.z) * s, s, cz };
}
// 多邊形：先在攝影機空間對近平面裁切，避免有頂點在鏡頭後方時整塊消失
const NEAR = 0.5;
function poly(c, pts, fill, stroke, lw) {
  const cs = pts.map(q => { const dx = q[0] - c.e.x, dy = q[1] - c.e.y, dz = q[2] - c.e.z; return [dx * c.r.x + dy * c.r.y + dz * c.r.z, dx * c.u.x + dy * c.u.y + dz * c.u.z, dx * c.f.x + dy * c.f.y + dz * c.f.z]; });
  let out = cs;
  if (cs.some(q => q[2] < NEAR)) {
    out = [];
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i], b = cs[(i + 1) % cs.length], ain = a[2] >= NEAR, bin = b[2] >= NEAR;
      if (ain) out.push(a);
      if (ain !== bin) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]); }
    }
    if (out.length < 3) return false;
  }
  ctx.beginPath();
  for (let i = 0; i < out.length; i++) { const q = out[i], s = c.F / q[2], x = c.cx + q[0] * s, y = c.cy - q[1] * s; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  return true;
}
const BAT_CAM = makeCam({ x: 0, y: 1.2, z: -6 }, { x: 0, y: 1.2, z: 10 }, 1680, 480, 190);
const zoneS = 1680 / 6;
const zx = x => 480 + x * zoneS, zy = y => 190 + (1.2 - y) * zoneS;
const fromZone = (sx, sy) => ({ x: (sx - 480) / zoneS, y: 1.2 - (sy - 190) / zoneS });
function fieldCam(tx, tz, orbit, back, up) {
  back = back || 92; up = up || 50;
  const a = orbit || 0;
  const eye = { x: tx + Math.sin(a) * -back, y: up, z: tz - Math.cos(a) * back };
  return makeCam(eye, { x: tx, y: 0, z: tz }, 560, 480, 285);
}

// ───────────────────────── 球場 ─────────────────────────
const fenceR = C.fenceR;
const standIn = phi => { const a = Math.abs(phi); return a <= 45 ? fenceR(phi) + 2 : lerp(fenceR(45) + 2, 30, Math.min(1, (a - 45) / 50)); };
const STAND_D = 26, STAND_UP = 9;
const dirv = phi => ({ x: Math.sin(phi * DEG), z: Math.cos(phi * DEG) });
function standPt(phi, k) { const d = dirv(phi), r = standIn(phi) + k * STAND_D; return [d.x * r, 3.5 + k * STAND_UP, d.z * r]; }
const ADS = [['熱血棒球', '#c81e2b'], ['CPBL', '#0b3c8c'], ['全壘打！', '#f5b30a'], ['台灣尚勇', '#0f5f50'], ['加油加油', '#8e1b3e'], ['好球帶', '#1d1d1d'], ['夜間賽', '#f26a1b']];
// 觀眾（場景視角用的稀疏格點）
const CROWD = [];
for (let phi = -94; phi <= 94; phi += 1.25) for (let k = 0.04; k < 0.98; k += 0.075) CROWD.push({ phi: phi + (hash(phi * 7 + k) - 0.5) * 0.8, k, h: hash(phi * 13.7 + k * 91) });

function crowdColor(h, homeT, awayT) {
  if (h < 0.42) return homeT.c1; if (h < 0.6) return awayT.c1; if (h < 0.72) return '#f4f4f4'; if (h < 0.8) return homeT.c2;
  return ['#3a4256', '#5b4a3a', '#2a3a5a', '#6a6a7a'][Math.floor(h * 40) % 4];
}

function drawSky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#040a1c'); g.addColorStop(0.45, '#0c1d42'); g.addColorStop(1, '#17325f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { const x = hash(i) * W, y = hash(i + 50) * 160, a = 0.25 + 0.35 * Math.sin((t || 0) * 1.3 + i); ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`; ctx.fillRect(x, y, 1.4, 1.4); }
}

// 畫整座球場（兩種攝影機共用）
function drawStadium(c, homeT, awayT, opt) {
  opt = opt || {};
  const t = opt.t || 0;
  // 地面
  const zn = c === BAT_CAM ? -5.4 : -60;
  poly(c, [[-260, 0, zn], [260, 0, zn], [260, 0, 260], [-260, 0, 260]], '#1f5a2c');
  // 界外草地紋
  // 公平區草地（條紋）
  ctx.save();
  ctx.beginPath();
  const fan = [[0, 0, 0]];
  for (let p = -45; p <= 45; p += 3) { const d = dirv(p), r = fenceR(p); fan.push([d.x * r, 0, d.z * r]); }
  let ok = true;
  fan.forEach((q, i) => { const p = pj(c, q[0], q[1], q[2]); if (!p) { ok = false; return; } if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
  if (ok) {
    ctx.closePath(); ctx.clip();
    for (let z = -6, i = 0; z < 130; z += 6, i++) poly(c, [[-140, 0, z], [140, 0, z], [140, 0, z + 6], [-140, 0, z + 6]], i % 2 ? '#3aa64a' : '#33963f');
    // 斜向格紋
    ctx.globalAlpha = 0.18;
    for (let x = -140, i = 0; x < 140; x += 8, i++) if (i % 2) poly(c, [[x, 0, 0], [x + 8, 0, 0], [x + 8, 0, 130], [x, 0, 130]], '#1a5d27');
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // 警戒區
  const track = [];
  for (let p = -45; p <= 45; p += 3) { const d = dirv(p), r = fenceR(p); track.push([d.x * r, 0, d.z * r]); }
  for (let p = 45; p >= -45; p -= 3) { const d = dirv(p), r = fenceR(p) - 4.5; track.push([d.x * r, 0, d.z * r]); }
  poly(c, track, '#9a6a3e');
  // 內野紅土
  const dirt = [[0, 0, -1]];
  dirt.push([27.5, 0, 27.5]);
  for (let a = 71.7; a >= -71.7; a -= 6) dirt.push([Math.sin(a * DEG) * 29, 0, 18.4 + Math.cos(a * DEG) * 29]);
  dirt.push([-27.5, 0, 27.5]);
  poly(c, dirt, '#b97a4a');
  // 內野草地
  poly(c, [[0, 0, 3.2], [16.4, 0, 19.4], [0, 0, 35.6], [-16.4, 0, 19.4]], '#2e8a3c');
  poly(c, [[0, 0, 3.2], [16.4, 0, 19.4], [0, 0, 35.6], [-16.4, 0, 19.4]], null, 'rgba(0,0,0,.08)', 1);
  // 本壘區、投手丘
  const circ = (cx, cz, r, y, fill, n) => { const pts = []; n = n || 28; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]); } poly(c, pts, fill); };
  circ(0, 0, 4, 0, '#b97a4a', 36);
  circ(0, 18.44, 2.74, 0.02, '#c58856', 28);
  circ(0, 18.44, 1.3, 0.2, '#cf9564', 20);
  poly(c, [[-0.3, 0.26, 18.36], [0.3, 0.26, 18.36], [0.3, 0.26, 18.52], [-0.3, 0.26, 18.52]], '#f2f2f2');
  // 界線
  ctx.lineCap = 'round';
  for (const sgn of [-1, 1]) {
    const r = fenceR(45);
    const a = pj(c, 0, 0, 0.3), b = pj(c, sgn * r * 0.7071, 0, r * 0.7071);
    if (a && b) { ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1, (a.s + b.s) * 0.045); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    // 打擊區
    poly(c, [[sgn * 0.15, 0, -0.9], [sgn * 1.37, 0, -0.9], [sgn * 1.37, 0, 0.9], [sgn * 0.15, 0, 0.9]], null, 'rgba(255,255,255,.75)', Math.max(1, zoneS * 0.012 * (c === BAT_CAM ? 1 : 0.1)));
  }
  // 本壘板
  poly(c, [[-0.216, 0.01, 0.216], [0.216, 0.01, 0.216], [0.216, 0.01, 0], [0, 0.01, -0.216], [-0.216, 0.01, 0]], '#f7f7f7', 'rgba(0,0,0,.25)', 1);
  // 壘包
  for (let b = 1; b <= 3; b++) { const B = BASE[b], q = 0.45; const p = pj(c, B.x, 0, B.z); if (!p) continue; const s = Math.max(3, q * p.s); ctx.fillStyle = '#ffffff'; ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, 0.55); ctx.rotate(Math.PI / 4); ctx.fillRect(-s / 2, -s / 2, s, s); ctx.restore(); }
  // 全壘打牆
  for (let p = -45, i = 0; p < 45; p += 3, i++) {
    const d0 = dirv(p), d1 = dirv(p + 3), r0 = fenceR(p), r1 = fenceR(p + 3);
    const ad = ADS[(i >> 1) % ADS.length];
    const col = i % 4 < 2 ? ad[1] : '#0d4a2c';
    poly(c, [[d0.x * r0, 0, d0.z * r0], [d1.x * r1, 0, d1.z * r1], [d1.x * r1, 3.2, d1.z * r1], [d0.x * r0, 3.2, d0.z * r0]], col);
    poly(c, [[d0.x * r0, 3.0, d0.z * r0], [d1.x * r1, 3.0, d1.z * r1], [d1.x * r1, 3.35, d1.z * r1], [d0.x * r0, 3.35, d0.z * r0]], '#f2c230');
    if (i % 4 === 0) {
      const pm = p + 3, dm = dirv(pm), rm = fenceR(pm), q = pj(c, dm.x * rm, 1.6, dm.z * rm);
      if (q && q.s * 1.7 > 5) txt(ad[0], q.x, q.y, Math.min(40, q.s * 1.7), '#fff', 'center', { w: 900 });
    }
  }
  // 全壘打標竿
  for (const sgn of [-1, 1]) { const r = fenceR(45), a = pj(c, sgn * r * 0.7071, 0, r * 0.7071), b = pj(c, sgn * r * 0.7071, 16, r * 0.7071); if (a && b) { ctx.strokeStyle = '#ffd21f'; ctx.lineWidth = Math.max(1.5, a.s * 0.25); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } }
  // 看台（由遠到近）
  const segs = [];
  for (let p = -95; p < 95; p += 2.5) segs.push(p);
  segs.sort((a, b) => Math.abs(a) - Math.abs(b));
  const camFar = c.e.z < 0;
  for (const p of camFar ? segs : segs) {
    const a0 = standPt(p, 0), a1 = standPt(p + 2.5, 0), b0 = standPt(p, 1), b1 = standPt(p + 2.5, 1);
    const g0 = [a0[0], 0, a0[2]], g1 = [a1[0], 0, a1[2]];
    poly(c, [g0, g1, a1, a0], '#151b28');
    poly(c, [a0, a1, b1, b0], Math.abs(p) <= 45 ? '#1d2638' : '#1a2233');
    // 屋頂
    const r0 = [b0[0] * 1.0, b0[1] + 2.5, b0[2]], r1 = [b1[0], b1[1] + 2.5, b1[2]];
    poly(c, [b0, b1, r1, r0], '#0e1422');
  }
  if (!opt.noCrowd) {
    for (const q of CROWD) {
      if (c === BAT_CAM && Math.abs(q.phi) > 22) continue;
      const w = standPt(q.phi, q.k); const p = pj(c, w[0], w[1] + 0.5, w[2]); if (!p) continue;
      const sz = clamp(p.s * 0.55, 1, 7);
      const bob = opt.cheer ? Math.abs(Math.sin(t * 9 + q.h * 30)) * sz * 0.8 : 0;
      ctx.fillStyle = crowdColor(q.h, homeT, awayT);
      ctx.fillRect(p.x - sz / 2, p.y - sz - bob, sz, sz * 1.2);
    }
  }
  // 頂棚燈
  for (let p = -92; p <= 92; p += 6) {
    const w = standPt(p, 1), q = pj(c, w[0], w[1] + 2.6, w[2]); if (!q) continue;
    const r = clamp(q.s * 2.2, 3, 26);
    const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * 3);
    g.addColorStop(0, 'rgba(255,250,225,.9)'); g.addColorStop(0.25, 'rgba(255,240,190,.35)'); g.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = g; ctx.fillRect(q.x - r * 3, q.y - r * 3, r * 6, r * 6);
    ctx.fillStyle = '#fffbe8'; ctx.fillRect(q.x - r * 0.5, q.y - r * 0.18, r, r * 0.36);
  }
  // 照明塔
  if (!opt.noTowers) for (const p of [-68, -30, 30, 68]) {
    const w = standPt(p, 1), base = pj(c, w[0] * 1.03, w[1], w[2] * 1.03), top = pj(c, w[0] * 1.03, 40, w[2] * 1.03);
    if (!base || !top) continue;
    ctx.strokeStyle = '#2a3247'; ctx.lineWidth = Math.max(1.5, base.s * 0.8); ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    const bw = top.s * 9, bh = top.s * 5;
    const g = ctx.createRadialGradient(top.x, top.y, 0, top.x, top.y, bw * 2.2);
    g.addColorStop(0, 'rgba(255,252,230,.75)'); g.addColorStop(0.3, 'rgba(255,245,200,.25)'); g.addColorStop(1, 'rgba(255,245,200,0)');
    ctx.fillStyle = g; ctx.fillRect(top.x - bw * 2.2, top.y - bw * 2.2, bw * 4.4, bw * 4.4);
    ctx.fillStyle = '#39415a'; ctx.fillRect(top.x - bw / 2, top.y - bh / 2, bw, bh);
    ctx.fillStyle = '#fffdf0';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) ctx.fillRect(top.x - bw / 2 + (i + 0.2) * bw / 4, top.y - bh / 2 + (j + 0.2) * bh / 3, bw / 4 * 0.6, bh / 3 * 0.6);
  }
}

// 打擊視角背景：靜態部分先畫好存起來
function batBackground(homeT, awayT) {
  const key = 'bat' + homeT.id + awayT.id + cv.width;
  if (bgCache[key]) return bgCache[key];
  const off = document.createElement('canvas'); off.width = cv.width; off.height = cv.height;
  const save = ctx;
  const octx = off.getContext('2d');
  octx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
  swapCtx(octx);
  drawSky(0);
  drawStadium(BAT_CAM, homeT, awayT, { noCrowd: true, noTowers: true });
  // 密集觀眾（只在看得到的中間區）
  for (let k = 0.03; k < 0.97; k += 0.045) {
    for (let p = -21; p <= 21; p += 0.27) {
      if (Math.abs(p) < 6.2) continue; // 中外野打者視線區不坐人
      const h = hash(p * 31.7 + k * 517);
      const w = standPt(p + (h - 0.5) * 0.2, k), q = pj(BAT_CAM, w[0], w[1] + 0.25, w[2]); if (!q) continue;
      const s = q.s;
      if (h > 0.93) continue;
      ctx.fillStyle = crowdColor(h, homeT, awayT);
      ctx.fillRect(q.x - s * 0.22, q.y - s * 0.55, s * 0.44, s * 0.55);
      ctx.fillStyle = h > 0.5 ? '#e8bd96' : '#d3a27a';
      ctx.beginPath(); ctx.arc(q.x, q.y - s * 0.7, s * 0.14, 0, Math.PI * 2); ctx.fill();
    }
  }
  // 中外野打者視線區（真實球場在投手正後方留一片深色背景，讓打者看清楚白球）
  const eye = [];
  for (let p = -6; p <= 6; p += 1) eye.push(standPt(p, 0));
  for (let p = 6; p >= -6; p -= 1) eye.push(standPt(p, 1));
  poly(BAT_CAM, eye, '#0c2318');
  for (let p = -6; p < 6; p += 2) poly(BAT_CAM, [standPt(p, 0), standPt(p + 1, 0), standPt(p + 1, 1), standPt(p, 1)], 'rgba(255,255,255,.025)');
  { const l = standPt(-6, 0), r = standPt(6, 0), L = pj(BAT_CAM, l[0], l[1], l[2]), Rr = pj(BAT_CAM, r[0], r[1], r[2]); if (L && Rr) { ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L.x, L.y); ctx.lineTo(Rr.x, Rr.y); ctx.stroke(); } }
  // 霧光
  const g = ctx.createLinearGradient(0, 120, 0, 215);
  g.addColorStop(0, 'rgba(180,200,255,0)'); g.addColorStop(1, 'rgba(180,200,255,.08)');
  ctx.fillStyle = g; ctx.fillRect(0, 120, W, 95);
  swapCtx(save);
  bgCache[key] = off;
  return off;
}
function swapCtx(c) { ctx = c; }

// ───────────────────────── 人物 ─────────────────────────
function uniform(team, home) {
  return home
    ? { jersey: '#f4f4f2', trim: team.c1, pants: '#f0f0ee', cap: team.c1, sock: team.c1, num: team.c1, helmet: team.c1 }
    : { jersey: team.c1, trim: team.c2 === '#151515' ? '#ffffff' : team.c2, pants: '#d9dbe0', cap: team.c1, sock: shade(team.c1, -0.3), num: team.c2 === '#F2F2F2' || team.c2 === '#151515' ? '#ffffff' : team.c2, helmet: team.c1 };
}
function limb(a, b, w, col) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#161b30'; ctx.lineWidth = w + Math.max(2.5, w * 0.34); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
}
// 投手（正面）關鍵影格：t 以出手為 0 秒
const PK = [
  { t: -0.78, hip: [0, 0.98], neck: [0, 1.5], head: [0, 1.7], sA: [-0.2, 1.47], sB: [0.2, 1.47], eA: [-0.24, 1.22], hA: [-0.05, 1.26], eB: [0.22, 1.22], hB: [0.03, 1.28], kA: [-0.12, 0.5], fA: [-0.17, 0.02], kB: [0.12, 0.5], fB: [0.17, 0.02] },
  { t: -0.48, hip: [0.02, 1.0], neck: [-0.02, 1.53], head: [-0.03, 1.73], sA: [-0.2, 1.5], sB: [0.18, 1.48], eA: [-0.22, 1.27], hA: [-0.03, 1.38], eB: [0.19, 1.27], hB: [0.02, 1.39], kA: [-0.1, 0.52], fA: [-0.14, 0.02], kB: [0.24, 0.98], fB: [0.12, 0.62] },
  { t: -0.17, hip: [0.05, 0.86], neck: [0.02, 1.38], head: [0.03, 1.58], sA: [-0.22, 1.4], sB: [0.22, 1.36], eA: [-0.5, 1.5], hA: [-0.56, 1.8], eB: [0.42, 1.36], hB: [0.52, 1.2], kA: [-0.26, 0.46], fA: [-0.38, 0.05], kB: [0.26, 0.46], fB: [0.32, -0.1] },
  { t: 0, hip: [0.05, 0.82], neck: [0.0, 1.32], head: [0, 1.52], sA: [-0.2, 1.38], sB: [0.2, 1.3], eA: [-0.42, 1.62], hA: [-0.5, 1.85], eB: [0.26, 1.1], hB: [0.15, 0.95], kA: [-0.25, 0.5], fA: [-0.35, 0.15], kB: [0.23, 0.45], fB: [0.3, -0.12] },
  { t: 0.28, hip: [0.08, 0.78], neck: [0.12, 1.2], head: [0.14, 1.38], sA: [-0.05, 1.22], sB: [0.28, 1.18], eA: [0.15, 0.96], hA: [0.32, 0.76], eB: [0.36, 0.96], hB: [0.3, 0.82], kA: [-0.2, 0.62], fA: [-0.36, 0.42], kB: [0.23, 0.42], fB: [0.3, -0.12] },
  { t: 1.1, hip: [0.04, 0.95], neck: [0.04, 1.47], head: [0.04, 1.67], sA: [-0.17, 1.45], sB: [0.23, 1.45], eA: [-0.2, 1.2], hA: [-0.12, 1.0], eB: [0.3, 1.2], hB: [0.24, 1.08], kA: [-0.1, 0.5], fA: [-0.14, 0.02], kB: [0.16, 0.5], fB: [0.2, 0.02] },
];
function pitcherPose(t) {
  if (t <= PK[0].t) return PK[0];
  for (let i = 1; i < PK.length; i++) if (t <= PK[i].t) {
    const a = PK[i - 1], b = PK[i], u = ease((t - a.t) / (b.t - a.t)), o = {};
    for (const k in a) if (k !== 't') o[k] = [lerp(a[k][0], b[k][0], u), lerp(a[k][1], b[k][1], u)];
    return o;
  }
  return PK[PK.length - 1];
}
// ── 球員外觀：依名字與背號固定產生（體型、膚色、鬍子），寫實比例 ──
function lookOf(p) {
  if (p._look) return p._look;
  const c = i => p.name.charCodeAt(i % p.name.length) || 7;
  const h1 = hash(p.num * 13.7 + c(0)), h2 = hash(p.num * 7.1 + c(1) * 0.37), h3 = hash(p.num * 3.3 + c(2) * 0.71);
  const power = p.pow != null ? p.pow : 50 + (p.velo - 145) * 2.2;
  const build = clamp(0.95 + (power - 55) / 200 + (h1 - 0.5) * 0.1, 0.88, 1.14);
  const skinL = ['#f1cfae', '#e7bf98', '#dbac84', '#c99772'], skinF = ['#e9bf98', '#b17a55', '#86553a', '#f0caa6'];
  const skin = p.foreign ? skinF[Math.floor(h2 * 4)] : skinL[Math.floor(h2 * 4)];
  const beard = h3 < 0.2 ? 'stubble' : h3 < 0.3 ? 'goatee' : h3 < 0.36 ? 'full' : 'none';
  return (p._look = { build, belly: power > 76 && h2 > 0.55, skin, beard, eyeBlack: h1 < 0.25, hair: ['#15100c', '#24180f', '#3a281a'][Math.floor(h3 * 3)], tall: 0.97 + h1 * 0.06, glove: ['#1d1d1d', '#f2f2f2', '#c8302a', '#1f4fa8'][Math.floor(h2 * 4)] });
}
const OUTL = 'rgba(18,14,12,.6)';
// 圓柱狀肢體：粗細漸變＋橫向光影
function tLimb(a, b, w0, w1, col) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, tn = Math.atan2(ny, nx);
  const g = ctx.createLinearGradient(a[0] + nx * w0 / 2, a[1] + ny * w0 / 2, a[0] - nx * w0 / 2, a[1] - ny * w0 / 2);
  g.addColorStop(0, shade(col, 0.16)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.32));
  ctx.fillStyle = g; ctx.strokeStyle = OUTL; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(a[0] + nx * w0 / 2, a[1] + ny * w0 / 2); ctx.lineTo(b[0] + nx * w1 / 2, b[1] + ny * w1 / 2);
  ctx.arc(b[0], b[1], w1 / 2, tn, tn - Math.PI, true);
  ctx.lineTo(a[0] - nx * w0 / 2, a[1] - ny * w0 / 2);
  ctx.arc(a[0], a[1], w0 / 2, tn + Math.PI, tn, true);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}
// 兩節手臂的關節位置（簡易 IK）：bend = 手肘往哪一側彎（1 / -1）
function ik(a, h, l1, l2, bend) {
  const dx = h[0] - a[0], dy = h[1] - a[1], d = Math.min(Math.hypot(dx, dy), (l1 + l2) * 0.999) || 1e-3;
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), base = Math.atan2(dy, dx), ang = base + bend * Math.acos(cosA);
  return [a[0] + Math.cos(ang) * l1, a[1] + Math.sin(ang) * l1];
}
function softFill(path, col, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, shade(col, 0.14)); g.addColorStop(0.5, col); g.addColorStop(1, shade(col, -0.26));
  ctx.fillStyle = g; path(); ctx.fill(); ctx.strokeStyle = OUTL; ctx.lineWidth = 1.2; ctx.stroke();
}
function drawCleat(x, y, w) {
  ctx.fillStyle = '#151515'; ctx.strokeStyle = OUTL; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.ellipse(x, y, w * 0.85, w * 0.36, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = Math.max(1, w * 0.12); ctx.beginPath(); ctx.moveTo(x - w * 0.4, y - w * 0.05); ctx.lineTo(x + w * 0.3, y - w * 0.12); ctx.stroke();
}
// 寫實臉（正面，投手用）
function drawFace(hx, hy, hr, look) {
  for (const sx of [-1, 1]) { ctx.fillStyle = shade(look.skin, -0.08); ctx.beginPath(); ctx.ellipse(hx + sx * hr * 0.93, hy + hr * 0.08, hr * 0.14, hr * 0.24, 0, 0, Math.PI * 2); ctx.fill(); }
  const face = () => { ctx.beginPath(); ctx.moveTo(hx - hr * 0.88, hy - hr * 0.3); ctx.quadraticCurveTo(hx - hr * 0.9, hy - hr * 1.0, hx, hy - hr * 1.02); ctx.quadraticCurveTo(hx + hr * 0.9, hy - hr * 1.0, hx + hr * 0.88, hy - hr * 0.3); ctx.quadraticCurveTo(hx + hr * 0.86, hy + hr * 0.7, hx, hy + hr * 1.12); ctx.quadraticCurveTo(hx - hr * 0.86, hy + hr * 0.7, hx - hr * 0.88, hy - hr * 0.3); ctx.closePath(); };
  const g = ctx.createRadialGradient(hx - hr * 0.3, hy - hr * 0.2, hr * 0.1, hx, hy, hr * 1.25);
  g.addColorStop(0, shade(look.skin, 0.1)); g.addColorStop(0.7, look.skin); g.addColorStop(1, shade(look.skin, -0.3));
  ctx.fillStyle = g; face(); ctx.fill(); ctx.strokeStyle = OUTL; ctx.lineWidth = 1; ctx.stroke();
  if (hr < 5) return;
  if (look.beard !== 'none') {
    ctx.save(); face(); ctx.clip();
    ctx.fillStyle = rgba(look.hair, look.beard === 'stubble' ? 0.28 : 0.75);
    ctx.beginPath(); ctx.ellipse(hx, hy + hr * (look.beard === 'goatee' ? 0.95 : 0.75), hr * (look.beard === 'goatee' ? 0.28 : 0.95), hr * (look.beard === 'goatee' ? 0.25 : 0.5), 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  const ey = hy + hr * 0.05;
  for (const sx of [-1, 1]) {
    const ex = hx + sx * hr * 0.36;
    ctx.fillStyle = '#f4eee8'; ctx.beginPath(); ctx.ellipse(ex, ey, hr * 0.15, hr * 0.075, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a1c12'; ctx.beginPath(); ctx.arc(ex, ey + hr * 0.005, hr * 0.065, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(look.hair, 0.9); ctx.lineWidth = Math.max(1, hr * 0.09); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ex - sx * hr * 0.17, ey - hr * 0.17); ctx.quadraticCurveTo(ex, ey - hr * 0.24, ex + sx * hr * 0.19, ey - hr * 0.15); ctx.stroke();
    if (look.eyeBlack) { ctx.fillStyle = 'rgba(10,10,10,.85)'; ctx.fillRect(ex - hr * 0.13, ey + hr * 0.17, hr * 0.26, hr * 0.07); }
  }
  ctx.strokeStyle = rgba('#5a3a28', 0.55); ctx.lineWidth = Math.max(1, hr * 0.06);
  ctx.beginPath(); ctx.moveTo(hx + hr * 0.02, ey + hr * 0.08); ctx.quadraticCurveTo(hx + hr * 0.12, ey + hr * 0.36, hx - hr * 0.06, ey + hr * 0.4); ctx.stroke();
  ctx.strokeStyle = '#7a4434'; ctx.lineWidth = Math.max(1, hr * 0.06);
  ctx.beginPath(); ctx.moveTo(hx - hr * 0.2, hy + hr * 0.66); ctx.quadraticCurveTo(hx, hy + hr * 0.7, hx + hr * 0.2, hy + hr * 0.64); ctx.stroke();
}
function drawCap(hx, hy, hr, uni, team) {
  const cc = uni.cap;
  const g = ctx.createLinearGradient(hx - hr, hy - hr * 1.2, hx + hr, hy - hr * 0.2);
  g.addColorStop(0, shade(cc, 0.22)); g.addColorStop(1, shade(cc, -0.2));
  ctx.fillStyle = g; ctx.strokeStyle = OUTL; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(hx - hr * 0.95, hy - hr * 0.28); ctx.quadraticCurveTo(hx - hr * 0.95, hy - hr * 1.22, hx, hy - hr * 1.22); ctx.quadraticCurveTo(hx + hr * 0.95, hy - hr * 1.22, hx + hr * 0.95, hy - hr * 0.28); ctx.closePath(); ctx.fill(); ctx.stroke();
  // 帽簷與陰影
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(hx, hy - hr * 0.12, hr * 0.9, hr * 0.2, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = shade(cc === '#f4f4f2' ? '#a0a0a0' : cc, -0.25); ctx.beginPath(); ctx.ellipse(hx, hy - hr * 0.28, hr * 1.05, hr * 0.17, 0, 0, Math.PI); ctx.fill(); ctx.stroke();
  if (hr > 7) txt(team.emblem, hx, hy - hr * 0.72, hr * 0.48, cc === '#f4f4f2' ? team.c1 : '#fff', 'center', { w: 900 });
}
function drawPitcherFig(x0, y0, s, uni, team, t, lefty, holdBall, pl) {
  const look = lookOf(pl || { name: 'P', num: 1, velo: 145 });
  const P = pitcherPose(t), m = lefty ? -1 : 1, bw = look.build, tl = look.tall;
  const X = p => [x0 + p[0] * m * s * bw, y0 - p[1] * s * tl];
  const hip = P.hip, hL = [hip[0] - 0.12, hip[1]], hR = [hip[0] + 0.12, hip[1]];
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x0, y0, s * 0.42, s * 0.07, 0, 0, Math.PI * 2); ctx.fill();
  const W = s * bw;
  // 腿
  { const a1 = X([hL[0] - 0.06, hip[1] + 0.03]), a2 = X([hR[0] + 0.06, hip[1] + 0.03]), c = X([hip[0], hip[1] - 0.2]);
    softFill(() => { ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.quadraticCurveTo(a2[0], c[1], c[0], c[1]); ctx.quadraticCurveTo(a1[0], c[1], a1[0], a1[1]); ctx.closePath(); }, uni.pants, a1[0], a1[1], a2[0], c[1]); }
  for (const [h, k, f] of [[hL, P.kA, P.fA], [hR, P.kB, P.fB]]) {
    const H0 = X(h), K = X(k), F0 = X(f);
    const Mk = lerp2(K, F0, 0.38);
    tLimb(K, [F0[0], F0[1] - W * 0.03], W * 0.11, W * 0.07, uni.sock);
    tLimb(H0, K, W * 0.23, W * 0.14, uni.pants);
    tLimb(K, Mk, W * 0.14, W * 0.115, uni.pants);
    drawCleat(F0[0], F0[1], W * 0.1);
  }
  // 身體
  const sA = X([P.sA[0] * 0.92, P.sA[1]]), sB = X([P.sB[0] * 0.92, P.sB[1]]);
  const wA = X([hL[0] - (look.belly ? 0.03 : 0), hip[1] + 0.04]), wB = X([hR[0] + (look.belly ? 0.03 : 0), hip[1] + 0.04]);
  const midY = (sA[1] + wA[1]) / 2;
  const torso = () => { ctx.beginPath(); ctx.moveTo(sA[0], sA[1] + W * 0.02); ctx.quadraticCurveTo((sA[0] + sB[0]) / 2, sA[1] - W * 0.06, sB[0], sB[1] + W * 0.02); ctx.quadraticCurveTo(sB[0] + m * W * 0.015, midY, wB[0], wB[1]); ctx.lineTo(wA[0], wA[1]); ctx.quadraticCurveTo(sA[0] - m * W * 0.015, midY, sA[0], sA[1] + W * 0.02); ctx.closePath(); };
  softFill(torso, uni.jersey, sA[0], sA[1], wB[0], wB[1]);
  ctx.strokeStyle = uni.trim; ctx.lineWidth = Math.max(1, W * 0.012);
  ctx.beginPath(); ctx.moveTo((sA[0] + sB[0]) / 2, sA[1] + W * 0.02); ctx.lineTo((wA[0] + wB[0]) / 2, wA[1] - W * 0.02); ctx.stroke();
  ctx.fillStyle = shade(uni.trim, -0.1); for (let i = 1; i <= 3; i++) { const yy = lerp(sA[1], wA[1], i / 4.2); ctx.beginPath(); ctx.arc((sA[0] + sB[0]) / 2 + W * 0.012, yy, Math.max(0.6, W * 0.008), 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#1d1d22'; ctx.fillRect(Math.min(wA[0], wB[0]), wA[1] - W * 0.035, Math.abs(wB[0] - wA[0]), W * 0.04);
  const ch = X([(P.sA[0] + P.sB[0]) / 2, (P.sA[1] + P.sB[1]) / 2 - 0.16]);
  if (s > 40) txt(team.en, ch[0], ch[1], s * 0.07, uni.trim, 'center', { w: 900 });
  // 脖子與頭
  const hd = X([P.head[0], P.head[1] - 0.045]), hr = s * 0.118;
  const nk = X([(P.sA[0] + P.sB[0]) / 2, (P.sA[1] + P.sB[1]) / 2 - 0.02]);
  tLimb([hd[0], hd[1] + hr * 0.6], nk, W * 0.1, W * 0.12, look.skin);
  ctx.strokeStyle = uni.trim; ctx.lineWidth = Math.max(1, W * 0.014); ctx.beginPath(); ctx.moveTo(nk[0] - W * 0.06, nk[1] - W * 0.01); ctx.lineTo(nk[0], nk[1] + W * 0.05); ctx.lineTo(nk[0] + W * 0.06, nk[1] - W * 0.01); ctx.stroke();
  // 手臂（短袖＋前臂＋手套）
  const arm = (sh, el, hand, glove) => {
    const S = X(sh), E = X(el), Hh = X(hand);
    tLimb(lerp2(S, E, 0.5), Hh, W * 0.075, W * 0.055, look.skin);
    tLimb(S, lerp2(S, E, 0.62), W * 0.1, W * 0.085, uni.jersey);
    if (glove) {
      ctx.fillStyle = '#7a4a22'; ctx.strokeStyle = OUTL; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(Hh[0], Hh[1], W * 0.09, W * 0.1, 0.3 * m, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#4a2a10'; ctx.lineWidth = Math.max(1, W * 0.01); ctx.beginPath(); ctx.arc(Hh[0], Hh[1], W * 0.055, 0.4, 2.6); ctx.stroke();
    } else {
      ctx.fillStyle = shade(look.skin, -0.05); ctx.beginPath(); ctx.arc(Hh[0], Hh[1], W * 0.04, 0, Math.PI * 2); ctx.fill();
      if (holdBall) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(Hh[0], Hh[1] - W * 0.02, Math.max(1.2, s * 0.037), 0, Math.PI * 2); ctx.fill(); }
    }
  };
  arm(P.sB, P.eB, P.hB, true);
  drawFace(hd[0], hd[1], hr, look);
  drawCap(hd[0], hd[1], hr, uni, team);
  arm(P.sA, P.eA, P.hA, false);
}
const lerp2 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];

// ── 打者（背面）：真實揮棒分解 ──
// w：0 預備 → 0.12 抬腳 → 0.3 跨步落地 → 0.42 轉腰 → 0.5 擊球 → 0.65 送棒 → 0.85 收棒 → 1 結束
const SWK = [0, 0.12, 0.3, 0.42, 0.5, 0.65, 0.85, 1];
function swk(w, vals) {
  for (let i = 1; i < SWK.length; i++) if (w <= SWK[i]) { const u = ease((w - SWK[i - 1]) / (SWK[i] - SWK[i - 1])), a = vals[i - 1], b = vals[i]; return Array.isArray(a) ? a.map((v, j) => lerp(v, b[j], u)) : lerp(a, b, u); }
  return vals[vals.length - 1];
}
function drawBatterFig(M, now, side) {
  const b = C.curBatter(M), bat = M.sides[side], team = bat.team, uni = uniform(team, side === 1);
  const L = b.hand === 'L', m = L ? -1 : 1;
  const feet = pj(BAT_CAM, -0.8 * m, 0, 0.3), s = feet.s * 0.74, look = lookOf(b), bw = look.build;
  const x0 = feet.x, y0 = feet.y;
  const X = p => [x0 + p[0] * m * s * bw, y0 - p[1] * s * look.tall];
  const W = s * bw;
  // 揮棒進度
  let w = 0;
  const sw = M.swing, ph = M.phase, pc = M.pitch;
  // 投手出手後自動抬腳、跨步（真實打者會先準備，揮不揮再決定）
  let prep = 0;
  if (ph === 'windup') prep = 0.12 * clamp((M.pt - (M.windup - 0.45)) / 0.45, 0, 1);
  else if (pc && pc.tRel != null && (ph === 'flight' || ph === 'contact' || ph === 'after')) { const u = (now - pc.tRel) / pc.T; prep = u < 0.55 ? lerp(0.12, 0.3, clamp(u / 0.55, 0, 1)) : 0.3; }
  if (sw && (ph === 'flight' || ph === 'contact' || ph === 'after')) {
    if (now < sw.t0) w = prep;
    else if (now < sw.tc) w = lerp(Math.max(prep, 0.3), 0.5, (now - sw.t0) / Math.max(0.01, sw.tc - sw.t0));
    else w = Math.min(1, 0.5 + (now - sw.tc) / (sw.strong ? 0.42 : 0.34) * 0.5);
  } else if (ph === 'after' && pc) { const back = clamp((now - pc.tPlate - 0.25) / 0.4, 0, 1); w = lerp(prep, 0, back); }
  else w = prep;
  const strong = sw ? sw.strong : M.strong;
  const wag = w < 0.05 ? Math.sin(now * 2.6) * 0.035 : 0;
  const ecur = C.effCursor(M), cyL = clamp(ecur.y, 0.3, 1.4);
  const kick = strong ? 1.35 : 1;
  // 關節關鍵影格（批次：預備, 抬腳, 跨步, 轉腰, 擊球, 送棒, 收棒, 結束）
  const hip = swk(w, [[0, 0.88], [-0.05, 0.92], [0.03, 0.84], [0.08, 0.83], [0.11, 0.84], [0.13, 0.87], [0.13, 0.9], [0.12, 0.91]]);
  const kB = swk(w, [[-0.24, 0.47], [-0.27, 0.49], [-0.27, 0.45], [-0.2, 0.42], [-0.14, 0.42], [-0.09, 0.44], [-0.06, 0.48], [-0.05, 0.48]]);
  const fB = swk(w, [[-0.37, 0.02], [-0.37, 0.02], [-0.38, 0.02], [-0.35, 0.04], [-0.33, 0.07], [-0.3, 0.1], [-0.26, 0.12], [-0.25, 0.12]]);
  const kF = swk(w, [[0.22, 0.47], [0.08 - 0.04 * kick, 0.58 + 0.06 * kick], [0.34, 0.45], [0.38, 0.47], [0.4, 0.48], [0.41, 0.49], [0.4, 0.49], [0.4, 0.49]]);
  const fF = swk(w, [[0.33, 0.02], [0.18, 0.13 + 0.08 * kick], [0.47, 0.02], [0.47, 0.02], [0.47, 0.02], [0.47, 0.02], [0.47, 0.02], [0.47, 0.02]]);
  const sBk = swk(w, [[-0.19, 1.39], [-0.22, 1.41], [-0.21, 1.38], [-0.11, 1.33], [-0.03, 1.31], [0.05, 1.34], [0.09, 1.38], [0.09, 1.39]]);
  const sFr = swk(w, [[0.19, 1.37], [0.16, 1.38], [0.18, 1.36], [0.22, 1.35], [0.25, 1.36], [0.26, 1.38], [0.23, 1.4], [0.22, 1.4]]);
  const head = swk(w, [[0.03, 1.55], [0.0, 1.57], [0.03, 1.53], [0.07, 1.52], [0.09, 1.51], [0.12, 1.52], [0.13, 1.55], [0.13, 1.56]]);
  let hands = swk(w, [[-0.2, 1.42], [-0.27, 1.46], [-0.26, 1.41], [-0.02, 1.2], [0.34, cyL + 0.1], [0.58, 1.14], [0.42, 1.46], [0.36, 1.5]]);
  hands = [hands[0] + wag * 0.4, hands[1] + wag * 0.3];
  // 球棒方向：方位角 ψ（0＝朝本壘、90＝朝投手）與仰角 el
  const psi = swk(w, [200, 214, 222, 252, 360, 425, 520, 548]) + wag * 120;
  const el = swk(w, [62, 58, 50, 18, -6, 12, 36, 44]);
  const BL = 0.86;
  const pr = (ps, e) => { const c = Math.cos(e * DEG); return [Math.cos(ps * DEG) * c, Math.sin(e * DEG) + Math.sin(ps * DEG) * c * 0.32, Math.sin(ps * DEG) * c]; };
  const bd = pr(psi, el);
  // 球棒
  const H = X(hands);
  let tip = [H[0] + bd[0] * m * BL * W, H[1] - bd[1] * BL * W];
  const cur = [zx(ecur.x), zy(ecur.y)];
  if (w > 0.4 && w < 0.6) { // 擊球瞬間：棒頭甜蜜點對準游標
    const k = 1 - Math.abs(w - 0.5) / 0.1;
    const want = [H[0] + (cur[0] - H[0]) / 0.78, H[1] + (cur[1] - H[1]) / 0.78];
    tip = lerp2(tip, want, clamp(k, 0, 1));
  }
  const batBehind = bd[2] > 0.25 || w < 0.36; // 球棒在身體後方（朝投手方向）
  // 手臂（IK 算手肘，手肘自然朝下）
  const ua = W * 0.29, fa = W * 0.27, gloveCol = team.c1;
  const bdx = tip[0] - H[0], bdy = tip[1] - H[1];
  const armDraw = (S, along) => {
    const Hh = [H[0] + bdx * along, H[1] + bdy * along];
    const e1 = ik(S, Hh, ua, fa, 1), e2 = ik(S, Hh, ua, fa, -1), E = e1[1] > e2[1] ? e1 : e2;
    tLimb(S, E, W * 0.1, W * 0.085, uni.jersey);
    tLimb(lerp2(S, E, 0.62), Hh, W * 0.08, W * 0.062, look.skin);
    ctx.fillStyle = gloveCol; ctx.strokeStyle = OUTL; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(Hh[0], Hh[1], W * 0.048, W * 0.04, Math.atan2(bdy, bdx), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };
  const SF = X([sFr[0], sFr[1] - 0.02]), SB = X([sBk[0], sBk[1] - 0.02]);
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x0 + W * 0.06, y0, W * 0.55, W * 0.07, 0, 0, Math.PI * 2); ctx.fill();
  // 腿（後腳先畫）
  for (const [hp, k, f, front] of [[[hip[0] - 0.12, hip[1]], kB, fB, false], [[hip[0] + 0.12, hip[1]], kF, fF, true]]) {
    const H0 = X(hp), K = X(k), F0 = X(f);
    const Mk = lerp2(K, F0, 0.36);
    tLimb(K, [F0[0], F0[1] - W * 0.03], W * 0.12, W * 0.075, uni.sock);
    tLimb(H0, K, W * 0.215, W * 0.15, uni.pants);
    tLimb(K, Mk, W * 0.15, W * 0.125, uni.pants);
    ctx.strokeStyle = rgba(uni.trim, 0.9); ctx.lineWidth = Math.max(1, W * 0.018); ctx.beginPath(); ctx.moveTo(lerp(Mk[0], F0[0], 0.25) - W * 0.045, lerp(Mk[1], F0[1], 0.25)); ctx.lineTo(lerp(Mk[0], F0[0], 0.25) + W * 0.045, lerp(Mk[1], F0[1], 0.25)); ctx.stroke();
    drawCleat(F0[0], F0[1], W * (front ? 0.1 : 0.11));
  }
  // 身體（背面）
  const A = X(sBk), Bp = X(sFr);
  const wl = X([hip[0] - 0.15 - (look.belly ? 0.03 : 0), hip[1] + 0.05]), wr = X([hip[0] + 0.15 + (look.belly ? 0.03 : 0), hip[1] + 0.05]);
  const back = () => { ctx.beginPath(); ctx.moveTo(A[0] - m * W * 0.03, A[1] + W * 0.02); ctx.quadraticCurveTo((A[0] + Bp[0]) / 2, Math.min(A[1], Bp[1]) - W * 0.06, Bp[0] + m * W * 0.03, Bp[1] + W * 0.02); ctx.quadraticCurveTo(Bp[0] + m * W * 0.02, (Bp[1] + wr[1]) / 2, wr[0], wr[1]); ctx.lineTo(wl[0], wl[1]); ctx.quadraticCurveTo(A[0] - m * W * 0.02, (A[1] + wl[1]) / 2, A[0] - m * W * 0.03, A[1] + W * 0.02); ctx.closePath(); };
  const hd = X(head), hrr = s * 0.112;
  tLimb([hd[0], hd[1] + hrr * 0.6], lerp2(A, Bp, 0.5), W * 0.12, W * 0.14, look.skin);
  ctx.fillStyle = look.hair; ctx.beginPath(); ctx.ellipse(hd[0], hd[1] + hrr * 0.62, hrr * 0.5, hrr * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  const frontArmFirst = w < 0.4, backArmFirst = w > 0.76; // 手臂繞到胸前時被身體擋住
  if (frontArmFirst) armDraw(SF, 0);
  if (backArmFirst) armDraw(SB, 0.1);
  softFill(back, uni.jersey, A[0], A[1], wr[0], wr[1]);
  { const nc = lerp2(A, Bp, 0.5); ctx.strokeStyle = uni.trim; ctx.lineWidth = Math.max(1, W * 0.016); ctx.beginPath(); ctx.ellipse(nc[0], nc[1] + W * 0.005, W * 0.075, W * 0.03, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); }
  // 背部皺褶（轉身時）
  const rot = clamp((w - 0.3) / 0.35, 0, 1);
  if (rot > 0) { ctx.strokeStyle = `rgba(0,0,0,${(0.15 * rot).toFixed(2)})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(lerp(A[0], wl[0], 0.3), lerp(A[1], wl[1], 0.3)); ctx.quadraticCurveTo((A[0] + wr[0]) / 2, (A[1] + wr[1]) / 2, lerp(Bp[0], wr[0], 0.7), lerp(Bp[1], wr[1], 0.7)); ctx.stroke(); }
  ctx.fillStyle = '#1d1d22'; ctx.fillRect(Math.min(wl[0], wr[0]), wl[1] - W * 0.035, Math.abs(wr[0] - wl[0]), W * 0.04);
  // 背號與名字
  const bc = lerp2(lerp2(A, Bp, 0.5), lerp2(wl, wr, 0.5), 0.45);
  const nameY = lerp(Math.min(A[1], Bp[1]), bc[1], 0.32);
  txt(b.name, bc[0], nameY, s * 0.065, uni.num, 'center', { w: 900 });
  txt(String(b.num), bc[0], bc[1] + s * 0.02, s * 0.17, uni.num, 'center', { w: 900, stroke: 2, sc: uni.jersey === '#f4f4f2' ? 'rgba(0,0,0,.2)' : 'rgba(0,0,0,.3)' });
  // 揮棒殘影
  if (w > 0.36 && w < 0.8) {
    const g0 = (w - 0.36) / 0.44;
    ctx.fillStyle = `rgba(255,255,255,${(0.18 * (1 - g0)).toFixed(2)})`;
    const prev = pr(psi - 55, el + 6);
    const pt = [H[0] + prev[0] * m * BL * W, H[1] - prev[1] * BL * W];
    ctx.beginPath(); ctx.moveTo(H[0], H[1]); ctx.lineTo(pt[0], pt[1]); ctx.lineTo(tip[0], tip[1]); ctx.closePath(); ctx.fill();
  }
  const drawBat = () => {
    const dx = tip[0] - H[0], dy = tip[1] - H[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    const knob = [H[0] - dx / l * W * 0.06, H[1] - dy / l * W * 0.06];
    const r0 = W * 0.016, r1 = W * 0.034;
    const g = ctx.createLinearGradient(H[0] + nx * r1, H[1] + ny * r1, H[0] - nx * r1, H[1] - ny * r1);
    g.addColorStop(0, '#e9c58f'); g.addColorStop(0.5, '#c8955a'); g.addColorStop(1, '#8a5a2c');
    ctx.fillStyle = g; ctx.strokeStyle = 'rgba(40,24,10,.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(knob[0] + nx * r0, knob[1] + ny * r0); ctx.lineTo(lerp(knob[0], tip[0], 0.45) + nx * r0 * 1.1, lerp(knob[1], tip[1], 0.45) + ny * r0 * 1.1); ctx.lineTo(tip[0] + nx * r1, tip[1] + ny * r1);
    ctx.arc(tip[0], tip[1], r1, Math.atan2(ny, nx), Math.atan2(ny, nx) - Math.PI, true); ctx.lineTo(lerp(knob[0], tip[0], 0.45) - nx * r0 * 1.1, lerp(knob[1], tip[1], 0.45) - ny * r0 * 1.1); ctx.lineTo(knob[0] - nx * r0, knob[1] - ny * r0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1b1b1b'; ctx.beginPath(); ctx.arc(knob[0], knob[1], r0 * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = r0 * 1.6; ctx.beginPath(); ctx.moveTo(knob[0], knob[1]); ctx.lineTo(lerp(knob[0], tip[0], 0.22), lerp(knob[1], tip[1], 0.22)); ctx.stroke(); // 握把膠帶
  };
  if (batBehind) drawBat();
  if (!frontArmFirst) armDraw(SF, 0);
  if (!backArmFirst) armDraw(SB, 0.1);
  if (!batBehind) drawBat();
  // 頭盔（背面）
  const hg = ctx.createRadialGradient(hd[0] - hrr * 0.4, hd[1] - hrr * 0.5, hrr * 0.08, hd[0], hd[1], hrr * 1.25);
  hg.addColorStop(0, shade(uni.helmet, 0.55)); hg.addColorStop(0.35, shade(uni.helmet, 0.1)); hg.addColorStop(1, shade(uni.helmet, -0.35));
  ctx.fillStyle = hg; ctx.strokeStyle = OUTL; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(hd[0], hd[1], hrr, Math.PI * 0.95, Math.PI * 2.05); ctx.quadraticCurveTo(hd[0] + hrr * 1.02, hd[1] + hrr * 0.42, hd[0] + hrr * 0.8, hd[1] + hrr * 0.4); ctx.lineTo(hd[0] - hrr * 0.8, hd[1] + hrr * 0.4); ctx.quadraticCurveTo(hd[0] - hrr * 1.02, hd[1] + hrr * 0.42, hd[0] - hrr, hd[1] + hrr * 0.1); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(hd[0] - hrr * 0.35, hd[1] - hrr * 0.5, hrr * 0.28, hrr * 0.12, -0.5, 0, Math.PI * 2); ctx.fill();
  // 護耳（靠捕手這側）
  ctx.fillStyle = shade(uni.helmet, -0.12); ctx.beginPath(); ctx.ellipse(hd[0] - m * hrr * 0.82, hd[1] + hrr * 0.3, hrr * 0.3, hrr * 0.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  return { hands: H, tip, w };
}

// 小人（遠景野手、跑者）
function miniFig(c, x, z, col, opt) {
  opt = opt || {};
  const p = pj(c, x, 0, z); if (!p) return;
  const h = clamp(1.85 * p.s * (opt.scale || 1), 7, 140);
  const run = opt.run ? Math.sin(opt.t * 16) : 0;
  ctx.globalAlpha = opt.alpha == null ? 1 : opt.alpha;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, h * 0.28, h * 0.08, 0, 0, Math.PI * 2); ctx.fill();
  const crouch = opt.ready ? 0.1 : 0;
  const hipY = p.y - h * (0.5 - crouch), lw = Math.max(1.6, h * 0.13);
  ctx.lineCap = 'round';
  ctx.strokeStyle = col.pants; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(p.x - h * 0.06, hipY); ctx.lineTo(p.x - h * 0.12 - run * h * 0.12, p.y); ctx.moveTo(p.x + h * 0.06, hipY); ctx.lineTo(p.x + h * 0.12 + run * h * 0.12, p.y); ctx.stroke();
  ctx.fillStyle = col.jersey; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = Math.max(1, h * 0.025);
  ctx.beginPath(); ctx.moveTo(p.x - h * 0.2, p.y - h * (0.86 - crouch)); ctx.lineTo(p.x + h * 0.2, p.y - h * (0.86 - crouch)); ctx.lineTo(p.x + h * 0.12, p.y - h * (0.47 - crouch)); ctx.lineTo(p.x - h * 0.12, p.y - h * (0.47 - crouch)); ctx.closePath(); ctx.fill(); if (h > 16) ctx.stroke();
  ctx.strokeStyle = col.jersey; ctx.lineWidth = lw * 0.8;
  ctx.beginPath(); ctx.moveTo(p.x - h * 0.19, p.y - h * (0.82 - crouch)); ctx.lineTo(p.x - h * 0.27 + run * h * 0.1, p.y - h * (0.56 - crouch)); ctx.moveTo(p.x + h * 0.19, p.y - h * (0.82 - crouch)); ctx.lineTo(p.x + h * 0.27 - run * h * 0.1, p.y - h * (0.56 - crouch)); ctx.stroke();
  const hy = p.y - h * (0.97 - crouch), hr = h * 0.12;
  ctx.fillStyle = col.skin || '#ecbf96'; ctx.strokeStyle = 'rgba(20,26,44,.9)'; ctx.lineWidth = Math.max(1, h * 0.03);
  ctx.beginPath(); ctx.arc(p.x, hy, hr, 0, Math.PI * 2); ctx.fill(); if (h > 14) ctx.stroke();
  ctx.fillStyle = col.cap; ctx.beginPath(); ctx.arc(p.x, hy - hr * 0.2, hr * 1.04, Math.PI, 0); ctx.fill();
  if (h > 14) { ctx.fillRect(p.x - hr * 0.2, hy - hr * 0.3, hr * 1.4, hr * 0.22); }
  ctx.globalAlpha = 1;
  return p;
}

function drawBallAt(p, r, glow) {
  if (glow) { const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(p.x - r * 3, p.y - r * 3, r * 6, r * 6); }
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = Math.max(0.6, r * 0.12); ctx.stroke();
  if (r > 4) { ctx.strokeStyle = '#d0312d'; ctx.lineWidth = Math.max(0.8, r * 0.12); ctx.beginPath(); ctx.arc(p.x - r * 0.95, p.y, r * 0.7, -0.9, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(p.x + r * 0.95, p.y, r * 0.7, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke(); }
}

// ───────────────────────── 音效（即時合成） ─────────────────────────
const Snd = {
  ac: null, on: localStorage.getItem('cpbl-snd') !== '0', master: null, noise: null, amb: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { this.ac = new AC(); } catch (e) { return; }
    const ac = this.ac;
    this.master = ac.createGain(); this.master.gain.value = this.on ? 0.75 : 0; this.master.connect(ac.destination);
    const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16; }
    this.noise = buf;
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 0.45;
    this.amb = ac.createGain(); this.amb.gain.value = 0;
    src.connect(f); f.connect(this.amb); this.amb.connect(this.master); src.start();
  },
  toggle() { this.on = !this.on; localStorage.setItem('cpbl-snd', this.on ? '1' : '0'); if (this.master) this.master.gain.setTargetAtTime(this.on ? 0.75 : 0, this.ac.currentTime, 0.05); },
  setAmb(v) { if (this.amb) this.amb.gain.setTargetAtTime(v, this.ac.currentTime, 0.6); },
  nz(dur, freq, q, vol, type, when, attack) {
    if (!this.ac) return; const ac = this.ac, t = ac.currentTime + (when || 0);
    const s = ac.createBufferSource(); s.buffer = this.noise; const f = ac.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (attack || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  },
  tone(freq, dur, vol, type, end, when) {
    if (!this.ac) return; const ac = this.ac, t = ac.currentTime + (when || 0);
    const o = ac.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t); if (end) o.frequency.exponentialRampToValueAtTime(end, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  },
  crack(q) { this.nz(0.09, 2600, 0.7, 0.35 + q * 0.6, 'highpass'); this.tone(1500, 0.05, 0.25 + q * 0.2, 'triangle', 600); this.tone(240, 0.09, 0.3, 'sine', 110); },
  foulTick() { this.nz(0.05, 1800, 1, 0.35, 'highpass'); },
  mitt() { this.nz(0.07, 900, 1.3, 0.6); this.tone(170, 0.08, 0.45, 'sine', 90); },
  whoosh() { this.nz(0.18, 900, 0.8, 0.18, 'bandpass', 0, 0.06); },
  drum(acc) { this.tone(acc ? 120 : 100, 0.22, acc ? 0.55 : 0.38, 'sine', 48); this.nz(0.06, 320, 0.8, 0.12, 'lowpass'); },
  clap() { this.nz(0.04, 1700, 1.4, 0.12); this.nz(0.05, 1300, 1.4, 0.1, 'bandpass', 0.012); },
  cheer(level, dur) {
    if (!this.ac) return; const ac = this.ac, t = ac.currentTime; dur = dur || 2;
    const s = ac.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.35;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 * level, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.1);
  },
  fanfare(big) {
    const notes = big ? [523, 659, 784, 1047, 784, 1047] : [659, 784, 1047];
    notes.forEach((n, i) => { this.tone(n, 0.18, 0.14, 'square', null, i * 0.13); this.tone(n / 2, 0.18, 0.08, 'sawtooth', null, i * 0.13); });
  },
  boom() { this.nz(0.6, 180, 0.6, 0.4, 'lowpass'); this.nz(0.4, 2200, 0.5, 0.08, 'highpass', 0.05); },
  tick(f) { this.tone(f || 880, 0.05, 0.12, 'square'); },
};

// ───────────────────────── 狀態 ─────────────────────────
const App = {
  scene: 'title', t: 0, M: null, sel: (() => {
    const g = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : +v; } catch (e) { return d; } };
    return { user: 0, cpu: 1, innings: 3, diff: 1, userHome: true, bEgo: g('cpbl-bego', 25), pEgo: g('cpbl-pego', 25), assist: g('cpbl-assist', 2) };
  })(),
  load: { on: false, t0: 0 }, slow: 0, shake: 0, notes: [], mode: 'solo',
  focus: 0, paused: false, touch: false, buttons: [], fx: [], pops: [], drumT: 0, drumStep: 0,
  rec: (() => { try { return JSON.parse(localStorage.getItem('cpbl-rec') || '{}'); } catch (e) { return {}; } })(),
  on: { role: '', code: '', status: '', err: '', hostTeam: -1, guestTeam: -1, cfg: null, digits: '' },
  camT: { x: 0, z: 50 }, lastPlayView: false, trail: [],
};
const keys = {};
const inp = { swing: false, throw: false, skip: false, pitchSel: null, skipHeld: false, defSel: null };

function saveRec() { try { localStorage.setItem('cpbl-rec', JSON.stringify(App.rec)); } catch (e) { /* ignore */ } }

function startMatch(cfg, net) {
  try {
    if (cfg.assist != null) localStorage.setItem('cpbl-assist', String(cfg.assist));
    if (!net && cfg.bEgo != null) { localStorage.setItem('cpbl-bego', String(cfg.bEgo)); localStorage.setItem('cpbl-pego', String(cfg.pEgo)); }
  } catch (e) { /* ignore */ }
  App.load = { on: false, t0: 0 }; App.slow = 0; App.shake = 0; App.notes = [];
  App.M = C.newMatch(cfg);
  App.scene = 'game'; App.paused = false; App.fx = []; App.pops = []; App.trail = [];
  if (net) App.M.net = net;
  Snd.setAmb(0.07);
}

// ───────────────────────── 連線流程 ─────────────────────────
const NetBridge = {
  q: [],
  poll(M) { while (this.q.length) M.netQ.push(this.q.shift()); },
  send(k, d) { Net.send(k, d); },
  lag() { return Net.lag(); },
};
Net.onMsg = (k, d) => {
  const o = App.on;
  if (k === 'join' && o.role === 'h' && App.scene === 'hostWait') {
    o.guestTeam = d.team;
    const cfg = { home: o.cfg.userHome ? o.hostTeam : d.team, away: o.cfg.userHome ? d.team : o.hostTeam, innings: o.cfg.innings, diff: o.cfg.diff, bEgo: o.cfg.bEgo, pEgo: o.cfg.pEgo };
    Net.send('start', cfg);
    beginOnline(cfg, 'h');
  } else if (k === 'start' && o.role === 'g' && App.scene === 'guestWait') beginOnline(d, 'g');
  else if (k === 'leave') { o.left = true; }
  else if (k === 'pitch' || k === 'res' || k === 'dec') NetBridge.q.push({ k, d });
};
function beginOnline(cfg, role) {
  const hostIsHome = role === 'h' ? App.on.cfg.userHome : cfg.home !== App.on.guestTeam;
  const meHome = role === 'h' ? hostIsHome : !hostIsHome;
  const me = meHome ? cfg.home : cfg.away, opp = meHome ? cfg.away : cfg.home;
  NetBridge.q = [];
  App.mode = 'online'; App.on.left = false;
  startMatch({ user: me, cpu: opp, innings: cfg.innings, diff: cfg.diff, bEgo: cfg.bEgo, pEgo: cfg.pEgo, userHome: meHome, assist: App.sel.assist, ctrl: meHome ? ['remote', 'user'] : ['user', 'remote'] }, NetBridge);
}
async function hostCreate() {
  const o = App.on; o.status = '建立房間中…'; o.err = '';
  App.scene = 'hostWait';
  try {
    o.code = await Net.create({ h: o.hostTeam, inn: o.cfg.innings, df: o.cfg.diff, be: o.cfg.bEgo, pe: o.cfg.pEgo, hh: o.cfg.userHome ? 1 : 0 });
    o.status = '等待對手加入…';
  } catch (e) { o.err = '無法建立房間：' + netErr(e); o.status = ''; }
}
async function guestLookup() {
  const o = App.on; o.err = ''; o.status = '尋找房間中…';
  try {
    const m = await Net.peek(o.digits);
    if (!m) { o.err = '找不到房號 ' + o.digits; o.status = ''; return; }
    o.code = o.digits; o.hostTeam = m.h; o.cfg = { innings: m.inn, diff: m.df, bEgo: m.be != null ? m.be : C.EGO_OF_DIFF[m.df || 0], pEgo: m.pe != null ? m.pe : C.EGO_OF_DIFF[m.df || 0], userHome: !m.hh };
    o.status = ''; App.scene = 'teamSel'; App.selFor = 'guest'; App.focus = 0;
  } catch (e) { o.err = '連線失敗：' + netErr(e); o.status = ''; }
}
async function guestJoin(team) {
  const o = App.on; o.guestTeam = team; App.scene = 'guestWait'; o.status = '加入房間中…';
  try { await Net.join(o.code); Net.send('join', { team }); o.status = '等待房主開始…'; }
  catch (e) { o.err = '加入失敗：' + netErr(e); o.status = ''; }
}
function netErr(e) { const m = String(e && e.message || e); return /401|403/.test(m) ? '資料庫尚未開放連線規則' : m; }
function leaveOnline() { if (App.mode === 'online' || Net.room) { try { Net.send('leave', {}); } catch (e) { /* ignore */ } setTimeout(() => Net.close(), 400); } App.mode = 'solo'; }

// ───────────────────────── 繪製：打擊視角 ─────────────────────────
function drawBatView(M, now) {
  const homeT = M.sides[1].team, awayT = M.sides[0].team;
  ctx.drawImage(batBackground(homeT, awayT), 0, 0, W, H);
  const fld = C.fldSide(M), fUni = uniform(fld.team, M.half === 0);
  // 遠處野手
  for (const k of ['CF', 'SS', '2B', 'LF', 'RF']) { const f = FPOS[k]; miniFig(BAT_CAM, f.x, f.z, fUni, { scale: 1, ready: true }); }
  // 投手
  const pc = M.pitch, ph = M.phase;
  let pt = -2, hold = true;
  if (ph === 'windup') pt = M.pt - M.windup;
  else if (pc && pc.tRel != null && (ph === 'flight' || ph === 'contact' || ph === 'after')) { pt = now - pc.tRel; hold = false; }
  const pp = pj(BAT_CAM, 0, 0.25, 18.2);
  const pit = C.curPitcher(M);
  drawPitcherFig(pp.x, pp.y, pp.s, fUni, fld.team, pt, pit.hand === 'L', hold && ph !== 'ready' || ph === 'ready', pit);
  // 好球帶
  const isUserPitch = C.pitCtrl(M) === 'user', isUserBat = C.batCtrl(M) === 'user';
  const zx0 = zx(-ZONE.x), zx1 = zx(ZONE.x), zy0 = zy(ZONE.y1), zy1 = zy(ZONE.y0);
  ctx.strokeStyle = isUserPitch && ph === 'ready' ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.45)'; ctx.lineWidth = 2;
  ctx.strokeRect(zx0, zy0, zx1 - zx0, zy1 - zy0);
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 1;
  for (let i = 1; i < 3; i++) { const x = lerp(zx0, zx1, i / 3), y = lerp(zy0, zy1, i / 3); ctx.beginPath(); ctx.moveTo(x, zy0); ctx.lineTo(x, zy1); ctx.moveTo(zx0, y); ctx.lineTo(zx1, y); ctx.stroke(); }
  // 打者在左邊（右打）時要先畫球再畫打者；捕手手套
  const bat = M.half;
  let ballP = null, shadowP = null;
  if (pc && pc.tRel != null && (ph === 'flight' || ph === 'after') && !(ph === 'after' && M.out && M.out.k === 'contact')) {
    const u = (now - pc.tRel) / pc.T;
    const uu = ph === 'after' ? 1.055 : Math.min(u, 1.055);
    const b = C.pitchPos(pc, uu);
    ballP = pj(BAT_CAM, b.x, b.y, b.z); shadowP = pj(BAT_CAM, b.x, 0.01, b.z);
    // 預告圈
    const mk = M.mode === 'online' ? 1 : M.D.marker;
    if (isUserBat && ph === 'flight' && u < 1) {
      const show = mk === 2 ? clamp(u * 3, 0, 1) : mk === 1 ? clamp((u - 0.5) * 4, 0, 1) : 0;
      if (show > 0) {
        const X = zx(pc.fx), Y = zy(pc.fy), r = lerp(22, 9, clamp(u, 0, 1));
        ctx.strokeStyle = `rgba(255,230,120,${(0.7 * show).toFixed(2)})`; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = `rgba(255,230,120,${(0.25 * show).toFixed(2)})`; ctx.beginPath(); ctx.arc(X, Y, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  // 手套
  const mitt = (() => {
    if (isUserPitch && (ph === 'ready' || ph === 'windup')) return M.aim;
    if (pc && pc.tRel != null && (ph === 'flight' || ph === 'after')) { const u = (now - pc.tRel) / pc.T; if (u > 0.82 || ph === 'after') return { x: pc.fx, y: pc.fy }; }
    return null;
  })();
  if (ballP && ballP.cz > 6.2) drawShadowBall(ballP, shadowP, now);
  const bf = drawBatterFig(M, now, bat);
  if (mitt) drawMitt(zx(mitt.x), zy(mitt.y) + 6, isUserPitch && ph === 'ready');
  if (ballP && ballP.cz <= 6.2) drawShadowBall(ballP, shadowP, now);
  // 擊出瞬間：球飛出去
  if ((ph === 'contact') && M.out && M.out.play) {
    const t = now - M.out.t0;
    const b = C.ballAt(M.out.play, t), p = pj(BAT_CAM, b.x, b.y, b.z), sh = pj(BAT_CAM, b.x, 0.02, b.z);
    if (sh && sh.cz > 1) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(sh.x, sh.y, Math.max(2, sh.s * 0.06), Math.max(1, sh.s * 0.02), 0, 0, Math.PI * 2); ctx.fill(); }
    if (p) drawBallAt(p, clamp(p.s * 0.05, 2.5, 16), true);
    if (t < 0.12) { // 擊球火花
      const cx = zx(M.pitch.fx), cy = zy(M.pitch.fy), k = 1 - t / 0.12;
      ctx.strokeStyle = `rgba(255,240,180,${k})`; ctx.lineWidth = 3;
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10); ctx.lineTo(cx + Math.cos(a) * (24 + 30 * (1 - k)), cy + Math.sin(a) * (24 + 30 * (1 - k))); ctx.stroke(); }
    }
  }
  // 打擊游標
  if (isUserBat && ['newBatter', 'ready', 'windup', 'flight', 'after'].includes(ph)) drawCursor(M, now);
  if (isUserPitch && (ph === 'ready')) drawAim(M, now);
  if (isUserPitch) drawMeterResult(M);
}
function drawShadowBall(p, sh, now) {
  if (sh) { ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.ellipse(sh.x, sh.y, Math.max(2, sh.s * 0.05), Math.max(0.8, sh.s * 0.016), 0, 0, Math.PI * 2); ctx.fill(); }
  const r = clamp(p.s * 0.037, 2.2, 14);
  // 殘影
  App.trail.push({ x: p.x, y: p.y, r, t: now });
  App.trail = App.trail.filter(q => now - q.t < 0.07);
  for (const q of App.trail) { ctx.fillStyle = `rgba(255,255,255,${(0.18 * (1 - (now - q.t) / 0.07)).toFixed(2)})`; ctx.beginPath(); ctx.arc(q.x, q.y, q.r * 0.9, 0, Math.PI * 2); ctx.fill(); }
  drawBallAt(p, r, true);
}
function drawMitt(x, y, aiming) {
  ctx.save(); ctx.translate(x, y);
  ctx.globalAlpha = aiming ? 0.9 : 0.85;
  ctx.fillStyle = '#7b4a1f'; ctx.strokeStyle = '#2f1a08'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(0, 4, 26, 24, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#a3683a'; ctx.beginPath(); ctx.ellipse(0, 2, 15, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3d220c'; ctx.lineWidth = 1.5; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 8, -18); ctx.lineTo(i * 6, -8); ctx.stroke(); }
  ctx.restore(); ctx.globalAlpha = 1;
}
function drawCursor(M, now) {
  const { rx, ry } = C.cursorRadii(M), ec = C.effCursor(M);
  const x = zx(ec.x), y = zy(ec.y), Rx = rx * zoneS, Ry = ry * zoneS;
  const loading = App.load.on && M.strong, power = M.strong;
  const col = power ? '#ff4a3a' : '#ffd23f';
  ctx.save();
  if (loading) { // 蓄力光暈
    const pulse = 0.5 + 0.5 * Math.sin(now * 18);
    ctx.fillStyle = `rgba(255,80,50,${(0.12 + 0.1 * pulse).toFixed(2)})`; ctx.beginPath(); ctx.ellipse(x, y, Rx * 1.35, Ry * 1.35, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = rgba(col, 0.14);
  ctx.strokeStyle = 'rgba(20,10,0,.55)'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.ellipse(x, y, Rx, Ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = 3.5; ctx.stroke();
  // 中心甜蜜點（內圈）
  ctx.strokeStyle = rgba(col, 0.75); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(x, y, Rx * 0.4, Ry * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (loading) txt('蓄力中・球進壘時放開！', x, y - Ry - 14, 14, '#ff7a6a', 'center', { stroke: 4 });
  else if (power && M.swing) txt('強振！', x, y - Ry - 14, 16, '#ff7a6a', 'center', { stroke: 4 });
  else if (M.assist === 2 && M.phase === 'flight') txt('自動', x, y + Ry + 12, 11, 'rgba(255,230,140,.85)', 'center', { stroke: 3 });
}
function drawTargetMark(x, y, col, r) {
  ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * (r - 6), y + dy * (r - 6)); ctx.lineTo(x + dx * (r + 8), y + dy * (r + 8)); } ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
}
function drawAim(M, now) {
  const pit = C.curPitcher(M);
  const tgt = M.meter ? M.meter.tgt : M.aim, x = zx(tgt.x), y = zy(tgt.y);
  drawTargetMark(x, y, 'rgba(120,220,255,.95)', 16);
  // 球路預覽（變化方向）
  const PT = PITCHES[M.pitchSel], hand = pit.hand === 'L' ? -1 : 1;
  const bx = PT.bx * hand, by = PT.by;
  if (Math.hypot(bx, by) > 0.05 && !M.meter) {
    const sx = zx(tgt.x - bx * 0.7), sy = zy(tgt.y - by * 0.7);
    ctx.strokeStyle = 'rgba(120,220,255,.55)'; ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx, (sy + y) / 2, x, y); ctx.stroke(); ctx.setLineDash([]);
  }
  if (M.meter) {
    const m = M.meter, sz = C.meterRing(m), q = C.meterQ(sz);
    const col = q > 0.85 ? '#4be38a' : q > 0.45 ? '#ffd23f' : '#ff6a4a';
    // 目標圈（要對準的大小）
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.stroke();
    // 脈動外圈
    const R = 15 + sz * 62;
    ctx.fillStyle = rgba(col, 0.12); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
    if (q > 0.85) { ctx.strokeStyle = 'rgba(75,227,138,.5)'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
    // 剩餘時間
    const left = 1 - clamp(m.t / m.T, 0, 1);
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 84, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
    // 準度條（右側）
    const bx0 = 690, by0 = 300, bh = 120;
    ctx.fillStyle = 'rgba(6,10,22,.75)'; rrect(bx0 - 6, by0 - 22, 34, bh + 30, 8); ctx.fill();
    txt('準度', bx0 + 11, by0 - 11, 11, '#cfe3ff', 'center', { w: 800 });
    ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(bx0 + 4, by0, 14, bh);
    ctx.fillStyle = col; ctx.fillRect(bx0 + 4, by0 + bh * (1 - q), 14, bh * q);
  }
}
function drawMeterResult(M) {
  const r = M.lastMeter; if (!r) return;
  const age = M.time - r.t; if (age > 1.3) return;
  const [t, c] = r.mq > 0.85 ? ['完美！球速與變化提升', '#4be38a'] : r.mq > 0.5 ? ['不錯', '#ffd23f'] : ['偏了…', '#ff8a6a'];
  ctx.globalAlpha = clamp((1.3 - age) / 0.3, 0, 1);
  txt(t, 480, 440, 20, c, 'center', { stroke: 5 });
  ctx.globalAlpha = 1;
}
// 擊球數據（擊球初速／仰角）
function drawExitInfo(M, now) {
  const o = M.out; if (!o || o.k !== 'contact' || !o.bb || o.foul) return;
  const bb = o.bb, kmh = Math.round(bb.v * 3.6), th = Math.round(bb.theta);
  const hard = bb.q > 0.72;
  const age = now - (o.t0 || now), k = ease(clamp(age / 0.25, 0, 1));
  ctx.save(); ctx.globalAlpha = k;
  const w = 300, x = 480 - w / 2, y = 62;
  ctx.fillStyle = 'rgba(6,10,22,.82)'; rrect(x, y, w, 46, 12); ctx.fill();
  if (hard) { ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 2.5; ctx.stroke(); }
  txt('擊球初速', x + 16, y + 15, 11, '#9fb0d0', 'left', { w: 800 });
  txt(`${kmh}`, x + 16, y + 33, 22, hard ? '#ffb35a' : '#fff', 'left');
  txt('km/h', x + 16 + ctx.measureText(`${kmh}`).width + 4, y + 36, 11, '#9fb0d0', 'left', { w: 700 });
  txt('仰角', x + 170, y + 15, 11, '#9fb0d0', 'left', { w: 800 });
  txt(`${th}°`, x + 170, y + 33, 22, '#fff', 'left');
  txt(hard ? '強勁！' : bb.q > 0.45 ? '紮實' : '軟弱', x + w - 14, y + 24, 15, hard ? '#ff9a3c' : bb.q > 0.45 ? '#7dffb0' : '#9fb0d0', 'right');
  ctx.restore();
}
// 氣勢圖示：lv -2..2
function drawMojo(x, y, lv, sz) {
  sz = sz || 1;
  if (lv > 0) {
    for (let i = 0; i < lv; i++) {
      const fx = x + i * 13 * sz, fy = y;
      ctx.fillStyle = '#ff5a1f'; ctx.beginPath(); ctx.moveTo(fx, fy - 9 * sz); ctx.quadraticCurveTo(fx + 7 * sz, fy - 1 * sz, fx + 4 * sz, fy + 5 * sz); ctx.quadraticCurveTo(fx, fy + 8 * sz, fx - 4 * sz, fy + 5 * sz); ctx.quadraticCurveTo(fx - 7 * sz, fy - 1 * sz, fx, fy - 9 * sz); ctx.fill();
      ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(fx, fy + 2.5 * sz, 2.5 * sz, 3.5 * sz, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (lv < 0) {
    for (let i = 0; i < -lv; i++) {
      const fx = x + i * 13 * sz, fy = y;
      ctx.fillStyle = '#6ec6ff'; ctx.beginPath(); ctx.moveTo(fx - 5 * sz, fy - 4 * sz); ctx.lineTo(fx + 5 * sz, fy - 4 * sz); ctx.lineTo(fx, fy + 6 * sz); ctx.closePath(); ctx.fill();
    }
  }
}
function drawNotes(M) {
  App.notes = App.notes.filter(n => M.time - n.t < 2.6);
  App.notes.forEach((n, i) => {
    const age = M.time - n.t, a = clamp(Math.min(age / 0.2, (2.6 - age) / 0.4), 0, 1);
    ctx.globalAlpha = a;
    const y = 232 + i * 30, x = lerp(-260, 12, ease(clamp(age / 0.25, 0, 1)));
    ctx.fillStyle = 'rgba(6,10,22,.8)'; rrect(x, y, 250, 26, 8); ctx.fill();
    ctx.fillStyle = n.color; ctx.fillRect(x, y, 5, 26);
    drawMojo(x + 18, y + 14, n.up ? 1 : -1, 0.8);
    txt(n.text, x + 32, y + 13, 13, '#fff', 'left', { w: 800 });
    ctx.globalAlpha = 1;
  });
}

// ───────────────────────── 繪製：轉播視角（球場全景） ─────────────────────────
function drawFieldView(M, now, opts) {
  opts = opts || {};
  const homeT = M ? M.sides[1].team : TEAMS[App.titleTeam || 0], awayT = M ? M.sides[0].team : TEAMS[((App.titleTeam || 0) + 3) % 6];
  const play = opts.play;
  let tx = 0, tz = 48;
  if (play) {
    const b = C.ballAt(play, play.t);
    tx = clamp(b.x * 0.45, -30, 30); tz = clamp(lerp(42, b.z * 0.75 + 12, 0.8), 36, 82);
  }
  App.camT.x += (tx - App.camT.x) * 0.06; App.camT.z += (tz - App.camT.z) * 0.06;
  const c = fieldCam(App.camT.x, App.camT.z, opts.orbit || 0, opts.back, opts.up);
  drawSky(now);
  drawStadium(c, homeT, awayT, { t: now, cheer: opts.cheer });
  if (!M) return c;
  const fld = play ? C.fldSide(M) : M.sides[1], fUni = uniform(fld.team, fld === M.sides[1]);
  const bUni = uniform(C.batSide(M).team, M.half === 1);
  const items = [];
  // 野手
  for (const k of FIELDERS) {
    const p = play ? C.fielderAt(play, k, play.t) : FPOS[k];
    const mv = play && play.moves[k];
    const running = mv && play.t > mv[0].t && play.t < mv[mv.length - 1].t;
    items.push({ x: p.x, z: p.z, col: fUni, run: running });
  }
  // 跑者
  if (play) {
    const done = new Set();
    for (const r of play.runners) {
      const q = C.runnerAt(r, play.t);
      if (q.fade <= 0) continue;
      items.push({ x: q.x + 0.8, z: q.z, col: { jersey: bUni.jersey, pants: bUni.pants, cap: bUni.helmet }, run: q.running, alpha: q.fade, scale: 2.4 });
      done.add(r.from);
    }
    for (let b = 1; b <= 3; b++) if (M.bases[b - 1] && !done.has(b)) items.push({ x: BASE[b].x + 0.8, z: BASE[b].z, col: { jersey: bUni.jersey, pants: bUni.pants, cap: bUni.helmet }, scale: 2.4 });
  } else {
    for (let b = 1; b <= 3; b++) if (M.bases[b - 1]) items.push({ x: BASE[b].x + 0.8, z: BASE[b].z, col: { jersey: bUni.jersey, pants: bUni.pants, cap: bUni.helmet }, scale: 2.4 });
  }
  const withD = items.map(it => { const p = pj(c, it.x, 0, it.z); return { it, d: p ? p.cz : -1 }; }).filter(o => o.d > 0).sort((a, b) => b.d - a.d);
  for (const o of withD) miniFig(c, o.it.x, o.it.z, o.it.col, { scale: o.it.scale || 2.3, run: o.it.run, t: now, alpha: o.it.alpha });
  // 球
  if (play) {
    const b = C.ballAt(play, play.t);
    const sh = pj(c, b.x, 0.05, b.z), p = pj(c, b.x, b.y, b.z);
    if (sh) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(sh.x, sh.y, Math.max(3, sh.s * 0.45), Math.max(1.4, sh.s * 0.16), 0, 0, Math.PI * 2); ctx.fill(); }
    if (p) {
      // 軌跡
      if (!App.ftrail || App.ftrailPlay !== play) { App.ftrail = []; App.ftrailPlay = play; }
      App.ftrail.push({ x: p.x, y: p.y }); if (App.ftrail.length > 16) App.ftrail.shift();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.beginPath();
      App.ftrail.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke();
      if (sh && b.y > 1.5) { ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([]); }
      drawBallAt(p, clamp(p.s * 0.35, 3, 9), true);
    }
    // 傳球目標標示
    const tb = play.decided || !play.pick ? play.throwTo : (M.defSel && C.pitCtrl(M) === 'user' ? M.defSel : 0);
    if (tb && !play.steal) {
      const B = BASE[tb % 4], bp = pj(c, B.x, 0.05, B.z);
      if (bp) { const r = Math.max(8, bp.s * 2.2), pl = 0.6 + 0.4 * Math.sin(now * 8); ctx.strokeStyle = `rgba(255,210,63,${pl.toFixed(2)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(bp.x, bp.y, r, r * 0.42, 0, 0, Math.PI * 2); ctx.stroke(); }
    }
    // 出局／安全上壘字樣
    for (const q of play.pops) {
      if (play.t < q.t || play.t > q.t + 1.6) continue;
      const pp = pj(c, q.x, 6, q.z); if (!pp) continue;
      const k = (play.t - q.t) / 1.6;
      ctx.globalAlpha = 1 - k * k;
      txt(q.text, pp.x, pp.y - k * 20, 26, q.c, 'center', { stroke: 5 });
      ctx.globalAlpha = 1;
    }
  }
  return c;
}

// ───────────────────────── HUD ─────────────────────────
function drawScorebug(M) {
  ctx.save(); ctx.translate(10, 8); ctx.scale(0.8, 0.8);
  drawScorebugInner(M);
  ctx.restore();
}
function drawScorebugInner(M) {
  const x = 0, y = 0;
  ctx.fillStyle = 'rgba(6,10,22,.82)'; rrect(x, y, 342, 66, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.lineWidth = 1; ctx.stroke();
  for (let i = 0; i < 2; i++) {
    const s = M.sides[i], yy = y + 6 + i * 28;
    ctx.fillStyle = s.team.c1; rrect(x + 6, yy, 112, 24, 5); ctx.fill();
    txt(s.team.short, x + 14, yy + 12.5, 15, '#fff', 'left', { stroke: 3, sc: 'rgba(0,0,0,.45)' });
    if (M.userSide === i) txt(App.mode === 'online' ? '我' : '玩家', x + 110, yy + 12.5, 11, '#fff', 'right', { w: 700 });
    if (M.half === i && M.phase !== 'final') { ctx.fillStyle = '#ffe066'; ctx.beginPath(); ctx.moveTo(x + 122, yy + 7); ctx.lineTo(x + 130, yy + 12); ctx.lineTo(x + 122, yy + 17); ctx.fill(); }
    txt(String(s.R), x + 150, yy + 13, 22, '#fff', 'center');
  }
  // 局數
  txt((M.half === 0 ? '▲' : '▼') + M.inning, x + 194, y + 24, 18, '#ffe066', 'center');
  txt(`共${M.cfg.innings}局`, x + 194, y + 47, 11, '#aab', 'center', { w: 700 });
  // 壘包
  const bx = x + 280, by = y + 24;
  const dia = (cx, cy, on) => { ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4); ctx.fillStyle = on ? '#ffd23f' : 'rgba(255,255,255,.15)'; ctx.strokeStyle = on ? '#fff3b0' : 'rgba(255,255,255,.4)'; ctx.lineWidth = 1.5; ctx.fillRect(-6, -6, 12, 12); ctx.strokeRect(-6, -6, 12, 12); ctx.restore(); };
  dia(bx + 14, by + 2, !!M.bases[0]); dia(bx, by - 11, !!M.bases[1]); dia(bx - 14, by + 2, !!M.bases[2]);
  // B S O 一排
  const dots = (label, n, max, col, x0) => { txt(label, x0, y + 52, 11, '#cfd6e6', 'center', { w: 800 }); for (let i = 0; i < max; i++) { ctx.fillStyle = i < n ? col : 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.arc(x0 + 11 + i * 10, y + 52, 3.8, 0, Math.PI * 2); ctx.fill(); } };
  dots('B', M.balls, 3, '#4be38a', x + 222); dots('S', M.strikes, 2, '#ffd23f', x + 266); dots('O', M.outs, 2, '#ff5a4a', x + 302);
  // 投手
  const fld = C.fldSide(M), p = C.curPitcher(M);
  ctx.fillStyle = 'rgba(6,10,22,.7)'; rrect(x, y + 70, 342, 22, 8); ctx.fill();
  txt(`投手 ${p.name} #${p.num}`, x + 10, y + 81, 12, '#e8eefc', 'left', { w: 700 });
  drawMojo(x + 20 + ctx.measureText(`投手 ${p.name} #${p.num}`).width, y + 81, C.pitMojo(M), 0.75);
  txt(`用球數 ${fld.pc}`, x + 200, y + 81, 12, '#e8eefc', 'left', { w: 700 });
  const st = 1 - C.fatigue(fld) * 0.9 - Math.min(1, fld.pc / Math.max(1, p.sta + 30)) * 0.1;
  ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(x + 290, y + 77, 42, 7);
  ctx.fillStyle = st > 0.6 ? '#4be38a' : st > 0.3 ? '#ffd23f' : '#ff5a4a'; ctx.fillRect(x + 290, y + 77, 42 * clamp(st, 0.05, 1), 7);
}
function drawBatterStrip(M) {
  const s = C.batSide(M), b = C.curBatter(M), st = s.bs[s.order], x = 12, y = 476;
  ctx.fillStyle = 'rgba(6,10,22,.78)'; rrect(x, y, 350, 32, 8); ctx.fill();
  ctx.fillStyle = s.team.c1; rrect(x, y, 44, 32, 8); ctx.fill(); ctx.fillRect(x + 36, y, 8, 32);
  txt(String(b.num), x + 22, y + 16, 17, '#fff', 'center', { stroke: 3, sc: 'rgba(0,0,0,.4)' });
  txt(b.name, x + 54, y + 16, 16, '#fff', 'left');
  drawMojo(x + 336, y + 16, C.batMojo(M), 0.9);
  txt(`${b.hand === 'L' ? '左打' : '右打'}　打擊率 ${b.avg}　今日 ${st.AB} 打數 ${st.H} 安打`, x + 58 + ctx.measureText(b.name).width, y + 17, 12, '#cfe0ff', 'left', { w: 700 });
}
function drawBatterCard(M, slideK) {
  const s = C.batSide(M), b = C.curBatter(M), st = s.bs[s.order];
  const x = lerp(-440, 14, ease(clamp(slideK, 0, 1))), y = 452;
  ctx.fillStyle = 'rgba(6,10,22,.86)'; rrect(x, y, 416, 74, 10); ctx.fill();
  ctx.fillStyle = s.team.c1; rrect(x, y, 70, 74, 10); ctx.fill(); ctx.fillRect(x + 60, y, 10, 74);
  txt(String(b.num), x + 35, y + 30, 30, '#fff', 'center', { stroke: 3, sc: 'rgba(0,0,0,.4)' });
  txt(`第${s.order + 1}棒`, x + 35, y + 58, 13, '#fff', 'center', { w: 800 });
  txt(b.name, x + 84, y + 24, 24, '#fff', 'left');
  txt(`${C.POS_NAME[b.pos]}・${b.hand === 'L' ? '左打' : '右打'}`, x + 84 + ctx.measureText(b.name).width + 10, y + 26, 13, '#9fb0d0', 'left', { w: 700 });
  txt(`打擊率 ${b.avg}   全壘打 ${b.hr}   今日 ${st.AB} 打數 ${st.H} 安打`, x + 84, y + 54, 13, '#cfe0ff', 'left', { w: 700 });
  const mj = C.batMojo(M);
  if (mj) { drawMojo(x + 300, y + 22, mj, 0.9); txt(`氣勢 ${C.MOJO_NAME[mj + 2]}`, x + 300 + Math.abs(mj) * 12, y + 22, 11, mj > 0 ? '#ff9a3c' : '#7fd0ff', 'left', { w: 800 }); }
  // 能力
  const bars = [['巧', b.con], ['力', b.pow], ['速', b.spd]];
  bars.forEach(([k, v], i) => { const g = v >= 85 ? 'S' : v >= 75 ? 'A' : v >= 65 ? 'B' : v >= 55 ? 'C' : v >= 45 ? 'D' : 'E'; const col = { S: '#ff5a8a', A: '#ff9a3c', B: '#ffd23f', C: '#7ee081', D: '#6ec6ff', E: '#9aa' }[g]; txt(k, x + 380, y + 16 + i * 21, 12, '#9fb0d0', 'right', { w: 800 }); txt(g, x + 386, y + 16 + i * 21, 15, col, 'left'); });
}
function drawPitchInfo(M, now) {
  const pc = M.pitch; if (!pc || pc.tRel == null || now < pc.tPlate) return;
  const k = clamp(1 - (now - pc.tPlate - 2.2) / 0.4, 0, 1) * clamp((now - pc.tPlate) / 0.15, 0, 1); if (k <= 0) return;
  ctx.globalAlpha = k;
  const py = 56;
  ctx.fillStyle = 'rgba(6,10,22,.82)'; rrect(W - 170, py, 156, 56, 10); ctx.fill();
  txt(`${pc.kmh}`, W - 108, py + 28, 30, '#fff', 'right');
  txt('km/h', W - 102, py + 34, 13, '#9fb0d0', 'left', { w: 700 });
  txt(pc.name, W - 22, py + 16, 15, '#ffd23f', 'right');
  ctx.globalAlpha = 1;
}
// 本打席的進壘位置（電視轉播的好球帶追蹤）
const PK_COL = { ball: '#4be38a', strike: '#ff5a4a', whiff: '#ff5a4a', foul: '#ffd23f', inplay: '#5ab0ff' };
function drawPitchTrack(M) {
  const log = M.abLog; if (!log || !log.length) return;
  const x = 12, y = 92, w = 92, h = 112;
  ctx.fillStyle = 'rgba(6,10,22,.7)'; rrect(x, y, w, h, 8); ctx.fill();
  txt('本打席進壘點', x + w / 2, y + 11, 10, '#9fb0d0', 'center', { w: 800 });
  const sc = 92, cx = x + w / 2, cy = y + 66;
  const X = v => cx + v * sc, Y = v => cy - (v - (ZONE.y0 + ZONE.y1) / 2) * sc;
  ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(X(-ZONE.x), Y(ZONE.y1), ZONE.x * 2 * sc, (ZONE.y1 - ZONE.y0) * sc);
  ctx.save(); ctx.beginPath(); ctx.rect(x + 2, y + 18, w - 4, h - 20); ctx.clip();
  log.forEach((p, i) => {
    const px = clamp(X(p.x), x + 9, x + w - 9), py = clamp(Y(p.y), y + 26, y + h - 9);
    ctx.fillStyle = PK_COL[p.k] || '#fff'; ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1; ctx.stroke();
    txt(String(i + 1), px, py + 0.5, 9, '#0b1020', 'center', { w: 900 });
  });
  ctx.restore();
}
function fbText(M) {
  const f = M.fb; if (!f || !f.swung) return null;
  const late = f.dt, w = f.win, a = Math.abs(late);
  let tm, tc;
  if (a < Math.max(0.022, w * 0.18)) { tm = '時機完美'; tc = '#7dffb0'; }
  else if (a < w * 0.55) { tm = late < 0 ? '稍早' : '稍晚'; tc = '#ffe066'; }
  else if (a < w) { tm = late < 0 ? '太早' : '太晚'; tc = '#ffb35a'; }
  else { tm = late < 0 ? '太早了' : '太晚了'; tc = '#ff7a6a'; }
  if (a >= 0.005) tm += `（${late < 0 ? '早' : '晚'} ${a.toFixed(2)} 秒）`;
  let pos = '';
  const d2 = f.dxn * f.dxn + f.dyn * f.dyn;
  if (!f.hit && a < w && d2 > 1) {
    const vert = Math.abs(f.dyn) >= Math.abs(f.dxn);
    pos = vert ? (f.dyn > 0 ? '球比游標高' : '球比游標低') : (f.dxn > 0 ? '球在游標右邊' : '球在游標左邊');
  } else if (f.hit && !f.foul) pos = f.q > 0.7 ? '紮實擊中！' : f.q > 0.4 ? '擊中' : '打到球棒邊緣';
  else if (f.hit && f.foul) pos = a >= w * 0.55 ? (late < 0 ? '拉得太早，打成界外' : '太晚，打成界外') : '擦棒';
  return { tm, tc, pos };
}
function drawSwingFeedback(M, now) {
  const f = M.fb; if (!f || !f.swung) return;
  const age = M.time - f.t; if (age > 1.9) return;
  const r = fbText(M); if (!r) return;
  ctx.globalAlpha = clamp((1.9 - age) / 0.3, 0, 1);
  const y = 432;
  ctx.fillStyle = 'rgba(6,10,22,.72)'; rrect(330, y - 17, 300, r.pos ? 44 : 30, 10); ctx.fill();
  txt(r.tm, 480, y - 2, 16, r.tc, 'center');
  if (r.pos) txt(r.pos, 480, y + 17, 13, '#dfe8ff', 'center', { w: 800 });
  ctx.globalAlpha = 1;
}
// 畫面底部操作提示：深色底，避免和白色本壘板混在一起
function hint(text, size) {
  ctx.font = F(size, 800);
  const w = ctx.measureText(text).width + 28, y = 514;
  ctx.fillStyle = 'rgba(6,10,22,.82)'; rrect(480 - w / 2, y, w, 24, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.lineWidth = 1; ctx.stroke();
  txt(text, 480, y + 12.5, size, '#ffe9a8', 'center', { w: 800 });
}
function drawCall(M, now) {
  const c = M.call; if (!c) return;
  const age = now - c.t; if (age > 1.1) return;
  const k = ease(clamp(age / 0.15, 0, 1)), a = clamp(1.6 - age * 1.5, 0, 1);
  ctx.globalAlpha = a;
  txt(c.text, 480, 104, 38 * (0.6 + 0.4 * k), c.color, 'center', { stroke: 7 });
  ctx.globalAlpha = 1;
}
function drawBanner(M, now) {
  const b = M.banner; if (!b || M.phase !== 'result') return;
  const age = M.pt, k = ease(clamp(age / 0.25, 0, 1));
  const big = b.long ? 74 : 54;
  ctx.save(); ctx.translate(480, 210); ctx.scale(0.5 + 0.5 * k, 0.5 + 0.5 * k);
  ctx.fillStyle = 'rgba(0,0,0,.45)'; rrect(-300, -55, 600, b.sub ? 125 : 105, 20); ctx.fill();
  const g = ctx.createLinearGradient(0, -40, 0, 40);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, b.color);
  txt(b.text, 0, 0, big, g, 'center', { stroke: 9, sc: 'rgba(10,10,30,.9)' });
  if (b.sub) txt(b.sub, 0, 52, 26, '#ffe066', 'center', { stroke: 5 });
  ctx.restore();
}
function drawLineScore(M, x, y, w) {
  const n = Math.max(M.cfg.innings, M.inning);
  const cw = Math.min(n <= 5 ? 56 : 40, (w - 240) / n);
  ctx.fillStyle = 'rgba(6,10,22,.9)'; rrect(x, y, w, 96, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.stroke();
  for (let i = 0; i < n; i++) txt(String(i + 1), x + 120 + i * cw + cw / 2, y + 18, 13, '#9fb0d0', 'center', { w: 800 });
  ['R', 'H', 'E'].forEach((s, j) => txt(s, x + 130 + n * cw + j * 30, y + 18, 13, '#ffd23f', 'center'));
  for (let r = 0; r < 2; r++) {
    const s = M.sides[r], yy = y + 46 + r * 30;
    ctx.fillStyle = s.team.c1; rrect(x + 10, yy - 12, 100, 24, 5); ctx.fill();
    txt(s.team.short, x + 60, yy, 15, '#fff', 'center', { stroke: 3, sc: 'rgba(0,0,0,.4)' });
    for (let i = 0; i < n; i++) {
      const v = s.line[i];
      const cur = i === M.inning - 1 && M.half === r && M.phase !== 'final' && M.phase !== 'halfEnd';
      txt(v == null ? (cur ? String(M.halfRuns) : '') : String(v), x + 120 + i * cw + cw / 2, yy, 16, cur ? '#ffe066' : '#fff', 'center');
    }
    [s.R, s.H, s.E].forEach((v, j) => txt(String(v), x + 130 + n * cw + j * 30, yy, 17, '#fff', 'center'));
  }
}

// ───────────────────────── 按鈕（畫面內） ─────────────────────────
function btn(id, x, y, w, h, label, opt) {
  opt = opt || {};
  const focus = App.buttons.length === App.focus && !App.touch && opt.nav !== false;
  App.buttons.push({ id, x, y, w, h, on: opt.on, nav: opt.nav !== false, dis: opt.dis });
  const hot = focus || opt.sel;
  ctx.globalAlpha = opt.dis ? 0.35 : 1;
  const edge = focus ? '#ffd23f' : opt.sel ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.25)';
  const base = opt.color || '#24304d';
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, shade(base.startsWith('#') ? base : '#24304d', hot ? 0.25 : 0.08)); g.addColorStop(1, shade(base.startsWith('#') ? base : '#24304d', hot ? 0 : -0.2));
  ctx.fillStyle = g; rrect(x, y, w, h, opt.r || 12); ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = focus ? 3.5 : hot ? 2.5 : 1.5; ctx.stroke();
  if (label) txt(label, x + w / 2, y + h / 2 + 1, opt.size || 20, opt.tc || '#fff', 'center', { stroke: opt.stroke || 0 });
  ctx.globalAlpha = 1;
}
function roundBtn(id, x, y, r, label, col, opt) {
  opt = opt || {};
  App.buttons.push({ id, x: x - r, y: y - r, w: r * 2, h: r * 2, nav: false, hold: opt.hold });
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, rgba(col, 0.85)); g.addColorStop(1, rgba(col, 0.4));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = opt.lit ? '#fff' : 'rgba(255,255,255,.55)'; ctx.lineWidth = opt.lit ? 4 : 2; ctx.stroke();
  txt(label, x, y + 1, opt.size || r * 0.5, '#fff', 'center', { stroke: 4 });
}

// ───────────────────────── 場景 ─────────────────────────
function teamCard(i, x, y, w, h, sel, dis, extra) {
  const T = TEAMS[i], R0 = ROSTERS[i];
  App.buttons.push({ id: 'team' + i, x, y, w, h, nav: true, dis });
  const focus = App.buttons.length - 1 === App.focus && !App.touch;
  ctx.globalAlpha = dis ? 0.3 : 1;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, shade(T.c1, 0.1)); g.addColorStop(1, shade(T.c1, -0.45));
  ctx.fillStyle = g; rrect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = focus || sel ? '#ffd23f' : 'rgba(255,255,255,.3)'; ctx.lineWidth = focus || sel ? 4 : 1.5; ctx.stroke();
  // 隊徽（圓形 + 字）
  const ex = x + 48, ey = y + h / 2;
  ctx.fillStyle = T.c2; ctx.beginPath(); ctx.arc(ex, ey, 32, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(T.c1, -0.2); ctx.beginPath(); ctx.arc(ex, ey, 27, 0, Math.PI * 2); ctx.fill();
  txt(T.emblem, ex, ey + 2, 30, T.c2 === '#151515' ? '#F5B30A' : T.c2, 'center');
  txt(T.name, x + 92, y + 30, T.name.length > 6 ? 18 : 22, '#fff', 'left', { stroke: 3, sc: 'rgba(0,0,0,.35)' });
  txt(T.en, x + 92, y + 54, 12, 'rgba(255,255,255,.75)', 'left', { w: 800 });
  txt('主場：' + T.stadium, x + 92, y + 74, 12, 'rgba(255,255,255,.85)', 'left', { w: 700 });
  const rt = teamRating(i);
  const bar = (lab, v, yy) => { txt(lab, x + 92, yy, 12, '#fff', 'left', { w: 800 }); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x + 122, yy - 4, 90, 8); ctx.fillStyle = '#ffd23f'; ctx.fillRect(x + 122, yy - 4, 90 * v, 8); };
  bar('打擊', rt.bat, y + h - 34); bar('投手', rt.pit, y + h - 18);
  const r = App.rec[T.id];
  if (r && extra !== false) txt(`${r.w}勝${r.l}敗${r.t ? r.t + '和' : ''}`, x + w - 12, y + 20, 12, '#fff', 'right', { w: 800 });
  ctx.globalAlpha = 1;
}
const RATINGS = (() => {
  const raw = ROSTERS.map(R0 => ({ bat: R0.batters.reduce((a, b) => a + b.con + b.pow + b.eye * 0.5, 0), pit: R0.pitchers.reduce((a, p, i) => a + (p.ctl + (p.velo - 135) * 2.5) * (i === 0 ? 2 : 1), 0) }));
  const norm = k => { const v = raw.map(r => r[k]), lo = Math.min(...v), hi = Math.max(...v); return v.map(x => 0.5 + 0.42 * (x - lo) / Math.max(1, hi - lo)); };
  const b = norm('bat'), p = norm('pit');
  return raw.map((_, i) => ({ bat: b[i], pit: p[i] }));
})();
function teamRating(i) { return RATINGS[i]; }
function drawTitle(now) {
  App.titleTeam = App.titleTeam == null ? Math.floor(Math.random() * 6) : App.titleTeam;
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42, cheer: true });
  ctx.fillStyle = 'rgba(3,6,18,.45)'; ctx.fillRect(0, 0, W, H);
  // 標題
  ctx.save(); ctx.translate(480, 150);
  const g = ctx.createLinearGradient(0, -50, 0, 40); g.addColorStop(0, '#fff6c2'); g.addColorStop(0.5, '#ffd23f'); g.addColorStop(1, '#ff8a2a');
  txt('中職熱血棒球', 0, 0, 76, g, 'center', { stroke: 12, sc: '#0a0f24' });
  txt('CPBL 粉絲自製棒球遊戲', 0, 60, 20, '#cfe3ff', 'center', { stroke: 4, w: 800 });
  ctx.restore();
  // 六隊色條
  TEAMS.forEach((T, i) => { ctx.fillStyle = T.c1; ctx.fillRect(330 + i * 50, 238, 46, 6); });
  App.buttons = [];
  btn('solo', 360, 280, 240, 56, '單機對戰', { color: '#c8462a', size: 24 });
  btn('online', 360, 348, 240, 56, '連線對戰', { color: '#1f5fb0', size: 24 });
  btn('help', 360, 416, 240, 46, '操作說明', { size: 18 });
  txt('球隊名稱與代表色屬於各職棒球團；球員均為虛構人物。', 480, 515, 12, 'rgba(255,255,255,.45)', 'center', { w: 700 });
  if (App.help) drawHelp();
}
function drawHelp() {
  App.buttons = [];
  ctx.fillStyle = 'rgba(3,6,18,.9)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(20,28,50,.95)'; rrect(110, 50, 740, 430, 18); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.stroke();
  txt('操作說明', 480, 90, 30, '#ffd23f');
  const L = [
    ['⚾ 打擊', '點一下＝輕打（游標大）；投球前按住、球進壘時放開＝強振（力量大）'],
    ['', '「自動瞄準」只要抓時機；每次揮棒後會告訴你早／晚和偏哪裡'],
    ['', '手機：在畫面上拖曳移動游標，按右下「揮棒」'],
    ['', '球比游標高 → 高飛球；球比游標低 → 滾地球；太早拉打、太晚推打'],
    ['🎯 投球', '選球種、瞄準後點一下鎖定位置；外圈會縮小又放大，縮到最小時再點一下出手'],
    ['', '外圈越小越準、球越快變化越大；控球差或體力下降時外圈跳得越快　🔥 氣勢越高能力越好'],
    ['👀 看球', '球的影子、球變大的速度可判斷遠近；打擊熱血 66 以下有黃色預告圈'],
    ['🧤 守備', '球被接到前點右下的壘包（或方向鍵 →一壘 ↑二壘 ←三壘 ↓本壘）選擇傳球'],
    ['🏃 跑壘', 'Q 切換跑壘策略（保守／一般／積極）　F 下令盜壘（投球前）'],
    ['⏩ 其他', '球在場上時按住可加速　P／Esc 暫停　M 音效'],
  ];
  L.forEach((l, i) => { txt(l[0], 150, 132 + i * 30, 17, '#7fd0ff', 'left'); txt(l[1], 260, 132 + i * 30, 15, '#e8eefc', 'left', { w: 700 }); });
  btn('helpClose', 400, 430, 160, 40, '知道了', { color: '#c8462a' });
}
function drawTeamSel(now) {
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42 });
  ctx.fillStyle = 'rgba(3,6,18,.7)'; ctx.fillRect(0, 0, W, H);
  App.buttons = [];
  const guest = App.selFor === 'guest';
  txt(guest ? `房號 ${App.on.code}：選擇你的球隊` : App.selFor === 'host' ? '連線對戰：選擇你的球隊' : '選擇你的球隊', 480, 46, 30, '#fff', 'center', { stroke: 5 });
  if (guest) txt(`房主使用 ${TEAMS[App.on.hostTeam].name}　${App.on.cfg.innings} 局　熱血指數 打擊 ${App.on.cfg.bEgo}／投球 ${App.on.cfg.pEgo}`, 480, 80, 15, '#cfe3ff', 'center', { w: 700 });
  for (let i = 0; i < 6; i++) {
    const x = 40 + (i % 3) * 300, y = 105 + Math.floor(i / 3) * 175;
    teamCard(i, x, y, 280, 155, false, guest && i === App.on.hostTeam);
  }
  btn('back', 40, 470, 140, 44, '◀ 返回', { size: 18 });
}
function drawSetup(now) {
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42 });
  ctx.fillStyle = 'rgba(3,6,18,.72)'; ctx.fillRect(0, 0, W, H);
  App.buttons = [];
  const S = App.sel, host = App.selFor === 'host';
  txt(host ? '連線對戰：比賽設定' : '比賽設定', 480, 40, 28, '#fff', 'center', { stroke: 5 });
  // 我的球隊
  const T = TEAMS[S.user];
  ctx.fillStyle = shade(T.c1, -0.3); rrect(60, 75, 330, 120, 16); ctx.fill();
  txt('我的球隊', 225, 98, 15, '#ffe066');
  txt(T.name, 225, 138, T.name.length > 6 ? 26 : 32, '#fff', 'center', { stroke: 4 });
  txt(T.stadium, 225, 172, 13, '#dde', 'center', { w: 700 });
  txt('VS', 480, 135, 40, '#ffd23f', 'center', { stroke: 6 });
  if (!host) {
    const O = TEAMS[S.cpu];
    ctx.fillStyle = shade(O.c1, -0.3); rrect(570, 75, 330, 120, 16); ctx.fill();
    txt('對手（電腦）', 735, 98, 15, '#ffe066');
    txt(O.name, 735, 138, O.name.length > 6 ? 26 : 32, '#fff', 'center', { stroke: 4 });
    txt(O.stadium, 735, 172, 13, '#dde', 'center', { w: 700 });
    btn('oppPrev', 576, 120, 34, 40, '◀', { size: 18 }); btn('oppNext', 860, 120, 34, 40, '▶', { size: 18 });
  } else {
    ctx.fillStyle = 'rgba(40,50,80,.6)'; rrect(570, 75, 330, 120, 16); ctx.fill();
    txt('對手', 735, 98, 15, '#ffe066'); txt('由加入的玩家選擇', 735, 140, 20, '#cfe3ff', 'center', { w: 800 });
  }
  const row = (label, y, items, cur, id) => {
    txt(label, 148, y + 21, 18, '#cfe3ff', 'right', { w: 800 });
    items.forEach((it, i) => btn(id + i, 160 + i * 175, y, 160, 42, it, { sel: cur === i, color: cur === i ? '#c8462a' : '#24304d', size: 18 }));
  };
  const egoRow = (label, y, v, k, hint) => {
    txt(label, 148, y + 21, 18, '#cfe3ff', 'right', { w: 800 });
    btn('ego' + k + '-', 160, y, 44, 42, '−', { size: 24 });
    const bx = 214, bw = 360;
    App.buttons.push({ id: 'egobar' + k, x: bx, y, w: bw, h: 42, nav: false, bar: true });
    ctx.fillStyle = 'rgba(10,16,34,.85)'; rrect(bx, y + 12, bw, 18, 9); ctx.fill();
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, '#3fd17a'); g.addColorStop(0.5, '#ffd23f'); g.addColorStop(1, '#ff4a4a');
    ctx.fillStyle = g; rrect(bx, y + 12, Math.max(18, bw * v / 99), 18, 9); ctx.fill();
    const kx = bx + bw * v / 99;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1a2040'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(kx, y + 21, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    txt(String(v), kx, y + 22, 12, '#1a2040', 'center');
    btn('ego' + k + '+', 584, y, 44, 42, '＋', { size: 22 });
    txt(C.egoRank(v), 644, y + 14, 18, '#ffe066', 'left');
    txt(hint, 644, y + 33, 11, 'rgba(255,255,255,.6)', 'left', { w: 700 });
  };
  row('局數', 206, ['3 局', '5 局', '9 局'], [3, 5, 9].indexOf(S.innings), 'inn');
  egoRow('打擊熱血', 254, S.bEgo, 'b', '越高：球越快、游標越小');
  egoRow('投球熱血', 302, S.pEgo, 'p', '越高：電腦打者越強、準度條飄越快');
  row('打擊輔助', 350, C.ASSIST.map(a => a.name), S.assist, 'asst');
  row('攻守', 398, ['先攻（客隊）', '後攻（主隊）'], S.userHome ? 1 : 0, 'home');
  const AH = ['自己移動游標瞄準來球（最有挑戰性）', '游標會被球吸過去一半，自己再微調', '游標自動對準來球，只要抓揮棒時機（新手推薦）'];
  txt(`打擊輔助：${AH[S.assist]}`, 480, 454, 13, 'rgba(255,255,255,.7)', 'center', { w: 700 });
  btn('back', 60, 474, 150, 50, '◀ 返回', { size: 18 });
  btn('go', 330, 470, 300, 60, host ? '建立房間' : 'PLAY BALL！', { color: '#d6492a', size: 28 });
}
function drawHostWait(now) {
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42 });
  ctx.fillStyle = 'rgba(3,6,18,.75)'; ctx.fillRect(0, 0, W, H);
  App.buttons = [];
  const o = App.on;
  txt('連線對戰', 480, 70, 30, '#fff', 'center', { stroke: 5 });
  if (o.code) {
    txt('請對手在「連線對戰 → 加入房間」輸入房號', 480, 130, 18, '#cfe3ff', 'center', { w: 800 });
    ctx.fillStyle = 'rgba(20,28,50,.95)'; rrect(330, 160, 300, 120, 18); ctx.fill(); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3; ctx.stroke();
    txt(o.code.split('').join(' '), 480, 222, 72, '#ffd23f', 'center');
  }
  txt(o.status + (o.status ? '.'.repeat(1 + Math.floor(now * 2) % 3) : ''), 480, 320, 20, '#fff', 'center', { w: 800 });
  if (o.err) txt(o.err, 480, 360, 17, '#ff8a7a', 'center', { w: 800 });
  txt(`你：${TEAMS[o.hostTeam].name}　${o.cfg.innings} 局　熱血 ${o.cfg.bEgo}／${o.cfg.pEgo}　${o.cfg.userHome ? '後攻' : '先攻'}`, 480, 400, 15, '#cfe3ff', 'center', { w: 700 });
  btn('cancelOnline', 380, 440, 200, 50, '取消', { size: 20 });
}
function drawOnlineMenu(now) {
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42 });
  ctx.fillStyle = 'rgba(3,6,18,.7)'; ctx.fillRect(0, 0, W, H);
  App.buttons = [];
  txt('連線對戰', 480, 80, 34, '#fff', 'center', { stroke: 5 });
  txt('兩台裝置各自打開這個遊戲，一台建立房間、另一台輸入房號加入', 480, 125, 16, '#cfe3ff', 'center', { w: 700 });
  if (!Net.available()) txt('此版本沒有設定連線伺服器', 480, 160, 16, '#ff8a7a', 'center', { w: 800 });
  btn('host', 330, 180, 300, 70, '建立房間', { color: '#c8462a', size: 26, dis: !Net.available() });
  btn('join', 330, 270, 300, 70, '加入房間', { color: '#1f5fb0', size: 26, dis: !Net.available() });
  btn('back', 380, 380, 200, 50, '◀ 返回', { size: 18 });
}
function drawJoin(now) {
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42 });
  ctx.fillStyle = 'rgba(3,6,18,.78)'; ctx.fillRect(0, 0, W, H);
  App.buttons = [];
  const o = App.on;
  txt('輸入房號', 480, 50, 28, '#fff', 'center', { stroke: 5 });
  ctx.fillStyle = 'rgba(20,28,50,.95)'; rrect(340, 75, 280, 80, 14); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 2; ctx.stroke();
  for (let i = 0; i < 4; i++) { const ch = o.digits[i] || ''; txt(ch || '_', 380 + i * 66, 116, 46, ch ? '#ffd23f' : 'rgba(255,255,255,.3)'); }
  const pad = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'];
  pad.forEach((k, i) => btn('pad' + k, 360 + (i % 3) * 82, 170 + Math.floor(i / 3) * 62, 74, 54, k, { size: 24, color: k === 'OK' ? '#c8462a' : '#24304d', dis: k === 'OK' && o.digits.length < 4 }));
  txt(o.status, 480, 430, 16, '#fff', 'center', { w: 800 });
  if (o.err) txt(o.err, 480, 430, 16, '#ff8a7a', 'center', { w: 800 });
  btn('back', 60, 470, 140, 44, '◀ 返回', { size: 18 });
}
function drawGuestWait(now) {
  drawFieldView(null, now, { orbit: Math.sin(now * 0.08) * 0.4, back: 100, up: 42 });
  ctx.fillStyle = 'rgba(3,6,18,.75)'; ctx.fillRect(0, 0, W, H);
  App.buttons = [];
  const o = App.on;
  txt(`房號 ${o.code}`, 480, 160, 40, '#ffd23f', 'center', { stroke: 5 });
  txt(o.status + (o.status ? '.'.repeat(1 + Math.floor(now * 2) % 3) : ''), 480, 230, 22, '#fff', 'center', { w: 800 });
  if (o.err) txt(o.err, 480, 270, 17, '#ff8a7a', 'center', { w: 800 });
  btn('cancelOnline', 380, 400, 200, 50, '取消', { size: 20 });
}

// ── 比賽中 ──
function drawGame(now) {
  const M = App.M, ph = M.phase;
  App.buttons = [];
  const fieldPh = ph === 'play' || (ph === 'result' && M.play && M.banner && M.banner.kind) || ph === 'gameIntro' || ph === 'halfIntro' || ph === 'halfEnd' || ph === 'final';
  ctx.save();
  if (App.shake > 0) { const k = App.shake * 14; ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k); }
  if (fieldPh) {
    const play = (ph === 'play' || ph === 'result') ? M.play : null;
    const cheer = ph === 'result' && M.banner && (M.banner.kind === 'HR' || M.banner.kind === 'HIT');
    drawFieldView(M, now, { play, orbit: ph === 'gameIntro' || ph === 'final' ? Math.sin(now * 0.1) * 0.35 : ph === 'halfIntro' || ph === 'halfEnd' ? Math.sin(now * 0.1) * 0.2 : 0, cheer, back: play ? 92 : 100, up: play ? 50 : 44 });
    if (ph !== 'result' && ph !== 'play') { App.camT.x *= 0.95; }
  } else {
    if (M.play && ph !== 'result') M.play = null;
    drawBatView(M, now);
  }
  ctx.restore();
  drawFx(now);
  if (ph !== 'gameIntro' && ph !== 'final') drawScorebug(M);
  if (ph === 'contact' || ph === 'play') drawExitInfo(M, now);
  if (ph !== 'gameIntro' && ph !== 'final') drawNotes(M);
  // 階段專屬
  if (ph === 'gameIntro') {
    const A = M.sides[0].team, Hm = M.sides[1].team;
    const k = ease(clamp(M.pt / 0.5, 0, 1));
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(3,6,18,.6)'; ctx.fillRect(0, 150, W, 230);
    ctx.fillStyle = A.c1; ctx.fillRect(0, 150, W / 2, 6); ctx.fillStyle = Hm.c1; ctx.fillRect(W / 2, 150, W / 2, 6);
    txt(Hm.stadium, 480, 190, 20, '#cfe3ff', 'center', { w: 800 });
    txt(A.name, 260, 260, 38, '#fff', 'center', { stroke: 6 }); txt('客', 260, 305, 16, '#aab', 'center');
    txt('VS', 480, 260, 44, '#ffd23f', 'center', { stroke: 6 });
    txt(Hm.name, 700, 260, 38, '#fff', 'center', { stroke: 6 }); txt('主', 700, 305, 16, '#aab', 'center');
    txt('PLAY BALL!', 480, 350, 26, '#ffe066', 'center', { stroke: 4 });
    ctx.globalAlpha = 1;
  }
  if (ph === 'halfIntro') {
    const s = C.batSide(M), k = ease(clamp(M.pt / 0.4, 0, 1));
    ctx.save(); ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(3,6,18,.72)'; rrect(260, 180, 440, 150, 18); ctx.fill();
    ctx.fillStyle = s.team.c1; ctx.fillRect(260, 180, 440, 8);
    txt(`第 ${M.inning} 局${M.half === 0 ? '上' : '下'}半`, 480, 225, 36, '#fff', 'center', { stroke: 5 });
    const who = C.batCtrl(M) === 'user' ? '輪到你打擊！' : C.pitCtrl(M) === 'user' ? '輪到你投球！' : '';
    txt(`${s.team.name} 進攻`, 480, 272, 22, '#ffe066', 'center');
    if (who) txt(who, 480, 306, 18, '#7dffb0', 'center');
    ctx.restore();
    if (M.inning > M.cfg.innings) txt('延長賽', 480, 160, 22, '#ff8a5b', 'center', { stroke: 4 });
  }
  if (ph === 'halfEnd') { txt('三出局，攻守交換', 480, 170, 30, '#fff', 'center', { stroke: 6 }); drawLineScore(M, 180, 220, 600); }
  if (ph === 'newBatter' || ph === 'ready' || ph === 'windup' || ph === 'flight' || ph === 'after' || ph === 'contact') {
    const slide = ph === 'newBatter' ? M.pt / 0.35 : 1;
    if (ph === 'newBatter' || (ph === 'ready' && !M.abLog.length && M.pt < 2.2)) drawBatterCard(M, slide);
    else drawBatterStrip(M);
    drawPitchTrack(M);
    drawPitchInfo(M, now);
    if (C.batCtrl(M) === 'user') drawSwingFeedback(M, now);
    drawCall(M, now);
    if (M.change && M.time - M.change.t < 3) { txt(`換投：${M.change.p.name}（${M.change.p.role}）`, 480, 110, 22, '#7fd0ff', 'center', { stroke: 5 }); }
    if (M.waiting) txt('等待對手…', 480, 430, 18, '#fff', 'center', { stroke: 4 });
    gameControls(M, now);
  }
  if (ph === 'play') {
    if (userDefDecide(M)) drawDefPad(M, now);
    else if (M.play && M.play.steal) hint(C.batCtrl(M) === 'user' ? '盜壘！' : '對方盜壘！', 13);
    else hint(App.touch ? '按住畫面加速' : '按住滑鼠／空白鍵加速', 13);
    if (M.play && !M.play.steal && C.batCtrl(M) === 'user') txt(`跑壘策略：${C.STRAT_NAME[M.play.strat == null ? 1 : M.play.strat]}`, 14, 112, 13, '#cfe3ff', 'left', { stroke: 3 });
    if (M.waiting) txt('等待對手…', 480, 430, 18, '#fff', 'center', { stroke: 4 });
  }
  if (ph === 'result') drawBanner(M, now);
  if (ph === 'final') drawFinal(M, now);
  // 系統按鈕
  if (ph !== 'final') {
    btn('pause', W - 52, 10, 42, 38, App.mode === 'online' ? '✕' : 'Ⅱ', { size: 18, nav: false });
    btn('snd', W - 100, 10, 42, 38, Snd.on ? '♪' : '♪̸', { size: 18, nav: false, tc: Snd.on ? '#fff' : '#888' });
  }
  if (App.mode === 'online' && (App.on.left || Net.oppGone()) && ph !== 'final') {
    ctx.fillStyle = 'rgba(3,6,18,.75)'; ctx.fillRect(0, 0, W, H);
    txt(App.on.left ? '對手已離開比賽' : '對手連線中斷…', 480, 220, 30, '#ff8a7a', 'center', { stroke: 5 });
    App.buttons = [];
    btn('quit', 380, 290, 200, 52, '回主選單', { color: '#c8462a', size: 20 });
  }
  if (App.paused) {
    ctx.fillStyle = 'rgba(3,6,18,.75)'; ctx.fillRect(0, 0, W, H);
    App.buttons = [];
    txt(App.mode === 'online' ? '離開連線比賽？' : '暫停', 480, 170, 40, '#fff', 'center', { stroke: 6 });
    btn('resume', 380, 230, 200, 52, '繼續比賽', { color: '#1f5fb0', size: 20 });
    btn('quit', 380, 300, 200, 52, '回主選單', { color: '#c8462a', size: 20 });
  }
}
// 玩家守備：球被接到之前可以選要傳哪個壘
function userDefDecide(M) { return M && M.phase === 'play' && M.play && M.play.pick && !M.play.decided && C.pitCtrl(M) === 'user'; }
function drawDefPad(M, now) {
  const P = M.play, sel = M.defSel || 0;
  const left = Math.max(0, P.pick.td - P.t);
  const cx = 860, cy = 418, d = 50;
  ctx.fillStyle = 'rgba(6,10,22,.7)'; ctx.beginPath(); ctx.arc(cx, cy, 92, 0, Math.PI * 2); ctx.fill();
  const pos = { 1: [cx + d, cy], 2: [cx, cy - d], 3: [cx - d, cy], 4: [cx, cy + d] };
  const keyN = { 1: '→', 2: '↑', 3: '←', 4: '↓' };
  for (const b of [1, 2, 3, 4]) {
    const [x, y] = pos[b], on = sel === b;
    btn('thr' + b, x - 30, y - 22, 60, 44, '', { nav: false, sel: on, color: on ? '#d6492a' : '#24304d', r: 10 });
    txt(C.BASE_NAME[b], x, y - 4, 15, '#fff', 'center');
    txt(App.touch ? '' : keyN[b], x, y + 13, 10, '#cfe3ff', 'center', { w: 800 });
  }
  txt(sel ? `傳${C.BASE_NAME[sel]}` : '自動', cx, cy, 13, sel ? '#ffd23f' : '#9fb0d0', 'center');
  const pulse = 0.6 + 0.4 * Math.sin(now * 10);
  txt('選擇傳球目標！', cx, cy - 104, 17, `rgba(255,230,120,${pulse.toFixed(2)})`, 'center', { stroke: 4 });
  hint(sel ? `接到球後傳${C.BASE_NAME[sel]}（還可以改）` : '球被接到前選擇要傳哪個壘，不選就由電腦判斷', 13);
}
function drawRunPad(M) {
  const st = M.strat == null ? 1 : M.strat;
  const cols = ['#3a7ae3', '#5a6680', '#e3573a'];
  btn('strat', 12, 410, 150, 34, `跑壘：${C.STRAT_NAME[st]}`, { nav: false, color: cols[st], size: 15 });
  if (!App.touch) txt('Q', 154, 418, 10, '#cfe3ff', 'right', { w: 800 });
  if (C.canSteal(M) && (M.phase === 'ready' || M.phase === 'windup' || M.phase === 'newBatter')) {
    btn('steal', 170, 410, 120, 34, M.stealReq ? '盜壘：準備！' : '盜壘', { nav: false, color: M.stealReq ? '#d6492a' : '#24304d', size: 15, sel: M.stealReq });
    if (!App.touch) txt('F', 282, 418, 10, '#cfe3ff', 'right', { w: 800 });
  } else if (M.stealOn && M.phase === 'flight') txt('跑者起跑！', 230, 427, 16, '#ff8a6a', 'center', { stroke: 4 });
}
function gameControls(M, now) {
  const ph = M.phase, userBat = C.batCtrl(M) === 'user', userPitch = C.pitCtrl(M) === 'user';
  if (userBat && ['newBatter', 'ready', 'windup', 'flight', 'after'].includes(ph)) drawRunPad(M);
  if (userBat) {
    if (App.touch) {
      roundBtn('swing', 872, 448, 62, App.load.on && M.strong ? '蓄力' : '揮棒', M.strong ? '#e33a3a' : '#ff7a2a', { size: 26, hold: true, lit: M.strong });
      hint((M.assist === 2 ? '自動瞄準・' : '拖曳移動游標・') + '點「揮棒」＝輕打；投球前按住、進壘時放開＝強振', 12);
    } else hint((M.assist === 2 ? '自動瞄準・' : '滑鼠移動游標・') + '點一下＝輕打　投球前按住、球進壘時放開＝強振', 13);
  }
  if (userPitch) {
    const p = C.curPitcher(M);
    const x = W - 162, y0 = 170;
    ctx.fillStyle = 'rgba(6,10,22,.72)'; rrect(x - 8, y0 - 30, 160, 28 + p.pitches.length * 50, 12); ctx.fill();
    txt('選擇球種', x + 72, y0 - 15, 14, '#ffe066', 'center');
    p.pitches.forEach((k, i) => {
      const PT = PITCHES[k], sel = M.pitchSel === k;
      btn('pt' + k, x, y0 + i * 50, 144, 44, '', { sel, color: sel ? '#1f5fb0' : '#24304d', nav: false });
      txt(`${i + 1}`, x + 16, y0 + i * 50 + 22, 13, '#9fb0d0', 'center');
      txt(PT.name, x + 32, y0 + i * 50 + 16, 18, '#fff', 'left');
      txt(`${Math.round(p.velo * PT.spd)} km/h`, x + 32, y0 + i * 50 + 34, 11, '#bcd', 'left', { w: 700 });
    });
    if (ph === 'ready') {
      if (App.touch) { roundBtn('throw', 872, 466, 56, M.meter ? '出手' : '投球', '#2a9a5a', { size: 24 }); hint(M.meter ? '外圈縮到最小時按「出手」' : '拖曳畫面移動手套瞄準，再按「投球」', 12); }
      else hint(M.meter ? '外圈縮到跟白圈一樣小時，再點一下出手（越小越準、球越快越刁）' : '滑鼠移動手套瞄準・點擊鎖定位置　數字鍵選球種', 13);
    }
  }
  if (!userBat && !userPitch) hint('電腦對戰中', 13);
}
function drawFinal(M, now) {
  if (!M.recSaved && App.mode === 'solo') {
    M.recSaved = true;
    const id = M.sides[M.userSide].team.id, r = App.rec[id] || (App.rec[id] = { w: 0, l: 0, t: 0 });
    if (M.winner === M.userSide) r.w++; else if (M.winner < 0) r.t++; else r.l++;
    saveRec();
  }
  const k = ease(clamp(M.pt / 0.6, 0, 1));
  ctx.globalAlpha = k;
  ctx.fillStyle = 'rgba(3,6,18,.72)'; ctx.fillRect(0, 0, W, H);
  const win = M.winner, me = M.userSide;
  const title = win < 0 ? '和局' : win === me ? '勝利！' : '敗北…';
  const g = ctx.createLinearGradient(0, 40, 0, 110); g.addColorStop(0, '#fff'); g.addColorStop(1, win === me ? '#ffd23f' : win < 0 ? '#cfe3ff' : '#8fa0c0');
  txt('比賽結束', 480, 42, 22, '#cfe3ff', 'center', { w: 800 });
  txt(title, 480, 92, 60, g, 'center', { stroke: 9 });
  if (win >= 0) txt(`${M.sides[win].team.name} 獲勝`, 480, 140, 20, '#fff', 'center', { stroke: 4 });
  drawLineScore(M, 140, 165, 680);
  const mv = C.mvp(M, win >= 0 ? win : me);
  ctx.fillStyle = 'rgba(20,28,50,.9)'; rrect(220, 280, 520, 80, 14); ctx.fill();
  txt('本場 MVP', 300, 320, 18, '#ffd23f', 'center');
  txt(`${mv.p.name}  #${mv.p.num}`, 470, 306, 22, '#fff', 'center');
  txt(`${mv.st.AB} 打數 ${mv.st.H} 安打 ${mv.st.HR} 全壘打 ${mv.st.RBI} 打點`, 470, 338, 15, '#cfe3ff', 'center', { w: 700 });
  ctx.globalAlpha = 1;
  if (App.mode === 'solo') {
    const r = App.rec[M.sides[me].team.id];
    if (r) txt(`${M.sides[me].team.name} 戰績：${r.w} 勝 ${r.l} 敗 ${r.t} 和`, 480, 390, 15, '#cfe3ff', 'center', { w: 700 });
    btn('again', 270, 420, 200, 56, '再來一場', { color: '#c8462a', size: 22 });
    btn('quit', 490, 420, 200, 56, '回主選單', { size: 22 });
  } else btn('quit', 380, 420, 200, 56, '回主選單', { color: '#c8462a', size: 22 });
}

// ───────────────────────── 特效 ─────────────────────────
function firework(x, y, cols) {
  for (let i = 0; i < 46; i++) { const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 160; App.fx.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.2 + Math.random() * 0.6, age: 0, c: cols[i % cols.length], s: 2 + Math.random() * 2 }); }
}
function drawFx(now) {
  const dt = 1 / 60;
  for (const p of App.fx) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 90 * dt; p.vx *= 0.985; p.vy *= 0.985; }
  App.fx = App.fx.filter(p => p.age < p.life);
  for (const p of App.fx) { ctx.globalAlpha = clamp(1 - p.age / p.life, 0, 1); ctx.fillStyle = p.c; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  ctx.globalAlpha = 1;
}

// ───────────────────────── 事件（音效／特效） ─────────────────────────
function handleEvents(M) {
  for (const e of M.events) {
    switch (e.type) {
      case 'crack': if (e.foul) Snd.foulTick(); else Snd.crack(e.q); if (!e.foul) Snd.cheer(0.5 + e.q, 1.6);
        if (!e.foul && e.q > 0.72) { App.slow = 0.45; App.shake = 0.4; }
        break;
      case 'mojo': App.notes.push({ t: M.time, text: `${e.name}　氣勢${e.up ? '上升' : '下滑'}：${C.MOJO_NAME[e.lv + 2]}`, color: e.up ? '#ff9a3c' : '#7fd0ff', up: e.up }); if (e.up && e.lv >= 2) Snd.tick(1320); break;
      case 'meter': Snd.tick(880); break;
      case 'defSel': Snd.tick(1046); break;
      case 'throwDec': if (e.user) Snd.whoosh(); break;
      case 'steal': Snd.cheer(e.ok ? 0.9 : 0.6, 1.4); break;
      case 'mitt': Snd.mitt(); break;
      case 'swing': Snd.whoosh(); break;
      case 'call': if (e.k === 'strike' || e.k === 'whiff') Snd.tick(660); break;
      case 'strikeout': Snd.cheer(0.8, 1.5); break;
      case 'walk': Snd.cheer(0.4, 1); break;
      case 'pop': Snd.tick(e.text === 'OUT' ? 440 : 990); break;
      case 'result':
        if (e.kind === 'HR') {
          Snd.cheer(1.6, 4); Snd.fanfare(true);
          const cols = [M.sides[M.half].team.c1, '#ffffff', '#ffd23f', M.sides[M.half].team.c3];
          for (let i = 0; i < 6; i++) setTimeout(() => { firework(160 + Math.random() * 640, 60 + Math.random() * 120, cols); Snd.boom(); }, i * 380);
        } else if (e.kind === 'HIT') { Snd.cheer(1, 2.2); if (e.userBat) Snd.fanfare(false); }
        else if (e.kind === 'DP') Snd.cheer(0.7, 1.5);
        break;
      case 'run': Snd.cheer(1.2, 2.5); break;
      case 'final': if (e.winner === M.userSide) { Snd.fanfare(true); const cols = [M.sides[M.userSide].team.c1, '#fff', '#ffd23f']; for (let i = 0; i < 5; i++) setTimeout(() => firework(200 + Math.random() * 560, 80 + Math.random() * 100, cols), i * 450); } break;
      case 'halfIntro': Snd.tick(523); break;
    }
  }
  M.events.length = 0;
}
// 應援鼓：自己進攻時打節奏
const DRUM = [1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0];
function drums(M, dt) {
  const ph = M.phase;
  const active = C.batCtrl(M) === 'user' && (ph === 'newBatter' || ph === 'ready' || (ph === 'windup' && M.pt < 0.5));
  if (!active || !Snd.on || !Snd.ac) { App.drumT = 0; return; }
  App.drumT -= dt;
  if (App.drumT <= 0) {
    App.drumT += 0.24;
    const s = DRUM[App.drumStep % 16];
    if (s) { Snd.drum(App.drumStep % 8 === 0); if (App.drumStep % 2 === 0) Snd.clap(); }
    App.drumStep++;
  }
}

// ───────────────────────── 輸入 ─────────────────────────
function toLogical(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
function hitBtn(p) { for (let i = App.buttons.length - 1; i >= 0; i--) { const b = App.buttons[i]; if (!b.dis && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b; } return null; }
const drags = {};
let holdPointers = 0;
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  Snd.init();
  if (e.pointerType === 'touch' || e.pointerType === 'pen') App.touch = true; else if (e.pointerType === 'mouse') App.touch = false;
  try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
  const p = toLogical(e), b = hitBtn(p);
  if (b && b.bar) { setEgo(b.id.slice(-1), (p.x - b.x) / b.w * 99); drags[e.pointerId] = { bar: b }; return; }
  if (b) { action(b.id); if (b.hold) drags[e.pointerId] = { hold: true }; return; }
  if (App.scene === 'game' && App.M && !App.paused) {
    const M = App.M;
    if (e.button === 2) return;
    if (App.touch) { drags[e.pointerId] = { x: p.x, y: p.y, moved: 0 }; holdPointers++; inp.skip = true; }
    else { setPointer(M, p); gameAction(); holdPointers++; }
  }
});
cv.addEventListener('pointermove', e => {
  const p = toLogical(e);
  const db = drags[e.pointerId]; if (db && db.bar) { setEgo(db.bar.id.slice(-1), (p.x - db.bar.x) / db.bar.w * 99); return; }
  if (App.scene === 'game' && App.M && !App.paused) {
    const d = drags[e.pointerId];
    if (d && d.bar) return;
    if (d && !d.hold) { const M = App.M, k = 1.25 / zoneS; moveTarget(M, (p.x - d.x) * k, -(p.y - d.y) * k); d.x = p.x; d.y = p.y; }
    else if (!App.touch && e.pointerType === 'mouse') setPointer(App.M, p);
  }
});
const endPtr = e => {
  const d = drags[e.pointerId];
  if (d || (!App.touch && e.pointerType === 'mouse')) holdPointers = Math.max(0, holdPointers - 1);
  if ((d && d.hold) || (!App.touch && e.pointerType === 'mouse' && App.scene === 'game')) gameRelease();
  delete drags[e.pointerId];
};
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
function ptrTarget(M) { return C.pitCtrl(M) === 'user' && C.batCtrl(M) !== 'user' ? (M.meter ? { x: 0, y: 0 } : M.aim) : M.cursor; } // 準度圈進行中位置已鎖定，移動不影響
function setPointer(M, p) {
  const z = fromZone(p.x, p.y);
  const tgt = ptrTarget(M);
  tgt.x = clamp(z.x, -0.6, 0.6); tgt.y = clamp(z.y, 0.15, 1.45);
}
function moveTarget(M, dx, dy) {
  const tgt = ptrTarget(M);
  tgt.x = clamp(tgt.x + dx, -0.6, 0.6); tgt.y = clamp(tgt.y + dy, 0.15, 1.45);
}
const POWER_HOLD = 0.2; // 按住超過這個時間就算蓄力（強振）
function gameAction() {
  const M = App.M; if (!M) return;
  const ph = M.phase;
  if (C.batCtrl(M) === 'user' && (ph === 'ready' || ph === 'windup' || ph === 'newBatter')) { App.load = { on: true, t0: M.time }; if (ph === 'newBatter') inp.skip = true; }
  else if (C.batCtrl(M) === 'user' && ph === 'flight') { if (!App.load.on) { M.strong = false; inp.swing = true; } }
  else if (C.pitCtrl(M) === 'user' && ph === 'ready') inp.throw = true;
  else inp.skip = true;
}
function gameRelease() {
  const M = App.M; if (!M || !App.load.on) return;
  const held = M.time - App.load.t0; App.load.on = false;
  if (C.batCtrl(M) !== 'user') { M.strong = false; return; }
  if (M.phase === 'flight') { M.strong = held >= POWER_HOLD; inp.swing = true; }
  else M.strong = false;
}
window.addEventListener('keydown', e => {
  Snd.init();
  if (e.repeat && !/Arrow|Key[WASD]/.test(e.code)) return;
  keys[e.code] = true;
  App.touch = false;
  if (e.code === 'KeyM') { Snd.toggle(); return; }
  if (App.scene === 'join' && /^Digit\d$|^Numpad\d$/.test(e.code)) { action('pad' + e.code.slice(-1)); return; }
  if (App.scene === 'join' && e.code === 'Backspace') { action('pad⌫'); return; }
  if (App.scene === 'game' && App.M && !App.paused) {
    const M = App.M;
    if (userDefDecide(M)) {
      const mp = { ArrowRight: 1, ArrowUp: 2, ArrowLeft: 3, ArrowDown: 4, Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Numpad1: 1, Numpad2: 2, Numpad3: 3, Numpad4: 4, KeyD: 1, KeyW: 2, KeyA: 3, KeyS: 4 };
      if (mp[e.code]) { e.preventDefault(); inp.defSel = mp[e.code]; return; }
    }
    if (e.code === 'KeyQ') { action('strat'); return; }
    if (e.code === 'KeyF') { action('steal'); return; }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyJ') { e.preventDefault(); gameAction(); return; }
    const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
    if (m) { const p = C.curPitcher(M).pitches[+m[1] - 1]; if (p) { inp.pitchSel = p; M.pitchSel = p; } return; }
    if (e.code === 'KeyP' || e.code === 'Escape') { App.paused = true; App.focus = 0; return; }
    if (/Arrow/.test(e.code)) e.preventDefault();
    return;
  }
  // 選單鍵盤操作
  const nav = App.buttons.filter(b => b.nav);
  if (/Arrow|Key[WASD]/.test(e.code) && nav.length) {
    e.preventDefault();
    const cur = App.buttons[App.focus] || nav[0];
    const dx = /Right|KeyD/.test(e.code) ? 1 : /Left|KeyA/.test(e.code) ? -1 : 0, dy = /Down|KeyS/.test(e.code) ? 1 : /Up|KeyW/.test(e.code) ? -1 : 0;
    const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
    let best = null, bd = 1e9;
    App.buttons.forEach((b, i) => {
      if (!b.nav || b === cur || b.dis) return;
      const vx = b.x + b.w / 2 - cx, vy = b.y + b.h / 2 - cy;
      const along = vx * dx + vy * dy; if (along <= 4) return;
      const d = along + Math.abs(vx * dy + vy * dx) * 2.5;
      if (d < bd) { bd = d; best = i; }
    });
    if (best != null) App.focus = best;
    else if (!App.buttons[App.focus] || !App.buttons[App.focus].nav) App.focus = App.buttons.indexOf(nav[0]);
  }
  if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); const b = App.buttons[App.focus]; if (b && !b.dis) action(b.id); }
  if (e.code === 'Escape' || e.code === 'Backspace') { if (App.buttons.some(b => b.id === 'back')) action('back'); else if (App.paused) action('resume'); else if (App.help) action('helpClose'); }
});
window.addEventListener('keyup', e => {
  keys[e.code] = false;
  if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyJ') && App.scene === 'game') gameRelease();
});

function goScene(s) { App.scene = s; App.focus = 0; }
function setEgo(k, v) {
  const S = App.sel; v = clamp(Math.round(v), 0, 99);
  if (k === 'b') { S.bEgo = v; S.assist = C.egoParams(v, 50).assist; } else S.pEgo = v;
}
function action(id) {
  Snd.tick(1200);
  const S = App.sel, o = App.on;
  if (id === 'solo') { App.mode = 'solo'; App.selFor = 'solo'; goScene('teamSel'); }
  else if (id === 'online') goScene('onlineMenu');
  else if (id === 'help') { App.help = true; App.focus = 0; }
  else if (id === 'helpClose') { App.help = false; App.focus = 0; }
  else if (id === 'host') { App.selFor = 'host'; o.err = ''; goScene('teamSel'); }
  else if (id === 'join') { o.digits = ''; o.err = ''; o.status = ''; goScene('join'); }
  else if (id.startsWith('team')) {
    const i = +id.slice(4);
    if (App.selFor === 'guest') { guestJoin(i); return; }
    S.user = i; if (S.cpu === i) S.cpu = (i + 1 + Math.floor(Math.random() * 5)) % 6;
    if (S.cpu === i) S.cpu = (i + 1) % 6;
    goScene('setup'); App.focus = App.selFor === 'host' ? 15 : 17;
  }
  else if (id === 'oppPrev' || id === 'oppNext') { const d = id === 'oppNext' ? 1 : 5; do S.cpu = (S.cpu + d) % 6; while (S.cpu === S.user); }
  else if (id.startsWith('inn')) S.innings = [3, 5, 9][+id.slice(3)];
  else if (id.startsWith('ego')) { const k = id[3], d = id[4] === '+' ? 5 : -5; setEgo(k, (k === 'b' ? S.bEgo : S.pEgo) + d); }
  else if (id.startsWith('asst')) S.assist = +id.slice(4);
  else if (id.startsWith('home')) S.userHome = id === 'home1';
  else if (id === 'go') {
    if (App.selFor === 'host') { o.role = 'h'; o.hostTeam = S.user; o.cfg = { innings: S.innings, diff: 1, bEgo: S.bEgo, pEgo: S.pEgo, userHome: S.userHome }; o.code = ''; hostCreate(); }
    else startMatch({ user: S.user, cpu: S.cpu, innings: S.innings, diff: 1, bEgo: S.bEgo, pEgo: S.pEgo, userHome: S.userHome, assist: S.assist });
  }
  else if (id === 'back') {
    if (App.scene === 'setup') goScene('teamSel');
    else if (App.scene === 'teamSel') goScene(App.selFor === 'solo' ? 'title' : App.selFor === 'guest' ? 'join' : 'onlineMenu');
    else if (App.scene === 'join' || App.scene === 'onlineMenu') goScene(App.scene === 'join' ? 'onlineMenu' : 'title');
  }
  else if (id.startsWith('pad')) {
    const k = id.slice(3);
    o.err = '';
    if (k === '⌫') o.digits = o.digits.slice(0, -1);
    else if (k === 'OK') { if (o.digits.length === 4) { o.role = 'g'; guestLookup(); } }
    else if (o.digits.length < 4) { o.digits += k; if (o.digits.length === 4) { o.role = 'g'; guestLookup(); } }
  }
  else if (id === 'cancelOnline') { Net.destroy(); goScene('onlineMenu'); o.status = ''; }
  else if (id === 'pause') { App.paused = true; App.focus = 0; }
  else if (id === 'resume') App.paused = false;
  else if (id === 'quit') { if (App.mode === 'online') leaveOnline(); App.M = null; App.paused = false; Snd.setAmb(0.03); goScene('title'); }
  else if (id === 'again') { const c = App.M.cfg; startMatch({ user: c.user, cpu: c.cpu, innings: c.innings, diff: c.diff, bEgo: c.bEgo, pEgo: c.pEgo, userHome: c.userHome, assist: c.assist }); }
  else if (id === 'snd') Snd.toggle();
  else if (id === 'swing') gameAction();
  else if (/^thr[1-4]$/.test(id)) inp.defSel = +id.slice(3);
  else if (id === 'strat') { const M = App.M; if (M && C.batCtrl(M) === 'user') M.strat = ((M.strat == null ? 1 : M.strat) + 1) % 3; }
  else if (id === 'steal') { const M = App.M; if (M && C.batCtrl(M) === 'user' && (M.phase === 'ready' || M.phase === 'windup' || M.phase === 'newBatter') && C.canSteal(M)) M.stealReq = !M.stealReq; }
  else if (id === 'throw') inp.throw = true;
  else if (id === 'strong') { if (App.M) App.M.strong = !App.M.strong; }
  else if (id.startsWith('pt')) { const k = id.slice(2); inp.pitchSel = k; if (App.M) App.M.pitchSel = k; }
}

// ───────────────────────── 主迴圈 ─────────────────────────
let last = performance.now();
const TEST_SPEED = (() => { try { return clamp(+(new URLSearchParams(location.search).get('speed') || 1), 0.25, 8); } catch (e) { return 1; } })();
function frame(nowMs) {
  let dt = Math.min(0.05, (nowMs - last) / 1000) * TEST_SPEED; last = nowMs;
  if (App.slow > 0) { App.slow -= dt; dt *= 0.3; }
  { const M0 = App.M; if (App.scene === 'game' && M0 && M0.phase === 'play' && userDefDecide(M0) && !M0.defSel && M0.play.t > M0.play.pick.td - 1.0) dt *= 0.4; }
  if (App.shake > 0) App.shake = Math.max(0, App.shake - dt);
  App.t += dt;
  ctx = mainCtx;
  ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
  const M = App.M;
  if (App.scene === 'game' && M) {
    if (!App.paused) {
      // 鍵盤移動游標
      const sp = 1.1 * dt;
      const kx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0), ky = (keys.ArrowUp || keys.KeyW ? 1 : 0) - (keys.ArrowDown || keys.KeyS ? 1 : 0);
      if (kx || ky) moveTarget(M, kx * sp, ky * sp);
      inp.skipHeld = holdPointers > 0 || !!keys.Space || !!keys.Enter;
      if (C.batCtrl(M) === 'user') {
        if (App.load.on && M.time - App.load.t0 >= POWER_HOLD && (M.phase === 'ready' || M.phase === 'windup' || M.phase === 'flight')) M.strong = true;
        if (!App.load.on && (M.phase === 'ready' || M.phase === 'newBatter' || M.phase === 'halfIntro')) M.strong = false;
        if (App.load.on && !['ready', 'windup', 'flight', 'newBatter'].includes(M.phase)) App.load.on = false;
      } else if (App.load.on) { App.load.on = false; M.strong = false; }
      if (!(App.mode === 'online' && (App.on.left))) C.update(M, dt, inp);
      handleEvents(M);
      drums(M, dt);
    } else if (App.mode === 'online') { C.update(M, dt, {}); handleEvents(M); }
    inp.swing = inp.throw = inp.skip = false; inp.pitchSel = null; inp.defSel = null;
    drawGame(M.time);
  } else {
    const s = App.scene;
    if (s === 'title') drawTitle(App.t);
    else if (s === 'teamSel') drawTeamSel(App.t);
    else if (s === 'setup') drawSetup(App.t);
    else if (s === 'onlineMenu') drawOnlineMenu(App.t);
    else if (s === 'join') drawJoin(App.t);
    else if (s === 'hostWait') drawHostWait(App.t);
    else if (s === 'guestWait') drawGuestWait(App.t);
    if (App.help && s !== 'title') drawHelp();
    drawFx(App.t);
  }
  requestAnimationFrame(frame);
}
fit();
requestAnimationFrame(frame);
window.CPBL = { App, Snd, action, startMatch, Core: C };
})();
