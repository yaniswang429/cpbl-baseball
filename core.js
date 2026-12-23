// 中職熱血棒球 — 遊戲核心（規則、物理、AI、比賽流程）。不碰畫面，可在 Node 單獨測試。
(function (root) {
'use strict';
const DEG = Math.PI / 180, GRAV = 9.8;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
let rnd = Math.random;
function setSeed(s) { rnd = s == null ? Math.random : mulberry32(s); }
const R = () => rnd();
const rr = (a, b) => a + (b - a) * R();
function gauss() { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ───────────────────────── 球隊 ─────────────────────────
const TEAMS = [
  { id: 'brothers', name: '中信兄弟', short: '兄弟', emblem: '象', en: 'BROTHERS', c1: '#F5B30A', c2: '#151515', c3: '#FFE28A', stadium: '台中洲際棒球場', bat: 3, pit: 1 },
  { id: 'lions', name: '統一7-ELEVEn獅', short: '統一獅', emblem: '獅', en: 'LIONS', c1: '#F26A1B', c2: '#1F3B73', c3: '#FFC39B', stadium: '台南市立棒球場', bat: 1, pit: 3 },
  { id: 'monkeys', name: '樂天桃猿', short: '樂天', emblem: '猿', en: 'MONKEYS', c1: '#8E1B3E', c2: '#C9A45C', c3: '#E7A1B5', stadium: '樂天桃園棒球場', bat: 4, pit: -1 },
  { id: 'guardians', name: '富邦悍將', short: '富邦', emblem: '悍', en: 'GUARDIANS', c1: '#0B3C8C', c2: '#7DB4EA', c3: '#9CC7FF', stadium: '新莊棒球場', bat: 0, pit: 2 },
  { id: 'dragons', name: '味全龍', short: '味全', emblem: '龍', en: 'DRAGONS', c1: '#D3202A', c2: '#F2F2F2', c3: '#FF9AA0', stadium: '天母棒球場', bat: 2, pit: 2 },
  { id: 'hawks', name: '台鋼雄鷹', short: '台鋼', emblem: '鷹', en: 'HAWKS', c1: '#0F5F50', c2: '#D8B04A', c3: '#7FD6C2', stadium: '澄清湖棒球場', bat: 2, pit: 0 },
];

const PITCHES = {
  FB: { name: '直球', spd: 1.0, bx: 0, by: 0.05 },
  SL: { name: '滑球', spd: 0.87, bx: 0.26, by: -0.10 },
  CB: { name: '曲球', spd: 0.78, bx: 0.12, by: -0.44 },
  CH: { name: '變速球', spd: 0.83, bx: -0.10, by: -0.20 },
  SF: { name: '指叉球', spd: 0.88, bx: -0.02, by: -0.36 },
  SI: { name: '伸卡球', spd: 0.94, bx: -0.17, by: -0.16 },
  CT: { name: '卡特球', spd: 0.93, bx: 0.11, by: -0.04 },
};
const BREAKERS = ['SL', 'CB', 'CH', 'SF', 'SI', 'CT'];

const DIFF = [
  { name: '簡單', slow: 1.8, cursor: 1.45, marker: 2, cpuBat: 1.22, win: 0.16, cpuCtl: 1.25, assist: 2 },
  { name: '普通', slow: 1.5, cursor: 1.15, marker: 1, cpuBat: 1.0, win: 0.125, cpuCtl: 1.0, assist: 1 },
  { name: '困難', slow: 1.25, cursor: 0.95, marker: 0, cpuBat: 0.86, win: 0.1, cpuCtl: 0.85, assist: 0 },
];
// 熱血指數（0–99）：打擊指數決定你打擊時的難度，投球指數決定你投球時電腦打者有多強
const EGO_OF_DIFF = [15, 50, 85];
const EGO_RANKS = [[0, '菜鳥'], [20, '二軍'], [40, '一軍'], [60, '明星'], [80, '傳奇']];
const egoRank = v => { let r = EGO_RANKS[0][1]; for (const [m, n] of EGO_RANKS) if (v >= m) r = n; return r; };
function egoParams(bE, pE) {
  const t = clamp(bE, 0, 99) / 99, u = clamp(pE, 0, 99) / 99;
  return {
    name: `打擊 ${bE}・投球 ${pE}`, bE, pE,
    slow: lerp(1.9, 1.15, t), cursor: lerp(1.5, 0.88, t), win: lerp(0.17, 0.09, t),
    marker: t < 0.34 ? 2 : t < 0.67 ? 1 : 0, assist: t < 0.34 ? 2 : t < 0.67 ? 1 : 0, cpuCtl: lerp(1.12, 0.85, t),
    cpuBat: lerp(1.28, 0.84, u), meterSpd: lerp(0.65, 1.55, u),
  };
}
// 打擊輔助：0 手動（自己瞄準）、1 輔助（游標會被球吸過去一半）、2 自動（只要抓揮棒時機）
const ASSIST = [
  { name: '手動瞄準', pull: 0, err: 0 },
  { name: '輔助瞄準', pull: 0.55, err: 0.45 },
  { name: '自動瞄準', pull: 1, err: 0.42 },
];

// ───────────────────── 虛構球員名單（固定種子） ─────────────────────
const SURN = '陳林黃張李王吳劉蔡楊許鄭謝郭洪邱曾廖賴周徐蘇葉莊呂江何蕭羅高潘簡朱鍾彭游詹胡施沈余盧梁趙顏柯翁魏孫戴范宋方鄧杜傅侯曹薛丁卓阮馬董唐藍蔣石古紀姚連馮歐程湯田康姜汪白鄒尤巫龔嚴韓袁黎'.split('');
const GIV = '志宏家豪俊傑建承冠宇柏翰宗翔信安子軒彥廷育誠哲瑋凱文智明偉晉碩銘睿祐勝昌輝群峻書維力榮錦鴻崇聖展豐泰毅宸翊皓恩宥政霖立元祥德仁威'.split('');
const FSYL = '安德瑞克森納羅布萊特維斯格曼歐普拉杜馬賽倫菲柏泰亞'.split('');
const BAT_POS = ['CF', 'SS', 'LF', '1B', '3B', 'RF', 'DH', 'C', '2B'];
const ARCH = [[70, 38, 82, 72], [66, 44, 70, 62], [68, 62, 58, 62], [62, 86, 40, 56], [64, 78, 44, 56], [60, 64, 52, 54], [58, 60, 44, 50], [52, 46, 38, 48], [56, 40, 66, 50]];
function genRoster(ti) {
  const r = mulberry32(1000 + ti * 7919), T = TEAMS[ti];
  const used = new Set(), names = new Set();
  const num = () => { let n; do n = 1 + Math.floor(r() * 98); while (used.has(n)); used.add(n); return n; };
  const pk = a => a[Math.floor(r() * a.length)];
  const local = () => { let n; do { const a = pk(GIV); let b; do b = pk(GIV); while (b === a); n = pk(SURN) + a + b; } while (names.has(n)); names.add(n); return n; };
  const foreign = () => { let n; do { n = pk(FSYL) + pk(FSYL) + pk(FSYL); } while (names.has(n) || n[0] === n[1]); names.add(n); return n; };
  const st = (v, mod) => clamp(Math.round(v + mod + (r() - 0.5) * 16), 25, 99);
  const batters = BAT_POS.map((pos, i) => {
    const a = ARCH[i];
    const b = { name: local(), num: num(), pos, hand: r() < 0.32 ? 'L' : 'R', con: st(a[0], T.bat), pow: st(a[1], T.bat), spd: st(a[2], 0), eye: st(a[3], T.bat / 2) };
    b.avg = (0.215 + b.con * 0.00115 + r() * 0.03).toFixed(3).slice(1);
    b.hr = Math.max(0, Math.round(b.pow * b.pow / 330 - 4 + r() * 4));
    return b;
  });
  const pitchers = [];
  for (let i = 0; i < 4; i++) {
    const starter = i === 0, isF = starter ? r() < 0.65 : r() < 0.3;
    const reps = ['FB']; const pool = BREAKERS.slice();
    const nB = starter ? 3 : 2;
    for (let k = 0; k < nB; k++) reps.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
    const p = { name: isF ? foreign() : local(), num: num(), pos: 'P', hand: r() < 0.28 ? 'L' : 'R', foreign: isF,
      velo: Math.round(140 + T.pit + r() * 12 + (i === 3 ? 4 : 0)), ctl: st(starter ? 64 : 56, T.pit), sta: starter ? Math.round(70 + r() * 22) : Math.round(22 + r() * 12), pitches: reps,
      role: ['先發', '中繼', '中繼', '終結'][i] };
    p.era = (2.2 + (100 - p.ctl) * 0.03 + r() * 1.2).toFixed(2);
    pitchers.push(p);
  }
  return { batters, pitchers };
}
const ROSTERS = TEAMS.map((_, i) => genRoster(i));
const POS_NAME = { P: '投手', C: '捕手', '1B': '一壘手', '2B': '二壘手', SS: '游擊手', '3B': '三壘手', LF: '左外野手', CF: '中外野手', RF: '右外野手', DH: '指定打擊' };

// ───────────────────────── 球場幾何 ─────────────────────────
// 座標：x = 右（一壘側）為正，z = 往中外野為正，y = 高度；單位公尺。本壘在 (0,0)
const BASE = [{ x: 0, z: 0 }, { x: 19.4, z: 19.4 }, { x: 0, z: 38.8 }, { x: -19.4, z: 19.4 }];
const FPOS = { P: { x: 0, z: 17.6 }, C: { x: 0, z: -1.3 }, '1B': { x: 17.2, z: 25.8 }, '2B': { x: 8.6, z: 39.6 }, SS: { x: -8.6, z: 39.6 }, '3B': { x: -17.2, z: 25.4 }, LF: { x: -29, z: 78 }, CF: { x: 0, z: 92 }, RF: { x: 29, z: 78 } };
const FIELDERS = ['P', 'C', '1B', '2B', 'SS', '3B', 'LF', 'CF', 'RF'];
const OF = { LF: 1, CF: 1, RF: 1 };
const fenceR = phi => 100 + 22 * Math.cos(clamp(phi, -45, 45) * 2 * DEG);
const ZONE = { x: 0.25, y0: 0.45, y1: 1.1 };
const inZone = (x, y) => Math.abs(x) <= ZONE.x && y >= ZONE.y0 && y <= ZONE.y1;
const zoneDist = (x, y) => Math.hypot(Math.max(0, Math.abs(x) - ZONE.x), Math.max(0, ZONE.y0 - y, y - ZONE.y1));
const BASE_LEN = 27.43;
function basePath(from, d) { // 沿壘包跑 d 公尺後的位置
  let b = from;
  while (b < 4) {
    const A = BASE[b], B = BASE[(b + 1) % 4];
    if (d <= BASE_LEN) return { x: lerp(A.x, B.x, d / BASE_LEN), z: lerp(A.z, B.z, d / BASE_LEN) };
    d -= BASE_LEN; b++;
  }
  return { x: 0, z: 0 };
}
const runSpeed = p => 6.7 + p.spd / 100 * 2.1;
function zoneName(phi) { return phi < -28 ? '左外野' : phi < -10 ? '左中外野' : phi <= 10 ? '中外野' : phi <= 28 ? '右中外野' : '右外野'; }

// ───────────────────────── 投球 ─────────────────────────
const CPU_Q = 0.93; // 電腦打者的擊球品質係數（平衡用）
const RELEASE_Z = 16.6, WIND = 1.1, SWING_LAG = 0.045; // 按下揮棒到球棒到位的時間（越短越直覺）
function pitchPos(pc, u) {
  const ax = pc.fx - pc.bx, ay = pc.fy - pc.by;
  const uu = Math.min(u, 1), ex = Math.max(0, u - 1);
  let x = lerp(pc.rx, ax, uu) + pc.bx * uu * uu;
  let y = lerp(pc.ry, ay, uu) + pc.by * uu * uu + 0.48 * uu * (1 - uu);
  const z = RELEASE_Z * (1 - u);
  if (ex > 0) { x += ((ax - pc.rx) + 2 * pc.bx) * ex; y += ((ay - pc.ry) + 2 * pc.by - 0.48) * ex; }
  return { x, y, z };
}

// ───────────────────────── 擊球判定 ─────────────────────────
// dxn,dyn：球相對游標中心的位置（以游標半徑正規化）；en：出棒時機誤差（-1 太早 … 1 太晚）
function contactResult(o) {
  const d2 = o.dxn * o.dxn + o.dyn * o.dyn;
  if (d2 > 1 || Math.abs(o.en) > 1) return null;
  const q = (1 - d2) * (1 - 0.5 * o.en * o.en) * (o.qMul || 1);
  const phi = o.hand * o.en * 52 + o.bx * 45 + gauss() * 9;
  let theta = clamp(11 + o.dyn * 40 + gauss() * 6, -25, 80);
  const v = (22 + 27.5 * Math.pow(q, 0.8)) * (0.78 + o.pow / 230) * (o.strong ? 1.13 : 0.97);
  const foul = Math.abs(phi) > 45 || q < 0.16;
  return { v, theta, phi, q, foul, tip: q < 0.16 };
}

// ───────────────────────── 擊出球模擬 ─────────────────────────
// 分兩段：
//  第一段 resolvePlay：球的飛行、哪個野手在何時何地拿到球（會用亂數，只在打擊方裝置算一次）
//  第二段 finishPlay：拿到球那一刻，依守備方「傳哪個壘」與進攻方「跑壘策略」決定跑者與出局（不用亂數，兩台裝置各自算結果一致）
// st: { bases:[r1,r2,r3]（{spd, jump} 或 null）, outs, bspd, strat(0 保守 1 一般 2 積極) }
const STRAT_NAME = ['保守', '一般', '積極'];
function resolvePlay(bb, st) {
  const P = { segs: [], moves: {}, runners: [], pops: [], outs: 0, runs: 0, finals: [null, null, null], batterFinal: 0, kind: '', label: '', hit: 0, rbi: 0, err: false, dur: 0, fielder: '', dir: zoneName(bb.phi), sac: false,
    st: { bases: st.bases.map(r => r && { spd: r.spd, jump: !!r.jump }), outs: st.outs, bspd: st.bspd }, strat: st.strat == null ? 1 : st.strat, pick: null, rn: [R(), R(), R()], bbq: bb.q };
  const dir = { x: Math.sin(bb.phi * DEG), z: Math.cos(bb.phi * DEG) };
  const v = bb.v, th = bb.theta, Rf = fenceR(bb.phi);
  const bspd = st.bspd;
  const moveTo = (k, t0, t1, p) => { const f = FPOS[k]; P.moves[k] = [{ t: t0, x: f.x, z: f.z }, { t: t1, x: p.x, z: p.z }]; };
  const reach = (k, p) => (OF[k] ? 0.5 : k === 'P' ? 0.45 : k === 'C' ? 0.35 : 0.22) + dist(FPOS[k], p) / (OF[k] ? 6.3 : 6.0);
  const hardK = clamp((v - 36) / 14, 0, 1); // 擊球越強勁，守備越來不及反應
  const gReach = (k, p) => (k === 'P' ? 0.5 : k === 'C' ? 0.35 : 0.29) + hardK * 0.12 + dist(FPOS[k], p) / 5.4;
  const hold = (t0, t1, k) => P.segs.push({ k: 'held', t0, t1, f: k });
  const done1 = () => { P.s1 = { segs: P.segs.slice(), moves: JSON.parse(JSON.stringify(P.moves)), pops: P.pops.slice() }; finishPlay(P, null); return P; };

  if (th >= 9) {
    // ── 飛球 / 平飛球 ──
    const vy = v * Math.sin(th * DEG), vh = v * Math.cos(th * DEG);
    const T = Math.max(0.55, 2 * vy / GRAV * 0.9);
    const D = vh * (2 * vy / GRAV) * 0.62 * clamp(1 - (v - 40) * 0.008, 0.85, 1.05);
    const Hh = vy * vy / (2 * GRAV) * 0.8;
    const fly = (t0, t1, D0, D1) => P.segs.push({ k: 'fly', t0, t1, D: D, H: Hh, dx: dir.x, dz: dir.z, u0: D0, u1: D1, T });
    if (D > Rf) {
      const uF = (1.3 - Math.sqrt(Math.max(0, 1.69 - 1.2 * Rf / D))) / 0.6;
      const hF = 1.0 * (1 - uF) + 4 * Hh * uF * (1 - uF);
      if (hF > 3.2) {
        P.kind = 'HR';
        const uE = Math.min(1, (1.3 - Math.sqrt(Math.max(0, 1.69 - 1.2 * Math.min(D, Rf + 26) / D))) / 0.6);
        fly(0, T * uE, 0, uE);
        const ent = [];
        for (let b = 3; b >= 1; b--) if (st.bases[b - 1]) ent.push(b);
        ent.push(0);
        for (const b of ent) P.runners.push({ who: b, from: b, to: 4, t0: 0.8, spd: 7.2, outAt: null, jog: true });
        P.runs = ent.length; P.rbi = P.runs; P.hit = 4; P.batterFinal = 4;
        P.label = P.runs === 4 ? '滿貫全壘打！！' : '全壘打！';
        P.hrDist = Math.round(Math.min(D, Rf + 40));
        for (const k of ['LF', 'CF', 'RF']) { const f = FPOS[k]; const tgt = { x: lerp(f.x, dir.x * Rf * 0.96, 0.6), z: lerp(f.z, dir.z * Rf * 0.96, 0.6) }; moveTo(k, 0.3, Math.min(T * uE, 3.2), tgt); }
        P.dur = T * uE + 2.4;
        return P;
      }
      // 打到全壘打牆
      const tW = uF * T, wall = { x: dir.x * Rf, z: dir.z * Rf }, pk = { x: dir.x * (Rf - 7), z: dir.z * (Rf - 7) };
      fly(0, tW, 0, uF);
      P.segs.push({ k: 'roll', t0: tW, t1: tW + 0.9, p0: { x: wall.x, y: hF, z: wall.z }, p1: { x: pk.x, y: 0.1, z: pk.z }, bounce: 1.2 });
      let best = 'CF', bt = 1e9;
      for (const k of ['LF', 'CF', 'RF']) { const t = reach(k, pk); if (t < bt) { bt = t; best = k; } }
      let tp = Math.max(tW + 0.9, bt);
      moveTo(best, 0.3, tp, pk);
      if (R() < 0.12) tp += rr(0.8, 2.6); // 外野手處理不順
      P.segs.push({ k: 'roll', t0: tW + 0.9, t1: tp, p0: { x: pk.x, y: 0.1, z: pk.z }, p1: { x: pk.x, y: 0.1, z: pk.z } });
      P.fielder = best; P.wall = true;
      P.pick = { type: 'hit', td: tp, tp, pk, isFly: true, T, f: best };
      return done1();
    }
    const L = { x: dir.x * D, z: dir.z * D };
    fly(0, T, 0, 1);
    let best = null, bt = 1e9;
    for (const k of FIELDERS) {
      if (k === 'C' && D > 22) continue;
      const t = reach(k, L);
      if (t < bt) { bt = t; best = k; }
    }
    const popup = th > 50;
    if (bt <= T - 0.1 - (th < 22 ? 0.06 + hardK * 0.2 : 0) + (popup ? 1.5 : 0)) {
      // 接殺
      P.fielder = best;
      moveTo(best, OF[best] ? 0.3 : 0.2, Math.min(bt, T), L);
      P.dive = bt > T - 0.3 && !popup && th < 30;
      P.flyLabel = popup && D < 45 ? '內野飛球接殺' : th < 18 ? `${POS_NAME[best].replace('手', '')}平飛球接殺` : `${POS_NAME[best].replace('手', '')}高飛球接殺`;
      if (P.dive) P.flyLabel = '飛撲接殺！';
      P.pops.push({ t: T, x: L.x, z: L.z, text: P.dive ? '美技！' : '接殺', c: '#ffdf6b' });
      hold(T, T + 0.5, best);
      P.pick = { type: 'fly', td: T, T, L, D, f: best, phi: bb.phi };
      return done1();
    }
    // 落地安打
    const rollD = clamp(vh * (th < 20 ? 0.45 : 0.2), 2, 28);
    const pk = { x: L.x + dir.x * rollD, z: L.z + dir.z * rollD };
    const pd = Math.hypot(pk.x, pk.z); if (pd > Rf - 3) { pk.x *= (Rf - 3) / pd; pk.z *= (Rf - 3) / pd; }
    let b2 = 'CF', b2t = 1e9;
    for (const k of FIELDERS) { if (k === 'C' || k === 'P') continue; if (!OF[k] && Math.hypot(pk.x, pk.z) > 46) continue; const t = reach(k, pk); if (t < b2t) { b2t = t; b2 = k; } }
    let tp = Math.max(T + 0.3, b2t);
    moveTo(b2, OF[b2] ? 0.3 : 0.2, tp, pk);
    if (R() < 0.12) tp += rr(0.8, 2.6);
    P.segs.push({ k: 'roll', t0: T, t1: tp, p0: { x: L.x, y: 0.05, z: L.z }, p1: { x: pk.x, y: 0.1, z: pk.z }, bounce: 0.8 });
    P.fielder = b2;
    P.pick = { type: 'hit', td: tp, tp, pk, isFly: true, T, f: b2 };
    return done1();
  }
  // ── 滾地球 ──
  let vg = v * Math.cos(th * DEG) * 0.78;
  if (th < 0) vg *= 1 - Math.min(0.5, -th / 50);
  const a = 4.6, tStop = vg / a, Rm = Rf - 3;
  const sAt = t => { const tt = Math.min(t, tStop); return Math.min(Rm, vg * tt - 0.5 * a * tt * tt); };
  const ptAt = t => { const s = sAt(t); return { x: dir.x * s, z: dir.z * s }; };
  let best = null;
  for (let t = 0.12; t < tStop + 0.05 && !best; t += 0.03) {
    const s = sAt(t); if (s > 47) break;
    const p = ptAt(t);
    for (const k of ['P', '1B', '2B', 'SS', '3B', 'C']) {
      if (k === 'C' && s > 9) continue;
      if (gReach(k, p) <= t) { best = { k, t, p }; break; }
    }
  }
  if (!best && sAt(tStop) <= 47) { // 軟弱滾地球停在內野
    const p = ptAt(tStop); let bk = 'P', bt = 1e9;
    for (const k of ['P', '1B', '2B', 'SS', '3B', 'C']) { const t = reach(k, p); if (t < bt) { bt = t; bk = k; } }
    best = { k: bk, t: Math.max(bt, tStop), p };
  }
  if (best) {
    const k = best.k, p = best.p, tF = best.t + 0.2;
    P.segs.push({ k: 'ground', t0: 0, t1: best.t, vg, a, dx: dir.x, dz: dir.z, chop: th < -5 });
    moveTo(k, k === 'P' ? 0.45 : 0.18, best.t, p);
    hold(best.t, tF + 0.35, k);
    P.fielder = k;
    if (k !== '1B') { P.moves['1B'] = [{ t: 0.2, x: FPOS['1B'].x, z: FPOS['1B'].z }, { t: 1.2, x: BASE[1].x + 0.6, z: BASE[1].z + 0.4 }]; }
    else P.moves.P = [{ t: 0.4, x: FPOS.P.x, z: FPOS.P.z }, { t: 2.0, x: BASE[1].x - 0.5, z: BASE[1].z + 0.3 }];
    if (R() < 0.022) {
      // 失誤（不需要選擇，直接結算）
      const forced1 = !!st.bases[0], forced2 = forced1 && !!st.bases[1], forced3 = forced2 && !!st.bases[2];
      const tb = 0.7 + BASE_LEN / bspd;
      P.kind = 'ERR'; P.err = true; P.label = `${POS_NAME[k].replace('手', '')}失誤`;
      const nf = [];
      if (st.bases[2]) nf[3] = 4;
      if (st.bases[1]) nf[2] = 3;
      if (st.bases[0]) nf[1] = 2;
      for (let b = 3; b >= 1; b--) if (st.bases[b - 1]) { const f = nf[b]; P.runners.push({ who: b, from: b, to: f, t0: 0.25, spd: st.bases[b - 1].spd, outAt: null }); if (f === 4) P.runs++; else P.finals[f - 1] = b; }
      P.runners.push({ who: 0, from: 0, to: 1, t0: 0.65, spd: bspd, outAt: null });
      P.batterFinal = 1;
      const t1 = tF + 0.35 + dist(p, BASE[1]) / 30;
      P.segs.push({ k: 'throw', t0: tF + 0.35, t1, p0: { x: p.x, y: 1.6, z: p.z }, p1: { x: BASE[1].x, y: 1.3, z: BASE[1].z } });
      P.segs.push({ k: 'roll', t0: t1, t1: tb + 0.8, p0: { x: BASE[1].x, y: 0.3, z: BASE[1].z }, p1: { x: BASE[1].x + 6, y: 0.1, z: BASE[1].z - 9 } });
      P.pops.push({ t: t1 + 0.25, x: BASE[1].x, z: BASE[1].z, text: '失誤！', c: '#ff8a5b' });
      if (forced3 || !forced3) P.rbi = 0;
      P.dur = tb + 1.6; return P;
    }
    P.pick = { type: 'ground', td: best.t, tF, p, f: k };
    return done1();
  }
  // 穿越內野
  let pk = null, bk = 'CF';
  for (let t = 0.3; t < tStop + 0.05 && !pk; t += 0.03) {
    const p = ptAt(t);
    for (const k of ['LF', 'CF', 'RF']) if (reach(k, p) <= t) { pk = { t, p }; bk = k; break; }
  }
  if (!pk) { const p = ptAt(tStop); let bt = 1e9; for (const k of ['LF', 'CF', 'RF']) { const t = reach(k, p); if (t < bt) { bt = t; bk = k; } } pk = { t: Math.max(bt, tStop), p }; }
  P.segs.push({ k: 'ground', t0: 0, t1: pk.t, vg, a, dx: dir.x, dz: dir.z, chop: false });
  moveTo(bk, 0.3, pk.t, pk.p);
  let nk = null, nd = 1e9;
  for (const k of ['1B', '2B', 'SS', '3B']) { const p = ptAt(Math.min(tStop, 25 / Math.max(vg, 1))); const d = dist(FPOS[k], p); if (d < nd) { nd = d; nk = k; } }
  if (nk && nd < 12) { const p = ptAt(Math.min(tStop, 1.0)); moveTo(nk, 0.18, 0.9, { x: lerp(FPOS[nk].x, p.x, 0.7), z: lerp(FPOS[nk].z, p.z, 0.7) }); }
  let tp = pk.t;
  if (R() < 0.12) tp += rr(0.6, 2.0);
  hold(pk.t, tp + 0.35, bk);
  P.fielder = bk; P.through = true;
  P.pick = { type: 'hit', td: tp, tp, pk: pk.p, isFly: false, T: 0, f: bk };
  return done1();
}

// 可以傳的壘：1 一壘 2 二壘 3 三壘 4 本壘
const BASE_NAME = ['本壘', '一壘', '二壘', '三壘', '本壘'];
function finishPlay(P, choice) {
  const c = P.pick; if (!c) return P;
  const s1 = P.s1;
  P.segs = s1.segs.slice(); P.moves = JSON.parse(JSON.stringify(s1.moves)); P.pops = s1.pops.map(x => Object.assign({}, x));
  P.runners = []; P.outs = 0; P.runs = 0; P.finals = [null, null, null]; P.batterFinal = 0; P.hit = 0; P.rbi = 0; P.sac = false;
  P.kind = ''; P.label = ''; P.throwTo = 0; P.choice = choice || 0;
  const st = P.st, outs0 = st.outs, strat = P.strat;
  const extend = (k, t, p) => { const a = P.moves[k] || (P.moves[k] = [{ t: 0, x: FPOS[k].x, z: FPOS[k].z }]); a.push({ t, x: p.x, z: p.z }); };
  const throwSeg = (t0, from, base, t1) => { const B = BASE[base % 4]; P.segs.push({ k: 'throw', t0, t1, p0: { x: from.x, y: 1.6, z: from.z }, p1: { x: B.x, y: 1.3, z: B.z } }); };
  const pop = (t, base, out) => P.pops.push({ t, x: BASE[base % 4].x, z: BASE[base % 4].z, text: out ? 'OUT' : 'SAFE', c: out ? '#ff5b5b' : '#5bff9b' });
  const cover = base => base === 1 ? '1B' : base === 2 ? (c.pk ? (c.pk.x < 0 ? '2B' : 'SS') : '2B') : base === 3 ? '3B' : 'C';
  let end = 0;

  if (c.type === 'hit') {
    const pk = c.pk, tp = c.tp;
    const throwT = k => { const d = dist(pk, BASE[k % 4]); return tp + 0.45 + d / 27 + (d > 58 ? 0.55 : 0); };
    const lead = outs0 === 2 ? 0.05 : c.isFly ? Math.min(c.T * 0.55, 1.4) : 0.25;
    const ent = [];
    for (let b = 3; b >= 1; b--) if (st.bases[b - 1]) ent.push({ b, spd: st.bases[b - 1].spd, s: lead - (st.bases[b - 1].jump ? 0.8 : 0) });
    ent.push({ b: 0, spd: st.bspd, s: 0.65 });
    const arr = (e, k) => e.s + (k - e.b) * BASE_LEN / e.spd + 0.25 * Math.max(0, k - e.b - 1);
    const margin = [0.8, 0.3, -0.2][strat];
    let ahead = 5;
    for (const e of ent) {
      let safe = e.b;
      for (let k = e.b + 1; k <= 4; k++) if (arr(e, k) + margin < throwT(k)) safe = k; else break;
      const cap = ahead >= 4 ? 4 : ahead - 1;
      e.f = Math.max(Math.min(safe, cap), e.b === 0 ? 1 : e.b);
      ahead = e.f;
    }
    const order = ent.slice().reverse();
    let occ = order[0].f;
    for (let i = 1; i < order.length; i++) { const e = order[i]; if (e.f <= occ && e.f < 4) e.f = Math.min(4, occ + 1); occ = e.f; }
    // 守備：傳哪個壘（自動：挑最有機會出局的壘，否則傳回二壘）
    let T = choice;
    if (!T) {
      let bestM = 0.05;
      for (const e of ent) { if (e.f <= e.b) continue; const m = arr(e, e.f) - (throwT(e.f) + 0.12); if (m > bestM) { bestM = m; T = e.f; } }
      if (!T) { const bf = ent[ent.length - 1].f; T = bf >= 2 ? Math.min(3, bf) : 2; }
    }
    const tA = throwT(T);
    throwSeg(tp + 0.35, pk, T, tA);
    extend(cover(T), Math.max(0.8, tA - 0.6), BASE[T % 4]);
    P.throwTo = T;
    const tgt = ent.find(e => e.f === T && e.f > e.b);
    let tOut = null;
    if (tgt && tA + 0.12 < arr(tgt, T)) { tgt.out = true; tOut = tA + 0.12; P.outs = 1; pop(tOut, T, true); }
    else if (tgt && arr(tgt, T) - tA < 0.7) pop(Math.max(tA, arr(tgt, T)), T, false);
    end = tA + 0.5;
    for (const e of ent) {
      const fin = e.out ? e.f : e.f;
      P.runners.push({ who: e.b, from: e.b, to: fin, t0: e.s, spd: e.spd, outAt: e.out ? tOut : null });
      end = Math.max(end, e.s + (e.f - e.b) * BASE_LEN / e.spd);
      if (e.out) continue;
      if (e.f === 4) { if (!(tOut != null && outs0 + 1 >= 3 && arr(e, 4) > tOut)) P.runs++; }
      else if (e.b === 0) P.batterFinal = e.f; else P.finals[e.f - 1] = e.b;
    }
    const bat = ent[ent.length - 1];
    if (bat.f === 4 && !bat.out) P.batterFinal = 4;
    P.hit = bat.out ? Math.max(1, T - 1) : Math.min(4, bat.f);
    P.kind = 'HIT'; P.rbi = P.runs;
    const b = P.hit;
    P.label = b >= 4 ? '場內全壘打！' : b === 3 ? '三壘安打！' : b === 2 ? (P.wall ? '撞牆二壘安打！' : '二壘安打！') : `${P.dir}一壘安打`;
    if (bat.out && T === 1) { P.kind = 'GROUNDOUT'; P.hit = 0; P.label = '外野傳一壘刺殺！'; }
    else if (bat.out) P.label += `（衝${BASE_NAME[T]}出局）`;
    else if (tOut != null) P.label += `，跑者在${BASE_NAME[T]}出局`;
  } else if (c.type === 'fly') {
    const L = c.L, T0 = c.T, D = c.D;
    P.outs = 1;
    const thr = k => T0 + 0.5 + dist(L, BASE[k % 4]) / 31;
    const go = [];
    let ahead = 4; // 前面跑者的位置（避免超越）
    for (let b = 3; b >= 1; b--) {
      const r = st.bases[b - 1]; if (!r) continue;
      const goT = T0 + BASE_LEN / r.spd + 0.25;
      const deep = b === 3 ? D > 62 : b === 2 ? D > 88 && c.phi > 5 : D > 100;
      const free = b + 1 < ahead || b + 1 === 4;
      let want = false;
      if (outs0 < 2 && free) {
        if (strat === 0) want = b === 3 && D > 78 && goT + 0.6 < thr(b + 1);
        else if (strat === 1) want = deep && goT + 0.2 < thr(b + 1);
        else want = goT - 0.35 < thr(b + 1) && D > (b === 3 ? 40 : 60);
      }
      go.push({ b, spd: r.spd, goT, want });
      ahead = want ? b + 1 : b;
    }
    let T = choice;
    if (!T) {
      const g = go.filter(x => x.want);
      if (g.length) { let bm = -1e9; for (const x of g) { const m = x.goT - (thr(x.b + 1) + 0.12); if (m > bm) { bm = m; T = x.b + 1; } } if (bm < -0.2) T = g[0].b + 1; }
      else T = 2;
    }
    const tA = thr(T);
    throwSeg(T0 + 0.5, L, T, tA);
    extend(cover(T), Math.max(0.8, tA - 0.6), BASE[T % 4]);
    P.throwTo = T;
    let tOut = null;
    end = Math.max(T0 + 0.8, tA + 0.4);
    for (const x of go) {
      if (x.want) {
        const out = T === x.b + 1 && tA + 0.12 < x.goT;
        if (out && outs0 + P.outs < 3) { P.outs++; tOut = tA + 0.12; pop(tOut, T, true); }
        else if (T === x.b + 1) pop(Math.max(tA, x.goT), T, false);
        P.runners.push({ who: x.b, from: x.b, to: x.b + 1, t0: T0, spd: x.spd, outAt: out ? tA + 0.12 : null });
        end = Math.max(end, x.goT);
        if (!out) { if (x.b === 3) { if (!(tOut != null && outs0 + P.outs >= 3 && x.goT > tOut)) { P.runs++; P.sac = true; } } else P.finals[x.b] = x.b; }
      } else { P.runners.push({ who: x.b, from: x.b, to: x.b, t0: 0, spd: x.spd, outAt: null }); P.finals[x.b - 1] = x.b; }
    }
    P.runners.push({ who: 0, from: 0, to: 1, t0: 0.65, spd: st.bspd, outAt: T0 });
    P.kind = P.outs >= 2 ? 'DP' : 'FLYOUT';
    P.label = P.sac ? '高飛犧牲打' : P.flyLabel;
    if (P.outs >= 2) P.label = P.flyLabel.replace('！', '') + `，${BASE_NAME[T]}觸殺雙殺！`;
    P.rbi = P.runs;
  } else if (c.type === 'ground') {
    const k = c.f, p = c.p, tF = c.tF, release = tF + 0.5;
    const tb = 0.7 + BASE_LEN / st.bspd;
    const forced = [true, !!st.bases[0]]; forced[2] = forced[1] && !!st.bases[1]; forced[3] = forced[2] && !!st.bases[2];
    // 跑者：被迫進壘的一定跑；沒被迫的依策略
    const R2 = [];
    const two = outs0 === 2;
    for (let b = 3; b >= 1; b--) {
      const r = st.bases[b - 1]; if (!r) continue;
      const s0 = r.jump ? -0.6 : 0.3;
      let to = b;
      if (forced[b]) to = b + 1;
      else if (two) to = b + 1;
      else if (b === 3) to = strat === 2 || (strat === 1 && p.x > 8 && tF > 1.5) ? 4 : 3;
      else if (b === 2) { const free3 = !st.bases[2] || R2.some(x => x.b === 3 && x.to === 4); to = free3 && (strat === 2 || (strat === 1 && (p.x > 3 || tF > 2.2)) || (r.jump)) ? 3 : 2; }
      else to = 2;
      R2.push({ b, spd: r.spd, s: s0, to, force: forced[b] });
    }
    const bat = { b: 0, spd: st.bspd, s: 0.7, to: 1, force: true };
    const arr = (e, k2) => e.s + (k2 - e.b) * BASE_LEN / e.spd;
    const tThrow = base => { const d = dist(p, BASE[base % 4]); return d < 5 ? tF + d / 6 : release + d / 30; };
    // 自動：有機會雙殺就傳二壘；三壘跑者衝本壘且來得及就傳本壘；否則傳一壘
    let T = choice;
    if (!T) {
      T = 1;
      const r1 = R2.find(e => e.b === 1);
      const r3 = R2.find(e => e.b === 3 && e.to === 4);
      if (r1 && outs0 < 2 && p.z < 46 && tThrow(2) < arr(r1, 2) - 0.35) T = 2;
      else if (r3 && outs0 < 2 && tThrow(4) + (r3.force ? 0 : 0.15) < arr(r3, 4) - 0.1) T = 4;
      else if (outs0 === 2 && r1 && tThrow(2) < arr(r1, 2) - 0.1 && tThrow(2) < tThrow(1)) T = 2;
    }
    P.throwTo = T;
    const all = R2.concat([bat]);
    const target = all.find(e => e.to === T && e.b < T);
    const tA = tThrow(T), dT = dist(p, BASE[T % 4]);
    if (T === 1 && k === '1B' && dT < 9) { extend('1B', tF + dT / 6.5, BASE[1]); P.segs.push({ k: 'held', t0: tF + 0.35, t1: tF + dT / 6.5, f: '1B' }); }
    else if (dT < 5) extend(k, tA, BASE[T % 4]);
    else { const cv = T === 2 ? (k === 'SS' || k === '3B' ? '2B' : 'SS') : cover(T); if (T !== 1) extend(cv, tA - 0.4, BASE[T % 4]); throwSeg(release, p, T, tA); }
    let outT = null, tagT = 0;
    if (target) {
      tagT = target.force ? 0 : 0.15;
      if (tA + tagT < arr(target, T)) { target.out = true; outT = tA + tagT; P.outs++; pop(outT, T, true); }
      else pop(Math.max(tA, arr(target, T)), T, false);
    }
    // 雙殺：先封殺其他壘後轉傳一壘
    let t1 = null;
    if (T !== 1 && target && target.out && outs0 + P.outs < 3) {
      t1 = tA + (0.65 + P.rn[0] * 0.6) * (T === 2 ? 1 : 0.8) + dist(BASE[T % 4], BASE[1]) / 29;
      throwSeg(tA + 0.1, BASE[T % 4], 1, t1);
      if (t1 < arr(bat, 1)) { bat.out = true; P.outs++; pop(t1, 1, true); } else pop(t1, 1, false);
    }
    if (T === 1 && target === bat && !bat.out) { /* 內野安打 */ }
    end = Math.max(tA, t1 || 0, tb) + 0.4;
    for (const e of all) {
      P.runners.push({ who: e.b, from: e.b, to: e.to, t0: e.s, spd: e.spd, outAt: e.out ? (e === bat && t1 ? t1 : outT) : null });
      end = Math.max(end, e.s + (e.to - e.b) * BASE_LEN / e.spd);
      if (e.out) continue;
      if (e.b === 0) P.batterFinal = 1;
      else if (e.to === 4) P.runs++;
      else P.finals[e.to - 1] = e.b;
    }
    const nm = POS_NAME[k].replace('手', '');
    if (P.outs >= 2) { P.kind = 'DP'; P.label = '雙殺！'; }
    else if (bat.out) { P.kind = 'GROUNDOUT'; P.label = `${nm}滾地球出局`; }
    else if (P.outs === 1) { P.kind = 'FC'; P.label = T === 4 ? '本壘封殺／觸殺' : `${BASE_NAME[T]}封殺前位跑者`; }
    else if (T === 1) { P.kind = 'HIT'; P.hit = 1; P.label = '內野安打'; P.infield = true; }
    else { P.kind = 'FC'; P.label = `野手選擇（傳${BASE_NAME[T]}未成功）`; }
    // 三出局：封殺或打者出局造成的第三個出局，得分不算
    if (outs0 + P.outs >= 3) P.runs = 0;
    P.rbi = P.outs >= 2 ? 0 : P.runs;
  }
  if (outs0 + P.outs >= 3 && c.type !== 'hit' && c.type !== 'fly') { P.runs = 0; P.rbi = 0; }
  P.dur = Math.max(end, 1.5) + 0.7;
  return P;
}

// 界外球的飛行（只給畫面用）
function foulPath(bb) {
  if (bb.tip || R() < 0.3) return { segs: [{ k: 'line', t0: 0, t1: 0.9, p0: { x: 0.1, y: 1.0, z: 0.3 }, p1: { x: rr(-6, 6), y: rr(6, 14), z: -22 } }], dur: 0.9 };
  const phi = bb.phi > 0 ? Math.max(bb.phi, 52) : Math.min(bb.phi, -52);
  const d = rr(25, 70), dx = Math.sin(phi * DEG), dz = Math.cos(phi * DEG);
  return { segs: [{ k: 'line', t0: 0, t1: 1.3, p0: { x: 0, y: 1.0, z: 0.4 }, p1: { x: dx * d, y: rr(8, 22), z: dz * d } }], dur: 1.3 };
}

// 擊出後某一時刻球的位置
function ballAt(play, t) {
  const S = play.segs;
  let sg = S[0];
  for (const s of S) { if (t >= s.t0) sg = s; }
  const u = sg.t1 > sg.t0 ? clamp((t - sg.t0) / (sg.t1 - sg.t0), 0, 1) : 1;
  switch (sg.k) {
    case 'fly': {
      const uu = lerp(sg.u0, sg.u1, u);
      const s = sg.D * uu * (1.3 - 0.3 * uu);
      return { x: sg.dx * s, y: 1.0 * (1 - uu) + 4 * sg.H * uu * (1 - uu), z: 0.4 * (1 - uu) + sg.dz * s, sg };
    }
    case 'ground': {
      const tt = Math.min(t - sg.t0, sg.vg / sg.a);
      const s = sg.vg * tt - 0.5 * sg.a * tt * tt;
      const y = 0.1 + Math.abs(Math.sin(tt * 7.5)) * (sg.chop ? 1.8 : 0.5) * Math.exp(-tt * 1.6);
      return { x: sg.dx * s, y, z: 0.4 + sg.dz * s, sg };
    }
    case 'roll': { const e = 1 - (1 - u) * (1 - u); return { x: lerp(sg.p0.x, sg.p1.x, e), y: lerp(sg.p0.y, sg.p1.y, u) + (sg.bounce ? Math.abs(Math.sin(u * 7)) * sg.bounce * (1 - u) : 0), z: lerp(sg.p0.z, sg.p1.z, e), sg }; }
    case 'throw': case 'line': return { x: lerp(sg.p0.x, sg.p1.x, u), y: lerp(sg.p0.y, sg.p1.y, u) + 4 * u * (1 - u) * (sg.k === 'line' ? 2 : 1.2 + (sg.t1 - sg.t0) * 1.5), z: lerp(sg.p0.z, sg.p1.z, u), sg };
    case 'held': { const f = fielderAt(play, sg.f, t); return { x: f.x, y: 1.2, z: f.z, sg }; }
  }
  return { x: 0, y: 1, z: 0, sg };
}
function fielderAt(play, k, t) {
  const m = play.moves[k], f = FPOS[k];
  if (!m) return { x: f.x, z: f.z };
  if (t <= m[0].t) return { x: m[0].x, z: m[0].z };
  for (let i = 1; i < m.length; i++) {
    if (t <= m[i].t) { const a = m[i - 1], b = m[i], u = (t - a.t) / Math.max(1e-6, b.t - a.t); return { x: lerp(a.x, b.x, u), z: lerp(a.z, b.z, u) }; }
  }
  const l = m[m.length - 1]; return { x: l.x, z: l.z };
}
function runnerAt(r, t) {
  const total = (r.to - r.from) * BASE_LEN;
  const d = clamp((t - r.t0) * r.spd, 0, total);
  const p = basePath(r.from, d);
  const out = r.outAt != null && t >= r.outAt;
  return { x: p.x, z: p.z, out, fade: out ? clamp(1 - (t - r.outAt) / 0.8, 0, 1) : 1, running: d > 0 && d < total };
}

// ───────────────────────── 電腦 AI ─────────────────────────
function cpuChoosePitch(M) {
  const p = curPitcher(M), types = p.pitches;
  const fbP = 0.45 + (M.balls >= 3 ? 0.25 : 0) - (M.strikes === 2 ? 0.1 : 0);
  const type = R() < fbP ? 'FB' : types[1 + Math.floor(R() * (types.length - 1))];
  const sp = [[0.5, 0.46, 0.38], [0.54, 0.5, 0.41], [0.62, 0.58, 0.48], [0.8, 0.72, 0.56]][M.balls][M.strikes];
  let x, y;
  // 熱血指數越高，電腦投手越會投邊邊角角（壞球擦邊、不容易看穿）
  const ek = lerp(1.25, 0.75, clamp(M.D.bE / 99, 0, 1)), side = () => (R() < 0.5 ? -1 : 1);
  if (R() < sp) {
    if (R() < 0.45) { // 好球帶邊緣
      if (R() < 0.5) { x = side() * rr(0.14, 0.23); y = rr(0.55, 1.0); } else { x = rr(-0.2, 0.2); y = R() < 0.6 ? rr(0.5, 0.62) : rr(0.92, 1.05); }
    } else { x = rr(-0.18, 0.18); y = rr(0.55, 1.0); }
  } else {
    const s = R(), low = type !== 'FB' && type !== 'CT', off = rr(0.015, 0.085) * ek;
    if (s < (low ? 0.25 : 0.42)) { x = side() * (ZONE.x + off); y = rr(0.52, 1.04); }
    else if (s < (low ? 0.92 : 0.72)) { x = rr(-0.22, 0.22); y = ZONE.y0 - off * 1.2; }
    else { x = rr(-0.22, 0.22); y = ZONE.y1 + off; }
  }
  return { type, aim: { x, y } };
}
function cpuSwing(M, pc) {
  const b = effBatter(M), D = M.D;
  const brk = Math.hypot(pc.bx, pc.by);
  const noise = 0.05 + (100 - b.eye) * 0.0009 + brk * 0.12;
  const px = pc.fx + gauss() * noise, py = pc.fy + gauss() * noise;
  let p;
  if (inZone(px, py)) p = 0.6 + (M.strikes === 2 ? 0.18 : 0) - (M.balls === 3 && M.strikes < 2 ? 0.35 : 0);
  else p = Math.max(0, 0.17 - zoneDist(px, py) * 1.3) * (1.3 - b.eye / 100) + (M.strikes === 2 ? 0.14 : 0);
  if (R() > p) return { swing: false };
  const od = zoneDist(pc.fx, pc.fy);
  const sig = (0.5 + (70 - b.con) * 0.007) * (1 + brk * 0.9 + od * 2.5) * D.cpuBat;
  let dxn = gauss() * sig, dyn = gauss() * sig * 0.9 + (b.pow - 50) / 250 + (pc.fy - 0.78) * -0.4;
  const mu = clamp((pc.kmh - M.prevKmh) / 30, -1, 1) * 0.3;
  const en = mu + gauss() * (0.22 + (70 - b.con) * 0.004) * D.cpuBat;
  const strong = b.pow > 70 && M.strikes < 2 && R() < 0.4;
  if (strong) { dxn *= 1.35; dyn *= 1.35; }
  return { swing: true, dxn, dyn, en, strong };
}

// ───────────────────────── 比賽流程 ─────────────────────────
// ctrl：每一隊由 'user'（本機玩家）、'cpu'（電腦）或 'remote'（連線對手）操作
function newMatch(cfg) {
  const away = cfg.userHome ? cfg.cpu : cfg.user, home = cfg.userHome ? cfg.user : cfg.cpu;
  const M = {
    cfg, D: egoParams(cfg.bEgo != null ? cfg.bEgo : EGO_OF_DIFF[cfg.diff || 0], cfg.pEgo != null ? cfg.pEgo : EGO_OF_DIFF[cfg.diff || 0]), sides: [makeSide(away), makeSide(home)], userSide: cfg.userHome ? 1 : 0,
    ctrl: cfg.ctrl || (cfg.userHome ? ['cpu', 'user'] : ['user', 'cpu']),
    inning: 1, half: 0, outs: 0, balls: 0, strikes: 0, bases: [null, null, null], halfRuns: 0,
    phase: 'gameIntro', pt: 0, time: 0, pitch: null, swing: null, out: null, play: null, call: null, banner: null,
    events: [], over: false, winner: -1, maxInn: Math.min(12, cfg.innings + 3), prevKmh: 145,
    pitchSel: 'FB', aim: { x: 0, y: 0.78 }, cursor: { x: 0, y: 0.78 }, strong: false,
    assist: null, aW: 0, meter: null, pcur: { x: 0, y: 0.78 }, aTgt: null, fb: null, abLog: [],
    seq: 0, net: null, netQ: [], log: [], waiting: false, abOver: false,
  };
  M.assist = cfg.assist != null ? cfg.assist : M.D.assist;
  return M;
}
function makeSide(ti) {
  const R0 = ROSTERS[ti];
  const bs = R0.batters.map(() => ({ AB: 0, H: 0, HR: 0, RBI: 0, BB: 0, K: 0, D2: 0, D3: 0, mojo: 0 }));
  const ps = R0.pitchers.map(() => ({ outs: 0, H: 0, R: 0, BB: 0, K: 0, pc: 0, used: false, mojo: 0 }));
  ps[0].used = true;
  return { ti, team: TEAMS[ti], lineup: R0.batters, staff: R0.pitchers, pIdx: 0, pc: 0, order: 0, line: [], R: 0, H: 0, E: 0, bs, ps };
}
const batSide = M => M.sides[M.half];
const fldSide = M => M.sides[1 - M.half];
const curBatter = M => batSide(M).lineup[batSide(M).order];
const curPitcher = M => { const f = fldSide(M); return f.staff[f.pIdx]; };
const fatigue = side => clamp((side.pc - side.staff[side.pIdx].sta) / 30, 0, 1);
const batCtrl = M => M.ctrl[M.half];
const pitCtrl = M => M.ctrl[1 - M.half];
// 實際判定用的游標位置 = 玩家游標 + 輔助位移
function effCursor(M) {
  const c = M.cursor, t = M.aTgt, w = (M.aW || 0) * ASSIST[M.assist || 0].pull;
  if (!t || w <= 0) return { x: c.x, y: c.y };
  return { x: clamp(lerp(c.x, t.x, w), -0.75, 0.75), y: clamp(lerp(c.y, t.y, w), 0.05, 1.6) };
}
// 每一幀更新打擊輔助：球飛行中把游標拉向進壘點（有個人誤差，壞球更難對準）
function updateAssist(M, dt) {
  const A = ASSIST[M.assist || 0];
  let tw = 0, k = 6;
  if (A.pull > 0 && batCtrl(M) === 'user' && M.pitch && M.aTgt && (M.phase === 'flight' || M.phase === 'contact' || M.phase === 'after')) {
    if (M.swing && M.swing.done || M.phase !== 'flight') { tw = M.aW || 0; }
    else { const u = (M.time - M.pitch.tRel) / M.pitch.T; tw = u > 0.18 ? 1 : 0; k = 3 + 12 * clamp(u, 0, 1); }
  }
  M.aW = (M.aW || 0) + (tw - (M.aW || 0)) * (1 - Math.exp(-k * dt));
  if (tw === 1 && M.aW > 0.97) M.aW = 1;
}
// 氣勢：-2（低迷）… 0 … +2（火燙），整數，兩台裝置各自依結果更新，保持同步
const MOJO_NAME = ['低迷', '冷淡', '普通', '上升', '火燙'];
const batMojo = M => batSide(M).bs[batSide(M).order].mojo;
const pitMojo = M => fldSide(M).ps[fldSide(M).pIdx].mojo;
function effBatter(M) { const b = curBatter(M), m = batMojo(M); return { con: b.con + m * 5, pow: b.pow + m * 5, eye: b.eye + m * 4, hand: b.hand }; }
function effPitcher(M) { const p = curPitcher(M), m = pitMojo(M); return { ctl: p.ctl + m * 5, velo: p.velo + m * 1.5, hand: p.hand, pitches: p.pitches, sta: p.sta }; }
function addMojo(M, who, d) {
  const rec = who === 'bat' ? batSide(M).bs[batSide(M).order] : fldSide(M).ps[fldSide(M).pIdx];
  const nv = clamp(rec.mojo + d, -2, 2);
  if (nv === rec.mojo) return;
  rec.mojo = nv;
  ev(M, 'mojo', { who, lv: nv, up: d > 0, name: who === 'bat' ? curBatter(M).name : curPitcher(M).name });
}
function cursorRadii(M) {
  const b = effBatter(M);
  // 游標會隨球接近而收縮（一開始比較大，進壘時是真正大小）
  let k = 1;
  if (M.pitch && M.pitch.tRel != null && M.phase === 'flight') k = 1 + 0.3 * (1 - clamp((M.time - M.pitch.tRel) / M.pitch.T, 0, 1));
  else if (M.phase === 'ready' || M.phase === 'windup' || M.phase === 'newBatter') k = 1.3;
  const rx = (0.085 + b.con * 0.0006) * M.D.cursor * (M.strong ? 0.7 : 1) * k;
  return { rx, ry: rx * 0.78 };
}
function ev(M, type, data) { M.events.push(Object.assign({ type }, data || {})); }
function toPhase(M, ph) { M.phase = ph; M.pt = 0; M.waiting = false; }

// mq：玩家投球準度條的結果（0–1，越準球越快、變化越大）；電腦投手不傳
function makePitch(M, type, aim, mq) {
  const fld = fldSide(M), p = effPitcher(M), fat = fatigue(fld), PT = PITCHES[type];
  const hand = p.hand === 'L' ? -1 : 1;
  let fx, fy, kmh, brk = 1;
  if (mq != null) {
    fx = aim.x + gauss() * 0.01; fy = aim.y + gauss() * 0.01;
    kmh = Math.round(p.velo * PT.spd * (1 - fat * 0.05) * (0.965 + 0.05 * mq) + gauss() * 0.6);
    brk = 0.8 + 0.35 * mq;
  } else {
    const ctlMul = pitCtrl(M) === 'cpu' ? M.D.cpuCtl : 1;
    const sig = (0.018 + (100 - p.ctl) * 0.0008 + fat * 0.05) * ctlMul;
    fx = aim.x + gauss() * sig; fy = aim.y + gauss() * sig * 0.9;
    kmh = Math.round(p.velo * PT.spd * (1 - fat * 0.05) + gauss() * 1.0);
  }
  return { type, name: PT.name, kmh, fx, fy, bx: PT.bx * hand * brk, by: PT.by * brk, rx: -0.5 * hand, ry: 1.85, T: RELEASE_Z / (kmh / 3.6) * M.D.slow, inZone: inZone(fx, fy), aim: { x: aim.x, y: aim.y }, mq: mq == null ? null : mq };
}
// 投球準度條：按下投球後，導引圈會飄移，玩家要把它拉回目標，時間到或再按一次就出手
const METER_T = 1.05;
function meterDrift(M) {
  const p = effPitcher(M), fat = fatigue(fldSide(M));
  return { r0: 0.07 + (100 - p.ctl) * 0.0016 + fat * 0.09, spd: (0.14 + (100 - p.ctl) * 0.0035 + fat * 0.3) * M.D.meterSpd };
}
function startMeter(M) {
  const d = meterDrift(M), a = R() * Math.PI * 2;
  M.pcur = { x: M.aim.x, y: M.aim.y };
  M.meter = { t: 0, tgt: { x: M.aim.x, y: M.aim.y }, d: { x: Math.cos(a) * d.r0, y: Math.sin(a) * d.r0 }, v: { x: Math.cos(a + 1.6) * d.spd, y: Math.sin(a + 1.6) * d.spd }, spd: d.spd };
}
const meterGuide = M => ({ x: M.pcur.x + M.meter.d.x, y: M.pcur.y + M.meter.d.y });
function updateMeter(M, dt) {
  const m = M.meter; m.t += dt;
  // 隨機漂移（速度方向慢慢轉）
  const ang = Math.atan2(m.v.y, m.v.x) + gauss() * 3.2 * dt, sp = m.spd * (1 + 0.6 * m.t);
  m.v = { x: Math.cos(ang) * sp, y: Math.sin(ang) * sp };
  m.d.x += m.v.x * dt; m.d.y += m.v.y * dt;
}
function meterResult(M) {
  const g = meterGuide(M), t = M.meter.tgt, e = Math.hypot(g.x - t.x, g.y - t.y);
  return { g: { x: clamp(g.x, -0.75, 0.75), y: clamp(g.y, 0.05, 1.6) }, mq: clamp(1 - e / 0.15, 0, 1), e };
}

// 打擊方判定這一球的結果（本機玩家或電腦）。回傳 out 物件：
// { k:'contact'|'whiff'|'strike'|'ball', tcRel, strong, bb, play }
function judgeContact(M, sw) {
  const pc = M.pitch, b = curBatter(M);
  let o;
  if (sw.cpu) o = { dxn: sw.dxn, dyn: sw.dyn, en: sw.en, qMul: CPU_Q };
  else {
    const { rx, ry } = cursorRadii(M), c = effCursor(M);
    const win = M.D.win * (sw.strong ? 0.85 : 1);
    o = { dxn: (pc.fx - c.x) / rx, dyn: (pc.fy - c.y) / ry, en: (sw.tc - M.pitch.tPlate) / win };
    M.fb = { swung: true, dt: sw.tc - M.pitch.tPlate, win, dxn: o.dxn, dyn: o.dyn, t: M.time, strong: !!sw.strong };
  }
  const bb = contactResult(Object.assign(o, { bx: pc.fx, pow: effBatter(M).pow, strong: sw.strong, hand: b.hand === 'L' ? -1 : 1 }));
  if (M.fb && !sw.cpu) { M.fb.hit = !!bb; M.fb.q = bb ? bb.q : 0; M.fb.foul = bb ? bb.foul : false; }
  if (!bb) return null;
  const ec = sw.cpu ? M.cursor : effCursor(M);
  const out = { k: 'contact', tcRel: sw.tc - pc.tPlate, strong: sw.strong, bb, cx: ec.x, cy: ec.y };
  if (bb.foul) { out.foul = true; out.play = foulPath(bb); }
  else out.play = resolvePlay(bb, { bases: M.bases.map((r, i) => r && { spd: runSpeed(M.sides[r.s].lineup[r.i]), jump: !!(M.stealOn && M.stealOn.includes(i + 1)) }), outs: M.outs, bspd: runSpeed(b), strat: batStrat(M) });
  return out;
}

function startPitch(M, pc) {
  M.pitch = pc; M.swing = null; M.out = null; M.call = null; M.defSel = null; M.stealOn = null;
  if (batCtrl(M) === 'cpu') { M.stealReq = cpuSteal(M); M.cpuStrat = cpuStratPick(M); }
  fldSide(M).pc++; fldSide(M).ps[fldSide(M).pIdx].pc++;
  if (batCtrl(M) === 'cpu') M.cpuSw = cpuSwing(M, pc); else M.cpuSw = null;
  M.fb = null; M.aTgt = null;
  if (batCtrl(M) === 'user' && M.assist) {
    // 輔助誤差：打者選球眼越好越準；壞球偏離越多越難對準（追打壞球容易打不好）
    const { rx, ry } = cursorRadii(M), b = curBatter(M), A = ASSIST[M.assist];
    const e = A.err * (1.25 - b.eye / 160) * (1 + zoneDist(pc.fx, pc.fy) * 6);
    M.aTgt = { x: pc.fx + gauss() * e * rx, y: pc.fy + gauss() * e * ry };
  }
  toPhase(M, 'windup');
  M.windup = WIND + (pc.extraWind || 0);
  ev(M, 'windup');
}

function update(M, dt, inp) {
  inp = inp || {};
  M.time += dt; M.pt += dt;
  updateAssist(M, dt);
  if (M.net) M.net.poll(M);
  switch (M.phase) {
    case 'gameIntro': if (M.pt > 2.8 || (inp.skip && M.pt > 0.5)) toPhase(M, 'halfIntro'); break;
    case 'halfIntro': if (M.pt > 2.1 || (inp.skip && M.pt > 0.5)) newBatter(M); break;
    case 'newBatter': if (M.pt > 1.1) toPhase(M, 'ready'); break;
    case 'ready': {
      const pcx = pitCtrl(M);
      if (pcx === 'user') {
        if (inp.pitchSel && curPitcher(M).pitches.includes(inp.pitchSel)) M.pitchSel = inp.pitchSel;
        if (!curPitcher(M).pitches.includes(M.pitchSel)) M.pitchSel = 'FB';
        if (M.meter) updateMeter(M, dt);
        if (inp.throw && M.pt > 0.25 && !M.meter) { startMeter(M); ev(M, 'meter'); }
        else if (M.meter && ((inp.throw && M.meter.t > 0.15) || M.meter.t >= METER_T)) {
          const r = meterResult(M);
          M.meter = null; M.lastMeter = { mq: r.mq, t: M.time };
          const pc = makePitch(M, M.pitchSel, r.g, r.mq);
          if (M.net) { pc.extraWind = M.net.lag(); M.net.send('pitch', { pc: stripPitch(pc), seq: M.seq + 1 }); }
          M.seq++;
          startPitch(M, pc);
        }
      } else if (pcx === 'cpu') {
        if (M.pt > 1.15) { const c = cpuChoosePitch(M); M.seq++; startPitch(M, makePitch(M, c.type, c.aim)); }
      } else {
        const m = M.netQ.find(x => x.k === 'pitch' && x.d.seq === M.seq + 1);
        if (m) { M.netQ.splice(M.netQ.indexOf(m), 1); M.seq++; startPitch(M, Object.assign({}, m.d.pc)); }
      }
      break;
    }
    case 'windup': if (M.pt >= M.windup) { if (batCtrl(M) !== 'remote') M.stealOn = M.stealReq ? stealRunners(M) : null; M.stealReq = false; M.pitch.tRel = M.time - (M.pt - M.windup); M.pitch.tPlate = M.pitch.tRel + M.pitch.T; toPhase(M, 'flight'); ev(M, 'release'); if (M.cpuSw && M.cpuSw.swing) { const tc = M.pitch.tPlate + M.cpuSw.en * M.D.win; M.swing = { tc, t0: tc - SWING_LAG, strong: M.cpuSw.strong, cpu: true, dxn: M.cpuSw.dxn, dyn: M.cpuSw.dyn, en: M.cpuSw.en }; } } break;
    case 'flight': flight(M, inp); break;
    case 'contact': {
      if (M.out.foul) { if (M.pt > 1.05) applyCall(M, 'foul'); }
      else if (M.pt > 0.6) { M.play = M.out.play; M.play.t = 0; toPhase(M, 'play'); }
      break;
    }
    case 'play': {
      const P = M.play;
      if (inp.defSel && pitCtrl(M) === 'user' && P.pick && !P.decided) { M.defSel = inp.defSel; ev(M, 'defSel', { ch: inp.defSel }); }
      let nt = P.t + dt * (inp.skipHeld && !(P.pick && !P.decided && pitCtrl(M) === 'user') ? 3 : 1);
      if (P.pick && !P.decided && nt >= P.pick.td) {
        const fc = pitCtrl(M);
        let ok = false, ch = null;
        if (fc === 'cpu') ok = true;
        else if (fc === 'user') { ok = true; ch = M.defSel || null; if (M.net) M.net.send('dec', { seq: M.seq, ch }); }
        else { const m = M.netQ.find(x => x.k === 'dec' && x.d.seq === M.seq); if (m) { M.netQ.splice(M.netQ.indexOf(m), 1); ch = m.d.ch; ok = true; } }
        if (ok) {
          finishPlay(P, ch); P.decided = true; M.waiting = false;
          for (const q of P.pops) if (q.t < P.t - 1e-6) q.done = true;
          ev(M, 'throwDec', { ch: P.throwTo, user: fc === 'user' });
        } else { nt = P.pick.td; M.waiting = true; }
      }
      P.t = nt;
      for (const p of P.pops) if (!p.done && P.t >= p.t) { p.done = true; ev(M, 'pop', p); }
      if (P.t >= P.dur && (!P.pick || P.decided)) { if (P.steal) applySteal(M, P); else applyPlay(M, P); }
      break;
    }
    case 'after': if (M.pt > 1.0) { if (M.abOver) toPhase(M, 'result'); else toPhase(M, 'ready'); } break;
    case 'result': if (M.pt > (M.banner && M.banner.long ? 3.4 : 1.8) || (inp.skip && M.pt > 0.8)) endAB(M); break;
    case 'halfEnd': if (M.pt > 2.4 || (inp.skip && M.pt > 0.8)) nextHalf(M); break;
    case 'final': break;
  }
}

function flight(M, inp) {
  const pc = M.pitch, bc = batCtrl(M);
  const u = (M.time - pc.tRel) / pc.T;
  if (bc === 'user' && inp.swing && !M.swing && M.time + SWING_LAG < pc.tPlate + M.D.win) { M.swing = { t0: M.time, tc: M.time + SWING_LAG, strong: M.strong }; ev(M, 'swing'); }
  if (bc === 'remote' && !M.out) {
    const m = M.netQ.find(x => x.k === 'res' && x.d.seq === M.seq);
    if (m) {
      M.netQ.splice(M.netQ.indexOf(m), 1);
      M.out = m.d.out;
      if (M.out.tcRel != null) M.swing = { tc: pc.tPlate + M.out.tcRel, t0: pc.tPlate + M.out.tcRel - SWING_LAG, strong: M.out.strong, remote: true };
      if (M.out.k === 'contact') M.cursor = { x: M.out.cx, y: M.out.cy };
    }
  }
  // 本機判定（玩家或電腦打擊）
  if (bc !== 'remote' && M.swing && !M.swing.done && M.time >= M.swing.tc) {
    M.swing.done = true;
    const o = judgeContact(M, M.swing);
    if (o) { M.out = o; sendRes(M); }
    else M.swing.miss = true;
  }
  if (M.out && M.out.k === 'contact' && M.time >= pc.tPlate + M.out.tcRel) {
    M.swing && (M.swing.done = true);
    ev(M, 'crack', { q: M.out.bb.q, foul: !!M.out.foul });
    M.out.play.t = 0; M.out.t0 = M.time;
    if (!M.out.foul) logPitch(M, 'inplay');
    toPhase(M, 'contact');
    return;
  }
  if (u >= 1.055 && !(bc !== 'remote' && M.swing && !M.swing.done)) {
    if (!M.caught) { M.caught = true; ev(M, 'mitt'); }
    if (bc !== 'remote' && !M.out) {
      M.out = { k: M.swing ? 'whiff' : pc.inZone ? 'strike' : 'ball', tcRel: M.swing ? M.swing.tc - pc.tPlate : null, strong: M.swing ? M.swing.strong : false };
      if (M.stealOn) M.out.steal = resolveSteal(M, M.stealOn);
      sendRes(M);
    }
    M.waiting = !M.out;
    if (M.out && M.out.k !== 'contact') { M.caught = false; M.waiting = false; applyCall(M, M.out.k); if (M.out.steal) startSteal(M, M.out.steal); }
  }
}
// ── 跑壘策略與盜壘 ──
const batStrat = M => batCtrl(M) === 'user' ? (M.strat == null ? 1 : M.strat) : (M.cpuStrat == null ? 1 : M.cpuStrat);
function cpuStratPick(M) { const r = R(); return r < 0.12 ? 2 : r < 0.18 ? 0 : 1; }
// 可以盜壘的跑者（壘包編號 1/2）：一壘有人且二壘空、二壘有人且三壘空（一二壘有人＝雙盜）
function stealRunners(M) {
  if (M.outs >= 3) return null;
  const B = M.bases, out = [];
  if (B[1] && !B[2]) { out.push(2); if (B[0]) out.push(1); }
  else if (B[0] && !B[1]) out.push(1);
  return out.length ? out : null;
}
const canSteal = M => !!stealRunners(M);
function cpuSteal(M) {
  const r = stealRunners(M); if (!r) return false;
  const lead = M.bases[r[0] - 1], sp = M.sides[lead.s].lineup[lead.i].spd;
  if (M.strikes === 2 && M.outs === 2) return false;
  return R() < (sp >= 78 ? 0.16 : sp >= 65 ? 0.06 : 0.01);
}
function resolveSteal(M, from) {
  const pc = M.pitch, lead = from[0], r = M.bases[lead - 1], sp = runSpeed(M.sides[r.s].lineup[r.i]);
  const p = clamp(0.6 + (sp - 7.4) * 0.5 + (pc.kmh < 135 ? 0.08 : 0) + (pc.fy < 0.5 ? 0.05 : 0) - (lead === 2 ? 0.08 : 0), 0.12, 0.93);
  return { from, ok: R() < p, sp };
}
function startSteal(M, sl) {
  // 四壞保送或三出局就不處理盜壘
  if (M.outs >= 3 || (M.abOver && M.banner && M.banner.text === '四壞球保送')) return;
  const lead = sl.from[0], tgt = lead + 1, B = BASE[tgt % 4];
  const P = { steal: sl, segs: [], moves: {}, runners: [], pops: [], dur: 0 };
  const tA = 0.35 + dist({ x: 0, z: -1.3 }, B) / 34;
  P.segs.push({ k: 'throw', t0: 0.35, t1: tA, p0: { x: 0, y: 1.5, z: -1 }, p1: { x: B.x, y: 0.6, z: B.z } });
  P.segs.push({ k: 'held', t0: tA, t1: tA + 1.2, f: tgt === 2 ? 'SS' : '3B' });
  const cv = tgt === 2 ? 'SS' : '3B';
  P.moves[cv] = [{ t: 0, x: FPOS[cv].x, z: FPOS[cv].z }, { t: tA - 0.2, x: B.x - 0.6, z: B.z + 0.5 }];
  for (const b of sl.from) {
    const rr0 = M.bases[b - 1], spd = runSpeed(M.sides[rr0.s].lineup[rr0.i]);
    const arrive = b === lead ? tA + (sl.ok ? -0.15 : 0.22) : tA - 0.4;
    P.runners.push({ who: b, from: b, to: b + 1, t0: arrive - BASE_LEN / spd, spd, outAt: b === lead && !sl.ok ? tA + 0.22 : null, slide: true });
  }
  P.pops.push({ t: tA + 0.2, x: B.x, z: B.z, text: sl.ok ? 'SAFE' : 'OUT', c: sl.ok ? '#5bff9b' : '#ff5b5b' });
  for (let b = 1; b <= 3; b++) if (M.bases[b - 1] && !sl.from.includes(b)) P.runners.push({ who: b, from: b, to: b, t0: 0, spd: 7, outAt: null });
  P.dur = tA + 1.4; P.t = 0;
  M.play = P; M.afterSteal = M.phase;
  toPhase(M, 'play');
}
function applySteal(M, P) {
  const sl = P.steal, B = M.bases, lead = sl.from[0];
  const nb = B.slice();
  for (const b of sl.from.slice().sort((a, b2) => b2 - a)) {
    const r = B[b - 1]; nb[b - 1] = null;
    if (b === lead && !sl.ok) continue;
    nb[b] = r;
  }
  M.bases = nb;
  const text = sl.ok ? (sl.from.length > 1 ? '雙盜壘成功！' : `盜${BASE_NAME[lead + 1]}成功！`) : `盜${BASE_NAME[lead + 1]}失敗，出局`;
  ev(M, 'steal', { ok: sl.ok });
  if (!sl.ok) { M.outs++; fldSide(M).ps[fldSide(M).pIdx].outs++; addMojo(M, 'pit', 1); } else addMojo(M, 'pit', -1);
  M.call = { text, color: sl.ok ? '#7dffb0' : '#ff6b6b', t: M.time };
  M.play = null;
  if (M.outs >= 3 && !M.abOver) { M.abOver = true; M.keepBatter = true; M.banner = { text: sl.ok ? text : '盜壘失敗', sub: '三出局', color: '#ff6b6b' }; toPhase(M, 'result'); return; }
  if (M.abOver) { toPhase(M, 'result'); return; }
  toPhase(M, 'after');
}
function sendRes(M) { if (M.net && batCtrl(M) === 'user') M.net.send('res', { seq: M.seq, out: M.out }); }
function stripPitch(pc) { const o = {}; for (const k of ['type', 'name', 'kmh', 'fx', 'fy', 'bx', 'by', 'rx', 'ry', 'T', 'inZone', 'aim']) o[k] = pc[k]; return o; }

function newBatter(M) {
  M.balls = 0; M.strikes = 0; M.abOver = false; M.banner = null; M.abLog = []; M.fb = null;
  const fld = fldSide(M);
  if (fatigue(fld) >= 0.85 && fld.pIdx < fld.staff.length - 1) {
    fld.pIdx++; fld.pc = 0; fld.ps[fld.pIdx].used = true;
    ev(M, 'change', { p: curPitcher(M) });
    M.change = { p: curPitcher(M), t: M.time };
  }
  toPhase(M, 'newBatter');
}

function logPitch(M, k) { if (M.pitch) M.abLog.push({ x: M.pitch.fx, y: M.pitch.fy, k, kmh: M.pitch.kmh, name: M.pitch.name }); }
function applyCall(M, k) {
  const bat = batSide(M), fld = fldSide(M), bi = bat.order, b = bat.bs[bi], ps = fld.ps[fld.pIdx];
  logPitch(M, k);
  if (M.fb == null && batCtrl(M) === 'user' && k !== 'foul') M.fb = { swung: false, ball: k === 'ball', t: M.time };
  if (M.pitch) M.prevKmh = M.pitch.kmh;
  let text = '', color = '#fff';
  if (k === 'ball') {
    M.balls++; text = '壞球'; color = '#7fd0ff';
    if (M.balls >= 4) {
      text = '四壞球保送'; b.BB++; ps.BB++; M.abOver = true;
      addMojo(M, 'pit', -1);
      walk(M, { s: M.half, i: bi });
      M.banner = { text: '四壞球保送', sub: '', color: '#7fd0ff' };
      ev(M, 'walk');
    }
  } else if (k === 'strike' || k === 'whiff') {
    M.strikes++; text = k === 'whiff' ? '揮棒落空' : '好球'; color = '#ffe066';
    if (M.strikes >= 3) {
      b.AB++; b.K++; ps.K++; ps.outs++; M.outs++; M.abOver = true;
      addMojo(M, 'bat', -1); addMojo(M, 'pit', 1);
      text = k === 'whiff' ? '揮棒三振！' : '站著不動三振！';
      M.banner = { text: '三振！', sub: k === 'whiff' ? '揮棒落空' : '好球進壘', color: '#ff6b6b' };
      ev(M, 'strikeout', { user: pitCtrl(M) === 'user' });
    }
  } else if (k === 'foul') {
    if (M.strikes < 2) M.strikes++;
    text = '界外球'; color = '#ffd27f';
  }
  M.call = { text, color, t: M.time };
  ev(M, 'call', { k });
  toPhase(M, 'after');
}
function walk(M, runner) {
  const B = M.bases;
  if (B[0]) { if (B[1]) { if (B[2]) score(M, 1, true); B[2] = B[1]; } B[1] = B[0]; }
  B[0] = runner;
  checkWalkoff(M);
}
function score(M, n, rbi) {
  if (n <= 0) return;
  const bat = batSide(M), fld = fldSide(M);
  bat.R += n; M.halfRuns += n; fld.ps[fld.pIdx].R += n;
  if (rbi) bat.bs[bat.order].RBI += n;
  ev(M, 'run', { n });
}
function applyPlay(M, P) {
  const bat = batSide(M), fld = fldSide(M), bi = bat.order, b = bat.bs[bi], ps = fld.ps[fld.pIdx];
  const old = M.bases.slice();
  const nb = [null, null, null];
  for (let i = 0; i < 3; i++) if (P.finals[i] != null && old[P.finals[i] - 1]) nb[i] = old[P.finals[i] - 1];
  if (P.batterFinal >= 1 && P.batterFinal <= 3) nb[P.batterFinal - 1] = { s: M.half, i: bi };
  M.outs += P.outs; ps.outs += P.outs;
  if (M.outs >= 3) for (let i = 0; i < 3; i++) nb[i] = null;
  M.bases = nb;
  if (!P.sac) b.AB++;
  if (P.kind === 'HIT' || P.kind === 'HR') {
    b.H++; bat.H++; ps.H++;
    if (P.hit === 2) b.D2++; if (P.hit === 3) b.D3++; if (P.hit === 4) b.HR++;
    addMojo(M, 'bat', P.hit >= 4 ? 2 : 1); addMojo(M, 'pit', P.hit >= 4 ? -2 : -1);
  } else if (P.outs >= 2) addMojo(M, 'pit', 1);
  if (P.err) fld.E++;
  score(M, P.runs, false);
  b.RBI += P.rbi;
  M.abOver = true;
  const sub = P.runs > 0 && M.outs < 3 ? `得 ${P.runs} 分！` : '';
  const good = P.kind === 'HIT' || P.kind === 'HR' || P.kind === 'ERR';
  M.banner = { text: P.label, sub, color: P.kind === 'HR' ? '#ffd84a' : good ? '#7dffb0' : P.kind === 'DP' ? '#ff6b6b' : '#ffffff', long: P.kind === 'HR', kind: P.kind };
  ev(M, 'result', { kind: P.kind, runs: P.runs, hit: P.hit, userBat: batCtrl(M) === 'user' });
  checkWalkoff(M);
  toPhase(M, 'result');
}
function checkWalkoff(M) {
  if (M.half === 1 && M.inning >= M.cfg.innings && M.sides[1].R > M.sides[0].R) { M.walkoff = true; }
}
function endAB(M) {
  const bat = batSide(M);
  if (!M.keepBatter) bat.order = (bat.order + 1) % 9;
  M.keepBatter = false;
  M.banner = null;
  if (M.walkoff) { M.sides[1].line[M.inning - 1] = M.halfRuns; return finish(M); }
  if (M.outs >= 3) { bat.line[M.inning - 1] = M.halfRuns; ev(M, 'halfEnd'); toPhase(M, 'halfEnd'); return; }
  newBatter(M);
}
function nextHalf(M) {
  const A = M.sides[0], H = M.sides[1], last = M.inning >= M.cfg.innings;
  if (M.half === 0 && last && H.R > A.R) { H.line[M.inning - 1] = 'X'; return finish(M); }
  if (M.half === 1 && last && (H.R !== A.R || M.inning >= M.maxInn)) return finish(M);
  if (M.half === 0) M.half = 1; else { M.half = 0; M.inning++; }
  M.outs = 0; M.balls = 0; M.strikes = 0; M.bases = [null, null, null]; M.halfRuns = 0;
  toPhase(M, 'halfIntro'); ev(M, 'halfIntro');
}
function finish(M) {
  M.over = true;
  const A = M.sides[0].R, H = M.sides[1].R;
  M.winner = A > H ? 0 : H > A ? 1 : -1;
  toPhase(M, 'final'); ev(M, 'final', { winner: M.winner });
}
function mvp(M, side) {
  const s = M.sides[side]; let best = 0, bv = -1;
  s.bs.forEach((b, i) => { const v = b.H * 2 + b.HR * 4 + b.RBI * 2 + b.D2 + b.D3 * 2 + b.BB * 0.5; if (v > bv) { bv = v; best = i; } });
  return { p: s.lineup[best], st: s.bs[best] };
}
// 給連線用：比對狀態
function checksum(M) { return [M.inning, M.half, M.outs, M.balls, M.strikes, M.sides[0].R, M.sides[1].R, M.bases.map(b => b ? b.i : '-').join(''), M.sides[0].order, M.sides[1].order].join('|'); }

const API = { STRAT_NAME, BASE_NAME, finishPlay, canSteal, stealRunners, TEAMS, ROSTERS, PITCHES, DIFF, ASSIST, effCursor, EGO_OF_DIFF, egoParams, egoRank, MOJO_NAME, batMojo, pitMojo, effBatter, effPitcher, meterGuide, meterDrift, METER_T, BASE, FPOS, FIELDERS, POS_NAME, ZONE, WIND, SWING_LAG, RELEASE_Z, fenceR, inZone, zoneDist, pitchPos, contactResult, resolvePlay, foulPath, ballAt, fielderAt, runnerAt, cpuChoosePitch, cpuSwing,
  newMatch, update, makePitch, batSide, fldSide, curBatter, curPitcher, fatigue, batCtrl, pitCtrl, cursorRadii, mvp, checksum, setSeed, clamp, lerp, gauss, rand: () => R(), DEG };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.Core = API;
})(typeof window !== 'undefined' ? window : globalThis);
