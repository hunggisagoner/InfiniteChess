/* ======================= POSITION EDITOR (Set up position) =======================
   Build any position on the endless board, then play it against the engine, on one device,
   or invite a friend to a room that starts from that exact position.
   Positions travel as a plain string: normal FEN when everything fits on 8x8,
   otherwise "IC1 <turn> <castling> K4,0 q-3,12 ..." (piece letter + x,y).
   Needs script.js / engine.js globals (Pos, VR, gen, inCheck, hs, ...). */
const ED_VRS = [["std", "Standard"], ["koth", "King of the Hill"], ["chk3", "Three-check"], ["atomic", "Atomic"], ["anti", "Antichess"]];
const ED_MAX = 200, ED_LET = "pnbrqkPNBRQK";
let ED = null, edp = null, edpd = null, edpin = null;
const edptr = new Map();

/* ---------- position codes ---------- */
function parseCode(str) {
  str = String(str || "").trim();
  if (!str) return { err: "Nothing to load — paste a FEN or a position code." };
  if (str.length > 12000) return { err: "That code is too long." };
  const tk = str.split(/\s+/), pcs = [], seen = new Set();
  let turn = "w", cr = null, ep = null, hm = 0;
  const add = (ch, x, y) => {
    const k = x + "," + y;
    if (seen.has(k)) return "Two pieces on the same square.";
    if (pcs.length >= ED_MAX) return "Too many pieces (max " + ED_MAX + ").";
    seen.add(k);
    pcs.push({ c: ch === ch.toUpperCase() ? "w" : "b", t: ch.toLowerCase(), x, y });
    return null;
  };
  if (/^ic1$/i.test(tk[0])) {
    turn = tk[1];
    cr = tk[2];
    if (turn !== "w" && turn !== "b") return { err: "Bad position code (side to move)." };
    if (!/^(-|[KQkq]{1,4})$/.test(cr || "")) return { err: "Bad position code (castling)." };
    for (const t of tk.slice(3)) {
      const m = /^([pnbrqkPNBRQK])(-?\d{1,6}),(-?\d{1,6})$/.exec(t);
      if (!m) return { err: "Bad piece in position code: " + t.slice(0, 12) };
      const e = add(m[1], +m[2], +m[3]);
      if (e) return { err: e };
    }
    return { pcs, turn, cr: cr === "-" ? "" : cr, ep: null, hm: 0 };
  }
  const rows = tk[0].split("/");
  if (rows.length !== 8) return { err: "A FEN needs 8 ranks separated by “/”." };
  for (let i = 0; i < 8; i++) {
    let x = 0;
    for (const ch of rows[i]) {
      if (ch >= "1" && ch <= "8") x += +ch;
      else if (ED_LET.includes(ch)) {
        if (x > 7) return { err: "A FEN rank has more than 8 squares." };
        const e = add(ch, x++, 7 - i);
        if (e) return { err: e };
      } else return { err: "Unknown character in FEN: " + ch };
    }
    if (x !== 8) return { err: "Every FEN rank must add up to 8 squares." };
  }
  if (tk[1] !== void 0) {
    if (tk[1] !== "w" && tk[1] !== "b") return { err: "The side to move must be w or b." };
    turn = tk[1];
  }
  if (tk[2] !== void 0) {
    if (!/^(-|[KQkq]{1,4})$/.test(tk[2])) return { err: "Bad castling field in the FEN." };
    cr = tk[2] === "-" ? "" : tk[2];
  }
  if (tk[3] && tk[3] !== "-") {
    const m = /^([a-h])([36])$/.exec(tk[3]);
    if (m) ep = { x: "abcdefgh".indexOf(m[1]), y: +m[2] - 1 };
  }
  hm = Math.max(0, Math.min(99, parseInt(tk[4]) || 0));
  return { pcs, turn, cr, ep, hm };
}
/* castling rights that are possible from the piece placement (geo) or from the "moved" flags of a live game */
function crOf(P0, geo) {
  const at = (x, y, c, t) => {
    const q = P0.get(x, y);
    return !!q && q.c === c && q.t === t && (geo || !q.moved);
  };
  let r = "";
  if (at(4, 0, "w", "k")) {
    if (at(7, 0, "w", "r")) r += "K";
    if (at(0, 0, "w", "r")) r += "Q";
  }
  if (at(4, 7, "b", "k")) {
    if (at(7, 7, "b", "r")) r += "k";
    if (at(0, 7, "b", "r")) r += "q";
  }
  return r;
}
function buildPos(r) {
  const P0 = new Pos();
  for (const q of r.pcs) {
    const p = { t: q.t, c: q.c, x: q.x, y: q.y, moved: true };
    if (p.t === "p") p.moved = p.c === "w" ? p.y !== 1 : p.y !== 6;       // pawns on their home rank may still step two
    P0.put(p);
    if (p.t === "k" && !P0.k[p.c]) P0.k[p.c] = p;
  }
  const want = r.cr === null ? crOf(P0, true) : r.cr;                     // no castling field: assume rights where the pieces still stand
  for (const [c, y] of [["w", 0], ["b", 7]]) {
    const k = P0.get(4, y), a = P0.get(7, y), b = P0.get(0, y);
    if (!k || k.t !== "k" || k.c !== c) continue;
    let any = false;
    if (a && a.t === "r" && a.c === c && want.includes(c === "w" ? "K" : "k")) {
      a.moved = false;
      any = true;
    }
    if (b && b.t === "r" && b.c === c && want.includes(c === "w" ? "Q" : "q")) {
      b.moved = false;
      any = true;
    }
    if (any) k.moved = false;
  }
  P0.turn = r.turn;
  P0.hm = r.hm || 0;
  if (r.ep) {
    const d = r.turn === "w" ? -1 : 1, pw = P0.get(r.ep.x, r.ep.y + d);
    if (pw && pw.t === "p" && pw.c === opp(r.turn) && !P0.get(r.ep.x, r.ep.y)) P0.ep = { x: r.ep.x, y: r.ep.y };
  }
  return P0;
}
function codeOf(P0, turn, cr) {
  const all = [...P0.m.values()], L = (p) => p.c === "w" ? p.t.toUpperCase() : p.t;
  if (all.every((p) => p.x >= 0 && p.x < 8 && p.y >= 0 && p.y < 8)) {
    const rows = [];
    for (let y = 7; y >= 0; y--) {
      let s = "", e = 0;
      for (let x = 0; x < 8; x++) {
        const p = P0.get(x, y);
        if (!p) e++;
        else {
          if (e) s += e;
          e = 0;
          s += L(p);
        }
      }
      rows.push(s + (e || ""));
    }
    return `${rows.join("/")} ${turn} ${cr || "-"} ${P0.ep ? "abcdefgh"[P0.ep.x] + (P0.ep.y + 1) : "-"} ${P0.hm || 0} 1`;
  }
  all.sort((a, b) => a.y - b.y || a.x - b.x);
  return `IC1 ${turn} ${cr || "-"} ` + all.map((p) => L(p) + p.x + "," + p.y).join(" ");
}
/* is this position fit to play? returns an error text or null */
function posCheck(P0, vr) {
  if (!CUSTOM_VR.includes(vr)) return "That variant can't start from a custom position.";
  const n = P0.m.size;
  if (n < 2) return "Add at least two pieces.";
  if (n > ED_MAX) return "Too many pieces (max " + ED_MAX + ").";
  const sv = VR;
  VR = vr;
  try {
    const cnt = { w: 0, b: 0 }, kc = { w: 0, b: 0 };
    for (const p of P0.m.values()) {
      cnt[p.c]++;
      if (p.t === "k") kc[p.c]++;
    }
    if (vr === "anti") {
      if (!cnt.w || !cnt.b) return "Both sides need at least one piece.";
    } else {
      for (const c of "wb") if (kc[c] !== 1) return `${nm(c)} needs exactly one king.`;
      if (inCheck(P0, opp(P0.turn))) return `${nm(opp(P0.turn))}'s king is in check but it's ${nm(P0.turn)}'s move — flip the side to move or fix the position.`;
      if (vr === "koth" && (inHill(P0.k.w) || inHill(P0.k.b))) return "A king is already on the hill.";
    }
    if (!gen(P0, P0.turn, 3).length) return `${nm(P0.turn)} has no legal moves here — the game would already be over.`;
    return null;
  } finally {
    VR = sv;
  }
}
function loadPos(code, vr) {
  const r = parseCode(code);
  if (r.err) return r;
  const P0 = buildPos(r), e = posCheck(P0, vr);
  return e ? { err: e } : { P: P0, code: String(code).trim() };
}

/* ---------- editor state ---------- */
const edEl = () => document.getElementById("ed");
function edNew() {
  return { P: new Pos(), turn: "w", cr: { K: true, Q: true, k: true, q: true }, vr: "std", tool: "hand", init: false, back: "main", saveV: null, saveFlip: false };
}
function edCopy(src) {
  ED.P = new Pos();
  for (const q of src.m.values()) ED.P.put({ t: q.t, c: q.c, x: q.x, y: q.y, moved: true });
}
function edReset() {
  edCopy(setup("std"));
  ED.turn = "w";
  ED.cr = { K: true, Q: true, k: true, q: true };
}
function edApply(r, vr) {
  const b = buildPos(r), c = crOf(b);
  edCopy(b);
  ED.turn = r.turn;
  ED.cr = { K: c.includes("K"), Q: c.includes("Q"), k: c.includes("k"), q: c.includes("q") };
  if (vr && CUSTOM_VR.includes(vr)) ED.vr = vr;
}
function edCode() {
  const geo = crOf(ED.P, true), want = (ED.cr.K ? "K" : "") + (ED.cr.Q ? "Q" : "") + (ED.cr.k ? "k" : "") + (ED.cr.q ? "q" : "");
  return codeOf(ED.P, ED.turn, [...geo].filter((ch) => want.includes(ch)).join(""));
}
function edSummary() {
  const r = parseCode(hs.edcode);
  return r.err ? "" : `${r.turn === "w" ? "White" : "Black"} to move · ${r.pcs.length} pieces · ${VN[hs.edvr] || "Standard"}`;
}
function edCenter() {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const q of ED.P.m.values()) {
    x0 = Math.min(x0, q.x);
    x1 = Math.max(x1, q.x);
    y0 = Math.min(y0, q.y);
    y1 = Math.max(y1, q.y);
  }
  if (x0 > x1) [x0, x1, y0, y1] = [0, 7, 0, 7];
  x0 = Math.min(x0, 0);
  y0 = Math.min(y0, 0);
  x1 = Math.max(x1, 7);
  y1 = Math.max(y1, 7);
  const top = edEl().querySelector("#edtop").getBoundingClientRect().bottom + 8, bot = edEl().querySelector("#edpal").getBoundingClientRect().top - 8;
  Vw.s = Math.max(14, Math.min(Vw.s, (W - 16) / (x1 - x0 + 1), Math.max(120, bot - top) / (y1 - y0 + 1)));
  const cy = (y0 + y1 + 1) / 2;
  Vw.cx = (x0 + x1 + 1) / 2;
  Vw.cy = cy - (H_ / 2 - (top + bot) / 2) / Vw.s;               // centre the board between the two panels
}

/* ---------- UI ---------- */
const edSvg = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
function edBuild() {
  if (edEl()) return;
  const pp = (c) => [..."kqrbnp"].map((t) => `<button class=pp data-c=${c} data-t=${t} aria-label="${c === "w" ? "White" : "Black"} ${PN[t]}">${pc(c, t)}</button>`).join("");
  document.body.insertAdjacentHTML("beforeend", `<div id=ed hidden>
  <div id=edtop class=gl>
    <button class=eb data-ed=exit aria-label="Exit editor">${edSvg("M6 6l12 12M18 6L6 18")}</button>
    <button class="eb turn" data-ed=turn aria-label="Side to move"><i class=edtn></i><span></span></button>
    <button class=eb data-ed=flip aria-label="Flip board">${edSvg("M7 4v14m0 0l-3-3m3 3l3-3M17 20V6m0 0l-3 3m3-3l3 3")}</button>
    <button class=eb data-ed=clear aria-label="Clear board">${edSvg("M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3")}<span>Clear</span></button>
    <button class=eb data-ed=reset aria-label="Starting position">${edSvg("M4 4v6h6M20 20v-6h-6M20 10a8 8 0 00-14-3M4 14a8 8 0 0014 3")}<span>Start</span></button>
    <button class=eb data-ed=opts aria-label="Position options">${edSvg("M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0")}<span>Options</span></button>
    <button class="eb go2" data-ed=play>Play ${edSvg("M8 5l11 7-11 7z")}</button>
  </div>
  <div id=edpal class=gl>
    <div class=pgrid>${pp("w")}<button class="tl hand" data-ed=hand aria-label="Move pieces">${edSvg("M9 11V5a1.5 1.5 0 013 0v5M12 10V4a1.5 1.5 0 013 0v7M15 11V6a1.5 1.5 0 013 0v8c0 4-2 7-6 7-3 0-4-1-6-4l-2-3a1.5 1.5 0 012-2l2 2V8a1.5 1.5 0 013 0")}</button>${pp("b")}<button class="tl del" data-ed=del aria-label="Eraser">${edSvg("M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3")}</button></div>
    <p class=edh>Drag a piece onto the board, or tap one and then tap squares. Tap a placed piece again to remove it, right-click to delete.</p>
  </div>
</div>`);
  edEl().addEventListener("click", (e) => {
    const b = e.target.closest("[data-ed]");
    if (!b) return;
    const a = b.dataset.ed;
    if (a === "exit") edClose();
    else if (a === "turn") {
      ED.turn = opp(ED.turn);
      edUI();
    } else if (a === "flip") {
      flip = !flip;
      req();
    } else if (a === "clear") {
      ED.P = new Pos();
      edUI();
      req();
    } else if (a === "reset") {
      edReset();
      edCenter();
      edUI();
      req();
    } else if (a === "opts") edOptions();
    else if (a === "play") edPlay();
    else if (a === "hand" || a === "del") {
      ED.tool = a;
      edUI();
    }
  });
  edEl().addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".pp");
    if (b && e.button !== 2) edPalDown(e, b.dataset.c, b.dataset.t);
  });
}
function edUI() {
  const e = edEl();
  if (!e || !ED) return;
  e.querySelector(".turn span").textContent = (ED.turn === "w" ? "White" : "Black") + " to move";
  e.querySelector(".edtn").style.background = ED.turn === "w" ? "#fff" : "#222";
  e.querySelectorAll(".pp").forEach((b) => b.classList.toggle("on", !!ED.tool && ED.tool.c === b.dataset.c && ED.tool.t === b.dataset.t));
  e.querySelector(".hand").classList.toggle("on", ED.tool === "hand");
  e.querySelector(".del").classList.toggle("on", ED.tool === "del");
  e.querySelector(".edh").style.visibility = ED.P.m.size > 3 ? "hidden" : "visible";
}
function edOpen(code, vr, fromGame) {
  edBuild();
  closeHome(false);
  drawer(false);
  closeDlg();
  if (!ED) ED = edNew();
  if (code) {
    const r = parseCode(code);
    if (r.err) {
      toast(r.err);
      if (!ED.init) edReset();
    } else edApply(r, vr);
  } else if (!ED.init) edReset();
  ED.init = true;
  if (!EDm) {
    ED.saveV = { cx: Vw.cx, cy: Vw.cy, s: Vw.s };
    ED.saveFlip = flip;
    ED.back = fromGame ? "game" : "main";
  }
  EDm = true;
  flip = false;
  edp = edpd = edpin = null;
  edptr.clear();
  document.body.classList.add("editing");
  edEl().hidden = false;
  edUI();
  fit();
  edCenter();
  req();
}
function edHide() {
  EDm = false;
  edp = edpd = edpin = null;
  edptr.clear();
  document.body.classList.remove("editing");
  const e = edEl();
  if (e) e.hidden = true;
  req();
}
function edClose() {
  const back = ED.back;
  edHide();
  Object.assign(Vw, ED.saveV);
  flip = ED.saveFlip;
  if (back === "game") {
    if (clk) clk.last = performance.now();
    req();
  } else openHome("main");
}
function editHere() {
  if (F4mode || !P) return;
  if (!(CUSTOM_VR.includes(VR) || VR === "tq")) return toast("This variant can't be edited");
  drawer(false);
  edOpen(codeOf(P, P.turn, crOf(P)), VR === "tq" ? "std" : VR, true);
}
function edPlay() {
  const code = edCode(), r = loadPos(code, ED.vr);
  if (r.err) return toast(r.err);
  hs.edcode = code;
  hs.edvr = ED.vr;
  hs.fromEd = false;
  try {
    sessionStorage.setItem("icep", JSON.stringify({ code, vr: ED.vr }));
  } catch (e) {}
  openHome("edplay");
}
function edLaunch(kind) {
  const tc = tcSec();
  if (tc === null) return;
  const base = { pos: hs.edcode, vr: hs.edvr, tc, inc: +hs.inc || 0 };
  if (kind === "bot") startGame({ mode: "bot", color: hs.color, lv: hs.lv, ...base });
  else if (kind === "hum") startGame({ mode: "2p", color: "w", ...base });
  else {
    const id = who();
    if (!id) return;
    hs.fromEd = true;
    lan = { color: hs.color === "r" ? Math.random() < 0.5 ? "w" : "b" : hs.color, tc, inc: base.inc, pos: base.pos, host: true, vr: base.vr, lay: 0 };
    lanClose();
    wsConnect((w) => w ? w.send(JSON.stringify({ t: "create", vis: hs.vis, ...id, tc, cust: 1 })) : lanFail());
  }
}

/* ---------- options dialog: variant, castling, position code ---------- */
function edOptions() {
  const geo = crOf(ED.P, true), tgl = (k, l) => `<div class=row><span>${l}</span><label class=tg><input type=checkbox data-edcr=${k} ${ED.cr[k] && geo.includes(k) ? "checked" : ""} ${geo.includes(k) ? "" : "disabled"}><i></i></label></div>`;
  dlg(`<h2>Position options</h2>
  <div class=lb>Variant</div><div class="sg edv">${ED_VRS.map(([v, l]) => `<button data-edv=${v} class="${ED.vr === v ? "on" : ""}">${l}</button>`).join("")}</div>
  <div class=lb>Castling rights</div>${tgl("K", "White O-O")}${tgl("Q", "White O-O-O")}${tgl("k", "Black O-O")}${tgl("q", "Black O-O-O")}
  <p class=edn>A right is only available while the king and that rook are on their starting squares.</p>
  <div class=lb>Position code (FEN)</div><textarea id=edcode class=edta rows=3 spellcheck=false autocomplete=off autocapitalize=off>${edCode()}</textarea>
  <div class=sg><button data-edc=copy>Copy code</button><button data-edc=link>Copy link</button><button data-edc=load>Load code</button></div>
  <div class=sg><button class=pb data-a=x>Done</button></div>`);
}
function edCopyText(t, msg) {
  const fb = () => {
    const ta = document.getElementById("edcode");
    if (ta) {
      ta.focus();
      ta.select();
    }
    toast("Press Ctrl/Cmd+C to copy");
  };
  try {
    navigator.clipboard.writeText(t).then(() => toast(msg), fb);
  } catch (e) {
    fb();
  }
}
document.getElementById("box").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !ED) return;
  const d = b.dataset;
  if (d.edv) {
    ED.vr = d.edv;
    b.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  } else if (d.edc === "copy") edCopyText(edCode(), "Code copied");
  else if (d.edc === "link") edCopyText(location.origin + "/?pos=" + encodeURIComponent(edCode()) + (ED.vr !== "std" ? "&vr=" + ED.vr : ""), "Link copied");
  else if (d.edc === "load") {
    const r = parseCode((document.getElementById("edcode") || {}).value);
    if (r.err) return toast(r.err);
    edApply(r);
    closeDlg();
    edCenter();
    edUI();
    req();
    toast("Position loaded");
  }
});
document.getElementById("box").addEventListener("change", (e) => {
  const k = e.target.dataset && e.target.dataset.edcr;
  if (k && ED) ED.cr[k] = e.target.checked;
});

/* ---------- placing pieces ---------- */
function edPut(c, t, x, y, from) {
  const P0 = ED.P, ex = P0.get(x, y);
  if (from) P0.del(from);
  if (ex && !from && ex.c === c && ex.t === t) {                    // same piece again: remove it
    P0.del(ex);
    play("move-self");
    return;
  }
  if (ex && ex !== from) P0.del(ex);
  if (t === "k" && ED.vr !== "anti") for (const q of [...P0.m.values()]) if (q.c === c && q.t === "k" && q !== from) P0.del(q);
  if (!from && P0.m.size >= ED_MAX) return toast("Too many pieces (max " + ED_MAX + ")");
  const p = from || { t, c, x, y, moved: true };
  p.x = x;
  p.y = y;
  P0.put(p);
  play("move-self");
}
function edTap(x, y) {
  const ex = ED.P.get(x, y);
  if (ED.tool === "del") {
    if (ex) {
      ED.P.del(ex);
      play("move-self");
    }
  } else if (ED.tool && ED.tool.t) edPut(ED.tool.c, ED.tool.t, x, y, null);
}
function edPalDown(e, c, t) {
  e.preventDefault();
  ED.tool = { c, t };
  edUI();
  const d = edpd = { c, t, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: 0 };
  const mv = (ev) => {
    d.x = ev.clientX;
    d.y = ev.clientY;
    d.moved = Math.max(d.moved, Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy));
    req();
  }, end = (ev) => {
    removeEventListener("pointermove", mv);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    edpd = null;
    if (d.moved > 10 && ev.type === "pointerup") {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (el && el.id === "cv") {
        const [wx, wy] = s2w(ev.clientX, ev.clientY);
        edPut(c, t, Math.floor(wx), Math.floor(wy), null);
        edUI();
      }
    }
    req();
  };
  addEventListener("pointermove", mv);
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}
function edDown(e) {
  drawer(false);
  const [wx, wy] = s2w(e.clientX, e.clientY), x = Math.floor(wx), y = Math.floor(wy), p = ED.P.get(x, y);
  if (e.button === 2) {                                             // right click deletes
    if (p) {
      ED.P.del(p);
      edUI();
      req();
    }
    return;
  }
  cv.setPointerCapture(e.pointerId);
  edptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (edptr.size === 2) {
    edp = null;
    const [a, b] = [...edptr.values()];
    edpin = { d: Math.hypot(a.x - b.x, a.y - b.y), s: Vw.s };
    return;
  }
  edp = { sx: e.clientX, sy: e.clientY, moved: 0, drag: null, pan: null };
  if (p && ED.tool !== "del") edp.drag = { p, px: e.clientX, py: e.clientY };
  else edp.pan = { cx: Vw.cx, cy: Vw.cy };
  req();
}
function edMv(e) {
  if (edptr.has(e.pointerId)) edptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (edpin && edptr.size === 2) {
    const [a, b] = [...edptr.values()];
    Vw.s = Math.max(14, Math.min(140, edpin.s * Math.hypot(a.x - b.x, a.y - b.y) / edpin.d));
    req();
    return;
  }
  if (!edp) return;
  edp.moved = Math.max(edp.moved, Math.hypot(e.clientX - edp.sx, e.clientY - edp.sy));
  if (edp.drag) {
    edp.drag.px = e.clientX;
    edp.drag.py = e.clientY;
  } else if (edp.pan && edp.moved > 3) {
    const f = flip ? -1 : 1;
    Vw.cx = edp.pan.cx - f * (e.clientX - edp.sx) / Vw.s;
    Vw.cy = edp.pan.cy + f * (e.clientY - edp.sy) / Vw.s;
  }
  req();
}
function edUp(e) {
  edptr.delete(e.pointerId);
  if (edpin) {
    if (edptr.size < 2) edpin = null;
    edp = null;
    return;
  }
  const q = edp;
  edp = null;
  if (!q || e.type === "pointercancel") return req();
  const [wx, wy] = s2w(e.clientX, e.clientY), x = Math.floor(wx), y = Math.floor(wy);
  if (q.drag) {
    if (q.moved > 8) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (el && el.closest("#edtop,#edpal")) {                      // dropped on a panel: delete
        ED.P.del(q.drag.p);
        play("move-self");
      } else edPut(q.drag.p.c, q.drag.p.t, x, y, q.drag.p);
    } else edTap(x, y);
  } else if (q.moved < 6) edTap(x, y);
  edUI();
  req();
}

/* ---------- drawing ---------- */
function edDraw(now) {
  if (!ED) return false;
  const s = Vw.s, [LT, DK] = TH[CFG.th];
  const c1 = s2w(0, 0), c2 = s2w(W, H_), x0 = Math.floor(Math.min(c1[0], c2[0])), x1 = Math.ceil(Math.max(c1[0], c2[0])), y0 = Math.floor(Math.min(c1[1], c2[1])), y1 = Math.ceil(Math.max(c1[1], c2[1]));
  g.fillStyle = "#11171a";
  g.fillRect(0, 0, W, H_);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const [rx, ry] = rect(x, y);
    g.fillStyle = x + y & 1 ? LT : DK;
    g.fillRect(rx, ry, s + 0.7, s + 0.7);
  }
  {                                                                  // outline of the classic 8x8 board
    const a = w2s(0, 0), b = w2s(8, 8);
    g.strokeStyle = "rgba(255,255,255,.7)";
    g.lineWidth = 2;
    g.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  }
  if (s >= 30 && CFG.coords) {
    g.font = '700 11px "Bricolage Grotesque",system-ui';
    const yb = Math.floor(s2w(0, H_ - 1)[1]), xl = Math.floor(s2w(1, 0)[0]);
    g.textAlign = "right";
    for (let x = x0; x <= x1; x++) {
      const [rx, ry] = rect(x, yb);
      g.fillStyle = x + yb & 1 ? DK : LT;
      g.fillText(fl(x), rx + s - 4, ry + s - 5);
    }
    g.textAlign = "left";
    for (let y = y0; y <= y1; y++) {
      const [rx, ry] = rect(xl, y);
      g.fillStyle = xl + y & 1 ? DK : LT;
      g.fillText(y + 1, rx + 4, ry + 13);
    }
  }
  const img = (c, t, wx, wy, k, al) => {
    const im = IM[c + t];
    if (!im || !im.complete || !im.naturalWidth) return;
    const [rx, ry] = rect(wx, wy);
    g.globalAlpha = al;
    g.drawImage(im, rx - s * (k - 1) / 2, ry - s * (k - 1) / 2, s * k, s * k);
    g.globalAlpha = 1;
  };
  const dg = edp && edp.drag && edp.moved > 8 ? edp.drag : null;
  if (dg) {
    const [rx, ry] = rect(dg.p.x, dg.p.y);
    g.fillStyle = "rgba(255,214,64,.45)";
    g.fillRect(rx, ry, s, s);
  }
  for (const p of ED.P.m.values()) {
    if (p.x < x0 - 1 || p.x > x1 || p.y < y0 - 1 || p.y > y1) continue;
    img(p.c, p.t, p.x, p.y, 1, dg && dg.p === p ? 0.3 : 1);
  }
  const ghost = (c, t, px, py) => {
    const im = IM[c + t], z = s * 1.18;
    if (im && im.naturalWidth) g.drawImage(im, px - z / 2, py - z / 2 - s * 0.1, z, z);
  };
  if (dg) {
    const [wx, wy] = s2w(dg.px, dg.py), [rx, ry] = rect(Math.floor(wx), Math.floor(wy));
    g.strokeStyle = "rgba(255,255,255,.8)";
    g.lineWidth = 3;
    g.strokeRect(rx + 1.5, ry + 1.5, s - 3, s - 3);
    ghost(dg.p.c, dg.p.t, dg.px, dg.py);
  }
  if (edpd && edpd.moved > 10) {
    const [wx, wy] = s2w(edpd.x, edpd.y), [rx, ry] = rect(Math.floor(wx), Math.floor(wy));
    g.strokeStyle = "rgba(255,255,255,.8)";
    g.lineWidth = 3;
    g.strokeRect(rx + 1.5, ry + 1.5, s - 3, s - 3);
    ghost(edpd.c, edpd.t, edpd.x, edpd.y);
  }
  const vg = g.createRadialGradient(W / 2, H_ / 2, Math.min(W, H_) * 0.35, W / 2, H_ / 2, Math.hypot(W, H_) * 0.6);
  vg.addColorStop(0, "rgba(8,14,18,0)");
  vg.addColorStop(1, "rgba(8,14,18,.36)");
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H_);
  return !!dg || !!(edpd && edpd.moved > 10);
}

/* ---------- boot: ?pos=<fen or code> opens the editor, and coming back from Google keeps the editor's Play screen ---------- */
(function () {
  const q = new URLSearchParams(location.search), pc = q.get("pos");
  if (pc) {
    const v = q.get("vr");
    history.replaceState(null, "", location.pathname + location.hash);
    edOpen(pc, CUSTOM_VR.includes(v) ? v : "std");
  } else if (homeOn && hs.step === "edplay") {
    try {
      const o = JSON.parse(sessionStorage.getItem("icep"));
      if (o && o.code) {
        hs.edcode = o.code;
        hs.edvr = o.vr;
        edOpen(o.code, o.vr);
        openHome("edplay");
      } else openHome("main");
    } catch (e) {
      openHome("main");
    }
  }
})();
