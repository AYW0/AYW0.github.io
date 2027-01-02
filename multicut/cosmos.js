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
const OPEN_AT = location.hash;   // read before the page rewrites the hash to the cut's name
const fmt = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const [V, N, F] = await Promise.all(['variations.json', 'v3dub.json', 'focus.json'].map((f) => fetch(BASE + f + (f === 'focus.json' ? '?v=4' : '')).then((r) => r.json())));
const COL = { general: '#a78bfa', math: '#38bdf8', evaluation: '#fbbf24', demos: '#f472b6' };
const NAME = F.names;
const FOCUS_WORD = { math: 'Implementation', evaluation: 'Evaluation', demos: 'Video example' };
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
  const sp = 0.3 + 2.4 * Math.pow(Math.random(), 2); dv[3 * i] = (Math.random() - 0.5) * 0.08 * sp; dv[3 * i + 1] = (Math.random() - 0.5) * 0.05 * sp; dv[3 * i + 2] = (Math.random() - 0.5) * 0.08 * sp;   // a few drift much faster than the rest
}
dust.setAttribute('position', new THREE.BufferAttribute(dp, 3));
const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); const r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,0.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
// the dust is made of tiny flat squares turning in 3D, each one more video: the four focus colours, pulled toward violet so they read as far away
// a small square of light: a soft-cornered bright core inside a wide blurred glow, so each speck has fuzzy edges
const sqTex = (() => { const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
  const sq = (w, r, a, blur) => { g.save(); g.filter = `blur(${blur}px)`; g.fillStyle = `rgba(255,255,255,${a})`; g.beginPath(); g.roundRect((n - w) / 2, (n - w) / 2, w, w, r); g.fill(); g.restore(); };
  sq(50, 7, 0.3, 3); sq(40, 4, 1, 0.8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const cubeGeo = new THREE.PlaneGeometry(0.14, 0.14);
const cubes = new THREE.InstancedMesh(cubeGeo, new THREE.MeshBasicMaterial({ map: sqTex, side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }), NP);
const cq = [], cw = [], cs = new Float32Array(NP), FAR = new THREE.Color('#8b5cf6'), PAL = Object.values(COL).map((h) => new THREE.Color(h).lerp(FAR, 0.45).multiplyScalar(0.85));
for (let i = 0; i < NP; i++) { cq.push(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3))); cw.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()); cs[i] = 0.5 + Math.random() * 0.9; cubes.setColorAt(i, PAL[i % PAL.length]); }
// the glow around each square is a round light that always faces the viewer, so a far square reads as a soft point and only a near one shows its shape
// the light of a small source: a hot core, a halo that falls off like real light with no visible rim, and faint long streaks
// (strong along one cross, weaker along the diagonals), so a speck reads as a lit point rather than a painted disc
const glowTex = (() => { const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1, r = Math.hypot(u, v), win = Math.pow(Math.max(0, 1 - r * r), 3);
    const core = Math.exp(-Math.pow(r / 0.05, 2)), halo = 0.32 / (1 + Math.pow(r / 0.07, 2)) + 0.06 * Math.exp(-r / 0.35);
    const du = (u + v) / Math.SQRT2, dv = (u - v) / Math.SQRT2;
    const st = 0.28 * (Math.exp(-Math.pow(v / 0.012, 2)) * Math.exp(-Math.abs(u) / 0.22) + Math.exp(-Math.pow(u / 0.012, 2)) * Math.exp(-Math.abs(v) / 0.22))
             + 0.1 * (Math.exp(-Math.pow(dv / 0.01, 2)) * Math.exp(-Math.abs(du) / 0.12) + Math.exp(-Math.pow(du / 0.01, 2)) * Math.exp(-Math.abs(dv) / 0.12));
    const a = Math.min(1, (core + halo + st) * win), k = 4 * (y * n + x);
    im.data[k] = 255; im.data[k + 1] = 255 - 20 * (1 - core); im.data[k + 2] = 255; im.data[k + 3] = 255 * a; }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), NP);
// not every square is equally bright: most are dim, a few are bright
// most are faint, a few really glow
const lumI = new Float32Array(NP); for (let i = 0; i < NP; i++) { lumI[i] = 0.04 + (Math.random() < 0.06 ? 1.6 + 1.6 * Math.random() : 0.9 * Math.pow(Math.random(), 2.5)); glows.setColorAt(i, PAL[0]); }
world.add(glows, cubes);
const _wq = new THREE.Quaternion(), _wp = new THREE.Vector3(); const _zax = new THREE.Vector3(0, 0, 1);
const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const GREY = new THREE.Color(0.35, 0.34, 0.38), _cc = new THREE.Color(), cb = new Float32Array(NP * 2), rr = Float32Array.from({ length: NP }, () => 0.3 + 2.2 * Math.pow(Math.random(), 2)); for (let i = 0; i < NP * 2; i++) cb[i] = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.45);
function placeCubes(t) { _wq.copy(world.quaternion).invert().multiply(camera.quaternion); for (let i = 0; i < NP; i++) { const ph = cs[i] * 7.1 + i;
    { const sw = 0.5 + 0.5 * Math.sin(t * (0.12 + 0.18 * cw[i].z * cw[i].z + 0.08 * cs[i]) + ph * 2.3), br = 0.15 + 0.85 * sw * sw * (3 - 2 * sw) + 1.6 * Math.pow(Math.max(0, Math.sin(t * 0.09 * cs[i] + ph * 3.1)), 10);   // each one swells and dims slowly over several seconds, and now and then flares   // each one breathes slowly and now and then catches the light
      _p.set(dp[3 * i], dp[3 * i + 1], dp[3 * i + 2]); const dist = _wp.copy(_p).applyMatrix4(world.matrixWorld).distanceTo(camera.position), near = Math.max(0, Math.min(1, (36 - dist) / 20));
      const L = br * lumI[i], on = Math.max(0, Math.min(1, (L - 0.25) / 0.9)), on2 = on * on * (3 - 2 * on);   // a square that is not lit all but disappears: dim, grey
      cubes.setColorAt(i, _cc.copy(PAL[i % PAL.length]).lerp(GREY, 1 - on2).multiplyScalar(L * near * near * (0.08 + 0.92 * on2) * Math.max(0, Math.min(1, (dist - 4) / 8)))); glows.setColorAt(i, _cc.copy(PAL[i % PAL.length]).multiplyScalar(L * (lumI[i] > 1.5 ? 0.7 : 0.4) * (0.12 + 0.88 * on2) * Math.max(0, Math.min(1, (dist - 4) / 8))));   // one drifting right past the camera fades instead of flaring across the screen
      _s.setScalar(cs[i] * (0.7 + 0.35 * lumI[i])); _q.setFromAxisAngle(_zax, ph * 1.3 + t * 0.04 * cw[i].y).premultiply(_wq); glows.setMatrixAt(i, _m.compose(_p, _q, _s)); }   // each light's streaks sit at its own angle and turn very slowly   // each square rocks and turns but never goes edge-on, so none becomes a sliver
    // each keeps its own lean, so none ever faces you flat or turns edge-on; each turns and rocks at its own speed
    _e.set(cb[i] + Math.sin(t * 0.4 * cs[i] * rr[i] + ph) * 0.45, cb[NP + i] + Math.sin(t * 0.33 * cs[i] * rr[i] + ph * 1.7) * 0.45, t * (0.1 + 1.1 * Math.abs(cw[i].x)) * rr[i] * Math.sign(cw[i].x) + ph); _q.setFromEuler(_e).premultiply(_wq); _p.set(dp[3 * i], dp[3 * i + 1], dp[3 * i + 2]); _s.setScalar(cs[i]); cubes.setMatrixAt(i, _m.compose(_p, _q, _s)); } cubes.instanceMatrix.needsUpdate = true; cubes.instanceColor.needsUpdate = true; glows.instanceMatrix.needsUpdate = true; glows.instanceColor.needsUpdate = true; }
// every cut is a star among the particles: a point of light no bigger than the dust. Only when a cut comes forward does
// its star open into a thin glowing pane with its poster.
const loader = new THREE.TextureLoader();
const TITLE = BASE + 'variations/title_poster.jpg?v=31dec';
const titleTex = loader.load(TITLE); titleTex.colorSpace = THREE.SRGBColorSpace;   // a travelling pane turns into the title slide as it reaches the player
const CW = 2.2, CH = CW * 9 / 16;
// the title pane has the player's rounded corners, so when the player appears over it nothing but the play button changes
const roundA = (() => { const w = 1600, h = 900, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  const r = 18 / Math.max(300, $('player').getBoundingClientRect().width || 1000) * w; x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.beginPath(); x.roundRect(0, 0, w, h, r); x.fill(); return new THREE.CanvasTexture(c); })();
// the light a pane gives off while it travels or fades: a bright thin edge, a soft halo that falls off around it, a faint
// inner glow with a slow sheen and a little sparkle (additive, so it reads as light rather than a painted shape)
const LIGHT_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const LIGHT_FS = `varying vec2 vUv; uniform vec3 uColor; uniform vec2 uS; uniform float uI, uFill, uTime, uEdge, uHalo, uGain;
float sdRR(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 hs = 0.5 * vec2(${CW.toFixed(3)}, ${CH.toFixed(3)}) * uS; float H = 2.0 * hs.y;
  vec2 p = (vUv - 0.5) * 4.0 * hs; float d = sdRR(p, hs, 0.06 * H);
  float inside = smoothstep(0.004 * H, -0.004 * H, d);
  float ang = atan(p.y / hs.y, p.x / hs.x);
  float glint = pow(0.5 + 0.5 * cos(ang - uTime * 1.7), 14.0) + 0.7 * pow(0.5 + 0.5 * cos(ang + uTime * 1.1 + 2.4), 22.0);   // two lights slide around the rim in opposite directions
  vec2 cq = abs(p) / hs; float corner = smoothstep(0.82, 1.0, min(cq.x, cq.y));   // corners catch a little more light
  float line = exp(-abs(d) / (0.0045 * H));   // the hot line itself, barely a pixel or two
  float bleed = exp(-max(d, 0.0) / (0.03 * H)) * (1.0 - inside) + 0.15 * exp(d / (0.02 * H)) * inside;   // its light spills a little, mostly outward
  float lit = 0.55 + 0.9 * glint + 0.35 * corner;
  float edge = line * lit * 0.9 + bleed * (0.3 + 0.3 * glint); float gn = 1.0 + (uGain - 1.0) * 0.55;
  float halo = exp(-max(d, 0.0) / (0.16 * H)) * (1.0 - inside);
  vec2 q = p / hs; float core = inside * (0.22 + 0.28 * (1.0 - 0.5 * dot(q, q)));
  float band = q.x * 0.55 + q.y * 0.35 - (fract(uTime * 0.18) * 3.6 - 1.8); float sheen = inside * 0.22 * exp(-band * band * 9.0);
  vec2 cell = floor(p / (0.03 * H)); float tw = step(0.985, hash(cell)) * (0.5 + 0.5 * sin(uTime * 3.0 + hash(cell + 7.0) * 6.28)) * inside * 0.35;
  float win = 1.0 - smoothstep(0.25 * H, 0.46 * H, d);   // the halo is gone well before the plane's own edge, so it never shows a square border
  float a = uI * (uEdge * edge * 0.85 * gn + uHalo * halo * 0.5 * win + uFill * (core + sheen + tw));
  gl_FragColor = vec4(uColor * a + vec3(1.0, 0.97, 1.0) * (uEdge * line * lit * 0.5 * gn + uFill * core * 0.25) * uI, 1.0);   // the line burns white at its centre, coloured where it spills
}`;
// the glow around a pane is worked out on screen: it follows the pane's outline as it is seen, however the pane is turned
const AURA_FS = `uniform vec3 uColor; uniform vec2 uP[4]; uniform float uI, uR;
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0)); }
float cr(vec2 a, vec2 b, vec2 p) { return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); }
void main() {
  vec2 p = gl_FragCoord.xy;
  float d = min(min(seg(p, uP[0], uP[1]), seg(p, uP[1], uP[2])), min(seg(p, uP[2], uP[3]), seg(p, uP[3], uP[0])));
  float c0 = cr(uP[0], uP[1], p), c1 = cr(uP[1], uP[2], p), c2 = cr(uP[2], uP[3], p), c3 = cr(uP[3], uP[0], p);
  bool inside = (c0 >= 0.0 && c1 >= 0.0 && c2 >= 0.0 && c3 >= 0.0) || (c0 <= 0.0 && c1 <= 0.0 && c2 <= 0.0 && c3 <= 0.0);
  float o = inside ? 0.0 : d;
  float a = uI * (0.5 * exp(-o / uR) + 0.35 * exp(-o / (0.25 * uR))) * (1.0 - smoothstep(2.5 * uR, 3.6 * uR, o));
  gl_FragColor = vec4(uColor * a, 1.0);
}`;
const _dbs = new THREE.Vector2(), _cv = new THREE.Vector3(), CORN = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// place the aura over pane g and hand it the pane's four corners in screen pixels; r is the glow's reach as a share of the pane's size
function setAura(u, g, I, r) {
  const A = u.aura, AU = A.material.uniforms; AU.uI.value = I; if (I <= 0.001) return;
  g.updateMatrixWorld(true); renderer.getDrawingBufferSize(_dbs);
  let lo = 1e9, hi = -1e9, lx = 1e9, hx = -1e9;
  CORN.forEach(([sx, sy], i) => { _cv.set(sx * CW / 2, sy * CH / 2, 0).applyMatrix4(g.matrixWorld).project(camera); const x = (_cv.x + 1) / 2 * _dbs.x, y = (_cv.y + 1) / 2 * _dbs.y; AU.uP.value[i].set(x, y); lx = Math.min(lx, x); hx = Math.max(hx, x); lo = Math.min(lo, y); hi = Math.max(hi, y); });
  const m = Math.max(g.scale.x, g.scale.y); AU.uR.value = Math.max(2, r * m * CH / worldPerPx(camera.position.distanceTo(g.getWorldPosition(_cv))) * _dbs.y / film.getBoundingClientRect().height);
  A.position.copy(g.position); A.scale.setScalar(m * 1.9);
}
cells.forEach((c) => {
  const col = new THREE.Color(COL[c.audience]);
  const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(0xc4b5fd).lerp(col, 0.5).multiplyScalar(1.6), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  star.scale.setScalar(0.6); star.position.copy(c.pos); world.add(star);
  const g = new THREE.Group();
  // a fine rim in the focus colour, bright enough that the bloom turns it into the pane's glow
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(CW + 0.05, CH + 0.05), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.24 / Math.max(0.05, 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b)), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  halo.position.z = -0.005;
  const tex = loader.load(BASE + c.poster); tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  const tface = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH), new THREE.MeshBasicMaterial({ map: titleTex, alphaMap: roundA, transparent: true, opacity: 0, depthWrite: false }));
  tface.position.z = 0.003;
  // a dark pane the shape of the piece, so the piece hides the tail behind it
  const occ = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); occ.scale.setScalar(0.985); occ.position.z = -0.002; occ.renderOrder = -2;
  const light = new THREE.Mesh(new THREE.PlaneGeometry(CW * 2, CH * 2), new THREE.ShaderMaterial({ vertexShader: LIGHT_VS, fragmentShader: LIGHT_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uColor: { value: col.clone() }, uS: { value: new THREE.Vector2(1, 1) }, uI: { value: 0 }, uFill: { value: 0 }, uTime: { value: 0 }, uEdge: { value: 1 }, uHalo: { value: 0 }, uGain: { value: 1 } } }));
  light.position.z = 0.006; light.renderOrder = 5;   // drawn over the pane, so its glare can hide the title slide coming in
  // the halo is not part of the pane: it is light around it, always facing the viewer, so it never tilts like paper when the pane turns
  const aura = new THREE.Mesh(light.geometry, new THREE.ShaderMaterial({ vertexShader: LIGHT_VS, fragmentShader: AURA_FS, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uColor: { value: col.clone() }, uP: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] }, uI: { value: 0 }, uR: { value: 10 } } }));
  aura.renderOrder = -1; world.add(aura);
  g.add(light, halo, face, tface, occ); g.scale.setScalar(0.001);
  g.position.copy(c.pos); g.userData = { c, col, base: 0.001, phase: Math.random() * 6.28, face, edge: halo, tface, occ, light, aura, star, bloom: 0, glow: 0, hs: 1, vis: 1, held: false, hold: 0 };
  c.card = g; c.home = c.pos.clone(); c.at = c.pos.clone(); world.add(g);
});
// bloom: only the brightest things (stars, rims, the travelling star) glow; the posters stay crisp
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.0, 0.38, 1.0); composer.addPass(bloom);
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
    const tail = ((F.tails || {})[c.audience] || []).includes(id);   // only what plays after the line is spoken counts (the output that the solving produces)
    if ((!lines.includes(id) && !tail) || c.starts[id] == null) return;
    const L = N.lines.find((l) => l.id === id), s = c.starts[id] + (tail && L ? L.end - L.start : 0), e = i + 1 < keep.length && c.starts[keep[i + 1]] != null ? c.starts[keep[i + 1]] : c.seconds;
    const last = out[out.length - 1]; if (last && Math.abs(last[1] - s) < 0.3) last[1] = e; else out.push([s, e]);
  });
  return out;
}
function show(c, play) {
  if (!c || c === cur) { if (play) video.play().catch(() => {}); return; }
  cur = c; player.style.setProperty('--pc', COL[c.audience]); video.src = BASE + c.file; video.poster = TITLE;   // every cut opens on the title slide
  const col = COL[c.audience];
  $('now').innerHTML = `<i style="--c:${col}"></i>${titleOf(c)}`;
  spans = focusSpans(c);
  bar.querySelectorAll('.hl').forEach((e) => e.remove());
  spans.forEach(([s, e]) => { const d = document.createElement('div'); d.className = 'hl'; d.style.cssText = `left:${(100 * s / c.seconds).toFixed(2)}%;width:${(100 * (e - s) / c.seconds).toFixed(2)}%;--c:${col}`; bar.insertBefore(d, fill); });
  $('tdur').textContent = '/ ' + fmt(Math.round(c.seconds)); $('tcur').textContent = '0:00'; fill.style.width = '0';
  if (play) video.play().catch(() => {}); setIcon();
  pickNear(); if (typeof markGrid === 'function') markGrid(); if (typeof drawSrc === 'function') drawSrc();
  try { history.replaceState(null, '', '#' + c.name.replace(/_/g, '-')); } catch (e) {}
}
// ---- the full source video under the player as a timeline: the current cut's clips in its colour, the skipped footage grey (read-only)
const srcEl = $('src'), srccv = $('srccv'), srctip = $('srctip');
video.addEventListener('play', () => $('srchint').classList.add('gone'), { once: true });
function drawSrc() {
  if (!srccv || !cur) return; srcEl.style.setProperty('--c', COL[cur.audience]);
  const r = srccv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); if (!r.width) return;
  srccv.width = Math.round(r.width * dpr); srccv.height = Math.round(r.height * dpr);
  const g = srccv.getContext('2d'), W = srccv.width, H = srccv.height, th = 8 * dpr, y = (H - th) / 2, X = (t) => (t / N.length) * W;
  g.clearRect(0, 0, W, H);
  const track = () => { g.beginPath(); g.roundRect(0, y, W, th, th / 2); };
  track(); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill();
  g.save(); track(); g.clip(); g.fillStyle = COL[cur.audience];
  (cur.segments || []).forEach(([a, b]) => g.fillRect(X(a), y, Math.max(dpr, X(b) - X(a)), th)); g.restore();
  // the hint under the timeline points at the longest chosen clip
  const hint = $('srchint'); if (hint && (cur.segments || []).length) {
    const [a, b] = cur.segments.reduce((m, sg) => (sg[1] - sg[0] > m[1] - m[0] ? sg : m)), ax = ((a + b) / 2 / N.length) * r.width, hw = hint.offsetWidth;
    const flip = ax + hw > r.width; hint.classList.toggle('flip', flip); hint.style.left = Math.max(0, flip ? ax - hw : ax) + 'px';   // the leader starts at that clip and bends into the sentence
  }
  // where the cut is now, in the full video
  const st = srcTime(video.currentTime); if (st != null) { g.fillStyle = '#fff'; g.beginPath(); g.roundRect(X(st) - 1.5 * dpr, y - 4 * dpr, 3 * dpr, th + 8 * dpr, 1.5 * dpr); g.fill(); }
}
function srcTime(t) { if (!cur || !cur.segments) return null; let acc = 0; for (const [a, b] of cur.segments) { if (t < acc + (b - a)) return a + (t - acc); acc += b - a; } return null; }
new ResizeObserver(drawSrc).observe(srcEl);
srcEl.addEventListener('pointermove', (e) => {
  const r = srcEl.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), t = f * N.length;
  const inCut = (cur.segments || []).some(([a, b]) => t >= a && t < b);
  // a chosen clip shows a small frame and the time in this variation it plays at; skipped footage just says so
  let ct = 0; for (const [a, b] of cur.segments || []) { if (t >= a && t < b) { ct += t - a; break; } ct += b - a; }
  srctip.classList.toggle('off', !inCut); srctt.textContent = inCut ? fmt(ct) : 'Skipped footage';
  if (inCut) { const k = Math.min(399, Math.floor(t / 2)); srcth.style.backgroundImage = `url(${BASE}src_thumbs.jpg?v=1)`; srcth.style.backgroundPosition = `${-(k % 20) * 160}px ${-Math.floor(k / 20) * 90}px`; }
  srcEl.style.cursor = inCut ? 'pointer' : '';
  const half = srctip.offsetWidth / 2 + 4; srctip.style.left = Math.max(half, Math.min(r.width - half, f * r.width)) + 'px'; srctip.classList.add('on');
});
// clicking a chosen clip plays the variation from that moment
srcEl.addEventListener('click', (e) => {
  if (!cur || !cur.segments) return; const r = srcEl.getBoundingClientRect(), t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * N.length;
  let acc = 0; for (const [a, b] of cur.segments) { if (t >= a && t < b) { video.currentTime = acc + (t - a); video.play().catch(() => {}); drawSrc(); return; } acc += b - a; }
});
const srcth = $('srcth'), srctt = $('srctt');
srcEl.addEventListener('pointerleave', () => srctip.classList.remove('on'));
video.addEventListener('timeupdate', () => {
  const f = video.currentTime / (video.duration || (cur ? cur.seconds : N.length) || 1);
  fill.style.width = (100 * f) + '%'; knob.style.left = (100 * f) + '%'; $('tcur').textContent = fmt(video.currentTime); drawSrc();
});
function seek(e) { const r = bar.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); video.currentTime = f * (video.duration || cur.seconds); }
let drag = false;
bar.addEventListener('pointerdown', (e) => { drag = true; seek(e); bar.setPointerCapture(e.pointerId); });
bar.addEventListener('pointermove', (e) => {
  const r = bar.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); const t = f * (cur ? cur.seconds : 0);
  const inSpan = spans.some(([s, e2]) => t >= s && t < e2);
  tip.innerHTML = fmt(t) + (inSpan ? `<span><b style="color:${COL[cur.audience]}">${FOCUS_WORD[cur.audience]}</b> content</span>` : ''); tip.style.left = (f * 100) + '%'; tip.classList.add('on');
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
  // the other versions wait in a row under the player, below its timeline: four small lights, at any width
  const wr = $('stagewrap').getBoundingClientRect(), fr = film.getBoundingClientRect();
  const x = wr.left + wr.width / 2 - fr.left + (i - 1.5) * Math.min(210, wr.width / 4.2);
  return screenToLocal(x, wr.bottom - fr.top + 86, SIDE_DIST);
}
// how big a card has to be (in world units at a distance) to span a width in pixels
const worldPerPx = (dist) => 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / film.getBoundingClientRect().height;
const narrow = () => film.getBoundingClientRect().width < 900;

// ---- hover and click on the four cards
const ray = new THREE.Raycaster(); const mouse = new THREE.Vector2(-9, -9); let hover = null, mouseIn = false;
let touchy = false; window.addEventListener('pointerdown', (e) => { touchy = e.pointerType === 'touch'; }, true);
film.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; const r = film.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); mouseIn = !e.target.closest('.player'); });
film.addEventListener('pointerleave', () => { mouseIn = false; });
film.addEventListener('click', (e) => { if (e.target.closest('.player')) return; const r = film.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); mouseIn = true; hover = pick() || hover; if (hover) { flyIn(hover); } if (touchy) { mouseIn = false; hover = null; } });   // a finger does not stay pointing at what it tapped
const _pk = new THREE.Vector3();
function pick() {
  if (!mouseIn || intro.on || !introDone) return null;
  const fr = film.getBoundingClientRect(), mx = (mouse.x + 1) / 2 * fr.width, my = (1 - mouse.y) / 2 * fr.height; let best = null, bd = 1e9;
  near.forEach((c) => { const p = c.card.getWorldPosition(_pk).project(camera), dx = Math.abs(mx - (p.x + 1) / 2 * fr.width), dy = my - (1 - p.y) / 2 * fr.height; if (dx < 80 && dy > -36 && dy < 66 && dx < bd) { best = c; bd = dx; } });
  return best;
}

// ---- the intro, and the same flight whenever a card is chosen: the card flies to the player and becomes the video
const _tq = new THREE.Quaternion(), _ta = new THREE.Vector3(), _rt = new THREE.Vector3(), _up = new THREE.Vector3();
// a comet tail of light behind the first flight
// the tail is a ribbon of fine streaks of light, as wide as the piece where it leaves it and drawn out to a point
const TR_N = 220, trailGeo = new THREE.BufferGeometry();
{ const u = new Float32Array(TR_N * 2), idx = []; for (let i = 0; i < TR_N; i++) { u[i * 2] = 0; u[i * 2 + 1] = 1; if (i < TR_N - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TR_N * 6), 3)); trailGeo.setAttribute('aU', new THREE.BufferAttribute(u, 1));
  trailGeo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1)); trailGeo.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1)); trailGeo.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1)); trailGeo.setAttribute('aL', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1)); trailGeo.setAttribute('aD', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1)); trailGeo.setIndex(idx); }
const trailMesh = new THREE.Mesh(trailGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 } },
  vertexShader: `attribute float aU; attribute float aA; attribute float aB; attribute float aK; attribute float aL; attribute float aD; varying float vU; varying float vA; varying float vB; varying float vK; varying float vL; varying float vD;
    void main(){ vU = aU; vA = aA; vB = aB; vK = aK; vL = aL; vD = aD; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 uColor; uniform float uTime; varying float vU; varying float vA; varying float vB; varying float vK; varying float vL; varying float vD;
    float h2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p){ return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.7) * 0.15; }
    void main(){ float x = vU, px = fwidth(x), c = abs(x - 0.5) * 2.0, d1 = 1.0 - vK;
      float edge = smoothstep(0.0, 0.05 + px, x) * smoothstep(1.0, 0.95 - px, x);
      // the light is laid down along the path and stays where it was left: a soft body, with fine filaments flowing through it
      float body = pow(max(0.0, 1.0 - c * c), 1.4);
      float n1 = fbm(vec2(x * 7.0, vD * 0.55)), n2 = fbm(vec2(x * 17.0 + 3.0, vD * 0.9 + 11.0));
      float fine = smoothstep(0.14, 0.035, px);   // only where the ribbon is wide enough to hold them
      float fil = (pow(1.0 - abs(2.0 * n1 - 1.0), 5.0) * 0.9 + pow(1.0 - abs(2.0 * n2 - 1.0), 7.0) * 0.55) * fine;
      float rim = (exp(-pow((x - 0.035) / max(0.022, px), 2.0)) + exp(-pow((x - 0.965) / max(0.022, px), 2.0))) * 0.7;   // the piece's edges draw the brightest lines
      float glow = body * (0.16 + 0.24 * fbm(vec2(x * 2.5, vD * 0.35)) + 0.3 * (1.0 - fine));
      // waves of light leave the piece and run back along the tail, each one weaker the farther it has gone
      float wave = pow(0.5 + 0.5 * sin(6.2832 * (d1 * 2.5 - uTime * 1.3)), 5.0) * vK * vK * vK;
      float I = min(1.7, (glow + (fil * (0.45 + 0.55 * body) + rim * fine) * (0.35 + 0.65 * vL) * 0.8) * (1.0 + 0.7 * wave) * (1.0 + 0.6 * vK * vK * vK * vK));
      // old light does not switch off: it thins into wisps that dim and drift apart
      float thr = 1.0 - vL, er = fbm(vec2(x * 3.5, vD * 1.1 + 5.0)) * 0.7 + fil * 0.3;
      float dis = clamp((er + 0.45 - thr * 1.5) / 0.45, 0.0, 1.0) * pow(vL, 0.8);
      vec3 col = uColor * I + vec3(1.0) * I * I * 0.22;
      gl_FragColor = vec4(col * vB, vA * edge * dis); }` }));
trailMesh.frustumCulled = false; trailMesh.renderOrder = -3; world.add(trailMesh);
const _ea = [0, 0], _eb = [0, 0], _tp = new THREE.Vector3(), _tt = new THREE.Vector3(), _tn = new THREE.Vector3(1, 0, 0), _tv = new THREE.Vector3();
let trailFree = -1; const trailPos = [], trailCol = new THREE.Color(), _white = new THREE.Color(1, 1, 1);
// it comes to rest leaning back into the depth and turned on its corner, so it reads as a diamond, never flat to the viewer
const REST_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.95, 0.35, Math.PI / 4)), _rq = new THREE.Quaternion(), _iq = new THREE.Quaternion();
const REST_GLOW = 0.55;   // how bright the intro piece is while it pauses before the flick
const SPIRAL_S = 2.8, CHAIN_SPIN = Math.PI * 2, SPIN_RATE = CHAIN_SPIN * 3 / (0.58 * 2.2);   // first flight: spiral seconds; the spin it hands over with
// the tail is a continuous streak: its lights are spaced evenly along the path flown, up to a fixed length on screen
// the trail: copies of the piece itself, each flying the very same motion a moment later and each fainter than the one before
const GH_N = 32, GH_GAP = 0.015, ghHist = [];
const cornersOf = (g) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(x * g.scale.x * CW / 2, y * g.scale.y * CH / 2, 0).applyQuaternion(g.quaternion));
const ghosts = Array.from({ length: GH_N }, (_, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(CW * 2, CH * 2), new THREE.ShaderMaterial({ vertexShader: LIGHT_VS, fragmentShader: LIGHT_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uColor: { value: new THREE.Color() }, uS: { value: new THREE.Vector2(1, 1) }, uI: { value: 0 }, uFill: { value: 0 }, uTime: { value: 0 }, uEdge: { value: 1 }, uHalo: { value: 0 }, uGain: { value: 1 } } }));
  m.visible = false; m.frustumCulled = false; m.renderOrder = -3 - i * 0.01; world.add(m); return m; });
function ghostsTo(g, L, t, keep) {
  if (g) { ghHist.unshift({ p: g.position.clone(), q: g.quaternion.clone(), sx: g.scale.x, sy: g.scale.y, I: L.uI.value, F: L.uFill.value, G: L.uGain.value, E: L.uEdge.value, tm: t }); if (ghHist.length > 120) ghHist.pop(); }
  const hd = ghHist[0]; if (!hd) return;
  ghosts.forEach((m, i) => { const at = t - (i + 1) * GH_GAP; let j = 0; while (j < ghHist.length - 1 && ghHist[j + 1].tm > at) j++;
    const A = ghHist[j], B = ghHist[j + 1]; if (!B || keep <= 0) { m.visible = false; return; }
    const f = Math.max(0, Math.min(1, (A.tm - at) / Math.max(1e-4, A.tm - B.tm))), k = 1 - (i + 1) / (GH_N + 1);
    m.position.copy(A.p).lerp(B.p, f); m.quaternion.copy(A.q).slerp(B.q, f); const sx = A.sx + (B.sx - A.sx) * f, sy = A.sy + (B.sy - A.sy) * f; m.scale.set(sx, sy, 1);
    // a copy shows only once it has come clear of the piece, so as the piece slows they slip back into it and are gone
    const sep = m.position.distanceTo(hd.p) / Math.max(1e-4, hd.sy * CH), out = Math.max(0, Math.min(1, (sep - 0.1) / 0.35)), wgt = Math.pow(k, 1.05) * out * keep;
    const U = m.material.uniforms; U.uColor.value.copy(trailCol); U.uS.value.set(sx, sy); U.uTime.value = at; U.uEdge.value = A.E;
    U.uI.value = (A.I + (B.I - A.I) * f) * wgt; U.uFill.value = (A.F + (B.F - A.F) * f) * wgt * 0.55; U.uGain.value = (1 + ((A.G + (B.G - A.G) * f) - 1) * wgt) * 1.5;   // the rim stays crisp and bright so each copy's shape reads, the inside lighter so they do not pile into a blur
    m.visible = wgt > 0.003; });
}
function trailTo(p, fade, pt, t, size, bright, corners, mix) {
  // each point of the tail remembers how big and bright the head was when it passed, so the tail grows and brightens with it
  if (p) { const q = trailPos[0]; trailPos.unshift({ p: p.clone(), s: size, b: bright, tm: t, c: corners, m: mix, d: q ? q.d + q.p.distanceTo(p) / Math.max(0.05, size * CH) * 0.5 : 0 }); }   // d: how far along the path, counted in widths of the piece, so the light's grain keeps its proportions as the piece grows if (!trailPos.length) return; if (trailPos.length > 300) trailPos.pop();
  if (!trailPos.length) return; if (trailPos.length > 300) trailPos.pop();
  const wpos = world.worldToLocal(camera.position.clone());
  let tot = 0; const seglen = []; for (let j = 1; j < trailPos.length; j++) { const l = trailPos[j].p.distanceTo(trailPos[j - 1].p) / Math.max(1, trailPos[j].p.distanceTo(wpos) / 12); seglen.push(l); tot += l; }
  const step = Math.min(tot, 9) / TR_N; let j = 0, acc = 0;
  // once the piece has flown off, the end it left from is open: it draws in to a point and dims, the way the far end does
  if (p) trailFree = -1; else if (trailFree < 0) trailFree = t;
  const hd = trailPos[0], hs = hd.s * CH / Math.max(1, hd.p.distanceTo(wpos) / 12), hl = p ? 0 : hs * (0.5 + 5 * (t - trailFree));
  const P = trailGeo.attributes.position, AA = trailGeo.attributes.aA, AB = trailGeo.attributes.aB, AK = trailGeo.attributes.aK, AL = trailGeo.attributes.aL, AD = trailGeo.attributes.aD; trailMesh.material.uniforms.uColor.value.copy(trailCol); trailMesh.material.uniforms.uTime.value = t;
  // how far the piece reaches to either side of the path as you see it, so the tail leaves from its very edges
  const ext = (Q, out) => { const d = 0.5 * Q.s * CH; let lo = 1e9, hi = -1e9; for (const o of Q.c) { const v = o.dot(_tn); if (v < lo) lo = v; if (v > hi) hi = v; } out[0] = lo + (-d - lo) * Q.m; out[1] = hi + (d - hi) * Q.m; };
  for (let i = 0; i < TR_N; i++) { const want = i * step; while (j < seglen.length && acc + seglen[j] < want) { acc += seglen[j]; j++; }
    if (j >= seglen.length) { P.setXYZ(i * 2, _tp.x, _tp.y, _tp.z); P.setXYZ(i * 2 + 1, _tp.x, _tp.y, _tp.z); AA.setX(i * 2, 0); AA.setX(i * 2 + 1, 0); continue; }
    const f = seglen[j] ? (want - acc) / seglen[j] : 0, A = trailPos[j], B = trailPos[j + 1], k = 1 - i / TR_N;
    _tp.copy(A.p).lerp(B.p, f);
    // across the path as you see it, so the ribbon always shows its full width
    { let j2 = j, a2 = acc; const w2 = want + Math.max(step * 3, 0.05); while (j2 < seglen.length - 1 && a2 + seglen[j2] < w2) { a2 += seglen[j2]; j2++; } const f2 = seglen[j2] ? Math.min(1, (w2 - a2) / seglen[j2]) : 0; _tt.copy(trailPos[j2].p).lerp(trailPos[j2 + 1].p, f2).sub(_tp).negate(); }   // the direction of the path over a short stretch, so it stays steady where the piece is barely moving
    if (_tt.lengthSq() > 1e-12) { _tv.copy(_tp).sub(wpos); _tt.cross(_tv); if (_tt.lengthSq() > 1e-12) { _tt.normalize(); if (_tt.dot(_tn) < 0) _tt.negate(); _tn.copy(_tt); } }
    // each bit of light lives a set time, so the tail goes out in order, from its far end to the piece
    const sz = A.s + (B.s - A.s) * f, age = t - (A.tm + (B.tm - A.tm) * f), lf = Math.max(0, Math.min(1, (age - 0.2) / 1.4)), life = 1 - lf, br = Math.min(1.25, Math.min(A.b + (B.b - A.b) * f, hd.b) * 1.2 * (0.5 + 0.5 * Math.min(1, hd.b)));   // never brighter than the piece is now: as the piece calms, the light it left calms with it
    ext(A, _ea); ext(B, _eb); const tp = Math.pow(k, 0.75) * (1 + 0.45 * lf), dd = A.d + (B.d - A.d) * f, hx = hl ? Math.min(1, want / hl) : 1, hc = hx * hx * (3 - 2 * hx), lo = (_ea[0] + (_eb[0] - _ea[0]) * f) * tp, hi = (_ea[1] + (_eb[1] - _ea[1]) * f) * tp, al = Math.pow(k, 1.1) * fade * Math.min(1, br * 2) * hc, hw = 0.25 + 0.75 * hc;
    { const l2 = lo * hw, h2 = hi * hw; P.setXYZ(i * 2, _tp.x + _tn.x * l2, _tp.y + _tn.y * l2, _tp.z + _tn.z * l2); P.setXYZ(i * 2 + 1, _tp.x + _tn.x * h2, _tp.y + _tn.y * h2, _tp.z + _tn.z * h2); } AK.setX(i * 2, k); AK.setX(i * 2 + 1, k); AL.setX(i * 2, life); AL.setX(i * 2 + 1, life); AD.setX(i * 2, dd); AD.setX(i * 2 + 1, dd);
    AA.setX(i * 2, al); AA.setX(i * 2 + 1, al); AB.setX(i * 2, br); AB.setX(i * 2 + 1, br); }
  P.needsUpdate = true; AA.needsUpdate = true; AB.needsUpdate = true; AK.needsUpdate = true; AL.needsUpdate = true; AD.needsUpdate = true;
}
const intro = { on: false, t: 0, card: null, from: null, fromScale: 1, target: null };
function playerTarget() {
  const wr = $('player').getBoundingClientRect(), fr = film.getBoundingClientRect(), dist = 12;
  const cx = (wr.left + wr.width / 2) - fr.left, cy = (wr.top + wr.height / 2) - fr.top;
  return { pos: screenToLocal(cx, cy, dist), scale: (wr.width * worldPerPx(dist)) / CW };
}
function flyIn(c, first) {
  intro.on = true; intro.t = 0; intro.card = c; intro.first = !!first; intro.spiral = false; intro.chained = false; intro.square = false; intro.rev = 0; intro.waiting = false;
  const u = c.card.userData; u.held = false;
  intro.from = c.card.position.clone(); intro.fromScale = Math.max(c.card.scale.x, 0.02);
  intro.fromFace = u.face.material.opacity; intro.fromEdge = u.edge.material.opacity; intro.fromStar = u.star.material.opacity; intro.fromStarS = u.star.scale.x;
  if (first) {   // the first one comes from far away: a speck deep behind the player that spirals out toward you
    const pt = playerTarget(), cam = world.worldToLocal(camera.position.clone()), dir = pt.pos.clone().sub(cam).normalize();
    intro.from = pt.pos.clone().addScaledVector(dir, 85);   // far down in depth, near the vanishing point intro.fromScale = 0.02; intro.fromFace = 0; intro.fromEdge = 0; intro.fromStar = 0;
    intro.end = sideTarget(1);   // it winds in to where a suggested card sits, becomes a card there, then makes exactly the flight of a clicked card
    intro.spiral = true; intro.chained = false; intro.square = false;
  }
  trailCol.set(COL[c.audience]); trailPos.length = 0; trailFree = -1; ghHist.length = 0; ghosts.forEach((m) => { m.visible = false; });
  if (!first) { moreDone = true; $('morehint').classList.remove('on'); }   // another version has been chosen: the pointer to them is not needed again
  if (!first) { intro.chained = true; intro.square = true; intro.fromScale = Math.max(c.card.scale.y, 0.02); intro.rev = u.rev || 0; intro.revTo = Math.round(intro.rev / (Math.PI * 2)) * Math.PI * 2; }   // a chosen light flies exactly as the first one does from beside Watch
  player.classList.add('hidden', 'pre'); $('src').classList.add('pre'); $('srchint').classList.add('pre');
  if (!first) show(c, false);
}
// after landing, one thing at a time: the title slide, the play button, the timeline, then its hint
let revealT = [];
function reveal(first) {
  revealT.forEach(clearTimeout); player.classList.remove('hidden');
  const at = first ? [650, 1250, 1950] : [250, 650, 0];
  revealT = [setTimeout(() => player.classList.remove('pre'), at[0]), setTimeout(() => { $('src').classList.remove('pre'); drawSrc(); }, at[1]), first ? setTimeout(() => $('srchint').classList.remove('pre'), at[2]) : 0];
}
const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// a small screen gets the plain player and version buttons only when motion is to be kept down
const smallScr = window.matchMedia && window.matchMedia('(max-width: 899px)').matches, phone = smallScr && reduce;
if (phone) { canvas.style.display = 'none'; film.classList.add('flat'); }
// the other opening (?space): no title screen above; the title lies over the space, the piece flies in and waits beside Watch
const OV = document.documentElement.classList.contains('ov') && !reduce && !phone, cover = $('cover');
if (cover && !OV) document.documentElement.classList.remove('ov');
const ovGo = () => { if (intro.go) return; intro.go = true; cover.classList.add('gone'); };
// the page opens on the space, with the title screen one scroll above it
const toSpace = (smooth) => window.scrollTo({ top: window.scrollY + film.getBoundingClientRect().top, behavior: smooth ? 'smooth' : 'instant' });
if (OV) { $('watch').addEventListener('click', ovGo); $('watch').addEventListener('pointerenter', () => { intro.hotTo = 1; }); $('watch').addEventListener('pointerleave', () => { intro.hotTo = 0; }); if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  let moved = false; ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((ev) => window.addEventListener(ev, () => { moved = true; }, { once: true, passive: true }));
  const hold = () => { if (!moved && !intro.go) toSpace(false); };   // until the visitor moves, the page stays opened on the space
  hold(); document.fonts.ready.then(hold); window.addEventListener('load', hold); [150, 500, 1200].forEach((ms) => setTimeout(hold, ms)); }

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
  placeCubes(t);
  const showNear = introDone && !intro.on;   // the suggestions come out only once the video has landed
  if (intro.on) intro.t += dt / (intro.spiral ? (OV ? 1.1 : SPIRAL_S) : intro.chained ? 1.8 : 2.2);
  if (OV && intro.on && intro.spiral && !intro.go && intro.t >= 1) { intro.t = 1; if (!intro.waiting) { intro.waiting = true; intro.waitT = t; cover.classList.add('ready'); } }   // it has arrived: it floats beside Watch until asked
  if (intro.on && intro.spiral && intro.t >= 1 && !(OV && !intro.go)) {   // the spiral hands over to the ordinary flight, from where it is and at the size it has
    const u = intro.card.card.userData; intro.spiral = false; intro.chained = true; intro.square = true; intro.t = 0; intro.revTo = Math.round((intro.rev || 0) / (Math.PI * 2)) * Math.PI * 2;
    intro.from = intro.card.card.position.clone(); intro.fromScale = intro.card.card.scale.y; intro.fromFace = 0; intro.fromEdge = 0; intro.fromStar = 0;
  }
  const facing = world.quaternion.clone().invert().multiply(camera.quaternion);
  const k1 = (r) => 1 - Math.exp(-dt * r);   // frame-rate independent easing toward a target
  // while one of the lights under the player is pointed at, the others hold still and dim
  world.userData.dimN = (world.userData.dimN || 0) + ((hover && near.indexOf(hover) >= 0 ? 1 : 0) - (world.userData.dimN || 0)) * k1(7); const dimN = world.userData.dimN;
  cells.forEach((c) => {
    const g = c.card, u = g.userData, k = near.indexOf(c), fly = intro.on && intro.card === c;
    u.glow += ((c === hover && !fly ? 1 : 0) - u.glow) * k1(5.5);
    u.hs += ((c === hover ? 1.08 : 1) - u.hs) * k1(5);
    u.occ.material.opacity = 0;
    if (fly) {
      const pt = playerTarget(), sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
      if (intro.spiral) {
        // the first flight, part one: a speck far behind the player fades in and winds toward you on a spiral, spinning, leaving a trail of light
        const S = Math.min(1, intro.t), full = ((OV ? 30 : 50) * worldPerPx(SIDE_DIST)) / CW, h = full * (0.03 + 0.97 * Math.pow(sm(S / 0.85), 1.6)), wd = h * 9 / 16, grow = 0.04 + 0.96 * Math.pow(sm(S / 0.8), 1.8), vel = 3 * (1 - S) * (1 - S), I0 = grow * (REST_GLOW + 2.2 * Math.min(1, vel * 4));   // it burns brightest while it is fast and calms as it slows to a stop
        { const wr = player.getBoundingClientRect(), fr = film.getBoundingClientRect();   // where it comes to rest: left of the player, inside the visible screen
          const x = Math.max(70, wr.left - fr.left - Math.min(140, wr.left * 0.55)), vy0 = Math.max(0, -fr.top), vy1 = Math.min(fr.height, window.innerHeight - fr.top);
          intro.end = screenToLocal(x, Math.min(vy1 - 80, Math.max(vy0 + 80, wr.top - fr.top + wr.height * 0.3)), SIDE_DIST); }
          if (OV) { const sr = $('ovslot').getBoundingClientRect(), fr = film.getBoundingClientRect(); intro.end = screenToLocal(sr.left + sr.width / 2 - fr.left, sr.top + sr.height / 2 - fr.top, SIDE_DIST); }   // in the other opening it rests in its place beside Watch
        const mv = 1 - Math.pow(1 - S, 3);   // it comes in fast and calms down as it arrives
        c.at.copy(intro.from).lerp(intro.end, mv);
        const th = mv * Math.PI * 1.1 + 2.2, dep = c.at.distanceTo(world.worldToLocal(_up.copy(camera.position))) / 12, R = 3.2 * Math.sin(Math.PI * mv) * Math.pow(dep, 0.35);   // the curve narrows with distance, so the path reads as coming out of the depth   // one wide sweeping curve, not a spiral
        _rt.set(1, 0, 0).applyQuaternion(facing); _up.set(0, 1, 0).applyQuaternion(facing);
        c.at.addScaledVector(_rt, Math.cos(th) * R * 1.5).addScaledVector(_up, Math.sin(th) * R * 0.8);
        // while it waits it is a small light: it rises and falls, turns slowly about its upright like a revolving door, and its glow swells and fades
        intro.hot = (intro.hot || 0) + ((intro.hotTo || 0) - (intro.hot || 0)) * Math.min(1, dt * 7); const hot = intro.waiting ? intro.hot : 0;   // pointing at Watch makes the light flare
        if (OV) c.at.copy(intro.end);   // in the other opening it does not fly in: it comes alight in its place, one more light in the space
        const wt = intro.waiting ? t - intro.waitT : 0, fl = Math.min(1, wt / 1.5), rv = 0.9 * (wt - (1 - Math.exp(-wt))), pulse = Math.pow(0.5 + 0.5 * Math.sin(wt * 1.5 - 1.2), 3), IW = I0 * (1 + fl * (0.9 + 1.5 * pulse)); intro.rev = rv;
        if (fl) c.at.addScaledVector(_up, Math.sin(wt * 1.1) * worldPerPx(SIDE_DIST) * 9 * fl);
        g.position.copy(c.at); u.occ.material.opacity = 1;
        // it spins at the rate the ordinary flight starts at, so the hand-over is seamless
        g.quaternion.copy(facing).multiply(_tq.setFromAxisAngle(_ta.set(0, 1, 0), rv)).multiply(REST_Q).multiply(_tq.setFromAxisAngle(_ta.set(0.35, 1, 0.25).normalize(), Math.PI * (OV ? 3 : 48) * Math.pow(1 - S, 3)));   // spinning fast, slowing to rest just as it arrives, in the pose a clicked card starts from
        g.scale.set(wd, h, 1);
        u.face.material.opacity = 0; u.tface.material.opacity = 0; u.edge.material.opacity = 0;
        { const fx = Math.min(1, fl * pulse * pulse * 1.15 + hot);   // at the height of its glow a cross of light opens out of it, as on the lights in the space, and closes again
          u.star.position.copy(c.at); u.star.scale.setScalar(worldPerPx(SIDE_DIST) * (70 + 90 * fx + 80 * hot)); u.star.material.opacity = fx; }
        const L = u.light.material.uniforms; L.uS.value.set(wd, h); L.uTime.value = t; L.uI.value = Math.min(1.3, IW * (1 + hot)); L.uGain.value = 1 + 2.2 * Math.min(1.6, IW) + 2.5 * hot; L.uFill.value = (0.4 + 0.6 * Math.min(1.5, IW)) * (1 + 0.8 * hot); ghostsTo(OV || intro.waiting ? null : g, L, t, OV || intro.waiting ? 0 : 1);
        if (OV || intro.waiting) trailTo(null, 1, pt, t); else   // no trail while it comes alight or waits in place
        trailTo(c.at, 1, pt, t, h, I0 * 0.6, cornersOf(g), Math.max(0, Math.min(1, (2.69 * (1 - S) * (1 - S) - 0.15) / 0.5)));   // a soft wake of light under the copies gives the trail its body
        u.aura.quaternion.copy(facing); setAura(u, g, Math.min(1.3, IW) * (0.6 + 1.2 * Math.min(1.3, IW)) * (1 + 0.7 * hot), 0.16);   // capped: past this the glow's own window shows as a square
        u.vis = 1; return;
      }
      const T = Math.min(1, intro.t);
      // shrink into a small square glow where it is, travel to the middle, widen to the video's shape, then fade into the title slide
      const s1 = sm(T / 0.18), a = intro.chained ? 1 - Math.pow(1 - sm((T - 0.06) / 0.42), 4) : ease(sm((T - 0.12) / 0.43)), w = ease(sm((T - 0.55) / 0.2));
      c.at.copy(intro.from).lerp(pt.pos, a); g.position.copy(c.at);
      u.occ.material.opacity = 1 - sm((T - 0.4) / 0.1);   // no new trail on the flick; what is left of the first one keeps dying away
      // it tumbles on the way, a turn and a half around a tilted axis, and settles flat just as it starts to widen
      const spin = intro.chained ? Math.pow(1 - Math.min(1, T / 0.55), 3) * Math.PI * 12 : (1 - ease(sm(T / 0.58))) * Math.PI * 2, wob = Math.sin(T * 9) * 0.25 * (1 - sm(T / 0.58));
      g.quaternion.copy(facing); if (intro.chained && intro.rev) g.quaternion.multiply(_tq.setFromAxisAngle(_ta.set(0, 1, 0), intro.rev + (intro.revTo - intro.rev) * ease(sm(T / 0.5))));   // the waiting turn runs out into the flight
      if (intro.chained) g.quaternion.multiply(_rq.copy(REST_Q).slerp(_iq, ease(sm(T / 0.55))));   // the intro's lean unwinds as it flies in
      g.quaternion.multiply(_tq.setFromAxisAngle(_ta.set(0.35 + wob, 1, 0.25).normalize(), spin));
      const h0 = Math.max(0.02, intro.fromScale), hs = pt.scale * 0.12, hm = pt.scale * 0.21, ar = intro.square ? 9 / 16 : 1 - (7 / 16) * s1;
      const hT = h0 + (hs - h0) * s1 + (hm - hs) * a, hF = hT + (pt.scale - hm) * w, wF = hT * ar + (pt.scale - hm * ar) * w;
      g.scale.set(wF, hF, 1);
      u.face.material.opacity = intro.fromFace * (1 - s1); u.tface.material.opacity = sm((T - 0.75) / 0.05);
      u.edge.material.opacity = intro.fromEdge * (1 - s1);   // the flat rim gives way to the light
      // once it has its shape it flares to full brightness; the title slide comes in under the glare, and the glare fades off it
      const Tw = 0.75, glare = sm((T - Tw + 0.08) / 0.1), gone = sm((T - Tw - 0.06) / (0.94 - Tw)), keep = 1 - gone, I0 = intro.chained ? REST_GLOW + (1 - REST_GLOW) * sm(T / 0.1) : sm(T / 0.12);
      const L = u.light.material.uniforms; L.uS.value.set(wF, hF); L.uTime.value = t; L.uI.value = I0 * (1 - 0.55 * gone);
      L.uGain.value = 1 + 3.2 * keep + (intro.first ? 2.4 : 1) * Math.exp(-Math.pow((T - 0.64) / 0.06, 2)); L.uFill.value = keep * (1 + 7 * glare * keep);
      { ghostsTo(T < 0.55 ? g : null, L, t, 1 - sm((T - 0.4) / 0.15));   // every flight to the player leaves the same trail
        if (T < 0.5) trailTo(c.at, 1, pt, t, hF, I0 * 0.55 * (1 - sm((T - 0.32) / 0.18)), cornersOf(g), Math.max(0, Math.min(1, 1 - T / 0.3))); else trailTo(null, 1, pt, t); }   // the copies follow it through the flick and are gone before it widens
      u.aura.quaternion.copy(facing); setAura(u, g, I0 * keep * (1.7 + 2.5 * glare * keep), 0.16);
      u.star.position.copy(c.at); u.star.scale.setScalar(intro.fromStarS * (1 + 1.5 * sm(T / 0.15))); u.star.material.opacity = intro.fromStar * (1 - sm(T / 0.2));
      u.vis = 1; return;
    }
    if (u.held) { u.app = 0; u.wasOut = false;   // while it is in the player it has no place in the row, and no name there
      // the playing cut's pane stays behind the player, a little inside its edges, so only its rim's glow spills out around the player;
      // when another cut is chosen it dims away and the cut returns to the space as a star
      u.hold += ((c === cur ? 1 : 0) - u.hold) * k1(c === cur ? 1.6 : 3);
      const pt = playerTarget(), ps = c === cur ? pt.scale : pt.scale * 0.93; g.position.copy(pt.pos); g.scale.setScalar(ps); g.quaternion.copy(facing);
      u.face.material.opacity = Math.max(0, u.face.material.opacity - dt * (c === cur ? 1.2 : 3.5)); if (c !== cur) u.tface.material.opacity = Math.max(0, u.tface.material.opacity - dt * 3.5);   // the playing cut's title slide stays, exactly under the player, so the player appears without a jump
      u.edge.material.opacity = 0;   // no flat plane: the glow around the player (and the fade of a cut that leaves) is the light
      { // the playing cut gives off no wide glow (the player has its own thin lit border); a cut that leaves fades out as light
        const L = u.light.material.uniforms, s2 = ps, k = c === cur ? 0 : u.hold * u.hold * (3 - 2 * u.hold);
        L.uS.value.set(s2, s2); L.uTime.value = t; L.uI.value = c === cur ? 0.45 * (1 - +getComputedStyle(player).opacity) : 0.45 * k; L.uFill.value = 0.6 * k;
        u.aura.quaternion.copy(facing); setAura(u, g, 0.45 * k, 0.14); }
      u.star.material.opacity = 0;
      if (c !== cur && u.hold < 0.02) { u.held = false; c.at.copy(c.home); u.bloom = 0; g.scale.setScalar(0.001); u.star.position.copy(c.home); u.vis = 0; u.face.material.opacity = 0; u.tface.material.opacity = 0; u.edge.material.opacity = 0; u.light.material.uniforms.uI.value = 0; u.aura.material.uniforms.uI.value = 0; }
      return;
    }
    const out = k >= 0 && showNear;
    u.vis += ((c === cur ? 0 : 1) - u.vis) * k1(2);
    const target = out ? sideTarget(k) : c.home;
    // it comes to its place from straight behind it, far off in the depth, so it only grows and brightens where it will sit
    if (out && !u.wasOut) { const cam = world.worldToLocal(_pk.copy(camera.position)); c.at.copy(target).addScaledVector(_ta.copy(target).sub(cam).normalize(), 70); u.bloom = 1; }
    u.wasOut = out;
    { const kk = k1(out ? 1.8 : 2.2), cl = out ? Math.max(0, 1 - c.at.distanceTo(target) / 1.5) : 0; c.at.lerp(target, kk + (1 - kk) * cl * cl); }   // once it is close it holds its place exactly: the space keeps turning, and a light that only chases its place sits beside its name
    { const a0 = out ? Math.max(0, Math.min(1, (1 - c.at.distanceTo(target) / 70 - 0.04) / 0.7)) : 0; u.app = out ? a0 * a0 * (3 - 2 * a0) : 0; }   // unseen at first, then fading in as it nears
    if (!out) u.bloom += (0 - u.bloom) * k1(3);   // back in the space it closes into a star again
    // each waits as a small light, like the one beside Watch: it rises and falls, turns slowly about its upright, and its glow swells and fades
    const hN = (34 * worldPerPx(SIDE_DIST)) / CW * u.hs * u.bloom, wN = hN * 9 / 16; u.rev = t * 0.9 + u.phase;
    g.position.copy(c.at); g.position.y += Math.sin(t * 1.1 + u.phase * 2) * worldPerPx(SIDE_DIST) * 7 * u.bloom;
    g.scale.set(Math.max(0.001, wN), Math.max(0.001, hN), 1); g.quaternion.copy(facing).multiply(_tq.setFromAxisAngle(_ta.set(0, 1, 0), u.rev)).multiply(REST_Q);
    u.face.material.opacity = 0; u.tface.material.opacity = 0; u.edge.material.opacity = 0;
    { const IN = u.vis * u.bloom * (out ? u.app : 1) * REST_GLOW * ((1.9 + 0.5 * (1 - dimN) * Math.pow(0.5 + 0.5 * Math.sin(t * 1.5 + u.phase * 3), 3)) * (1 - 0.45 * dimN * (1 - Math.min(1, u.glow))) + 2.2 * u.glow), L = u.light.material.uniforms;
      L.uS.value.set(Math.max(1e-3, wN), Math.max(1e-3, hN)); L.uTime.value = t; L.uI.value = Math.min(1.3, IN); L.uGain.value = 1 + (2.2 * Math.min(1.6, IN) + 1.2) * u.glow; L.uFill.value = IN > 0.001 ? (0.4 + 0.6 * Math.min(1.5, IN)) * (1 + 0.45 * u.glow) : 0;
      u.aura.quaternion.copy(facing); setAura(u, g, Math.min(1.3, IN) * (0.6 + 1.2 * Math.min(1.3, IN)) * (1 + 0.3 * u.glow), 0.16); }
    { const pz = Math.pow(0.5 + 0.5 * Math.sin(t * 1.5 + u.phase * 3), 3), fx = Math.min(1, pz * pz * 0.35 * (1 - dimN) + u.glow) * u.bloom * u.vis * (out ? u.app : 1);
      u.star.position.copy(g.position); u.star.scale.setScalar((0.6 + 0.6 * u.bloom) * (1 - u.bloom) + u.bloom * worldPerPx(SIDE_DIST) * (70 + 90 * fx + 55 * u.glow)); u.star.material.opacity = 0.9 * u.vis * (1 - u.bloom) * (0.7 + 0.3 * Math.sin(t * 1.1 + u.phase * 3)) + fx; }
  });
  if (intro.on && intro.t >= 1 && !intro.spiral) {
    intro.on = false; const c = intro.card;
    if (intro.first) { show(c, false); introDone = true; }
    c.card.scale.setScalar(c.card.scale.y);   // back to uniform scale for the held pane
    reveal(intro.first);
    c.card.userData.held = true; c.card.userData.hold = 1;   // its light carries on around the player without a dip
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
const labs = cells.map((c) => { const d = document.createElement('div'); d.className = 'plab'; d.style.setProperty('--c', COL[c.audience]); d.innerHTML = `<em>${NAME[c.audience]}</em>${c.duration}`; $('stagewrap').appendChild(d); return d; });
// when the first video has played to its end, an arrow points to the other versions under it, until one is chosen
let moreDone = false; video.addEventListener('ended', () => { if (!moreDone && !phone) $('morehint').classList.add('on'); });
const nowlab = document.createElement('div'); nowlab.className = 'plab now'; $('stagewrap').appendChild(nowlab);
function placeLabels() {
  const fr = film.getBoundingClientRect(), wr = $('stagewrap').getBoundingClientRect();
  cells.forEach((c, i) => {
    const u = c.card.userData, d = labs[i], o = c === cur ? 0 : Math.max(0, (u.bloom * (u.app || 0) - 0.6) / 0.4);
    d.style.opacity = (o * (c === hover ? 1 : 1 - 0.4 * (world.userData.dimN || 0))).toFixed(2); if (o <= 0) return;
    const p = sideTarget(near.indexOf(c) < 0 ? 0 : near.indexOf(c)).applyMatrix4(world.matrixWorld).project(camera);   // under its place in the row, steady while the light bobs and turns
    const half = d.offsetWidth / 2 + 12, px = Math.max(fr.left + half, Math.min(fr.right - half, ((p.x + 1) / 2) * fr.width + fr.left));   // kept on screen
    d.style.left = (px - wr.left) + 'px'; d.style.top = (((1 - p.y) / 2) * fr.height + fr.top - wr.top + 34) + 'px';
    d.classList.toggle('hov', c === hover);
  });
  if (cur) { nowlab.style.setProperty('--c', COL[cur.audience]); nowlab.innerHTML = `MultiCut Presentation Video for <b class="f">${NAME[cur.audience]}</b><b>${cur.duration}</b>`; const hid = player.classList.contains('hidden'); nowlab.style.transition = hid ? 'none' : ''; nowlab.style.opacity = hid ? 0 : 1; }
}

// ---- the grid at the bottom: every cut, by focus and length, beside the full explainer
const grid = $('vgrid');
grid.style.setProperty('--cols', V.durations.length);
let gh = '<div></div>' + V.durations.map((d) => `<div class="ghead">${d}</div>`).join('');
V.audiences.forEach((a) => {
  gh += `<div class="rlab" style="--c:${COL[a]}"><i></i>${NAME[a]}</div>`;
  V.durations.forEach((d) => { const c = byKey[`${a}|${d}`]; gh += c ? `<button class="vthumb" data-key="${c.key}" style="--c:${COL[a]}"><img loading="lazy" src="${BASE + c.poster}" alt=""><span class="len">${fmt(Math.round(c.seconds))}</span></button>` : '<div></div>'; });
});
gh += '<div class="ghint" id="ghint"><span>Click on any of the variations to view</span><svg aria-hidden="true"><path/></svg></div>';   // a pointer to the cut that is showing, until another is chosen
grid.innerHTML = gh;
// the pointer stands over the cut that is showing (General, 30 s), its line running down past the column's heading to the thumbnail
const placeGhint = () => { const h = $('ghint'), b = grid.querySelector('.vthumb[data-key="general|30 s"]') || grid.querySelector('.vthumb'); if (!h || !b) return;
  const H = Math.max(16, b.offsetTop - 9), sv = h.querySelector('svg'); h.style.setProperty('--x', (b.offsetLeft + 2) + 'px'); h.style.setProperty('--y', (b.offsetTop - 4) + 'px');
  sv.setAttribute('viewBox', `0 0 16 ${H}`); sv.style.height = H + 'px'; sv.querySelector('path').setAttribute('d', `M8 1V${H - 2}M2 ${H - 8}l6 6 6-6`); };
placeGhint(); window.addEventListener('resize', placeGhint); document.fonts.ready.then(placeGhint); window.addEventListener('load', placeGhint);
// the grid has its own player, under it
const gv = $('gvideo'), gn = $('gname');
const gshow = (c, play) => {
  gv.style.setProperty('--c', c ? COL[c.audience] : '#ffffff');   // the player is edged in the colour of the cut it is showing
  if (c) { gv.src = BASE + c.file; gv.poster = BASE + c.poster; gn.innerHTML = `<i style="--c:${COL[c.audience]}"></i>${titleOf(c)}`; }
  else { gv.src = BASE + 'multicut_long_myvoice.mp4?v=31dec2'; gv.poster = BASE + 'clips/wall.jpg'; gn.innerHTML = '<i style="--c:#ffffff"></i>Full explainer'; }
  grid.querySelectorAll('.vthumb').forEach((b) => b.classList.toggle('on', !!c && b.dataset.key === c.key));
  document.querySelector('.vthumb[data-master]').classList.toggle('on', !c);
  if (play) gv.play().catch(() => {});
};
grid.addEventListener('click', (e) => { const b = e.target.closest('.vthumb'); if (!b) return; $('ghint').classList.add('off'); gshow(byKey[b.dataset.key], true); });
const ml = $('masterlen'); if (ml) ml.textContent = fmt(N.length);
document.querySelector('.vthumb[data-master]').addEventListener('click', () => { $('ghint').classList.add('off'); gshow(null, true); });
gshow(byKey['general|30 s'] || null, false);
const markGrid = () => {};
const start = (location.hash || '').slice(1).replace(/-/g, '_');
const first = cells.find((c) => c.name === start) || byKey['general|5 min'] || cells[0];
show(first, false);
if (reduce || phone) { introStarted = true; introDone = true; camera.position.copy(CAM_END); }
else {
  player.style.transition = 'none'; player.classList.add('hidden'); void player.offsetWidth; player.style.transition = '';   // hidden at once, not faded out: it was never meant to be seen yet
  new IntersectionObserver((es, ob) => { if (es.some((e) => e.isIntersecting)) { ob.disconnect(); introStarted = true; setTimeout(() => { const c = cur; cur = null; flyIn(c, true); }, OV ? 250 : 1400); } }, { threshold: 0.35 }).observe(film);
}
window.__mc = { dbg() { return near.map((c) => ({ n: c.name, b: +c.card.userData.bloom.toFixed(2), v: +c.card.userData.vis.toFixed(2), d: +c.at.distanceTo(sideTarget(near.indexOf(c))).toFixed(2) })).concat([{ introDone, cur: cur && cur.name }]); }, nearPos() { const fr = film.getBoundingClientRect(); return near.map((c) => { const q = c.card.getWorldPosition(new THREE.Vector3()).project(camera); return { name: c.name, x: ((q.x + 1) / 2) * fr.width + fr.left, y: ((1 - q.y) / 2) * fr.height + fr.top }; }); }, get hover() { return hover && hover.name; }, get cur() { return cur && cur.name; }, get intro() { return intro.on; } };
if (!phone) requestAnimationFrame(frame);
// "Watch the video" lands with the player in the middle of the screen
// (also when the page is opened at #film: the browser's own jump puts the section's top edge at the top, which sits too high)
// what is centred is the whole of it: the title line over the player, the player, its timeline, and the row of other versions under it
function centerPlayer(smooth) { const r = $('player').getBoundingClientRect(); if (!r.height) return false; const wr = $('stagewrap').getBoundingClientRect(), top = r.top - 62, bot = wr.bottom + (phone ? 12 : 150), h = bot - top;
  window.scrollTo({ top: window.scrollY + (h > window.innerHeight - 24 ? top - 12 : top + h / 2 - window.innerHeight / 2), behavior: smooth && !reduce ? 'smooth' : 'instant' }); return true; }
document.querySelector('a.down[href="#film"]')?.addEventListener('click', (e) => { if (OV && !intro.go) { e.preventDefault(); toSpace(true); return; } if (centerPlayer(true)) { e.preventDefault(); history.replaceState(null, '', '#film'); } });
if (OPEN_AT && !OV) { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; centerPlayer(false); document.fonts.ready.then(() => centerPlayer(false)); [150, 500, 1200].forEach((ms) => setTimeout(() => centerPlayer(false), ms)); }
window.addEventListener('hashchange', () => { if (location.hash === '#film') centerPlayer(true); });
document.documentElement.classList.remove('pre3d');   // the player's first state is set; it may be drawn now
