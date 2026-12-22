/* Kepler Exoplanet Hunter - the app.
   Sections: helpers · language · navigation · starfield · transit physics · home · explorer
             · light under the curve · model charts · splits · code viewer · main loop. */

(function () {
  "use strict";

  /* ================= data ================= */
  const I18N = window.I18N;
  const FILE_DESC = window.FILE_DESC || {};
  const FEATURE_DESC = window.FEATURE_DESC || { en: {}, ar: {} };
  const PLANETS = (window.PLANETS || []).filter(p => p.period);
  const MR = window.MODEL_RESULTS || null;
  const PRED = (MR && MR.predictions) || {};
  const SRC = window.SOURCE_CODE || { files: [] };
  const CNN = window.CNN_RESULTS || null;

  const CLASSES = ["FALSE POSITIVE", "CONFIRMED", "CANDIDATE"];
  const CLASS_COLOR = { "FALSE POSITIVE": "#d55181", CONFIRMED: "#3987e5", CANDIDATE: "#c98500" };
  const CLASS_KEY = { "FALSE POSITIVE": "cls0", CONFIRMED: "cls1", CANDIDATE: "cls2" };
  const SPLITS = ["train", "val", "test"];
  const SPLIT_COLOR = { train: "#199e70", val: "#9085e9", test: "#d95926" };
  const GOLD = "#ffd27a";
  const BAR = "#818cf8";

  const COUNT = { total: PLANETS.length };
  CLASSES.forEach(c => { COUNT[c] = PLANETS.filter(p => p.disposition === c).length; });

  /* ================= helpers ================= */
  let lang = "en";
  try { const s = localStorage.getItem("kepler-lang"); if (s === "ar" || s === "en") lang = s; } catch (e) { /* storage blocked */ }

  function T(key, ...args) {
    let v = I18N[lang] && I18N[lang][key];
    if (v === undefined) v = I18N.en[key];
    if (v === undefined) return key;
    return typeof v === "function" ? v(...args) : v;
  }
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf = (v, d = 0) => (v === null || v === undefined || Number.isNaN(+v)) ? "—"
    : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pname = p => p.name || p.koi;
  const clsLabel = c => T(CLASS_KEY[c] || c);
  const splitLabel = s => T("split_" + s);
  const isRTL = () => lang === "ar";
  const dot = c => `<i class="dot" style="background:${c}"></i>`;

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
  }
  function ticks(lo, hi, n = 5) {
    const step = niceStep((hi - lo) / n);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10));
    return out;
  }
  function shortNum(v) {
    if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "k";
    if (v > 0 && v < 1) return v.toFixed(v < 0.1 ? 2 : 1);
    return String(Math.round(v));
  }

  /* tooltip */
  const tip = $("#tip");
  function showTip(html, x, y) {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let L = x + 14, Tp = y + 14;
    if (L + r.width > innerWidth - 8) L = x - r.width - 14;
    if (Tp + r.height > innerHeight - 8) Tp = y - r.height - 14;
    tip.style.left = Math.max(8, L) + "px";
    tip.style.top = Math.max(8, Tp) + "px";
  }
  function hideTip() { tip.hidden = true; }
  function bindTip(node, htmlFn) {
    node.addEventListener("mousemove", e => showTip(htmlFn(), e.clientX, e.clientY));
    node.addEventListener("mouseleave", hideTip);
  }

  /* svg */
  const NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function txt(parent, x, y, text, attrs = {}) {
    const t = el("text", { x, y, ...attrs }, parent);
    t.textContent = text;
    return t;
  }
  function prepSvg(svg, height) {
    const w = Math.max(280, svg.parentNode.clientWidth - 40);
    svg.innerHTML = "";
    svg.setAttribute("viewBox", `0 0 ${w} ${height}`);
    svg.setAttribute("height", height);
    return w;
  }

  /* canvas */
  function fitCanvas(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return null;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }

  /* ================= language ================= */
  function applyStatic() {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = isRTL() ? "rtl" : "ltr";
    $$("[data-i18n]").forEach(e => { e.textContent = T(e.dataset.i18n); });
    $$("[data-i18n-html]").forEach(e => { e.innerHTML = T(e.dataset.i18nHtml); });
    $$("[data-i18n-ph]").forEach(e => { e.placeholder = T(e.dataset.i18nPh); });
    $$("[data-i18n-title]").forEach(e => { e.title = T(e.dataset.i18nTitle); e.setAttribute("aria-label", e.title); });
    const lb = $("#langBtn");
    lb.textContent = isRTL() ? "English" : "العربية";
    lb.setAttribute("lang", isRTL() ? "en" : "ar");
    document.title = T("docTitle");
  }
  $("#langBtn").addEventListener("click", () => {
    lang = isRTL() ? "en" : "ar";
    try { localStorage.setItem("kepler-lang", lang); } catch (e) { /* ignore */ }
    applyStatic();
    render(view);
    if (stageOn) stageShow();
  });

  /* ================= navigation ================= */
  const VIEWS = ["home", "idea", "explorer", "light", "model", "splits", "code"];
  let view = null;
  function go(v) {
    if (!VIEWS.includes(v)) v = "home";
    view = v;
    $$(".tab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.view === v)));
    $$(".view").forEach(s => s.classList.toggle("on", s.id === "view-" + v));
    hideTip();
    render(v);
  }
  function render(v) {
    ({ home: renderHome, idea: renderIdea, explorer: renderExplorer, light: renderLight, model: renderModel, splits: renderSplits, code: renderCode })[v]();
  }
  $$(".tab").forEach(b => b.addEventListener("click", () => {
    if (location.hash === "#" + b.dataset.view) go(b.dataset.view);
    else location.hash = b.dataset.view;
  }));
  window.addEventListener("hashchange", () => go(location.hash.slice(1)));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && view === "explorer") closeDetail(); });

  /* ================= starfield (background canvas) ================= */
  const bg = $("#space");
  const bgx = bg.getContext("2d");
  let W = 0, H = 0, stars = [], nebula = null, shoot = null, nextShoot = 2500;

  function resizeBg() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    bg.width = W * dpr; bg.height = H * dpr;
    bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: Math.round(W * H / 2100) }, () => {
      const layer = Math.random() < 0.7 ? 1 : Math.random() < 0.8 ? 2 : 3;
      return { x: Math.random() * W, y: Math.random() * H, r: 0.25 + layer * 0.38 * Math.random() + 0.15,
               tw: Math.random() * 6.28, layer };
    });
    // pre-render the nebula once per resize
    nebula = document.createElement("canvas");
    nebula.width = W; nebula.height = H;
    const n = nebula.getContext("2d");
    [[0.78, 0.22, "rgba(110, 70, 200, 0.16)"], [0.12, 0.85, "rgba(40, 150, 170, 0.10)"], [0.45, 0.55, "rgba(255, 170, 90, 0.04)"]]
      .forEach(([fx, fy, c]) => {
        const r = Math.max(W, H) * 0.55;
        const gr = n.createRadialGradient(W * fx, H * fy, 0, W * fx, H * fy, r);
        gr.addColorStop(0, c); gr.addColorStop(1, "rgba(0,0,0,0)");
        n.fillStyle = gr; n.fillRect(0, 0, W, H);
      });
  }

  function drawBg(now, dt) {
    bgx.fillStyle = "#03040b";
    bgx.fillRect(0, 0, W, H);
    if (nebula) bgx.drawImage(nebula, 0, 0, W, H);
    for (const s of stars) {
      s.tw += 0.02 * dt / 16;
      s.x -= 0.006 * s.layer * dt;
      if (s.x < -2) s.x = W + 2;
      bgx.globalAlpha = 0.35 + 0.35 * s.layer / 3 + 0.3 * Math.sin(s.tw);
      bgx.fillStyle = s.layer === 3 ? "#dfe8ff" : "#ffffff";
      bgx.beginPath(); bgx.arc(s.x, s.y, s.r, 0, 6.283); bgx.fill();
    }
    bgx.globalAlpha = 1;
    // shooting star
    nextShoot -= dt;
    if (!shoot && nextShoot <= 0) {
      shoot = { x: W * (0.2 + Math.random() * 0.7), y: H * Math.random() * 0.35, life: 0 };
      nextShoot = 7000 + Math.random() * 9000;
    }
    if (shoot) {
      shoot.life += dt / 900;
      const len = 140, a = 1 - shoot.life;
      const gr = bgx.createLinearGradient(shoot.x, shoot.y, shoot.x - len, shoot.y - len * 0.35);
      gr.addColorStop(0, `rgba(255,255,255,${0.9 * a})`); gr.addColorStop(1, "rgba(255,255,255,0)");
      bgx.strokeStyle = gr; bgx.lineWidth = 1.6;
      bgx.beginPath(); bgx.moveTo(shoot.x, shoot.y); bgx.lineTo(shoot.x - len, shoot.y - len * 0.35); bgx.stroke();
      shoot.x += dt * 0.9; shoot.y += dt * 0.31;
      if (shoot.life >= 1) shoot = null;
    }
  }

  /* ================= transit physics ================= */
  // Area of overlap between two circles (radii r1, r2, centers d apart).
  function overlapArea(d, r1, r2) {
    if (d >= r1 + r2) return 0;
    if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
    const a = r1 * r1 * Math.acos(clamp((d * d + r1 * r1 - r2 * r2) / (2 * d * r1), -1, 1));
    const b = r2 * r2 * Math.acos(clamp((d * d + r2 * r2 - r1 * r1) / (2 * d * r2), -1, 1));
    const c = 0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
    return a + b - c;
  }

  function starColor(temp) {
    const stops = [[2500, [255, 120, 60]], [3500, [255, 160, 90]], [4500, [255, 200, 130]], [5500, [255, 232, 190]],
                   [6000, [255, 244, 225]], [7000, [235, 240, 255]], [9000, [200, 215, 255]], [12000, [170, 195, 255]]];
    const t = clamp(temp || 5700, 2500, 12000);
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
        const k = (t - t0) / (t1 - t0);
        return c0.map((v, j) => Math.round(v + (c1[j] - v) * k));
      }
    }
    return stops[stops.length - 1][1];
  }

  /* Simulate a transit: star radius 1, planet radius k = sqrt(depth), crossing at height b (impact).
     drop[i] = fraction of starlight blocked; cum[i] = light under the curve so far, in ppm·hours. */
  function buildSim(p) {
    const depthFrac = Math.max(p.depth || 100, 1) / 1e6;
    let k = Math.sqrt(depthFrac), clampedK = false;
    if (k > 0.5) { k = 0.5; clampedK = true; }
    let b = (p.impact == null || Number.isNaN(+p.impact)) ? 0.3 : Math.abs(p.impact);
    if (b > 1 + k - 0.02) b = Math.max(0, 1 + k - 0.02);
    const dur = Math.max(p.duration || 2, 0.3);
    const x1 = Math.sqrt(Math.max(1e-6, (1 + k) ** 2 - b * b));   // planet center at first contact
    const span = dur * 1.8, N = 480;
    const scale = clampedK ? depthFrac / (k * k) : 1;
    const ts = new Float64Array(N + 1), drop = new Float64Array(N + 1), cum = new Float64Array(N + 1);
    let maxDrop = 0;
    for (let i = 0; i <= N; i++) {
      const t = -span / 2 + span * i / N;
      const x = t / (dur / 2) * x1;
      const dr = overlapArea(Math.hypot(x, b), 1, k) / Math.PI * scale;
      ts[i] = t; drop[i] = dr;
      if (dr > maxDrop) maxDrop = dr;
      if (i > 0) cum[i] = cum[i - 1] + (drop[i - 1] + dr) / 2 * (t - ts[i - 1]) * 1e6;
    }
    return { p, k, b, dur, x1, span, N, ts, drop, cum, maxDrop, clampedK,
             grazing: b > 1 - k, color: starColor(p.starTemp) };
  }

  function drawStarScene(g, x0, y0, w, h, sim, t) {
    const cx = x0 + w / 2, cy = y0 + h / 2, R = Math.min(h * 0.36, w * 0.2);
    const [r, gg, bb] = sim.color;
    const glow = g.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * 2.6);
    glow.addColorStop(0, `rgba(${r},${gg},${bb},0.32)`); glow.addColorStop(1, `rgba(${r},${gg},${bb},0)`);
    g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, R * 2.6, 0, 6.283); g.fill();
    const disk = g.createRadialGradient(cx - R * 0.15, cy - R * 0.15, R * 0.05, cx, cy, R);
    disk.addColorStop(0, `rgb(${Math.min(255, r + 25)},${Math.min(255, gg + 25)},${Math.min(255, bb + 25)})`);
    disk.addColorStop(0.72, `rgb(${r},${gg},${bb})`);
    disk.addColorStop(1, `rgb(${(r * 0.62) | 0},${(gg * 0.48) | 0},${(bb * 0.38) | 0})`);   // limb darkening
    g.fillStyle = disk; g.beginPath(); g.arc(cx, cy, R, 0, 6.283); g.fill();

    const py = cy + sim.b * R;
    g.setLineDash([4, 7]); g.strokeStyle = "rgba(255,255,255,0.16)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0 + 14, py); g.lineTo(x0 + w - 14, py); g.stroke(); g.setLineDash([]);

    const px = cx + t / (sim.dur / 2) * sim.x1 * R, pr = Math.max(1.6, sim.k * R);
    g.fillStyle = "#04050c"; g.beginPath(); g.arc(px, py, pr, 0, 6.283); g.fill();
    g.strokeStyle = "rgba(160,190,255,0.6)"; g.lineWidth = 1; g.stroke();
    if (pr < 5) {   // ring so tiny planets stay visible
      g.strokeStyle = "rgba(255,255,255,0.55)";
      g.beginPath(); g.arc(px, py, pr + 7, 0, 6.283); g.stroke();
    }
  }

  function drawCurve(g, x0, y0, w, h, sim, idx, mini) {
    const padL = mini ? 10 : 84, padR = mini ? 10 : 18, padT = mini ? 8 : 16, padB = mini ? 8 : 40;
    const md = Math.max(sim.maxDrop, 1e-7);
    const yTop = 1 + md * 0.2, yBot = 1 - md * 1.25;
    const X = t => x0 + padL + (t + sim.span / 2) / sim.span * (w - padL - padR);
    const Y = f => y0 + padT + (yTop - f) / (yTop - yBot) * (h - padT - padB);
    const N = sim.N;

    if (!mini) {
      g.font = "11px Inter, Tajawal, sans-serif";
      g.strokeStyle = "rgba(255,255,255,0.06)"; g.lineWidth = 1; g.fillStyle = "#9aa6c7"; g.textAlign = "center";
      const step = niceStep(sim.span / 6);
      for (let t = Math.ceil(-sim.span / 2 / step) * step; t <= sim.span / 2 + 1e-9; t += step) {
        const x = X(t);
        g.beginPath(); g.moveTo(x, y0 + padT); g.lineTo(x, y0 + h - padB); g.stroke();
        const v = Math.abs(t) < 1e-9 ? 0 : t;
        g.fillText(Number(v.toFixed(2)).toString(), x, y0 + h - padB + 15);
      }
      g.fillText(T("axisTime"), x0 + padL + (w - padL - padR) / 2, y0 + h - 6);
      g.textAlign = "right";
      g.fillText("100%", x0 + padL - 10, Y(1) + 4);
      g.fillText("−" + nf(sim.maxDrop * 1e6) + " ppm", x0 + padL - 10, Y(1 - sim.maxDrop) + 4);
      g.strokeStyle = "rgba(255,255,255,0.08)";
      g.beginPath(); g.moveTo(x0 + padL, Y(1 - sim.maxDrop)); g.lineTo(x0 + w - padR, Y(1 - sim.maxDrop)); g.stroke();
      g.textAlign = "start";
    }
    g.strokeStyle = "rgba(255,255,255,0.28)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(X(-sim.span / 2), Y(1)); g.lineTo(X(sim.span / 2), Y(1)); g.stroke();

    // faint full curve
    g.strokeStyle = "rgba(124,199,255,0.28)"; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= N; i++) { const xx = X(sim.ts[i]), yy = Y(1 - sim.drop[i]); i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
    g.stroke();

    if (idx > 0) {
      const gr = g.createLinearGradient(0, Y(1), 0, Y(1 - md));
      gr.addColorStop(0, "rgba(255,210,122,0.35)"); gr.addColorStop(1, "rgba(255,150,70,0.75)");
      g.fillStyle = gr; g.beginPath(); g.moveTo(X(sim.ts[0]), Y(1));
      for (let i = 0; i <= idx; i++) g.lineTo(X(sim.ts[i]), Y(1 - sim.drop[i]));
      g.lineTo(X(sim.ts[idx]), Y(1)); g.closePath(); g.fill();
      g.strokeStyle = "#7cc7ff"; g.lineWidth = 2.4; g.beginPath();
      for (let i = 0; i <= idx; i++) { const xx = X(sim.ts[i]), yy = Y(1 - sim.drop[i]); i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
      g.stroke();
    }
    const sx = X(sim.ts[idx]), sy = Y(1 - sim.drop[idx]);
    g.strokeStyle = "rgba(255,255,255,0.7)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(sx, y0 + padT); g.lineTo(sx, y0 + h - padB); g.stroke();
    g.fillStyle = "#fff"; g.shadowColor = "#7cc7ff"; g.shadowBlur = 12;
    g.beginPath(); g.arc(sx, sy, 4, 0, 6.283); g.fill(); g.shadowBlur = 0;
  }

  function pickShowcase(offset = 0) {
    const c = PLANETS.filter(p => p.disposition === "CONFIRMED" && p.depth > 3000 && p.depth < 20000
      && p.impact != null && p.impact < 0.5 && p.duration > 2 && p.lightArea);
    c.sort((a, b) => (b.snr || 0) - (a.snr || 0));
    return c[offset] || c[0] || PLANETS[0];
  }

  /* shared bits of HTML */
  function badgesHTML(p) {
    let h = `<span class="badge">${dot(CLASS_COLOR[p.disposition] || "#999")}${esc(clsLabel(p.disposition))}</span>`;
    if (p.split) h += `<span class="badge">${dot(SPLIT_COLOR[p.split])}${esc(splitLabel(p.split))}</span>`;
    h += `<span class="badge ltr">${esc(p.koi)}</span>`;
    return h;
  }
  function verdictHTML(p) {
    const pr = PRED[p.koi];
    if (!pr) return `<div class="verdict"><h4>${esc(T("verdictTitle"))}</h4><div class="note">${esc(T(MR ? "verdictNone" : "noModel"))}</div></div>`;
    const rows = CLASSES.map((c, i) => `<div class="pbar"><span>${dot(CLASS_COLOR[c])}${esc(clsLabel(c))}</span>
      <div class="track"><div class="fill" style="width:${(pr[i] * 100).toFixed(1)}%;background:${CLASS_COLOR[c]}"></div></div>
      <b>${(pr[i] * 100).toFixed(0)}%</b></div>`).join("");
    const note = T(p.split === "test" ? "verdictTest" : p.split === "val" ? "verdictVal" : "verdictTrain");
    return `<div class="verdict"><h4>${esc(T("verdictTitle"))} <small>${esc(T("verdictSub"))}</small></h4>${rows}<div class="note">${esc(note)}</div></div>`;
  }
  function findingHTML() {
    if (!MR) return esc(T("noModel"));
    const a = MR.ablation.f1Diff;
    const diff = (a.mean >= 0 ? "+" : "−") + Math.abs(a.mean).toFixed(4);
    return T("findingBody", diff, a.std.toFixed(4), a.seedsBetter, a.seeds, MR.lightRank, MR.nFeatures);
  }

  /* ================= home ================= */
  let homeCounted = false, heroSim = null, heroProg = 0;
  function renderHome() {
    $("#heroTitle").innerHTML = `${esc(T("homeTitleA"))} <span>${esc(T("homeTitleB"))}</span>`;
    const tiles = [
      [COUNT.total, "tileObjects", "#e8edff", 0, ""],
      [COUNT.CONFIRMED, "tileConfirmed", CLASS_COLOR.CONFIRMED, 0, ""],
      [COUNT.CANDIDATE, "tileCandidates", CLASS_COLOR.CANDIDATE, 0, ""],
      [COUNT["FALSE POSITIVE"], "tileFP", CLASS_COLOR["FALSE POSITIVE"], 0, ""],
    ];
    if (MR) {
      tiles.push([MR.test.accuracy * 100, "tileAcc", "#5eead4", 1, "%"]);
      tiles.push([MR.test.macroF1, "tileF1", "#818cf8", 3, ""]);
    }
    $("#homeTiles").innerHTML = tiles.map(([v, k, c, d, suf]) =>
      `<div class="tile" style="--c:${c}"><b data-count="${v}" data-dec="${d}" data-suf="${suf}">${nf(v, d)}${suf}</b><span>${esc(T(k))}</span></div>`).join("");
    if (!homeCounted) { homeCounted = true; countUp($$("#homeTiles [data-count]")); }

    const steps = [["step1t", "step1d", "splits"], ["step2t", "step2d", "splits"], ["step3t", "step3d", "light"],
                   ["step4t", "step4d", "model"], ["step5t", "step5d", "model"]];
    $("#homeSteps").innerHTML = steps.map(([t, d, v], i) =>
      `<button class="step" data-go="${v}"><div class="n">${i + 1}</div><h4>${esc(T(t))}</h4><p>${esc(T(d))}</p></button>`).join("");
    $$("#homeSteps .step").forEach(b => { b.onclick = () => { location.hash = b.dataset.go; }; });
    $("#homeFinding").innerHTML = findingHTML();
    $("#homeTeam").innerHTML = T("team").map(([name, role], i) => {
      const parts = name.split(/\s+/);
      const initials = parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "");
      return `<div class="member${i === 0 ? " lead" : ""}"><div class="avatar" aria-hidden="true">${esc(initials)}</div>
        <div><b>${esc(name)}</b><span class="role">${esc(role)}</span></div></div>`;
    }).join("");
    if (!heroSim) heroSim = buildSim(pickShowcase(1));
  }
  function countUp(nodes) {
    const t0 = performance.now(), dur = 1300;
    function step(now) {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      nodes.forEach(n => { n.textContent = nf(+n.dataset.count * e, +n.dataset.dec) + n.dataset.suf; });
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function drawHero(dt) {
    const c = fitCanvas($("#heroCanvas"));
    if (!c || !heroSim) return;
    heroProg += dt / 6000;
    if (heroProg > 1.15) heroProg = 0;
    const idx = Math.round(clamp(heroProg, 0, 1) * heroSim.N);
    c.g.clearRect(0, 0, c.w, c.h);
    drawStarScene(c.g, 0, 0, c.w, c.h * 0.66, heroSim, heroSim.ts[idx]);
    drawCurve(c.g, 0, c.h * 0.62, c.w, c.h * 0.32, heroSim, idx, true);
  }

  /* ================= the idea ================= */
  const ICON = {
    area: '<path d="M3 6h18M3 6c4 0 4 10 9 10s5-10 9-10"/><path d="M8 9.5v3M12 11v4M16 9.5v3"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  };

  function renderIdea() {
    const acc = MR ? (MR.test.accuracy * 100).toFixed(1) : "—";
    const f1 = MR ? MR.test.macroF1.toFixed(3) : "—";
    const chapter = (n, title, body, ill, flip) => `<div class="card chapter${flip ? " flip" : ""}">
        <div><div class="chap-n">${n}</div><h3>${esc(title)}</h3>${body}</div>
        <div class="ill-wrap">${ill}</div></div>`;
    const fpCard = (color, title, desc, curve) => `<div class="fp-card" style="--c:${color}">${curve}
        <h4>${dot(color)}${esc(title)}</h4><p>${esc(desc)}</p></div>`;

    $("#ideaWrap").innerHTML = `
      <div class="idea-hero"><span class="eyebrow">${esc(T("ideaEyebrow"))}</span>
        <h1>${esc(T("ideaTitle"))}</h1><p>${esc(T("ideaLede"))}</p></div>
      <div class="story">
        ${chapter(1, T("idea1Title"), `<p>${T("idea1Body", nf(COUNT.total), nf(COUNT["FALSE POSITIVE"]), nf(COUNT.CONFIRMED), nf(COUNT.CANDIDATE))}</p>
          <a class="btn sm" href="#splits"><svg viewBox="0 0 24 24"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>${esc(T("dataTitle"))}</a>`, illWaffle())}
        ${chapter(2, T("idea2Title"), `<p>${T("idea2Body")}</p>`, illTransit(), true)}
        <div class="card"><div class="chap-n">3</div><h3>${esc(T("idea3Title"))}</h3><p>${esc(T("idea3Body"))}</p>
          <div class="fp-cards">
            ${fpCard(CLASS_COLOR.CONFIRMED, T("fpPlanetT"), T("fpPlanetD"), miniCurve("M0,26 H72 C78,26 78,46 85,46 H115 C122,46 122,26 128,26 H200"))}
            ${fpCard(CLASS_COLOR["FALSE POSITIVE"], T("fpBinaryT"), T("fpBinaryD"), miniCurve("M0,18 H34 L50,68 L66,18 H134 L150,34 L166,18 H200"))}
            ${fpCard("#9aa6c7", T("fpNoiseT"), T("fpNoiseD"), miniCurve(noisePath()))}
          </div></div>
        ${chapter(4, T("idea4Title"), `<p>${esc(T("idea4Body"))}</p><ul class="idea-list"><li>${T("idea4a")}</li><li>${T("idea4b")}</li></ul>`, illPipeline(), false)}
        <div class="card chapter gold-card">
          <div><h3>${esc(T("lightIdeaTitle"))}</h3><p>${T("lightIdeaBody")}</p>
            <div class="formula" style="margin-top:6px"><span class="eq" style="margin:0">${T("formulaEq")}</span></div></div>
          <div class="ill-wrap">${illArea()}</div></div>
        <div class="card"><div class="chap-n">5</div><h3>${esc(T("idea5Title"))}</h3>
          <div class="trio">${[["area", "diff1"], ["shield", "diff2"], ["eye", "diff3"]].map(([ic, k]) =>
            `<div><div class="ic"><svg viewBox="0 0 24 24">${ICON[ic]}</svg></div><p>${T(k)}</p></div>`).join("")}</div></div>
        <div class="card"><div class="chap-n">6</div><h3>${esc(T("idea6Title"))}</h3>
          <ul class="found-list">
            <li><span class="ck" style="background:rgba(25,158,112,.18);color:#5be0b0">✓</span><span>${T("found1", acc, f1)}</span></li>
            <li><span class="ck" style="background:rgba(255,210,122,.15);color:var(--gold)">!</span><span>${T("found2")}</span></li>
            <li><span class="ck" style="background:rgba(124,199,255,.15);color:#7cc7ff">★</span><span>${T("found3")}</span></li>
            ${ACC ? `<li><span class="ck" style="background:rgba(125,114,224,.18);color:#a99ff0">?</span><span>${T("found4", (ACC.binary.acc * 100).toFixed(1))}</span></li>` : ""}
          </ul>
          <a class="btn sm" href="#model"><svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/></svg>${esc(T("ideaNextB"))}</a></div>
        <div class="card"><div class="chap-n">7</div><h3>${esc(T("idea7Title"))}</h3>
          <div class="road">${["next1", "next2", "next3"].map((k, i) => `<div><div class="rn">0${i + 1}</div><p>${esc(T(k))}</p></div>`).join("")}</div>
          <div style="margin-top:14px"><button class="btn sm gold" id="openPlan"><svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/></svg>CNN_PLAN.md</button></div></div>
        <div class="card"><h3>${esc(T("glossTitle"))}</h3>
          <dl class="gloss">${T("gloss").map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join("")}</dl></div>
      </div>
      <div class="idea-actions">
        <a class="btn gold" href="#light"><svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>${esc(T("ideaNextA"))}</a>
        <a class="btn primary" href="#model"><svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/></svg>${esc(T("ideaNextB"))}</a>
      </div>`;
    $("#openPlan").onclick = () => { codeFile = "CNN_PLAN.md"; codeHit = null; talk = null; location.hash = "code"; };
  }

  // 100 dots, one per 1% of all objects, colored by class (largest-remainder rounding to exactly 100)
  function illWaffle() {
    const order = ["FALSE POSITIVE", "CONFIRMED", "CANDIDATE"];
    const raw = order.map(c => COUNT[c] / (COUNT.total || 1) * 100);
    const n = raw.map(Math.floor);
    raw.map((v, i) => [v - n[i], i]).sort((a, b) => b[0] - a[0]).slice(0, 100 - n.reduce((a, b) => a + b, 0)).forEach(([, i]) => n[i]++);
    const colors = order.flatMap((c, i) => Array(n[i]).fill(CLASS_COLOR[c]));
    let dots = "";
    colors.forEach((c, i) => { dots += `<circle cx="${22 + (i % 10) * 24}" cy="${22 + Math.floor(i / 10) * 24}" r="9" fill="${c}"/>`; });
    const legend = order.map((c, i) => `<g transform="translate(276 ${46 + i * 64})"><circle cx="8" cy="0" r="8" fill="${CLASS_COLOR[c]}"/>
      <text x="24" y="-2" font-size="22" font-weight="800" fill="#e8edff">${n[i]}%</text>
      <text x="24" y="20" font-size="13" fill="#9aa6c7">${esc(clsLabel(c))}</text></g>`).join("");
    return `<svg class="ill" viewBox="0 0 440 250" role="img">${dots}${legend}</svg>`;
  }

  function illTransit() {
    const pos = [[150, T("illBefore"), 0.4], [260, T("illDuring"), 1], [370, T("illAfter"), 0.4]];
    const planets = pos.map(([x, label, op]) => `
      <line x1="${x}" y1="${x === 260 ? 110 : 100}" x2="${x}" y2="${x === 260 ? 262 : 222}" stroke="rgba(255,255,255,.16)" stroke-dasharray="3 5"/>
      <circle cx="${x}" cy="96" r="13" fill="#04050c" stroke="rgba(160,190,255,.75)" opacity="${op}"/>
      <text x="${x}" y="${x === 260 ? 22 : 136}" text-anchor="middle" font-size="13" fill="${x === 260 ? GOLD : "#9aa6c7"}" font-weight="700">${esc(label)}</text>`).join("");
    return `<svg class="ill" viewBox="0 0 520 300" role="img">
      <defs><radialGradient id="ideaStar" cx=".42" cy=".38"><stop offset="0" stop-color="#fff6dc"/><stop offset=".7" stop-color="#ffd27a"/><stop offset="1" stop-color="#c77a3a"/></radialGradient>
        <radialGradient id="ideaGlow"><stop offset="0" stop-color="rgba(255,200,110,.35)"/><stop offset="1" stop-color="rgba(255,200,110,0)"/></radialGradient></defs>
      <circle cx="260" cy="96" r="110" fill="url(#ideaGlow)"/>
      <circle cx="260" cy="96" r="62" fill="url(#ideaStar)"/>
      ${planets}
      <path d="M40,222 H205 C220,222 222,262 236,262 H284 C298,262 300,222 315,222 H480" fill="none" stroke="#7cc7ff" stroke-width="3" stroke-linecap="round"/>
      <path d="M205,222 C220,222 222,262 236,262 H284 C298,262 300,222 315,222 Z" fill="rgba(255,210,122,.35)"/>
      <text x="40" y="208" font-size="12" fill="#9aa6c7">${esc(T("illBright"))}</text>
      <text x="480" y="290" font-size="12" fill="#9aa6c7" text-anchor="end">${esc(T("illTime"))} →</text>
    </svg>`;
  }

  function illArea() {
    return `<svg class="ill" viewBox="0 0 520 240" role="img">
      <path d="M30,60 H150 C168,60 172,170 196,170 H324 C348,170 352,60 370,60 H490 L490,60 Z" fill="none"/>
      <path d="M150,60 C168,60 172,170 196,170 H324 C348,170 352,60 370,60 Z" fill="rgba(255,190,100,.55)"/>
      <path d="M30,60 H150 C168,60 172,170 196,170 H324 C348,170 352,60 370,60 H490" fill="none" stroke="#7cc7ff" stroke-width="3" stroke-linecap="round"/>
      <text x="260" y="112" text-anchor="middle" font-size="15" font-weight="800" fill="#1a1205">${esc(T("illArea"))}</text>
      <line x1="420" y1="60" x2="420" y2="170" stroke="#e8edff" stroke-width="1.5"/>
      <path d="M415,68 L420,60 L425,68 M415,162 L420,170 L425,162" fill="none" stroke="#e8edff" stroke-width="1.5"/>
      <line x1="370" y1="170" x2="432" y2="170" stroke="rgba(255,255,255,.25)" stroke-dasharray="3 4"/>
      <text x="432" y="120" font-size="14" font-weight="700" fill="#e8edff">${esc(T("illDepth"))}</text>
      <line x1="160" y1="205" x2="360" y2="205" stroke="#e8edff" stroke-width="1.5"/>
      <path d="M168,200 L160,205 L168,210 M352,200 L360,205 L352,210" fill="none" stroke="#e8edff" stroke-width="1.5"/>
      <text x="260" y="230" text-anchor="middle" font-size="14" font-weight="700" fill="#e8edff">${esc(T("illDuration"))}</text>
    </svg>`;
  }

  // data -> network -> verdict, as a simple flow
  function illPipeline() {
    const box = (x, w, title, sub, color) => `<rect x="${x}" y="70" width="${w}" height="96" rx="16" fill="rgba(255,255,255,.04)" stroke="${color}" stroke-width="1.5"/>
      <text x="${x + w / 2}" y="112" text-anchor="middle" font-size="15" font-weight="800" fill="#e8edff">${esc(title)}</text>
      <text x="${x + w / 2}" y="136" text-anchor="middle" font-size="12" fill="#9aa6c7">${esc(sub)}</text>`;
    const arrow = x => `<path d="M${x},118 h26 m-7,-6 l7,6 l-7,6" fill="none" stroke="#9aa6c7" stroke-width="1.8"/>`;
    const verdict = CLASSES.map((c, i) => `<g transform="translate(372 ${62 + i * 40})"><rect width="128" height="30" rx="15" fill="${CLASS_COLOR[c]}" opacity=".9"/>
      <text x="64" y="20" text-anchor="middle" font-size="12.5" font-weight="700" fill="${c === "CANDIDATE" ? "#1a1205" : "#fff"}">${esc(clsLabel(c))}</text></g>`).join("");
    return `<svg class="ill" viewBox="0 0 520 230" role="img">
      ${box(10, 140, "37", T("archInSub"), "#9aa6c7")}
      ${arrow(156)}
      ${box(190, 140, "MLP", "128 → 64", "#818cf8")}
      ${arrow(336)}
      ${verdict}
      <text x="80" y="196" text-anchor="middle" font-size="12" fill="${GOLD}">+ ${esc(T("lblLight"))}</text>
    </svg>`;
  }

  function miniCurve(d) {
    return `<svg viewBox="0 0 200 80" preserveAspectRatio="none" role="img"><path d="${d}" fill="none" stroke="#7cc7ff" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function noisePath() {
    let d = "M0,26", s = 7;
    for (let x = 4; x <= 200; x += 4) {
      s = (s * 9301 + 49297) % 233280;                     // deterministic pseudo-random wiggle
      const dip = Math.abs(x - 110) < 10 ? 9 : 0;
      d += ` L${x},${(26 + (s / 233280 - 0.5) * 16 + dip).toFixed(1)}`;
    }
    return d;
  }

  /* ================= explorer ================= */
  let expFilter = "ALL", expQuery = "", selected = null, bodies = [], hovered = null;
  const mouse = { x: 0, y: 0, in: false };

  function expMatches() {
    const q = expQuery.toLowerCase();
    return PLANETS.filter(p => (expFilter === "ALL" || p.disposition === expFilter) &&
      (!q || (p.name || "").toLowerCase().includes(q) || (p.koi || "").toLowerCase().includes(q)));
  }
  function renderExplorer() {
    $("#expStats").innerHTML = [
      [COUNT.total, "tileObjects", "#e8edff"], [COUNT.CONFIRMED, "tileConfirmed", CLASS_COLOR.CONFIRMED],
      [COUNT.CANDIDATE, "tileCandidates", CLASS_COLOR.CANDIDATE], [COUNT["FALSE POSITIVE"], "tileFP", CLASS_COLOR["FALSE POSITIVE"]],
    ].map(([v, k, c]) => `<div class="tile" style="--c:${c}"><b>${nf(v)}</b><span>${esc(T(k))}</span></div>`).join("");
    $("#expChips").innerHTML = ["ALL", ...CLASSES].map(f =>
      `<button class="chip" data-f="${f}" aria-pressed="${f === expFilter}">${f === "ALL" ? esc(T("chipAll")) : dot(CLASS_COLOR[f]) + esc(clsLabel(f))}</button>`).join("");
    $$("#expChips .chip").forEach(b => { b.onclick = () => { expFilter = b.dataset.f; renderExplorer(); }; });
    renderExpList();
    if (selected) renderDetail(selected); else $("#detail").hidden = true;
  }
  function renderExpList() {
    const list = expMatches();
    const ul = $("#expList");
    const shown = list.slice(0, 150);
    ul.innerHTML = shown.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${!!selected && selected.koi === p.koi}">
      <span class="nm">${dot(CLASS_COLOR[p.disposition])}<span>${esc(pname(p))}</span></span><small>${nf(p.period, 2)} ${esc(T("uDays"))}</small></li>`).join("");
    $$("#expList li").forEach(li => { li.onclick = () => selectPlanet(shown[+li.dataset.i]); });
    $("#expNote").textContent = !list.length ? T("listNone") : list.length > 150 ? T("listMore", 150, list.length) : "";
    buildBodies(list);
  }
  $("#expSearch").addEventListener("input", e => { expQuery = e.target.value.trim(); renderExpList(); });

  function buildBodies(list) {
    let sample = list;
    if (list.length > 80) { const step = list.length / 80; sample = Array.from({ length: 80 }, (_, i) => list[Math.floor(i * step)]); }
    if (selected && !sample.includes(selected) && list.includes(selected)) sample = [...sample, selected];
    const per = sample.map(p => p.period);
    const lo = Math.min(...per, 0.5), hi = Math.max(...per, 1000);
    bodies = sample.map((p, i) => ({
      p, t: (Math.log10(p.period) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)),
      angle: (i * 2.399) % 6.283,
      speed: 0.32 / Math.sqrt(p.period) * (0.8 + ((i * 37) % 10) / 20),
      size: 2.4 + Math.log2(1 + Math.min(p.radius || 1, 40)) * 1.7,
    }));
  }

  function freeRect() {
    const s = $("#expSide").getBoundingClientRect();
    const top = $(".topbar").getBoundingClientRect().bottom;
    if (s.width >= W * 0.9) return { x0: 0, x1: W, y0: top, y1: s.top };
    if (s.left > W / 2) return { x0: 0, x1: s.left, y0: top, y1: H };
    return { x0: s.right, x1: W, y0: top, y1: H };
  }

  function drawOrbits(dt) {
    const fr = freeRect();
    const cx = (fr.x0 + fr.x1) / 2, cy = (fr.y0 + fr.y1) / 2;
    const R = Math.min(fr.x1 - fr.x0, fr.y1 - fr.y0) / 2 - 24, minR = 54, tilt = 0.6;
    // host star
    const sg = bgx.createRadialGradient(cx, cy, 2, cx, cy, 80);
    sg.addColorStop(0, "rgba(255,225,150,0.95)"); sg.addColorStop(0.28, "rgba(255,170,70,0.35)"); sg.addColorStop(1, "rgba(255,170,70,0)");
    bgx.fillStyle = sg; bgx.beginPath(); bgx.arc(cx, cy, 80, 0, 6.283); bgx.fill();
    bgx.fillStyle = "#ffe6a8"; bgx.beginPath(); bgx.arc(cx, cy, 20, 0, 6.283); bgx.fill();

    bodies.forEach(b => {
      b.orbit = minR + b.t * Math.max(10, R - minR);
      b.angle += b.speed * dt / 1000;
      b.x = cx + Math.cos(b.angle) * b.orbit;
      b.y = cy + Math.sin(b.angle) * b.orbit * tilt;
    });
    bgx.strokeStyle = "rgba(140,170,255,0.07)"; bgx.lineWidth = 1;
    bodies.forEach(b => { bgx.beginPath(); bgx.ellipse(cx, cy, b.orbit, b.orbit * tilt, 0, 0, 6.283); bgx.stroke(); });

    hovered = null;
    if (mouse.in) {
      let best = 14;
      bodies.forEach(b => { const d = Math.hypot(mouse.x - b.x, mouse.y - b.y); if (d < best) { best = d; hovered = b; } });
    }
    // draw back-to-front so nearer planets overlap farther ones
    [...bodies].sort((a, b) => a.y - b.y).forEach(b => {
      const c = CLASS_COLOR[b.p.disposition] || "#aaa";
      const isSel = selected && selected.koi === b.p.koi, isHov = hovered === b;
      const rr = b.size * (isSel || isHov ? 1.6 : 1);
      const halo = bgx.createRadialGradient(b.x, b.y, rr * 0.4, b.x, b.y, rr * 2.6);
      halo.addColorStop(0, c + "88"); halo.addColorStop(1, c + "00");
      bgx.fillStyle = halo; bgx.beginPath(); bgx.arc(b.x, b.y, rr * 2.6, 0, 6.283); bgx.fill();
      const body = bgx.createRadialGradient(b.x - rr * 0.35, b.y - rr * 0.35, rr * 0.1, b.x, b.y, rr);
      body.addColorStop(0, "#ffffff"); body.addColorStop(0.25, c); body.addColorStop(1, "#05060d");
      bgx.fillStyle = body; bgx.beginPath(); bgx.arc(b.x, b.y, rr, 0, 6.283); bgx.fill();
      if (isSel) { bgx.strokeStyle = "#fff"; bgx.lineWidth = 1.5; bgx.beginPath(); bgx.arc(b.x, b.y, rr + 6, 0, 6.283); bgx.stroke(); }
    });
    const label = hovered || bodies.find(b => selected && b.p.koi === selected.koi);
    if (label) {
      bgx.font = "600 12.5px Inter, Tajawal, sans-serif";
      const text = pname(label.p);
      const tw = bgx.measureText(text).width;
      bgx.fillStyle = "rgba(8,11,24,0.85)";
      bgx.fillRect(label.x + 12, label.y - 26, tw + 14, 22);
      bgx.fillStyle = "#e8edff"; bgx.fillText(text, label.x + 19, label.y - 11);
    }
    bg.style.cursor = hovered ? "pointer" : "default";
  }
  bg.addEventListener("mousemove", e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true; });
  bg.addEventListener("mouseleave", () => { mouse.in = false; });
  bg.addEventListener("click", () => { if (view === "explorer" && hovered) selectPlanet(hovered.p); });

  function selectPlanet(p) {
    selected = p;
    renderDetail(p);
    renderExpList();
  }
  function closeDetail() {
    selected = null;
    $("#detail").hidden = true;
    renderExpList();
  }
  function renderDetail(p) {
    const d = $("#detail");
    const facts = [
      ["lblPeriod", `${nf(p.period, 3)} ${T("uDays")}`], ["lblRadius", `${nf(p.radius, 2)} ${T("uEarth")}`],
      ["lblTeq", `${nf(p.teq)} ${T("uK")}`], ["lblStar", `${nf(p.starTemp)} ${T("uK")}`],
      ["lblDepth", `${nf(p.depth, 1)} ${T("uPpm")}`], ["lblDuration", `${nf(p.duration, 2)} ${T("uH")}`],
      ["lblLight", `${nf(p.lightArea)} ${T("uPpmH")}`], ["lblSnr", nf(p.snr, 1)],
    ];
    d.innerHTML = `<button class="close" id="detailClose" aria-label="close">×</button>
      <h3>${esc(pname(p))}</h3><div class="badges">${badgesHTML(p)}</div>
      <div class="facts">${facts.map(([k, v]) => `<div><span>${esc(T(k))}</span><b>${esc(v)}</b></div>`).join("")}</div>
      ${verdictHTML(p)}
      <div style="margin-top:14px"><button class="btn sm gold" id="toTransit"><svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>${esc(T("watchTransit"))}</button></div>`;
    d.hidden = false;
    $("#detailClose").onclick = closeDetail;
    $("#toTransit").onclick = () => { setLightPlanet(p); location.hash = "light"; };
  }

  /* ================= light under the curve ================= */
  let lightP = null, lightSim = null, lightProg = 0, lightPlaying = true, lightSpeed = 1, lightHold = 0;
  let lightFilter = "CONFIRMED";   // the biggest dips are mostly eclipsing binaries, so start with real planets

  function setLightPlanet(p) {
    lightP = p;
    lightSim = buildSim(p);
    lightProg = 0; lightHold = 0;
    if (view === "light") renderLight();
  }
  function renderLight() {
    if (!lightP) { lightP = pickShowcase(0); lightSim = buildSim(lightP); }
    const p = lightP, s = lightSim;
    $("#lightName").textContent = pname(p);
    $("#lightBadges").innerHTML = badgesHTML(p);
    $("#roFull").textContent = `${nf(s.cum[s.N])} ${T("uPpmH")}`;
    $("#roCatalog").textContent = `${nf(p.lightArea)} ${T("uPpmH")}`;
    $("#roRatio").textContent = `${(s.k * 100).toFixed(1)}%`;
    $("#simNote").textContent = s.clampedK ? T("clamped") : s.grazing ? T("grazing") : "";
    $("#lightVerdict").innerHTML = verdictHTML(p);
    $("#lightFinding").innerHTML = findingHTML();
    updatePlayBtn();
    renderLightList();
    renderHistogram();
  }
  function renderLightList() {
    $("#lightChips").innerHTML = ["ALL", ...CLASSES].map(f =>
      `<button class="chip" data-f="${f}" aria-pressed="${f === lightFilter}">${f === "ALL" ? esc(T("chipAll")) : dot(CLASS_COLOR[f]) + esc(clsLabel(f))}</button>`).join("");
    $$("#lightChips .chip").forEach(b => { b.onclick = () => { lightFilter = b.dataset.f; renderLightList(); }; });
    const q = $("#lightSearch").value.trim().toLowerCase();
    const items = PLANETS.filter(p => p.lightArea && (lightFilter === "ALL" || p.disposition === lightFilter)
      && (!q || (p.name || "").toLowerCase().includes(q) || (p.koi || "").toLowerCase().includes(q)))
      .sort((a, b) => b.lightArea - a.lightArea).slice(0, q ? 30 : 14);
    $("#lightList").innerHTML = items.length ? items.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${lightP && lightP.koi === p.koi}">
      <span class="nm">${dot(CLASS_COLOR[p.disposition])}<span>${esc(pname(p))}</span></span><small>${shortNum(p.lightArea)}</small></li>`).join("")
      : `<li class="list-note">${esc(T("listNone"))}</li>`;
    $$("#lightList li[data-i]").forEach(li => { li.onclick = () => setLightPlanet(items[+li.dataset.i]); });
  }
  $("#lightSearch").addEventListener("input", renderLightList);
  $("#randomBtn").addEventListener("click", () => {
    const pool = PLANETS.filter(p => p.lightArea && p.depth && p.duration);
    setLightPlanet(pool[Math.floor(Math.random() * pool.length)]);
  });
  function updatePlayBtn() {
    $("#playBtn").innerHTML = lightPlaying
      ? `<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>${esc(T("pause"))}`
      : `<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>${esc(T("play"))}`;
  }
  $("#playBtn").addEventListener("click", () => { lightPlaying = !lightPlaying; updatePlayBtn(); });
  $$("#speedSeg button").forEach(b => b.addEventListener("click", () => {
    lightSpeed = +b.dataset.s;
    $$("#speedSeg button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  }));

  function drawLight(dt) {
    if (!lightSim) return;
    if (lightPlaying) {
      if (lightProg >= 1) { lightHold += dt; if (lightHold > 1100) { lightProg = 0; lightHold = 0; } }
      else lightProg = Math.min(1, lightProg + dt * lightSpeed / 6000);
    }
    const idx = Math.round(lightProg * lightSim.N);
    const a = fitCanvas($("#simStar")), b = fitCanvas($("#simCurve"));
    if (a) { a.g.clearRect(0, 0, a.w, a.h); drawStarScene(a.g, 0, 0, a.w, a.h, lightSim, lightSim.ts[idx]); }
    if (b) { b.g.clearRect(0, 0, b.w, b.h); drawCurve(b.g, 0, 0, b.w, b.h, lightSim, idx, false); }
    $("#roLive").textContent = `${nf(lightSim.cum[idx])} ${T("uPpmH")}`;
  }

  function renderHistogram() {
    const svg = $("#hist");
    const Hh = 250, Ww = prepSvg(svg, Hh);
    const order = ["FALSE POSITIVE", "CONFIRMED", "CANDIDATE"];
    $("#histLegend").innerHTML = order.map(c => `<span>${dot(CLASS_COLOR[c])}${esc(clsLabel(c))}</span>`).join("")
      + `<span><i class="ln" style="background:#fff"></i>${esc(T("selectedPlanet"))}</span>`;
    const vals = PLANETS.filter(p => p.lightArea > 0);
    if (!vals.length) return;
    const logs = vals.map(p => Math.log10(p.lightArea));
    const lo = Math.floor(Math.min(...logs) * 2) / 2, hi = Math.ceil(Math.max(...logs) * 2) / 2;
    const BINS = 36, bwv = (hi - lo) / BINS;
    const bins = Array.from({ length: BINS }, (_, i) => ({ a: lo + i * bwv, c: { "FALSE POSITIVE": 0, CONFIRMED: 0, CANDIDATE: 0 } }));
    vals.forEach((p, i) => { const k = clamp(Math.floor((logs[i] - lo) / bwv), 0, BINS - 1); if (bins[k].c[p.disposition] !== undefined) bins[k].c[p.disposition]++; });
    const tot = b => order.reduce((s, c) => s + b.c[c], 0);
    const maxT = Math.max(...bins.map(tot));
    const pad = { l: 42, r: 12, t: 22, b: 30 };
    const X = v => pad.l + (v - lo) / (hi - lo) * (Ww - pad.l - pad.r);
    const Y = n => Hh - pad.b - n / maxT * (Hh - pad.t - pad.b);
    ticks(0, maxT, 4).forEach(v => {
      el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(v), y2: Y(v), class: "grid-line" }, svg);
      txt(svg, pad.l - 8, Y(v) + 4, shortNum(v), { "text-anchor": "end" });
    });
    for (let e = Math.ceil(lo); e <= hi; e++) txt(svg, X(e), Hh - 10, shortNum(Math.pow(10, e)), { "text-anchor": "middle" });
    el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(0), y2: Y(0), class: "axis-line" }, svg);
    const bw = (Ww - pad.l - pad.r) / BINS;
    bins.forEach(b => {
      let y = Y(0);
      const x = X(b.a) + 1;
      order.forEach(c => {
        const n = b.c[c];
        if (!n) return;
        const hgt = Y(0) - Y(n);
        const drawH = Math.max(1, hgt - (y < Y(0) ? 2 : 0));   // 2px gap between stacked segments
        el("rect", { x, y: y - hgt, width: Math.max(1, bw - 2), height: drawH, rx: 2, fill: CLASS_COLOR[c] }, svg);
        y -= hgt;
      });
      const hit = el("rect", { x: X(b.a), y: pad.t, width: bw, height: Y(0) - pad.t, fill: "transparent" }, svg);
      bindTip(hit, () => `<b>${esc(T("binRange", shortNum(Math.pow(10, b.a)), shortNum(Math.pow(10, b.a + bwv))))}</b>`
        + order.map(c => `<div class="row">${dot(CLASS_COLOR[c])}${esc(clsLabel(c))}: <b>${b.c[c]}</b></div>`).join(""));
    });
    if (lightP && lightP.lightArea > 0) {
      const x = X(Math.log10(lightP.lightArea));
      el("line", { x1: x, x2: x, y1: pad.t - 6, y2: Y(0), stroke: "#fff", "stroke-width": 1.5, "stroke-dasharray": "4 4" }, svg);
      txt(svg, x, pad.t - 10, pname(lightP), { "text-anchor": x > Ww * 0.8 ? "end" : x < Ww * 0.2 ? "start" : "middle", class: "label-strong" });
    }
  }

  /* ================= model ================= */
  function renderModel() {
    if (!MR) { $("#modelTiles").innerHTML = `<div class="card" style="grid-column:1/-1">${esc(T("noModel"))}</div>`; return; }
    const t = MR.test;
    $("#modelTiles").innerHTML = [
      [nf(t.accuracy * 100, 1) + "%", "mAcc", "#5eead4"], [nf(t.macroF1, 3), "mF1", "#818cf8"], [nf(t.aucOvr, 3), "mAuc", GOLD],
      [nf(MR.model.params), "mParams", "#e8edff"], [nf(MR.model.bestEpoch), "mEpoch", "#9aa6c7"],
    ].map(([v, k, c]) => `<div class="tile" style="--c:${c}"><b>${v}</b><span>${esc(T(k))}</span></div>`).join("");
    renderArch();
    renderConfusion();
    renderClassTable();
    const hist = MR.history || [];
    lineChart($("#f1Chart"), $("#f1Legend"), [{ name: T("valF1"), color: SPLIT_COLOR.val, pts: hist.map(h => [h.epoch, h.valF1]) }],
      { fmt: v => v.toFixed(3), marker: MR.model.bestEpoch });
    lineChart($("#lossChart"), $("#lossLegend"), [
      { name: T("trainLoss"), color: SPLIT_COLOR.train, pts: hist.map(h => [h.epoch, h.trainLoss]) },
      { name: T("valLoss"), color: SPLIT_COLOR.val, pts: hist.map(h => [h.epoch, h.valLoss]) },
    ], { fmt: v => v.toFixed(3), marker: MR.model.bestEpoch });
    renderImportance();
    renderAblation();
    renderWhy();
    renderCnn();
  }

  /* MLP vs. 1D CNN (results from cnn/train_cnn.py) */
  const MODELS = ["mlp", "cnn", "hybrid"];
  const MODEL_COLOR = { mlp: "#818cf8", cnn: "#5eead4", hybrid: GOLD };
  // models whose score is the best, or too close to the best to call (gap within the larger spread)
  function topModels(k) {
    const M = CNN.models, best = MODELS.reduce((a, b) => (M[b].mean[k] > M[a].mean[k] ? b : a));
    return MODELS.filter(m => M[best].mean[k] - M[m].mean[k] <= Math.max(M[best].std[k], M[m].std[k]));
  }
  const cnnFindingHTML = () => {
    const M = CNN.models, f = k => M[k].mean.macroF1.toFixed(3), b = k => nf(M[k].mean.binaryAcc * 100, 1);
    return T("cnnFinding", f("mlp"), f("cnn"), f("hybrid"), b("cnn"), b("mlp"));
  };
  function renderCnn() {
    const card = $("#cnnCard");
    card.hidden = false;
    card.classList.toggle("pending", !CNN);
    if (!CNN) { $("#cnnLede").innerHTML = T("cnnPending"); return; }
    const sp = CNN.coverage.splits, total = sp.train.signals + sp.val.signals + sp.test.signals;
    $("#cnnLede").innerHTML = T("cnnLede", nf(CNN.coverage.starsWithViews), nf(total), nf(sp.test.signals), CNN.seeds);
    const M = CNN.models;
    const rows = [["accuracy", "mAcc", v => nf(v * 100, 1) + "%", v => nf(v * 100, 1)], ["macroF1", "mF1", v => v.toFixed(3), v => (v + 1e-9).toFixed(3)],
                  ["aucOvr", "mAuc", v => v.toFixed(3), v => v.toFixed(3)], ["binaryAcc", "cnnBin", v => nf(v * 100, 1) + "%", v => nf(v * 100, 1)]];
    $("#cnnTable").innerHTML = `<thead><tr><th>${esc(T("cnnMetric"))}</th>${MODELS.map(m => `<th class="n">${dot(MODEL_COLOR[m])} ${esc(T("mdl_" + m))}</th>`).join("")}</tr></thead><tbody>`
      + rows.map(([k, label, fmt, fmtStd]) => {
        const tops = topModels(k);
        return `<tr><td>${esc(T(label))}</td>` + MODELS.map(m => {
          const v = M[m].mean[k], top = tops.includes(m);
          return `<td class="n${top ? " best" : ""}"${top ? ` style="--c:${MODEL_COLOR[m]}"` : ""}><b>${fmt(v)}</b><small> ± ${fmtStd(M[m].std[k])}</small></td>`;
        }).join("") + "</tr>";
      }).join("") + "</tbody>";
    $("#cnnNote").textContent = T("cnnNote", CNN.seeds);

    // F1 for each answer, grouped by class
    $("#cnnLegend").innerHTML = MODELS.map(m => `<span>${dot(MODEL_COLOR[m])}${esc(T("mdl_" + m))}</span>`).join("");
    const svg = $("#cnnPcChart"), Hh = 230, Ww = prepSvg(svg, Hh);
    const pad = { l: 40, r: 10, t: 18, b: 34 }, gw = (Ww - pad.l - pad.r) / 3, bw = Math.min(30, gw / 4.2);
    const Y = v => Hh - pad.b - v * (Hh - pad.t - pad.b);
    [0, 0.25, 0.5, 0.75, 1].forEach(v => {
      el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(v), y2: Y(v), class: "grid-line" }, svg);
      txt(svg, pad.l - 8, Y(v) + 4, v.toFixed(2), { "text-anchor": "end" });
    });
    CLASSES.forEach((c, ci) => {
      const cx = pad.l + gw * (ci + 0.5);
      MODELS.forEach((m, mi) => {
        const v = M[m].perClassF1Mean[ci], x = cx + (mi - 1) * (bw + 4) - bw / 2;
        const r = el("rect", { x, y: Y(v), width: bw, height: Y(0) - Y(v), rx: 4, fill: MODEL_COLOR[m] }, svg);
        txt(svg, x + bw / 2, Y(v) - 5, v.toFixed(2), { "text-anchor": "middle", "font-size": 10.5, class: "label-strong" });
        bindTip(r, () => `<b>${esc(T("mdl_" + m))}</b><div>${esc(clsLabel(c))}: F1 <b>${v.toFixed(3)}</b></div>`);
      });
      txt(svg, cx, Hh - pad.b + 18, clsLabel(c), { "text-anchor": "middle", fill: CLASS_COLOR[c] });
    });
    el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(0), y2: Y(0), class: "axis-line" }, svg);

    // what the CNN reads: one test signal per class
    $("#cnnExamples").innerHTML = CNN.examples.map((e, k) => {
      const v = e.local, n = v.length, lo = Math.min(-1.15, ...v), hi = Math.max(0.35, ...v);
      const X = i => 6 + i / (n - 1) * 268, YY = y => 8 + (hi - y) / (hi - lo) * 104;
      const line = v.map((y, i) => `${X(i).toFixed(1)},${YY(y).toFixed(1)}`).join(" ");
      const area = `${X(0)},${YY(0)} ` + v.map((y, i) => `${X(i).toFixed(1)},${YY(Math.min(0, y)).toFixed(1)}`).join(" ") + ` ${X(n - 1)},${YY(0)}`;
      const p = PLANETS.find(x => x.koi === e.koi);
      const verdicts = MODELS.map(m => {
        const pr = e.proba[m], j = pr.indexOf(Math.max(...pr)), ok = CLASSES[j] === e.truth;
        return `<div class="mverdict"><span>${dot(MODEL_COLOR[m])}${esc(T("mdl_" + m))}</span>
          <b style="color:${CLASS_COLOR[CLASSES[j]]}">${esc(clsLabel(CLASSES[j]))} ${Math.round(pr[j] * 100)}%</b><i class="${ok ? "ok" : "no"}">${ok ? "✓" : "✗"}</i></div>`;
      }).join("");
      return `<div class="ex-card"><div class="ex-head"><b>${esc(p ? pname(p) : e.koi)}</b>
          <span style="color:${CLASS_COLOR[e.truth]}">${dot(CLASS_COLOR[e.truth])}${esc(clsLabel(e.truth))}</span></div>
        <svg viewBox="0 0 280 120" class="ex-svg" role="img" aria-label="${esc(T("cnnExAria", e.koi))}">
          <line x1="6" x2="274" y1="${YY(0)}" y2="${YY(0)}" class="grid-line"/>
          <polygon points="${area}" fill="rgba(255,210,122,0.28)"/>
          <polyline points="${line}" fill="none" stroke="#5eead4" stroke-width="1.6" stroke-linejoin="round"/>
        </svg>${verdicts}</div>`;
    }).join("");

    // confusion matrices
    $("#cnnCms").innerHTML = MODELS.map(m => `<div id="cnnCm_${m}"></div>`).join("");
    MODELS.forEach(m => renderConfusion(M[m].confusion, $("#cnnCm_" + m), `<div class="cm-title">${dot(MODEL_COLOR[m])}${esc(T("mdl_" + m))}</div>`));

    $("#cnnFinding").innerHTML = cnnFindingHTML();
  }

  /* why the accuracy is not higher (results from analyze_accuracy.py) */
  const ACC = window.ACC_ANALYSIS || null;
  const SNR_COLORS = { all: "#7d72e0", noCand: "#d95926" };   // validated pair, not used elsewhere on this page
  function renderWhy() {
    if (!ACC) { $("#whyCard").hidden = true; return; }
    const e = ACC.errors;
    const reasons = [["why1T", T("why1B", e.candidate, e.total, (e.candidate / e.total * 100).toFixed(0))], ["why2T", T("why2B")], ["why3T", T("why3B")]];
    $("#whyReasons").innerHTML = reasons.map(([t, b], i) =>
      `<div><div class="chap-n">${i + 1}</div><div><h4>${esc(T(t))}</h4><p>${b}</p></div></div>`).join("");
    $("#binBox").innerHTML = `<h4>${esc(T("binTitle"))}</h4>${T("binBody", (ACC.binary.acc * 100).toFixed(1), ACC.binary.auc.toFixed(3), ACC.binary.seeds)}`;
    $("#snrLegend").innerHTML = [["all", "snrAll"], ["noCand", "snrNoCand"]]
      .map(([k, l]) => `<span>${dot(SNR_COLORS[k])}${esc(T(l))}</span>`).join("");

    const svg = $("#snrChart"), Hh = 230, Ww = prepSvg(svg, Hh);
    const pad = { l: 40, r: 10, t: 22, b: 40 };
    const groups = ACC.snr, gw = (Ww - pad.l - pad.r) / groups.length, bw = Math.min(34, gw / 3);
    const Y = v => Hh - pad.b - v * (Hh - pad.t - pad.b);
    [0, 0.25, 0.5, 0.75, 1].forEach(v => {
      el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(v), y2: Y(v), class: "grid-line" }, svg);
      txt(svg, pad.l - 8, Y(v) + 4, `${v * 100}%`, { "text-anchor": "end" });
    });
    groups.forEach((g, i) => {
      const cx = pad.l + gw * (i + 0.5);
      [["all", g.acc, -1], ["noCand", g.accNoCand, 1]].forEach(([k, v, side]) => {
        const x = cx + side * (bw / 2 + 1) - bw / 2;
        el("rect", { x, y: Y(v), width: bw, height: Y(0) - Y(v), rx: 4, fill: SNR_COLORS[k] }, svg);
        txt(svg, x + bw / 2, Y(v) - 6, `${Math.round(v * 100)}%`, { "text-anchor": "middle", class: "label-strong", "font-size": 11 });
      });
      txt(svg, cx, Hh - pad.b + 16, T("snrGroup", g.lo, g.hi > 1000 ? "8000+" : g.hi), { "text-anchor": "middle" });
      const hit = el("rect", { x: cx - gw / 2, y: pad.t, width: gw, height: Y(0) - pad.t, fill: "transparent" }, svg);
      bindTip(hit, () => T("snrTip", g.lo, g.hi, g.n, (g.acc * 100).toFixed(1), (g.accNoCand * 100).toFixed(1), (g.candShare * 100).toFixed(0)));
    });
    el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(0), y2: Y(0), class: "axis-line" }, svg);
    txt(svg, pad.l + (Ww - pad.l - pad.r) / 2, Hh - 4, T("snrAxis"), { "text-anchor": "middle" });
  }

  function renderArch(svg = $("#arch")) {
    svg.innerHTML = "";
    const layers = [
      { n: MR.model.layers[0], show: 8, title: T("archIn"), sub: T("archInSub"), color: "#9aa6c7" },
      { n: MR.model.layers[1], show: 11, title: T("archH1"), sub: T("archHSub"), color: "#818cf8" },
      { n: MR.model.layers[2], show: 8, title: T("archH2"), sub: T("archHSub"), color: "#5eead4" },
      { n: 3, show: 3, title: T("archOut"), sub: T("archOutSub"), color: null },
    ];
    const xs = [90, 330, 570, 770], top = 26, bottom = 226;
    const pos = layers.map((L, li) => Array.from({ length: L.show }, (_, i) => [xs[li], top + (i + 0.5) * (bottom - top) / L.show]));
    const lines = el("g", {}, svg);
    for (let li = 0; li < 3; li++) {
      pos[li].forEach((a, i) => pos[li + 1].forEach((b, j) => {
        const flow = (i * 7 + j * 3 + li) % 11 === 0;
        el("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: flow ? "#7cc7ff" : "rgba(140,170,255,0.10)",
                     "stroke-width": flow ? 1.4 : 1, class: flow ? "flow" : "" }, lines);
      }));
    }
    layers.forEach((L, li) => {
      pos[li].forEach((p, i) => {
        const fill = L.color || CLASS_COLOR[CLASSES[i]];
        el("circle", { cx: p[0], cy: p[1], r: li === 3 ? 11 : 8, fill, stroke: "#0c1124", "stroke-width": 2 }, svg);
        if (li === 3) txt(svg, p[0] + 20, p[1] + 4, clsLabel(CLASSES[i]), { class: "label-strong", "font-size": 13 });
      });
      if (L.show < L.n) txt(svg, xs[li], bottom + 14, "⋮", { "text-anchor": "middle", "font-size": 14 });
      txt(svg, xs[li], bottom + 40, L.title, { "text-anchor": "middle", class: "label-strong", "font-size": 13 });
      txt(svg, xs[li], bottom + 58, `${L.n} ${L.sub}`, { "text-anchor": "middle", "font-size": 12, fill: "#9aa6c7" });
      if (li === 1 || li === 2) txt(svg, xs[li], bottom + 74, "BatchNorm · GELU · Dropout", { "text-anchor": "middle", "font-size": 10.5, fill: "#6f7b9d" });
    });
  }

  function renderConfusion(cm = MR.test.confusion, box = $("#cm"), title = "") {
    const head = `<div class="hd"></div>` + CLASSES.map(c => `<div class="hd">${dot(CLASS_COLOR[c])}${esc(clsLabel(c))}</div>`).join("");
    let rows = "";
    cm.forEach((row, i) => {
      const sum = row.reduce((a, b) => a + b, 0) || 1;
      rows += `<div class="hd rh">${dot(CLASS_COLOR[CLASSES[i]])}${esc(clsLabel(CLASSES[i]))}</div>`;
      row.forEach((n, j) => {
        const share = n / sum;
        const bgc = `rgba(57,135,229,${(0.07 + 0.78 * share).toFixed(3)})`;
        rows += `<div class="cell${i === j ? " diag" : ""}" data-i="${i}" data-j="${j}" style="background:${bgc};color:${share > 0.45 ? "#fff" : "var(--text)"}">
          <b>${n}</b><span>${(share * 100).toFixed(0)}%</span></div>`;
      });
    });
    box.innerHTML = title + `<div class="cm">${head}${rows}</div><p class="axis-cap">${esc(T("cmTrue"))} · ${esc(T("cmPred"))}</p>`;
    $$(".cell", box).forEach(c => {
      const i = +c.dataset.i, j = +c.dataset.j, n = cm[i][j], sum = cm[i].reduce((a, b) => a + b, 0) || 1;
      bindTip(c, () => T("cmTip", esc(clsLabel(CLASSES[i])), esc(clsLabel(CLASSES[j])), n, (n / sum * 100).toFixed(1)));
    });
  }

  function renderClassTable() {
    const pc = MR.test.perClass;
    const avg = k => pc.reduce((s, r) => s + r[k], 0) / pc.length;
    $("#pcTable").innerHTML = `<thead><tr><th>${esc(T("thClass"))}</th><th class="n">${esc(T("thPrecision"))}</th><th class="n">${esc(T("thRecall"))}</th>
      <th class="n">${esc(T("thF1"))}</th><th class="n">${esc(T("thSupport"))}</th></tr></thead><tbody>`
      + pc.map(r => `<tr><td>${dot(CLASS_COLOR[r.name])} ${esc(clsLabel(r.name))}</td><td class="n">${r.precision.toFixed(3)}</td>
        <td class="n">${r.recall.toFixed(3)}</td><td class="n">${r.f1.toFixed(3)}</td><td class="n">${nf(r.support)}</td></tr>`).join("")
      + `<tr><td><b>macro</b></td><td class="n">${avg("precision").toFixed(3)}</td><td class="n">${avg("recall").toFixed(3)}</td>
        <td class="n"><b>${avg("f1").toFixed(3)}</b></td><td class="n">${nf(pc.reduce((s, r) => s + r.support, 0))}</td></tr></tbody>`;
  }

  function lineChart(svg, legendEl, series, opt) {
    const Hh = 240, Ww = prepSvg(svg, Hh);
    legendEl.innerHTML = series.length > 1
      ? series.map(s => `<span><i class="ln" style="background:${s.color}"></i>${esc(s.name)}</span>`).join("") : "";
    const all = series.flatMap(s => s.pts);
    if (!all.length) return;
    const x0 = Math.min(...all.map(p => p[0])), x1 = Math.max(...all.map(p => p[0]));
    let y0 = Math.min(...all.map(p => p[1])), y1 = Math.max(...all.map(p => p[1]));
    const py = (y1 - y0) * 0.08 || 0.01; y0 -= py; y1 += py;
    const pad = { l: 46, r: series.length > 1 ? 104 : 16, t: 14, b: 34 };
    const X = v => pad.l + (v - x0) / ((x1 - x0) || 1) * (Ww - pad.l - pad.r);
    const Y = v => Hh - pad.b - (v - y0) / (y1 - y0) * (Hh - pad.t - pad.b);
    ticks(y0, y1, 4).forEach(v => {
      el("line", { x1: pad.l, x2: Ww - pad.r, y1: Y(v), y2: Y(v), class: "grid-line" }, svg);
      txt(svg, pad.l - 8, Y(v) + 4, opt.fmt(v), { "text-anchor": "end" });
    });
    ticks(x0, x1, 6).forEach(v => txt(svg, X(v), Hh - pad.b + 18, String(v), { "text-anchor": "middle" }));
    txt(svg, pad.l + (Ww - pad.l - pad.r) / 2, Hh - 2, T("epoch"), { "text-anchor": "middle" });
    if (opt.marker) {
      el("line", { x1: X(opt.marker), x2: X(opt.marker), y1: pad.t, y2: Hh - pad.b, stroke: GOLD, "stroke-width": 1.2, "stroke-dasharray": "4 4" }, svg);
      txt(svg, X(opt.marker) + 6, pad.t + 10, T("bestEpoch"), { fill: GOLD });
    }
    // lines + direct end labels (nudged apart if they collide)
    const ends = [];
    series.forEach(s => {
      el("path", { d: s.pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(""),
                   fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
      const last = s.pts[s.pts.length - 1];
      ends.push({ s, y: Y(last[1]), x: X(last[0]) });
    });
    if (series.length > 1) {
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
      ends.forEach(e => txt(svg, e.x + 8, e.y + 4, e.s.name, { class: "label-strong", "font-size": 11.5 }));
    }
    // hover: crosshair + tooltip
    const cross = el("line", { y1: pad.t, y2: Hh - pad.b, stroke: "rgba(255,255,255,0.35)", "stroke-width": 1, visibility: "hidden" }, svg);
    const dots = series.map(s => el("circle", { r: 4.5, fill: s.color, stroke: "#0c1124", "stroke-width": 2, visibility: "hidden" }, svg));
    const hit = el("rect", { x: pad.l, y: pad.t, width: Ww - pad.l - pad.r, height: Hh - pad.t - pad.b, fill: "transparent" }, svg);
    hit.addEventListener("mousemove", e => {
      const r = svg.getBoundingClientRect();
      const vx = x0 + ((e.clientX - r.left) * (Ww / r.width) - pad.l) / (Ww - pad.l - pad.r) * (x1 - x0);
      const i = clamp(Math.round(vx - x0), 0, series[0].pts.length - 1);
      const ex = series[0].pts[i][0];
      cross.setAttribute("x1", X(ex)); cross.setAttribute("x2", X(ex)); cross.setAttribute("visibility", "visible");
      series.forEach((s, k) => { dots[k].setAttribute("cx", X(s.pts[i][0])); dots[k].setAttribute("cy", Y(s.pts[i][1])); dots[k].setAttribute("visibility", "visible"); });
      showTip(`<b>${esc(T("epoch"))} ${ex}</b>` + series.map(s => `<div class="row">${dot(s.color)}${esc(s.name)}: <b>${opt.fmt(s.pts[i][1])}</b></div>`).join(""), e.clientX, e.clientY);
    });
    hit.addEventListener("mouseleave", () => { hideTip(); cross.setAttribute("visibility", "hidden"); dots.forEach(d => d.setAttribute("visibility", "hidden")); });
  }

  function featDesc(f) {
    const D = FEATURE_DESC[lang] || FEATURE_DESC.en;
    const m = f.match(/^(.*)_(err1|err2)$/);
    if (m) return `${D[m[2]]} ${D[m[1]] || m[1]}`;
    return D[f] || f;
  }
  function renderImportance() {
    const svg = $("#impChart");
    const imp = MR.importance, TOP = 14;
    const li = imp.findIndex(r => r.feature === "koi_light_area");
    const rows = imp.slice(0, TOP).map((r, i) => ({ ...r, rank: i + 1 }));
    const extra = li >= TOP ? { ...imp[li], rank: li + 1 } : null;
    const rowH = 23, labelW = 168;
    const Hh = (rows.length + (extra ? 2 : 0)) * rowH + 10;
    const Ww = prepSvg(svg, Hh);
    const max = Math.max(...imp.map(r => r.drop), 0.001);
    const barX = labelW, barW = Ww - labelW - 56;
    const drawRow = (r, y) => {
      const isLight = r.feature === "koi_light_area";
      txt(svg, labelW - 10, y + 15, r.feature, { "text-anchor": "end", "font-size": 11.5, style: "font-family:var(--mono)", fill: isLight ? GOLD : "#c9d1ea" });
      const w = Math.max(2, Math.max(0, r.drop) / max * barW);
      el("rect", { x: barX, y: y + 5, width: w, height: 14, rx: 3, fill: isLight ? GOLD : BAR }, svg);
      txt(svg, barX + w + 6, y + 16, r.drop.toFixed(3), { "font-size": 11 });
      const hit = el("rect", { x: 0, y, width: Ww, height: rowH, fill: "transparent" }, svg);
      bindTip(hit, () => `<b class="ltr">#${r.rank} ${esc(r.feature)}</b><div>${esc(featDesc(r.feature))}</div><div>${esc(T("f1Drop"))}: <b>${r.drop.toFixed(4)} ± ${r.std.toFixed(4)}</b></div>`);
    };
    rows.forEach((r, i) => drawRow(r, i * rowH));
    if (extra) {
      txt(svg, labelW - 10, rows.length * rowH + 16, "⋯", { "text-anchor": "end" });
      drawRow(extra, (rows.length + 1) * rowH);
    }
    $("#impNote").textContent = T("impLightNote", MR.lightRank, MR.nFeatures);
  }

  function renderAblation() {
    const svg = $("#ablChart");
    const a = MR.ablation;
    const rows = [
      { name: T("ablWith"), runs: a.withLight.macroF1.runs, mean: a.withLight.macroF1.mean, color: GOLD },
      { name: T("ablWithout"), runs: a.withoutLight.macroF1.runs, mean: a.withoutLight.macroF1.mean, color: "#9aa6c7" },
    ];
    $("#ablLegend").innerHTML = rows.map(r => `<span>${dot(r.color)}${esc(r.name)}</span>`).join("")
      + `<span><i class="ln" style="background:#fff"></i>${esc(T("mean"))}</span>`;
    const Hh = 170, Ww = prepSvg(svg, Hh);
    const all = rows.flatMap(r => r.runs);
    const lo = Math.min(...all) - 0.004, hi = Math.max(...all) + 0.004;
    const pad = { l: 16, r: 16, t: 14, b: 34 };
    const X = v => pad.l + (v - lo) / (hi - lo) * (Ww - pad.l - pad.r);
    ticks(lo, hi, 5).forEach(v => {
      el("line", { x1: X(v), x2: X(v), y1: pad.t, y2: Hh - pad.b, class: "grid-line" }, svg);
      txt(svg, X(v), Hh - pad.b + 18, v.toFixed(3), { "text-anchor": "middle" });
    });
    txt(svg, Ww / 2, Hh - 2, "macro F1 (test)", { "text-anchor": "middle" });
    rows.forEach((r, ri) => {
      const y = pad.t + 26 + ri * 52;
      el("line", { x1: pad.l, x2: Ww - pad.r, y1: y, y2: y, stroke: "rgba(255,255,255,0.06)" }, svg);
      el("line", { x1: X(r.mean), x2: X(r.mean), y1: y - 15, y2: y + 15, stroke: "#fff", "stroke-width": 2 }, svg);
      r.runs.forEach((v, i) => {
        const c = el("circle", { cx: X(v), cy: y + (i - 2) * 2.5, r: 6.5, fill: r.color, stroke: "#0c1124", "stroke-width": 2 }, svg);
        bindTip(c, () => `<b>${esc(r.name)}</b><div>${esc(T("seed"))} ${i}: <b>${v.toFixed(4)}</b></div>`);
      });
      txt(svg, X(r.mean) + (X(r.mean) > Ww * 0.7 ? -8 : 8), y - 18, `${T("mean")} ${r.mean.toFixed(4)}`,
          { "text-anchor": X(r.mean) > Ww * 0.7 ? "end" : "start", class: "label-strong", "font-size": 11 });
    });
    $("#ablText").innerHTML = findingHTML();
  }

  /* ================= data description ================= */
  const DS = window.DATASET || null;
  const STATUS_COLOR = { feature: "#5eead4", new: GOLD, target: "#818cf8", id: "#6f7b9d", meta: "#6f7b9d", empty: "#6f7b9d", leak: "#ff6b6b" };
  const GROUPS = ["identity", "label", "transit", "planet", "star"];

  function renderData() {
    if (!DS) return;
    const used = DS.columns.filter(c => c.status === "feature" || c.status === "new").length;
    $("#dataLede").innerHTML = T("dataLede", nf(DS.rows), nf(DS.stars));
    $("#dataTiles").innerHTML = [
      [nf(DS.rows), "dRows", "#e8edff"], [nf(DS.cols), "dCols", "#818cf8"], [nf(DS.stars), "dStars", GOLD],
      [nf(used), "dFeat", "#5eead4"], [DS.missingPct.toFixed(1) + "%", "dMissing", "#9aa6c7"],
    ].map(([v, k, c]) => `<div class="tile" style="--c:${c}"><b>${v}</b><span>${esc(T(k))}</span></div>`).join("");

    const ex = Object.fromEntries(DS.columns.map(c => [c.name, c.example]));
    const showRow = ["kepoi_name", "kepler_name", "koi_disposition", "koi_period", "koi_duration", "koi_depth", "koi_prad", "koi_teq", "koi_steff", "koi_light_area"];
    $("#dataRow").innerHTML = showRow.map(n => `<div><span><code>${esc(n)}</code></span><b class="ltr">${esc(ex[n] == null ? "—" : ex[n])}</b></div>`).join("");

    $("#dataGroups").innerHTML = GROUPS.map(g => {
      const n = DS.columns.filter(c => c.group === g && c.name !== "koi_light_area").length;
      return `<div><b>${esc(T("grp_" + g))}</b><small>${n} ${esc(T("dCols"))}</small><p>${esc(T("grpD_" + g))}</p></div>`;
    }).join("");

    const cr = DS.pdispCross, pcols = ["CANDIDATE", "FALSE POSITIVE"];
    $("#dataCross").innerHTML = `<table class="tbl"><thead><tr><th>koi_disposition ↓ / koi_pdisposition →</th>${pcols.map(c => `<th class="n">${esc(clsLabel(c))}</th>`).join("")}</tr></thead><tbody>`
      + CLASSES.map(r => `<tr><td>${dot(CLASS_COLOR[r])} ${esc(clsLabel(r))}</td>${pcols.map(c => {
          const v = (cr[r] && cr[r][c]) || 0;
          return `<td class="n" style="${v > 1000 ? "color:var(--gold);font-weight:800" : v === 0 ? "color:var(--faint)" : ""}">${nf(v)}</td>`;
        }).join("")}</tr>`).join("") + "</tbody></table>";

    renderDict();
  }

  function renderDict() {
    if (!DS) return;
    const q = ($("#dictSearch").value || "").trim().toLowerCase();
    const rows = DS.columns.filter(c => !q || c.name.toLowerCase().includes(q) || featDesc(c.name).toLowerCase().includes(q)
      || T("grp_" + c.group).toLowerCase().includes(q));
    $("#dictTable").innerHTML = `<thead><tr><th>${esc(T("thCol"))}</th><th>${esc(T("thGroup"))}</th><th>${esc(T("thMeaning"))}</th>
      <th class="n">${esc(T("thMissing"))}</th><th>${esc(T("thUse"))}</th><th class="n">${esc(T("thExample"))}</th></tr></thead><tbody>`
      + rows.map(c => `<tr><td><code>${esc(c.name)}</code></td><td>${esc(T("grp_" + c.group))}</td><td>${esc(featDesc(c.name))}</td>
        <td class="n">${c.missing.toFixed(1)}%<span class="mbar"><span style="width:${c.missing}%"></span></span></td>
        <td><span class="sbadge"><i style="background:${STATUS_COLOR[c.status]}"></i>${esc(T("st_" + c.status))}</span></td>
        <td class="n"><code>${esc(c.example == null ? "—" : c.example)}</code></td></tr>`).join("") + "</tbody>";
  }
  $("#dictSearch").addEventListener("input", renderDict);

  /* ================= splits ================= */
  function renderSplits() {
    renderData();
    const total = PLANETS.length || 1;
    $("#splitCards").innerHTML = SPLITS.map(s => {
      const n = PLANETS.filter(p => p.split === s).length;
      return `<div class="split-card" style="--c:${SPLIT_COLOR[s]}"><h3>${dot(SPLIT_COLOR[s])}${esc(splitLabel(s))}</h3>
        <div class="big">${nf(n)} <small>${(n / total * 100).toFixed(1)}% ${esc(T("ofAll"))}</small></div><p>${esc(T("splitDesc_" + s))}</p></div>`;
    }).join("");
    $("#mixLegend").innerHTML = CLASSES.map(c => `<span>${dot(CLASS_COLOR[c])}${esc(clsLabel(c))}</span>`).join("");
    const textOn = { "FALSE POSITIVE": "#fff", CONFIRMED: "#fff", CANDIDATE: "#1a1205" };
    $("#mixBars").innerHTML = SPLITS.map(s => {
      const items = PLANETS.filter(p => p.split === s), n = items.length || 1;
      const segs = CLASSES.map(c => {
        const k = items.filter(p => p.disposition === c).length, pct = k / n * 100;
        return `<div data-s="${s}" data-c="${c}" data-k="${k}" data-pct="${pct.toFixed(1)}" style="width:${pct}%;background:${CLASS_COLOR[c]};color:${textOn[c]}">${pct > 9 ? pct.toFixed(0) + "%" : ""}</div>`;
      }).join("");
      return `<div class="bar-row"><b>${dot(SPLIT_COLOR[s])}${esc(splitLabel(s))}</b><div class="sbar">${segs}</div></div>`;
    }).join("");
    $$("#mixBars .sbar div").forEach(d => bindTip(d, () => T("barTip", esc(clsLabel(d.dataset.c)), d.dataset.k, d.dataset.pct, esc(splitLabel(d.dataset.s)))));
    $("#rules").innerHTML = ["rule1", "rule2", "rule3", "rule4"].map(r => `<li><span class="ck">✓</span><span>${T(r)}</span></li>`).join("");
  }

  /* ================= code viewer ================= */
  /* Files are grouped by the contributor who built them (window.CONTRIBUTORS, owner set in build_web.py).
     Presenter mode walks through a contributor's talk track, opening the code behind each point. */
  const EXT_COLOR = { py: "#ffd27a", js: "#7cc7ff", css: "#c4a7ff", html: "#ff8fb1", md: "#9be29b" };
  const CREW = window.CONTRIBUTORS || [];
  const crewById = id => CREW.find(c => c.id === id);
  const L = o => (o ? (o[lang] || o.en) : "");
  const initialsOf = name => { const p = name.trim().split(/\s+/); return p[0][0] + (p.length > 1 ? p[p.length - 1][0] : ""); };
  let codeFile = null, codeHit = null, talk = null;
  /* files shown under a group: the ones it owns, plus files a contributor wrote parts of */
  function filesOf(id) {
    const c = crewById(id), extra = (c && c.parts) || [];
    return SRC.files.filter(f => f.owner === id).concat(SRC.files.filter(f => extra.includes(f.path) && f.owner !== id));
  }   // codeHit = { from, to } lines; talk = { c, i }

  function renderCode() {
    if (!SRC.files.length) { $("#codeDesc").textContent = T("noSource"); return; }
    const totalLines = SRC.files.reduce((s, f) => s + f.lines, 0);
    $("#codeStats").innerHTML = `<span class="badge"><b class="num">${SRC.files.length}</b>&nbsp;${esc(T("codeFiles"))}</span>
      <span class="badge"><b class="num">${nf(totalLines)}</b>&nbsp;${esc(T("codeLines"))}</span>
      <span class="badge"><b class="num">${CREW.length}</b>&nbsp;${esc(T("codePeople"))}</span>`;

    $("#codeCrew").innerHTML = CREW.map(c => {
      const files = filesOf(c.id);
      const lines = files.reduce((s, f) => s + f.lines, 0);
      return `<article class="crew-card${c.lead ? " lead" : ""}" style="--c:${c.color}">
        <div class="crew-top"><div class="avatar" aria-hidden="true">${esc(initialsOf(L(c.name)))}</div>
          <div><b>${esc(L(c.full))}</b><span class="role">${esc(L(c.role))}</span></div></div>
        <p>${esc(L(c.summary))}</p>
        <div class="crew-foot"><span class="muted small">${esc(T("crewCount", files.length, nf(lines), c.points.length))}</span>
          <button class="btn sm present" data-c="${c.id}"><svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>${esc(T("present"))}</button></div>
      </article>`;
    }).join("");
    $$("#codeCrew .present").forEach(b => { b.onclick = () => startTalk(b.dataset.c, 0, true); });

    const groups = [...CREW.map(c => c.id), "team", "shared"];
    $("#codeTree").innerHTML = groups.map(g => {
      const files = filesOf(g);
      if (!files.length) return "";
      const c = crewById(g);
      const title = c
        ? `<button class="group-title who" data-c="${c.id}" style="--c:${c.color}" title="${esc(T("present"))}">
             <span class="mini" aria-hidden="true">${esc(initialsOf(L(c.name)))}</span>
             <span><b>${esc(L(c.name))}</b><small>${esc(L(c.role))}</small></span></button>`
        : `<div class="group-title"><i style="background:#9aa6c7"></i>${esc(T("grp_" + g))}</div>`;
      return title + files.map(f => {
        const part = c && f.owner !== c.id;   // a file this person wrote only part of
        return `<button class="file" data-p="${esc(f.path)}"${part ? ` data-c="${c.id}"` : ""}><span class="ext" style="background:${EXT_COLOR[f.lang] || "#9aa6c7"}">${esc(f.lang)}</span>
          <span class="nm">${esc(f.path)}</span>${part ? `<span class="part" title="${esc(T("partTip"))}">${esc(T("part"))}</span>` : `<small>${f.lines}</small>`}</button>`;
      }).join("");
    }).join("");
    $$("#codeTree .file").forEach(b => { b.onclick = () => {
      const c = b.dataset.c && crewById(b.dataset.c);
      if (c) startTalk(c.id, c.points.findIndex(p => p.f === b.dataset.p));
      else { endTalk(); openFile(b.dataset.p); }
    }; });
    $$("#codeTree .who").forEach(b => { b.onclick = () => startTalk(b.dataset.c, 0); });
    $("#copyBtn").innerHTML = `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>${esc(T("copy"))}`;
    $("#dlBtn").innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>${esc(T("download"))}`;
    if (talk) showTalk();
    else { endTalk(); }
    if (!talk) openFile(codeFile || SRC.files[0].path, codeHit && codeHit.from, codeHit && codeHit.to);
    renderCodeResults();
  }
  function openFile(path, from, to) {
    const f = SRC.files.find(x => x.path === path) || SRC.files[0];
    codeFile = f.path;
    codeHit = from ? { from, to: Math.max(from, to || from) } : null;
    $("#codePath").textContent = f.path;
    $("#codeLines").textContent = `${f.lines} ${T("lines")}`;
    const d = FILE_DESC[f.path], c = crewById(f.owner);
    const chip = c ? `<span class="owner-chip" style="--c:${c.color}"><span class="mini" aria-hidden="true">${esc(initialsOf(L(c.name)))}</span>${esc(T("builtBy"))} <b>${esc(L(c.full))}</b> · ${esc(L(c.role))}</span>` : "";
    $("#codeDesc").innerHTML = chip + (d ? `<div>${d[lang] || d.en}</div>` : "");
    $("#codeDesc").hidden = !chip && !d;
    const lines = window.highlightLines(f.content, f.lang);
    const hit = i => codeHit && i + 1 >= codeHit.from && i + 1 <= codeHit.to;
    $("#codeView").innerHTML = lines.map((l, i) => `<span class="ln${hit(i) ? " hit" : ""}${codeHit && i + 1 === codeHit.from ? " first" : ""}" id="L${i + 1}">${l || " "}</span>`).join("");
    const inTalk = talk && talk.c.parts && talk.c.parts.includes(f.path) ? talk.c.id : "";
    $$("#codeTree .file").forEach(b => b.setAttribute("aria-current", String(b.dataset.p === f.path && (b.dataset.c || "") === inTalk)));
    const pre = $("#codeView");
    if (codeHit) {
      const a = $("#L" + codeHit.from), b = $("#L" + codeHit.to);
      if (a && b) {
        const mid = (a.offsetTop + b.offsetTop + b.offsetHeight) / 2;
        pre.scrollTop = Math.max(0, Math.min(a.offsetTop - 24, mid - pre.clientHeight / 2));
      }
    } else pre.scrollTop = 0;
  }

  /* ---- presenter mode ---- */
  function startTalk(id, i, scroll) {
    const c = crewById(id);
    if (!c || !c.points.length) return;
    talk = { c, i: clamp(i, 0, c.points.length - 1) };
    showTalk();
    if (scroll) {
      const sec = $("#view-code"), ide = $("#codeIde");
      sec.scrollTo({ top: sec.scrollTop + ide.getBoundingClientRect().top - sec.getBoundingClientRect().top - 12, behavior: "smooth" });
    }
  }
  function endTalk() {
    talk = null;
    $("#codeTalk").hidden = true;
    $("#codeView").style.removeProperty("--hl");
    $("#codeView").style.removeProperty("max-height");
    if (codeFile) $("#codeDesc").hidden = false;
    $$("#codeCrew .crew-card").forEach(el => el.classList.remove("on"));
  }
  function showTalk() {
    const { c, i } = talk, p = c.points[i];
    const f = SRC.files.find(x => x.path === p.f);
    let from = null;
    if (f) { const k = f.content.split("\n").findIndex(l => l.includes(p.a)); if (k >= 0) from = k + 1; }
    openFile(p.f, from, from ? Math.min(f.lines, from + (p.n || 1) - 1) : null);
    const ci = CREW.indexOf(c), nextC = CREW[ci + 1], last = i === c.points.length - 1;
    const box = $("#codeTalk");
    box.hidden = false;
    box.style.setProperty("--c", c.color);
    $("#codeView").style.setProperty("--hl", c.color);
    box.innerHTML = `<div class="talk-head">
        <span class="mini" aria-hidden="true">${esc(initialsOf(L(c.name)))}</span>
        <div class="who-txt"><b>${esc(L(c.full))}</b><small>${esc(L(c.role))}</small></div>
        <span class="talk-count">${esc(T("pointOf", i + 1, c.points.length))}</span>
        <button class="talk-x" id="talkX" aria-label="${esc(T("endTalk"))}" title="${esc(T("endTalk"))}">✕</button>
      </div>
      <div class="talk-body"><div class="talk-n">${i + 1}</div>
        <div><h4>${esc(L(p.t))}</h4><p>${L(p.d)}</p>
          <span class="talk-src">${esc(p.f)}${from ? `:${from}` : ""}</span></div></div>
      <div class="talk-foot">
        <div class="talk-dots">${c.points.map((q, k) => `<button data-k="${k}" class="${k === i ? "on" : ""}" title="${esc(L(q.t))}" aria-label="${esc(L(q.t))}"></button>`).join("")}</div>
        <div class="talk-nav">
          <button class="btn sm" id="talkPrev" ${i === 0 ? "disabled" : ""}>${esc(T("prev"))}</button>
          ${last && nextC
            ? `<button class="btn sm primary" id="talkNext">${esc(T("nextPresenter", L(nextC.name)))}</button>`
            : `<button class="btn sm primary" id="talkNext" ${last ? "disabled" : ""}>${esc(T("next"))}</button>`}
        </div>
      </div>
      <div class="muted small talk-keys">${esc(T("talkKeys"))}</div>`;
    $("#talkX").onclick = endTalk;
    $("#talkPrev").onclick = () => talkStep(-1);
    $("#talkNext").onclick = () => talkStep(1);
    $$("#codeTalk .talk-dots button").forEach(b => { b.onclick = () => { talk.i = +b.dataset.k; showTalk(); }; });
    $$("#codeCrew .crew-card").forEach((el, k) => el.classList.toggle("on", k === ci));
    $("#codeDesc").hidden = true;
    fitTalk();
  }
  /* keep the talk panel and the highlighted code on one screen */
  function fitTalk() {
    const sec = $("#view-code"), pre = $("#codeView");
    const room = sec.clientHeight - box_h("#codeTalk") - box_h(".viewer-head") - 40;
    pre.style.maxHeight = Math.max(240, room) + "px";
    if (codeHit) {
      const a = $("#L" + codeHit.from), b = $("#L" + codeHit.to);
      if (a && b) pre.scrollTop = Math.max(0, Math.min(a.offsetTop - 24, (a.offsetTop + b.offsetTop + b.offsetHeight - pre.clientHeight) / 2));
    }
  }
  const box_h = sel => { const el = $(sel); return el ? el.offsetHeight : 0; };
  function talkStep(d) {
    if (!talk) return;
    const { c, i } = talk, ci = CREW.indexOf(c);
    if (i + d >= 0 && i + d < c.points.length) { talk.i = i + d; showTalk(); }
    else if (d > 0 && CREW[ci + 1]) startTalk(CREW[ci + 1].id, 0);
    else if (d < 0 && CREW[ci - 1]) startTalk(CREW[ci - 1].id, CREW[ci - 1].points.length - 1);
  }
  document.addEventListener("keydown", e => {
    if (!talk || view !== "code" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const fwd = lang === "ar" ? "ArrowLeft" : "ArrowRight", back = lang === "ar" ? "ArrowRight" : "ArrowLeft";
    if (e.key === fwd || e.key === "PageDown") { e.preventDefault(); talkStep(1); }
    else if (e.key === back || e.key === "PageUp") { e.preventDefault(); talkStep(-1); }
    else if (e.key === "Escape") endTalk();
  });

  function markSnippet(line, q) {
    const lower = line.toLowerCase(), ql = q.toLowerCase();
    let start = Math.max(0, lower.indexOf(ql) - 40);
    const cut = line.slice(start, start + 130), cutLower = cut.toLowerCase();
    let out = "", i = 0, j;
    while ((j = cutLower.indexOf(ql, i)) !== -1) { out += esc(cut.slice(i, j)) + "<mark>" + esc(cut.slice(j, j + q.length)) + "</mark>"; i = j + q.length; }
    return (start > 0 ? "…" : "") + out + esc(cut.slice(i));
  }
  function renderCodeResults() {
    const q = $("#codeSearch").value.trim();
    const box = $("#codeResults");
    if (q.length < 2) { box.hidden = true; box.innerHTML = ""; return; }
    const ql = q.toLowerCase(), res = [];
    SRC.files.forEach(f => f.content.split("\n").forEach((line, i) => { if (line.toLowerCase().includes(ql)) res.push({ f, i, line }); }));
    box.hidden = false;
    box.innerHTML = `<div class="muted small" style="padding:2px 4px">${esc(res.length ? T("matches", res.length) : T("noResults"))}</div>`
      + res.slice(0, 40).map((r, k) => `<button class="result" data-k="${k}"><b>${esc(r.f.path)}:${r.i + 1}</b><span>${markSnippet(r.line.trim(), q)}</span></button>`).join("");
    $$("#codeResults .result").forEach(b => { const r = res[+b.dataset.k]; b.onclick = () => { endTalk(); openFile(r.f.path, r.i + 1); }; });
  }
  $("#codeSearch").addEventListener("input", renderCodeResults);
  $("#copyBtn").addEventListener("click", async () => {
    const f = SRC.files.find(x => x.path === codeFile);
    if (!f) return;
    try { await navigator.clipboard.writeText(f.content); }
    catch (e) {
      const ta = document.createElement("textarea");
      ta.value = f.content; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    const b = $("#copyBtn");
    b.classList.add("copied"); b.lastChild.textContent = T("copiedTxt");
    setTimeout(() => { b.classList.remove("copied"); b.lastChild.textContent = T("copy"); }, 1400);
  });
  $("#dlBtn").addEventListener("click", () => {
    const f = SRC.files.find(x => x.path === codeFile);
    if (!f) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([f.content], { type: "text/plain;charset=utf-8" }));
    a.download = f.path.split("/").pop();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });

  /* ================= presentation mode ================= */
  /* A full-screen deck built from the site's own data and visuals. → / Space next, ← back, Esc exit, F full screen. */
  let stageOn = false, stageIdx = 0, stageSim = null, stageProg = 0;
  const pct = (v, d = 1) => nf(v * 100, d) + "%";
  const stKicker = k => `<span class="st-kicker">${esc(T(k))}</span>`;
  const stTitle = h => `<h1 class="st-h">${h}</h1>`;

  function stageSlides() {
    const t = MR && MR.test, S = [];
    const crewCards = CREW.map(c => `<div class="st-person" style="--c:${c.color}"><span class="mini">${esc(initialsOf(L(c.name)))}</span>
      <div><b>${esc(L(c.full))}</b><small>${esc(L(c.role))}</small></div></div>`).join("");

    S.push({ cls: "st-title", html: `<div class="st-cols st-c55"><div>
        ${stKicker("p_k1")}<h1 class="st-h st-big">${esc(T("brand"))}</h1><p class="st-lede">${esc(T("p_sub1"))}</p>
        <div class="st-people">${crewCards}</div></div>
        <div class="st-canvas"><canvas id="stCanvas"></canvas><span>${esc(T("heroCap"))}</span></div></div>` , live: true });

    S.push({ html: `${stKicker("p_k2")}${stTitle(esc(T("p_h2")))}<div class="st-cols st-c64"><div class="st-rows">
        ${[["#ffd27a", "p_r2a"], ["#5eead4", "p_r2b"], ["#e0679a", "p_r2c"]].map(([c, k], i) => `<div class="st-row" style="--c:${c}">
          <span class="st-num">${i + 1}</span><div><b>${esc(T(k + "t"))}</b><p>${esc(T(k + "d"))}</p></div></div>`).join("")}</div>
        <div class="st-card st-stat"><b class="st-huge" style="color:var(--gold)">${nf(COUNT.total)}</b><span>${esc(T("p_dips"))}</span>
          ${CLASSES.map(c => `<div class="st-mix">${dot(CLASS_COLOR[c])}<b>${nf(COUNT[c])}</b><span>${esc(clsLabel(c))}</span></div>`).join("")}
          <p class="st-accent">${esc(T("p_ask2"))}</p></div></div>` });

    S.push({ html: `${stKicker("p_k3")}${stTitle(esc(T("p_h3")))}<div class="st-cols st-c64">
        <div class="st-canvas st-tall"><canvas id="stCanvas"></canvas><span>${esc(T("heroCap"))}</span></div>
        <div class="st-rows">${[["#5eead4", "p_dep"], ["#818cf8", "p_dur"], ["#ffd27a", "p_area"]].map(([c, k]) =>
          `<div class="st-card st-mini" style="--c:${c}"><b>${esc(T(k + "t"))}</b><p>${esc(T(k + "d"))}</p></div>`).join("")}</div></div>`, live: true });

    if (DS) {
      const tot = COUNT.total;
      S.push({ html: `${stKicker("p_k4")}${stTitle(esc(T("p_h4")))}
        <div class="st-tiles">${[[nf(DS.rows), "p_t4a", "#ffd27a"], [nf(DS.stars), "p_t4b", "#5eead4"], [String(MR ? MR.nFeatures : 37), "p_t4c", "#818cf8"], ["3", "p_t4d", "#e0679a"]]
          .map(([v, k, c]) => `<div class="st-card st-tile" style="--c:${c}"><b>${v}</b><span>${esc(T(k))}</span></div>`).join("")}</div>
        <div class="st-card"><div class="st-bar">${CLASSES.map(c => `<i style="width:${COUNT[c] / tot * 100}%;background:${CLASS_COLOR[c]}">${Math.round(COUNT[c] / tot * 100)}%</i>`).join("")}</div>
          <div class="st-legend">${CLASSES.map(c => `<span>${dot(CLASS_COLOR[c])}${esc(clsLabel(c))}</span>`).join("")}</div>
          <p class="st-accent">${esc(T("p_split4"))}</p></div>` });
    }

    S.push({ html: `${stKicker("p_k5")}${stTitle(esc(T("p_h5")))}<div class="st-steps">${CREW.map((c, i) =>
        `<div class="st-card st-step" style="--c:${c.color}"><span class="st-num">${i + 1}</span><b>${esc(L(c.role))}</b>
          <span class="st-who">${esc(L(c.full))}</span><p>${esc(L(c.summary))}</p></div>`).join("")}</div>` });

    if (MR) {
      const pr = PRED["K00752.01"];
      S.push({ html: `${stKicker("p_k6")}${stTitle(esc(T("p_h6")))}<div class="st-cols st-c73">
        <div class="st-card"><svg class="arch" id="stArch" viewBox="48 18 836 292" role="img"></svg></div>
        <div class="st-rows">${pr ? `<div class="st-card"><b class="st-sub">${esc(T("p_ex6"))}</b>
          ${[1, 2, 0].map(j => `<div class="st-prob"><span>${esc(clsLabel(CLASSES[j]))}</span><div class="track"><i style="width:${pr[j] * 100}%;background:${CLASS_COLOR[CLASSES[j]]}"></i></div>
            <b style="color:${CLASS_COLOR[CLASSES[j]]}">${pr[j] < 0.01 ? "<1%" : Math.round(pr[j] * 100) + "%"}</b></div>`).join("")}</div>` : ""}
          <ul class="st-list"><li>${esc(T("p_b6a"))}</li><li>${esc(T("p_b6b"))}</li><li>${esc(T("p_b6c"))}</li></ul></div></div>`,
        after: el => renderArch($("#stArch", el)) });

      S.push({ html: `${stKicker("p_k7")}${stTitle(esc(T("p_h7", nf(t.confusion.flat().reduce((a, b) => a + b, 0)))))}
        <div class="st-steps st-3">${[[pct(t.accuracy), "mAcc", "p_d7a", "#5eead4"], [t.macroF1.toFixed(3), "mF1", "p_d7b", "#ffd27a"], [t.aucOvr.toFixed(3), "mAuc", "p_d7c", "#818cf8"]]
          .map(([v, k, d, c]) => `<div class="st-card st-kpi" style="--c:${c}"><b>${v}</b><strong>${esc(T(k))}</strong><p>${esc(T(d))}</p></div>`).join("")}</div>
        <div class="st-card st-callout"><b>${esc(T("p_q7"))}</b> ${esc(T("p_a7"))}</div>` });

      const f1 = t.perClass.map(r => r.f1);
      S.push({ html: `${stKicker("p_k8")}${stTitle(esc(T("p_h8", t.macroF1.toFixed(3))))}<div class="st-cols st-c55"><div class="st-rows">
          <div class="st-row" style="--c:#5eead4"><span class="st-num">1</span><div><b>${esc(T("p_8at"))}</b><p>${esc(T("p_8ad"))}</p></div></div>
          <div class="st-row" style="--c:#ffd27a"><span class="st-num">2</span><div><b>${esc(T("p_8bt"))}</b><p>${esc(T("p_8bd"))}</p></div></div>
          <div class="st-card st-eq">( ${f1.map((v, i) => `<span style="background:${CLASS_COLOR[CLASSES[i]]}">${v.toFixed(3)}</span>`).join(" + ")} ) ÷ 3 = <b>${t.macroF1.toFixed(3)}</b></div></div>
        <div class="st-card st-bars">${f1.map((v, i) => `<div class="st-vbar"><b>${v.toFixed(2)}</b><i style="height:${v * 100}%;background:${CLASS_COLOR[CLASSES[i]]}"></i><span>${esc(clsLabel(CLASSES[i]))}</span></div>`).join("")}</div></div>` });

      if (ACC) {
        S.push({ html: `${stKicker("p_k9")}${stTitle(esc(T("p_h9")))}<div class="st-cols st-c55">
          <div class="st-card" id="stCm"></div>
          <div class="st-rows">${[[pct(ACC.errors.candidate / ACC.errors.total, 0), T("p_9a", ACC.errors.candidate, ACC.errors.total), "#e0a030"],
            [pct(ACC.binary.acc), T("p_9b", ACC.binary.auc.toFixed(2)), "#5eead4"],
            [`${Math.round(ACC.snr[0].acc * 100)}% → ${Math.round(ACC.snr[ACC.snr.length - 1].acc * 100)}%`, T("p_9c"), "#818cf8"]]
            .map(([v, d, c]) => `<div class="st-card st-mini st-kv" style="--c:${c}"><b>${v}</b><p>${esc(d)}</p></div>`).join("")}</div></div>`,
          after: el => renderConfusion(t.confusion, $("#stCm", el)) });
      }
    }

    if (CNN) {
      const M = CNN.models, tops = topModels("macroF1"), badge = esc(T(tops.length > 1 ? "p_tie" : "p_best"));
      S.push({ html: `${stKicker("p_k10")}${stTitle(esc(T("p_h10")))}<div class="st-steps st-3">${MODELS.map(m =>
          `<div class="st-card st-kpi${tops.includes(m) ? " st-best" : ""}" style="--c:${MODEL_COLOR[m]}">${tops.includes(m) ? `<em>${badge}</em>` : ""}
            <strong>${esc(T("mdl_" + m))}</strong><b>${M[m].mean.macroF1.toFixed(3)}</b><span class="st-cap">macro F1</span>
            <p>${esc(T("mAcc"))} <b>${pct(M[m].mean.accuracy)}</b> · ${esc(T("cnnBin"))} <b>${pct(M[m].mean.binaryAcc)}</b></p></div>`).join("")}</div>
        <div class="st-card st-callout">${cnnFindingHTML()}
          <span class="st-cap"> ${esc(T("p_cov10", nf(CNN.coverage.starsWithViews), nf(CNN.coverage.splits.test.signals)))}</span></div>` });
    }

    if (MR) {
      const a = MR.ablation.f1Diff;
      S.push({ html: `${stKicker("p_k11")}${stTitle(esc(T("p_h11")))}<div class="st-cols st-c55">
        <div class="st-card"><b class="st-sub">${esc(T("p_11at"))}</b><p class="st-p">${esc(T("p_11ad", (a.mean >= 0 ? "+" : "") + a.mean.toFixed(4), a.std.toFixed(4), MR.lightRank, MR.nFeatures))}</p></div>
        <div class="st-card"><b class="st-sub">${esc(T("p_11bt"))}</b>
          <div class="st-prob st-wide"><span>${esc(T("p_11short"))}</span><div class="track"><i style="width:100%;background:#a3aecf"></i></div><b>1,821</b></div>
          <div class="st-prob st-wide"><span>${esc(T("p_11real"))}</span><div class="track"><i style="width:${1672 / 1821 * 100}%;background:var(--gold)"></i></div><b style="color:var(--gold)">1,672</b></div>
          <p class="st-p">${esc(T("p_11bd"))}</p></div></div>
        <div class="st-card st-callout"><b>${esc(T("p_next"))}</b> ${esc(T(CNN ? "p_next_cnn" : "p_next_plan"))}</div>` });
    }

    S.push({ cls: "st-title", html: `<div class="st-cols st-c55"><div>${stKicker("brand")}<h1 class="st-h st-big">${esc(T("p_thanks"))}</h1>
        <p class="st-lede">${esc(T("p_questions"))}</p><div class="st-people">${crewCards}</div></div>
        <div class="st-rows">${["p_tk1", "p_tk2", "p_tk3"].map((k, i) => `<div class="st-card st-mini" style="--c:${["#5eead4", "#e0a030", "#ffd27a"][i]}"><b>${esc(T(k, MR ? pct(MR.test.accuracy) : "", ACC ? pct(ACC.binary.acc) : ""))}</b></div>`).join("")}</div></div>` });
    return S;
  }

  function stageShow() {
    const slides = stageSlides();
    stageIdx = clamp(stageIdx, 0, slides.length - 1);
    const s = slides[stageIdx], box = $("#stageSlide");
    box.className = "deck-slide " + (s.cls || "");
    box.innerHTML = `<div class="st-wrap">${s.html}</div>`;
    box.scrollTop = 0;
    if (s.after) s.after(box);
    if (s.live && !stageSim) stageSim = buildSim(pickShowcase(1));
    stageProg = 0;
    $("#stCount").textContent = `${stageIdx + 1} / ${slides.length}`;
    $("#stProg").style.width = ((stageIdx + 1) / slides.length * 100) + "%";
    $("#stPrev").disabled = stageIdx === 0;
    $("#stNext").disabled = stageIdx === slides.length - 1;
  }
  function stageOpen() {
    stageOn = true;
    $("#stage").hidden = false;
    document.body.classList.add("presenting");
    hideTip();
    stageShow();
    $("#stNext").focus();
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  }
  function stageClose() {
    stageOn = false;
    $("#stage").hidden = true;
    document.body.classList.remove("presenting");
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }
  function stageStep(d) { stageIdx += d; stageShow(); }
  function drawStage(dt) {
    const cv = $("#stCanvas");
    if (!cv || !stageSim) return;
    const c = fitCanvas(cv);
    if (!c) return;
    stageProg += dt / 6000;
    if (stageProg > 1.15) stageProg = 0;
    const idx = Math.round(clamp(stageProg, 0, 1) * stageSim.N);
    c.g.clearRect(0, 0, c.w, c.h);
    drawStarScene(c.g, 0, 0, c.w, c.h * 0.66, stageSim, stageSim.ts[idx]);
    drawCurve(c.g, 0, c.h * 0.62, c.w, c.h * 0.32, stageSim, idx, true);
  }
  $("#presentBtn").addEventListener("click", stageOpen);
  $("#stExit").addEventListener("click", stageClose);
  $("#stPrev").addEventListener("click", () => stageStep(-1));
  $("#stNext").addEventListener("click", () => stageStep(1));
  $("#stFull").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && stageOn) stageShow(); });
  document.addEventListener("keydown", e => {
    if (!stageOn || e.altKey || e.ctrlKey || e.metaKey) return;
    const fwd = isRTL() ? "ArrowLeft" : "ArrowRight", back = isRTL() ? "ArrowRight" : "ArrowLeft";
    if ([fwd, "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); if (!$("#stNext").disabled) stageStep(1); }
    else if ([back, "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); if (!$("#stPrev").disabled) stageStep(-1); }
    else if (e.key === "Home") { stageIdx = 0; stageShow(); }
    else if (e.key === "End") { stageIdx = 99; stageShow(); }
    else if (e.key === "Escape") stageClose();
    else if (e.key === "f" || e.key === "F") $("#stFull").click();
  }, true);

  /* ================= main loop ================= */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(64, now - last);
    last = now;
    drawBg(now, dt);
    if (stageOn) drawStage(dt);
    else if (view === "explorer") drawOrbits(dt);
    else if (view === "home") drawHero(dt);
    else if (view === "light") drawLight(dt);
    requestAnimationFrame(frame);
  }

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    resizeBg();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (["light", "model"].includes(view)) render(view); }, 150);
  });

  applyStatic();
  resizeBg();
  go(location.hash.slice(1) || "home");
  requestAnimationFrame(frame);
})();
