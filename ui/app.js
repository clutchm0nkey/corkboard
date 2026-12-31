import { DRAWN, EMOJI, GROUPS } from '/stickers.js';

const $ = q => document.querySelector(q);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k === 'style' || k.includes('-') || k === 'class' ? e.setAttribute(k, v) : e[k] = v;
  e.append(...kids.filter(k => k != null));
  return e;
};
const icon = d => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return t.content.firstChild; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const id = () => crypto.randomUUID().slice(0, 8);
const native = m => window.ipc?.postMessage(JSON.stringify(m));
async function api(what, body = '') {
  const r = await fetch('/api/' + what, { method: 'POST', body });
  const v = await r.json();
  if (!r.ok) throw new Error(v.error);
  return v;
}

const INKS = ['#2b2622', '#6b6560', '#ffffff', '#d6362f', '#e07a1f', '#c79a00', '#3f8f4e', '#1f8a8a', '#2768c4', '#6a45b5', '#c23a7e', '#7a4a26'];
const PAPERS = ['#ffe88a', '#ffd0a6', '#ffc2cf', '#dccbf5', '#bfe0fb', '#c4ecd0', '#ffffff', '#f3ead7', '#e3e6e8', '#fff36b', '#ff9e8c', '#8fdcd2'];
const EDGES = ['#e0bd3f', '#d98b45', '#d9728a', '#8d6fc7', '#4e95cf', '#55a86d', '#ffffff', '#2b2622', '#8a8f94', '#d6362f', '#7a4a26', '#1f8a8a'];
const BOARDS = ['#cf9d61', '#b07b45', '#8a5a34', '#e3c79c', '#5f7d5a', '#3e5a4d', '#4a6fa0', '#2c3947', '#8d4a4a', '#b9a3c9', '#f3efe6', '#2a2a2c'];
const FRAMES = ['#7a4a26', '#4d2f1b', '#a8743f', '#d9b98a', '#2b2622', '#6d747a', '#ffffff', '#b8923a', '#8d2f2b', '#2f5d4a', '#2b4a78', '#d9728a'];
const FONTS = ['Segoe Print', 'Segoe Script', 'Ink Free', 'Comic Sans MS', 'Gabriola', 'Segoe UI', 'Arial', 'Verdana', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Palatino Linotype', 'Courier New', 'Consolas', 'Impact'];
const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80];

const fresh = () => {
  const w = innerWidth, h = innerHeight, note = id();
  return {
    v: 1, bg: { style: 'cork', color: BOARDS[0], opacity: 1, image: '', fit: 'cover', frame: 'wood', frameColor: FRAMES[0], frameWidth: 16 }, strings: [],
    items: [
      { id: note, type: 'note', x: w / 2, y: h * .42, w: 340, h: 268, r: -2, paper: PAPERS[0], edge: EDGES[0], bw: 2, html: '<b>Welcome to your board</b><br>Drag pictures here from a folder or a web page.<br>Double-click the board to add a note.<br>Click a note to write on it.' },
      { id: id(), type: 'sticker', kind: 'pin', color: DRAWN.pin.color, x: w / 2 - 4, y: h * .42 - 132, w: 34, h: 49.3, r: 0, on: note },
    ],
  };
};

let board, sel = null, editing = null, stringing = null, range = null;
const nodes = new Map(), lines = new Map();
const get = i => board.items.find(x => x.id === i);
const isString = i => board.strings.find(x => x.id === i);

// ---- saving ----
let last = '', undo = [], redo = [], timer = 0, saving = Promise.resolve(), unsaved = false;
function save() { unsaved = true; clearTimeout(timer); timer = setTimeout(flush, 350); }
function flush() {
  clearTimeout(timer);
  if (!unsaved) return saving;
  unsaved = false;
  const body = JSON.stringify(board);
  return saving = saving.then(() => api('save', body)).then(() => { if (toastIs === 'save') toast(); }, e => { unsaved = true; timer = setTimeout(flush, 5000); toast(`Not saved yet, still trying. ${e.message}`, null, 'save'); });
}
/** Call after each finished change: it can then be undone, and gets saved. */
function commit() {
  fit();
  const now = JSON.stringify(board);
  if (now === last) return;
  undo.push(last); if (undo.length > 100) undo.shift();
  redo = []; last = now; save();
}
function step(from, to) {
  if (!from.length) return;
  endEdit(); to.push(last); last = from.pop(); board = JSON.parse(last);
  if (sel && !get(sel) && !isString(sel)) sel = null;
  render(); save(); if (panel === 'settings') openPanel('settings');
}
const leave = async how => { endEdit(); await flush(); native({ do: how }); };
window.onClosing = () => leave('quit');

// ---- geometry ----
const rad = r => r * Math.PI / 180;
const turn = (x, y, r) => { const c = Math.cos(rad(r)), s = Math.sin(rad(r)); return [x * c - y * s, x * s + y * c]; };
const view = $('#view');
const at = e => ({ x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop });
/** The part of the board that's in the window now. */
const seen = () => ({ l: view.scrollLeft, t: view.scrollTop, r: view.scrollLeft + innerWidth, b: view.scrollTop + innerHeight });
/** Where the pointer is, or the nearest spot in the window when it has gone past the edge. */
const inside = e => { const p = at(e), s = seen(); return { x: clamp(p.x, s.l + 2, s.r - 2), y: clamp(p.y, s.t + 2, s.b - 2) }; };
/** A point given as a share of an item's width and height, on the board. */
const spot = (i, u, v) => { const [dx, dy] = turn((u - .5) * i.w, (v - .5) * i.h, i.r); return [i.x + dx, i.y + dy]; };
const share = (i, x, y) => { const [dx, dy] = turn(x - i.x, y - i.y, -i.r); return [dx / i.w + .5, dy / i.h + .5]; };
const holds = (i, x, y) => share(i, x, y).every(k => k >= 0 && k <= 1);
const riders = i => { const out = [], look = p => board.items.forEach(k => { if (k.on === p && !out.includes(k)) { out.push(k); look(k.id); } }); look(i.id); return out; };
/** Where a string's end is: tied to an item, tied somewhere along another string, or put on the board itself. */
const tip = (e, by = []) => {
  if (!e.id) return [e.x, e.y];
  const i = get(e.id); if (i) return spot(i, e.u, e.v);
  // `by` stops a damaged board, with strings tied round in a ring, from going on for ever.
  const s = !by.includes(e.id) && isString(e.id), a = s && tip(s.a, [...by, s.id]), b = a && tip(s.b, [...by, s.id]);
  return b ? along(a, b, s.slack, e.t) : undefined;
};
/** The point a share `t` along a string, and the middle that it's pulled down to. */
const sag = (a, b, slack) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + Math.hypot(b[0] - a[0], b[1] - a[1]) * slack];
const along = (a, b, slack, t) => { const c = sag(a, b, slack), k = 1 - t; return [0, 1].map(n => k * k * a[n] + 2 * k * t * c[n] + t * t * b[n]); };
const loose = () => board.strings.flatMap(s => [s.a, s.b]).filter(e => !e.id);
const FARTHEST = 30000, MARGIN = 110;
/** Room made while something is being dragged past the edge. */
let room = { w: 0, h: 0 };
/** Makes the board as large as the window, or as what's on it. Empty room stays while it's in the
 * window, or the view would jump; `tight` takes it away all the same. */
function fit(tight) {
  let w = 0, h = 0;
  for (const i of board.items) for (const u of [0, 1]) for (const v of [0, 1]) { const [x, y] = spot(i, u, v); w = Math.max(w, x); h = Math.max(h, y); }
  for (const e of loose()) { w = Math.max(w, e.x + 6); h = Math.max(h, e.y + 6); }
  const size = (need, held, win, now) => Math.min(FARTHEST, Math.max(win + (tight ? 0 : now), held, need > win ? need + MARGIN : 0)), s = $('#stage').style;
  s.width = size(w, room.w, innerWidth, view.scrollLeft) + 'px'; s.height = size(h, room.h, innerHeight, view.scrollTop) + 'px';
  slides();
}
/** The bars that show where in the board the window is, just inside the border. */
function slides() {
  const gap = Math.max(9, $('#frame').hidden ? 0 : +board.bg.frameWidth + 3), st = $('#stage');
  const one = (bar, have, all, now, from, len, edge) => {
    bar.hidden = all <= have + 1; if (bar.hidden) return false;
    const track = have - gap * 2 - 14, l = Math.max(36, track * have / all);
    bar.style[len] = l + 'px'; bar.style[from] = gap + (track - l) * now / (all - have) + 'px'; bar.style[edge] = gap + 'px';
    return true;
  };
  const a = one($('#across'), innerWidth, st.offsetWidth, view.scrollLeft, 'left', 'width', 'bottom'), d = one($('#down'), innerHeight, st.offsetHeight, view.scrollTop, 'top', 'height', 'right');
  document.body.classList.toggle('roomy', a || d);
  // Cork moves with what's pinned to it. A picture that fills the window stays put.
  const b = board.bg, x = -view.scrollLeft, y = -view.scrollTop;
  $('#look').style.backgroundPosition = b.style === 'cork' ? `${x}px ${y}px` : b.style === 'image' && b.fit === 'tile' ? `calc(50% + ${x}px) calc(50% + ${y}px)` : 'center';
}
view.addEventListener('scroll', () => { fit(); closePop(); if (sel) placeCtx(); });

// ---- drawing ----
function background() {
  const b = board.bg, look = $('#look');
  look.className = b.opacity > .15 ? 'shade' : '';
  look.style.opacity = b.opacity;
  look.style.background = b.style === 'image' && b.image ? `${b.color} url(/images/${b.image}) center / ${b.fit === 'tile' ? 'auto' : b.fit} ${b.fit === 'tile' ? 'repeat' : 'no-repeat'}` : b.style === 'cork' ? `${b.color} url(${cork()})` : b.color;
  const f = $('#frame'); f.hidden = !['wood', 'plain'].includes(b.frame); f.className = b.frame;
  f.style.setProperty('--fc', b.frameColor); f.style.setProperty('--fw', clamp(+b.frameWidth || 0, 0, 80) + 'px');
  slides();
}
let corkUrl;
/** Specks of light and dark, see-through, so that the board's colour shows. */
function cork() {
  if (corkUrl) return corkUrl;
  const n = 512, c = el('canvas', { width: n, height: n }), g = c.getContext('2d');
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const speck = (r, fill) => {
    const x = rnd() * n, y = rnd() * n, a = rnd() * 6.3, k = 5 + Math.floor(rnd() * 3), pts = Array.from({ length: k }, (_, i) => { const q = r * (.55 + rnd() * .6), t = a + i / k * 6.283; return [Math.cos(t) * q * 1.25, Math.sin(t) * q]; });
    g.fillStyle = fill;
    for (const ox of [0, x < 12 ? n : x > n - 12 ? -n : null]) for (const oy of [0, y < 12 ? n : y > n - 12 ? -n : null]) {
      if (ox === null || oy === null) continue;
      g.beginPath(); pts.forEach(([px, py]) => g.lineTo(x + ox + px, y + oy + py)); g.fill();
    }
  };
  for (let i = 0; i < 2600; i++) speck(2 + rnd() * 4.5, rnd() < .5 ? `rgba(255,236,200,${.05 + rnd() * .1})` : `rgba(70,35,8,${.04 + rnd() * .08})`);
  for (let i = 0; i < 520; i++) speck(1 + rnd() * 2.2, `rgba(60,28,6,${.18 + rnd() * .3})`);
  for (let i = 0; i < 420; i++) speck(.8 + rnd() * 1.8, `rgba(255,240,212,${.15 + rnd() * .25})`);
  return corkUrl = c.toDataURL();
}

function build(i) {
  const n = el('div', { class: `item ${i.type}` });
  n.dataset.id = i.id;
  if (i.type === 'image') n.append(el('img', { alt: '', draggable: false, onerror: () => n.classList.add('missing') }));
  if (i.type === 'note') n.append(el('div', { class: 'text', spellcheck: false, oninput: () => typed(i.id) }));
  return n;
}
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'BR', 'DIV', 'P', 'UL', 'OL', 'LI']);
/** The board's file could have been edited, or come from someone else. */
function clean(html) {
  const t = document.createElement('template'); t.innerHTML = html;
  for (const e of [...t.content.querySelectorAll('*')]) {
    if (!ALLOWED.has(e.tagName)) { e.replaceWith(e.textContent); continue; }
    for (const a of [...e.attributes]) if (!['style', 'face', 'color'].includes(a.name) || /url|position/i.test(a.value)) e.removeAttribute(a.name);
  }
  return t.innerHTML;
}
function paint(i) {
  let n = nodes.get(i.id);
  if (!n) nodes.set(i.id, n = build(i));
  n.style.cssText = `width:${i.w}px;height:${i.h}px;transform:translate(${i.x - i.w / 2}px,${i.y - i.h / 2}px) rotate(${i.r}deg)`;
  if (i.type === 'image') {
    n.className = `item image f-${i.frame || 'none'}${(i.frame || 'none') === 'none' && !i.src.endsWith('.jpg') ? ' cut' : ''}${n.classList.contains('missing') ? ' missing' : ''}`;
    n.style.setProperty('--frame', i.edge || '#fdfcf8');
    const src = '/images/' + i.src, img = n.firstChild;
    if (img.getAttribute('src') !== src) img.src = src;
  } else if (i.type === 'note') {
    n.style.setProperty('--paper', i.paper); n.style.setProperty('--edge', i.edge); n.style.setProperty('--bw', i.bw + 'px');
    if (editing !== i.id && n.dataset.html !== i.html) { n.firstChild.innerHTML = clean(i.html); n.dataset.html = i.html; }
  } else {
    const look = i.kind + (i.color || '') + (i.char || '');
    if (n.dataset.look !== look) {
      n.dataset.look = look;
      if (i.kind === 'emoji') n.replaceChildren(el('div', { class: 'emoji' }, el('span', { textContent: i.char })));
      else n.innerHTML = DRAWN[i.kind]?.svg(/^#[0-9a-f]{6}$/i.test(i.color) ? i.color : '#888888') ?? '';
    }
  }
  return n;
}
const SVG = 'http://www.w3.org/2000/svg';
const curve = (a, b, slack) => `M${a[0]} ${a[1]}Q${sag(a, b, slack).join(' ')} ${b[0]} ${b[1]}`;
const KINDS = { plain: 'String', rgb: 'RGB glow', lights: 'Christmas lights', warm: 'Warm lights' };
const RAINBOW = ['#ff2d55', '#ff8a00', '#ffe600', '#3dff6e', '#22d3ff', '#5b6cff', '#c43dff', '#ff2d55'], WAVE = 420;
const BULBS = ['#ff4136', '#2ecc50', '#2f8bff', '#ffc21a', '#ff5fc4'], WARM = '#ffc860';
$('#glows').innerHTML = [...BULBS, WARM].map((c, k) => `<radialGradient id="glow${k}"><stop offset="0" stop-color="${c}" stop-opacity=".85"/><stop offset=".35" stop-color="${c}" stop-opacity=".4"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('');
const svgEl = (tag, cls) => { const n = document.createElementNS(SVG, tag); if (cls) n.setAttribute('class', cls); return n; };
const attrs = (n, o) => { for (const [k, v] of Object.entries(o)) n.setAttribute(k, v); };
function cord(key, a, b, s) {
  let g = lines.get(key);
  if (!g) {
    g = svgEl('g'); g.dataset.id = key; const p = g.parts = {};
    for (const c of ['halo', 'glow3', 'glow2', 'glow1', 'cord', 'twist', 'hit']) g.append(p[c] = svgEl('path', c));
    for (const c of ['k1', 'k2', 'g1', 'g2']) g.append(p[c] = svgEl('circle', c[0] === 'g' ? 'grab' : ''));
    p.g1.dataset.end = 'a'; p.g2.dataset.end = 'b'; g.insertBefore(p.bulbs = svgEl('g', 'bulbs'), p.hit);
    lines.set(key, g);
  }
  const p = g.parts, kind = KINDS[s.kind] ? s.kind : 'plain', d = curve(a, b, s.slack), bulbs = kind === 'lights' || kind === 'warm', rgb = kind === 'rgb', paint = `url(#rgb-${key})`;
  g.dataset.look = `${kind === 'plain' ? '' : 'lit'}${bulbs && !s.still ? ' moving' : ''}`;
  g.setAttribute('class', `${g.dataset.look}${sel === key ? ' on' : ''}`);
  for (const c of ['halo', 'cord', 'twist', 'hit']) p[c].setAttribute('d', d);
  attrs(p.halo, { 'stroke-width': s.w + 5 });
  const color = rgb ? paint : kind === 'lights' ? '#1f5a3c' : kind === 'warm' ? '#94693a' : s.color, w = kind === 'lights' ? 1 + s.w * .35 : kind === 'warm' ? .8 + s.w * .2 : s.w;
  attrs(p.cord, { stroke: color, 'stroke-width': w });
  attrs(p.twist, { stroke: '#fff', opacity: rgb ? .75 : .32, 'stroke-width': rgb ? s.w * .35 : s.w * .55, 'stroke-dasharray': rgb ? 'none' : `${s.w * .5} ${s.w * 1.7}`, visibility: bulbs ? 'hidden' : 'inherit' });
  // Wide, faint strokes for the glow: a blur would have to be worked out again for every frame.
  [[p.glow3, 7, .13], [p.glow2, 4.4, .2], [p.glow1, 2.4, .4]].forEach(([k, m, o]) => rgb ? attrs(k, { d, stroke: paint, 'stroke-width': s.w * m, opacity: o }) : k.removeAttribute('d'));
  if (rgb && !p.fade) { p.fade = svgEl('linearGradient'); attrs(p.fade, { id: `rgb-${key}`, gradientUnits: 'userSpaceOnUse', spreadMethod: 'repeat' }); p.fade.innerHTML = RAINBOW.map((c, k) => `<stop offset="${k / 7}" stop-color="${c}"/>`).join(''); g.prepend(p.fade); }
  if (rgb) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; p.way = [(b[0] - a[0]) / len * WAVE, (b[1] - a[1]) / len * WAVE];
    attrs(p.fade, { x1: a[0], y1: a[1], x2: a[0] + p.way[0], y2: a[1] + p.way[1] }); if (s.still) p.fade.removeAttribute('gradientTransform');
  }
  const look = bulbs ? [kind, d, s.w].join() : ''; if (p.look !== look) { p.look = look; p.bulbs.innerHTML = bulbs ? strung(kind, a, b, s) : ''; }
  [[p.k1, a], [p.k2, b]].forEach(([k, q]) => attrs(k, { cx: q[0], cy: q[1], r: bulbs ? w : s.w * 1.15, fill: rgb ? '#fff' : color }));
  [[p.g1, a], [p.g2, b]].forEach(([k, q]) => attrs(k, { cx: q[0], cy: q[1], r: 7 }));
  return g;
}
/** The bulbs of a string of lights, evenly spaced along it. */
function strung(kind, a, b, s) {
  const warm = kind === 'warm', N = 120, pts = Array.from({ length: N + 1 }, (_, k) => along(a, b, s.slack, k / N)), far = [0];
  for (let k = 1; k <= N; k++) far.push(far[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const all = far[N], n = clamp(Math.round(all / (warm ? 13 + s.w * 4 : 16 + s.w * 6)), 1, 400), z = warm ? 1.7 + s.w * .45 : 3 + s.w * .8, out = [];
  for (let i = 0, k = 1; i < n; i++) {
    const at = (i + .5) * all / n; while (k < N && far[k] < at) k++;
    const f = (at - far[k - 1]) / (far[k] - far[k - 1] || 1), x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, y = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f, c = i % BULBS.length;
    out.push(`<g class="t${i % 3}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${warm ? 0 : [16, -20, 8, -10][i % 4]}) scale(${z.toFixed(2)})">` + (warm
      ? `<circle class="halo-of" cy=".6" r="5.5" fill="url(#glow${BULBS.length})"/><circle cy=".6" r="1" fill="#ffd36e"/><circle cy=".5" r=".62" fill="#fffbe6"/>`
      : `<circle class="halo-of" cy="1.9" r="4.4" fill="url(#glow${c})"/><path d="M-.5-.3h1v1h-1z" fill="#17402c"/><path d="M-.6.6C-1.500 1.700-1 2.700 0 3.700 1 2.700 1.500 1.700.6.6z" fill="${BULBS[c]}"/><ellipse cx="-.3" cy="1.600" rx=".25" ry=".6" fill="#fff" opacity=".75"/>`) + '</g>');
  }
  return out.join('');
}
// The moving kinds. They rest while other windows cover the whole board, which is most of the time.
let lit = 0, covered = false, asked = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function shine() {
  clearTimeout(lit); lit = 0;
  if (document.hidden || calm.matches) return;
  const on = [...board.strings, ...(stringing?.from ? [{ ...stringStyle, id: 'new' }] : [])].filter(s => !s.still), waves = on.filter(s => s.kind === 'rgb'), now = performance.now();
  if (!covered) for (const s of waves) { const p = lines.get(s.id)?.parts, f = now / 4000 % 1; if (p?.fade) p.fade.setAttribute('gradientTransform', `translate(${(p.way[0] * f).toFixed(1)} ${(p.way[1] * f).toFixed(1)})`); }
  const bulbs = on.some(s => s.kind === 'lights' || s.kind === 'warm'), beat = String(Math.floor(now / 1000) % 3), box = $('#strings');
  if ((waves.length || bulbs) && now - asked > 2000) { asked = now; api('covered').then(c => { covered = c; }, () => {}); }
  if (covered) { if (waves.length || bulbs) lit = setTimeout(shine, 1000); return; }
  if (bulbs && box.dataset.beat !== beat) box.dataset.beat = beat;
  if (waves.length || bulbs) lit = setTimeout(shine, waves.length ? 66 : 1000 - now % 1000 + 5);
}
document.addEventListener('visibilitychange', shine); calm.addEventListener('change', shine);
function paintStrings() {
  const out = [];
  for (const s of board.strings) {
    const a = tip(s.a), b = tip(s.b);
    if (a && b) out.push(cord(s.id, a, b, s));
  }
  if (stringing?.from) out.push(cord('new', stringing.a, stringing.b, stringStyle));
  sync($('#strings'), out);
  for (const k of lines.keys()) if (k !== 'new' && !isString(k)) lines.delete(k);
  if (!lit) shine();
}
/** Puts the children in order, touching only what moved, so that a note being written on keeps its cursor. */
function sync(parent, want) {
  [...parent.children].forEach(c => { if (!want.includes(c)) c.remove(); });
  want.forEach((c, k) => { if (parent.children[k] !== c) parent.insertBefore(c, parent.children[k] || null); });
}
function render() {
  background();
  for (const k of nodes.keys()) if (!get(k)) nodes.delete(k);
  sync($('#items'), board.items.map(paint));
  paintStrings(); fit(); select(sel);
}

// ---- selection ----
const HANDLES = { image: 'nw n ne e se s sw w', note: 'nw n ne e se s sw w', sticker: 'nw ne se sw' };
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
const ANGLE = { n: 0, ne: 1, e: 2, se: 3, s: 4, sw: 5, w: 6, nw: 7 };
function select(what) {
  if (sel !== what) { closePop(); const old = lines.get(sel); sel = what; old?.setAttribute('class', old.dataset.look); if (what) buildCtx(); }
  const box = $('#sel'), i = get(sel), s = isString(sel);
  box.hidden = !i; $('#ctx').hidden = !i && !s;
  if (s) { const g = lines.get(sel); g?.setAttribute('class', g.dataset.look + ' on'); }
  if (i) {
    const names = (HANDLES[i.type] + (DRAWN[i.kind]?.stretch ? ' n e s w' : '')).split(' ');
    if (box.dataset.names !== names.join()) { box.dataset.names = names.join(); box.replaceChildren(...[...names, 'turn'].map(h => { const b = el('b', { class: h }); b.dataset.h = h; return b; })); }
    box.style.cssText = nodes.get(i.id).style.cssText;
    for (const b of box.children) if (b.dataset.h !== 'turn') b.style.cursor = CURSORS[(ANGLE[b.dataset.h] + Math.round(i.r / 45) + 8) % 4];
  }
  if (i || s) placeCtx();
}
function placeCtx() {
  const i = get(sel), s = isString(sel), c = $('#ctx');
  let x, top, bottom;
  if (i) {
    const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(p => spot(i, ...p)), ys = pts.map(p => p[1]);
    x = i.x; top = Math.min(...ys) - 40; bottom = Math.max(...ys) + 14;
  } else {
    const p = tip(s.a), q = tip(s.b); if (!p || !q) return;
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    x = (p[0] + q[0]) / 2; bottom = Math.max((p[1] + q[1]) / 2 + d * s.slack / 2, d < 260 ? Math.max(p[1], q[1]) : 0) + 16; top = bottom - 44;
  }
  const w = c.offsetWidth, h = c.offsetHeight, s0 = seen(), above = top - s0.t - h, below = bottom - s0.t;
  c.style.left = clamp(x - s0.l - w / 2, 8, Math.max(8, innerWidth - w - 8)) + 'px';
  // Beside a note taller than the window there's only the top, where it covers least, and not the buttons below.
  c.style.top = (above >= 8 && above < innerHeight - h - 8 ? above : below >= 8 && below + h < innerHeight - 70 ? below : 8) + 'px';
}

function front(i) { const g = [i, ...board.items.filter(k => riders(i).includes(k))]; board.items = [...board.items.filter(k => !g.includes(k)), ...g]; }
function back(i) { const g = [i, ...board.items.filter(k => riders(i).includes(k))]; board.items = [...g, ...board.items.filter(k => !g.includes(k))]; }
function stick(i) {
  delete i.on;
  if (i.type !== 'sticker') return;
  const mine = riders(i), under = board.items.slice(0, board.items.indexOf(i)).reverse().find(k => k.type !== 'sticker' && !mine.includes(k) && holds(k, i.x, i.y));
  // A pin or clip is often put over the edge, with its middle outside.
  const near = under || board.items.slice(0, board.items.indexOf(i)).reverse().find(k => k.type !== 'sticker' && [[0, .5], [.5, 1], [1, .5], [.5, 0]].some(p => holds(k, ...spot(i, ...p))));
  if (near) i.on = near.id;
}
function add(i) {
  i.id = id(); endEdit(); board.items.push(i); stick(i); render(); select(i.id); commit(); wake();
  return i;
}
/** Takes strings away. What was tied to them stays where it is, on the board. */
function cut(which) {
  const gone = board.strings.filter(which), left = board.strings.filter(s => !gone.includes(s)), ends = left.flatMap(s => ['a', 'b'].filter(k => gone.some(g => g.id === s[k].id)).map(k => [s, k, tip(s[k])]));
  for (const [s, k, p] of ends) if (p) s[k] = { x: p[0], y: p[1] };
  board.strings = left;
}
function remove(what) {
  endEdit();
  if (isString(what)) cut(s => s.id === what);
  else {
    const gone = [get(what), ...riders(get(what))].map(i => i.id);
    cut(s => gone.includes(s.a.id) || gone.includes(s.b.id));
    board.items = board.items.filter(i => !gone.includes(i.id));
  }
  select(null); render(); commit();
  toast('Removed.', ['Undo', () => step(undo, redo)]);
}
function duplicate(i) {
  const copy = k => ({ ...structuredClone(k), id: id(), x: k.x + 26, y: k.y + 26 }), kids = riders(i), map = new Map(), out = [i, ...kids].map(k => { const c = copy(k); map.set(k.id, c.id); return c; });
  out.forEach(c => { if (map.has(c.on)) c.on = map.get(c.on); });
  endEdit(); board.items.push(...out); render(); select(out[0].id); commit();
}
const middle = () => { const s = seen(); let x = s.l + innerWidth / 2, y = s.t + innerHeight * .42; while (board.items.some(i => Math.hypot(i.x - x, i.y - y) < 12)) { x += 26; y += 22; } return { x, y }; };
function newNote(p = middle()) {
  const n = board.items.filter(i => i.type === 'note').length % 6;
  const i = add({ type: 'note', x: p.x, y: p.y, w: 230, h: 200, r: 0, paper: PAPERS[n], edge: EDGES[n], bw: 2, html: '' });
  edit(i.id);
}

// ---- writing on notes ----
const textOf = i => nodes.get(i)?.firstChild;
function edit(i, e) {
  if (editing === i) return;
  endEdit(); editing = i; select(i);
  const t = textOf(i); nodes.get(i).classList.add('editing'); t.contentEditable = true; t.focus({ preventScroll: true });
  const r = e && document.caretRangeFromPoint(e.clientX, e.clientY), s = getSelection();
  if (r && t.contains(r.startContainer)) { s.removeAllRanges(); s.addRange(r); } else { s.selectAllChildren(t); s.collapseToEnd(); }
}
function endEdit() {
  if (!editing) return;
  const t = textOf(editing), i = get(editing), n = nodes.get(editing);
  editing = null; range = null;
  if (t) { t.contentEditable = false; t.blur(); n.classList.remove('editing'); }
  getSelection().removeAllRanges();
  if (i && t) { i.html = n.dataset.html = t.textContent.trim() ? t.innerHTML : ''; if (!i.html) t.innerHTML = ''; }
  commit();
}
function typed(i) {
  const n = get(i), t = textOf(i);
  if (!n) return;
  sized(t); marks(t);
  if (t.innerHTML === '<br>') t.innerHTML = '';
  n.html = t.innerHTML; nodes.get(i).dataset.html = n.html;
  grow(n); follow(); save(); showState();
}
/** Makes a note taller as it fills, keeping its top where it is. */
function grow(n) {
  const t = textOf(n.id), more = t.scrollHeight - t.clientHeight;
  if (more <= 0 || n.y + n.h / 2 > FARTHEST - 200) return;
  const [dx, dy] = turn(0, more / 2, n.r);
  n.h += more; n.x += dx; n.y += dy; paint(n); paintStrings(); fit(); select(n.id);
}
/** Keeps what's being written in the window, clear of the buttons. */
function follow() {
  const s = getSelection(); if (!s.rangeCount) return;
  let b = s.getRangeAt(0).getBoundingClientRect();
  if (!b.height) { const a = s.anchorNode; b = (a.nodeType === 1 ? a.childNodes[s.anchorOffset - 1] ?? a : a.parentElement).getBoundingClientRect?.() ?? a.getBoundingClientRect(); }
  const past = (lo, hi, a, z) => z > hi ? z - hi : a < lo ? a - lo : 0;
  view.scrollBy(past(30, innerWidth - 40, b.right - 2, b.right), past(60, innerHeight - 90, b.bottom - 20, b.bottom));
}
let px = 20;
/** The browser only knows seven sizes, so 7 is used as a marker and swapped for the real one. */
function sized(t) { for (const f of t.querySelectorAll('font[size="7"]')) { f.style.fontSize = px + 'px'; f.removeAttribute('size'); f.querySelectorAll('[style*="font-size"]').forEach(k => { k.style.fontSize = ''; }); } }
/** Bullets and numbers look like the words they stand by, and long numbers get the room they need. */
function marks(t) {
  const put = (n, k, v) => { if (n.style.getPropertyValue(k) !== v) n.style.setProperty(k, v); };
  for (const list of t.querySelectorAll('ul, ol')) {
    const items = [...list.children].filter(k => k.tagName === 'LI'); let widest = 0;
    for (const li of items) {
      const c = getComputedStyle(first(li)?.parentElement ?? li), z = Math.round(parseFloat(c.fontSize)); widest = Math.max(widest, z);
      put(li, '--mark', z + 'px'); put(li, '--ink', c.color); put(li, '--heavy', c.fontWeight);
    }
    if (items.length) put(list, 'padding-left', Math.round(widest * (list.tagName === 'OL' ? .75 + .7 * String(items.length).length : 1.1)) + 'px');
  }
}
/** The first words in something. */
const first = n => { const k = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let x; while ((x = k.nextNode())) if (x.data.trim()) return x; return null; };
function format(cmd, value) {
  const i = get(sel); if (i?.type !== 'note') return;
  const whole = !editing, t = textOf(i.id), s = getSelection();
  if (whole) { t.contentEditable = true; t.focus({ preventScroll: true }); s.selectAllChildren(t); }
  else if (!t.contains(s.anchorNode) || document.activeElement !== t) { t.focus({ preventScroll: true }); if (range) { s.removeAllRanges(); s.addRange(range); } }
  if (cmd === 'fontSize') { px = value; value = 7; }
  document.execCommand('styleWithCSS', false, cmd !== 'fontSize');
  document.execCommand(cmd, false, value);
  sized(t); marks(t);
  i.html = nodes.get(i.id).dataset.html = t.innerHTML;
  showState();
  if (whole) { t.contentEditable = false; t.blur(); s.removeAllRanges(); grow(i); commit(); } else { grow(i); save(); }
}
function showState() {
  const i = get(sel), t = i?.type === 'note' && textOf(i.id); if (!t) return;
  const s = getSelection();
  let n = editing && s.rangeCount ? s.getRangeAt(0).startContainer : t.querySelector('*') || t;
  if (n.nodeType === 1 && n.childNodes.length && editing) n = n.childNodes[Math.min(s.getRangeAt(0).startOffset, n.childNodes.length - 1)];
  if (/^(UL|OL|LI)$/.test(n.tagName)) n = first(n) ?? n;
  if (n.nodeType !== 1) n = n.parentElement;
  if (!t.contains(n)) n = t;
  const c = getComputedStyle(n), ctx = $('#ctx');
  const deco = w => { for (let k = n; k && t.contains(k); k = k.parentElement) if (getComputedStyle(k).textDecorationLine.includes(w)) return true; return false; };
  const on = editing ? k => document.queryCommandState(k) : k => ({ bold: +c.fontWeight >= 600, italic: c.fontStyle === 'italic', underline: deco('underline'), strikeThrough: deco('line-through'), insertUnorderedList: n.closest('ul, ol')?.tagName === 'UL', insertOrderedList: n.closest('ul, ol')?.tagName === 'OL' })[k];
  for (const b of ctx.querySelectorAll('[data-cmd]')) b.setAttribute('aria-pressed', on(b.dataset.cmd));
  const font = c.fontFamily.split(',')[0].replace(/["']/g, '');
  const f = ctx.querySelector('.font'); if (!f) return;
  f.textContent = font; f.style.fontFamily = c.fontFamily;
  px = editing && getSelection().isCollapsed && document.queryCommandValue('fontSize') === '7' ? px : Math.round(parseFloat(c.fontSize));
  ctx.querySelector('.size').textContent = px;
  ctx.querySelector('.ink .dot').style.background = c.color;
}
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (editing && s.rangeCount && textOf(editing)?.contains(s.anchorNode)) { range = s.getRangeAt(0).cloneRange(); if ($('#pop').hidden) showState(); }
});

// ---- the bar over the selected thing ----
const act = (title, body, fn, more = {}) => el('button', { title, 'aria-label': title, onclick: fn, ...more }, body);
const dot = (color, ring) => el('span', { class: ring ? 'dot ring' : 'dot', style: ring ? `--c:${color}` : `background:${color}` });
const BULLETS = '<path d="M9.5 6H20M9.5 12H20M9.5 18H20M4.5 6h.01M4.5 12h.01M4.5 18h.01"/><g fill="currentColor"><circle cx="4.5" cy="6" r=".9"/><circle cx="4.5" cy="12" r=".9"/><circle cx="4.5" cy="18" r=".9"/></g>', NUMBERS = '<path d="M10.5 6H20M10.5 12H20M10.5 18H20M3.8 5.2 5.4 4v5M3.6 15.3c.5-1.3 2.9-1.1 2.7.4-.1 1-1.7 1.9-2.7 3.3h2.9"/>';
const TRASH = '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.5 11v5.500M13.5 11v5.5"/>', COPY = '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V4H4v12h4"/>', FRONT = '<path d="M12 20V5M6 11l6-6 6 6"/>', BACK = '<path d="M12 4v15M6 13l6 6 6-6"/>';
function colours(list, now, pick, done) {
  const input = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(now) ? now : '#888888', title: 'Any colour', 'aria-label': 'Any colour', oninput: e => pick(e.target.value), onchange: () => done?.() });
  return el('div', { class: 'swatches' }, ...list.map(c => el('button', { style: `--c:${c};background:${c}`, title: c, 'aria-label': c, 'aria-pressed': String(c === now), onclick: e => { pick(c); done?.(); mark(e.currentTarget); } })), el('label', {}, input));
}
const mark = b => { for (const k of b.parentElement.children) k.hasAttribute('aria-pressed') && k.setAttribute('aria-pressed', k === b); };
/** `key` is kept as the colour of the picked item, and the button's dot follows it. */
function colourButton(title, key, list, ring) {
  const b = act(title, dot(what()[key], ring), () => openPop(b, () => {
    const box = colours(list, what()[key], c => { what()[key] = c; b.replaceChildren(dot(c, ring)); redraw(); }, commit);
    if (key !== 'edge' || what().type !== 'note') return box;
    return el('div', {}, box, el('div', { class: 'widths' }, ...[0, 1, 2, 4, 8].map(w => act(w ? `Border ${w} wide` : 'No border', w ? el('span', { style: `height:${w}px` }) : 'None', e => { what().bw = w; redraw(); commit(); mark(e.currentTarget); }, { 'aria-pressed': String(what().bw === w) }))));
  }));
  return b;
}
const what = () => get(sel) || isString(sel);
const redraw = () => { const i = get(sel); if (i) paint(i); paintStrings(); };
function buildCtx() {
  const i = get(sel), s = isString(sel), out = [], line = () => el('i');
  if (i?.type === 'note') {
    const cmd = (c, cls, letter, title) => { const b = act(title, letter, () => format(c), { class: cls, 'aria-pressed': 'false' }); b.dataset.cmd = c; return b; };
    const font = act('Font', '', () => openPop(font, () => el('div', { class: 'list' }, ...FONTS.map(f => el('button', { textContent: f, style: `font-family:"${f}"`, onclick: () => { format('fontName', f); closePop(); } })))), { class: 'font' });
    const size = act('Text size', '20', () => openPop(size, () => el('div', { class: 'list', style: 'min-width:60px' }, ...SIZES.map(z => el('button', { textContent: z, onclick: () => { format('fontSize', z); closePop(); } })))), { class: 'size' });
    const ink = act('Text colour', dot('#000'), () => openPop(ink, () => colours(INKS, '', c => { format('foreColor', c); ink.firstChild.style.background = c; }, () => { if (!editing) commit(); })), { class: 'ink' });
    const near = d => () => format('fontSize', (d > 0 ? SIZES.find(z => z > px) : SIZES.findLast(z => z < px)) ?? px);
    out.push(font, act('Smaller text', '−', near(-1)), size, act('Larger text', '+', near(1)), line(), cmd('bold', 'bold', 'B', 'Bold (Ctrl+B)'), cmd('italic', 'italic', 'I', 'Italic (Ctrl+I)'), cmd('underline', 'underline', 'U', 'Underline (Ctrl+U)'), cmd('strikeThrough', 'strike', 'S', 'Strike through'), ink, line(), cmd('insertUnorderedList', '', icon(BULLETS), 'Bullet points (Ctrl+Shift+8)'), cmd('insertOrderedList', '', icon(NUMBERS), 'Numbered list (Ctrl+Shift+7)'), line(), colourButton('Paper colour', 'paper', PAPERS), colourButton('Border', 'edge', EDGES, true), line());
  } else if (i?.type === 'image') {
    i.edge ??= '#fdfcf8';
    const frame = act('Frame', 'Frame', () => openPop(frame, () => el('div', { class: 'list' }, ...[['none', 'No frame'], ['white', 'Border'], ['polaroid', 'Instant photo']].map(([k, t]) => el('button', { textContent: t, onclick: () => { i2().frame = k; redraw(); commit(); closePop(); } })))));
    const i2 = () => get(sel);
    out.push(frame, colourButton('Frame colour', 'edge', ['#fdfcf8', ...EDGES.filter(c => c !== '#ffffff')], true), line());
  } else if (i && i.kind !== 'emoji') out.push(colourButton('Colour', 'color', [DRAWN[i.kind]?.color, ...EDGES].filter((c, k, a) => c && a.indexOf(c) === k).slice(0, 11)), line());
  if (s) {
    const slack = d => () => { const k = isString(sel); k.slack = clamp(Math.round((k.slack + d) * 100) / 100, 0, 1); stringStyle.slack = k.slack; paintStrings(); placeCtx(); commit(); };
    const wide = act('Thickness', 'Thickness', () => openPop(wide, () => el('div', { class: 'widths', style: 'margin:0;width:180px' }, ...[2, 3, 5, 8].map(w => act(`${w} thick`, el('span', { style: `height:${w}px` }), () => { isString(sel).w = stringStyle.w = w; paintStrings(); commit(); })))));
    const kind = act('Kind of string', KINDS[s.kind] ?? KINDS.plain, () => openPop(kind, () => el('div', { class: 'list' }, ...Object.entries(KINDS).map(([k, t]) => el('button', { onclick: () => { const x = isString(sel); setKind(x, k); setKind(stringStyle, k); paintStrings(); commit(); closePop(); buildCtx(); placeCtx(); } }, el('span', { class: 'kind ' + k }), t)))), { class: 'which' });
    out.push(kind);
    if (s.kind) out.push(act('Moving lights', 'Moving', e => { const x = isString(sel); if (x.still) delete x.still; else x.still = true; paintStrings(); commit(); e.currentTarget.setAttribute('aria-pressed', String(!x.still)); }, { 'aria-pressed': String(!s.still) }));
    else out.push(colourButton('Colour', 'color', ['#c9302c', ...EDGES.filter(k => k !== '#d6362f')]));
    out.push(wide, act('Pull tighter', 'Tighter', slack(-.1)), act('Let it hang', 'Looser', slack(.1)), line());
  }
  if (i) out.push(act('Bring to front', icon(FRONT), () => { front(get(sel)); render(); commit(); }), act('Send to back', icon(BACK), () => { back(get(sel)); render(); commit(); }), act('Make a copy (Ctrl+D)', icon(COPY), () => duplicate(get(sel))));
  out.push(act('Remove (Delete)', icon(TRASH), () => remove(sel)));
  $('#ctx').replaceChildren(...out); $('#ctx').hidden = false; showState();
}
let popFor = null;
function openPop(button, make) {
  if (popFor === button) return closePop();
  popFor = button; const p = $('#pop'); p.replaceChildren(make()); p.hidden = false;
  const b = button.getBoundingClientRect(), below = b.bottom + 8, h = p.offsetHeight;
  p.style.left = clamp(b.left + b.width / 2 - p.offsetWidth / 2, 8, innerWidth - p.offsetWidth - 8) + 'px';
  p.style.top = (below + h < innerHeight - 8 ? below : Math.max(8, b.top - h - 8)) + 'px';
}
function closePop() { popFor = null; $('#pop').hidden = true; }
// Using the bars mustn't take the cursor out of the note.
for (const c of ['#ctx', '#pop', '#bar', '#panel', '#toast', '#kinds']) $(c).addEventListener('pointerdown', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
for (const c of ['#ctx', '#pop']) $(c).addEventListener('mousedown', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });

// ---- pointer ----
/** Speed, in dots a frame, for a pointer this near an edge. */
const push = (v, far) => v > far - 26 ? Math.min(22, (v - far + 26) * .7) : v < 26 ? -Math.min(22, (26 - v) * .7) : 0;
/** `far`: scrolls, and makes room, while the pointer is held at the window's edge. */
function drag(e, move, end, far = false) {
  const stage = document.documentElement; let moved = false;
  const start = [e.clientX, e.clientY];
  const go = ev => { if (ev.pointerId !== e.pointerId || !moved && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < 4) return;
    // Only now: a captured pointer takes clicks and double-clicks away from what's under it.
    if (!moved) try { stage.setPointerCapture(e.pointerId); } catch {}
    moved = true; latest = ev; move(ev); if (far && !timer) timer = requestAnimationFrame(creep); };
  let latest = null, timer = 0;
  const creep = () => {
    timer = 0; const dx = push(latest.clientX, innerWidth), dy = push(latest.clientY, innerHeight), x = view.scrollLeft, y = view.scrollTop;
    if (!dx && !dy) return;
    room = { w: dx > 0 ? x + innerWidth + dx : room.w, h: dy > 0 ? y + innerHeight + dy : room.h }; fit();
    view.scrollBy(dx, dy);
    if (view.scrollLeft !== x || view.scrollTop !== y) { move(latest); timer = requestAnimationFrame(creep); }
  };
  const stop = ev => { if (ev.pointerId !== e.pointerId) return; for (const [k, f] of [['pointermove', go], ['pointerup', stop], ['pointercancel', stop]]) removeEventListener(k, f); cancelAnimationFrame(timer); end(moved, ev); room = { w: 0, h: 0 }; if (far) fit(); };
  addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
}
/** Whatever is stuck to an item keeps its place on it. */
function carry(i) {
  const r0 = i.r, kids = riders(i).map(k => [k, share(i, k.x, k.y), k.r]);
  return () => { for (const [k, s, r] of kids) { [k.x, k.y] = spot(i, ...s); k.r = r + i.r - r0; paint(k); } };
}
function moveItem(e, i) {
  const p = at(e), from = [i.x, i.y], follow = carry(i), wasEditing = editing === i.id;
  if (!wasEditing) endEdit();
  if (sel !== i.id) select(i.id);
  drag(e, ev => {
    const q = inside(ev);
    i.x = Math.max(20, from[0] + q.x - p.x); i.y = Math.max(20, from[1] + q.y - p.y);
    follow(); paint(i); paintStrings(); select(i.id);
  }, (moved, ev) => {
    if (moved) { front(i); stick(i); render(); if (!wasEditing) commit(); else save(); }
    else if (i.type === 'note' && !wasEditing) edit(i.id, ev);
  }, true);
}
function resize(e, i, h) {
  const p = at(e), o = { ...i }, follow = carry(i);
  if (h === 'turn') return drag(e, ev => {
    const q = at(ev); let r = Math.atan2(q.y - i.y, q.x - i.x) * 180 / Math.PI + 90;
    r = ((r + 540) % 360) - 180; i.r = ev.shiftKey ? Math.round(r / 15) * 15 : Math.abs(r) < 3 ? 0 : Math.round(r * 10) / 10;
    follow(); paint(i); paintStrings(); select(i.id);
  }, () => { if (!editing) commit(); else save(); });
  const sx = h.includes('e') ? 1 : h.includes('w') ? -1 : 0, sy = h.includes('s') ? 1 : h.includes('n') ? -1 : 0;
  const keep = sx && sy && i.type !== 'note', min = i.type === 'sticker' ? 14 : i.type === 'note' ? 80 : 40;
  const [ax, ay] = spot(o, .5 - sx / 2, .5 - sy / 2);
  drag(e, ev => {
    const q = inside(ev), [dx, dy] = turn(q.x - p.x, q.y - p.y, -o.r);
    let w = o.w + dx * sx, ht = o.h + dy * sy;
    if (keep) { const k = Math.max((w / o.w * o.w ** 2 + ht / o.h * o.h ** 2) / (o.w ** 2 + o.h ** 2), min / Math.min(o.w, o.h)); w = o.w * k; ht = o.h * k; }
    i.w = Math.max(min, w); i.h = Math.max(min, ht);
    const [cx, cy] = turn(sx * i.w / 2, sy * i.h / 2, o.r); i.x = ax + cx; i.y = ay + cy;
    follow(); paint(i); paintStrings(); select(i.id);
  }, () => { if (!editing) commit(); else save(); }, true);
}
const itemAt = e => { const n = document.elementsFromPoint(e.clientX, e.clientY).map(k => k.closest?.('.item')).find(Boolean); return n && get(n.dataset.id); };

$('#stage').addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  closePop(); closePanel();
  if (stringing) return pull(e);
  const h = e.target.dataset?.h; if (h && get(sel)) { e.preventDefault(); return resize(e, get(sel), h); }
  const s = e.target.closest('#strings g'); if (s) { endEdit(); if (e.target.dataset.end) return moveEnd(e, isString(s.dataset.id), e.target.dataset.end); return select(s.dataset.id); }
  const n = e.target.closest('.item');
  if (!n) {
    endEdit(); select(null); const x = view.scrollLeft, y = view.scrollTop;
    // Pulling the empty board along, when there's more of it than fits.
    if (document.body.classList.contains('roomy')) drag(e, ev => { document.body.classList.add('pulling'); view.scrollTo(x + e.clientX - ev.clientX, y + e.clientY - ev.clientY); }, () => document.body.classList.remove('pulling'));
    return;
  }
  if (editing === n.dataset.id && e.target.closest('.text')) return;
  e.preventDefault(); moveItem(e, get(n.dataset.id));
});
$('#stage').addEventListener('dblclick', e => { if (!stringing && !e.target.closest('.item, #sel, #strings g')) { const p = at(e); newNote({ x: Math.max(115, Math.min(p.x, seen().r - 115)), y: p.y + 70 }); } });

// ---- strings ----
const stringStyle = { color: '#c9302c', w: 3, slack: .14 };
/** Warm lights are soft and steady until asked to twinkle. */
function setKind(s, k) { delete s.kind; delete s.still; if (k !== 'plain') s.kind = k; if (k === 'warm') s.still = true; }
function kindsBar() {
  $('#kinds').replaceChildren(...Object.entries(KINDS).map(([k, t]) => el('button', { 'aria-pressed': String(k === (stringStyle.kind ?? 'plain')), onclick: e => { setKind(stringStyle, k); mark(e.currentTarget); paintStrings(); } }, el('span', { class: 'kind ' + k }), t)));
}
function string(on) {
  endEdit(); select(null); stringing = on ? {} : null; if (on && !['save', 'problem', 'busy'].includes(toastIs)) toast();
  document.body.classList.toggle('stringing', on); $('[data-do=string]').setAttribute('aria-pressed', on);
  hint(on ? 'Click where it starts, then where it ends. Anywhere will do: the bare board, a picture, a note, a pin or another string. Esc to stop.' : ''); $('#kinds').hidden = !on; if (on) kindsBar();
  paintStrings();
}
function end(i, p) { if (!i) return { x: p.x, y: p.y }; const hold = DRAWN[i.kind]?.hold, [u, v] = hold || share(i, p.x, p.y); return { id: i.id, u, v }; }
/** Whether a string hangs, by way of others, from the one called `from`. */
const hangs = (s, from, by = []) => s.id === from || !by.includes(s.id) && [s.a, s.b].some(e => { const k = e.id && isString(e.id); return k && hangs(k, from, [...by, s.id]); });
/** What a string would be tied to here. `mine` is the string being moved: it can't hang from itself. */
function hook(e, mine) {
  const i = itemAt(e), p = inside(e); if (i?.type === 'sticker') return end(i, p);
  let best = null, near = 10;
  for (const s of board.strings) {
    if (mine && hangs(s, mine)) continue;
    const a = tip(s.a), b = tip(s.b); if (!a || !b) continue;
    const off = t => { const q = along(a, b, s.slack, t); return Math.hypot(q[0] - p.x, q[1] - p.y); };
    let t = 0; for (let k = 1; k <= 60; k++) if (off(k / 60) < off(t)) t = k / 60;
    for (let step = 1 / 120; step > 1e-4; step /= 2) for (const k of [t - step, t + step]) if (k >= 0 && k <= 1 && off(k) < off(t)) t = k;
    if (off(t) < near) { near = off(t); best = { id: s.id, t: Math.round(t * 1e4) / 1e4 }; }
  }
  return best ?? end(i, p);
}
function pull(e) {
  e.preventDefault(); const to = hook(e), p = at(e);
  if (stringing.from) { if (apart(to, stringing.from)) tie(to); return; }
  stringing.from = to; stringing.a = tip(stringing.from); stringing.b = [p.x, p.y]; paintStrings();
  drag(e, reach, (moved, ev) => { if (!moved || !stringing?.from) return; const b = hook(ev); if (apart(b, stringing.from)) tie(b); }, true);
}
/** Two ends too close together would make a string nobody could see or pick up again. */
const apart = (a, b) => { const p = tip(a), q = tip(b); return Math.hypot(p[0] - q[0], p[1] - q[1]) > 12; };
/** Drags one end of a string somewhere else: onto something, another string, or the board. */
function moveEnd(e, s, which) {
  e.preventDefault(); const before = s[which]; select(s.id);
  drag(e, ev => { s[which] = hook(ev, s.id); paintStrings(); placeCtx(); }, (moved, ev) => {
    if (!moved) return;
    s[which] = hook(ev, s.id);
    if (!apart(s.a, s.b)) s[which] = before;
    paintStrings(); placeCtx(); commit();
  }, true);
}
function tie(b) {
  const s = { id: id(), a: stringing.from, b, ...stringStyle };
  board.strings.push(s); string(false); select(s.id); commit();
}
function reach(e) { if (stringing?.from) { stringing.b = tip(hook(e)); paintStrings(); } }
addEventListener('pointermove', reach);

// ---- pictures ----
const BIG = 2560;
/** Drawings have no size in dots, so they're drawn once, large enough. */
async function drawing(blob) {
  const i = new Image(), url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
  try { i.src = url; await i.decode(); const w = i.naturalWidth || 300, h = i.naturalHeight || 300, k = 1200 / Math.max(w, h), c = new OffscreenCanvas(Math.max(1, w * k), Math.max(1, h * k)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.transferToImageBitmap(); } finally { URL.revokeObjectURL(url); }
}
/** A photo straight from a camera is far larger than any screen, and a few of them would slow the board. */
/** What can be kept as it is. Anything else is redrawn. */
const KEPT = [/^\x89PNG/, /^\xff\xd8\xff/, /^GIF8/, /^RIFF....WEBP/s, /^....ftypavi[fs]/s];
async function prepare(blob) {
  const head = await blob.slice(0, 512).text(), start = String.fromCharCode(...new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
  const name = blob.name ? `"${blob.name}"` : 'That';
  let pic = await createImageBitmap(blob).catch(() => null), redraw = !KEPT.some(k => k.test(start));
  if (!pic && /<svg|<\?xml/i.test(head)) pic = await drawing(blob).catch(() => null);
  else if (!pic) {
    // Everything the browser doesn't know: iPhone photos, camera RAW, Photoshop and so on.
    const r = await fetch('/api/convert?' + (/\.(\w+)$/.exec(blob.name)?.[1] ?? ''), { method: 'POST', body: blob });
    if (!r.ok) { const { error } = await r.json(); throw new Error(error.startsWith("isn't") ? `${name} ${error}` : error); }
    blob = await r.blob(); pic = await createImageBitmap(blob);
  }
  if (!pic) throw new Error(`${name} isn't a picture Corkboard can show. If another program can open it, save it there as a JPG or PNG.`);
  const { width: w, height: h } = pic, k = BIG / Math.max(w, h);
  if (!redraw && (k >= 1 || /^GIF8/.test(start))) return { blob, w, h };
  const m = Math.min(1, k), c = new OffscreenCanvas(Math.round(w * m), Math.round(h * m)), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, c.width, c.height);
  return { blob: await c.convertToBlob({ type: 'image/webp', quality: .9 }), w: c.width, h: c.height };
}
async function keep(blob) { const p = await prepare(blob); return { ...p, name: (await api('picture', p.blob)).name }; }
function put({ name, w, h }, p) {
  const k = Math.min(1, 340 / w, 340 / h), s = seen();
  return add({ type: 'image', src: name, x: clamp(p.x, s.l + 20, s.r - 20), y: clamp(p.y, s.t + 20, s.b - 20), w: Math.max(40, w * k), h: Math.max(40, h * k), r: 0, frame: 'none' });
}
/** Stays until it's read: someone dragging a file in is looking at another window. */
const complain = text => toast(text, ['OK', () => {}], 'problem');
async function addFiles(files, p = middle()) {
  const wrong = []; let n = 0;
  if (files.some(f => f.size > 8e6 || !/\.(jpe?g|png|gif|webp)$/i.test(f.name))) toast(files.length > 1 ? 'Adding the pictures…' : 'Adding the picture…', null, 'busy');
  for (const f of files) try { put(await keep(f), { x: p.x + n * 34, y: p.y + n * 26 }); n++; } catch (e) { wrong.push(e.message); }
  if (wrong.length) complain(wrong.length > 1 ? `${wrong[0]} ${wrong.length - 1} more couldn't be added either.` : wrong[0]); else if (toastIs === 'busy') toast();
}
async function addUrl(url, p) {
  toast('Getting the picture…', null, 'busy');
  try {
    const r = await fetch('/api/fetch', { method: 'POST', body: url });
    if (!r.ok) throw new Error((await r.json()).error);
    const got = await keep(await r.blob()); toast(); put(got, p);
  } catch (e) { complain(e.message); }
}
/** A data: address in a page can't be fetched under the page's own rules, so it's unpacked here. */
const unpack = url => { const [head, body] = url.slice(5).split(/,(.*)/s), b = head.endsWith(';base64') ? atob(body) : decodeURIComponent(body); return new Blob([Uint8Array.from(b, c => c.charCodeAt(0))], { type: head.split(';')[0] }); };
let depth = 0;
const wants = e => [...e.dataTransfer.types].some(t => t === 'Files' || t === 'text/uri-list' || t === 'text/html');
addEventListener('dragenter', e => { depth++; if (wants(e)) document.body.classList.add('drop'); });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('drop'); } });
addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = wants(e) ? 'copy' : 'none'; });
addEventListener('drop', e => {
  e.preventDefault(); depth = 0; document.body.classList.remove('drop');
  const p = at(e), d = e.dataTransfer, files = [...d.files];
  if (files.length) return addFiles(files, p);
  const html = d.getData('text/html'), src = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src, url = src || d.getData('text/uri-list').split('\n').find(l => l && l[0] !== '#');
  if (!url) return toast('There was no picture in that.');
  if (url.startsWith('data:')) { try { addFiles([unpack(url)], p); } catch { toast('There was no picture in that.'); } } else addUrl(url.trim(), p);
});
addEventListener('paste', e => {
  const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); endEdit(); return addFiles(files); }
  if (editing) { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }
});
let picked = addFiles;
const choose = (then, multiple = true) => { picked = then; const f = $('#file'); f.multiple = multiple; f.value = ''; f.click(); };
$('#file').addEventListener('change', e => picked([...e.target.files]));

// ---- keyboard ----
addEventListener('keydown', e => {
  const ctrl = e.ctrlKey && !e.altKey, k = e.key.toLowerCase();
  if (k === 'escape') { if (!$('#arrange').hidden) return arrange(false); if (stringing) return string(false); if (popFor) return closePop(); if (panel) return closePanel(); if (editing) return endEdit(); return select(null); }
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (editing) {
    const list = ctrl && e.shiftKey && { Digit8: 'insertUnorderedList', Digit7: 'insertOrderedList' }[e.code];
    if (list) { e.preventDefault(); format(list); }
    // Tab puts a point under the one above it, and Shift+Tab takes it back.
    if (k === 'tab' && !ctrl && !e.altKey && getSelection().anchorNode?.parentElement?.closest('.text li')) { e.preventDefault(); format(e.shiftKey ? 'outdent' : 'indent'); }
    return;
  }
  if (ctrl && k === 'z') { e.preventDefault(); return e.shiftKey ? step(redo, undo) : step(undo, redo); }
  if (ctrl && k === 'y') { e.preventDefault(); return step(redo, undo); }
  const i = get(sel);
  if (sel && (k === 'delete' || k === 'backspace')) { e.preventDefault(); return remove(sel); }
  const page = { arrowleft: [-60, 0], arrowright: [60, 0], arrowup: [0, -60], arrowdown: [0, 60], pageup: [0, 80 - innerHeight], pagedown: [0, innerHeight - 80], home: [-FARTHEST, -FARTHEST], end: [0, FARTHEST] }[k];
  if (page && (!i || !k.startsWith('arrow')) && !panel) { e.preventDefault(); return view.scrollBy(...page); }
  if (!i) return;
  if (ctrl && k === 'd') { e.preventDefault(); return duplicate(i); }
  if (ctrl && i.type === 'note' && 'biu'.includes(k)) { e.preventDefault(); return format({ b: 'bold', i: 'italic', u: 'underline' }[k]); }
  if (k === 'enter' && i.type === 'note' && e.target === document.body) { e.preventDefault(); return edit(i.id); }
  const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (d && e.target.type !== 'range') { e.preventDefault(); const f = carry(i), n = e.shiftKey ? 20 : 2; i.x += d[0] * n; i.y += d[1] * n; f(); paint(i); paintStrings(); select(i.id); commit(); }
});

// ---- panels ----
let panel = null;
function closePanel() { panel = null; $('#panel').hidden = true; for (const b of $('#bar').children) b.hasAttribute('aria-expanded') && b.setAttribute('aria-expanded', 'false'); }
function openPanel(name) {
  closePanel(); panel = name; $(`[data-do=${name}]`)?.setAttribute('aria-expanded', 'true');
  $('#panel').replaceChildren(...{ stickers: stickersPanel, settings: settingsPanel, news: newsPanel }[name]()); $('#panel').hidden = false;
}
function stickersPanel() {
  const place = (kind, more, w, h) => { closePanel(); const p = middle(); add({ type: 'sticker', kind, x: p.x, y: p.y, w, h, r: 0, ...more }); };
  const drawn = Object.entries(GROUPS).flatMap(([title, names]) => [el('h2', { textContent: title }), el('div', { class: 'drawn' }, ...names.map(k => [k, DRAWN[k]]).map(([k, d]) => { const pic = el('div'); pic.innerHTML = d.svg(d.color); const n = (d.size || 1.15); return el('button', { title: d.name, 'aria-label': d.name, onclick: () => place(k, { color: d.color }, d.w * n, d.h * n) }, pic); }))]);
  return [...drawn, el('h2', { textContent: 'Emoji' }), el('div', { class: 'emojis' }, ...EMOJI.map(c => el('button', { textContent: c, onclick: () => place('emoji', { char: c }, 64, 64) }))), el('p', { textContent: 'Anything you put on a picture or note moves along with it.' })];
}
const seg = (options, now, pick) => el('div', { class: 'seg' }, ...options.map(([k, t]) => el('button', { textContent: t, 'aria-pressed': String(k === now), onclick: e => { mark(e.currentTarget); pick(k); } })));
let win = null;
function settingsPanel() {
  const b = board.bg, again = () => { background(); commit(); openPanel('settings'); };
  const picture = () => choose(async ([f]) => { if (!f) return; try { const p = await keep(f); Object.assign(board.bg, { image: p.name, style: 'image' }); background(); commit(); if (panel === 'settings') openPanel('settings'); } catch (e) { complain(e.message); } }, false);
  const see = el('output', { textContent: Math.round(b.opacity * 100) + '%' });
  const out = [el('h2', { textContent: 'Background' }), seg([['cork', 'Cork'], ['plain', 'Plain colour'], ['image', 'Picture']], b.style, k => { if (k === 'image' && !b.image) { picture(); return openPanel('settings'); } b.style = k; again(); })];
  if (b.style === 'image') out.push(el('div', { class: 'row' }, seg([['cover', 'Fill'], ['contain', 'Fit'], ['tile', 'Tile']], b.fit, k => { b.fit = k; background(); commit(); }), el('button', { class: 'plain', textContent: 'Choose another', onclick: picture })));
  const sw = colours(BOARDS, b.color, c => { b.color = c; background(); }, commit); sw.style.marginTop = '10px'; sw.style.gridTemplateColumns = 'repeat(13, 25px)'; sw.style.gap = '3px';
  if (b.style !== 'image' || b.fit === 'contain') out.push(sw);
  out.push(el('label', { class: 'row' }, 'Opacity', el('input', { type: 'range', min: 0, max: 100, value: b.opacity * 100, oninput: e => { b.opacity = e.target.value / 100; see.textContent = e.target.value + '%'; background(); }, onchange: commit }), see));
  out.push(el('h2', { textContent: 'Border' }), seg([['none', 'None'], ['wood', 'Wood'], ['plain', 'Plain']], b.frame, k => { b.frame = k; again(); }));
  if (b.frame !== 'none') {
    const fc = colours(FRAMES, b.frameColor, c => { b.frameColor = c; background(); }, commit); fc.style.cssText = 'margin:10px 0;gap:3px;grid-template-columns:repeat(13,25px)';
    out.push(fc, seg([[8, 'Thin'], [16, 'Medium'], [28, 'Wide']], b.frameWidth, k => { b.frameWidth = k; background(); commit(); }));
  }
  if (win) {
    const s = win.screens, x0 = Math.min(...s.map(m => m.work.x)), y0 = Math.min(...s.map(m => m.work.y)), k = Math.min(360 / (Math.max(...s.map(m => m.work.x + m.work.w)) - x0), 70 / (Math.max(...s.map(m => m.work.y + m.work.h)) - y0));
    out.push(el('h2', { textContent: 'Where the board goes' }));
    if (s.length > 1) out.push(el('div', { class: 'screens' }, ...s.map((m, n) => el('button', { textContent: m.main ? 'Main' : n + 1, 'aria-label': `Screen ${n + 1}`, 'aria-pressed': String(m.name === win.on), style: `left:${(m.work.x - x0) * k}px;top:${(m.work.y - y0) * k}px;width:${m.work.w * k - 4}px;height:${m.work.h * k - 4}px`, onclick: () => native({ do: 'place', screen: m.name, mode: win.mode === 'icons' ? 'icons' : 'fill' }) }))));
    out.push(seg([['fill', 'Whole screen'], ['icons', 'Leave room for icons'], ['custom', 'Move or resize']], win.mode, k => k === 'custom' ? arrange(true) : native({ do: 'place', screen: win.on, mode: k })));
    out.push(el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: win.startup, onchange: async e => { try { win = await api('startup', String(e.target.checked)); } catch (x) { toast(x.message); } } }), 'Open when my PC turns on'));
    out.push(el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: win.auto, onchange: async e => { try { win = await api('auto', String(e.target.checked)); } catch (x) { toast(x.message); } } }), 'Install new versions automatically'), versionRow());
  }
  out.push(el('p', { textContent: 'Everything on the board is saved automatically.' }));
  return out;
}
window.onScreens = async () => { win = await api('window'); if (panel === 'settings') openPanel('settings'); };
$('#bar').addEventListener('click', e => {
  const what = e.target.closest('button')?.dataset.do; if (!what) return;
  const open = panel; closePanel(); closePop();
  if (what !== 'string' && stringing) string(false);
  if (what === 'note') newNote();
  if (what === 'image') choose(f => addFiles(f));
  if (what === 'string') string(!stringing);
  if ((what === 'stickers' || what === 'settings') && open !== what) { endEdit(); select(null); openPanel(what); }
});
window.onTray = a => { away(false); wake(); if (a === 'Note') newNote(); if (a === 'Settings') openPanel('settings'); };

// ---- moving the board itself ----
async function arrange(on) {
  endEdit(); select(null); closePanel(); document.body.classList.toggle('arranging', on);
  const a = $('#arrange'); a.hidden = !on; if (!on) return;
  win = await api('window');
  a.replaceChildren(el('div', {}, 'Drag to move the board. Pull an edge to resize it.', el('br'), el('button', { textContent: 'Done', onclick: () => arrange(false) })), ...Object.keys(ANGLE).map(h => { const b = el('b', { class: h }); b.dataset.h = h; return b; }));
}
for (const c of ['#arrange', '#edges', '#grip']) $(c).addEventListener('pointerdown', e => {
  if (e.target.tagName === 'BUTTON' || e.button || !win) return;
  e.preventDefault(); if (c !== '#arrange') { endEdit(); select(null); closePanel(); }
  const h = e.target.dataset.h || '', o = { ...win.at }, p = [e.screenX, e.screenY]; let now = o, wait = 0;
  const send = done => native({ do: 'bounds', at: now, done });
  drag(e, ev => {
    // Screen positions, since the board moves under the pointer.
    const dx = Math.round((ev.screenX - p[0]) * devicePixelRatio), dy = Math.round((ev.screenY - p[1]) * devicePixelRatio);
    now = { ...o };
    if (!h) { now.x += dx; now.y += dy; }
    if (h.includes('e')) now.w = Math.max(360, o.w + dx);
    if (h.includes('s')) now.h = Math.max(260, o.h + dy);
    if (h.includes('w')) { now.w = Math.max(360, o.w - dx); now.x = o.x + o.w - now.w; }
    if (h.includes('n')) { now.h = Math.max(260, o.h - dy); now.y = o.y + o.h - now.h; }
    wait ||= requestAnimationFrame(() => { wait = 0; send(false); });
  }, async moved => { cancelAnimationFrame(wait); if (moved) { send(true); await new Promise(r => setTimeout(r, 120)); win = await api('window'); } });
});

// ---- messages, and keeping out of the way ----
let toastIs = '', toastTimer = 0;
const STAY = ['save', 'update', 'news', 'problem'];
/** `buttons` is one or more of [text, what it does]. */
function toast(text, buttons, kind = '') {
  clearTimeout(toastTimer); toastIs = text ? kind : ''; const t = $('#toast'); t.hidden = !text; if (!text) return;
  const all = !buttons ? [] : Array.isArray(buttons[0]) ? buttons : [buttons];
  t.replaceChildren(text, ...all.map(([label, fn]) => el('button', { textContent: label, onclick: () => { toast(); fn(); } })));
  if (!STAY.includes(kind)) toastTimer = setTimeout(toast, kind === 'busy' ? 60000 : 7000);
}
// ---- new versions ----
window.onUpdate = async () => {
  win = await api('window');
  toast(`Corkboard ${win.ready} is ready.`, [['Restart now', () => leave('restart')], ['Later', () => {}]], 'update');
  if (panel === 'settings') openPanel('settings');
};
function showNews() {
  const seen = () => api('seen').then(w => { win = w; }, () => {});
  toast(`Corkboard has been updated to ${win.version}.`, [["What's new", () => { endEdit(); select(null); openPanel('news'); seen(); }], ['Close', seen]], 'news');
}
const newsPanel = () => [el('h2', { textContent: `New in ${win.version}` }), el('ul', {}, ...win.news.map(n => el('li', { textContent: n })))];
function versionRow() {
  const state = el('span', { textContent: win.ready ? `Corkboard ${win.ready} is ready` : `Corkboard ${win.version}` });
  const b = win.ready ? el('button', { class: 'plain', id: 'restart', textContent: 'Restart now', onclick: () => leave('restart') })
    : el('button', { class: 'plain', id: 'check', textContent: 'Check for updates', onclick: async () => {
      b.disabled = true; state.textContent = 'Checking…';
      try { win = await api('check'); if (!win.ready) state.textContent = `Corkboard ${win.version} is the latest`; } catch (e) { state.textContent = e.message; }
      b.disabled = false;
    } });
  return el('div', { class: 'row', id: 'version' }, state, b);
}
function hint(text) { $('#hint').hidden = !text; $('#hint').textContent = text; }
let idle = 0;
function wake() {
  document.body.classList.remove('idle'); clearTimeout(idle);
  idle = setTimeout(() => { if (!panel && !stringing && board.items.length && !$('#bar').matches(':hover, :focus-within')) document.body.classList.add('idle'); }, 3500);
}
addEventListener('pointermove', wake); addEventListener('pointerdown', wake); addEventListener('keydown', wake);
let leaving = 0;
const away = on => { clearTimeout(leaving); if (!on) return document.body.classList.remove('away'); leaving = setTimeout(() => { if (!document.hasFocus() && document.activeElement?.type !== 'color') document.body.classList.add('away'); }, 400); };
addEventListener('blur', () => { flush(); away(true); });
addEventListener('focus', () => away(false)); addEventListener('pointerdown', () => away(false), true); addEventListener('pointermove', () => { if (!sel) away(false); });
addEventListener('resize', () => { fit(true); select(sel); });
addEventListener('wheel', wake, { passive: true });
for (const [q, side, size, way, from] of [['#across', 'scrollLeft', 'offsetWidth', 'clientX', 'innerWidth'], ['#down', 'scrollTop', 'offsetHeight', 'clientY', 'innerHeight']]) $(q).addEventListener('pointerdown', e => {
  if (e.button) return;
  e.preventDefault(); const was = view[side], all = $('#stage')[size], have = window[from], bar = $(q), gap = parseFloat(bar.style[side === 'scrollLeft' ? 'bottom' : 'right']), track = have - gap * 2 - 14 - bar[size];
  drag(e, ev => { view[side] = was + (ev[way] - e[way]) * (all - have) / Math.max(1, track); }, () => {});
});

// ---- start ----
const got = await api('board');
board = got.board || fresh();
board.strings ??= []; board.bg = { ...fresh().bg, frame: 'none', ...board.bg };
last = JSON.stringify(board);
render(); wake();
if (!got.board) save();
if (got.backup) toast('The last save was damaged, so this is the board from a little earlier.');
win = await api('window'); if (panel === 'settings') openPanel('settings');
if (win.ready) window.onUpdate(); else if (win.news.length) showNews();
