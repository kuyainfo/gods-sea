/* =====================================================================
   諸神之海 SEA OF THE GODS — 共用核心（設定 / 資料庫 / 繪圖）
   玩家端 index.html、投影端 tv.html、後台 admin.html 都會載入這支檔案
   ===================================================================== */
(function () {
  'use strict';

  /* ───────── ① Firebase 設定 ─────────
     建好 Firebase 專案後，把設定貼在這裡（三個頁面共用這一份）。
     維持 null ＝「本機測試模式」：資料存在瀏覽器裡，同一個瀏覽器開多個分頁就能互通。
     範例：
     const FIREBASE_CONFIG = {
       apiKey: "xxx",
       authDomain: "kuya-gods-sea.firebaseapp.com",
       databaseURL: "https://kuya-gods-sea-default-rtdb.asia-southeast1.firebasedatabase.app",
       projectId: "kuya-gods-sea",
       storageBucket: "kuya-gods-sea.firebasestorage.app",
       messagingSenderId: "xxx",
       appId: "xxx"
     };
  */
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyDl_NqANwk_lsfEL5kOyC1RJi29DLvGPU8",
    authDomain: "kuya-candy-game.firebaseapp.com",
    databaseURL: "https://kuya-candy-game-default-rtdb.firebaseio.com",
    projectId: "kuya-candy-game",
    storageBucket: "kuya-candy-game.firebasestorage.app",
    messagingSenderId: "105923267148",
    appId: "1:105923267148:web:1f0e0db9de8cc2876c42e9"
  };

  const ROOT = 'gods_sea';
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';

  /* 後台可調的預設值 */
  const DEFAULT_CFG = {
    target: 300,      // 抵達終點需要的點擊數
    grace: 30,        // 第一名抵達後，倒數幾秒結束
    maxTime: 180,     // 最長比賽秒數（保險用）
    freq: 'mid',      // 突發事件頻率 low / mid / high
    ev: { wp: true, sr: true, cy: true, ae: true },
    mode: 'team',     // 賽制：team＝團體賽（分桌登入、桌隊排名）／solo＝個人賽（只填名字、個人排名）
    tables: 60,       // 總桌數（玩家下拉選單 1～N 桌）
    tbMode: 'top',    // 比桌計分：top＝每桌前 N 名平均（不足 N 人缺的以 0 計）／all＝全桌平均
    tbTop: 5          // 比桌取前幾名
  };

  const EVENTS = {
    wp: { icon: '🌀', name: '卡律布狄斯漩渦', tv: '捲入了卡律布狄斯漩渦！' },
    sr: { icon: '🎶', name: '賽蓮之歌', tv: '聽見了賽蓮的歌聲…' },
    cy: { icon: '☄️', name: '獨眼巨人的巨石', tv: '遭到獨眼巨人的巨石攻擊！' },
    ae: { icon: '🌬️', name: '風神之袋', tv: '打開了風神之袋，順風加速！' }
  };

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = () => rej(new Error('載入失敗：' + src));
      document.head.appendChild(s);
    });
  }

  /* ───────── Firebase 後端 ───────── */
  const FB = {
    async init() {
      await loadScript(SDK + 'firebase-app-compat.js');
      await loadScript(SDK + 'firebase-database-compat.js');
      firebase.initializeApp(FIREBASE_CONFIG);
      // 亞洲區資料庫必須明確帶 databaseURL，否則寫入會無聲失敗
      this.db = firebase.app().database(FIREBASE_CONFIG.databaseURL);
      this.offset = 0;
      this.db.ref('.info/serverTimeOffset').on('value', s => { this.offset = s.val() || 0; });
    },
    r(p) { return this.db.ref(p); },
    on(p, cb) {
      const ref = this.r(p); const h = s => cb(s.val());
      ref.on('value', h); return () => ref.off('value', h);
    },
    onTop(p, child, n, cb) {
      const q = this.r(p).orderByChild(child).limitToLast(n);
      const h = s => {
        const a = [];
        s.forEach(c => { const v = c.val(); if (v && typeof v === 'object') a.push(Object.assign({ key: c.key }, v)); });
        a.reverse(); cb(a);
      };
      q.on('value', h); return () => q.off('value', h);
    },
    get(p) { return this.r(p).once('value').then(s => s.val()); },
    set(p, v) { return this.r(p).set(v); },
    update(p, o) { return this.r(p).update(o); },
    remove(p) { return this.r(p).remove(); },
    txn(p, fn) { return this.r(p).transaction(fn).then(r => ({ committed: r.committed, val: r.snapshot.val() })); },
    now() { return Date.now() + this.offset; },
    onConnected(cb) { this.r('.info/connected').on('value', s => cb(s.val() === true)); }
  };

  /* ───────── 本機測試後端（localStorage，每個欄位一個 key，分頁間自動同步） ───────── */
  const LP = 'gsmock:';
  const LOCAL = {
    listeners: new Set(), pending: false,
    async init() {
      window.addEventListener('storage', e => { if (!e.key || e.key.startsWith(LP)) this.notify(); });
    },
    norm(p) { return String(p).replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/'); },
    keys() {
      const a = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(LP)) a.push(k); }
      return a;
    },
    read(p) {
      p = this.norm(p);
      const exact = localStorage.getItem(LP + p);
      if (exact !== null) return JSON.parse(exact);
      const pre = LP + p + '/'; let out = null;
      for (const k of this.keys()) {
        if (!k.startsWith(pre)) continue;
        const parts = k.slice(pre.length).split('/');
        out = out || {}; let o = out;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
          o = o[parts[i]];
        }
        o[parts[parts.length - 1]] = JSON.parse(localStorage.getItem(k));
      }
      return out;
    },
    writeRaw(p, v) {
      p = this.norm(p);
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i++) localStorage.removeItem(LP + parts.slice(0, i).join('/'));
      localStorage.removeItem(LP + p);
      const pre = LP + p + '/';
      for (const k of this.keys()) if (k.startsWith(pre)) localStorage.removeItem(k);
      this.flat(p, v);
    },
    flat(p, v) {
      if (v === null || v === undefined) return;
      if (typeof v === 'object') { for (const k in v) this.flat(p + '/' + k, v[k]); }
      else localStorage.setItem(LP + p, JSON.stringify(v));
    },
    set(p, v) { this.writeRaw(p, v); this.notify(); return Promise.resolve(); },
    update(p, o) { for (const k in o) this.writeRaw(p + '/' + k, o[k]); this.notify(); return Promise.resolve(); },
    remove(p) { this.writeRaw(p, null); this.notify(); return Promise.resolve(); },
    get(p) { return Promise.resolve(this.read(p)); },
    txn(p, fn) {
      const cur = this.read(p); const nv = fn(cur);
      if (nv === undefined) return Promise.resolve({ committed: false, val: cur });
      this.writeRaw(p, nv); this.notify();
      return Promise.resolve({ committed: true, val: this.read(p) });
    },
    on(p, cb) { const L = { kind: 'v', p, cb }; this.listeners.add(L); setTimeout(() => this.fire(L), 0); return () => this.listeners.delete(L); },
    onTop(p, child, n, cb) { const L = { kind: 'top', p, child, n, cb }; this.listeners.add(L); setTimeout(() => this.fire(L), 0); return () => this.listeners.delete(L); },
    compute(L) {
      const v = this.read(L.p);
      if (L.kind === 'v') return v;
      return Object.entries(v || {})
        .filter(([, x]) => x && typeof x === 'object' && typeof x[L.child] === 'number')
        .map(([k, x]) => Object.assign({ key: k }, x))
        .sort((a, b) => b[L.child] - a[L.child]).slice(0, L.n);
    },
    fire(L) {
      if (!this.listeners.has(L)) return;
      const v = this.compute(L); const j = JSON.stringify(v);
      if (j === L.last) return; L.last = j;
      try { L.cb(v); } catch (e) { console.error(e); }
    },
    notify() {
      if (this.pending) return; this.pending = true;
      setTimeout(() => { this.pending = false; for (const L of this.listeners) this.fire(L); }, 16);
    },
    now() { return Date.now(); },
    onConnected(cb) { setTimeout(() => cb(true), 0); }
  };

  /* ───────── 工具 ───────── */
  function hash(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  const TAU = Math.PI * 2;
  const spriteCache = {};
  function sprite(key, w, h, fn) {
    if (!spriteCache[key]) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); spriteCache[key] = c; }
    return spriteCache[key];
  }
  function cloudSprite(i) {
    return sprite('cl' + i, 560, 220, (c) => {
      const n = 9 + Math.floor(hash(i + 40) * 6);
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1);
        const cx = 70 + u * 420 + (hash(i * 13 + k) - 0.5) * 40;
        const r = (34 + hash(i * 5 + k) * 40) * (0.6 + Math.sin(u * Math.PI) * 0.6);
        const cy = 140 - Math.sin(u * Math.PI) * 40 + (hash(i * 7 + k) - 0.5) * 20;
        const g = c.createRadialGradient(cx, cy - r * 0.35, r * 0.1, cx, cy, r);
        g.addColorStop(0, 'rgba(150,140,200,.4)'); g.addColorStop(0.55, 'rgba(70,62,130,.28)'); g.addColorStop(1, 'rgba(40,34,90,0)');
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
      }
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1), cx = 70 + u * 420, cy = 112 - Math.sin(u * Math.PI) * 44;
        const g = c.createRadialGradient(cx, cy, 2, cx, cy, 30);
        g.addColorStop(0, 'rgba(255,225,190,.16)'); g.addColorStop(1, 'rgba(255,225,190,0)');
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, 30, 0, TAU); c.fill();
      }
    });
  }

  const GS = window.GS = {
    ROOT, DEFAULT_CFG, EVENTS, LOCAL_MODE: !FIREBASE_CONFIG, db: null, hash,
    async ready() {
      const b = FIREBASE_CONFIG ? FB : LOCAL;
      await b.init(); GS.db = b;
      if (!FIREBASE_CONFIG) {
        const tag = document.createElement('div');
        tag.textContent = '本機測試模式';
        tag.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;font:12px sans-serif;color:#fff;background:rgba(168,50,42,.85);padding:3px 8px;border-radius:10px;pointer-events:none';
        document.body.appendChild(tag);
      }
      return b;
    },
    p(sub) { return ROOT + '/' + sub; },
    cleanName(n) { return String(n || '').replace(/[.#$\[\]\/\\<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 10); },
    uid() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },
    cfgOf(g) {
      const src = (g && g.cfg) || {};
      const c = Object.assign({}, DEFAULT_CFG, src);
      c.ev = Object.assign({}, DEFAULT_CFG.ev, src.ev || {});
      return c;
    },
    /* 排序分數：已抵達者依抵達順序排最前，其餘依距離 */
    score(d, f) { return f ? 2000000 - f : d; },
    /* 比賽結束時間：最長時間 / 第一名抵達+倒數 / 後台強制結束，取最早者 */
    endAt(g, fin) {
      if (!g || !g.startAt) return Infinity;
      const c = GS.cfgOf(g);
      let e = g.startAt + c.maxTime * 1000;
      if (fin && fin.firstAt) e = Math.min(e, fin.firstAt + c.grace * 1000);
      if (g.forceEndAt) e = Math.min(e, g.forceEndAt);
      return e;
    },
    pct(p, cfg) { if (!p) return 0; if (p.f) return 100; return Math.max(0, Math.min(99, Math.floor((p.d || 0) / cfg.target * 100))); },
    isTeam(cfg) { return !!cfg && cfg.mode !== 'solo'; },
    /* 桌號文字 */
    tbTxt(tb) { tb = parseInt(tb, 10); return tb > 0 ? `第 ${tb} 桌` : ''; },
    tbShort(tb) { tb = parseInt(tb, 10); return tb > 0 ? tb + '桌' : ''; },
    /* 比桌結算：傳入全部玩家 {pid:{tb,d,f}}，回傳依名次排好的桌隊陣列 [{tb, sc, n, fin, r}] */
    tableRank(all, cfg) {
      const g = {};
      Object.values(all || {}).forEach(p => {
        const tb = p && parseInt(p.tb, 10); if (!(tb > 0)) return;
        const v = p.f ? 100 : Math.max(0, Math.min(99.9, (p.d || 0) / cfg.target * 100));
        (g[tb] = g[tb] || { tb, vals: [], fin: 0 }).vals.push(v);
        if (p.f) g[tb].fin++;
      });
      const topN = Math.max(1, parseInt(cfg.tbTop, 10) || 5);
      const arr = Object.values(g).map(x => {
        x.vals.sort((a, b) => b - a);
        const sum = cfg.tbMode === 'all' ? x.vals.reduce((s, v) => s + v, 0) : x.vals.slice(0, topN).reduce((s, v) => s + v, 0);
        const div = cfg.tbMode === 'all' ? x.vals.length : topN;
        return { tb: x.tb, sc: Math.round(sum / div * 10) / 10, n: x.vals.length, fin: x.fin };
      });
      arr.sort((a, b) => b.sc - a.sc || b.fin - a.fin || b.n - a.n || a.tb - b.tb);
      arr.forEach((x, i) => x.r = i + 1);
      return arr;
    },

    /* ═════════════════════ 繪圖 ═════════════════════ */

    /* 整個場景（天空、遠山、中景島嶼、海、事件布景）。ev = {type, side} */
    drawScene(ctx, w, h, hy, scroll, t, S, ev) {
      ev = ev || {};
      GS.drawSky(ctx, w, hy, t, scroll, S);
      if (ev.type === 'ae') GS.drawAeolus(ctx, w * 0.17, hy * 0.5, S * 0.9, t);
      GS.drawFar(ctx, w, hy, scroll, S);
      GS.drawMid(ctx, w, hy, scroll, S, t);
      GS.drawSea(ctx, w, h, hy, scroll, t, S);
      if (ev.type === 'sr') GS.drawSirens(ctx, w * 0.8, hy + 12 * S, S * 1.15, t);
      if (ev.type === 'cy') GS.drawCyclops(ctx, ev.side === 'R' ? w * 0.86 : w * 0.14, hy + 6 * S, S * 0.8, t, ev.side === 'R' ? -1 : 1);
    },

    drawSky(ctx, w, hy, t, scroll, S) {
      scroll = scroll || 0; S = S || 1;
      const g = ctx.createLinearGradient(0, 0, 0, hy);
      g.addColorStop(0, '#050818'); g.addColorStop(0.45, '#15164a'); g.addColorStop(0.76, '#46295c');
      g.addColorStop(0.92, '#a24e5c'); g.addColorStop(1, '#e48c4a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, hy + 2);
      for (let i = 0; i < 130; i++) {
        const x = hash(i) * w, y = hash(i + 99) * hy * 0.72, b = hash(i + 7);
        ctx.globalAlpha = (0.2 + 0.7 * b) * (0.55 + 0.45 * Math.sin(t * (1 + b * 2) + i));
        ctx.fillStyle = b > 0.93 ? '#ffe9b0' : '#fff';
        const z = b > 0.9 ? 2.2 : 1.3; ctx.fillRect(x, y, z, z);
      }
      ctx.globalAlpha = 1;
      // 月亮
      const mx = w * 0.8, my = hy * 0.3, mr = Math.max(16, Math.min(w, hy) * 0.085);
      let mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 4.4);
      mg.addColorStop(0, 'rgba(255,232,180,.34)'); mg.addColorStop(0.4, 'rgba(255,220,170,.09)'); mg.addColorStop(1, 'rgba(255,220,170,0)');
      ctx.fillStyle = mg; ctx.fillRect(mx - mr * 4.4, my - mr * 4.4, mr * 8.8, mr * 8.8);
      mg = ctx.createRadialGradient(mx - mr * 0.35, my - mr * 0.35, mr * 0.1, mx, my, mr);
      mg.addColorStop(0, '#fffaf0'); mg.addColorStop(0.7, '#f3e2b8'); mg.addColorStop(1, '#d6bb84');
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(160,140,100,.26)';
      [[-0.3, -0.2, 0.22], [0.35, 0.25, 0.15], [0.1, -0.45, 0.1], [-0.15, 0.4, 0.12], [0.45, -0.15, 0.08]].forEach(([a, b, c]) => {
        ctx.beginPath(); ctx.arc(mx + a * mr, my + b * mr, c * mr, 0, TAU); ctx.fill();
      });
      // 雲
      for (let i = 0; i < 5; i++) {
        const sp = cloudSprite(i % 4), k = 0.75 + hash(i + 3) * 0.6;
        const cw = 560 * S * k, ch = 220 * S * k, span = w + cw * 2;
        const x = (((i * span / 5 - t * (5 + i * 2) * S - scroll * 0.04) % span) + span) % span - cw;
        ctx.drawImage(sp, x, hy * (0.02 + hash(i + 11) * 0.5), cw, ch);
      }
      // 遠方閃電（宙斯在看）
      const PER = 9, seed = Math.floor(t / PER), lt = t - seed * PER - hash(seed) * 5;
      if (lt > 0 && lt < 0.4 && (lt < 0.07 || (lt > 0.16 && lt < 0.27))) {
        const bx = w * (0.12 + hash(seed + 1) * 0.5);
        ctx.fillStyle = 'rgba(190,200,255,.16)'; ctx.fillRect(0, 0, w, hy);
        ctx.save(); ctx.strokeStyle = '#eef1ff'; ctx.lineWidth = 1.6 * S + 0.8; ctx.shadowColor = '#9fb4ff'; ctx.shadowBlur = 16 * S;
        ctx.beginPath(); let px = bx, py = hy * 0.06; ctx.moveTo(px, py);
        const pts = [];
        for (let k = 1; k <= 9; k++) { px += (hash(seed * 31 + k) - 0.5) * 36 * S; py += hy * 0.075; ctx.lineTo(px, py); pts.push([px, py]); }
        ctx.moveTo(pts[3][0], pts[3][1]);
        let qx = pts[3][0], qy = pts[3][1];
        for (let k = 0; k < 3; k++) { qx += (8 + hash(seed + k) * 14) * S; qy += hy * 0.06; ctx.lineTo(qx, qy); }
        ctx.stroke(); ctx.restore();
      }
    },

    drawTemple(ctx, x, y, s, col, lit) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = col;
      ctx.fillRect(-46, -6, 92, 6); ctx.fillRect(-42, -10, 84, 4);
      if (lit) {
        const g = ctx.createLinearGradient(0, -40, 0, -10);
        g.addColorStop(0, 'rgba(255,170,90,.12)'); g.addColorStop(1, 'rgba(255,170,90,.6)');
        ctx.fillStyle = g; ctx.fillRect(-36, -40, 72, 30); ctx.fillStyle = col;
      }
      for (let c = 0; c < 7; c++) ctx.fillRect(-36 + c * 11.3, -40, 5, 30);
      ctx.fillRect(-40, -46, 80, 6);
      ctx.beginPath(); ctx.moveTo(-43, -46); ctx.lineTo(0, -61); ctx.lineTo(43, -46); ctx.closePath(); ctx.fill();
      ctx.restore();
    },

    drawStatue(ctx, x, y, s, col) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineCap = 'round';
      ctx.fillRect(-9, -12, 18, 12); ctx.fillRect(-11, -15, 22, 3);
      ctx.beginPath(); ctx.moveTo(-6, -15); ctx.lineTo(-4, -34); ctx.lineTo(-8, -48); ctx.lineTo(8, -48); ctx.lineTo(4, -34); ctx.lineTo(6, -15); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -53, 4.6, 0, TAU); ctx.fill();
      ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(6, -46); ctx.lineTo(13, -58); ctx.moveTo(-6, -46); ctx.lineTo(-11, -32); ctx.stroke();
      ctx.lineWidth = 1.8; ctx.beginPath();
      ctx.moveTo(14, -18); ctx.lineTo(14, -76);
      ctx.moveTo(9, -71); ctx.lineTo(9, -64); ctx.quadraticCurveTo(9, -60, 14, -60); ctx.quadraticCurveTo(19, -60, 19, -64); ctx.lineTo(19, -71);
      ctx.stroke(); ctx.restore();
    },

    drawFar(ctx, w, hy, scroll, S) {
      const off = scroll * 0.12;
      const ridge = u => Math.max(4, 36 + 24 * Math.sin(u / 190) + 16 * Math.sin(u / 83 + 1.3) + 8 * Math.sin(u / 37 + 0.7));
      const g = ctx.createLinearGradient(0, hy - 90 * S, 0, hy);
      g.addColorStop(0, '#382b5c'); g.addColorStop(1, '#5c3a5c');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, hy);
      for (let x = 0; x <= w + 12; x += 12) ctx.lineTo(x, hy - ridge((x + off) / S) * S);
      ctx.lineTo(w, hy); ctx.closePath(); ctx.fill();
      const gap = 560, k0 = Math.floor(off / S / gap) - 1;
      for (let k = k0; k < k0 + Math.ceil(w / S / gap) + 3; k++) {
        if (hash(k * 1.7) < 0.45) continue;
        const u = k * gap + hash(k) * 200;
        GS.drawTemple(ctx, u * S - off, hy - ridge(u) * S + 1, S * 0.5, '#2c2250', hash(k + 3) > 0.5);
      }
      const hz = ctx.createLinearGradient(0, hy - 34 * S, 0, hy);
      hz.addColorStop(0, 'rgba(228,140,74,0)'); hz.addColorStop(1, 'rgba(228,140,74,.2)');
      ctx.fillStyle = hz; ctx.fillRect(0, hy - 34 * S, w, 34 * S);
    },

    drawMid(ctx, w, hy, scroll, S, t) {
      const off = scroll * 0.3, gap = 640, k0 = Math.floor(off / S / gap) - 1;
      for (let k = k0; k < k0 + Math.ceil(w / S / gap) + 3; k++) {
        if (hash(k * 3.1) < 0.3) continue;
        const x = (k * gap + hash(k) * 160) * S - off;
        const iw = (190 + hash(k + 5) * 280) * S, ih = (30 + hash(k + 9) * 62) * S;
        const g = ctx.createLinearGradient(0, hy - ih, 0, hy);
        g.addColorStop(0, '#2b2046'); g.addColorStop(1, '#171230');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, hy + 2);
        ctx.bezierCurveTo(x + iw * 0.15, hy - ih * 0.6, x + iw * 0.3, hy - ih * 1.1, x + iw * 0.5, hy - ih);
        ctx.bezierCurveTo(x + iw * 0.65, hy - ih * 0.95, x + iw * 0.75, hy - ih * 0.5, x + iw * 0.82, hy - ih * 0.45);
        ctx.lineTo(x + iw * 0.86, hy - ih * 0.1); ctx.lineTo(x + iw, hy + 2); ctx.closePath(); ctx.fill();
        // 月光邊緣
        ctx.strokeStyle = 'rgba(255,214,160,.22)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x + iw * 0.3, hy - ih * 0.92);
        ctx.bezierCurveTo(x + iw * 0.4, hy - ih * 1.02, x + iw * 0.6, hy - ih * 1.0, x + iw * 0.82, hy - ih * 0.45); ctx.stroke();
        const f = hash(k + 13), topY = hy - ih * 0.98, cx = x + iw * 0.5;
        if (f < 0.36) {
          ctx.fillStyle = '#120d24';
          for (let c = 0; c < 4; c++) {
            const tx = cx + (c - 1.5) * 13 * S, th = (14 + hash(k * 9 + c) * 10) * S;
            ctx.beginPath(); ctx.ellipse(tx, topY - th * 0.9 + Math.abs(c - 1.5) * 4 * S, 3.6 * S, th, 0, 0, TAU); ctx.fill();
          }
        } else if (f < 0.68) {
          ctx.fillStyle = '#3a2f5e';
          for (let c = 0; c < 4; c++) {
            const hgt = (c === 1 ? 12 : 24 + hash(k + c) * 10) * S, cx2 = cx + (c - 1.5) * 12 * S;
            ctx.fillRect(cx2 - 2.4 * S, topY - hgt, 4.8 * S, hgt);
            if (c !== 1) ctx.fillRect(cx2 - 3.6 * S, topY - hgt - 2.4 * S, 7.2 * S, 2.4 * S);
          }
          ctx.fillRect(cx - 24 * S, topY - 34 * S, 30 * S, 3 * S);
        } else {
          GS.drawStatue(ctx, cx, topY + 2 * S, S * 0.75, '#3a2f5e');
        }
      }
    },

    drawSea(ctx, w, h, hy, scroll, t, S) {
      S = S || 1;
      const g = ctx.createLinearGradient(0, hy, 0, h);
      g.addColorStop(0, '#5d4a6e'); g.addColorStop(0.04, '#22406a'); g.addColorStop(0.35, '#0f2a48'); g.addColorStop(1, '#020a16');
      ctx.fillStyle = g; ctx.fillRect(0, hy, w, h - hy);
      ctx.fillStyle = 'rgba(255,190,140,.3)'; ctx.fillRect(0, hy, w, 1.5);
      // 月光海面
      const mx = w * 0.8;
      for (let k = 0; k < 28; k++) {
        const p = k / 27, y = hy + 3 + p * p * (h - hy) * 0.8, spread = 12 * S + p * 110 * S, n = 2 + Math.floor(p * 4);
        for (let j = 0; j < n; j++) {
          const sd = k * 7 + j, fl = Math.sin(t * (2 + hash(sd) * 3) + sd);
          if (fl < 0) continue;
          const ww = (6 + hash(sd + 1) * 24) * S * (0.4 + p) * fl;
          const xx = mx + (hash(sd + 2) - 0.5) * spread * 2 + Math.sin(t + k) * 4 * S;
          ctx.fillStyle = `rgba(255,236,190,${(0.6 - p * 0.42) * fl})`;
          ctx.fillRect(xx - ww / 2, y, ww, 1 + p * 2.4 * S);
        }
      }
      for (let L = 0; L < 9; L++) {
        const p = L / 8, y = hy + (h - hy) * (0.03 + p * p * 0.85);
        const amp = (1.2 + p * 5) * S, len = (40 + p * 90) * S, sp = 0.25 + p * 1.1;
        ctx.strokeStyle = `rgba(150,200,255,${0.05 + p * 0.09})`; ctx.lineWidth = 0.8 + p * 1.6 * S;
        ctx.beginPath();
        for (let x = 0; x <= w + 10; x += 10) {
          const yy = y + Math.sin((x + scroll * sp) / len + t * 1.3 + L * 1.7) * amp;
          x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
        }
        ctx.stroke();
      }
      for (let i = 0; i < 46; i++) {
        const p = hash(i + 300), y = hy + (h - hy) * (0.05 + p * p * 0.9), sp = 0.25 + p * 1.1, span = w + 60;
        const x = (((hash(i + 400) * span - scroll * sp - t * 10) % span) + span) % span - 30;
        const a = Math.sin(t * 2 + i); if (a < 0.2) continue;
        const L = (6 + p * 16) * S;
        ctx.strokeStyle = `rgba(210,235,255,${a * (0.14 + p * 0.25)})`; ctx.lineWidth = 1 + p * 1.2 * S;
        ctx.beginPath(); ctx.moveTo(x - L, y); ctx.quadraticCurveTo(x, y - 3 * S * p - 1, x + L, y); ctx.stroke();
      }
    },

    /* ───── 事件布景 ───── */
    drawWhirl(ctx, x, y, r, t) {
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.3);
      const g = ctx.createRadialGradient(0, 0, r * 0.04, 0, 0, r);
      g.addColorStop(0, 'rgba(0,4,12,.9)'); g.addColorStop(0.45, 'rgba(4,28,52,.55)'); g.addColorStop(1, 'rgba(4,28,52,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      for (let k = 0; k < 6; k++) {
        ctx.strokeStyle = `rgba(190,232,255,${0.62 - k * 0.09})`; ctx.lineWidth = Math.max(1, (5 - k * 0.7) * r / 200);
        ctx.beginPath();
        for (let a = 0; a < TAU * 2; a += 0.14) {
          const rr = r * (0.1 + a / (TAU * 2)) * (1 - k * 0.09), aa = a + t * 3.4 + k * 1.05;
          a ? ctx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr) : ctx.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        }
        ctx.stroke();
      }
      ctx.restore();
    },
    drawSirens(ctx, x, y, s, t) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
      const g = ctx.createRadialGradient(0, -40, 5, 0, -40, 120);
      g.addColorStop(0, `rgba(255,120,200,${0.5 + 0.18 * Math.sin(t * 3)})`); g.addColorStop(1, 'rgba(255,120,200,0)');
      ctx.fillStyle = g; ctx.fillRect(-130, -160, 260, 180);
      ctx.fillStyle = '#1a1228'; ctx.beginPath();
      ctx.moveTo(-84, 8); ctx.lineTo(-62, -18); ctx.lineTo(-40, -28); ctx.lineTo(-22, -44); ctx.lineTo(6, -40);
      ctx.lineTo(28, -52); ctx.lineTo(52, -30); ctx.lineTo(82, 8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,210,.35)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-62, -18); ctx.lineTo(-40, -28); ctx.lineTo(-22, -44); ctx.lineTo(6, -40); ctx.lineTo(28, -52); ctx.lineTo(52, -30); ctx.stroke();
      [[-20, -44, 1], [28, -52, -1]].forEach(([sx, sy, dir], j) => {
        ctx.save(); ctx.translate(sx, sy); ctx.scale(dir, 1); ctx.fillStyle = '#2a1838'; ctx.strokeStyle = '#2a1838';
        ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(12, 9, 20, 2); ctx.quadraticCurveTo(24, -2, 22, -4); ctx.quadraticCurveTo(10, -1, 4, -2); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-5, 0); ctx.quadraticCurveTo(-7, -12, -3, -22); ctx.lineTo(3, -22); ctx.quadraticCurveTo(5, -12, 5, 0); ctx.fill();
        ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(2, -19); ctx.quadraticCurveTo(10, -26, 9 + Math.sin(t * 2 + j) * 2, -35); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -26, 4.3, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-2, -30);
        for (let k = 0; k <= 7; k++) ctx.lineTo(-4 - k * 3, -27 + k * 3 + Math.sin(t * 3 + k + j) * 1.6);
        for (let k = 7; k >= 0; k--) ctx.lineTo(-1 - k * 3, -24 + k * 3.2 + Math.sin(t * 3 + k + j) * 1.6);
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();
    },
    drawCyclops(ctx, x, y, s, t, dir) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s * dir, s);
      ctx.fillStyle = '#150e22'; ctx.beginPath();
      ctx.moveTo(-95, 8); ctx.lineTo(-72, -38); ctx.lineTo(-34, -58); ctx.lineTo(22, -62); ctx.lineTo(54, -40); ctx.lineTo(86, 8); ctx.closePath(); ctx.fill();
      const sway = Math.sin(t * 2) * 3;
      ctx.fillStyle = '#1f1632';
      ctx.fillRect(-15, -102, 11, 44); ctx.fillRect(4, -102, 11, 44);
      ctx.beginPath(); ctx.ellipse(0, -128, 26, 34, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(sway * 0.3, -172, 16, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1f1632'; ctx.lineCap = 'round'; ctx.lineWidth = 11;
      ctx.beginPath(); ctx.moveTo(-22, -146); ctx.lineTo(-34, -104); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(22, -150); ctx.lineTo(40 + sway, -196); ctx.stroke();
      GS.drawBoulder(ctx, 44 + sway, -212, 15, t);
      const eg = ctx.createRadialGradient(4 + sway * 0.3, -174, 1, 4 + sway * 0.3, -174, 14);
      eg.addColorStop(0, '#fff6c0'); eg.addColorStop(0.3, '#ffb347'); eg.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(4 + sway * 0.3, -174, 14, 0, TAU); ctx.fill();
      ctx.restore();
    },
    drawAeolus(ctx, x, y, s, t) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
      const puffs = [[-60, 10, 34], [-30, -14, 40], [8, -20, 38], [40, -4, 32], [-12, 18, 36], [26, 20, 30], [-50, 30, 24]];
      puffs.forEach(([px, py, r]) => {
        const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.4, r * 0.1, px, py, r);
        g.addColorStop(0, 'rgba(235,232,255,.75)'); g.addColorStop(0.7, 'rgba(160,150,210,.5)'); g.addColorStop(1, 'rgba(120,110,180,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
      });
      ctx.strokeStyle = 'rgba(60,50,110,.75)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(2, -8, 6, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(26, -8, 6, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4, -20); ctx.quadraticCurveTo(4, -26, 10, -20); ctx.moveTo(20, -20); ctx.quadraticCurveTo(28, -26, 34, -20); ctx.stroke();
      const puff = 1 + Math.sin(t * 6) * 0.06;
      ctx.fillStyle = 'rgba(255,200,210,.35)';
      ctx.beginPath(); ctx.arc(-2, 10, 10 * puff, 0, TAU); ctx.arc(34, 10, 10 * puff, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(60,50,110,.8)'; ctx.beginPath(); ctx.ellipse(46, 12, 5, 4 * puff, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,225,150,.75)'; ctx.lineWidth = 2;
      for (let k = 0; k < 5; k++) {
        const p = (t * 1.5 + k / 5) % 1, len = 50 + k * 10;
        ctx.globalAlpha = 1 - p;
        ctx.beginPath(); ctx.moveTo(54 + p * 160, 12 + (k - 2) * 7 * (1 + p));
        ctx.quadraticCurveTo(54 + p * 160 + len / 2, 12 + (k - 2) * 7 * (1 + p) - 6, 54 + p * 160 + len, 12 + (k - 2) * 9 * (1 + p)); ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.restore();
    },
    drawWind(ctx, w, h, t) {
      ctx.save(); ctx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const y = hash(i) * h * 0.75 + h * 0.06, len = 60 + hash(i + 3) * 140;
        const x = ((t * 900 + hash(i + 5) * w * 2) % (w + len * 2)) - len;
        ctx.strokeStyle = `rgba(255,215,120,${0.3 + hash(i + 2) * 0.35})`;
        ctx.lineWidth = 1.5 + hash(i + 8) * 2.5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + Math.sin(t * 4 + i) * 4); ctx.stroke();
      }
      ctx.restore();
    },
    drawNotes(ctx, x, y, t, s) {
      ctx.save(); ctx.font = `${Math.round(30 * s)}px serif`; ctx.textAlign = 'center';
      for (let i = 0; i < 7; i++) {
        const p = (t * 0.45 + i / 7) % 1;
        ctx.globalAlpha = Math.sin(p * Math.PI);
        ctx.fillStyle = i % 2 ? '#ff9ad5' : '#ffd6f2';
        ctx.fillText(i % 2 ? '♪' : '♫', x + Math.sin(t * 2 + i) * 50 * s + (i - 3) * 34 * s, y - p * 150 * s);
      }
      ctx.restore();
    },
    drawBoulder(ctx, x, y, r, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
      g.addColorStop(0, '#9a8f84'); g.addColorStop(0.6, '#6d6259'); g.addColorStop(1, '#3e3630');
      ctx.fillStyle = g; ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = i / 10 * TAU, rr = r * (0.82 + hash(i + 21) * 0.3);
        i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = Math.max(1, r * 0.06);
      ctx.beginPath(); ctx.moveTo(-r * 0.4, r * 0.1); ctx.lineTo(r * 0.1, r * 0.3); ctx.lineTo(r * 0.3, r * 0.6); ctx.stroke();
      ctx.restore();
    },

    /* ───── 維京長船：(x,y)=水線中心，s=縮放，船頭朝右 ───── */
    drawShip(ctx, x, y, s, o) {
      o = o || {};
      const ph = o.phase || 0, t = o.t || 0, lite = !!o.lite;
      const W1 = '#9a6534', W2 = '#5e3a1a', W3 = '#33200f';
      const oarA = i => 0.55 + Math.sin(ph - i * 0.18) * 0.42;
      ctx.save(); ctx.translate(x, y); ctx.rotate(o.tilt || 0); ctx.scale(s, s);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      // 對側船槳
      for (let i = 0; i < 7; i++) {
        ctx.save(); ctx.translate(-75 + i * 30, -14); ctx.rotate(oarA(i + 0.5));
        ctx.strokeStyle = '#4a2c14'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 62); ctx.stroke();
        ctx.fillStyle = '#3a220e'; ctx.beginPath(); ctx.ellipse(0, 66, 4, 10, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      // 桅杆、旗幟
      ctx.fillStyle = W3; ctx.fillRect(-3.5, -218, 7, 208);
      ctx.fillStyle = '#d4a94c'; ctx.beginPath(); ctx.arc(0, -221, 4, 0, TAU); ctx.fill();
      ctx.fillStyle = o.flag || '#b23b2c'; ctx.beginPath(); ctx.moveTo(3, -216);
      for (let k = 0; k <= 8; k++) { const u = k / 8; ctx.lineTo(3 + u * 48, -216 + u * 5 + Math.sin(t * 9 - u * 5) * 3 * u); }
      for (let k = 8; k >= 0; k--) { const u = k / 8; ctx.lineTo(3 + u * 48, -216 + u * 5 + (1 - u) * 11 + Math.sin(t * 9 - u * 5) * 3 * u); }
      ctx.fill();
      // 帆
      const top = -186, bot = -66, bill = o.billow == null ? 14 : o.billow;
      const sailPath = () => {
        ctx.beginPath(); ctx.moveTo(-86, top); ctx.lineTo(86, top);
        ctx.quadraticCurveTo(86 + bill, (top + bot) / 2, 82 + Math.sin(t * 2.4) * 2, bot);
        ctx.quadraticCurveTo(0, bot + bill * 0.9 + Math.sin(t * 2.4 + 1) * 2, -82 + Math.sin(t * 2.4 + 2) * 2, bot);
        ctx.quadraticCurveTo(-86 + bill * 0.3, (top + bot) / 2, -86, top); ctx.closePath();
      };
      ctx.save(); sailPath(); ctx.clip();
      const cols = o.sail || ['#a8322a', '#efe2c2'];
      for (let k = 0; k < 8; k++) { ctx.fillStyle = cols[k % 2]; ctx.fillRect(-96 + k * 24, top - 6, 24, bot - top + 36); }
      if (!lite) {
        for (let k = 0; k < 13; k++) {
          const fx = -88 + k * 14, a = 0.09 + 0.07 * Math.sin(k * 1.7 + t * 2.2);
          ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(fx, top - 6, 7, bot - top + 36);
          ctx.fillStyle = `rgba(255,255,255,${a * 0.55})`; ctx.fillRect(fx + 7, top - 6, 2.5, bot - top + 36);
        }
        ctx.strokeStyle = 'rgba(60,30,10,.22)'; ctx.lineWidth = 1;
        for (let k = 1; k < 4; k++) { const yy = top + k * 30; ctx.beginPath(); ctx.moveTo(-92, yy); ctx.quadraticCurveTo(bill * 0.5, yy + bill * 0.45, 92, yy); ctx.stroke(); }
      }
      const sg = ctx.createLinearGradient(-86, 0, 86, 0);
      sg.addColorStop(0, 'rgba(0,0,0,.4)'); sg.addColorStop(0.5, 'rgba(255,255,255,.06)'); sg.addColorStop(1, 'rgba(0,0,0,.3)');
      ctx.fillStyle = sg; ctx.fillRect(-100, top - 10, 200, bot - top + 44);
      const vg = ctx.createLinearGradient(0, top, 0, bot + 12);
      vg.addColorStop(0, 'rgba(0,0,0,.25)'); vg.addColorStop(0.3, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.2)');
      ctx.fillStyle = vg; ctx.fillRect(-100, top - 10, 200, bot - top + 44);
      if (o.glow) { ctx.fillStyle = 'rgba(255,210,110,.32)'; ctx.fillRect(-100, top - 10, 200, bot - top + 44); }
      // 三叉戟徽記
      ctx.strokeStyle = 'rgba(212,169,76,.95)'; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.arc(0, -126, 30, 0, TAU); ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(0, -100); ctx.lineTo(0, -156);
      ctx.moveTo(-15, -146); ctx.quadraticCurveTo(-15, -126, 0, -124); ctx.quadraticCurveTo(15, -126, 15, -146);
      ctx.moveTo(-15, -146); ctx.lineTo(-15, -153); ctx.moveTo(15, -146); ctx.lineTo(15, -153); ctx.moveTo(0, -156); ctx.lineTo(0, -162);
      ctx.stroke();
      ctx.restore();
      sailPath(); ctx.strokeStyle = 'rgba(50,25,8,.55)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = W2; ctx.fillRect(-96, -192, 192, 7);
      ctx.fillStyle = '#d4a94c'; ctx.beginPath(); ctx.arc(-96, -188.5, 3.2, 0, TAU); ctx.arc(96, -188.5, 3.2, 0, TAU); ctx.fill();
      // 索具
      ctx.strokeStyle = 'rgba(25,12,4,.75)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -214); ctx.quadraticCurveTo(80, -120, 160, -98);
      ctx.moveTo(0, -214); ctx.quadraticCurveTo(-80, -120, -156, -88);
      ctx.moveTo(-96, -188); ctx.lineTo(-138, -40); ctx.moveTo(96, -188); ctx.lineTo(136, -40); ctx.stroke();

      // 划槳手
      const TUN = ['#2f4f7f', '#7a2e24', '#3d5a3a', '#6b4b2a', '#4a3a6b', '#7a5a2a', '#2f6f6f'];
      const BRD = ['#b5652a', '#6b3d1e', '#d9b46a', '#3a2a1e', '#a0522d', '#c9a35a', '#5a3a22'];
      const hands = [];
      for (let i = 0; i < 7; i++) {
        const px = -90 + i * 30, a = oarA(i);
        const H = { x: px + 28 * Math.sin(a), y: -16 - 28 * Math.cos(a) };
        hands.push(H);
        if (lite) continue;
        const hip = { x: px - 10, y: -24 };
        let dx = H.x - hip.x, dy = H.y - hip.y; const dl = Math.hypot(dx, dy) || 1;
        let vx = dx / dl * 0.45, vy = dy / dl * 0.45 - 0.55; const vl = Math.hypot(vx, vy); vx /= vl; vy /= vl;
        const sh = { x: hip.x + vx * 22, y: hip.y + vy * 22 }, hd = { x: sh.x + vx * 9 - 1.5, y: sh.y + vy * 9 - 2 };
        ctx.strokeStyle = TUN[i]; ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(hip.x, hip.y); ctx.lineTo(sh.x, sh.y); ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(hip.x - 5, hip.y - 6); ctx.lineTo(hip.x + 5, hip.y - 7); ctx.stroke();
        // 頭
        ctx.fillStyle = '#d9a27a'; ctx.beginPath(); ctx.arc(hd.x, hd.y, 5.6, 0, TAU); ctx.fill();
        ctx.fillStyle = BRD[i]; ctx.beginPath();
        ctx.moveTo(hd.x - 5.5, hd.y + 0.5); ctx.quadraticCurveTo(hd.x - 6, hd.y + 10, hd.x - 1, hd.y + 11); ctx.quadraticCurveTo(hd.x + 3, hd.y + 6, hd.x + 4, hd.y + 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2a170a'; ctx.beginPath(); ctx.arc(hd.x - 2.8, hd.y - 1, 0.9, 0, TAU); ctx.fill();
        // 頭盔
        const hg = ctx.createLinearGradient(hd.x - 6, hd.y - 8, hd.x + 6, hd.y);
        hg.addColorStop(0, '#d9dce2'); hg.addColorStop(0.5, '#8a8f99'); hg.addColorStop(1, '#4b4f57');
        ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hd.x, hd.y - 1.5, 6.6, Math.PI, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#c9a14a'; ctx.fillRect(hd.x - 6.8, hd.y - 2.2, 13.6, 1.8);
        ctx.fillStyle = '#6b7079'; ctx.fillRect(hd.x - 6.5, hd.y - 2, 1.6, 5);
        if (i % 2 === 0) {
          ctx.strokeStyle = '#efe2c2'; ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.moveTo(hd.x - 5.5, hd.y - 5); ctx.quadraticCurveTo(hd.x - 11, hd.y - 8, hd.x - 10, hd.y - 15); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(hd.x + 5.5, hd.y - 5); ctx.quadraticCurveTo(hd.x + 11, hd.y - 8, hd.x + 10, hd.y - 15); ctx.stroke();
        }
        // 手臂
        const ex = (sh.x + H.x) / 2 + 1, ey = (sh.y + H.y) / 2 + 5;
        ctx.strokeStyle = TUN[i]; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(sh.x, sh.y + 2); ctx.lineTo(ex, ey); ctx.lineTo(H.x, H.y); ctx.stroke();
        ctx.fillStyle = '#d9a27a'; ctx.beginPath(); ctx.arc(H.x, H.y, 2.7, 0, TAU); ctx.fill();
      }
      // 掌舵手
      if (!lite) {
        const sx = -120, cape = Math.sin(t * 4) * 3;
        ctx.fillStyle = '#7a1e1e'; ctx.beginPath(); ctx.moveTo(sx - 6, -76); ctx.quadraticCurveTo(sx + 14 + cape, -60, sx + 18 + cape * 1.4, -38); ctx.lineTo(sx + 4, -36); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#3a3a52'; ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(sx, -36); ctx.lineTo(sx + 1, -72); ctx.stroke();
        ctx.fillStyle = '#c9a14a'; ctx.fillRect(sx - 7, -52, 15, 3);
        ctx.fillStyle = '#d9a27a'; ctx.beginPath(); ctx.arc(sx + 1, -82, 6.4, 0, TAU); ctx.fill();
        ctx.fillStyle = '#d9b46a'; ctx.beginPath(); ctx.moveTo(sx - 5, -80); ctx.quadraticCurveTo(sx - 6, -68, sx + 1, -67); ctx.quadraticCurveTo(sx + 6, -72, sx + 6, -78); ctx.closePath(); ctx.fill();
        const hg = ctx.createLinearGradient(sx - 7, -92, sx + 7, -82);
        hg.addColorStop(0, '#f3e2b8'); hg.addColorStop(0.5, '#c9a14a'); hg.addColorStop(1, '#7a5a20');
        ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(sx + 1, -83.5, 7.4, Math.PI, 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#efe2c2'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(sx - 5, -88); ctx.quadraticCurveTo(sx - 13, -92, sx - 11, -101); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(sx + 7, -88); ctx.quadraticCurveTo(sx + 15, -92, sx + 13, -101); ctx.stroke();
        ctx.strokeStyle = '#3a3a52'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(sx + 2, -66); ctx.lineTo(sx - 10, -56); ctx.stroke();
      }

      // 船身
      const hullPath = () => {
        ctx.beginPath(); ctx.moveTo(-148, -44); ctx.quadraticCurveTo(-138, 12, -60, 16); ctx.lineTo(60, 16);
        ctx.quadraticCurveTo(138, 12, 148, -44); ctx.quadraticCurveTo(100, -20, 0, -20);
        ctx.quadraticCurveTo(-100, -20, -148, -44); ctx.closePath();
      };
      const hg = ctx.createLinearGradient(0, -44, 0, 16);
      hg.addColorStop(0, '#b07a42'); hg.addColorStop(0.45, W1); hg.addColorStop(1, '#2e1a0b');
      hullPath(); ctx.fillStyle = hg; ctx.fill();
      if (!lite) {
        ctx.save(); hullPath(); ctx.clip();
        for (let k = 1; k <= 4; k++) {
          const P0 = [-142 + k * 7, -40 + k * 12], C = [0, -15 + k * 8.5], P2 = [142 - k * 7, -40 + k * 12];
          ctx.strokeStyle = 'rgba(25,12,4,.6)'; ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(P0[0], P0[1]); ctx.quadraticCurveTo(C[0], C[1], P2[0], P2[1]); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,214,160,.2)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(P0[0], P0[1] + 2); ctx.quadraticCurveTo(C[0], C[1] + 2, P2[0], P2[1] + 2); ctx.stroke();
          ctx.fillStyle = 'rgba(240,210,150,.5)';
          for (let q = 1; q < 14; q++) {
            const u = q / 14, bx = (1 - u) * (1 - u) * P0[0] + 2 * u * (1 - u) * C[0] + u * u * P2[0];
            const by = (1 - u) * (1 - u) * P0[1] + 2 * u * (1 - u) * C[1] + u * u * P2[1];
            ctx.fillRect(bx - 0.6, by - 3, 1.2, 1.2);
          }
        }
        // 木紋
        ctx.strokeStyle = 'rgba(40,20,6,.18)'; ctx.lineWidth = 0.8;
        for (let q = 0; q < 16; q++) {
          const gy = -34 + q * 3.2 + hash(q) * 2, gx = -120 + hash(q + 50) * 160;
          ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + 25, gy - 1.5, gx + 50 + hash(q + 9) * 30, gy + 0.5); ctx.stroke();
        }
        ctx.restore();
      }
      // 舷緣
      ctx.strokeStyle = '#2a170a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-147, -43); ctx.quadraticCurveTo(-100, -18, 0, -18); ctx.quadraticCurveTo(100, -18, 147, -43); ctx.stroke();
      ctx.strokeStyle = '#d4a94c'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-147, -45); ctx.quadraticCurveTo(-100, -20.5, 0, -20.5); ctx.quadraticCurveTo(100, -20.5, 147, -45); ctx.stroke();
      // 盾牌
      const sc = o.shields || ['#a8322a', '#d4a94c', '#1f4e79', '#efe2c2'];
      for (let i = 0; i < 8; i++) {
        const sx = -105 + i * 30, sy = -17 + Math.pow(Math.abs(sx) / 150, 2) * -10, c1 = sc[i % sc.length], c2 = sc[(i + 2) % sc.length];
        ctx.fillStyle = c1; ctx.beginPath(); ctx.arc(sx, sy, 11.5, 0, TAU); ctx.fill();
        if (!lite) {
          ctx.fillStyle = c2;
          if (i % 3 === 1) { ctx.beginPath(); ctx.arc(sx, sy, 11.5, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill(); }
          else if (i % 3 === 2) { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, 11.5, 0, Math.PI / 2); ctx.closePath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, 11.5, Math.PI, Math.PI * 1.5); ctx.closePath(); ctx.fill(); }
          const shg = ctx.createRadialGradient(sx - 4, sy - 4, 1, sx, sy, 12);
          shg.addColorStop(0, 'rgba(255,255,255,.18)'); shg.addColorStop(1, 'rgba(0,0,0,.28)');
          ctx.fillStyle = shg; ctx.beginPath(); ctx.arc(sx, sy, 11.5, 0, TAU); ctx.fill();
        }
        ctx.strokeStyle = '#7b8089'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 11.5, 0, TAU); ctx.stroke();
        const bg = ctx.createRadialGradient(sx - 1.2, sy - 1.2, 0.4, sx, sy, 4);
        bg.addColorStop(0, '#fff3c4'); bg.addColorStop(1, '#8a6420');
        ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(sx, sy, 3.8, 0, TAU); ctx.fill();
      }
      // 近側船槳
      for (let i = 0; i < 7; i++) {
        ctx.save(); ctx.translate(-90 + i * 30, -16); ctx.rotate(oarA(i));
        ctx.strokeStyle = '#8a5a2e'; ctx.lineWidth = 4.2; ctx.beginPath(); ctx.moveTo(0, -28); ctx.lineTo(0, 62); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,220,170,.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-1, -26); ctx.lineTo(-1, 58); ctx.stroke();
        ctx.strokeStyle = '#3a220e'; ctx.lineWidth = 4.6; ctx.beginPath(); ctx.moveTo(0, -29); ctx.lineTo(0, -23); ctx.stroke();
        ctx.fillStyle = '#6a3f1c'; ctx.beginPath(); ctx.ellipse(0, 67, 4.8, 11, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      if (!lite) for (const H of hands) { ctx.fillStyle = '#d9a27a'; ctx.beginPath(); ctx.arc(H.x + 1, H.y + 1, 2.4, 0, TAU); ctx.fill(); }
      // 舵槳
      ctx.strokeStyle = '#6a3f1c'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-112, -58); ctx.lineTo(-164, 30); ctx.stroke();
      ctx.fillStyle = '#5a3418'; ctx.beginPath(); ctx.ellipse(-160, 26, 6, 15, 0.53, 0, TAU); ctx.fill();

      // 龍首
      ctx.strokeStyle = W1; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.moveTo(136, -38); ctx.quadraticCurveTo(174, -62, 163, -100); ctx.stroke();
      if (!lite) {
        for (let q = 0; q < 9; q++) {   // 鬃毛
          const u = q / 9, bx = (1 - u) * (1 - u) * 136 + 2 * u * (1 - u) * 174 + u * u * 163, by = (1 - u) * (1 - u) * -38 + 2 * u * (1 - u) * -62 + u * u * -100;
          ctx.fillStyle = '#d4a94c'; ctx.beginPath(); ctx.moveTo(bx - 4, by - 2); ctx.lineTo(bx - 13 + u * 2, by - 7 + u * 6); ctx.lineTo(bx - 3, by + 4); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(40,20,6,.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(bx + 2, by, 3, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke();
        }
      }
      ctx.fillStyle = W1; ctx.beginPath();
      ctx.moveTo(156, -106); ctx.quadraticCurveTo(176, -122, 200, -112); ctx.lineTo(206, -105); ctx.lineTo(192, -101);
      ctx.lineTo(176, -99); ctx.lineTo(196, -93); ctx.quadraticCurveTo(184, -86, 168, -90); ctx.quadraticCurveTo(158, -94, 156, -106); ctx.closePath(); ctx.fill();
      if (!lite) {
        ctx.fillStyle = '#fff6dc';
        for (let q = 0; q < 4; q++) { const tx = 180 + q * 5; ctx.beginPath(); ctx.moveTo(tx, -101); ctx.lineTo(tx + 2, -97.5); ctx.lineTo(tx + 4, -101); ctx.closePath(); ctx.fill(); }
        ctx.strokeStyle = '#d4a94c'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(158, -108); ctx.quadraticCurveTo(176, -122, 200, -112); ctx.stroke();
        ctx.strokeStyle = W2; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(162, -112); ctx.quadraticCurveTo(152, -122, 146, -132); ctx.moveTo(168, -114); ctx.quadraticCurveTo(162, -126, 160, -136); ctx.stroke();
        const eg = ctx.createRadialGradient(173, -108, 0.5, 173, -108, 7);
        eg.addColorStop(0, '#fff3a0'); eg.addColorStop(0.4, '#ffb030'); eg.addColorStop(1, 'rgba(255,140,30,0)');
        ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(173, -108, 7, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = '#2a0a00'; ctx.beginPath(); ctx.ellipse(173, -108, 1, 2.4, 0, 0, TAU); ctx.fill();
      // 船尾捲尾
      ctx.strokeStyle = W1; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(-138, -38); ctx.quadraticCurveTo(-170, -62, -160, -94); ctx.stroke();
      ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(-150, -96, 10, Math.PI, Math.PI * 2.6); ctx.stroke();
      ctx.strokeStyle = '#d4a94c'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(-150, -96, 10, Math.PI, Math.PI * 2.6); ctx.stroke();
      // 燈籠
      if (!lite) {
        const fl = 0.85 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.07;
        const lg = ctx.createRadialGradient(-150, -66, 1, -150, -66, 34);
        lg.addColorStop(0, `rgba(255,200,110,${0.55 * fl})`); lg.addColorStop(1, 'rgba(255,170,80,0)');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(-150, -66, 34, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#2a170a'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-150, -86); ctx.lineTo(-150, -73); ctx.stroke();
        ctx.fillStyle = '#ffe2a0'; ctx.fillRect(-154, -72, 8, 11);
        ctx.strokeStyle = '#8a6420'; ctx.lineWidth = 1.4; ctx.strokeRect(-154, -72, 8, 11);
      }
      ctx.restore();
    },

    /* 船＋倒影＋水線浪花＋航跡（頁面只要呼叫這支） */
    drawShipOnWater(ctx, x, y, s, o) {
      o = o || {}; const t = o.t || 0, sp = Math.min(1.6, o.speed || 0), ph = o.phase || 0;
      // 倒影
      ctx.save(); ctx.beginPath(); ctx.rect(x - 600 * s, y + 2 * s, 1200 * s, 400 * s); ctx.clip();
      ctx.translate(x, y + 3 * s); ctx.scale(1, -0.42); ctx.globalAlpha = 0.09;
      GS.drawShip(ctx, 0, 0, s, Object.assign({}, o, { lite: true, tilt: -(o.tilt || 0) }));
      ctx.restore();
      // 航跡
      ctx.save(); ctx.lineCap = 'round';
      const L = (150 + sp * 230) * s, x0 = x - 148 * s;
      for (let j = 0; j < 3; j++) {
        ctx.strokeStyle = `rgba(220,240,255,${0.32 - j * 0.08})`; ctx.lineWidth = (2.4 - j * 0.6) * s;
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const u = k / 24, xx = x0 - u * L, yy = y + (3 + j * 6 * u + u * u * j * 8) * s + Math.sin(u * 14 - t * 6 + j) * 1.6 * s;
          k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
        }
        ctx.stroke();
      }
      for (let k = 0; k < 10; k++) {
        const u = ((k / 10) + t * 0.35) % 1;
        ctx.fillStyle = `rgba(230,245,255,${(1 - u) * 0.35})`;
        ctx.beginPath(); ctx.ellipse(x0 - u * L, y + (4 + hash(k) * 10 * u) * s, (5 + u * 9) * s, 1.4 * s, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
      // 船（裁切到水面以上）
      ctx.save(); ctx.beginPath(); ctx.rect(x - 600 * s, y - 700 * s, 1200 * s, 700 * s + 3 * s); ctx.clip();
      GS.drawShip(ctx, x, y, s, o);
      ctx.restore();
      // 水線浪花
      ctx.save();
      ctx.strokeStyle = 'rgba(225,242,255,.55)'; ctx.lineWidth = 1.8 * s; ctx.beginPath();
      for (let k = 0; k <= 30; k++) { const u = k / 30, xx = x + (-140 + u * 288) * s, yy = y + (1.5 + Math.sin(u * 22 + t * 7) * 1.2) * s; k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
      ctx.stroke();
      // 槳入水
      for (let i = 0; i < 7; i++) {
        const a = 0.55 + Math.sin(ph - i * 0.18) * 0.42, str = Math.max(0, Math.cos(ph - i * 0.18));
        const wx = x + (-90 + i * 30 - 16 * Math.tan(a)) * s;
        ctx.fillStyle = `rgba(230,245,255,${0.25 + str * 0.45})`;
        ctx.beginPath(); ctx.ellipse(wx, y + 2 * s, (4 + str * 5) * s, (1.3 + str) * s, 0, 0, TAU); ctx.fill();
        if (str > 0.6 && sp > 0.2) { ctx.beginPath(); ctx.arc(wx - 3 * s, y - (2 + str * 4) * s, 1.6 * s, 0, TAU); ctx.arc(wx + 2 * s, y - (3 + str * 6) * s, 1.2 * s, 0, TAU); ctx.fill(); }
      }
      // 船頭破浪
      for (let j = 0; j < 7; j++) {
        const p = (t * (1.4 + sp) + j / 7) % 1;
        ctx.fillStyle = `rgba(235,248,255,${(1 - p) * (0.25 + sp * 0.4)})`;
        ctx.beginPath(); ctx.arc(x + (146 + p * 26) * s, y - Math.sin(p * Math.PI) * (6 + sp * 14) * s, (2.6 - p * 1.4) * s, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = `rgba(235,248,255,${0.35 + sp * 0.3})`; ctx.lineWidth = 2 * s;
      ctx.beginPath(); ctx.moveTo(x + 136 * s, y + 1 * s); ctx.quadraticCurveTo(x + 156 * s, y - (4 + sp * 6) * s, x + 172 * s, y + 3 * s); ctx.stroke();
      ctx.restore();
    }
  };
})();
