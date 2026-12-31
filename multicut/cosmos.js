// The variation space: every cut of the explainer is a point of light in 3D. Cuts that keep similar lines sit close together
// (their positions are the first three principal components of which lines they keep), colour is the focus, size is the length.
// The chosen cut plays in the player; a few other cuts drift out of the cluster and settle beside the player as suggestions.
import * as THREE from './vendor/three.module.min.js';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/jsm/postprocessing/OutputPass.js';

const BASE = '/multicut/walkthrough/';
const $ = (id) => document.getElementById(id);
const fmt = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const [V, N, F] = await Promise.all(['variations.json', 'v3dub.json', 'focus.json'].map((f) => fetch(BASE + f).then((r) => r.json())));
const COL = { general: '#a78bfa', math: '#38bdf8', evaluation: '#fbbf24', demos: '#f472b6' };
const NAME = F.names;
const cells = V.cells.map((c) => ({ ...c, key: `${c.audience}|${c.duration}`, set: new Set(c.lines) }));
const byKey = Object.fromEntries(cells.map((c) => [c.key, c]));
const titleOf = (c) => `${NAME[c.audience]} · ${c.duration}`;   // one naming scheme everywhere: focus · length

// ---- positions: PCA of the cuts' line-membership vectors (duration-weighted), by power iteration
const ids = N.lines.map((l) => l.id);
const dur = {}; N.lines.forEach((l, i) => { dur[l.id] = (i + 1 < N.lines.length ? N.lines[i + 1].start : l.end) - l.start; });
const X = cells.map((c) => ids.map((id) => (c.set.has(id) ? Math.sqrt(dur[id]) : 0)));
const mean = ids.map((_, j) => X.reduce((a, r) => a + r[j], 0) / X.length);
X.forEach((r) => r.forEach((v, j) => { r[j] = v - mean[j]; }));
const comps = [];
for (let k = 0; k < 3; k++) {
  let v = ids.map((_, j) => Math.sin(j * 1.7 + k * 3.1) + 0.01);
  for (let it = 0; it < 60; it++) {
    const w = ids.map(() => 0);
    X.forEach((r) => { const d = r.reduce((a, x, j) => a + x * v[j], 0); r.forEach((x, j) => { w[j] += d * x; }); });
    comps.forEach((u) => { const d = w.reduce((a, x, j) => a + x * u[j], 0); w.forEach((_, j) => { w[j] -= d * u[j]; }); });
    const n = Math.hypot(...w) || 1; v = w.map((x) => x / n);
  }
  comps.push(v);
}
const P = X.map((r) => comps.map((u) => r.reduce((a, x, j) => a + x * u[j], 0)));
const ext = [0, 1, 2].map((k) => Math.max(...P.map((p) => Math.abs(p[k]))) || 1);
cells.forEach((c, i) => { c.pos = new THREE.Vector3(P[i][0] / ext[0] * 15, P[i][1] / ext[1] * 6.5, P[i][2] / ext[2] * 6 - 8); });   // the backdrop sits behind the player   // wide enough that the cluster reaches past the player on every side

// ---- the scene: drifting particles, and every cut as a small video card floating among them
const canvas = $('cosmos'), film = $('film');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
const scene = new THREE.Scene(); scene.background = new THREE.Color('#050508');
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const CAM_END = new THREE.Vector3(0, 0, 22), CAM_START = new THREE.Vector3(0, 1.5, 44);
camera.position.copy(CAM_START);
const world = new THREE.Group(); scene.add(world);
// particles: a slow drifting field, a little brighter near the middle
const NP = 2600, dust = new THREE.BufferGeometry(), dp = new Float32Array(NP * 3), dv = new Float32Array(NP * 3);
for (let i = 0; i < NP; i++) {
  const r = Math.pow(Math.random(), 0.6) * 26, a = Math.random() * Math.PI * 2, b = (Math.random() - 0.5) * Math.PI;
  dp[3 * i] = Math.cos(a) * Math.cos(b) * r * 1.4; dp[3 * i + 1] = Math.sin(b) * r * 0.55; dp[3 * i + 2] = Math.sin(a) * Math.cos(b) * r;
  dv[3 * i] = (Math.random() - 0.5) * 0.08; dv[3 * i + 1] = (Math.random() - 0.5) * 0.05; dv[3 * i + 2] = (Math.random() - 0.5) * 0.08;
}
dust.setAttribute('position', new THREE.BufferAttribute(dp, 3));
const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); const r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,0.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
world.add(new THREE.Points(dust, new THREE.PointsMaterial({ size: 0.2, map: dotTex, color: 0xc4b5fd, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));
// every cut is a star among the particles: a point of light no bigger than the dust. Only when a cut comes forward does
// its star open into a thin glowing pane with its poster.
const loader = new THREE.TextureLoader();
const TITLE = BASE + 'variations/title_poster.jpg?v=31dec';
const titleTex = loader.load(TITLE); titleTex.colorSpace = THREE.SRGBColorSpace;   // a travelling pane turns into the title slide as it reaches the player
const CW = 2.2, CH = CW * 9 / 16;
cells.forEach((c) => {
  const col = new THREE.Color(COL[c.audience]);
  const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: new THREE.Color(0xc4b5fd).lerp(col, 0.35), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  star.scale.setScalar(0.22); star.position.copy(c.pos); world.add(star);
  const g = new THREE.Group();
  // a fine rim in the focus colour, bright enough that the bloom turns it into the pane's glow
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(CW + 0.05, CH + 0.05), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.24 / Math.max(0.05, 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b)), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  halo.position.z = -0.005;
  const tex = loader.load(BASE + c.poster); tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  const tface = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH), new THREE.MeshBasicMaterial({ map: titleTex, transparent: true, opacity: 0, depthWrite: false }));
  tface.position.z = 0.003;
  g.add(halo, face, tface); g.scale.setScalar(0.001);
  g.position.copy(c.pos); g.userData = { c, col, base: 0.001, phase: Math.random() * 6.28, face, edge: halo, tface, star, bloom: 0, glow: 0, hs: 1, vis: 1, held: false, hold: 0 };
  c.card = g; c.home = c.pos.clone(); c.at = c.pos.clone(); world.add(g);
});
// bloom: only the brightest things (stars, rims, the travelling star) glow; the posters stay crisp
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.0, 0.6, 1.0); composer.addPass(bloom);
// a wide soft knee: the glow grows in proportion to the rim's brightness instead of switching on at the threshold
bloom.highPassUniforms['smoothWidth'].value = 1.8;
composer.addPass(new OutputPass());
// rim brightness by luminance, not by colour: yellow and violet glow the same amount at the same setting
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const GLOW = { demos: 0.7 };   // pink reads stronger than its luminance, so it glows a little less
function rim(u, L) { const k = L > 0.3 ? 0.24 + (L - 0.24) * (GLOW[u.c.audience] || 1) : L; u.edge.material.color.copy(u.col).multiplyScalar(k / Math.max(0.05, lum(u.col))); }
function resize() {
  const r = film.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); composer.setSize(r.width, r.height);
  camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(film); resize();

// ---- the player
const video = $('video'), player = $('player'), bar = $('bar2'), fill = $('fill'), knob = $('knob'), tip = $('tip');
const PLAY = '<path d="M8 5v14l11-7z"/>', PAUSE = '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>';
let cur = null, spans = [];
const setIcon = () => { const playing = !video.paused && !video.ended; $('ppi').innerHTML = playing ? PAUSE : PLAY; player.classList.toggle('playing', playing); };
const toggle = () => { if (video.paused || video.ended) video.play().catch(() => {}); else video.pause(); };
$('pp').onclick = toggle; $('big').onclick = toggle; video.onclick = toggle;
['play', 'pause', 'ended'].forEach((e) => video.addEventListener(e, setIcon));
$('mute').onclick = () => { video.muted = !video.muted; $('mute').style.opacity = video.muted ? 0.4 : 0.85; };
$('fs').onclick = () => {
  // iPhone Safari cannot put a page element in fullscreen, only the video itself
  if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  const go = player.requestFullscreen || player.webkitRequestFullscreen;
  if (go) { Promise.resolve(go.call(player)).catch(() => { if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); }); }
  else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
};
// the stretches of a focus cut that are about its topic, in the cut's own time
function focusSpans(c) {
  const lines = F.focus[c.audience]; if (!lines) return [];
  const keep = ids.filter((id) => c.set.has(id)); const out = [];
  keep.forEach((id, i) => {
    if (!lines.includes(id) || c.starts[id] == null) return;
    const s = c.starts[id], e = i + 1 < keep.length && c.starts[keep[i + 1]] != null ? c.starts[keep[i + 1]] : c.seconds;
    const last = out[out.length - 1]; if (last && Math.abs(last[1] - s) < 0.3) last[1] = e; else out.push([s, e]);
  });
  return out;
}
function show(c, play) {
  if (!c || c === cur) { if (play) video.play().catch(() => {}); return; }
  cur = c; video.src = BASE + c.file; video.poster = TITLE;   // every cut opens on the title slide
  const col = COL[c.audience];
  $('now').innerHTML = `<i style="--c:${col}"></i>${titleOf(c)}`;
  spans = focusSpans(c);
  bar.querySelectorAll('.hl').forEach((e) => e.remove());
  spans.forEach(([s, e]) => { const d = document.createElement('div'); d.className = 'hl'; d.style.cssText = `left:${(100 * s / c.seconds).toFixed(2)}%;width:${(100 * (e - s) / c.seconds).toFixed(2)}%;--c:${col}`; bar.insertBefore(d, fill); });
  $('tdur').textContent = '/ ' + fmt(Math.round(c.seconds)); $('tcur').textContent = '0:00'; fill.style.width = '0';
  if (play) video.play().catch(() => {}); setIcon();
  pickNear(); if (typeof markGrid === 'function') markGrid();
  try { history.replaceState(null, '', '#' + c.name.replace(/_/g, '-')); } catch (e) {}
}
video.addEventListener('timeupdate', () => {
  const f = video.currentTime / (video.duration || (cur ? cur.seconds : N.length) || 1);
  fill.style.width = (100 * f) + '%'; knob.style.left = (100 * f) + '%'; $('tcur').textContent = fmt(video.currentTime);
});
function seek(e) { const r = bar.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); video.currentTime = f * (video.duration || cur.seconds); }
let drag = false;
bar.addEventListener('pointerdown', (e) => { drag = true; seek(e); bar.setPointerCapture(e.pointerId); });
bar.addEventListener('pointermove', (e) => {
  const r = bar.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); const t = f * (cur ? cur.seconds : 0);
  const inSpan = spans.some(([s, e2]) => t >= s && t < e2);
  tip.innerHTML = fmt(t) + (inSpan ? `<span>${F.topics[cur.audience]}</span>` : ''); tip.style.left = (f * 100) + '%'; tip.classList.add('on');
  if (drag) seek(e);
});
bar.addEventListener('pointerup', () => { drag = false; }); bar.addEventListener('pointerleave', () => tip.classList.remove('on'));
video.addEventListener('ended', () => { setIcon(); });

// ---- suggestions: four cards leave the space and settle beside the player
let near = [];
function pickNear() {
  // beside the player: the short one (30 s) and the three focus versions at the playing length
  const want = [];
  const add = (k) => { const c = byKey[k]; if (c && c !== cur && !want.includes(c)) want.push(c); };
  // always the same few: the 30 s general cut and the 5-minute cuts (the general one when another is playing)
  add('general|30 s'); ['evaluation', 'math', 'demos'].forEach((a) => add(`${a}|5 min`)); add('general|5 min');
  near = want.slice(0, 4);
  const sg = $('sugg');   // phones: the same choices as buttons under the player
  if (sg) {
    sg.innerHTML = near.map((c) => `<button data-key="${c.key}" style="--c:${COL[c.audience]}"><i></i>${titleOf(c)}</button>`).join('');
    sg.onclick = (e) => { const b = e.target.closest('button'); if (b) show(byKey[b.dataset.key], true); };
  }
}
// a screen point (px, relative to the film) at a given distance from the camera, in world-local coordinates
function screenToLocal(x, y, dist) {
  const fr = film.getBoundingClientRect();
  const ndc = new THREE.Vector3((x / fr.width) * 2 - 1, -(y / fr.height) * 2 + 1, 0.5); ndc.unproject(camera);
  const p = camera.position.clone().add(ndc.sub(camera.position).normalize().multiplyScalar(dist));
  return world.worldToLocal(p);
}
const SIDE_DIST = 14;
function sideTarget(i) {
  const wr = $('stagewrap').getBoundingClientRect(), fr = film.getBoundingClientRect();
  const right = i % 2 === 0, row = Math.floor(i / 2);
  const gapR = fr.right - wr.right, gapL = wr.left - fr.left;
  const x = right ? (wr.right - fr.left) + gapR * 0.5 : (wr.left - fr.left) - gapL * 0.5;
  const y = (wr.top - fr.top) + wr.height * (row === 0 ? 0.3 : 0.7);
  return screenToLocal(x, y, SIDE_DIST);
}
// how big a card has to be (in world units at a distance) to span a width in pixels
const worldPerPx = (dist) => 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / film.getBoundingClientRect().height;
const narrow = () => film.getBoundingClientRect().width < 900;

// ---- hover and click on the four cards
const ray = new THREE.Raycaster(); const mouse = new THREE.Vector2(-9, -9); let hover = null, mouseIn = false;
film.addEventListener('pointermove', (e) => { const r = film.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); mouseIn = !e.target.closest('.player'); });
film.addEventListener('pointerleave', () => { mouseIn = false; });
film.addEventListener('click', (e) => { if (e.target.closest('.player')) return; const r = film.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); mouseIn = true; hover = pick() || hover; if (hover) { flyIn(hover); } });
function pick() {
  if (!mouseIn || narrow() || intro.on) return null;
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(near.map((c) => c.card.userData.face), false)[0];
  return hit ? near.find((c) => c.card.userData.face === hit.object) : null;
}

// ---- the intro, and the same flight whenever a card is chosen: the card flies to the player and becomes the video
const intro = { on: false, t: 0, card: null, from: null, fromScale: 1, target: null };
function playerTarget() {
  const wr = $('player').getBoundingClientRect(), fr = film.getBoundingClientRect(), dist = 12;
  const cx = (wr.left + wr.width / 2) - fr.left, cy = (wr.top + wr.height / 2) - fr.top;
  return { pos: screenToLocal(cx, cy, dist), scale: (wr.width * worldPerPx(dist)) / CW };
}
function flyIn(c, first) {
  intro.on = true; intro.t = 0; intro.card = c; intro.first = !!first;
  const u = c.card.userData; u.held = false;
  intro.from = c.card.position.clone(); intro.fromScale = Math.max(c.card.scale.x, 0.02);
  intro.fromFace = u.face.material.opacity; intro.fromEdge = u.edge.material.opacity; intro.fromStar = u.star.material.opacity; intro.fromStarS = u.star.scale.x;
  player.classList.add('hidden');
  if (!first) show(c, false);
}
const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// phones get no 3D space: just the player and the version buttons under it
const phone = window.matchMedia && window.matchMedia('(max-width: 899px)').matches;
if (phone) { canvas.style.display = 'none'; film.classList.add('flat'); }

// ---- the loop
const clock = new THREE.Clock(); let rot = 0, introStarted = false, introDone = false;
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
function frame() {
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  rot += dt * 0.05; world.rotation.y = rot * 0.6 + Math.sin(t * 0.07) * 0.15; world.rotation.x = Math.sin(t * 0.05) * 0.08;
  // the camera drifts in from far away the first time the space is seen
  camera.position.lerp(introStarted ? CAM_END : CAM_START, 1 - Math.exp(-dt * 0.9)); camera.lookAt(0, 0, 0);
  world.updateMatrixWorld(true);
  // particles drift and wrap
  const pa = dust.attributes.position.array;
  for (let i = 0; i < NP * 3; i++) { pa[i] += dv[i] * dt; if (pa[i] > 32) pa[i] -= 64; else if (pa[i] < -32) pa[i] += 64; }
  dust.attributes.position.needsUpdate = true;
  const showNear = introDone && !narrow() && !intro.on;   // the suggestions come out only once the video has landed
  if (intro.on) intro.t += dt / (intro.first ? 2.4 : 1.3);
  const facing = world.quaternion.clone().invert().multiply(camera.quaternion);
  const k1 = (r) => 1 - Math.exp(-dt * r);   // frame-rate independent easing toward a target
  cells.forEach((c) => {
    const g = c.card, u = g.userData, k = near.indexOf(c), fly = intro.on && intro.card === c;
    u.glow += ((c === hover && !fly ? 1 : 0) - u.glow) * k1(5.5);
    u.hs += ((c === hover ? 1.08 : 1) - u.hs) * k1(5);
    if (fly) {
      // the star swells, then opens into the pane and travels to the player; everything starts from where it was
      const pt = playerTarget(), e = ease(Math.min(1, intro.t));
      c.at.copy(intro.from).lerp(pt.pos, e); g.position.copy(c.at); g.quaternion.copy(facing);
      g.scale.setScalar(intro.fromScale + (pt.scale - intro.fromScale) * e);
      u.face.material.opacity = intro.fromFace + (1 - intro.fromFace) * Math.min(1, e * 2.5);
      const tt = Math.max(0, Math.min(1, (e - 0.35) / 0.5)); u.tface.material.opacity = tt * tt * (3 - 2 * tt);
      u.edge.material.opacity = intro.fromEdge + (1 - intro.fromEdge) * Math.min(1, e * 2.5); rim(u, 0.24 + 1.34 * u.glow * u.glow * (3 - 2 * u.glow));
      u.star.position.copy(c.at); u.star.scale.setScalar(intro.fromStarS + 2.0 * Math.sin(Math.PI * Math.min(1, e * 1.6)) * intro.fromStar); u.star.material.opacity = intro.fromStar * Math.max(0, 1 - e * 1.4);
      u.vis = 1; return;
    }
    if (u.held) {
      // the playing cut's pane stays behind the player, a little inside its edges, so only its rim's glow spills out around the player;
      // when another cut is chosen it dims away and the cut returns to the space as a star
      u.hold += ((c === cur ? 1 : 0) - u.hold) * k1(c === cur ? 1.6 : 3);
      const pt = playerTarget(); g.position.copy(pt.pos); g.scale.setScalar(pt.scale * 0.93); g.quaternion.copy(facing);
      u.face.material.opacity = Math.max(0, u.face.material.opacity - dt * 1.2) * (c === cur ? 1 : 0.9); u.tface.material.opacity = u.face.material.opacity;
      u.edge.material.opacity = Math.min(1, u.hold * 1.5); rim(u, 0.24 + 0.74 * u.hold * u.hold * (3 - 2 * u.hold));
      u.star.material.opacity = 0;
      if (c !== cur && u.hold < 0.02) { u.held = false; c.at.copy(c.home); u.bloom = 0; g.scale.setScalar(0.001); u.star.position.copy(c.home); u.vis = 0; u.face.material.opacity = 0; u.tface.material.opacity = 0; u.edge.material.opacity = 0; }
      return;
    }
    const out = k >= 0 && showNear;
    u.vis += ((c === cur ? 0 : 1) - u.vis) * k1(2);
    const target = out ? sideTarget(k) : c.home;
    c.at.lerp(target, k1(out ? 1.8 : 2.2));
    // a suggestion opens once it has nearly arrived; back in the space it closes into a star again
    const arrive = out ? Math.max(0, 1 - c.at.distanceTo(target) / 6) : 0;
    u.bloom += (arrive - u.bloom) * k1(3);
    const full = (150 * worldPerPx(SIDE_DIST)) / CW * u.hs;
    g.position.copy(c.at); g.position.y += Math.sin(t * 0.6 + u.phase) * 0.06 * u.bloom;
    g.scale.setScalar(Math.max(0.001, full * u.bloom)); g.quaternion.copy(facing);
    u.face.material.opacity = u.vis * Math.min(1, u.bloom * 1.4); u.tface.material.opacity = 0; u.edge.material.opacity = u.vis * u.bloom;
    rim(u, 0.24 + 1.34 * u.glow * u.glow * (3 - 2 * u.glow));   // the rim glows only while the pointer is on the pane
    u.star.position.copy(c.at); u.star.scale.setScalar(0.22 + 0.6 * u.bloom); u.star.material.opacity = 0.9 * u.vis * (1 - u.bloom);
  });
  if (intro.on && intro.t >= 1) {
    intro.on = false; const c = intro.card;
    if (intro.first) { show(c, false); introDone = true; }
    player.classList.remove('hidden');
    c.card.userData.held = true; c.card.userData.hold = 0;
    if (!intro.first) video.play().catch(() => {});
  }
  hover = pick();
  film.style.cursor = hover ? 'pointer' : '';
  const ot = $('orbtip');
  if (false) {
    const p = hover.card.getWorldPosition(new THREE.Vector3()).project(camera), fr = film.getBoundingClientRect(), wr = $('stagewrap').getBoundingClientRect();
    ot.style.left = (((p.x + 1) / 2) * fr.width + fr.left - wr.left) + 'px'; ot.style.top = (((1 - p.y) / 2) * fr.height + fr.top - wr.top - 30) + 'px';
    ot.querySelector('b').innerHTML = `<em style="--c:${COL[hover.audience]}">●</em> ${hover.audience === 'general' ? (hover.duration === '30 s' ? '30 s version' : 'Overview') : NAME[hover.audience]}`;
    ot.querySelector('span').textContent = hover.audience === 'general' ? (hover.duration === '30 s' ? 'the short version' : hover.duration) : `${hover.duration} · ${F.topics[hover.audience]}`;
    ot.classList.add('on');
  } else ot.classList.remove('on');
  placeLabels();
  composer.render();
  requestAnimationFrame(frame);
}
// ---- names under the four panes, and under the player for the cut that is playing
const labs = cells.map((c) => { const d = document.createElement('div'); d.className = 'plab'; d.innerHTML = `<i style="--c:${COL[c.audience]}"></i>${titleOf(c)}`; $('stagewrap').appendChild(d); return d; });
const nowlab = document.createElement('div'); nowlab.className = 'plab now'; $('stagewrap').appendChild(nowlab);
function placeLabels() {
  const fr = film.getBoundingClientRect(), wr = $('stagewrap').getBoundingClientRect();
  cells.forEach((c, i) => {
    const u = c.card.userData, d = labs[i], o = c === cur ? 0 : Math.max(0, (u.bloom - 0.6) / 0.4);
    d.style.opacity = o.toFixed(2); if (o <= 0) return;
    const p = new THREE.Vector3(0, -CH / 2, 0).applyMatrix4(c.card.matrixWorld).project(camera);
    const half = d.offsetWidth / 2 + 12, px = Math.max(fr.left + half, Math.min(fr.right - half, ((p.x + 1) / 2) * fr.width + fr.left));   // kept on screen
    d.style.left = (px - wr.left) + 'px'; d.style.top = (((1 - p.y) / 2) * fr.height + fr.top - wr.top + 10) + 'px';
    d.classList.toggle('hov', c === hover);
  });
  if (cur) { nowlab.innerHTML = `<i style="--c:${COL[cur.audience]}"></i>${titleOf(cur)}`; nowlab.style.opacity = player.classList.contains('hidden') ? 0 : 1; }
}

// ---- the grid at the bottom: every cut, by focus and length, beside the full explainer
const grid = $('vgrid');
grid.style.setProperty('--cols', V.durations.length);
let gh = '<div></div>' + V.durations.map((d) => `<div class="ghead">${d}</div>`).join('');
V.audiences.forEach((a) => {
  gh += `<div class="rlab" style="--c:${COL[a]}"><i></i>${NAME[a]}</div>`;
  V.durations.forEach((d) => { const c = byKey[`${a}|${d}`]; gh += c ? `<button class="vthumb" data-key="${c.key}" style="--c:${COL[a]}"><img loading="lazy" src="${BASE + c.poster}" alt=""><span class="len">${fmt(Math.round(c.seconds))}</span></button>` : '<div></div>'; });
});
grid.innerHTML = gh;
// the grid has its own player, under it
const gv = $('gvideo'), gn = $('gname');
const gshow = (c, play) => {
  if (c) { gv.src = BASE + c.file; gv.poster = BASE + c.poster; gn.innerHTML = `<i style="--c:${COL[c.audience]}"></i>${titleOf(c)}`; }
  else { gv.src = BASE + 'multicut_long_myvoice.mp4?v=31dec2'; gv.poster = BASE + 'clips/wall.jpg'; gn.innerHTML = '<i style="--c:#ffffff"></i>Full explainer'; }
  grid.querySelectorAll('.vthumb').forEach((b) => b.classList.toggle('on', !!c && b.dataset.key === c.key));
  document.querySelector('.vthumb[data-master]').classList.toggle('on', !c);
  if (play) gv.play().catch(() => {});
};
grid.addEventListener('click', (e) => { const b = e.target.closest('.vthumb'); if (!b) return; gshow(byKey[b.dataset.key], true); });
const ml = $('masterlen'); if (ml) ml.textContent = fmt(N.length);
document.querySelector('.vthumb[data-master]').addEventListener('click', () => gshow(null, true));
gshow(null, false);
const markGrid = () => {};
const start = (location.hash || '').slice(1).replace(/-/g, '_');
const first = cells.find((c) => c.name === start) || byKey['general|5 min'] || cells[0];
show(first, false);
if (reduce || phone) { introStarted = true; introDone = true; camera.position.copy(CAM_END); }
else {
  player.classList.add('hidden');
  new IntersectionObserver((es, ob) => { if (es.some((e) => e.isIntersecting)) { ob.disconnect(); introStarted = true; setTimeout(() => { const c = cur; cur = null; flyIn(c, true); }, 1400); } }, { threshold: 0.35 }).observe(film);
}
window.__mc = { dbg() { return near.map((c) => ({ n: c.name, b: +c.card.userData.bloom.toFixed(2), v: +c.card.userData.vis.toFixed(2), d: +c.at.distanceTo(sideTarget(near.indexOf(c))).toFixed(2) })).concat([{ introDone, cur: cur && cur.name }]); }, nearPos() { const fr = film.getBoundingClientRect(); return near.map((c) => { const q = c.card.getWorldPosition(new THREE.Vector3()).project(camera); return { name: c.name, x: ((q.x + 1) / 2) * fr.width + fr.left, y: ((1 - q.y) / 2) * fr.height + fr.top }; }); }, get hover() { return hover && hover.name; }, get cur() { return cur && cur.name; }, get intro() { return intro.on; } };
if (!phone) requestAnimationFrame(frame);
