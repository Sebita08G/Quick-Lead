/* ==========================================================================
   CUBIC STRIKE - Shooter 3D en tercera persona (Three.js r128)
   ========================================================================== */
(function () {
'use strict';

if (typeof THREE === 'undefined') {
  document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;top:40%;width:100%;text-align:center;color:#ff8a8a;z-index:99">No se pudo cargar Three.js. Comprueba que existe lib/three.min.js o que tienes conexión a internet.</p>');
  return;
}

/* ------------------------------------------------------------------ CONFIG */
const CFG = {
  res: 0.7,              // escala de resolución interna (menor = más pixelado)
  sens: 0.0022,          // sensibilidad del ratón
  fireRate: 0.17,        // segundos entre disparos del jugador
  maxHp: 3,
  regenDelay: 3.0,       // segundos sin daño antes de regenerar
  regenRate: 24,         // vida por segundo
  enemyDmg: 1,
  enemyMelee: 28,
  lives: 5,              // vidas del jugador
  enemyRespawn: 3,       // segundos hasta que un bot muerto reaparece
  playerBulletSpeed: 700,
  enemyBulletSpeed: 350
};
const STEP = 0.55;       // altura máxima que se sube andando
const GRAV = 26;

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const $ = (id) => document.getElementById(id);

/* ------------------------------------------------------------------ AUDIO */
const Snd = {
  ctx: null, master: null, noiseBuf: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.45;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  },
  noise(dur, f0, f1, vol, type, delay) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (delay || 0);
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const fl = this.ctx.createBiquadFilter(); fl.type = type || 'lowpass';
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(fl); fl.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  },
  tone(type, f0, f1, dur, vol, delay) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  },
  play(name, v) {
    if (!this.ctx) return;
    v = v === undefined ? 1 : v;
    switch (name) {
      case 'shot':   this.noise(0.13, 3500, 400, 0.7 * v); this.tone('square', 240, 60, 0.1, 0.25 * v); break;
      case 'eshot':  this.noise(0.16, 1800, 300, 0.5 * v); this.tone('sawtooth', 150, 50, 0.13, 0.2 * v); break;
      case 'impact': this.noise(0.06, 4500, 1500, 0.28 * v); break;
      case 'hit':    this.tone('square', 520, 240, 0.07, 0.25 * v); break;
      case 'head':   this.tone('triangle', 900, 1800, 0.14, 0.35 * v); this.tone('square', 300, 100, 0.12, 0.2 * v); break;
      case 'knife':  this.noise(0.18, 600, 5500, 0.35 * v, 'bandpass'); break;
      case 'knifehit': this.noise(0.1, 2500, 500, 0.5 * v); this.tone('sawtooth', 200, 70, 0.15, 0.3 * v); break;
      case 'hurt':   this.tone('sawtooth', 170, 55, 0.25, 0.4 * v); this.noise(0.12, 1500, 200, 0.3 * v); break;
      case 'death':  this.tone('square', 320, 40, 0.5, 0.3 * v); this.noise(0.4, 2000, 100, 0.3 * v); break;
      case 'win':    [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.18, 0.25, i * 0.15)); break;
      case 'tick':   this.tone('square', 880, 880, 0.08, 0.2); break;
      case 'lose':   [392, 330, 262, 196].forEach((f, i) => this.tone('sawtooth', f, f * 0.95, 0.3, 0.28, i * 0.22)); break;
    }
  }
};

/* ------------------------------------------------------------------ RENDER */
const canvasHost = $('game');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * CFG.res);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
canvasHost.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e1c);
scene.fog = new THREE.Fog(0x0b0e1c, 38, 95);
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 160);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

/* ---------------------------------------------------------------- TEXTURAS */
function makeTex(draw, size, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function R(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function speckle(g, s, n, cols) {
  for (let i = 0; i < n; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 1, 1, cols[(Math.random() * cols.length) | 0]);
}

const TEX = {};
TEX.noise = makeTex((g, s) => { R(g, 0, 0, s, s, '#ececec'); speckle(g, s, 14, ['#ffffff', '#d2d2d2', '#f6f6f6']); }, 8, true);
TEX.floor = makeTex((g, s) => {
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
    R(g, tx * 16, ty * 16, 16, 16, '#1d2442');
    R(g, tx * 16 + 1, ty * 16 + 1, 14, 14, (tx + ty) % 2 ? '#37436b' : '#3e4b7a');
    R(g, tx * 16 + 1, ty * 16 + 1, 14, 1, '#5a69a3');
    R(g, tx * 16 + 2, ty * 16 + 2, 1, 1, '#8696cc'); R(g, tx * 16 + 13, ty * 16 + 13, 1, 1, '#8696cc');
  }
  speckle(g, s, 40, ['#2c3659', '#46558a']);
}, 32, true);
TEX.wall = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#7b879f');
  R(g, 0, 0, s, 2, '#444d66'); R(g, 0, 16, s, 2, '#444d66');
  R(g, 0, 2, s, 1, '#a3aec6'); R(g, 0, 18, s, 1, '#a3aec6');
  R(g, 0, 0, 2, s, '#444d66'); R(g, 16, 0, 2, s, '#444d66');
  R(g, 0, 24, s, 6, '#56648c'); R(g, 0, 21, s, 1, '#2ee6e6');
  [[4, 5], [12, 5], [22, 5], [28, 5], [4, 22], [28, 22]].forEach(p => R(g, p[0], p[1], 2, 2, '#d3dbee'));
  speckle(g, s, 60, ['#6d7992', '#8a96ae']);
}, 32, true);
function containerTex(col, dark, light) {
  return makeTex((g, s) => {
    R(g, 0, 0, s, s, col);
    for (let x = 2; x < s - 2; x += 4) { R(g, x, 2, 1, s - 4, dark); R(g, x + 1, 2, 1, s - 4, light); }
    R(g, 0, 0, s, 2, dark); R(g, 0, s - 2, s, 2, dark); R(g, 0, 0, 2, s, dark); R(g, s - 2, 0, 2, s, dark);
    R(g, 12, 12, 8, 3, '#111'); R(g, 13, 13, 6, 1, '#ffd23f');
  }, 32, true);
}
TEX.cont = [
  containerTex('#2d97a6', '#1b5d68', '#4cc4d3'),
  containerTex('#c23b2b', '#7a2218', '#ee6a57'),
  containerTex('#dcab2c', '#8b6a12', '#fbd75e'),
  containerTex('#5560d0', '#2f3786', '#7f8af2')
];
TEX.crate = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#b8742c');
  for (let i = 2; i < 14; i++) { R(g, i, i, 1, 1, '#8c551e'); R(g, 15 - i, i, 1, 1, '#8c551e'); }
  R(g, 0, 0, s, 2, '#6a3a12'); R(g, 0, s - 2, s, 2, '#6a3a12'); R(g, 0, 0, 2, s, '#6a3a12'); R(g, s - 2, 0, 2, s, '#6a3a12');
  speckle(g, s, 20, ['#cf8a3c', '#a2631f']);
}, 16, true);
TEX.col = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#4a5068');
  R(g, 0, 0, 2, s, '#2b2f40'); R(g, 14, 0, 2, s, '#2b2f40');
  R(g, 7, 0, 2, s, '#38f2ff'); R(g, 6, 0, 1, s, '#1a8b97'); R(g, 9, 0, 1, s, '#1a8b97');
  speckle(g, s, 18, ['#5c6382', '#3b4054']);
}, 16, true);
TEX.plat = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#59607a'); R(g, 2, 2, 12, 12, '#666e8c');
  for (let x = 0; x < 16; x++) { R(g, x, 0, 1, 2, ((x >> 2) & 1) ? '#ffcc00' : '#1a1a1a'); R(g, x, 14, 1, 2, ((x >> 2) & 1) ? '#1a1a1a' : '#ffcc00'); }
  speckle(g, s, 14, ['#747c9b', '#4a516b']);
}, 16, true);
TEX.low = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#8d92a0'); R(g, 0, 5, s, 6, '#d83a3a');
  for (let x = 0; x < 16; x += 4) R(g, x, 5, 2, 6, '#f2f2f2');
  R(g, 0, 0, s, 1, '#b8bdca'); speckle(g, s, 20, ['#7a7f8d', '#a0a5b2']);
}, 16, true);

/* ---------------------------------------------------------------- MATERIALES */
const lam = (tex, color) => new THREE.MeshLambertMaterial({ map: tex, color: color === undefined ? 0xffffff : color });
const M = {
  floor: lam(TEX.floor), wall: lam(TEX.wall), crate: lam(TEX.crate), col: lam(TEX.col),
  plat: lam(TEX.plat), low: lam(TEX.low), cont: TEX.cont.map(t => lam(t)), step: lam(TEX.plat),
  dark: new THREE.MeshLambertMaterial({ color: 0x1a1d2c })
};
const basic = (c) => new THREE.MeshBasicMaterial({ color: c });
const unitBox = new THREE.BoxGeometry(1, 1, 1);

function boxGeo(w, h, d, unit) {
  unit = unit || 2;
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const sc = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * sc[f][0] / unit, uv.getY(i) * sc[f][1] / unit);
  }
  return g;
}

/* ------------------------------------------------------------------- MAPA */
const colliders = [];          // {x0,x1,z0,z1,top}
const BOUND = 27;
let mapRoot = new THREE.Group(); scene.add(mapRoot);
let MAP_HOME_DATA = [[0,23,0],[-17,-20,0],[14,17.5,0],[0,-15,1.5],[22,-18,0],[-23,14,0],[8,-24,0],[-22,-4,0],[6,12,0],[-8,-17,0],[23,5,0],[-4,24,0]];
let selectedMap = 'base';

function addSolid(cx, cz, w, d, h, mat, y0) {
  y0 = y0 || 0;
  const m = new THREE.Mesh(boxGeo(w, h, d), mat);
  m.position.set(cx, y0 + h / 2, cz);
  m.castShadow = true; m.receiveShadow = true;
  mapRoot.add(m);
  colliders.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, top: y0 + h });
  return m;
}
function addDeco(cx, cy, cz, w, h, d, mat) {
  const m = new THREE.Mesh(unitBox, mat);
  m.scale.set(w, h, d); m.position.set(cx, cy, cz);
  mapRoot.add(m);
  return m;
}

function buildBaseLevel() {
  // Suelo: bloques grandes instanciados
  const tiles = 14, ts = 4;
  const floorMesh = new THREE.InstancedMesh(boxGeo(ts, 0.5, ts), M.floor, tiles * tiles);
  const mat4 = new THREE.Matrix4(), col = new THREE.Color();
  let k = 0;
  for (let i = 0; i < tiles; i++) for (let j = 0; j < tiles; j++) {
    mat4.setPosition(-26 + i * ts, -0.25, -26 + j * ts);
    floorMesh.setMatrixAt(k, mat4);
    const v = 0.82 + ((i * 7 + j * 3) % 5) * 0.045;
    col.setRGB(v, v, v * 1.02);
    floorMesh.setColorAt(k, col);
    k++;
  }
  floorMesh.instanceMatrix.needsUpdate = true;
  if (floorMesh.instanceColor) floorMesh.instanceColor.needsUpdate = true;
  floorMesh.receiveShadow = true;
  mapRoot.add(floorMesh);

  // Suelo exterior oscuro
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0x0c1020 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.6; mapRoot.add(outer);

  // Muros perimetrales
  addSolid(0, -28, 58, 2, 6, M.wall);
  addSolid(0, 28, 58, 2, 6, M.wall);
  addSolid(-28, 0, 2, 58, 6, M.wall);
  addSolid(28, 0, 2, 58, 6, M.wall);

  // [tipo, cx, cz, w, d, h, extra]
  const OBST = [
    ['wall', -14, -14, 1, 20, 5], ['wall', -20, -14, 1, 20, 5],
    ['wall', 12.5, 8, 5, 1, 5], ['wall', 20.5, 8, 5, 1, 5],
    ['wall', 10, 14, 1, 12, 5], ['wall', 23, 14, 1, 12, 5],
    ['wall', 12, 20, 4, 1, 5], ['wall', 20, 20, 6, 1, 5],
    ['col', 5, 5, 1.4, 1.4, 5], ['col', -5, 5, 1.4, 1.4, 5], ['col', 5, -5, 1.4, 1.4, 5], ['col', -5, -5, 1.4, 1.4, 5],
    ['plat', 0, -14, 8, 6, 1.5], ['step', 0, -9.5, 4, 1, 0.5], ['step', 0, -10.5, 4, 1, 1.0],
    ['low', -10, 0, 5, 0.8, 1.2], ['low', 10, 0, 5, 0.8, 1.2], ['low', 0, 13, 6, 0.8, 1.2], ['low', -3, -21, 4, 0.8, 1.2],
    ['cont', -23, 8, 2.4, 7, 2.6, 0], ['cont', 22, -8, 7, 2.4, 2.6, 1], ['cont', 16, -20, 2.4, 6, 2.6, 2],
    ['cont', -8, 20, 6, 2.4, 2.6, 3], ['cont', 19.5, 16, 4.4, 2.2, 2.4, 1],
    ['crate', -8, 9, 1.6, 1.6, 1.6], ['crate', -6.4, 9.8, 1.2, 1.2, 1.2],
    ['crate', 9, -12, 2, 2, 2], ['crate', 11.2, -12.6, 1.6, 1.6, 1.2],
    ['crate', -18, 20, 1.8, 1.8, 1.8], ['crate', -20.2, 21.4, 1.4, 1.4, 1.4],
    ['crate', 4, 18, 1.6, 1.6, 1.6], ['crate', -24, -22, 2, 2, 2], ['crate', -22, -24.5, 1.6, 1.6, 1.6],
    ['crate', 24, -24, 2, 2, 2.4], ['crate', -17.8, -10, 1.6, 1.6, 1.6], ['crate', 14, 13, 1.6, 1.6, 1.6],
    ['crate', -12, -22, 1.6, 1.6, 1.6], ['crate', 12, 22.5, 1.6, 1.6, 1.6]
  ];
  const lampCols = [0x33f0ff, 0xff3fb4, 0xffd23f, 0x3dff7a];
  let colI = 0;
  OBST.forEach(o => {
    const t = o[0];
    let mat = M.wall;
    if (t === 'col') mat = M.col; else if (t === 'plat') mat = M.plat; else if (t === 'step') mat = M.step;
    else if (t === 'low') mat = M.low; else if (t === 'crate') mat = M.crate; else if (t === 'cont') mat = M.cont[o[6]];
    addSolid(o[1], o[2], o[3], o[4], o[5], mat);
    if (t === 'col') { // lámpara de neón sobre cada columna
      addDeco(o[1], 5.15, o[2], 0.7, 0.3, 0.7, basic(lampCols[colI % 4]));
      colI++;
    }
  });

  // Decoración: tiras de neón y puertas tecnológicas en los muros
  const neon = [0x33f0ff, 0xff3fb4, 0xffd23f, 0x3dff7a];
  addDeco(0, 4.2, -26.92, 52, 0.18, 0.1, basic(neon[0]));
  addDeco(0, 4.2, 26.92, 52, 0.18, 0.1, basic(neon[1]));
  addDeco(-26.92, 4.2, 0, 0.1, 0.18, 52, basic(neon[2]));
  addDeco(26.92, 4.2, 0, 0.1, 0.18, 52, basic(neon[3]));
  function door(x, z, side, color) {
    const along = side === 'n' || side === 's';
    const off = side === 'n' ? 0.15 : side === 's' ? -0.15 : side === 'w' ? 0.15 : -0.15;
    const px = along ? x : (side === 'w' ? -27 : 27) + off;
    const pz = along ? (side === 'n' ? -27 : 27) + off : z;
    const off2 = off * 1.9;
    addDeco(px, 2, pz, along ? 3.6 : 0.3, 4, along ? 0.3 : 3.6, M.dark);
    addDeco(along ? x : px + off2 - off, 1.9, along ? pz + off2 - off : z, along ? 2.6 : 0.12, 3.4, along ? 0.12 : 2.6, basic(color));
    addDeco(along ? x : px + off2 - off, 1.9, along ? pz + off2 - off : z, along ? 0.12 : 0.14, 3.4, along ? 0.14 : 0.12, M.dark);
  }
  door(-12, 0, 'n', neon[0]); door(12, 0, 'n', neon[1]);
  door(-14, 0, 's', neon[2]); door(14, 0, 's', neon[3]);
  door(0, -14, 'w', neon[1]); door(0, 14, 'w', neon[0]);
  door(0, -14, 'e', neon[3]); door(0, -2, 'e', neon[2]);
  // Paneles luminosos
  [[-20, 2.6, -26.9, 0], [20, 2.6, -26.9, 1], [-22, 2.6, 26.9, 2], [22, 2.6, 26.9, 3]].forEach(p => {
    addDeco(p[0], p[1], p[2], 1.6, 1.0, 0.08, basic(neon[p[3]]));
  });

  // Luces
  mapRoot.add(new THREE.HemisphereLight(0xb4c0ff, 0x2a2f55, 0.95));
  const sun = new THREE.DirectionalLight(0xfff0dd, 0.85);
  sun.position.set(18, 42, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 5; sc.far = 110;
  sun.shadow.bias = -0.0008;
  mapRoot.add(sun);
  [[5, 5.6, 5, 0], [-5, 5.6, 5, 1], [5, 5.6, -5, 2], [-5, 5.6, -5, 3]].forEach(p => {
    const l = new THREE.PointLight(lampCols[p[3]], 0.9, 24);
    l.position.set(p[0], p[1], p[2]); mapRoot.add(l);
  });
}

/* ======================================================================
   SISTEMA DE MAPAS
   Cada mapa nuevo es un objeto en MAPS con: name, env (cielo/niebla), build(K) y homes (puntos de inicio).
   Todos usan el mismo tamaño que el mapa base: arena de 54 x 54 m (límites en +-27).
   ====================================================================== */
const MAPS = {};
const MATCACHE = {};
const rr = (a) => a[(Math.random() * a.length) | 0];
// Material con textura pixelada. unit = metros que cubre una repetición de la textura.
function pmat(draw, size, unit, opts) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ map: makeTex(draw, size, true) }, opts || {}));
  m.userData.unit = unit || 2;
  return m;
}
const NBC = {};
function nb(c) { return NBC[c] || (NBC[c] = new THREE.MeshBasicMaterial({ color: c })); }

function kit() {
  const K = {};
  const U = (mat) => (mat.userData && mat.userData.unit) || 2;
  const mk = (geo, mat, shadow) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; mapRoot.add(m); return m;
  };
  // Bloque sólido con colisión (desde el suelo hasta y0+h)
  K.solid = (cx, cz, w, d, h, mat, y0) => {
    y0 = y0 || 0;
    const m = mk(boxGeo(w, h, d, U(mat)), mat, true);
    m.position.set(cx, y0 + h / 2, cz);
    colliders.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, top: y0 + h });
    return m;
  };
  K.rect = (x0, z0, x1, z1, h, mat, y0) => K.solid((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, h, mat, y0);
  // Decoración sin colisión con textura a escala
  K.panel = (cx, cy, cz, w, h, d, mat) => {
    const m = mk(boxGeo(w, h, d, U(mat)), mat, false); m.position.set(cx, cy, cz); return m;
  };
  K.glow = (cx, cy, cz, w, h, d, color) => {
    const m = new THREE.Mesh(unitBox, nb(color)); m.scale.set(w, h, d); m.position.set(cx, cy, cz); mapRoot.add(m); return m;
  };
  // Zona de suelo con otro material (losa muy fina sin colisión)
  K.decal = (x0, z0, x1, z1, mat, y) => {
    const m = mk(boxGeo(x1 - x0, 0.05, z1 - z0, U(mat)), mat, false);
    m.castShadow = false; m.position.set((x0 + x1) / 2, (y || 0) + 0.025, (z0 + z1) / 2); return m;
  };
  K.floor = (mat) => {
    const tiles = 14, ts = 4, u = U(mat);
    const fm = new THREE.InstancedMesh(boxGeo(ts, 0.5, ts, u), mat, tiles * tiles);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    let k = 0;
    for (let i = 0; i < tiles; i++) for (let j = 0; j < tiles; j++) {
      m4.setPosition(-26 + i * ts, -0.25, -26 + j * ts); fm.setMatrixAt(k, m4);
      const v = 0.9 + ((i * 7 + j * 5) % 4) * 0.035; col.setRGB(v, v, v); fm.setColorAt(k, col); k++;
    }
    fm.instanceMatrix.needsUpdate = true; if (fm.instanceColor) fm.instanceColor.needsUpdate = true;
    fm.receiveShadow = true; mapRoot.add(fm);
  };
  K.ground = (color) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshLambertMaterial({ color: color }));
    o.rotation.x = -Math.PI / 2; o.position.y = -0.6; mapRoot.add(o);
  };
  K.border = (mat, h) => {
    K.solid(0, -28, 58, 2, h, mat); K.solid(0, 28, 58, 2, h, mat);
    K.solid(-28, 0, 2, 58, h, mat); K.solid(28, 0, 2, 58, h, mat);
  };
  // Muros con huecos (puertas). Los dinteles son solo decorativos.
  K.wallX = (x0, x1, z, t, h, mat, gaps, lintel) => {
    let cur = x0; const g = (gaps || []).slice().sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < g.length; i++) {
      if (g[i][0] > cur) K.rect(cur, z - t / 2, g[i][0], z + t / 2, h, mat);
      if (lintel && h > 3.0) K.panel((g[i][0] + g[i][1]) / 2, (3.0 + h) / 2, z, g[i][1] - g[i][0], h - 3.0, t, lintel);
      cur = g[i][1];
    }
    if (x1 > cur) K.rect(cur, z - t / 2, x1, z + t / 2, h, mat);
  };
  K.wallZ = (z0, z1, x, t, h, mat, gaps, lintel) => {
    let cur = z0; const g = (gaps || []).slice().sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < g.length; i++) {
      if (g[i][0] > cur) K.rect(x - t / 2, cur, x + t / 2, g[i][0], h, mat);
      if (lintel && h > 3.0) K.panel(x, (3.0 + h) / 2, (g[i][0] + g[i][1]) / 2, t, h - 3.0, g[i][1] - g[i][0], lintel);
      cur = g[i][1];
    }
    if (z1 > cur) K.rect(x - t / 2, cur, x + t / 2, z1, h, mat);
  };
  // Hueco rectangular hueco (edificio con paredes): hollow(x0,z0,x1,z1,t,h,mat,{n:[gaps],s:[gaps],w:[gaps],e:[gaps]})
  K.hollow = (x0, z0, x1, z1, t, h, mat, g, lintel) => {
    g = g || {};
    K.wallX(x0, x1, z0 + t / 2, t, h, mat, g.n, lintel);
    K.wallX(x0, x1, z1 - t / 2, t, h, mat, g.s, lintel);
    K.wallZ(z0 + t, z1 - t, x0 + t / 2, t, h, mat, g.w, lintel);
    K.wallZ(z0 + t, z1 - t, x1 - t / 2, t, h, mat, g.e, lintel);
  };
  // Escalera hasta una plataforma: axis 'x' => el borde de la plataforma está en x=edge;
  // out = sentido (+1/-1) hacia donde baja la escalera; c = centro en el otro eje; H = altura.
  K.stairs = (axis, edge, out, c, width, H, mat) => {
    const n = Math.ceil(H / 0.45), rise = H / n;
    for (let j = 1; j <= n; j++) {
      const dist = 0.45 + (n - j) * 0.82;
      if (axis === 'x') K.solid(edge + out * dist, c, 0.9, width, j * rise, mat);
      else K.solid(c, edge + out * dist, width, 0.9, j * rise, mat);
      colliders[colliders.length - 1].stair = true;
    }
    return n * 0.82 + 0.1;
  };
  K.lights = (hemiSky, hemiGround, hemiI, sunColor, sunI, sunPos) => {
    mapRoot.add(new THREE.HemisphereLight(hemiSky, hemiGround, hemiI));
    const sun = new THREE.DirectionalLight(sunColor, sunI);
    sun.position.set(sunPos[0], sunPos[1], sunPos[2]); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -44; sc.right = 44; sc.top = 44; sc.bottom = -44; sc.near = 5; sc.far = 120;
    sun.shadow.bias = -0.0008; mapRoot.add(sun);
  };
  K.point = (color, intensity, dist, x, y, z) => {
    const l = new THREE.PointLight(color, intensity, dist); l.position.set(x, y, z); mapRoot.add(l);
  };
  K.tree = (x, z, sz, T) => {
    K.solid(x, z, 0.9, 0.9, 4.4, T.bark);
    K.panel(x, 5.2, z, sz, 1.6, sz, T.leaf);
    K.panel(x + sz * 0.18, 6.5, z - sz * 0.14, sz * 0.62, 1.3, sz * 0.62, T.leaf);
  };
  return K;
}

// Cúpula de cielo con degradado y nubes de bloques
function skyDome(top, horizon, clouds) {
  const R0 = 125, g = new THREE.SphereGeometry(R0, 20, 12), pos = g.attributes.position, col = [];
  const ct = new THREE.Color(top), ch = new THREE.Color(horizon), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = clamp((pos.getY(i) / R0 + 0.05) / 0.9, 0, 1);
    c.copy(ch).lerp(ct, Math.pow(t, 0.7)); col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -2; mapRoot.add(m);
  if (clouds) {
    const cm = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    for (let i = 0; i < 14; i++) {
      const a = rnd(0, Math.PI * 2), r = rnd(45, 95), y = rnd(32, 55);
      const grp = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(unitBox, cm); b.scale.set(rnd(8, 16), rnd(2.5, 4), rnd(6, 10)); b.position.set(k * 6 - 9, rnd(-1, 1), rnd(-3, 3)); grp.add(b);
      }
      grp.position.set(Math.cos(a) * r, y, Math.sin(a) * r); grp.rotation.y = rnd(0, 3); mapRoot.add(grp);
    }
  }
}

/* ------------------------------------------------- registro y carga de mapas */
const MAP_LIST = [
  { id: 'base', name: 'MAPA BASE' },
  { id: 'jungle', name: 'GUARIDA EN LA JUNGLA' },
  { id: 'desert', name: 'CIUDAD DESÉRTICA' },
  { id: 'mansion', name: 'MANSIÓN MODERNA' },
  { id: 'mall', name: 'CENTRO COMERCIAL' }
];
const BASE_HOMES = [[0, 23, 0], [-17, -20, 0], [14, 17.5, 0], [0, -15, 1.5], [22, -18, 0], [-23, 14, 0], [8, -24, 0], [-22, -4, 0], [6, 12, 0], [-8, -17, 0], [23, 5, 0], [-4, 24, 0]];
function applyEnvironment(id) {
  const d = MAPS[id];
  if (!d) { scene.background = new THREE.Color(0x0b0e1c); scene.fog = new THREE.Fog(0x0b0e1c, 38, 95); return; }
  scene.background = new THREE.Color(d.env.fog[0]);
  scene.fog = new THREE.Fog(d.env.fog[0], d.env.fog[1], d.env.fog[2]);
}
function disposeMapRoot(root) {
  root.traverse(o => { if (o.geometry && o.geometry !== unitBox) o.geometry.dispose(); });
}
function buildLevel(id) {
  selectedMap = MAPS[id] ? id : 'base';
  if (mapRoot) { scene.remove(mapRoot); disposeMapRoot(mapRoot); }
  mapRoot = new THREE.Group(); scene.add(mapRoot); colliders.length = 0;
  applyEnvironment(selectedMap);
  if (selectedMap === 'base') {
    MAP_HOME_DATA.splice(0, MAP_HOME_DATA.length, ...BASE_HOMES.map(h => h.slice()));
    buildBaseLevel(); return;
  }
  const d = MAPS[selectedMap], K = kit();
  if (d.env.sky) skyDome(d.env.sky[0], d.env.sky[1], d.env.clouds);
  d.build(K);
  MAP_HOME_DATA.splice(0, MAP_HOME_DATA.length, ...d.homes.map(h => h.slice()));
}

/* ================================================== MAPA: GUARIDA EN LA JUNGLA */
function jungleT() {
  if (MATCACHE.jungle) return MATCACHE.jungle;
  const T = {};
  T.grass = pmat((g, s) => {
    R(g, 0, 0, s, s, '#3f7b35');
    for (let i = 0; i < 90; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 1, 2 + ((Math.random() * 2) | 0), rr(['#2f6a2c', '#4c9040', '#5aa84a', '#356f30']));
    speckle(g, s, 14, ['#79b95a', '#2a5a28']);
  }, 32, 4);
  T.dirt = pmat((g, s) => {
    R(g, 0, 0, s, s, '#8b6b47'); speckle(g, s, 80, ['#745630', '#9d7c55', '#6a4e2c']);
    for (let i = 0; i < 7; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 2, 2, '#b0a290');
  }, 32, 4);
  T.rock = pmat((g, s) => {
    R(g, 0, 0, s, s, '#6c7567');
    for (let i = 0; i < 9; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 5 + ((Math.random() * 6) | 0), 3 + ((Math.random() * 4) | 0), rr(['#5a6456', '#7b8575', '#566052']));
    for (let i = 0; i < 5; i++) R(g, (Math.random() * s) | 0, (Math.random() * 8) | 0, 6, 3, '#4f7a3a');
    R(g, 0, 0, s, 1, '#8a9484');
    for (let i = 0; i < 4; i++) R(g, (Math.random() * s) | 0, 10, 1, 10, '#3e4639');
  }, 32, 2);
  T.temple = pmat((g, s) => {
    R(g, 0, 0, s, s, '#8e9a80');
    for (let y = 0; y < s; y += 8) { R(g, 0, y, s, 1, '#5d6b58'); for (let x = ((y / 8) % 2) * 8; x < s; x += 16) R(g, x, y, 1, 8, '#5d6b58'); }
    for (let i = 0; i < 6; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 4, 2, '#4f7a3a');
    R(g, 13, 13, 6, 6, '#6d7a63'); R(g, 15, 15, 2, 2, '#33e0d0');
  }, 32, 2);
  T.bark = pmat((g, s) => {
    R(g, 0, 0, s, s, '#5b3c22');
    for (let x = 0; x < s; x += 3) { R(g, x, 0, 1, s, '#3d2815'); R(g, x + 1, 0, 1, s, '#7a5232'); }
    speckle(g, s, 10, ['#2c1c0e']);
  }, 16, 2);
  T.leaf = pmat((g, s) => {
    R(g, 0, 0, s, s, '#2b7a3c');
    for (let i = 0; i < 10; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 3, 3, rr(['#3fa055', '#1f5c2e', '#48b062']));
  }, 16, 2);
  T.vine = pmat((g, s) => {
    R(g, 0, 0, s, s, '#355f2b');
    for (let x = 1; x < s; x += 4) R(g, x, 0, 1, 8 + ((Math.random() * 20) | 0), '#4c8a3a');
    speckle(g, s, 16, ['#244a22', '#5aa84a']);
  }, 16, 2);
  T.labWall = pmat((g, s) => {
    R(g, 0, 0, s, s, '#d6e2e4');
    R(g, 0, 0, s, 2, '#8aa4aa'); R(g, 0, 16, s, 2, '#8aa4aa'); R(g, 0, 0, 2, s, '#8aa4aa'); R(g, 16, 0, 2, s, '#8aa4aa');
    R(g, 0, 24, s, 8, '#4f6e76'); R(g, 0, 22, s, 1, '#22d3ee');
    R(g, 4, 6, 7, 5, '#2a3a42'); R(g, 5, 7, 5, 3, '#22d3ee');
    [[3, 13], [28, 13], [3, 28], [28, 28]].forEach(p => R(g, p[0], p[1], 2, 2, '#6f8c93'));
  }, 32, 4);
  T.labFloor = pmat((g, s) => {
    R(g, 0, 0, s, s, '#1b242c');
    for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
      R(g, tx * 16 + 1, ty * 16 + 1, 14, 14, (tx + ty) % 2 ? '#2d3a46' : '#34424e');
      R(g, tx * 16 + 2, ty * 16 + 2, 3, 1, '#22d3ee');
    }
    speckle(g, s, 30, ['#3b4c5b', '#26323d']);
  }, 32, 4);
  T.rack = pmat((g, s) => {
    R(g, 0, 0, s, s, '#222b36'); R(g, 0, 0, s, 1, '#47576a'); R(g, 0, s - 1, s, 1, '#11161c');
    for (let y = 2; y < s - 2; y += 3) {
      R(g, 2, y, 12, 2, '#10161d');
      for (let x = 3; x < 13; x += 3) if (Math.random() < 0.7) R(g, x, y, 1, 1, rr(['#3dff7a', '#22d3ee', '#ff5050', '#ffd23f']));
    }
  }, 16, 2);
  T.plate = pmat((g, s) => {
    R(g, 0, 0, s, s, '#46505c'); R(g, 1, 1, s - 2, s - 2, '#525e6c');
    [[2, 2], [12, 2], [2, 12], [12, 12]].forEach(p => R(g, p[0], p[1], 2, 2, '#8896a6'));
    R(g, 0, 7, s, 2, '#3a434d');
  }, 16, 2);
  T.deck = pmat((g, s) => {
    R(g, 0, 0, s, s, '#3c444d');
    for (let y = 0; y < s; y += 4) for (let x = 0; x < s; x += 4) R(g, x + 1, y + 1, 2, 2, '#14181c');
    R(g, 0, 0, s, 1, '#5e6a77');
  }, 16, 2);
  T.hazard = pmat((g, s) => {
    R(g, 0, 0, s, s, '#1a1a1a');
    for (let i = -s; i < s * 2; i += 8) for (let k = 0; k < 4; k++) R(g, i + k, 0, 1, 1, '#ffcc00');
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (((x + y) >> 2) % 2 === 0) R(g, x, y, 1, 1, '#ffcc00');
  }, 16, 2);
  MATCACHE.jungle = T; return T;
}

MAPS.jungle = {
  name: 'GUARIDA EN LA JUNGLA',
  env: { sky: [0x3a96b4, 0xcdebd2], clouds: true, fog: [0x9fcfb0, 36, 105] },
  homes: [[-24, -20, 0], [-24, 22, 0], [-12, -6, 0], [-8, 22, 0], [-3, -14, 0], [-3, 16, 0], [9, -14, 0], [9, 14, 0], [16, -12, 0], [16, 12, 0], [24, -15, 0], [24, 16, 0]],
  build(K) {
    const T = jungleT();
    K.ground(0x203a24); K.floor(T.grass);
    // Caminos y suelos
    K.decal(-27, -1.7, 5.5, 1.7, T.dirt);
    K.decal(-5.5, -26, -2.5, -1.7, T.dirt);
    K.decal(-3, 1.7, 0, 12, T.dirt);
    K.decal(6, -21.5, 27, 21.5, T.labFloor);
    K.decal(6.5, -3, 12.4, 3, T.deck);
    K.decal(12.8, -21, 20.7, -15.2, T.hazard, 0.01);
    K.border(T.rock, 6);
    K.panel(26.85, 2.5, 0, 0.3, 5, 43, T.labWall);

    // ---- LA GUARIDA (este): muros exteriores con tres accesos
    K.wallZ(-22.5, 22.5, 6, 1, 5, T.labWall, [[-3, 3]], T.plate);
    K.wallX(5.5, 27, -22, 1, 5, T.labWall, [[8, 11]], T.plate);
    K.wallX(5.5, 27, 22, 1, 5, T.labWall, [[8, 11]], T.plate);
    // Divisiones interiores: ala oeste | sala central | ala este
    K.wallZ(-21.5, 21.5, 12, 0.8, 4.6, T.labWall, [[-13, -10], [-3, 3], [10, 13]], T.plate);
    K.wallZ(-21.5, 21.5, 21.5, 0.8, 4.6, T.labWall, [[-13, -10], [-3, 3], [10, 13]], T.plate);
    K.wallX(6.5, 11.6, -8, 0.8, 4.6, T.labWall, [[8, 10.5]], T.plate);
    K.wallX(6.5, 11.6, 8, 0.8, 4.6, T.labWall, [[8, 10.5]], T.plate);
    K.wallX(21.9, 27, -8, 0.8, 4.6, T.labWall, [[23, 25.5]], T.plate);
    K.wallX(21.9, 27, 8, 0.8, 4.6, T.labWall, [[23, 25.5]], T.plate);
    // Sala central: reactor, racks de servidores y dos cubiertas elevadas con escalera
    K.rect(14.4, -2.6, 19.2, 2.6, 3.0, T.plate);
    K.glow(16.8, 3.1, 0, 3.4, 0.2, 3.4, 0x22d3ee);
    K.glow(14.35, 1.6, 0, 0.1, 2.2, 3.6, 0x22d3ee); K.glow(19.25, 1.6, 0, 0.1, 2.2, 3.6, 0x22d3ee);
    for (const z of [-8, 8]) for (const x of [14.2, 17.0, 19.8]) K.rect(x - 0.8, z - 0.6, x + 0.8, z + 0.6, 2.2, T.rack);
    K.rect(12.8, -21.0, 20.7, -15.2, 2.7, T.deck);
    K.stairs('z', -15.2, 1, 16.75, 3, 2.7, T.deck);
    K.rect(12.8, -15.6, 15.1, -15.2, 1.0, T.plate, 2.7); K.rect(18.4, -15.6, 20.7, -15.2, 1.0, T.plate, 2.7);
    K.rect(13.6, -20.4, 15.4, -19.0, 1.0, T.rack, 2.7); K.rect(18.0, -20.4, 19.8, -19.0, 1.0, T.rack, 2.7);
    K.rect(12.8, 15.2, 20.7, 21.0, 2.7, T.deck);
    K.stairs('z', 15.2, -1, 16.75, 3, 2.7, T.deck);
    K.rect(12.8, 15.2, 15.1, 15.6, 1.0, T.plate, 2.7); K.rect(18.4, 15.2, 20.7, 15.6, 1.0, T.plate, 2.7);
    K.rect(13.6, 19.0, 15.4, 20.4, 1.0, T.rack, 2.7); K.rect(18.0, 19.0, 19.8, 20.4, 1.0, T.rack, 2.7);
    // Ala oeste: almacén norte, vestíbulo del portón, laboratorio sur
    K.rect(7, -20.2, 8.8, -18.4, 1.6, M.crate); K.rect(7, -18.4, 8.2, -17.2, 1.0, M.crate); K.rect(10.7, -20.5, 11.5, -15.5, 2.0, T.rack);
    K.rect(8.7, -5.3, 9.9, -4.1, 4.6, T.plate); K.rect(8.7, 4.1, 9.9, 5.3, 4.6, T.plate); K.rect(10.2, -1, 11.4, 1, 1.1, T.plate);
    K.rect(7, 18.4, 8.8, 20.2, 1.6, M.crate); K.rect(7, 17.2, 8.2, 18.4, 1.0, M.crate); K.rect(10.7, 15.5, 11.5, 20.5, 2.0, T.rack);
    // Ala este: armería, cámara acorazada y laboratorio
    K.rect(22.6, -20.5, 23.5, -14, 1.4, T.rack); K.rect(25, -20.5, 26.8, -18.7, 1.6, M.crate); K.rect(25.3, -13, 26.8, -11.5, 1.2, M.crate);
    K.rect(24, -2.5, 26.8, 2.5, 2.8, T.plate); K.glow(23.95, 1.5, 0, 0.1, 2.4, 2.6, 0xff4040);
    K.rect(22.6, 11.5, 23.8, 18, 1.0, T.deck); K.rect(25, 11.5, 26.2, 18, 1.0, T.deck); K.rect(24.2, 19.5, 25.4, 20.7, 2.6, T.plate);
    K.glow(24.8, 2.7, 20.1, 1.2, 0.1, 1.2, 0x3dff7a);

    // ---- LA JUNGLA (oeste)
    // Torres de vigilancia junto al portón
    for (const s of [-1, 1]) {
      const zc = s * 9.1;
      K.rect(1.5, zc - 1.9, 5.0, zc + 1.9, 2.7, T.rock);
      K.stairs('x', 1.5, -1, zc, 3, 2.7, T.rock);
      K.rect(4.6, zc - 1.9, 5.0, zc + 1.9, 1.0, T.vine, 2.7);
      K.rect(1.5, Math.min(zc + s * 1.6, zc + s * 1.9), 3.5, Math.max(zc + s * 1.6, zc + s * 1.9), 1.0, T.vine, 2.7);
    }
    // Cresta rocosa al norte con mirador
    K.rect(-25, -26.5, -8, -22.5, 3.0, T.rock);
    K.stairs('x', -8, 1, -24.5, 3, 3.0, T.rock);
    K.rect(-18, -26.5, -16.5, -25, 1.3, T.rock, 3.0); K.rect(-12, -26.5, -10.5, -25.2, 1.1, T.rock, 3.0);
    K.rect(-23, -23.2, -22, -22.5, 0.9, T.vine, 3.0);
    // Templo en ruinas (pirámide escalonada con pilares)
    K.rect(-23, 9, -11, 21, 0.5, T.temple);
    K.rect(-21, 11, -13, 19, 1.0, T.temple);
    K.rect(-19.5, 12.5, -14.5, 17.5, 1.5, T.temple);
    K.rect(-18.5, 13.5, -15.5, 16.5, 2.0, T.temple);
    for (const p of [[-20.5, 11.5], [-13.5, 11.5], [-20.5, 18.5], [-13.5, 18.5]]) K.rect(p[0] - 0.55, p[1] - 0.55, p[0] + 0.55, p[1] + 0.55, 3.8, T.temple);
    K.glow(-17, 2.15, 15, 1.6, 0.2, 1.6, 0x33e0d0);
    // Rocas, troncos caídos y muros de lianas
    K.rect(-15.5, -6, -12.5, -3.8, 2.2, T.rock); K.rect(-13, -3.8, -11.2, -2.2, 1.4, T.rock);
    K.rect(-26.5, -13, -23.5, -10.5, 2.0, T.rock); K.rect(-9, 22, -6, 24.5, 2.0, T.rock);
    K.rect(-9, -9, -6.5, -7, 1.6, T.rock);
    K.rect(-16, -12.6, -10, -11.4, 1.0, T.bark); K.rect(-9.4, 3, -8.2, 8.5, 1.0, T.bark); K.rect(-25.5, 3.5, -19.5, 4.7, 1.0, T.bark);
    K.rect(-8, 11, -3, 11.8, 2.4, T.vine); K.rect(-3.8, 11, -3, 16.5, 2.4, T.vine);
    K.rect(-20, -17, -14, -16.2, 2.4, T.vine); K.rect(-4, -8, -3.2, -3.5, 2.4, T.vine);
    K.rect(-26, 22, -20, 22.8, 2.0, T.vine);
    // Árboles
    for (const p of [[-25, -18], [-19.5, -20], [-13, -18], [-6.5, -17.5], [-22, -7.5], [-17, -9], [-4.5, -12.5], [-25.5, 7], [-18, 6.5], [-10, 6], [-3.5, 7.5],
      [-26, 25], [-8.5, 15], [-6, 19.5], [-12.5, 24.5], [-2.5, 22], [-21, 25.5], [-5, 3.5]]) K.tree(p[0], p[1], rnd(3.0, 3.6), T);
    // Luces
    K.lights(0xcfeedd, 0x2f4a30, 1.0, 0xfff3d0, 0.9, [18, 42, 12]);
    K.point(0x22d3ee, 0.9, 20, 16.8, 3.6, 0); K.point(0xff4040, 0.7, 11, 24.5, 3.5, 0);
    K.point(0x33e0d0, 0.8, 15, -17, 3.4, 15); K.point(0x3dff7a, 0.6, 12, 24.8, 3, 17);
  }
};
/* ====================================================== MAPA: CIUDAD DESÉRTICA */
function desertT() {
  if (MATCACHE.desert) return MATCACHE.desert;
  const T = {};
  T.sand = pmat((g, s) => {
    R(g, 0, 0, s, s, '#d6b46c');
    for (let y = 2; y < s; y += 5) { R(g, 0, y, s, 1, '#c9a35a'); for (let x = 0; x < s; x += 9) R(g, (x + y) % s, y - 1, 4, 1, '#e8cc8a'); }
    speckle(g, s, 36, ['#b8934c', '#efd89a']);
  }, 32, 4);
  T.road = pmat((g, s) => {
    R(g, 0, 0, s, s, '#a58c62'); speckle(g, s, 90, ['#8d764f', '#b99f72', '#7d6844']);
    R(g, 3, 0, 2, s, '#94794f'); R(g, 14, 0, 2, s, '#94794f');
  }, 32, 4);
  T.cobble = pmat((g, s) => {
    R(g, 0, 0, s, s, '#8f866f');
    for (let y = 0; y < s; y += 8) for (let x = ((y / 8) % 2) * 4; x < s + 4; x += 8) { R(g, x, y, 7, 7, rr(['#a39a82', '#988f78', '#aaa188'])); }
    speckle(g, s, 20, ['#6f6753']);
  }, 32, 4);
  T.adobe = pmat((g, s) => {
    R(g, 0, 0, s, s, '#c79a63');
    for (let y = 0; y < s; y += 8) { R(g, 0, y, s, 1, '#a97d49'); for (let x = ((y / 8) % 2) * 8; x < s; x += 16) R(g, x, y, 1, 8, '#a97d49'); }
    speckle(g, s, 30, ['#d8ac74', '#b88a55']);
    R(g, 0, 28, s, 4, '#dfc287'); for (let x = 0; x < s; x += 3) R(g, x, 26 + ((Math.random() * 3) | 0), 2, 2, '#dfc287');
  }, 32, 2);
  T.plaster = pmat((g, s) => {
    R(g, 0, 0, s, s, '#e3d2b0'); speckle(g, s, 36, ['#d6c39c', '#efe2c4']);
    R(g, 6, 4, 1, 9, '#bfab82'); R(g, 7, 12, 3, 1, '#bfab82'); R(g, 20, 14, 1, 8, '#bfab82');
    R(g, 0, 29, s, 3, '#d9bf86');
  }, 32, 2);
  T.roof = pmat((g, s) => {
    R(g, 0, 0, s, s, '#a85a38');
    for (let y = 0; y < s; y += 4) { R(g, 0, y, s, 1, '#7d3f25'); for (let x = (y / 4) % 2 * 4; x < s; x += 8) R(g, x, y, 1, 4, '#7d3f25'); }
    speckle(g, s, 18, ['#c26b45', '#8e4a2d']);
  }, 16, 2);
  T.plank = pmat((g, s) => {
    R(g, 0, 0, s, s, '#8a6038');
    for (let x = 0; x < s; x += 4) { R(g, x, 0, 1, s, '#5e3f22'); R(g, x + 2, ((x * 5) % 12), 1, 1, '#3e2916'); }
    speckle(g, s, 12, ['#a47a4a']);
  }, 16, 2);
  T.sandbag = pmat((g, s) => {
    R(g, 0, 0, s, s, '#9d8a5c');
    for (let y = 0; y < s; y += 4) for (let x = (y / 4) % 2 * 4; x < s; x += 8) { R(g, x, y, 7, 3, rr(['#c2ad78', '#b8a36e', '#cdb985'])); R(g, x, y + 3, 7, 1, '#7d6b44'); }
  }, 16, 2);
  T.barrel = pmat((g, s) => {
    R(g, 0, 0, s, s, '#a33b2b'); R(g, 0, 2, s, 2, '#5e2218'); R(g, 0, 11, s, 2, '#5e2218'); R(g, 3, 0, 2, s, '#c25a42'); speckle(g, s, 14, ['#7d2a1d']);
  }, 16, 2);
  T.awning = pmat((g, s) => {
    for (let x = 0; x < s; x += 4) R(g, x, 0, 4, s, (x / 4) % 2 ? '#f0e6cc' : '#c0392b');
  }, 16, 2);
  T.cactus = pmat((g, s) => {
    R(g, 0, 0, s, s, '#4b8a3c'); for (let x = 1; x < s; x += 4) R(g, x, 0, 1, s, '#366a2c');
    for (let y = 2; y < s; y += 4) R(g, (y * 3) % s, y, 1, 1, '#e8f0b0');
  }, 16, 2);
  T.stone = pmat((g, s) => {
    R(g, 0, 0, s, s, '#9a8e7a');
    for (let y = 0; y < s; y += 8) { R(g, 0, y, s, 1, '#6e6454'); for (let x = ((y / 8) % 2) * 8; x < s; x += 16) R(g, x, y, 1, 8, '#6e6454'); }
    speckle(g, s, 20, ['#b3a88f', '#80765f']);
  }, 32, 2);
  T.rust = pmat((g, s) => {
    R(g, 0, 0, s, s, '#7a5a48'); for (let i = 0; i < 12; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 3, 2, rr(['#8d6a52', '#5e4334', '#9c5a30']));
    R(g, 0, 7, s, 1, '#4b3428');
  }, 16, 2);
  T.dune = pmat((g, s) => {
    R(g, 0, 0, s, s, '#e0c27c'); for (let y = 3; y < s; y += 6) R(g, 0, y, s, 1, '#cfae66'); speckle(g, s, 20, ['#f3dc9d']);
  }, 16, 2);
  MATCACHE.desert = T; return T;
}

MAPS.desert = {
  name: 'CIUDAD DESÉRTICA',
  env: { sky: [0x3f86d0, 0xf2dcb0], clouds: true, fog: [0xe6c98f, 40, 112] },
  homes: [[-20, -9, 0], [20, -9, 0], [-20, 9, 0], [8, 10, 0], [0, -14, 0], [0, 15, 0], [-17, -19, 0], [16, -19, 0], [-19, 19, 0], [17, 19, 0], [-7, 0, 0], [8, -2, 0]],
  build(K) {
    const T = desertT();
    K.ground(0x7a5a30); K.floor(T.sand);
    K.decal(-27, -3.8, 27, 3.8, T.road); K.decal(-3.8, -27, 3.8, 27, T.road);
    K.decal(-9, -9, 9, 9, T.cobble);
    K.border(T.adobe, 4.8);
    for (let x = -26; x <= 26; x += 4) { K.panel(x, 5.15, -27.2, 1.6, 0.7, 1.4, T.adobe); K.panel(x, 5.15, 27.2, 1.6, 0.7, 1.4, T.adobe); K.panel(-27.2, 5.15, x, 1.4, 0.7, 1.6, T.adobe); K.panel(27.2, 5.15, x, 1.4, 0.7, 1.6, T.adobe); }

    // ---- Edificios rurales huecos (puertas y huecos de muro derruido), llenos de arena
    const lin = T.plank;
    K.hollow(-25, -25, -13, -14, 0.9, 4.2, T.adobe, { s: [[-20, -17.4]], e: [[-22, -19.4]] }, lin);
    K.rect(-24.1, -24.1, -20.5, -20.5, 0.5, T.dune); K.rect(-24.1, -24.1, -22.2, -22.2, 1.0, T.dune);
    K.rect(-17, -23.5, -15.2, -21.8, 1.4, M.crate); K.rect(-20.5, -18.4, -18.2, -17.0, 1.0, T.plank);
    K.rect(-16, -16.8, -14.2, -15.4, 0.5, T.dune);
    K.hollow(8, -25, 24, -15, 0.9, 4.2, T.plaster, { w: [[-22, -19]], s: [[14, 17]], e: [[-21, -18.5]] }, lin);
    K.wallZ(-24, -17, 16, 0.7, 4.2, T.plaster, [[-22, -20.2]]);
    K.rect(9, -24, 12.5, -21, 0.5, T.dune); K.rect(9, -24, 11, -22, 1.0, T.dune);
    K.rect(18, -24, 19, -23, 1.1, T.barrel); K.rect(19.4, -24, 20.4, -23, 1.1, T.barrel); K.rect(20.5, -19.5, 23, -18.2, 1.0, T.plank);
    K.rect(13, -17, 15, -15.9, 0.5, T.dune);
    K.hollow(-25, 13, -13, 25, 0.9, 4.2, T.plaster, { n: [[-21, -18]], e: [[17, 20]] }, lin);
    K.rect(-24, 15, -20, 19, 0.5, T.dune); K.rect(-23.2, 15.8, -21, 18, 1.0, T.dune);
    K.rect(-17, 22, -15, 23.9, 1.5, M.crate); K.rect(-24, 22.5, -22.5, 23.9, 1.1, T.barrel);
    K.hollow(11, 13, 23, 24, 0.9, 4.2, T.adobe, { w: [[16, 19]], n: [[16, 19.5]] }, lin);
    K.rect(12.2, 14.2, 16, 17.5, 0.5, T.dune); K.rect(12.2, 14.2, 14, 16, 1.0, T.dune);
    K.rect(19, 21, 22.5, 22.6, 1.0, T.plank); K.rect(21.2, 14.5, 22.2, 15.5, 1.1, T.barrel);

    // ---- Torres de azotea (bloques macizos con escalera exterior y parapeto)
    K.rect(-10, -24, -5, -17, 3.4, T.adobe);
    K.stairs('z', -17, 1, -7.5, 3, 3.4, T.stone);
    K.rect(-10, -24, -5, -23.5, 1.0, T.plaster, 3.4); K.rect(-10, -23.5, -9.5, -19, 1.0, T.plaster, 3.4); K.rect(-5.5, -22, -5, -17.3, 0.9, T.plaster, 3.4);
    K.rect(-10, 14, -5, 22, 3.4, T.plaster);
    K.stairs('z', 14, -1, -7.5, 3, 3.4, T.stone);
    K.rect(-10, 21.4, -5, 22, 1.0, T.adobe, 3.4); K.rect(-5.6, 16, -5, 21.4, 1.0, T.adobe, 3.4); K.rect(-10, 14.6, -8.5, 16, 0.9, T.adobe, 3.4);
    K.rect(4, 17, 9, 24, 3.0, T.adobe);
    K.stairs('z', 17, -1, 6.5, 3, 3.0, T.stone);
    K.rect(4, 23.4, 9, 24, 1.0, T.plaster, 3.0); K.rect(8.4, 18, 9, 23.4, 1.0, T.plaster, 3.0);
    // Torre del reloj: plataforma alta con pilares
    K.rect(-24, -11, -19, -6, 2.4, T.stone);
    K.stairs('x', -19, 1, -8.5, 3, 2.4, T.stone);
    K.rect(-24, -11, -23.4, -6, 0.9, T.stone, 2.4); K.rect(-24, -6.6, -19, -6, 0.9, T.stone, 2.4);

    // ---- Plaza central
    K.rect(-4, -4, 4, 4, 0.5, T.stone); K.rect(-2, -2, 2, 2, 1.0, T.stone);
    for (const p of [[-3.4, -3.4], [3.4, -3.4], [-3.4, 3.4], [3.4, 3.4]]) K.rect(p[0] - 0.5, p[1] - 0.5, p[0] + 0.5, p[1] + 0.5, 3.6, T.adobe);
    K.panel(0, 3.8, -3.4, 7.8, 0.3, 1.0, T.plank); K.panel(0, 3.8, 3.4, 7.8, 0.3, 1.0, T.plank);
    // Puestos de mercado con toldo
    const stall = (x, z, w, d) => {
      K.rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 1.0, T.plank);
      for (const sx of [-1, 1]) K.rect(x + sx * (w / 2 - 0.2) - 0.15, z - d / 2 - 0.1, x + sx * (w / 2 - 0.2) + 0.15, z - d / 2 + 0.2, 2.6, T.plank);
      K.panel(x, 2.7, z - d / 2 + 0.2, w + 0.4, 0.15, d + 0.8, T.awning);
    };
    stall(-8.5, -7.4, 3.6, 1.1); stall(8.5, -7.4, 3.6, 1.1); stall(-8.5, 7.4, 3.6, 1.1); stall(8.5, 7.4, 3.6, 1.1);
    // Barricadas de sacos, camiones abandonados, pozo y cactus
    for (const b of [[-14, -2.9, 3, 0.9], [14, 2.9, 3, 0.9], [-2.9, -14, 0.9, 3], [2.9, 14, 0.9, 3], [-14, 2.9, 2.4, 0.9], [14, -2.9, 2.4, 0.9]])
      K.rect(b[0] - b[2] / 2, b[1] - b[3] / 2, b[0] + b[2] / 2, b[1] + b[3] / 2, 1.1, T.sandbag);
    K.rect(12, -9, 16.2, -6.6, 1.9, T.rust); K.rect(16.2, -8.8, 18.4, -6.8, 2.5, T.rust); K.glow(18.45, 2.0, -7.8, 0.05, 0.8, 1.6, 0x66bbdd);
    K.rect(-17.5, 7, -15.1, 11.2, 1.9, T.rust); K.rect(-17.3, 11.2, -15.3, 13.0, 2.5, T.rust);
    K.rect(8.8, 6, 11.4, 8.6, 1.2, T.stone); K.rect(9, 6.2, 9.4, 6.6, 3.0, T.plank); K.rect(10.8, 6.2, 11.2, 6.6, 3.0, T.plank);
    K.rect(-12.5, -12.5, -10.8, -10.8, 1.2, M.crate); K.rect(-10.8, -12.5, -9.6, -11.3, 1.0, M.crate);
    K.rect(11, 9.5, 12.6, 11.1, 1.4, M.crate);
    for (const p of [[-26, 6], [-14, -7], [26, 6], [-6, -27], [22, 12], [-20, -26], [6, -10], [-12, 10]]) {
      K.solid(p[0], p[1], 0.7, 0.7, 1.9, T.cactus); K.panel(p[0] + 0.55, 1.2, p[1], 0.5, 0.35, 0.35, T.cactus); K.panel(p[0] + 0.7, 1.55, p[1], 0.35, 0.8, 0.35, T.cactus);
    }
    // Dunas acumuladas contra los muros
    K.rect(-26.9, 8, -24, 13, 0.5, T.dune); K.rect(-26.9, 9, -25, 12, 1.0, T.dune);
    K.rect(24, -13, 26.9, -7, 0.5, T.dune); K.rect(25.5, -12, 26.9, -8, 1.0, T.dune);
    K.rect(-6, 24.5, 2, 26.9, 0.5, T.dune); K.rect(-3, 25.5, 1, 26.9, 1.0, T.dune);
    K.rect(24, 4, 26.9, 8, 0.5, T.dune);
    K.lights(0xfff2d8, 0xb08850, 0.95, 0xfff0c0, 1.15, [22, 40, 10]);
  }
};

/* ===================================================== MAPA: MANSIÓN MODERNA */
function mansionT() {
  if (MATCACHE.mansion) return MATCACHE.mansion;
  const T = {};
  T.stucco = pmat((g, s) => { R(g, 0, 0, s, s, '#eeeeea'); speckle(g, s, 30, ['#e2e2dc', '#f7f7f3']); R(g, 0, 30, s, 2, '#d4d4cc'); }, 32, 4);
  T.concrete = pmat((g, s) => {
    R(g, 0, 0, s, s, '#b9bcc0'); for (let y = 0; y < s; y += 8) R(g, 0, y, s, 1, '#a3a7ad');
    for (let y = 4; y < s; y += 8) for (let x = 4; x < s; x += 16) R(g, x, y, 1, 1, '#8c9096');
    speckle(g, s, 40, ['#c8cbcf', '#adb0b5']);
  }, 32, 4);
  T.marble = pmat((g, s) => {
    R(g, 0, 0, s, s, '#eceef0'); R(g, 0, 0, s, 1, '#c9ced6'); R(g, 0, 0, 1, s, '#c9ced6'); R(g, 16, 0, 1, s, '#d7dbe1'); R(g, 0, 16, s, 1, '#d7dbe1');
    for (let i = 0; i < 6; i++) { let x = (Math.random() * s) | 0, y = (Math.random() * s) | 0; for (let k = 0; k < 8; k++) { R(g, x, y, 1, 1, '#b6bcc6'); x += 1; y += (Math.random() < 0.5 ? 1 : 0); } }
  }, 32, 4);
  T.parquet = pmat((g, s) => {
    R(g, 0, 0, s, s, '#a8754a');
    for (let y = 0; y < s; y += 4) { for (let x = (y / 4) % 2 * 4; x < s; x += 8) { R(g, x, y, 8, 1, '#7d5232'); R(g, x, y + 1, 7, 3, rr(['#a8754a', '#b5835a', '#9a6a42'])); } }
  }, 16, 2);
  T.fabric = pmat((g, s) => { R(g, 0, 0, s, s, '#46505e'); for (let y = 0; y < s; y += 2) R(g, 0, y, s, 1, '#3d4653'); R(g, 0, 0, s, 2, '#5e6a7b'); speckle(g, s, 14, ['#566172']); }, 16, 2);
  T.dark = pmat((g, s) => { R(g, 0, 0, s, s, '#2a2d33'); R(g, 0, 7, s, 1, '#3d424a'); R(g, 0, 0, s, 1, '#4a505a'); speckle(g, s, 10, ['#1e2024']); }, 16, 2);
  T.granite = pmat((g, s) => { R(g, 0, 0, s, s, '#23262b'); speckle(g, s, 40, ['#3a3f47', '#575d68', '#14161a']); R(g, 0, 0, s, 1, '#6b7280'); }, 16, 2);
  T.metal = pmat((g, s) => { R(g, 0, 0, s, s, '#a9b0b8'); for (let x = 0; x < s; x += 2) R(g, x, 0, 1, s, '#c4cad1'); R(g, 0, 0, s, 1, '#6b727a'); }, 16, 2);
  T.lawn = pmat((g, s) => {
    R(g, 0, 0, s, s, '#58a548'); for (let y = 0; y < s; y += 8) R(g, 0, y, s, 4, '#63b553');
    speckle(g, s, 40, ['#4a9340', '#6cc05a']);
  }, 32, 4);
  T.hedge = pmat((g, s) => { R(g, 0, 0, s, s, '#2d6b35'); for (let i = 0; i < 24; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 2, 2, rr(['#3a8742', '#245a2c', '#43984c'])); }, 16, 2);
  T.deck = pmat((g, s) => { R(g, 0, 0, s, s, '#8d6a47'); for (let x = 0; x < s; x += 5) { R(g, x, 0, 1, s, '#5e4630'); R(g, x + 2, (x * 3) % s, 1, 3, '#a47e56'); } }, 32, 4);
  T.water = pmat((g, s) => {
    R(g, 0, 0, s, s, '#1f9fcf');
    for (let y = 1; y < s; y += 4) for (let x = (y * 3) % 8; x < s; x += 8) R(g, x, y, 4, 1, '#6fd2ee');
  }, 16, 2, { emissive: 0x0a4457 });
  T.poolTile = pmat((g, s) => { R(g, 0, 0, s, s, '#9ad8e8'); R(g, 0, 0, s, 1, '#6aa9b9'); R(g, 0, 0, 1, s, '#6aa9b9'); }, 16, 2);
  T.travertine = pmat((g, s) => { R(g, 0, 0, s, s, '#d8cdb8'); for (let y = 0; y < s; y += 8) R(g, 0, y, s, 1, '#bfb39b'); for (let y = 0; y < s; y += 16) R(g, 16, y, 1, 8, '#bfb39b'); speckle(g, s, 30, ['#c9bda4', '#e6dcc9']); }, 32, 4);
  T.carRed = pmat((g, s) => { R(g, 0, 0, s, s, '#b3262d'); R(g, 0, 11, s, 5, '#7d1a20'); R(g, 0, 0, s, 2, '#d9484f'); R(g, 6, 5, 4, 1, '#f2f2f2'); }, 16, 2);
  T.carBlue = pmat((g, s) => { R(g, 0, 0, s, s, '#2a4fb5'); R(g, 0, 11, s, 5, '#1b3580'); R(g, 0, 0, s, 2, '#5278d9'); }, 16, 2);
  T.carGlass = pmat((g, s) => { R(g, 0, 0, s, s, '#243846'); R(g, 0, 0, s, 3, '#4a6b80'); R(g, 3, 6, 10, 1, '#4a6b80'); }, 16, 2);
  T.glass = new THREE.MeshLambertMaterial({ color: 0x7fc4d8, transparent: true, opacity: 0.45 }); T.glass.userData.unit = 2;
  T.leaf = pmat((g, s) => { R(g, 0, 0, s, s, '#3b8f4a'); for (let i = 0; i < 10; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 3, 3, rr(['#4aa85a', '#2d7a3c'])); }, 16, 2);
  T.bark = pmat((g, s) => { R(g, 0, 0, s, s, '#d8d2c4'); for (let x = 0; x < s; x += 4) R(g, x, 0, 1, s, '#a8a190'); }, 16, 2);
  MATCACHE.mansion = T; return T;
}

MAPS.mansion = {
  name: 'MANSIÓN MODERNA',
  env: { sky: [0x4f9bea, 0xd2e9ff], clouds: true, fog: [0xd2e6f4, 46, 120] },
  homes: [[-20, -5, 0], [-17, -20, 3.2], [0, -8, 0], [16, -19, 0], [16, -4, 0], [-3, 5, 0], [-18, 5, 0], [18, 5, 0], [-21, 16, 0], [21, 16, 0], [0, 25, 0], [-12, 14, 0]],
  build(K) {
    const T = mansionT();
    K.ground(0x3d6b3a); K.floor(T.lawn);
    // Suelos: mármol en el vestíbulo, parquet en las alas, terraza de madera y entrada de coche
    K.decal(-24, -25, 24, 2, T.marble); K.decal(-23, -24, -9, 2, T.parquet); K.decal(9.4, -24, 23, -12.5, T.marble);
    K.decal(-20, 2, 20, 8, T.deck); K.decal(-9, 9, 9, 20, T.poolTile); K.decal(14, 2, 27, 11, T.concrete); K.decal(-3, 20, 3, 27, T.travertine);
    K.border(T.concrete, 6);
    // Fachada exterior
    K.hollow(-24, -25, 24, 2, 0.9, 4.8, T.stucco, { s: [[-3, 3], [-17, -12], [12, 17]], w: [[-12, -8]], e: [[-12, -8]] }, T.dark);
    K.rect(-24.05, -25.05, 24.05, -24, 0.4, T.dark, 4.8);
    for (const x of [-21, -8, 7.5, 21]) K.panel(x, 2.4, 2.04, 4.2, 2.4, 0.08, T.glass);
    for (const x of [-18, -4, 4, 18]) K.panel(x, 2.4, -25.04, 4.2, 2.4, 0.08, T.glass);
    K.panel(0, 4.9, 2.1, 7, 0.25, 1.2, T.dark);       // marquesina de entrada
    // Muros interiores
    K.wallZ(-24.1, 1.1, -9, 0.7, 4.2, T.concrete, [[-10.5, -6.5], [-3, 1]], T.dark);
    K.wallZ(-24.1, 1.1, 9, 0.7, 4.2, T.concrete, [[-21, -17], [-10.5, -6.5], [-3, 1]], T.dark);
    K.wallX(9.35, 23.1, -12, 0.7, 4.2, T.concrete, [[15, 19]], T.dark);
    // Planta alta oeste: suite elevada con escalera y barandillas
    K.rect(-23.1, -24.1, -9.35, -12.5, 3.2, T.parquet);
    K.stairs('z', -12.5, 1, -16.5, 4, 3.2, T.parquet);
    K.rect(-23.1, -12.9, -19.0, -12.5, 1.0, T.dark, 3.2); K.rect(-14.0, -12.9, -9.35, -12.5, 1.0, T.dark, 3.2);
    K.rect(-22.5, -23.5, -18.5, -20.5, 0.9, T.fabric, 3.2); K.rect(-23.1, -19, -21.9, -15.5, 2.2, T.dark, 3.2); K.rect(-14, -23.5, -10.5, -22.2, 1.0, T.granite, 3.2);
    // Altillo central con escalera de mármol
    K.rect(-8, -24.1, 8, -19, 3.2, T.marble);
    K.stairs('z', -19, 1, 0, 4, 3.2, T.marble);
    K.rect(-8, -19.4, -2.9, -19, 1.0, T.dark, 3.2); K.rect(2.9, -19.4, 8, -19, 1.0, T.dark, 3.2);
    K.rect(-7, -23.6, -4.2, -22, 1.0, T.fabric, 3.2); K.rect(4.2, -23.6, 7, -22.4, 1.1, T.granite, 3.2);
    // Salón (oeste): sofás, mesa baja y chimenea
    K.rect(-22.5, -10, -17.5, -8.9, 0.9, T.fabric); K.rect(-22.5, -8.9, -21.4, -4.5, 0.9, T.fabric); K.rect(-19.5, -7.2, -17, -5.6, 0.45, T.dark);
    K.rect(-16, 0, -12, 1.1, 1.8, T.travertine); K.rect(-12.8, -11.2, -10.2, -9.7, 1.1, T.hedge);
    // Cocina y comedor (este)
    K.rect(13, -20, 19.5, -18.4, 1.1, T.granite); K.rect(9.35, -24.1, 23.1, -23.1, 1.0, T.granite); K.rect(21.8, -23.9, 23.0, -22.5, 2.3, T.metal);
    K.rect(12.5, -16.6, 18, -14.8, 0.95, T.dark); K.rect(21, -17, 22, -16, 4.2, T.concrete);
    // Sala de ocio (sureste interior)
    K.rect(12, -8.5, 14, -6.5, 1.2, T.dark); K.rect(18, -4.5, 22.5, -3.1, 1.0, T.fabric); K.rect(13.5, -3.5, 17, -1, 0.95, T.granite); K.rect(4, -11, 8, -8.4, 1.1, T.dark);
    // Jardín: setos, muro de diseño, piscina elevada y árboles
    K.rect(-14, 7.5, -9, 8.5, 1.8, T.hedge); K.rect(9, 7.5, 14, 8.5, 1.8, T.hedge);
    K.rect(-7, 11, 7, 19, 0.35, T.water);
    K.rect(-6, 22, 6, 23.2, 2.4, T.concrete); K.rect(-12.5, 21, -11.3, 26.5, 2.4, T.concrete);
    K.rect(-4, 5.5, -2, 6.7, 0.45, T.fabric); K.rect(2, 5.5, 4, 6.7, 0.45, T.fabric);
    for (const p of [[-12, 14.5], [12, 14.5], [-9, 25], [9, 25], [0, 25.8]]) K.tree(p[0], p[1], 3.2, { bark: T.bark, leaf: T.leaf });
    K.tree(-25, 5, 3.0, { bark: T.bark, leaf: T.leaf });
    // Casa de invitados (suroeste) y garaje con coches (sureste)
    K.hollow(-25, 11, -16, 22, 0.9, 3.8, T.stucco, { e: [[14, 18]] }, T.dark);
    K.rect(-24, 12, -21, 14.5, 0.9, T.fabric); K.rect(-23.8, 19.5, -21.5, 21, 1.0, T.granite); K.rect(-19.5, 12, -17, 12.8, 2.0, T.dark);
    K.hollow(15, 11, 26, 22, 0.9, 3.8, T.concrete, { w: [[14, 19]], n: [[19, 24.5]] }, T.dark);
    K.rect(17.2, 14.2, 19.4, 19.6, 1.4, T.carRed); K.rect(17.4, 15.2, 19.2, 18.4, 0.5, T.carGlass, 1.4);
    K.rect(22, 14.2, 24.2, 19.6, 1.4, T.carBlue); K.rect(22.2, 15.2, 24, 18.4, 0.5, T.carGlass, 1.4);
    K.rect(16, 20.4, 18, 21.6, 1.1, T.granite);
    K.lights(0xe8f4ff, 0x7a8a70, 0.95, 0xfff4e0, 1.0, [20, 44, 14]);
    K.point(0xffd9a0, 0.8, 16, 0, 3.6, -8); K.point(0xffd9a0, 0.7, 14, -16, 3.5, -4); K.point(0xffd9a0, 0.7, 14, 16, 3.5, -16); K.point(0x66e0ff, 0.7, 14, 0, 2, 15);
  }
};

/* ================================================== MAPA: CENTRO COMERCIAL */
function mallT() {
  if (MATCACHE.mall) return MATCACHE.mall;
  const T = {};
  T.tile = pmat((g, s) => {
    R(g, 0, 0, s, s, '#e6e3da'); R(g, 0, 0, s, 1, '#c9c4b6'); R(g, 0, 0, 1, s, '#c9c4b6'); R(g, 16, 0, 1, s, '#d6d1c3'); R(g, 0, 16, s, 1, '#d6d1c3');
    R(g, 6, 6, 4, 4, '#cfd8e4'); R(g, 22, 22, 4, 4, '#e4cfd8'); speckle(g, s, 20, ['#f0ede4', '#d8d4c8']);
  }, 32, 4);
  const carpet = (c1, c2) => pmat((g, s) => { R(g, 0, 0, s, s, c1); for (let y = 0; y < s; y += 4) for (let x = (y / 4) % 2 * 4; x < s; x += 8) R(g, x, y, 4, 4, c2); }, 16, 4);
  T.cpPink = carpet('#8a3a62', '#7a3055'); T.cpCyan = carpet('#2c7d8c', '#276f7d'); T.cpYel = carpet('#a8862c', '#977826');
  T.cpGreen = carpet('#3d7d4a', '#357042'); T.cpOrange = carpet('#a4582a', '#934e25'); T.cpPurple = carpet('#5a3f94', '#4f3784');
  const wallc = (c, d, l) => pmat((g, s) => { R(g, 0, 0, s, s, c); R(g, 0, 0, s, 2, d); R(g, 0, s - 4, s, 4, d); R(g, 0, 14, s, 1, l); speckle(g, s, 16, [l, d]); }, 32, 4);
  T.wPink = wallc('#d85a8f', '#a63c68', '#f08ab4'); T.wCyan = wallc('#3fb7c9', '#2a8594', '#7ad8e6'); T.wYel = wallc('#e2b73b', '#a88525', '#f5d878');
  T.wGreen = wallc('#58b36b', '#3b8049', '#8bd69b'); T.wOrange = wallc('#e07a3b', '#a8552a', '#f2a574'); T.wPurple = wallc('#7a56c4', '#563a91', '#a58ae0');
  T.wall = pmat((g, s) => { R(g, 0, 0, s, s, '#e8e8ef'); R(g, 0, 0, s, 2, '#b9bac6'); R(g, 0, 26, s, 6, '#8d93b0'); R(g, 0, 24, s, 1, '#4cc6e0'); speckle(g, s, 20, ['#dcdce6']); }, 32, 4);
  T.trim = pmat((g, s) => { R(g, 0, 0, s, s, '#2f3446'); R(g, 0, 7, s, 2, '#4cc6e0'); }, 16, 2);
  T.gallery = pmat((g, s) => { R(g, 0, 0, s, s, '#d9dbe6'); R(g, 0, 20, s, 12, '#35405e'); R(g, 0, 18, s, 2, '#ffd23f'); for (let x = 0; x < s; x += 8) R(g, x, 0, 1, 18, '#b4b7c8'); }, 32, 4);
  T.metal = pmat((g, s) => { R(g, 0, 0, s, s, '#8d96a2'); for (let x = 0; x < s; x += 4) { R(g, x, 0, 2, s, '#aab3bf'); R(g, x + 2, 0, 1, s, '#5d6672'); } R(g, 0, 0, s, 1, '#ffd23f'); }, 16, 2);
  T.counter = pmat((g, s) => { R(g, 0, 0, s, s, '#b78a55'); R(g, 0, 0, s, 3, '#e0c8a0'); R(g, 0, 6, s, 1, '#8c6838'); for (let x = 2; x < s; x += 5) R(g, x, 8, 1, 7, '#8c6838'); }, 16, 2);
  T.shelf = pmat((g, s) => {
    R(g, 0, 0, s, s, '#35405e');
    for (let y = 1; y < s; y += 5) { R(g, 0, y + 3, s, 1, '#1f2638'); for (let x = 1; x < s - 2; x += 3) R(g, x, y, 2, 3, rr(['#e05a5a', '#e0c24a', '#5ac2e0', '#7ae05a', '#d97af0'])); }
  }, 16, 2);
  T.cloth = pmat((g, s) => { R(g, 0, 0, s, s, '#5b5f72'); for (let x = 0; x < s; x += 3) R(g, x, 2, 2, 12, rr(['#e05a5a', '#5ac2e0', '#e0c24a', '#f2f2f2', '#9a6ae0'])); R(g, 0, 0, s, 2, '#cfd3e0'); }, 16, 2);
  T.table = pmat((g, s) => { R(g, 0, 0, s, s, '#d8dbe4'); R(g, 0, 0, s, 3, '#f4f5f9'); R(g, 0, 12, s, 4, '#9aa0b4'); }, 16, 2);
  T.planter = pmat((g, s) => { R(g, 0, 0, s, s, '#6b4a32'); R(g, 0, 0, s, 5, '#3f9a4c'); for (let i = 0; i < 8; i++) R(g, (Math.random() * s) | 0, (Math.random() * 5) | 0, 2, 2, rr(['#56b866', '#2f7d3b', '#e05a8a'])); }, 16, 2);
  T.fountain = pmat((g, s) => { R(g, 0, 0, s, s, '#cfd6e0'); R(g, 0, 0, s, 2, '#7ad8f0'); R(g, 0, 2, s, 2, '#3fa6d0'); for (let y = 6; y < s; y += 4) R(g, 0, y, s, 1, '#aab4c2'); }, 16, 2, { emissive: 0x08202c });
  T.pillar = pmat((g, s) => { R(g, 0, 0, s, s, '#cfd2dc'); R(g, 0, 4, s, 2, '#ff5aa0'); R(g, 0, 10, s, 2, '#33d0e8'); R(g, 0, 0, 1, s, '#a0a4b4'); R(g, s - 1, 0, 1, s, '#a0a4b4'); }, 16, 2);
  T.rail = pmat((g, s) => { R(g, 0, 0, s, s, '#27304a'); R(g, 0, 0, s, 3, '#4cc6e0'); R(g, 0, 8, s, 1, '#3b4668'); }, 16, 2);
  T.ceil = new THREE.MeshBasicMaterial({ map: makeTex((g, s) => { R(g, 0, 0, s, s, '#c4c8d4'); R(g, 0, 0, s, 1, '#9da2b4'); R(g, 0, 0, 1, s, '#9da2b4'); R(g, 5, 5, 6, 6, '#fff7c8'); }, 16, true) });
  T.ceil.map.repeat.set(26, 26);
  MATCACHE.mall = T; return T;
}

MAPS.mall = {
  name: 'CENTRO COMERCIAL',
  env: { fog: [0x262839, 55, 130] },
  homes: [[-22, -22, 0], [22, -22, 0], [-22, 22, 0], [22, 22, 0], [-24, -8, 3.4], [-24, 8, 3.4], [24, -8, 3.4], [24, 8, 3.4], [-8, -12, 0], [8, -12, 0], [-8, 12, 0], [8, 12, 0]],
  build(K) {
    const T = mallT();
    K.ground(0x15161f); K.floor(T.tile);
    // Techo (solo visible desde dentro) con tiras de luz
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(58, 58), T.ceil); ceil.rotation.x = Math.PI / 2; ceil.position.y = 7; mapRoot.add(ceil);
    for (const x of [-18, -6, 6, 18]) K.glow(x, 6.9, 0, 1.4, 0.1, 40, 0xfff2c0);
    K.border(T.wall, 7);
    const carpets = [T.cpPink, T.cpCyan, T.cpYel, T.cpGreen, T.cpOrange, T.cpPurple];
    const walls = [T.wPink, T.wCyan, T.wYel, T.wGreen, T.wOrange, T.wPurple];
    const neon = [0xff5aa0, 0x33d0e8, 0xffd23f, 0x5aff8a, 0xff8a3a, 0xb08aff];
    // Dos filas de tiendas (norte y sur) con escaparates abiertos y mobiliario distinto
    for (let i = 0; i < 6; i++) {
      const x0 = -27 + i * 9, x1 = x0 + 9, cx = x0 + 4.5;
      K.decal(x0 + 0.4, -26.8, x1 - 0.4, -19.4, carpets[i]); K.decal(x0 + 0.4, 19.4, x1 - 0.4, 26.8, carpets[(i + 3) % 6]);
      K.wallX(x0, x1, -19, 0.8, 4.6, walls[i], [[cx - 2.5, cx + 2.5]], T.trim);
      K.wallX(x0, x1, 19, 0.8, 4.6, walls[(i + 3) % 6], [[cx - 2.5, cx + 2.5]], T.trim);
      K.glow(cx, 3.95, -19.45, 5.4, 0.22, 0.1, neon[i]); K.glow(cx, 3.95, 19.45, 5.4, 0.22, 0.1, neon[(i + 3) % 6]);
      if (i > 0) { K.wallZ(-27, -19.4, x0, 0.8, 4.6, T.wall, i % 2 ? [[-25.5, -23.5]] : []); K.wallZ(19.4, 27, x0, 0.8, 4.6, T.wall, i % 2 ? [] : [[23.5, 25.5]]); }
      // Interiores (norte)
      if (i === 0) { K.rect(cx - 3, -26.4, cx + 3, -25.4, 1.1, T.counter); K.rect(cx - 4.3, -24.6, cx - 3.5, -21, 2.0, T.shelf); K.rect(cx + 3.5, -24.6, cx + 4.3, -21, 2.0, T.shelf); }
      if (i === 1) { K.rect(cx - 1.2, -24.2, cx + 1.2, -22, 1.0, T.counter); K.rect(cx - 4, -26.8, cx + 4, -26, 2.2, T.shelf); }
      if (i === 2) { for (const z of [-25.6, -23.6, -21.6]) K.rect(cx - 2.8, z - 0.25, cx + 2.8, z + 0.25, 1.6, T.cloth); }
      if (i === 3) { K.rect(cx - 4.2, -26.8, cx - 1.8, -24.2, 2.6, T.wall); K.rect(cx + 1.8, -26.8, cx + 4.2, -24.2, 2.6, T.wall); K.rect(cx - 0.8, -23.4, cx + 0.8, -22.4, 1.0, T.table); }
      if (i === 4) { K.rect(cx - 3.2, -24.2, cx - 0.6, -23, 1.0, T.table); K.rect(cx + 0.6, -24.2, cx + 3.2, -23, 1.0, T.table); K.glow(cx, 2.7, -26.7, 6, 2.2, 0.1, 0x3366ff); }
      if (i === 5) { K.rect(cx - 3.5, -26.4, cx + 3.5, -25.4, 1.1, T.counter); K.rect(cx + 2.4, -25.4, cx + 3.5, -22.6, 1.1, T.counter); K.rect(cx - 3.2, -22.6, cx - 1.6, -21.4, 1.0, T.table); }
      // Interiores (sur)
      if (i === 0) { K.rect(cx - 3, 22, cx + 3, 23.2, 1.1, T.counter); K.rect(cx - 4.3, 22, cx - 3.5, 26.6, 2.0, T.shelf); }
      if (i === 1) { for (const z of [21.6, 23.6, 25.6]) K.rect(cx - 2.8, z - 0.25, cx + 2.8, z + 0.25, 1.6, T.cloth); }
      if (i === 2) { K.rect(cx - 1.4, 22, cx + 1.4, 24.4, 1.0, T.counter); K.rect(cx - 4, 26, cx + 4, 26.8, 2.2, T.shelf); }
      if (i === 3) { K.rect(cx - 3.2, 21.4, cx - 0.6, 22.6, 1.0, T.table); K.rect(cx + 0.6, 23.4, cx + 3.2, 24.6, 1.0, T.table); K.rect(cx + 1.8, 25.5, cx + 4.2, 26.8, 2.6, T.wall); }
      if (i === 4) { K.rect(cx - 3.5, 25.4, cx + 3.5, 26.4, 1.1, T.counter); K.rect(cx - 4.2, 21.5, cx - 3.4, 25.4, 2.0, T.shelf); K.rect(cx + 3.4, 21.5, cx + 4.2, 25.4, 2.0, T.shelf); }
      if (i === 5) { K.rect(cx - 2.8, 23.6, cx + 2.8, 24.4, 1.6, T.cloth); K.rect(cx - 2.8, 21.6, cx + 2.8, 22.2, 1.6, T.cloth); }
    }
    // Galerías de la planta alta (este y oeste) con escaleras mecánicas y barandillas
    K.rect(-27, -17, -20, 17, 3.4, T.gallery); K.rect(20, -17, 27, 17, 3.4, T.gallery);
    K.stairs('x', -20, 1, -14.2, 4, 3.4, T.metal); K.stairs('x', -20, 1, 14.2, 4, 3.4, T.metal);
    K.stairs('x', 20, -1, -14.2, 4, 3.4, T.metal); K.stairs('x', 20, -1, 14.2, 4, 3.4, T.metal);
    K.rect(-20.5, -11.5, -20, 11.5, 1.0, T.rail, 3.4); K.rect(20, -11.5, 20.5, 11.5, 1.0, T.rail, 3.4);
    K.rect(-26.9, -15.5, -26.3, -12.5, 1.0, T.rail, 3.4); K.rect(26.3, 12.5, 26.9, 15.5, 1.0, T.rail, 3.4);
    for (const s of [-1, 1]) {
      K.rect(s * 25.5 - 0.75, -8, s * 25.5 + 0.75, -4.5, 1.1, T.planter, 3.4); K.rect(s * 24 - 0.8, 4, s * 24 + 0.8, 7.5, 1.1, T.counter, 3.4);
      K.rect(s * 23 - 0.5, -0.5, s * 23 + 0.5, 0.5, 2.0, T.pillar, 3.4);
    }
    // Atrio central: fuente, columnas de colores, jardineras, quioscos y zona de restauración
    K.rect(-5, -5, 5, 5, 0.5, T.fountain); K.rect(-2.5, -2.5, 2.5, 2.5, 1.0, T.fountain); K.rect(-0.8, -0.8, 0.8, 0.8, 4.5, T.pillar);
    K.glow(0, 4.7, 0, 2.2, 0.2, 2.2, 0x33e0ff);
    for (const p of [[-9.5, -9.5], [9.5, -9.5], [-9.5, 9.5], [9.5, 9.5]]) K.rect(p[0] - 0.65, p[1] - 0.65, p[0] + 0.65, p[1] + 0.65, 5.8, T.pillar);
    K.rect(-14.2, -3, -12.6, 3, 1.1, T.planter); K.rect(12.6, -3, 14.2, 3, 1.1, T.planter);
    K.rect(-9, 12.6, -5, 14.6, 1.3, T.counter); K.rect(5, -14.6, 9, -12.6, 1.3, T.counter);
    K.rect(-2, 14, 2, 16, 1.1, T.counter);
    for (const p of [[-7, -16], [-2, -15], [3, -16.4], [8, -16]]) K.rect(p[0] - 0.9, p[1] - 0.9, p[0] + 0.9, p[1] + 0.9, 1.0, T.table);
    K.rect(-4, -18.8, 4, -17.4, 0.5, T.gallery);
    K.glow(0, 2.9, -18.9, 6.5, 0.4, 0.1, 0xffd23f);
    // Puerta principal decorativa
    K.panel(0, 2.0, 27.03, 6.5, 4, 0.1, T.trim); K.glow(0, 2.0, 26.96, 5.2, 3.4, 0.06, 0x7ad8f0);
    K.lights(0xfff6ee, 0x9a9aaa, 1.15, 0xffffff, 0.45, [10, 40, 6]);
    K.point(0x33e0ff, 0.9, 20, 0, 5, 0); K.point(0xff5aa0, 0.55, 14, -14, 4.5, -22); K.point(0xffd23f, 0.55, 14, 14, 4.5, -22); K.point(0x5aff8a, 0.5, 14, 0, 4.5, 22);
  }
};


buildLevel('base');

/* -------------------------------------------------- GEOMETRÍA / COLISIONES */
function segBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = 1, a, b, t;
  if (Math.abs(dx) < 1e-9) { if (ox < x0 || ox > x1) return -1; }
  else { a = (x0 - ox) / dx; b = (x1 - ox) / dx; if (a > b) { t = a; a = b; b = t; } if (a > tmin) tmin = a; if (b < tmax) tmax = b; if (tmin > tmax) return -1; }
  if (Math.abs(dy) < 1e-9) { if (oy < y0 || oy > y1) return -1; }
  else { a = (y0 - oy) / dy; b = (y1 - oy) / dy; if (a > b) { t = a; a = b; b = t; } if (a > tmin) tmin = a; if (b < tmax) tmax = b; if (tmin > tmax) return -1; }
  if (Math.abs(dz) < 1e-9) { if (oz < z0 || oz > z1) return -1; }
  else { a = (z0 - oz) / dz; b = (z1 - oz) / dz; if (a > b) { t = a; a = b; b = t; } if (a > tmin) tmin = a; if (b < tmax) tmax = b; if (tmin > tmax) return -1; }
  return tmin;
}

// Primer impacto de un segmento contra el mundo (cajas + suelo). Devuelve t en [0,1] o 2 si no hay.
function rayWorld(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  let best = 2;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const t = segBox(ax, ay, az, dx, dy, dz, c.x0, 0, c.z0, c.x1, c.top, c.z1);
    if (t >= 0 && t < best) best = t;
  }
  if (by < 0 && ay >= 0) { const t = ay / (ay - by); if (t < best) best = t; }
  return best;
}

function resolveCircle(e) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top <= e.y + STEP) continue;
    const cx = clamp(e.x, c.x0, c.x1), cz = clamp(e.z, c.z0, c.z1);
    const dx = e.x - cx, dz = e.z - cz, d2 = dx * dx + dz * dz;
    if (d2 < e.r * e.r) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2), p = (e.r - d) / d; e.x += dx * p; e.z += dz * p; }
      else {
        const l = e.x - c.x0, r = c.x1 - e.x, t = e.z - c.z0, b = c.z1 - e.z, m = Math.min(l, r, t, b);
        if (m === l) e.x = c.x0 - e.r; else if (m === r) e.x = c.x1 + e.r; else if (m === t) e.z = c.z0 - e.r; else e.z = c.z1 + e.r;
      }
    }
  }
}
function blockedAt(x, z, r, y) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top <= y + STEP) continue;
    const cx = clamp(x, c.x0, c.x1), cz = clamp(z, c.z0, c.z1);
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
function groundAt(x, z, y, r) {
  let g = 0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top > g && c.top <= y + STEP + 0.001 && x > c.x0 - r * 0.6 && x < c.x1 + r * 0.6 && z > c.z0 - r * 0.6 && z < c.z1 + r * 0.6) g = c.top;
  }
  return g;
}
function physics(e, dt) {
  e.x += e.vx * dt; e.z += e.vz * dt;
  resolveCircle(e); resolveCircle(e);
  const g = groundAt(e.x, e.z, e.y, e.r);
  if (e.onGround && e.vy <= 0 && e.y - g <= 0.6) { e.y = g; e.vy = 0; }
  else {
    e.vy -= GRAV * dt; e.y += e.vy * dt;
    if (e.y <= g && e.vy <= 0) { e.y = g; e.vy = 0; e.onGround = true; } else e.onGround = false;
  }
}

/* ------------------------------------------------------------ PERSONAJES */
function faceTextures(cfg) {
  const enemy = cfg.type === 'enemy';
  const skin = enemy ? '#3a4054' : '#f2c28e';
  const skinD = enemy ? '#2b3040' : '#d9a574';
  const front = makeTex((g) => {
    R(g, 0, 0, 16, 16, enemy ? '#252a38' : skin);
    R(g, 0, 0, 16, 6, cfg.helmet); R(g, 0, 5, 16, 1, cfg.accent);
    if (enemy) {
      R(g, 1, 6, 14, 5, '#0b0d14');
      R(g, 3, 7, 3, 2, cfg.eye); R(g, 10, 7, 3, 2, cfg.eye);
      R(g, 6, 7, 1, 1, '#0b0d14'); R(g, 9, 7, 1, 1, '#0b0d14');
      R(g, 3, 6, 3, 1, '#0b0d14'); R(g, 10, 6, 3, 1, '#0b0d14');
      R(g, 4, 12, 8, 1, '#7b8499'); R(g, 4, 14, 8, 1, '#7b8499'); R(g, 4, 13, 8, 1, '#1a1d28');
      R(g, 1, 12, 1, 1, cfg.accent); R(g, 14, 12, 1, 1, cfg.accent);
    } else {
      R(g, 3, 8, 2, 3, '#101418'); R(g, 11, 8, 2, 3, '#101418');
      R(g, 3, 8, 1, 1, '#ffffff'); R(g, 11, 8, 1, 1, '#ffffff');
      R(g, 2, 6, 4, 1, '#5a3a1e'); R(g, 10, 6, 4, 1, '#5a3a1e');
      R(g, 6, 12, 4, 1, '#8a2a2a'); R(g, 5, 11, 1, 1, '#8a2a2a'); R(g, 10, 11, 1, 1, '#8a2a2a');
      R(g, 2, 11, 2, 1, '#f09a8a'); R(g, 12, 11, 2, 1, '#f09a8a');
    }
  }, 16, false);
  const side = makeTex((g) => {
    R(g, 0, 0, 16, 16, skin); R(g, 0, 0, 16, 6, cfg.helmet); R(g, 0, 5, 16, 1, cfg.accent);
    R(g, 6, 8, 4, 3, skinD);
  }, 16, false);
  const back = makeTex((g) => {
    R(g, 0, 0, 16, 16, skin); R(g, 0, 0, 16, 11, cfg.helmet); R(g, 0, 5, 16, 1, cfg.accent);
    R(g, 6, 8, 4, 2, cfg.accent);
  }, 16, false);
  const top = makeTex((g) => { R(g, 0, 0, 16, 16, cfg.helmet); R(g, 7, 0, 2, 16, cfg.accent); }, 16, false);
  const bottom = makeTex((g) => { R(g, 0, 0, 16, 16, skinD); }, 16, false);
  return { front, side, back, top, bottom };
}

class Character {
  constructor(cfg) {
    this.cfg = cfg;
    this.mats = [];
    const mk = (map) => { const m = new THREE.MeshLambertMaterial({ map: map }); this.mats.push(m); return m; };
    const flat = (c) => { const m = new THREE.MeshLambertMaterial({ color: c }); this.mats.push(m); return m; };
    const bas = (c) => new THREE.MeshBasicMaterial({ color: c });
    const piece = (w, h, d, mat, x, y, z, parent) => {
      const m = new THREE.Mesh(unitBox, mat);
      m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
    };
    const enemy = cfg.type === 'enemy';
    const skin = enemy ? '#3a4054' : '#f2c28e';

    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.root.add(this.body);
    this.upper = new THREE.Group(); this.upper.position.y = 0.45; this.body.add(this.upper);

    const torsoTex = makeTex((g) => {
      R(g, 0, 0, 16, 16, cfg.body); R(g, 3, 2, 10, 7, cfg.plate); R(g, 7, 2, 2, 7, cfg.accent);
      R(g, 0, 12, 16, 2, '#1b1b24'); R(g, 7, 12, 2, 2, cfg.accent);
    }, 16, false);
    const armTex = makeTex((g) => {
      R(g, 0, 0, 16, 16, cfg.body); R(g, 0, 0, 16, 4, cfg.accent); R(g, 0, 11, 16, 5, enemy ? '#222633' : skin);
    }, 16, false);
    const legTex = makeTex((g) => {
      R(g, 0, 0, 16, 16, cfg.pants); R(g, 0, 6, 16, 2, cfg.accent); R(g, 0, 12, 16, 4, '#17171f');
    }, 16, false);
    const ft = faceTextures(cfg);
    const headMats = [ft.side, ft.side, ft.top, ft.bottom, ft.front, ft.back].map(mk);

    piece(0.62, 0.55, 0.4, mk(torsoTex), 0, 0.275, 0, this.upper);
    this.headG = new THREE.Group(); this.headG.position.y = 0.55; this.upper.add(this.headG);
    const head = new THREE.Mesh(unitBox, headMats);
    head.scale.set(0.9, 0.9, 0.9); head.position.y = 0.45; head.castShadow = true; this.headG.add(head);

    // Brazos
    this.armL = new THREE.Group(); this.armL.position.set(-0.42, 0.5, 0); this.upper.add(this.armL);
    piece(0.2, 0.5, 0.2, mk(armTex), 0, -0.25, 0, this.armL);
    this.wpn = new THREE.Group(); this.wpn.position.set(0.42, 0.5, 0); this.upper.add(this.wpn);
    piece(0.2, 0.5, 0.2, mk(armTex), 0, -0.25, 0, this.wpn);

    // Piernas
    this.legL = new THREE.Group(); this.legL.position.set(-0.16, 0.45, 0); this.body.add(this.legL);
    this.legR = new THREE.Group(); this.legR.position.set(0.16, 0.45, 0); this.body.add(this.legR);
    piece(0.25, 0.45, 0.28, mk(legTex), 0, -0.225, 0, this.legL);
    piece(0.25, 0.45, 0.28, mk(legTex), 0, -0.225, 0, this.legR);

    // Arma (cañón hacia -Y local; al girar el brazo -90° apunta a +Z)
    const gunMat = flat(0x2c313d), gunAcc = flat(cfg.accent);
    this.gunG = new THREE.Group(); this.gunG.position.set(0, -0.5, 0); this.wpn.add(this.gunG);
    piece(0.1, 0.42, 0.1, gunMat, 0, -0.2, 0, this.gunG);
    piece(0.13, 0.36, 0.05, gunAcc, 0, -0.18, 0.07, this.gunG);
    piece(0.1, 0.16, 0.1, gunMat, 0, -0.03, -0.1, this.gunG);
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, -0.46, 0); this.gunG.add(this.muzzle);
    this.flashMesh = new THREE.Mesh(unitBox, bas(0xffe46a));
    this.flashMesh.scale.set(0.24, 0.24, 0.24); this.flashMesh.position.set(0, -0.56, 0);
    this.flashMesh.visible = false; this.gunG.add(this.flashMesh);
    // Cuchillo
    this.knifeG = new THREE.Group(); this.knifeG.position.set(0, -0.5, 0); this.knifeG.visible = false; this.wpn.add(this.knifeG);
    const blade = new THREE.Mesh(unitBox, bas(0xe6f2ff)); blade.scale.set(0.04, 0.42, 0.11); blade.position.y = -0.24; this.knifeG.add(blade);
    piece(0.08, 0.14, 0.08, flat(0x3a2a1a), 0, 0.0, 0, this.knifeG);
    piece(0.2, 0.04, 0.1, gunAcc, 0, -0.04, 0, this.knifeG);

    // Detalles distintivos
    const acc = flat(cfg.accent);
    const hat = cfg.hat;
    if (hat === 'horns') { piece(0.14, 0.34, 0.14, acc, -0.33, 0.98, 0, this.headG); piece(0.14, 0.34, 0.14, acc, 0.33, 0.98, 0, this.headG); }
    else if (hat === 'antenna') { piece(0.06, 0.38, 0.06, flat(0x888ea0), 0.15, 1.1, 0, this.headG); piece(0.16, 0.16, 0.16, bas(cfg.eye), 0.15, 1.35, 0, this.headG); }
    else if (hat === 'mohawk') { for (let i = -2; i <= 2; i++) piece(0.12, 0.2 + (2 - Math.abs(i)) * 0.06, 0.16, acc, 0, 1.0 + (2 - Math.abs(i)) * 0.03, i * 0.17, this.headG); }
    else if (hat === 'flat') { piece(1.0, 0.1, 1.0, acc, 0, 0.93, 0, this.headG); }
    else if (hat === 'crest') { piece(0.1, 0.18, 0.8, acc, 0, 0.98, 0, this.headG); piece(0.12, 0.3, 0.12, acc, -0.5, 0.45, 0, this.headG); piece(0.12, 0.3, 0.12, acc, 0.5, 0.45, 0, this.headG); }
    if (!enemy) piece(0.46, 0.46, 0.2, flat(0x3a3f55), 0, 0.28, -0.3, this.upper);
    if (enemy) { piece(0.3, 0.12, 0.2, acc, -0.42, 0.56, 0, this.upper); piece(0.3, 0.12, 0.2, acc, 0.42, 0.56, 0, this.upper); }

    // Marcador de equipo (rombo flotante sobre la cabeza)
    this.marker = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: 0x33c8ff }));
    this.marker.scale.set(0.26, 0.26, 0.26); this.marker.position.set(0, 2.4, 0); this.marker.rotation.set(0.6, 0.785, 0);
    this.marker.visible = false; this.root.add(this.marker);

    this.phase = rnd(0, 6); this.crouch = 0; this.aimV = 0;
    this.hitT = 0; this.kick = 0; this.flashT = 0; this.muzzleT = 0; this.deathT = 0; this.flashOn = false;
    this.dead = false;
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  }
  revive() {
    this.dead = false; this.deathT = 0; this.body.rotation.x = 0; this.body.position.y = 0;
    this.flashT = 0; this.hitT = 0; this.kick = 0; this.muzzleT = 0;
  }
  getMuzzle(out) { this.root.updateMatrixWorld(true); return this.muzzle.getWorldPosition(out); }
  animate(dt, s) {
    const amp = clamp(s.speed / 7, 0, 1.1);
    this.phase += dt * (2 + s.speed * 1.25);
    const sw = Math.sin(this.phase) * amp * (s.run ? 1.0 : 0.75);
    this.crouch = lerp(this.crouch, s.crouch, Math.min(1, dt * 14));
    this.aimV = lerp(this.aimV, s.aim ? 1 : 0, Math.min(1, dt * 12));
    const d = 0.28 * this.crouch;
    const bob = Math.abs(Math.cos(this.phase)) * 0.05 * amp;
    this.upper.position.y = 0.45 - d + bob;
    const ls = (0.45 - d) / 0.45;
    this.legL.position.y = this.legR.position.y = 0.45 - d;
    this.legL.scale.y = this.legR.scale.y = ls;
    this.legL.rotation.x = sw * 0.9; this.legR.rotation.x = -sw * 0.9;

    this.hitT = Math.max(0, this.hitT - dt);
    this.kick = Math.max(0, this.kick - dt * 7);
    const hitLean = this.hitT > 0 ? Math.sin(this.hitT / 0.25 * Math.PI) * 0.35 : 0;
    this.upper.rotation.x = (s.run ? 0.14 : 0.03) * amp + 0.14 * this.crouch - hitLean;
    this.headG.rotation.x = -s.pitch * 0.5 + hitLean * 0.6;

    // Brazo del arma
    let wx = lerp(-1.15, -Math.PI / 2, this.aimV) - s.pitch * lerp(0.5, 0.95, this.aimV) - this.kick * 0.45;
    let wz = 0, thrust = 0, twist = 0;
    const stabbing = s.stab >= 0, reloading = s.reload >= 0;
    if (stabbing) {
      const t = s.stab, sn = Math.sin(t * Math.PI);
      wx = -1.5; wz = -0.7 * (1 - sn); thrust = sn * 0.6; twist = sn * 0.35;
    } else if(reloading) {
      const motion=Math.sin(s.reload*Math.PI*4);
      wx=-0.95-Math.sin(s.reload*Math.PI)*0.8;wz=0.35+Math.max(0,motion)*0.35;thrust=-0.12-Math.max(0,motion)*0.12;
    }
    this.wpn.rotation.x = wx; this.wpn.rotation.z = wz; this.wpn.position.z = thrust;
    this.upper.rotation.y = twist;
    this.gunG.visible = !stabbing; this.knifeG.visible = stabbing;
    this.armL.rotation.x = lerp(-sw * 0.9, -1.3, this.aimV);
    this.armL.rotation.z = lerp(0, 0.35, this.aimV);

    // Destello del cañón
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    this.flashMesh.visible = this.muzzleT > 0 && !stabbing;

    // Muerte
    if (s.dead) {
      this.deathT += dt;
      const p = Math.min(1, this.deathT / 0.5);
      this.body.rotation.x = -p * Math.PI / 2 * 0.98;
      this.body.position.y = 0.2 * p;
    }
    // Parpadeo de daño
    this.flashT = Math.max(0, this.flashT - dt);
    const on = this.flashT > 0;
    if (on !== this.flashOn) {
      this.flashOn = on;
      for (let i = 0; i < this.mats.length; i++) this.mats[i].emissive.setHex(on ? 0xaa2222 : 0x000000);
    }
  }
}

const CHAR_PLAYER = { type: 'player', helmet: '#1f6bff', body: '#2a3a8e', plate: '#f2f4ff', pants: '#2a2f55', accent: '#ff9a1e', eye: '#fff', hat: 'crest' };
const CHAR_ENEMY = [
  { type: 'enemy', helmet: '#d6322e', body: '#7a1b1b', plate: '#b02a2a', pants: '#4a1212', accent: '#ffd400', eye: '#ffee00', hat: 'horns' },
  { type: 'enemy', helmet: '#3fbf4a', body: '#1f5a28', plate: '#2f8a3a', pants: '#173f1d', accent: '#ff5ad0', eye: '#ff4040', hat: 'antenna' },
  { type: 'enemy', helmet: '#9b4dff', body: '#43207a', plate: '#6c36b8', pants: '#2c1650', accent: '#40f0ff', eye: '#40ff90', hat: 'mohawk' },
  { type: 'enemy', helmet: '#ff8c1a', body: '#7a3d0a', plate: '#c26212', pants: '#4a2506', accent: '#222233', eye: '#ffffff', hat: 'flat' },
  { type: 'enemy', helmet: '#2ad4d4', body: '#10575c', plate: '#1c8f96', pants: '#0b3a3e', accent: '#ff3b6b', eye: '#ff3b6b', hat: 'antenna' },
  { type: 'enemy', helmet: '#ff4fa3', body: '#7a1f55', plate: '#c4357f', pants: '#4d1236', accent: '#ffe600', eye: '#40ffea', hat: 'horns' },
  { type: 'enemy', helmet: '#ffd21a', body: '#7a6208', plate: '#c9a312', pants: '#4d3d05', accent: '#222233', eye: '#ff3b3b', hat: 'crest' },
  { type: 'enemy', helmet: '#e8ecf5', body: '#5d6478', plate: '#a9b1c7', pants: '#3a3f52', accent: '#ff3b3b', eye: '#33c8ff', hat: 'flat' },
  { type: 'enemy', helmet: '#a8683a', body: '#4e2f16', plate: '#7e4d27', pants: '#33200f', accent: '#3dff7a', eye: '#3dff7a', hat: 'mohawk' }
];

/* ------------------------------------------------- BRAZOS EN PRIMERA PERSONA */
const VM = (function () {
  scene.add(camera);
  const root = new THREE.Group(); root.visible = false; camera.add(root);
  let order = 1000;
  const mkMat = (color, map) => {
    const m = new THREE.MeshLambertMaterial({ color: color, map: map || null });
    m.depthTest = false; m.depthWrite = false; return m;
  };
  const mkBasic = (c) => { const m = new THREE.MeshBasicMaterial({ color: c }); m.depthTest = false; m.depthWrite = false; return m; };
  const part = (w, h, d, mat, x, y, z, parent) => {
    const m = new THREE.Mesh(unitBox, mat);
    m.scale.set(w, h, d); m.position.set(x, y, z); m.renderOrder = order++; m.frustumCulled = false;
    parent.add(m); return m;
  };
  const sleeve = mkMat(0x2a3a8e, TEX.noise), skin = mkMat(0xf2c28e, TEX.noise);
  const accent = mkMat(0xff9a1e), dark = mkMat(0x2c313d), darker = mkMat(0x1c2029);

  const right = new THREE.Group(); root.add(right);
  part(0.13, 0.13, 0.55, sleeve, 0, 0, 0.05, right);
  part(0.14, 0.14, 0.14, skin, 0, 0, -0.27, right);
  const gun = new THREE.Group(); right.add(gun);
  part(0.075, 0.085, 0.36, dark, 0, 0.075, -0.4, gun);
  part(0.06, 0.06, 0.12, darker, 0, 0.07, -0.62, gun);
  part(0.07, 0.15, 0.08, darker, 0, -0.04, -0.3, gun);
  part(0.08, 0.02, 0.2, accent, 0, 0.125, -0.38, gun);
  part(0.02, 0.03, 0.02, accent, 0, 0.14, -0.58, gun);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.075, -0.7); gun.add(muzzle);
  const flash = new THREE.Mesh(unitBox, mkBasic(0xffe46a));
  flash.scale.set(0.17, 0.17, 0.17); flash.position.set(0, 0.075, -0.75); flash.renderOrder = order++; flash.visible = false;
  flash.frustumCulled = false; gun.add(flash);
  const knife = new THREE.Group(); knife.visible = false; right.add(knife);
  part(0.03, 0.07, 0.4, mkBasic(0xe6f2ff), 0, 0, -0.5, knife);
  part(0.05, 0.05, 0.14, mkMat(0x3a2a1a), 0, 0, -0.27, knife);
  part(0.12, 0.03, 0.03, accent, 0, 0, -0.32, knife);

  const left = new THREE.Group(); root.add(left);
  part(0.13, 0.13, 0.5, sleeve, 0, 0, 0.0, left);
  part(0.14, 0.14, 0.14, skin, 0, 0, -0.27, left);

  let phase = 0, aimV = 0;
  function update(dt, s) {
    phase += dt * (2 + s.speed * 1.1);
    aimV = lerp(aimV, s.aim ? 1 : 0, Math.min(1, dt * 12));
    const amp = clamp(s.speed / 7, 0, 1.1) * (1 - aimV * 0.7);
    root.position.set(Math.sin(phase) * 0.024 * amp, -Math.abs(Math.cos(phase)) * 0.028 * amp, 0);
    const stab = s.stab >= 0, sn = stab ? Math.sin(s.stab * Math.PI) : 0;
    const reload=s.reload>=0,rp=reload?Math.sin(s.reload*Math.PI*4):0;
    right.position.set(lerp(0.27,0.0,aimV)-sn*0.12-(reload?0.08:0),lerp(-0.29,-0.19,aimV)+sn*0.07-(reload?0.13+Math.max(0,rp)*0.08:0),-0.3+s.kick*0.07-sn*0.4+(reload?0.08:0));
    right.rotation.set(s.kick*0.12+(s.run?-0.12:0)*(1-aimV)+(reload?0.45+rp*0.18:0),lerp(0.09,0,aimV)-sn*0.25,sn*0.2+(reload?-0.5:0));
    left.position.set(lerp(-0.3, -0.12, aimV), lerp(-0.34, -0.27, aimV), -0.28 + (stab ? 0.06 : 0));
    left.rotation.set(0, lerp(-0.7, -0.35, aimV), 0);
    gun.visible = !stab; knife.visible = stab;
    flash.visible = s.flashOn && !stab;
  }
  function getMuzzle(out) { camera.updateMatrixWorld(true); return muzzle.getWorldPosition(out); }
  return { root: root, update: update, getMuzzle: getMuzzle };
})();

/* ---------------------------------------------------------- PARTÍCULAS Y BALAS */
const particles = [];
for (let i = 0; i < 200; i++) {
  const m = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  m.visible = false; scene.add(m);
  particles.push({ m: m, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, g: 14, on: false });
}
let pIdx = 0;
function burst(x, y, z, color, n, speed, size, life, g) {
  for (let i = 0; i < n; i++) {
    const p = particles[pIdx]; pIdx = (pIdx + 1) % particles.length;
    p.on = true; p.m.visible = true; p.m.position.set(x, y, z); p.m.material.color.set(color);
    const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u), sp = speed * rnd(0.4, 1);
    p.vx = Math.cos(a) * r * sp; p.vy = (u * 0.5 + 0.6) * sp; p.vz = Math.sin(a) * r * sp;
    p.size = size * rnd(0.6, 1.2); p.max = p.life = life * rnd(0.7, 1.2); p.g = g === undefined ? 14 : g;
    p.m.scale.setScalar(p.size);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i]; if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; p.m.visible = false; continue; }
    p.vy -= p.g * dt;
    const pos = p.m.position;
    pos.x += p.vx * dt; pos.y += p.vy * dt; pos.z += p.vz * dt;
    if (pos.y < 0.05) { pos.y = 0.05; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
    p.m.scale.setScalar(p.size * Math.min(1, p.life / p.max * 2));
  }
}

const bullets = [];
for (let i = 0; i < 256; i++) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.9), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  m.visible = false; scene.add(m);
  bullets.push({ m: m, active: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, speed: 0, life: 0, owner: 'p', dmg: 0 });
}
let bIdx = 0;
function spawnBullet(x, y, z, dx, dy, dz, speed, owner, dmg) {
  let b = null;
  for (let i = 0; i < bullets.length; i++) {
    const c = bullets[(bIdx + i) % bullets.length];
    if (!c.active) { b = c; bIdx = (bIdx + i + 1) % bullets.length; break; }
  }
  if (!b) { b = bullets[bIdx]; bIdx = (bIdx + 1) % bullets.length; }
  b.active = true; b.x = x; b.y = y; b.z = z; b.dx = dx; b.dy = dy; b.dz = dz;
  b.speed = speed; b.life = 1.6; b.owner = owner; b.dmg = dmg;
  b.m.material.color.setHex(owner.bcolor);
  b.m.visible = true; b.m.scale.set(1, 1, 1); b.m.position.set(x, y, z); b.m.lookAt(x + dx, y + dy, z + dz);
}


/* ------------------------------------------------------------------ ESTADO */
let state = 'title';          // title | setup | playing | paused | ended
let time = 0, endDelay = 0, endShown = false;
const keys = {};
const mouse = { left: false, right: false };
let pendingKnife = false;
let activeWeapon = 'pistol', weaponT = 0;
let vig = 0, chSpread = 0, hitT = 0, msgT = 0, camShake = 0, hurtSndT = 0;
let shoulderSide = 1;   // hombro SOLO al apuntar (1 = derecho, -1 = izquierdo)
let fpMode = false; // R alterna entre primera y tercera persona.
const MATCH_TIME = 180;                    // 3 minutos
const match = { total: 6, teams: false, teamCount: 2, teamSizes: [3, 3, 0, 0], timeLeft: MATCH_TIME };
const setup = { total: 6, teams: false, teamCount: 2, teamSizes: [3, 3, 0, 0] };  // elecciones del menú
let lastSec = -1;

function isFP() { return fpMode; }
function pitchClamp(v) { return isFP() ? clamp(v, -1.4, 1.4) : clamp(v, -0.6, 0.85); }

const FIGHTER_INFO = [
  { name: 'TÚ', css: '#1f6bff' }, { name: 'ROJO', css: '#d6322e' }, { name: 'VERDE', css: '#3fbf4a' },
  { name: 'MORADO', css: '#9b4dff' }, { name: 'NARANJA', css: '#ff8c1a' }, { name: 'CIAN', css: '#2ad4d4' },
  { name: 'ROSA', css: '#ff4fa3' }, { name: 'AMARILLO', css: '#ffd21a' }, { name: 'BLANCO', css: '#e8ecf5' },
  { name: 'MARRÓN', css: '#a8683a' }, { name: 'TURQUESA', css: '#28d8c5' }, { name: 'VIOLETA', css: '#ad75ff' }
];
const TEAM_INFO = [
  { name: 'OMEGA', css: '#328bff', hex: 0x328bff, bullet: 0x68aaff },
  { name: 'BETA', css: '#ff4545', hex: 0xff4545, bullet: 0xff7777 },
  { name: 'ALFA', css: '#ffd52e', hex: 0xffd52e, bullet: 0xffe77a },
  { name: 'ENIGMA', css: '#35d46b', hex: 0x35d46b, bullet: 0x78ed9c }
];
// Posiciones de inicio: 12 puntos distribuidos por el mapa.
const HOMES = MAP_HOME_DATA;

const IDLE = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: false };
const DEADA = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: true };

const MAG_SIZE=40,START_RESERVE=4,RELOAD_TIME=3,ammoDrops=[];
function initAmmo(f){f.mag=MAG_SIZE;f.reserve=START_RESERVE;f.reloadT=0;f.ammoAlerted=false;}
function beginReload(f){if(f.reloadT>0||f.mag>0||f.reserve<=0)return false;f.reloadT=RELOAD_TIME;if(f===P)showMsg('RECARGANDO...',RELOAD_TIME);return true;}
function updateAmmo(f,dt){if(f.reloadT>0){f.reloadT=Math.max(0,f.reloadT-dt);if(f.reloadT===0&&f.reserve>0){f.reserve--;f.mag=MAG_SIZE;f.ammoAlerted=false;if(f===P)showMsg('¡CARGADOR LISTO!',0.8);}}else if(f.mag<=0&&f.reserve>0)beginReload(f);}
function makeAmmoDrop(f){if(f.ammoDrop){const oldIndex=ammoDrops.indexOf(f.ammoDrop);scene.remove(f.ammoDrop.group);if(oldIndex!==-1)ammoDrops.splice(oldIndex,1);f.ammoDrop=null;}const d={owner:f,x:f.x,z:f.z,y:Math.max(0,f.y)+0.12,mag:f.mag,reserve:f.reserve,group:new THREE.Group()};
const dark=new THREE.MeshLambertMaterial({color:0x252b38}),metal=new THREE.MeshLambertMaterial({color:0x9ca8bd}),gold=new THREE.MeshLambertMaterial({color:0xffd23f,emissive:0x5b3900});
const gun=new THREE.Mesh(unitBox,dark);gun.scale.set(.16,.13,.78);gun.position.set(0,.13,0);d.group.add(gun);
const grip=new THREE.Mesh(unitBox,metal);grip.scale.set(.14,.25,.18);grip.position.set(0,.02,-.18);d.group.add(grip);
const pack=new THREE.Mesh(unitBox,gold);pack.scale.set(.42,.28,.34);pack.position.set(.34,.14,.08);d.group.add(pack);
d.group.position.set(d.x,d.y,d.z);d.group.traverse(o=>{if(o.isMesh)o.castShadow=true;});scene.add(d.group);ammoDrops.push(d);f.ammoDrop=d;}
function closestAmmoDrop(f){let best=null,bd=1e9;for(const d of ammoDrops){if(d.mag<=0&&d.reserve<=0)continue;const n=Math.hypot(d.x-f.x,d.z-f.z);if(n<bd){bd=n;best=d;}}return best?{drop:best,dist:bd}:null;}
function tryPickupAmmo(f){if(f.mag>0||f.reserve>0||f.reloadT>0)return false;const q=closestAmmoDrop(f);if(!q||q.dist>1.45||Math.abs(f.y-q.drop.y)>1.5)return false;const d=q.drop;f.mag=d.mag;f.reserve=d.reserve;f.reloadT=0;f.ammoAlerted=false;scene.remove(d.group);ammoDrops.splice(ammoDrops.indexOf(d),1);if(d.owner&&d.owner.ammoDrop===d)d.owner.ammoDrop=null;if(f===P){showMsg('MUNICIÓN RECOGIDA',1);updateHud(true);}else{f.state='combat';f.reactT=.25;}return true;}
function updateAmmoDrops(dt){for(const d of ammoDrops){d.group.rotation.y+=dt*1.2;d.group.position.y=d.y+.08+Math.sin(time*3+d.x)*.045;}}
const P = {
  id: 0, name: 'TÚ', team: 0, kills: 0, deaths: 0, active: true, bcolor: 0xfff060,
  x: 0, y: 0, z: 23, vx: 0, vz: 0, vy: 0, r: 0.4, onGround: true,
  yaw: Math.PI, pitch: 0.12, cy: Math.PI, hp: CFG.maxHp, alive: true,
  crouch: 0, crouchTarget: 0, aim: false, fireCd: 0, knifeCd: 0, stabT: -1, knifeHit: false,
  lastHit: -99, invT: 0, respawnT: 0, ch: new Character(CHAR_PLAYER)
};
initAmmo(P);
scene.add(P.ch.root);

const muzzleLight = new THREE.PointLight(0xffd070, 0, 9);
scene.add(muzzleLight);
const tmpV = new THREE.Vector3();
const cam = { x: 0, y: 2, z: 20, init: false };

const fighters = [];     // [P, ...bots]
function isEnemyOf(a, b) { return a !== b && (!match.teams || a.team !== b.team); }

/* ------------------------------------------------------- IMPACTOS Y RAYOS */
// Cajas de impacto locales (antes de rotar por yaw): [nombre,x0,y0,z0,x1,y1,z1]
const PARTS = [
  ['head', -0.47, 1.0, -0.47, 0.47, 1.92, 0.47],
  ['torso', -0.33, 0.45, -0.22, 0.33, 1.02, 0.22],
  ['arm', -0.55, 0.45, -0.14, -0.31, 1.0, 0.14],
  ['arm', 0.31, 0.45, -0.14, 0.55, 1.0, 0.14],
  ['leg', -0.3, 0.0, -0.16, -0.03, 0.46, 0.16],
  ['leg', 0.03, 0.0, -0.16, 0.3, 0.46, 0.16]
];
const WP_RAW = [[-17, -18], [-17, -6], [-4, -8], [0, 6], [0, -2], [-12, 10], [12, -3], [-20, 16], [20, -14], [8, -22],
  [-8, -24], [0, 22], [24, 0], [-24, -8], [13, 11], [20, 11], [16, 17.5], [-4, 14], [6, 10], [-8, 4], [8, 4], [8, 16], [-14, 2]];
const WP = [];          // puntos de patrulla del mapa actual (se regeneran al cambiar de mapa)

/* ------------------------------------------------ NAVEGACIÓN Y COBERTURAS */
// Rejilla de navegación (celdas de 1 m) + A* con suavizado de ruta, y una lista precalculada
// de puntos de cobertura (puntos libres pegados a muros, cajas, contenedores y columnas).
const NAV = { cs: 1.0, n: 54, o: -27, walk: null, h: null, st: null, main: null, mainCells: [] };
const CLIMB = 0.56, CLIMB_STAIR = 0.95;   // desnivel máximo entre celdas (las escaleras de 1 m de celda admiten dos peldaños)
// Altura de la superficie transitable en un punto (los obstáculos son columnas sólidas desde el suelo)
function surfaceH(x, z) {
  let g = 0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top > g && x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) g = c.top;
  }
  return g;
}
// Rejilla con alturas: cada celda guarda la altura del suelo (plantas altas, tarimas, escaleras).
// Se calcula también la zona conectada principal para no generar jugadores en huecos inaccesibles.
function rebuildNavigation() {
  const n = NAV.n;
  NAV.walk = new Uint8Array(n * n); NAV.h = new Float32Array(n * n); NAV.main = new Uint8Array(n * n); NAV.st = new Uint8Array(n * n);
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
    const x = NAV.o + (ix + .5) * NAV.cs, z = NAV.o + (iz + .5) * NAV.cs, H = surfaceH(x, z);
    NAV.h[iz * n + ix] = H;
    for (let k = 0; k < colliders.length; k++) { const c = colliders[k]; if (c.stair && x >= c.x0 - 0.3 && x <= c.x1 + 0.3 && z >= c.z0 - 0.3 && z <= c.z1 + 0.3) { NAV.st[iz * n + ix] = 1; break; } }
    NAV.walk[iz * n + ix] = blockedAt(x, z, .5, H) ? 0 : 1;
  }
  const comp = new Int32Array(n * n).fill(-1), stack = [];
  let best = -1, bestSize = 0, cid = 0;
  for (let s0 = 0; s0 < n * n; s0++) {
    if (!NAV.walk[s0] || comp[s0] >= 0) continue;
    let size = 0; stack.length = 0; stack.push(s0); comp[s0] = cid;
    while (stack.length) {
      const c = stack.pop(); size++;
      const cx = c % n, cz = (c / n) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const jx = cx + dx, jz = cz + dz;
        if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue;
        const j = jz * n + jx;
        if (!NAV.walk[j] || comp[j] >= 0 || Math.abs(NAV.h[j] - NAV.h[c]) > ((NAV.st[j] || NAV.st[c]) ? CLIMB_STAIR : CLIMB)) continue;
        if (dx && dz && (!NAV.walk[cz * n + jx] || !NAV.walk[jz * n + cx])) continue;
        comp[j] = cid; stack.push(j);
      }
    }
    if (size > bestSize) { bestSize = size; best = cid; }
    cid++;
  }
  NAV.mainCells.length = 0;
  for (let i = 0; i < n * n; i++) if (comp[i] === best) { NAV.main[i] = 1; NAV.mainCells.push(i); }
}
// Puntos de patrulla: mapa base = lista manual; mapas nuevos = generados solos sobre la zona transitable
function rebuildWaypoints() {
  WP.length = 0;
  if (selectedMap === 'base') { for (const w of WP_RAW) if (!blockedAt(w[0], w[1], 0.6, 0)) WP.push(w); return; }
  const n = NAV.n;
  for (let iz = 2; iz < n; iz += 5) for (let ix = 2; ix < n; ix += 5) {
    let ci = -1;
    for (let dz = -2; dz <= 2 && ci < 0; dz++) for (let dx = -2; dx <= 2; dx++) {
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue;
      const j = jz * n + jx;
      if (NAV.main[j] && !blockedAt(NAV.o + (jx + .5), NAV.o + (jz + .5), 0.7, NAV.h[j])) { ci = j; break; }
    }
    if (ci >= 0) WP.push([NAV.o + ((ci % n) + .5), NAV.o + (((ci / n) | 0) + .5)]);
  }
}
// Coloca los puntos de inicio de cada mapa en zonas realmente transitables (y a su altura)
function fixHomes() {
  const n = NAV.n, used = new Set();
  for (const h of MAP_HOME_DATA) {
    let ci = navCell(h[0], h[1]);
    const ok = ci >= 0 && NAV.main[ci] && !used.has(ci) && !blockedAt(h[0], h[1], 0.6, NAV.h[ci]) &&
      Math.abs(Math.floor((h[0] - NAV.o) / NAV.cs) - (ci % n)) <= 0 && Math.abs(Math.floor((h[1] - NAV.o) / NAV.cs) - ((ci / n) | 0)) <= 0;
    if (!ok) {
      let bd = 1e9, bi = -1;
      for (const c of NAV.mainCells) {
        if (used.has(c)) continue;
        const x = NAV.o + ((c % n) + .5), z = NAV.o + (((c / n) | 0) + .5);
        if (blockedAt(x, z, 0.8, NAV.h[c])) continue;
        const d = (x - h[0]) * (x - h[0]) + (z - h[1]) * (z - h[1]);
        if (d < bd) { bd = d; bi = c; }
      }
      if (bi >= 0) { ci = bi; h[0] = NAV.o + ((ci % n) + .5); h[1] = NAV.o + (((ci / n) | 0) + .5); }
    }
    if (ci >= 0) { h[2] = NAV.h[ci]; used.add(ci); }
  }
}
function loadMap(id) {
  buildLevel(id); rebuildNavigation(); rebuildWaypoints(); rebuildCover(); fixHomes();
}
const navG = new Float32Array(NAV.n * NAV.n), navPar = new Int32Array(NAV.n * NAV.n);
const navSeen = new Uint32Array(NAV.n * NAV.n), navDone = new Uint32Array(NAV.n * NAV.n);
let navStamp = 0;
const heapI = [], heapF = [];
function heapPush(i, f) {
  let k = heapI.length; heapI.push(i); heapF.push(f);
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (heapF[p] <= heapF[k]) break;
    let t = heapF[p]; heapF[p] = heapF[k]; heapF[k] = t;
    t = heapI[p]; heapI[p] = heapI[k]; heapI[k] = t; k = p;
  }
}
function heapPop() {
  const top = heapI[0], li = heapI.pop(), lf = heapF.pop();
  if (heapI.length) {
    heapI[0] = li; heapF[0] = lf;
    let k = 0; const n = heapI.length;
    for (;;) {
      let l = k * 2 + 1, r = l + 1, m = k;
      if (l < n && heapF[l] < heapF[m]) m = l;
      if (r < n && heapF[r] < heapF[m]) m = r;
      if (m === k) break;
      let t = heapF[m]; heapF[m] = heapF[k]; heapF[k] = t;
      t = heapI[m]; heapI[m] = heapI[k]; heapI[k] = t; k = m;
    }
  }
  return top;
}
function navCell(x, z) {
  const n = NAV.n;
  let ix = clamp(Math.floor((x - NAV.o) / NAV.cs), 0, n - 1), iz = clamp(Math.floor((z - NAV.o) / NAV.cs), 0, n - 1);
  if (NAV.walk[iz * n + ix]) return iz * n + ix;
  // celda no transitable: busca la más cercana
  for (let r = 1; r <= 4; r++) {
    let best = -1, bd = 1e9;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= n || jz >= n || !NAV.walk[jz * n + jx]) continue;
      const cx = NAV.o + (jx + 0.5) * NAV.cs, cz = NAV.o + (jz + 0.5) * NAV.cs, d = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (d < bd) { bd = d; best = jz * n + jx; }
    }
    if (best >= 0) return best;
  }
  return -1;
}
// ¿Se puede caminar en línea recta? Comprueba en la rejilla (4 celdas alrededor de cada muestra): rápido y conservador.
function lineClear(x0, z0, x1, z1) {
  const n = NAV.n, d = Math.hypot(x1 - x0, z1 - z0), steps = Math.max(1, Math.ceil(d / 0.5));
  let ph = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, fx = (x0 + (x1 - x0) * t - NAV.o) / NAV.cs - 0.5, fz = (z0 + (z1 - z0) * t - NAV.o) / NAV.cs - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    let hmin = 1e9, hmax = -1e9, st = false;
    for (let dz = 0; dz <= 1; dz++) for (let dx = 0; dx <= 1; dx++) {
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= n || jz >= n) return false;
      const j = jz * n + jx;
      if (!NAV.walk[j]) return false;
      const h = NAV.h[j]; if (h < hmin) hmin = h; if (h > hmax) hmax = h;
      if (NAV.st[j]) st = true;
    }
    const lim = st ? CLIMB_STAIR : CLIMB;
    if (hmax - hmin > lim || (ph !== null && Math.abs(hmax - ph) > lim)) return false;
    ph = hmax;
  }
  return true;
}
// Devuelve una lista de puntos {x,z} desde (sx,sz) hasta (gx,gz) rodeando los obstáculos
function findPath(sx, sz, gx, gz) {
  const n = NAV.n, direct = [{ x: gx, z: gz }];
  const s = navCell(sx, sz), g = navCell(gx, gz);
  if (s < 0 || g < 0) return direct;
  if (lineClear(sx, sz, gx, gz)) return direct;
  navStamp++;
  heapI.length = 0; heapF.length = 0;
  navG[s] = 0; navSeen[s] = navStamp; navPar[s] = -1;
  const gix = g % n, giz = (g / n) | 0;
  heapPush(s, 0);
  let found = false, iter = 0;
  while (heapI.length && iter++ < 6000) {
    const cur = heapPop();
    if (navDone[cur] === navStamp) continue;
    navDone[cur] = navStamp;
    if (cur === g) { found = true; break; }
    const cx = cur % n, cz = (cur / n) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const jx = cx + dx, jz = cz + dz;
      if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue;
      const j = jz * n + jx;
      if (!NAV.walk[j] || navDone[j] === navStamp) continue;
      const dh = NAV.h[j] - NAV.h[cur];
      if (dh > ((NAV.st[j] || NAV.st[cur]) ? CLIMB_STAIR : CLIMB)) continue;          // no se sube más de un escalón
      if (dx && dz && (!NAV.walk[cz * n + jx] || !NAV.walk[jz * n + cx])) continue;   // sin cortar esquinas
      const ng = navG[cur] + (dx && dz ? 1.4142 : 1) + (dh < -CLIMB_STAIR ? 3 : 0);          // bajar de un salto cuesta más
      if (navSeen[j] !== navStamp || ng < navG[j]) {
        navSeen[j] = navStamp; navG[j] = ng; navPar[j] = cur;
        const hx = Math.abs(jx - gix), hz = Math.abs(jz - giz);
        heapPush(j, ng + (hx + hz) + (1.4142 - 2) * Math.min(hx, hz));
      }
    }
  }
  if (!found) return direct;
  const pts = [];
  for (let c = g; c >= 0; c = navPar[c]) pts.push({ x: NAV.o + ((c % n) + 0.5) * NAV.cs, z: NAV.o + (((c / n) | 0) + 0.5) * NAV.cs });
  pts.reverse();
  pts[pts.length - 1] = { x: gx, z: gz };
  // Suavizado: salta a la última celda visible en línea recta
  const out = [];
  let cx = sx, cz = sz, i = 0;
  while (i < pts.length) {
    let j = Math.min(pts.length - 1, i + 14);
    while (j > i && !lineClear(cx, cz, pts[j].x, pts[j].z)) j--;
    out.push(pts[j]); cx = pts[j].x; cz = pts[j].z; i = j + 1;
  }
  return out;
}
function pathLen(sx, sz, path) {
  let l = 0, x = sx, z = sz;
  for (let i = 0; i < path.length; i++) { l += Math.hypot(path[i].x - x, path[i].z - z); x = path[i].x; z = path[i].z; }
  return l;
}

// Puntos de cobertura: libres, a menos de 1.5 m de un obstáculo alto. (nx,nz) apunta hacia el obstáculo.
const COVER = [];
function rebuildCover() {
  COVER.length = 0;
  const n = NAV.n;
  for (let x = -25.5; x <= 25.5; x += 0.75) for (let z = -25.5; z <= 25.5; z += 0.75) {
    const H = surfaceH(x, z);
    if (blockedAt(x, z, 0.5, H)) continue;
    const ix = clamp(Math.floor((x - NAV.o) / NAV.cs), 0, n - 1), iz = clamp(Math.floor((z - NAV.o) / NAV.cs), 0, n - 1);
    if (!NAV.main[iz * n + ix]) continue;
    let bd = 1e9, bc = null, bx = 0, bz = 0;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i]; if (c.top - H < 1.0) continue;
      const cx = clamp(x, c.x0, c.x1), cz = clamp(z, c.z0, c.z1), d = Math.hypot(x - cx, z - cz);
      if (d < bd) { bd = d; bc = c; bx = cx; bz = cz; }
    }
    if (!bc || bd > 1.5 || bd < 1e-6) continue;
    COVER.push({ x: x, z: z, y: H, nx: (bx - x) / bd, nz: (bz - z) / bd, nh: bc.top - H });
  }
}
rebuildNavigation();
rebuildWaypoints();
rebuildCover();
fixHomes();
// Calidad de la cobertura de un punto frente a un tirador: 2 = oculto del todo, 1 = solo cuerpo (la cabeza asoma), 0 = expuesto
const COVER_H = [0.45, 1.0, 1.55];
function coverQuality(c, tx, ty, tz) {
  const a = rayWorld(tx, ty, tz, c.x, c.y + COVER_H[0], c.z) <= 1;
  const b = rayWorld(tx, ty, tz, c.x, c.y + COVER_H[1], c.z) <= 1;
  if (!a || !b) return 0;
  return rayWorld(tx, ty, tz, c.x, c.y + COVER_H[2], c.z) <= 1 ? 2 : 1;
}
function coverTaken(c, who) {
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]; if (e === who || !e.active || !e.alive) continue;
    if (e.state === 'cover' && e.cvC && Math.hypot(e.cvC.x - c.x, e.cvC.z - c.z) < 1.4) return true;
    if (Math.hypot(e.x - c.x, e.z - c.z) < 1.0) return true;
  }
  return false;
}
// Elige el mejor punto de cobertura para "bot" frente a la amenaza "th" ({x,y,z}).
// adv (0..1): cuánto prefiere avanzar hacia la amenaza (cobertura a cobertura). minQ: calidad mínima.
function chooseCover(bot, th, adv, minQ) {
  const bx = bot.x, bz = bot.z, ty = (th.y || 0) + 1.5;
  const dBT = Math.hypot(th.x - bx, th.z - bz);
  // Otros enemigos cercanos que también podrían ver el punto elegido
  const others = [];
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    if (f === bot || f === th || !f.active || !f.alive || !isEnemyOf(bot, f)) continue;
    const d = Math.hypot(f.x - bx, f.z - bz);
    if (d < 32) others.push({ f: f, d: d });
  }
  others.sort((a, b) => a.d - b.d); others.length = Math.min(others.length, 3);
  const cand = [];
  for (let i = 0; i < COVER.length; i++) {
    const c = COVER[i];
    const dB = Math.hypot(c.x - bx, c.z - bz); if (dB > 20) continue;
    const dT = Math.hypot(c.x - th.x, c.z - th.z); if (dT < 5) continue;
    if (((th.x - c.x) * c.nx + (th.z - c.z) * c.nz) / dT < 0.15) continue;   // el obstáculo no queda hacia la amenaza
    const q = coverQuality(c, th.x, ty, th.z);
    if (q < minQ || q < 1) continue;
    if (coverTaken(c, bot)) continue;
    let pen = 0;
    for (let k = 0; k < others.length; k++) {
      const o = others[k].f;
      if (rayWorld(o.x, o.y + 1.5, o.z, c.x, c.y + 1.0, c.z) > 1) pen += 3;      // otro enemigo vería este punto
    }
    cand.push({ c: c, q: q, dB: dB, sc: q * 8 - pen - dB * 0.6 + adv * (dBT - dT) * 0.35 - (dT > 32 ? (dT - 32) * 0.15 : 0) });
  }
  if (!cand.length) return null;
  cand.sort((a, b) => b.sc - a.sc);
  let best = null, bs = -1e9;
  for (let i = 0; i < Math.min(4, cand.length); i++) {
    const k = cand[i];
    let s = k.sc;
    // Exposición del trayecto: cuántos puntos de la ruta ve la amenaza
    const path = findPath(bx, bz, k.c.x, k.c.z);
    let px = bx, pz = bz, exp = 0, tot = 0;
    for (let j = 0; j < path.length; j++) {
      for (let f = 0.25; f < 1; f += 0.5) {
        const sx = px + (path[j].x - px) * f, sz = pz + (path[j].z - pz) * f;
        tot++; if (rayWorld(th.x, ty, th.z, sx, bot.y + 1.0, sz) > 1) exp++;
      }
      px = path[j].x; pz = path[j].z;
    }
    s -= (tot ? exp / tot : 0) * 6;
    if (pathLen(bx, bz, path) > k.dB * 1.8 + 6) s -= 8;
    if (s > bs) { bs = s; best = { c: k.c, path: path }; }
  }
  return best;
}
// Posición cercana a la cobertura desde la que se ve a la amenaza (para asomarse a disparar)
function findPeek(c, th) {
  let best = null, bd = 1e9;
  const ty = (th.y || 0) + 1.2;
  for (let dz = -3.5; dz <= 3.5; dz += 0.5) for (let dx = -3.5; dx <= 3.5; dx += 0.5) {
    const d = Math.hypot(dx, dz); if (d > 3.6 || d < 0.4) continue;
    const x = c.x + dx, z = c.z + dz;
    if (blockedAt(x, z, 0.5, c.y)) continue;
    if (rayWorld(x, c.y + 1.45, z, th.x, ty, th.z) <= 1) continue;     // no ve a la amenaza
    if (!lineClear(c.x, c.z, x, z)) continue;
    if (d < bd) { bd = d; best = { x: x, z: z }; }
  }
  return best;
}
let navBudget = 4;   // presupuesto de cálculos de ruta/cobertura por fotograma (evita picos de CPU)
function distPtSeg(px, py, pz, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t), pz - (az + dz * t));
}

function rayPlayer(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = 1.9 - P.crouch * 0.55;
  const zones = [
    ['head', P.x - 0.38, P.y + 0.98, P.z - 0.38, P.x + 0.38, P.y + h, P.z + 0.38],
    ['body', P.x - 0.38, P.y + 0.45, P.z - 0.38, P.x + 0.38, P.y + 1.02, P.z + 0.38],
    ['body', P.x - 0.30, P.y, P.z - 0.20, P.x + 0.30, P.y + 0.46, P.z + 0.20]
  ];
  let best = null;
  for (const z of zones) {
    const t = segBox(ax, ay, az, dx, dy, dz, z[1], z[2], z[3], z[4], z[5], z[6]);
    if (t >= 0 && (!best || t < best.t)) best = { t, part: z[0] };
  }
  return best;
}
// Primer luchador alcanzado por un segmento (excepto "exclude"). Devuelve {t, f, part} o null.
function rayFighters(ax, ay, az, bx, by, bz, exclude) {
  let best = null;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]; if (!e.active || !e.alive || e === exclude) continue;
    const c = Math.cos(e.yaw), s = Math.sin(e.yaw);
    const lx = ax - e.x, lz = az - e.z, ly = ay - e.y;
    const ox = lx * c - lz * s, oz = lx * s + lz * c;
    const ddx = dx * c - dz * s, ddz = dx * s + dz * c;
    const cd = 0.28 * e.ch.crouch;      // agachado: el cuerpo baja y la cobertura baja protege más
    for (let k = 0; k < PARTS.length; k++) {
      const p = PARTS[k];
      const t = segBox(ox, ly, oz, ddx, dy, ddz, p[1], p[0] === 'leg' ? p[2] : p[2] - cd, p[3], p[4], p[5] - cd, p[6]);
      if (t >= 0 && (!best || t < best.t - 1e-6)) best = { t: t, f: e, part: p[0] };
    }
  }
  if (P !== exclude && P.alive) {
    const hit = rayPlayer(ax, ay, az, bx, by, bz);
    if (hit && (!best || hit.t < best.t)) best = { t: hit.t, f: P, part: hit.part };
  }
  return best;
}

/* -------------------------------------------------------- PUNTUACIÓN Y AVISOS */
const feedItems = [];
function feedPush(att, vic, head, fr) {
  const col = (f) => '<b style="color:' + FIGHTER_INFO[f.id].css + '">' + f.name + '</b>';
  let h;
  if (att && att !== vic) h = col(att) + (fr ? ' <u>fuego amigo</u> ' : head ? ' »» ' : ' » ') + col(vic);
  else h = col(vic) + ' ha caído';
  feedItems.push({ h: h, t: time });
  if (feedItems.length > 5) feedItems.shift();
}
function creditKill(att, vic, head) {
  let fr = false;
  if (att && att !== vic) {
    if (match.teams && att.team === vic.team) fr = true;   // el fuego amigo no suma
    else att.kills++;
  }
  feedPush(att, vic, head, fr);
  if (att === P && vic !== P) {
    if (fr) showMsg('¡FUEGO AMIGO!', 1.1); else showMsg(head ? '¡HEADSHOT!' : 'ELIMINADO', 0.9);
  }
  updateHud(true);
}
function teamScore(t) {
  let n = 0;
  for (let i = 0; i < fighters.length; i++) if (fighters[i].active && fighters[i].team === t) n += fighters[i].kills;
  return n;
}
function standings() {
  const list = fighters.filter(f => f.active);
  list.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  return list;
}

function nearestEnemy(f) {
  let best = null, bd = 1e9;
  for (let i = 0; i < fighters.length; i++) {
    const o = fighters[i];
    if (!o.active || !o.alive || !isEnemyOf(f, o)) continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
// Los disparos alertan a los bots enemigos cercanos que estén patrullando
function alertAround(src, radius) {
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.active || !e.alive || e === src || e.state !== 'patrol' || !isEnemyOf(e, src)) continue;
    if (Math.hypot(e.x - src.x, e.z - src.z) < radius) {
      e.state = 'combat'; e.setLk(src.x, src.z); e.reactT = rnd(0.5, 1.5); e.stateT = 0;
    }
  }
}

// Punto libre del mapa: lejos de los enemigos y, si se puede, fuera de su vista.
function findSpawn(f) {
  let best = null, bs = -1e9;
  const cells = NAV.mainCells, n = NAV.n;
  for (let i = 0; i < 60; i++) {
    const ci = cells[(Math.random() * cells.length) | 0];
    const x = NAV.o + ((ci % n) + .5) + rnd(-0.3, 0.3), z = NAV.o + (((ci / n) | 0) + .5) + rnd(-0.3, 0.3), y = NAV.h[ci];
    if (blockedAt(x, z, 0.9, y)) continue;
    let md = 60, vis = 0;
    for (let k = 0; k < fighters.length; k++) {
      const o = fighters[k];
      if (o === f || !o.active || !o.alive || !isEnemyOf(f, o)) continue;
      const d = Math.hypot(x - o.x, z - o.z);
      if (d < md) md = d;
      if (d < 32 && rayWorld(o.x, o.y + 1.5, o.z, x, y + 1.5, z) > 1) vis++;
    }
    const score = md - vis * 12 + rnd(0, 5);
    if (score > bs) { bs = score; best = { x: x, z: z, y: y }; }
  }
  if (best) return best;
  const c0 = cells[0];
  return { x: NAV.o + ((c0 % n) + .5), z: NAV.o + (((c0 / n) | 0) + .5), y: NAV.h[c0] };
}

/* ---------------------------------------------------------------- BOTS */
class Enemy {
  constructor(idx, cfg, home) {
    this.idx = idx; this.id = idx + 1; this.name = FIGHTER_INFO[this.id].name;
    this.ch = new Character(cfg); scene.add(this.ch.root);
    this.home = home; this.spawn = { x: home[0], z: home[1], y: home[2] || 0 };
    this.r = 0.42; this.active = true; this.team = 0; this.kills = 0; this.deaths = 0;
    this.bcolor = 0xff3a5a; this.crouch = 0;
    this.lk = { x: 0, z: 0 }; this.hasLk = false;
    this.as = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, reload:-1, dead: false };
    initAmmo(this);
    this.reset();
  }
  reset() {
    const sp = this.spawn;
    this.x = sp.x; this.z = sp.z; this.y = sp.y; this.vx = this.vz = this.vy = 0; this.onGround = true;
    this.yaw = rnd(-3, 3); this.hp = 3; this.alive = true; this.state = 'patrol';
    initAmmo(this);
    this.wp = null; this.idleT = rnd(0.2, 1.5); this.sawT = 99; this.hasLk = false;
    this.reactT = 0; this.shootCd = 0; this.aimHead = Math.random() < 0.25; this.shotSoundT = 0; this.muzzleFxT = 0; this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = rnd(0.8, 2);
    this.coverT = 0; this.coverPt = null; this.coverCd = 0; this.stateT = 0; this.stun = 0;
    this.stabT = -1; this.stabCd = 0; this.stabHit = false; this.stabTgt = null;
    this.stuckT = 0; this.chkT = 0; this.chkX = this.x; this.chkZ = this.z;
    this.avoidT = 0; this.avoidSide = Math.random() < 0.5 ? 1 : -1; this.searchT = 0; this.aggr = Math.random() < 0.6;
    this.atCover = false; this.sees = false; this.tgt = null; this.lastTgt = null; this.scanT = rnd(0, 0.15);
    this.deadT = 0; this.invT = 1.5; this.crouch = 0;
    this.path = null; this.pi = 0; this.pgx = 0; this.pgz = 0; this.pathT = 0; this.repath = false;
    this.threatT = 0; this.threatSrc = null; this.expT = 0; this.burstMax = rnd(1.6, 3.2);
    this.cvC = null; this.cvT = null; this.cvPhase = 'move'; this.cvTimer = 0; this.cvBurst = 0; this.cvPeek = null;
    this.cvCycles = 0; this.cvFail = 0; this.exposedT = 0; this.peekWait = 0;
    this.ch.revive();
    resolveCircle(this);
    this.sync();
  }
  setLk(x, z) { this.lk.x = x; this.lk.z = z; this.hasLk = true; }
  sync() { this.ch.root.position.set(this.x, this.y, this.z); this.ch.root.rotation.y = this.yaw; }

  canSee(f) {
    const dx = f.x - this.x, dz = f.z - this.z, dist = Math.hypot(dx, dz);
    if (dist > 48) return false;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const dot = (dx * fx + dz * fz) / (dist || 1);
    if (dot < Math.cos(1.1) && dist > 7) return false;
    const ty = f.y + (f.crouch > 0.5 ? 0.7 : 1.3);
    return rayWorld(this.x, this.y + 1.5, this.z, f.x, ty, f.z) > 1;
  }
  // Busca el enemigo visible más cercano
  scan() {
    let best = null, bd = 1e9;
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (!f.active || !f.alive || !isEnemyOf(this, f)) continue;
      const d = Math.hypot(f.x - this.x, f.z - this.z);
      if (d >= bd) continue;
      if (this.canSee(f)) { best = f; bd = d; }
    }
    this.tgt = best; this.sees = !!best;
    return best;
  }
  free(x, z) { return !blockedAt(x, z, this.r * 0.95, this.y); }

  steer(tx, tz, speed, dt) {
    const dx = tx - this.x, dz = tz - this.z;
    if (Math.hypot(dx, dz) < 0.05 || speed <= 0) { this.setV(0, 0, dt); return; }
    const a = Math.atan2(dx, dz) + (this.avoidT > 0 ? this.avoidSide * 1.1 : 0);
    const p = this.avoidSide, offs = [0, 0.45 * p, -0.45 * p, 0.9 * p, -0.9 * p, 1.4 * p, -1.4 * p, 2.2 * p];
    for (let i = 0; i < offs.length; i++) {
      const aa = a + offs[i], sx = Math.sin(aa), cz = Math.cos(aa);
      if (this.free(this.x + sx * 1.1, this.z + cz * 1.1) && this.free(this.x + sx * 0.55, this.z + cz * 0.55)) {
        this.setV(sx * speed, cz * speed, dt); this.moving = true; return;
      }
    }
    this.setV(0, 0, dt);
  }
  setV(tx, tz, dt) {
    const k = Math.min(1, dt * 9);
    this.vx += (tx - this.vx) * k; this.vz += (tz - this.vz) * k;
  }
  turnTo(tyaw, dt, rate) {
    const d = angDiff(this.yaw, tyaw), m = (rate || 9) * dt;
    this.yaw += clamp(d, -m, m);
  }
  pickWp() {
    for (let i = 0; i < 8; i++) {
      const w = WP[(Math.random() * WP.length) | 0];
      if (Math.hypot(w[0] - this.x, w[1] - this.z) > 6) return { x: w[0], z: w[1] };
    }
    const w = WP[(Math.random() * WP.length) | 0];
    return { x: w[0], z: w[1] };
  }
  // Ir a un punto siguiendo una ruta A* alrededor de muros y obstáculos
  goTo(x, z, speed, dt) {
    const moved = Math.hypot(x - this.pgx, z - this.pgz) > 2.0;
    if (!this.path || (moved && this.pathT <= 0) || (this.repath && this.pathT <= 0)) {
      if (navBudget > 0) {
        navBudget--;
        this.path = findPath(this.x, this.z, x, z); this.pi = 0; this.pgx = x; this.pgz = z; this.pathT = 0.5; this.repath = false;
      } else if (!this.path) { this.path = [{ x: x, z: z }]; this.pi = 0; this.pgx = x; this.pgz = z; this.pathT = 0.1; }
    }
    const p = this.path;
    while (this.pi < p.length - 1 && Math.hypot(p[this.pi].x - this.x, p[this.pi].z - this.z) < 0.8) this.pi++;
    this.steer(p[this.pi].x, p[this.pi].z, speed, dt);
  }

  // ---- Coberturas: ir a un punto protegido, esperar, asomarse a disparar una ráfaga y volver ----
  enterCover(th, adv, minQ) {
    if (!th || this.coverCd > 0) return false;
    if (navBudget < 3) return false;          // se reintenta en el siguiente fotograma
    navBudget -= 3;
    this.coverCd = 1.0;                       // evita recalcular en cada fotograma
    const r = chooseCover(this, th, adv, minQ);
    if (!r) return false;
    this.state = 'cover'; this.cvC = r.c; this.cvT = { x: th.x, y: th.y || 0, z: th.z };
    this.cvPhase = 'move'; this.cvTimer = 0; this.cvCycles = 0; this.cvFail = 0; this.cvPeek = null; this.exposedT = 0;
    this.stateT = 0; this.atCover = false; this.expT = 0;
    this.path = r.path; this.pi = 0; this.pgx = r.c.x; this.pgz = r.c.z; this.pathT = 0.5;
    return true;
  }
  leaveCover(hunt) {
    this.state = 'combat'; this.atCover = false; this.cvC = null; this.cvPeek = null; this.path = null;
    this.coverCd = rnd(2, 4); this.expT = 0; this.burstMax = rnd(1.6, 3.2);
    this.reactT = Math.min(this.reactT, rnd(0.1, 0.25));
    if (hunt && this.cvT) this.setLk(this.cvT.x, this.cvT.z);
  }
  updateCover(dt, see, tgt, dist, stunned) {
    let face = null;
    const C = this.cvC;
    if (see) { this.cvT.x = tgt.x; this.cvT.y = tgt.y; this.cvT.z = tgt.z; }
    if (see && dist < 5.5) { this.leaveCover(false); return null; }          // enemigo encima: a cuchillo
    if (!C || this.stateT > 30) { this.leaveCover(true); return null; }
    const dC = Math.hypot(C.x - this.x, C.z - this.z);
    const ph = this.cvPhase;
    if (ph === 'move' || ph === 'back') {
      this.atCover = false;
      if (dC < 0.6) {
        this.cvPhase = 'hide'; this.exposedT = 0; this.setV(0, 0, dt);
        this.cvTimer = this.hp <= 1 ? rnd(1.4, 2.6) : rnd(0.5, 1.3);
      } else {
        this.goTo(C.x, C.z, stunned ? 0 : 6.6, dt);
        if (this.stateT > 12) this.leaveCover(true);
      }
    } else if (ph === 'hide') {
      this.atCover = true; this.setV(0, 0, dt);
      face = Math.atan2(this.cvT.x - this.x, this.cvT.z - this.z);
      if (see) {
        // Desde aquí ve al enemigo: la cobertura no sirve, busca otra mejor
        this.exposedT += dt;
        if (this.exposedT > 0.4) { this.coverCd = 0; if (!this.enterCover(tgt, 0.3, 2)) this.leaveCover(false); return null; }
      } else this.exposedT = Math.max(0, this.exposedT - dt);
      this.cvTimer -= dt;
      if (this.cvTimer <= 0) {
        if (this.hp <= 1 && this.cvCycles >= 2) { this.leaveCover(true); return null; }
        // Avance táctico: salta a otra cobertura más cercana al enemigo
        if (this.cvCycles >= 1 && this.aggr && this.hp > 1 && Math.random() < 0.5) {
          this.coverCd = 0; if (this.enterCover(this.cvT, 1, 2)) return null;
        }
        this.cvPeek = findPeek(C, this.cvT);
        if (!this.cvPeek) {
          if (++this.cvFail >= 2) { this.leaveCover(true); return null; }
          this.cvTimer = rnd(0.6, 1.2);
        } else {
          this.cvPhase = 'peek'; this.cvBurst = rnd(0.7, 1.2); this.exposedT = 0; this.peekWait = 0;
          this.atCover = false; this.path = null; this.reactT = Math.min(this.reactT, rnd(0.12, 0.3));
        }
      }
    } else if (ph === 'peek') {
      this.atCover = false;
      const pk = this.cvPeek, dP = pk ? Math.hypot(pk.x - this.x, pk.z - this.z) : 0;
      if (see) {
        face = Math.atan2(tgt.x - this.x, tgt.z - this.z);
        this.setV(0, 0, dt);                   // se planta y dispara
        if(this.reloadT<=0&&this.mag>0&&this.reactT<=0&&this.shootCd<=0&&this.stabT<0&&!stunned&&Math.abs(angDiff(this.yaw,face))<0.6){
          this.fire(tgt, dist);
          this.cvBurst -= 0.09;
        }
        this.cvBurst -= dt;
        if (this.cvBurst <= 0) { this.cvPhase = 'back'; this.cvCycles++; this.path = null; }
      } else if (dP > 0.5) {
        this.goTo(pk.x, pk.z, stunned ? 0 : 4.8, dt);
      } else {
        this.setV(0, 0, dt); this.peekWait += dt;
        if (this.peekWait > 0.7) {      // el enemigo ya no está ahí
          this.cvPhase = 'back'; this.cvCycles++; this.path = null;
          if (++this.cvFail >= 2) { this.leaveCover(true); return null; }
        }
      }
    }
    return face;
  }
  fire(f, dist) {
    if(this.reloadT>0||this.mag<=0){if(this.mag<=0)beginReload(this);return;}
    this.mag--;
    const m = this.ch.getMuzzle(tmpV);
    // Puntería exacta: apunta al centro de la cabeza o del torso (al azar) anticipando el movimiento
    const head = this.aimHead;
    let ty = f.y + (head ? (f === P ? 1.55 - P.crouch * 0.5 : 1.46 - 0.28 * f.ch.crouch) : (f === P ? 0.78 - P.crouch * 0.25 : 0.75 - 0.28 * f.ch.crouch));
    const lead = Math.hypot(f.x - m.x, ty - m.y, f.z - m.z) / CFG.enemyBulletSpeed;
    const tx = f.x + (f.vx || 0) * lead, tz = f.z + (f.vz || 0) * lead;
    ty += (f.vy || 0) * lead;
    let dx = tx - m.x, dy = ty - m.y, dz = tz - m.z;
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    spawnBullet(m.x, m.y, m.z, dx, dy, dz, CFG.enemyBulletSpeed, this, CFG.enemyDmg);
    this.ch.kick = 1; this.ch.muzzleT = 0.06;
    this.shootCd = 0.09; // fuego automático rápido: aproximadamente 11 disparos por segundo
    if(this.mag<=0&&this.reserve>0)beginReload(this);
    if (this.shotSoundT <= 0) {
      Snd.play('eshot', clamp(1 - Math.hypot(this.x - P.x, this.z - P.z) / 45, 0.12, 0.8));
      this.shotSoundT = 0.12;
    }
    if (this.muzzleFxT <= 0) {
      burst(m.x, m.y, m.z, 0xffb060, 2, 3, 0.06, 0.16, 0);
      this.muzzleFxT = 0.08;
    }
    alertAround(this, 20);
  }
  hit(head, att) {
    if (!this.alive || this.invT > 0) return false;
    if (head) this.hp = 0; else this.hp -= 1;
    this.ch.flashT = 0.12; this.ch.hitT = 0.25; this.stun = 0.18;
    if (att && isEnemyOf(this, att)) {
      this.setLk(att.x, att.z); this.sawT = 0;
      if (this.state === 'patrol') { this.state = 'combat'; this.reactT = rnd(0.5, 1.5); }
    }
    if (this.hp <= 0) { this.die(head, att); return true; }
    if (this.state === 'cover') {
      if (this.cvPhase === 'peek') { this.cvPhase = 'back'; this.cvCycles++; this.path = null; }   // herido al asomarse: se esconde
      else if (this.cvPhase === 'hide') this.exposedT = 1;                                          // la cobertura falló
    } else if (att && isEnemyOf(this, att) && (this.hp === 1 || Math.random() < 0.35)) this.enterCover(att, 0, 1);
    return false;
  }
  die(head, att) {
    makeAmmoDrop(this);
    this.alive = false; this.deaths++; this.deadT = 0;
    this.ch.dead = true; this.ch.deathT = 0; this.ch.marker.visible = false;
    const c = this.ch.cfg;
    burst(this.x, this.y + 1.0, this.z, c.helmet, 12, 7, 0.2, 0.9);
    burst(this.x, this.y + 1.0, this.z, c.body, 10, 6, 0.16, 0.8);
    burst(this.x, this.y + 1.0, this.z, 0xffffff, 5, 8, 0.1, 0.5);
    Snd.play('death', clamp(1 - Math.hypot(this.x - P.x, this.z - P.z) / 50, 0.15, 0.9));
    creditKill(att, this, head);
  }
  respawn() {
    const p = findSpawn(this);
    this.spawn = { x: p.x, z: p.z, y: p.y };
    this.reset();
    burst(p.x, p.y + 1.0, p.z, this.ch.cfg.helmet, 14, 5, 0.15, 0.7, -2);
    burst(p.x, p.y + 0.5, p.z, 0xffffff, 6, 3, 0.1, 0.5, -2);
    const th = nearestEnemy(this);
    if (th && Math.random() < 0.6) { this.state = 'combat'; this.setLk(th.x, th.z); this.sawT = 0; this.reactT = 0.3; }
  }

  update(dt) {
    const ch = this.ch, as = this.as;
    if (!this.alive) {
      ch.animate(dt, DEADA); this.sync();
      this.deadT += dt;
      if (this.deadT > CFG.enemyRespawn) this.respawn();
      return;
    }
    updateAmmo(this,dt);
    this.coverCd -= dt; this.stabCd -= dt; this.shootCd -= dt; this.reactT -= dt; this.stun -= dt;
    this.shotSoundT -= dt; this.muzzleFxT -= dt;
    this.avoidT -= dt; this.stateT += dt; this.invT -= dt; this.pathT -= dt; this.threatT -= dt;
    this.moving = false;
    ch.marker.visible = match.teams;

    tryPickupAmmo(this);
    if(this.mag<=0&&this.reserve<=0&&this.state==='cover')this.leaveCover(false);
    // Percepción
    let tgt = this.tgt;
    if (tgt && (!tgt.alive || !tgt.active)) { tgt = this.tgt = null; this.sees = false; }
    this.scanT -= dt;
    if (this.scanT <= 0) { this.scanT = 0.05 + rnd(0, 0.04); tgt = this.scan(); }
    const see = !!(this.sees && tgt);
    if (see) {
      // Al detectar a un enemigo (o a uno nuevo) reacciona entre 0.5 y 1.5 s antes de actuar
      const acq = this.sawT > 0.05 || tgt !== this.lastTgt;
      this.sawT = 0; this.setLk(tgt.x, tgt.z); this.lastTgt = tgt;
      if (this.state === 'patrol') { this.state = 'combat'; this.stateT = 0; }
      if (acq) {
        this.reactT = this.state === 'cover' ? rnd(0.12, 0.3) : rnd(0.5, 1.5);   // en una emboscada ya espera al enemigo
        this.aimHead = Math.random() < 0.25; // 25% cabeza, 75% cuerpo
        this.shootCd = 0;
        this.stabCd = Math.min(this.stabCd, 0);
      }
    } else { this.sawT += dt; this.expT = Math.max(0, this.expT - dt * 2); }

    // Si le disparan desde lejos estando tranquilo, se pone en alerta
    if (this.threatT > 0 && this.state === 'patrol' && this.threatSrc && this.threatSrc.alive) {
      this.state = 'combat'; this.setLk(this.threatSrc.x, this.threatSrc.z); this.reactT = rnd(0.5, 1.5); this.stateT = 0;
    }

    let faceYaw = null;
    const stunned = this.stun > 0;
    const dx = see ? tgt.x - this.x : 0, dz = see ? tgt.z - this.z : 0, dist = Math.hypot(dx, dz);
    const ammoTarget = this.mag<=0&&this.reserve<=0 ? closestAmmoDrop(this) : null;

    if(ammoTarget&&(!see||dist>=2.5)){
      this.state='combat';this.hasLk=false;this.goTo(ammoTarget.drop.x,ammoTarget.drop.z,stunned?0:6.2,dt);
    } else if (this.state === 'patrol') {
      if (this.idleT > 0) {
        this.idleT -= dt; this.setV(0, 0, dt);
        faceYaw = this.yaw + Math.sin(time * 1.3 + this.idx) * 0.6;
      } else {
        if (!this.wp) this.wp = this.pickWp();
        if (Math.hypot(this.wp.x - this.x, this.wp.z - this.z) < 1.4) { this.wp = null; this.idleT = rnd(0.4, 1.6); }
        else this.goTo(this.wp.x, this.wp.z, stunned ? 0 : 3.0, dt);
      }
    } else if (this.state === 'combat') {
      if (!see && this.sawT > 8 && !this.hasLk) { this.state = 'patrol'; this.wp = null; }
      if (see) {
        faceYaw = Math.atan2(dx, dz);
        const canFire = this.reloadT<=0&&this.mag>0&&this.reactT<=0&&this.shootCd<=0&&this.stabT<0&&!stunned&&Math.abs(angDiff(this.yaw,faceYaw))<0.6;
        if(this.reloadT>0){this.setV(0,0,dt);}
        else if(this.mag<=0&&this.reserve<=0&&dist>=2.5){const supply=closestAmmoDrop(this);if(supply)this.goTo(supply.drop.x,supply.drop.z,stunned?0:6.2,dt);else this.setV(0,0,dt);}
        else if (dist < 2.5) {
          // A distancia de contacto, prioriza el cuchillo: mata de un solo impacto.
          this.setV(0, 0, dt);
          if (this.stabCd <= 0 && this.reactT <= 0 && !stunned) {
            this.stabT = 0; this.stabCd = 0.45; this.stabHit = false; this.stabTgt = tgt; Snd.play('knife', 0.6);
          }
        } else if (dist < 5.0) {
          // Si el rival está cerca, corre hacia él y NO dispara: busca rematarlo con el cuchillo.
          this.steer(tgt.x, tgt.z, stunned ? 0 : 7.2, dt);
        } else {
          if (dist > 19) this.goTo(tgt.x, tgt.z, stunned ? 0 : 5.4, dt);
          else {
            this.strafeT -= dt;
            if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = rnd(0.7, 1.8); }
            const nx = dx / (dist || 1), nz = dz / (dist || 1);
            const k = clamp((dist - 12) * 0.15, -0.7, 0.7);
            const mx = -nz * this.strafe + nx * k, mz = nx * this.strafe + nz * k;
            this.steer(this.x + mx * 3, this.z + mz * 3, stunned ? 0 : 3.2, dt);
          }
          if (canFire) this.fire(tgt, dist);
        }
        // Fuego recibido o exposición prolongada: busca una cobertura (siempre que el enemigo no esté encima)
        if (dist >= 5.5 && this.mag > 0 && this.coverCd <= 0) {
          this.expT += dt;
          if (this.hp <= 1 || (this.threatT > 0 && (this.hp < 3 || this.expT > 0.8)) || this.expT > this.burstMax) {
            this.enterCover(tgt, this.aggr ? 0.5 : 0.1, this.hp <= 1 ? 2 : 1);
          }
        }
      } else if (this.hasLk) {
        if (this.threatT > 0 && this.threatSrc && this.threatSrc.alive && this.coverCd <= 0 && this.enterCover(this.threatSrc, 0.2, 1)) {
          // Le disparan desde un sitio que no ve: se protege primero
        } else {
          this.goTo(this.lk.x, this.lk.z, stunned ? 0 : 5.4, dt);
          if (Math.hypot(this.lk.x - this.x, this.lk.z - this.z) < 1.8) { this.hasLk = false; this.searchT = rnd(1.5, 3); }
        }
      } else if (this.searchT > 0) {
        this.searchT -= dt; this.setV(0, 0, dt); faceYaw = this.yaw + Math.sin(time * 3 + this.idx) * 1.2;
        if (this.searchT <= 0) { this.state = 'patrol'; this.wp = null; }
      } else { this.state = 'patrol'; this.wp = null; }
    } else if (this.state === 'cover') {
      const fy = this.updateCover(dt, see, tgt, dist, stunned);
      if (fy !== null) faceYaw = fy;
    }

    // Ataque cuerpo a cuerpo
    if (this.stabT >= 0) {
      this.stabT += dt;
      if (!this.stabHit && this.stabT > 0.2) {
        this.stabHit = true;
        const v = this.stabTgt;
        if (v && v.alive && Math.hypot(v.x - this.x, v.z - this.z) < 2.5 && Math.abs(v.y - this.y) < 1.5) {
          Snd.play('knifehit', 0.7);
          if (v === P) damagePlayer(CFG.maxHp, this); else v.hit(true, this);
        }
      }
      if (this.stabT >= 0.4) this.stabT = -1;
    }

    // Detección de atasco
    this.chkT += dt;
    if (this.chkT > 0.6) {
      const moved = Math.hypot(this.x - this.chkX, this.z - this.chkZ);
      if (this.moving && moved < 0.15) {
        this.avoidT = 1.0; this.avoidSide = -this.avoidSide; this.stuckT++; this.repath = true; this.pathT = 0;
        if (this.stuckT >= 2 && this.state === 'patrol') { this.wp = null; this.stuckT = 0; }
      } else if (moved > 0.4) this.stuckT = 0;
      this.chkT = 0; this.chkX = this.x; this.chkZ = this.z;
    }

    // Orientación y movimiento
    const spd = Math.hypot(this.vx, this.vz);
    if (faceYaw !== null) this.turnTo(faceYaw, dt, 10);
    else if (spd > 0.6) this.turnTo(Math.atan2(this.vx, this.vz), dt, 9);

    physics(this, dt);
    tryPickupAmmo(this);
    this.sync();
    this.crouch = this.atCover ? 1 : 0;
    as.speed = spd; as.run = spd > 4.5; as.crouch = this.crouch; as.aim = (this.state === 'combat' || this.state === 'cover') && see;
    as.pitch = see ? clamp(Math.atan2((tgt.y + (this.aimHead ? 1.5 : 0.75)) - (this.y + 1.2), dist), -0.5, 0.5) : 0;
    as.stab = this.stabT >= 0 ? this.stabT / 0.4 : -1;
    as.reload=this.reloadT>0?1-this.reloadT/RELOAD_TIME:-1;as.dead=false;
    ch.animate(dt, as);
  }
}

const enemies = [];
for (let i = 0; i < 11; i++) enemies.push(new Enemy(i, CHAR_ENEMY[i % CHAR_ENEMY.length], HOMES[i + 1]));
fighters.push(P);
for (let i = 0; i < enemies.length; i++) fighters.push(enemies[i]);

function separate() {
  for (let i = 0; i < fighters.length; i++) {
    const a = fighters[i]; if (!a.active || !a.alive) continue;
    for (let j = i + 1; j < fighters.length; j++) {
      const b = fighters[j]; if (!b.active || !b.alive) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
      if (d < m && d > 1e-4 && Math.abs(a.y - b.y) < 1.2) {
        const p = (m - d) / 2 / d; a.x -= dx * p; a.z -= dz * p; b.x += dx * p; b.z += dz * p;
      }
    }
  }
}

/* ------------------------------------------------------------------ JUGADOR */
function damagePlayer(n, att) {
  if (!P.alive || state !== 'playing' || P.invT > 0) return;
  P.hp -= n; P.lastHit = time;
  vig = Math.min(1, vig + 0.55); camShake = 0.25;
  P.ch.flashT = 0.12; P.ch.hitT = 0.25;
  if (time - hurtSndT > 0.25) { Snd.play('hurt', 0.8); hurtSndT = time; }
  if (P.hp <= 0) {
    P.hp = 0; makeAmmoDrop(P); P.alive = false; P.deaths++; P.respawnT = 2.2;
    P.stabT = -1; mouse.left = mouse.right = false; P.aim = false;
    P.ch.marker.visible = false;
    Snd.play('death');
    showMsg('HAS CAÍDO', 1.8, true);
    creditKill(att, P, false);
  }
}

function respawnPlayer() {
  const p = findSpawn(P);
  P.x = p.x; P.z = p.z; P.y = p.y; P.vx = P.vz = P.vy = 0; P.onGround = true;
  P.yaw = Math.atan2(-p.x, -p.z); P.cy = P.yaw; P.pitch = 0.12;
  P.hp = CFG.maxHp; P.alive = true; P.crouch = 0; P.fireCd = 0; P.knifeCd = 0; P.stabT = -1; initAmmo(P);
  P.lastHit = -99; P.invT = 2.5;
  P.ch.revive(); P.ch.flashT = 0;
  cam.init = false; vig = 0; el.vig.style.opacity = 0;
  burst(p.x, p.y + 1.0, p.z, 0x33f0ff, 16, 5, 0.14, 0.7, -2);
  showMsg('¡RENACES!', 1.2);
  updateHud(true);
}

function aimPoint(out) {
  // Rayo desde la cámara hacia el centro de pantalla (empieza delante de la cámara, tras el jugador)
  const cp = Math.cos(P.pitch);
  const dx = Math.sin(P.yaw) * cp, dy = Math.sin(P.pitch), dz = Math.cos(P.yaw) * cp;
  const skip = Math.hypot(cam.x - P.x, cam.z - P.z) + 0.5;
  const ox = cam.x + dx * skip, oy = cam.y + dy * skip, oz = cam.z + dz * skip;
  const L = 110;
  const ex = ox + dx * L, ey = oy + dy * L, ez = oz + dz * L;
  let t = rayWorld(ox, oy, oz, ex, ey, ez);
  const re = rayFighters(ox, oy, oz, ex, ey, ez, P);
  if (re && re.t < t) t = re.t;
  if (t > 1) t = 1;
  out.x = ox + (ex - ox) * t; out.y = oy + (ey - oy) * t; out.z = oz + (ez - oz) * t;
  return out;
}
const aimTmp = { x: 0, y: 0, z: 0 };

function shootPlayer() {
  const m = isFP() ? VM.getMuzzle(tmpV) : P.ch.getMuzzle(tmpV);
  aimPoint(aimTmp);
  let dx = aimTmp.x - m.x, dy = aimTmp.y - m.y, dz = aimTmp.z - m.z;
  let l = Math.hypot(dx, dy, dz);
  const fx = Math.sin(P.yaw) * Math.cos(P.pitch), fy = Math.sin(P.pitch), fz = Math.cos(P.yaw) * Math.cos(P.pitch);
  if (l < 1.2 || (dx * fx + dy * fy + dz * fz) / l < 0.3) { dx = fx; dy = fy; dz = fz; l = 1; }
  dx /= l; dy /= l; dz /= l;
  if (!P.aim) { const s = 0.012; dx += rnd(-s, s); dy += rnd(-s, s); dz += rnd(-s, s); const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n; }
  if(P.reloadT>0||P.mag<=0)return;P.mag--;
  spawnBullet(m.x, m.y, m.z, dx, dy, dz, CFG.playerBulletSpeed, P, 1);
  if(P.mag<=0&&P.reserve>0)beginReload(P);
  burst(m.x, m.y, m.z, 0xffd060, 4, 4, 0.08, 0.18, 0);
  burst(m.x, m.y, m.z, 0x999999, 2, 2, 0.1, 0.35, -2);
  P.ch.kick = 1; P.ch.muzzleT = 0.06;
  muzzleLight.intensity = 2.6; muzzleLight.position.set(m.x, m.y, m.z);
  P.pitch = pitchClamp(P.pitch + 0.012);
  chSpread = Math.min(18, chSpread + 9);
  camShake = Math.max(camShake, 0.08);
  Snd.play('shot');
  alertAround(P, 26);
}

function doKnife() {
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  let any = false;
  for (let i = 1; i < fighters.length; i++) {
    const e = fighters[i]; if (!e.active || !e.alive) continue;
    const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz);
    if (d < 2.5 && Math.abs(e.y - P.y) < 1.4 && (d < 1.0 || (dx * fx + dz * fz) / d > 0.42)) {
      any = true;
      burst(e.x, e.y + 1.0, e.z, 0xffffff, 8, 6, 0.12, 0.4);
      e.hit(true, P);
    }
  }
  if (any) { Snd.play('knifehit'); doHitmarker(true); camShake = 0.2; }
}

function updatePlayer(dt) {
  const fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), str = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  P.invT = Math.max(0, P.invT - dt);
  updateAmmo(P,dt);
  P.crouchTarget = (keys.ShiftLeft || keys.ShiftRight) ? 1 : 0;   // Shift = agacharse
  P.aim = mouse.right;
  if (!P.aim) shoulderSide = 1;   // al volver a apuntar, siempre empieza por el hombro derecho
  const run = keys.KeyC && fwd > 0 && !P.crouchTarget;                              // C = correr
  const s = Math.sin(P.yaw), c = Math.cos(P.yaw);
  let mx = s * fwd - c * str, mz = c * fwd + s * str;
  const len = Math.hypot(mx, mz); if (len > 0) { mx /= len; mz /= len; }
  let sp = 6.4;
  if (run) sp = 10.5;
  if (P.crouchTarget) sp = 3.3;
  if (P.aim) sp *= 0.6;
  const acc = P.onGround ? (len > 0 ? 14 : 11) : 3;
  const k = Math.min(1, acc * dt);
  P.vx += (mx * sp - P.vx) * k; P.vz += (mz * sp - P.vz) * k;
  if (keys.Space && P.onGround && !P.crouchTarget) { P.vy = 8.6; P.onGround = false; }
  physics(P, dt);
  P.crouch = lerp(P.crouch, P.crouchTarget, Math.min(1, dt * 12));
  P.cy += angDiff(P.cy, P.yaw) * Math.min(1, dt * 16);
  P.ch.root.position.set(P.x, P.y, P.z);
  P.ch.root.rotation.y = P.cy;
  P.ch.marker.visible = match.teams;

  // Disparo
  P.fireCd -= dt; P.knifeCd -= dt;
  if(P.reloadT<=0&&mouse.left&&P.mag>0&&P.fireCd<=0&&P.stabT<0){shootPlayer();P.fireCd=CFG.fireRate;}
  if(P.mag<=0&&P.reserve<=0&&!P.ammoAlerted){P.ammoAlerted=true;showMsg('¡SIN MUNICIÓN!',2.2,true);}else if(P.mag>0||P.reserve>0)P.ammoAlerted=false;
  // Cuchillo
  if (pendingKnife) {
    pendingKnife = false;
    if (P.reloadT<=0&&P.knifeCd<=0&&P.stabT<0) {
      P.stabT = 0; P.knifeCd = 0.55; P.knifeHit = false; Snd.play('knife');
      activeWeapon = 'knife'; weaponT = 0.7;
      const f = len > 0 ? 1 : 0;
      P.vx += Math.sin(P.yaw) * 4 * (1 + f * 0.3); P.vz += Math.cos(P.yaw) * 4 * (1 + f * 0.3);
    }
  }
  if (P.stabT >= 0) {
    P.stabT += dt;
    if (!P.knifeHit && P.stabT >= 0.1) { P.knifeHit = true; doKnife(); }
    if (P.stabT >= 0.32) P.stabT = -1;
  }

  // Regeneración
  if (P.hp < CFG.maxHp && time - P.lastHit > CFG.regenDelay) P.hp = Math.min(CFG.maxHp, P.hp + CFG.regenRate * dt);

  const spd = Math.hypot(P.vx, P.vz), as = P.as || (P.as = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: false });
  as.speed = P.onGround ? spd : spd * 0.5; as.run = run; as.crouch = P.crouchTarget; as.aim = P.aim; as.pitch = P.pitch;
  as.stab = P.stabT >= 0 ? P.stabT / 0.32 : -1;
  as.reload=P.reloadT>0?1-P.reloadT/RELOAD_TIME:-1;as.dead=false;
  P.ch.animate(dt, as);
}

/* ------------------------------------------------------------------ BALAS */
function updateBullets(dt) {
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i]; if (!b.active) continue;
    const st = b.speed * dt;
    const nx = b.x + b.dx * st, ny = b.y + b.dy * st, nz = b.z + b.dz * st;
    // Los bots cercanos a la trayectoria notan el fuego (buscarán cobertura)
    for (let q = 0; q < enemies.length; q++) {
      const e = enemies[q];
      if (!e.active || !e.alive || e === b.owner || !isEnemyOf(e, b.owner)) continue;
      if (distPtSeg(e.x, e.y + 1.0, e.z, b.x, b.y, b.z, nx, ny, nz) < 1.6) { e.threatT = 1.2; e.threatSrc = b.owner; }
    }
    let tHit = 2, kind = 0, vic = null, part = null;
    const tw = rayWorld(b.x, b.y, b.z, nx, ny, nz);
    if (tw <= 1) { tHit = tw; kind = 1; }
    const r = rayFighters(b.x, b.y, b.z, nx, ny, nz, b.owner);
    if (r && r.t < tHit) { tHit = r.t; kind = 2; vic = r.f; part = r.part; }
    if (kind) {
      const hx = b.x + (nx - b.x) * tHit, hy = b.y + (ny - b.y) * tHit, hz = b.z + (nz - b.z) * tHit;
      b.active = false; b.m.visible = false;
      if (kind === 1) {
        burst(hx, hy, hz, 0xffcc66, 5, 5, 0.09, 0.3); burst(hx, hy, hz, 0x9aa3b8, 4, 3, 0.1, 0.4);
        Snd.play('impact', b.owner === P ? 0.8 : 0.35);
      } else if (vic === P) {
        burst(hx, hy, hz, 0xff4a4a, 6, 4, 0.1, 0.4);
        damagePlayer(part === 'head' ? CFG.maxHp : b.dmg, b.owner);
      } else {
        const head = part === 'head';
        burst(hx, hy, hz, head ? 0xffe14a : vic.ch.cfg.helmet, head ? 12 : 7, 6, head ? 0.16 : 0.12, 0.5);
        burst(hx, hy, hz, 0xff3b3b, 4, 4, 0.1, 0.4);
        const killed = vic.hit(head, b.owner);
        if (b.owner === P) { doHitmarker(head); if (!killed) Snd.play(head ? 'head' : 'hit'); }
      }
    } else {
      b.x = nx; b.y = ny; b.z = nz;
      // Estela alargada: a esta velocidad la bala recorre el tramo entero en un fotograma
      const sl = Math.min(14, Math.max(1.2, st));
      b.m.scale.z = sl / 0.9;
      b.m.position.set(nx - b.dx * sl * 0.5, ny - b.dy * sl * 0.5, nz - b.dz * sl * 0.5);
      b.life -= dt;
      if (b.life <= 0) { b.active = false; b.m.visible = false; }
    }
  }
}

/* ------------------------------------------------------------------ CÁMARA */
function updateCamera(dt) {
  if (state === 'title' || state === 'setup' || state === 'ended') {
    const a = time * 0.15;
    camera.position.set(Math.sin(a) * 22, 12, Math.cos(a) * 22);
    camera.lookAt(0, 1.2, 0);
    camera.fov = 72; camera.updateProjectionMatrix();
    cam.init = false;
    P.ch.root.visible = true; VM.root.visible = false;
    return;
  }
  const cp = Math.cos(P.pitch), sp = Math.sin(P.pitch);
  const dx = Math.sin(P.yaw) * cp, dy = sp, dz = Math.cos(P.yaw) * cp;
  const rx = -Math.cos(P.yaw), rz = Math.sin(P.yaw);
  const aim = P.aim && P.alive;
  if (isFP()) {
    // Primera persona: cámara en los ojos, sin cuerpo; solo se ven los brazos con el arma
    P.ch.root.visible = false; VM.root.visible = true; cam.init = false;
    let fx = 0, fy = 0;
    if (camShake > 0) { fx = rnd(-1, 1) * camShake * 0.12; fy = rnd(-1, 1) * camShake * 0.12; camShake = Math.max(0, camShake - dt * 1.2); }
    const eye = lerp(1.62, 1.12, P.crouch);
    camera.position.set(P.x + dx * 0.12 + fx, P.y + eye + fy, P.z + dz * 0.12);
    camera.lookAt(camera.position.x + dx * 20, camera.position.y + dy * 20, camera.position.z + dz * 20);
    cam.x = camera.position.x; cam.y = camera.position.y; cam.z = camera.position.z;
    const f1 = aim ? 52 : 80;
    if (Math.abs(camera.fov - f1) > 0.05) { camera.fov += (f1 - camera.fov) * Math.min(1, dt * 12); camera.updateProjectionMatrix(); }
    return;
  }
  P.ch.root.visible = true; VM.root.visible = false;
  // En movimiento normal el personaje queda siempre a la izquierda (cámara sobre el hombro derecho);
  // al apuntar se puede cambiar de hombro con Shift.
  const dist = aim ? 2.5 : 4.3, shoulder = aim ? 0.6 * shoulderSide : 0.9;
  const ph = lerp(1.7, 1.15, P.crouch);
  if (!cam.init) { cam.sx = P.x; cam.sy = P.y + ph; cam.sz = P.z; cam.init = true; cam.d = dist; cam.sh = shoulder; }
  const k = Math.min(1, dt * 16);
  cam.sx += (P.x - cam.sx) * k; cam.sy += (P.y + ph - cam.sy) * k; cam.sz += (P.z - cam.sz) * k;
  cam.d += (dist - cam.d) * Math.min(1, dt * 12);
  cam.sh += (shoulder - cam.sh) * Math.min(1, dt * 12);
  const ox = cam.sx + rx * cam.sh, oy = cam.sy + 0.15, oz = cam.sz + rz * cam.sh;
  let ex = ox - dx * cam.d, ey = oy - dy * cam.d, ez = oz - dz * cam.d;
  if (ey < 0.35) ey = 0.35;
  const t = rayWorld(ox, oy, oz, ex, ey, ez);
  if (t <= 1) { const tt = Math.max(0.12, t - 0.1); ex = ox + (ex - ox) * tt; ey = oy + (ey - oy) * tt; ez = oz + (ez - oz) * tt; }
  cam.x = ex; cam.y = ey; cam.z = ez;
  let sx = 0, sy = 0;
  if (camShake > 0) { sx = rnd(-1, 1) * camShake * 0.25; sy = rnd(-1, 1) * camShake * 0.25; camShake = Math.max(0, camShake - dt * 1.2); }
  camera.position.set(ex + sx, ey + sy, ez);
  camera.lookAt(ex + dx * 20, ey + dy * 20, ez + dz * 20);
  const fov = aim ? 58 : 72;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 10); camera.updateProjectionMatrix(); }
}

/* --------------------------------------------------------------------- HUD */
const el = {
  hud: $('hud'), vig: $('vignette'), cross: $('crosshair'), hitm: $('hitmarker'),
  hpFill: $('hp-fill'), hpTxt: $('hp-txt'), regen: $('regen'), en: $('en-count'), msg: $('msg'),
  ammo: $('ammo-count'), reserve: $('ammo-reserve'), reloadFill: $('reload-fill'), reloadLabel: $('reload-label'),
  slotP: $('slot-pistol'), slotK: $('slot-knife'), timer: $('timer'), board: $('board'), feed: $('feed')
};
const scr = { title: $('screen-title'), setup: $('screen-setup'), pause: $('screen-pause'), end: $('screen-end') };
function showScreen(name) { Object.keys(scr).forEach(k => scr[k].classList.toggle('hidden', k !== name)); }

let lastHp = -1, lastKills = -1, lastGap = -1, lastAim = null, lastTimer = '', lastBoard = '', lastFeed = '', boardT = 0;
let lastAmmoMag=-1,lastAmmoReserve=-1;
function showMsg(text, dur, big) {
  el.msg.textContent = text; msgT = dur; el.msg.classList.toggle('big', !!big); el.msg.style.opacity = 1;
}
function doHitmarker(head) {
  el.hitm.classList.toggle('head', !!head); el.hitm.style.opacity = 1; hitT = 0.15;
}
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function updateBoard() {
  const list = standings();
  let h = '';
  if (match.teams) {
    h += '<div class="tm teams-summary">' + Array.from({ length: match.teamCount }, (_, t) =>
      '<span style="color:' + TEAM_INFO[t].css + '">' + TEAM_INFO[t].name + ' ' + teamScore(t) + '</span>').join('') + '</div>';
  }
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    h += '<div class="row' + (f === P ? ' me' : '') + (f.alive ? '' : ' dead') + '"' +
         (match.teams ? ' style="border-left-color:' + TEAM_INFO[f.team].css + '"' : '') + '><i style="background:' +
         FIGHTER_INFO[f.id].css + '"></i><span>' + f.name + '</span><b>' + f.kills + '</b></div>';
  }
  if (h !== lastBoard) { lastBoard = h; el.board.innerHTML = h; }
}
function updateHud(force) {
  const hp = Math.ceil(P.hp);
  el.ammo.textContent=P.mag;el.reserve.textContent=P.reserve;lastAmmoMag=P.mag;lastAmmoReserve=P.reserve;
  el.ammo.classList.toggle('empty',P.mag<=0);el.reserve.classList.toggle('empty',P.mag<=0&&P.reserve<=0);
  const reloading=P.reloadT>0;el.reloadFill.style.width=reloading?((1-P.reloadT/RELOAD_TIME)*100)+'%':'0%';
  el.reloadLabel.textContent=reloading?'RECARGANDO '+P.reloadT.toFixed(1)+' s':(P.mag<=0&&P.reserve<=0?'SIN MUNICIÓN':'');
  if (hp !== lastHp || force) {
    lastHp = hp;
    el.hpFill.style.width = (P.hp / CFG.maxHp * 100) + '%';
    el.hpFill.classList.toggle('low', P.hp <= 1);
    el.hpTxt.textContent = hp;
  }
  if (P.kills !== lastKills || force) { lastKills = P.kills; el.en.textContent = P.kills; }
  const tt = fmtTime(match.timeLeft);
  if (tt !== lastTimer || force) {
    lastTimer = tt; el.timer.textContent = tt; el.timer.classList.toggle('warn', match.timeLeft <= 10);
  }
  if (force) { boardT = 0; }
}
function updateHudFrame(dt) {
  if (vig > 0) { vig = Math.max(0, vig - dt * 1.1); el.vig.style.opacity = vig; }
  if (hitT > 0) { hitT -= dt; if (hitT <= 0) el.hitm.style.opacity = 0; }
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) el.msg.style.opacity = 0; }
  chSpread = Math.max(0, chSpread - dt * 50);
  const gap = Math.round((P.aim ? 5 : 10) + chSpread);
  if (gap !== lastGap) { lastGap = gap; el.cross.style.setProperty('--gap', gap + 'px'); }
  if (P.aim !== lastAim) { lastAim = P.aim; el.cross.classList.toggle('aiming', P.aim); }
  if (weaponT > 0) { weaponT -= dt; if (weaponT <= 0) activeWeapon = 'pistol'; }
  el.slotP.classList.toggle('active', activeWeapon === 'pistol');
  el.slotK.classList.toggle('active', activeWeapon === 'knife');
  const regen = P.alive && P.hp < CFG.maxHp && time - P.lastHit > CFG.regenDelay;
  el.regen.classList.toggle('invisible', !regen);
  boardT -= dt;
  if (boardT <= 0) { boardT = 0.25; updateBoard(); }
  // Registro de eliminaciones
  while (feedItems.length && time - feedItems[0].t > 5) feedItems.shift();
  let fh = '';
  for (let i = 0; i < feedItems.length; i++) fh += '<div>' + feedItems[i].h + '</div>';
  if (fh !== lastFeed) { lastFeed = fh; el.feed.innerHTML = fh; }
  updateHud(false);
}

/* ------------------------------------------------------------- FLUJO JUEGO */
function requestLock() {
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignorado */ }
}

// Vista previa de los personajes elegidos (menús)
function assignTeamSlots(total, sizes) {
  const teams = [];
  for (let t = 0; t < sizes.length; t++) for (let j = 0; j < sizes[t]; j++) teams.push(t);
  while (teams.length < total) teams.push(0);
  return teams.slice(0, total);
}
function applyPreview() {
  const n = setup.total;
  const teamSlots = assignTeamSlots(n, setup.teamSizes);
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i], on = i < n, h = HOMES[i];
    f.active = on; f.team = teamSlots[i] || 0; f.alive = true; f.kills = 0; f.deaths = 0;
    f.ch.root.visible = on;
    f.ch.marker.material.color.setHex(TEAM_INFO[f.team].hex);
    f.ch.marker.visible = on && setup.teams;
    const yaw = Math.atan2(-h[0], -h[1]);
    if (f === P) {
      P.x = h[0]; P.z = h[1]; P.y = h[2]; P.vx = P.vz = P.vy = 0; P.yaw = P.cy = yaw; P.alive = true; P.hp = CFG.maxHp;
      P.ch.revive(); P.ch.root.position.set(P.x, P.y, P.z); P.ch.root.rotation.y = yaw;
    } else {
      f.spawn = { x: h[0], z: h[1], y: h[2] }; f.reset(); f.yaw = yaw; f.sync();
    }
  }
  match.teams = setup.teams; match.teamCount = setup.teamCount; match.teamSizes = setup.teamSizes.slice(); match.timeLeft = MATCH_TIME;
}

function startMatch() {
  Snd.init();
  match.total = setup.total; match.teams = setup.teams; match.teamCount = setup.teamCount; match.teamSizes = setup.teamSizes.slice(); match.timeLeft = MATCH_TIME; lastSec = -1;
  const teamSlots = assignTeamSlots(match.total, match.teamSizes);
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    f.active = i < match.total; f.ch.root.visible = f.active; f.team = teamSlots[i] || 0; f.kills = 0; f.deaths = 0; f.alive = false; initAmmo(f);
    f.ch.marker.material.color.setHex(TEAM_INFO[f.team].hex);
    f.ch.marker.visible = f.active && match.teams;
    if (i === 0) f.bcolor = 0xfff060;
    else f.bcolor = match.teams ? TEAM_INFO[f.team].bullet : 0xff3a5a;
  }
  // Jugador
  P.vx = P.vz = P.vy = 0; P.onGround = true; P.pitch = 0.12; P.hp = CFG.maxHp; P.crouch = 0; P.fireCd = 0; P.knifeCd = 0;
  P.stabT = -1; P.lastHit = -99; P.invT = 2.5; initAmmo(P); P.aim = false; P.ch.revive(); P.ch.flashT = 0;
  const pp = findSpawn(P);
  P.x = pp.x; P.z = pp.z; P.y = pp.y; P.yaw = P.cy = Math.atan2(-pp.x, -pp.z); P.alive = true;
  P.ch.root.position.set(P.x, P.y, P.z); P.ch.root.rotation.y = P.cy;
  // Bots
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.active) { e.alive = false; continue; }
    const p = findSpawn(e);
    e.spawn = { x: p.x, z: p.z, y: p.y }; e.reset();
  }
  bullets.forEach(b => { b.active = false; b.m.visible = false; });
  while(ammoDrops.length)scene.remove(ammoDrops.pop().group);
  particles.forEach(p => { p.on = false; p.m.visible = false; });
  feedItems.length = 0; lastFeed = ''; lastBoard = '';
  vig = 0; camShake = 0; cam.init = false; activeWeapon = 'pistol'; weaponT = 0;
  shoulderSide = 1; pendingKnife = false; endShown = false;
  for (const k in keys) keys[k] = false;
  muzzleLight.intensity = 0;
  el.vig.style.opacity = 0; el.msg.style.opacity = 0;
  state = 'playing';
  showScreen(null);
  el.hud.classList.remove('hidden');
  updateHud(true); updateBoard();
  requestLock();
  showMsg(match.teams ? '¡' + match.teamCount + ' EQUIPOS: A POR LA VICTORIA!' : '¡MÁS KILLS QUE NADIE!', 2.4);
}

function computeResult() {
  const list = standings();
  if (match.teams) {
    const scores = Array.from({ length: match.teamCount }, (_, t) => ({ team: t, score: teamScore(t) }));
    const top = Math.max(...scores.map(x => x.score));
    const winners = scores.filter(x => x.score === top);
    if (winners.length > 1) return { kind: 'draw', text: 'Empate entre ' + winners.map(x => TEAM_INFO[x.team].name).join(', ') + ' (' + top + ' kills)' };
    const w = winners[0].team;
    return { kind: P.team === w ? 'win' : 'lose', text: 'Gana el equipo ' + TEAM_INFO[w].name + ' con ' + top + ' kills' };
  }
  const top = list[0].kills, tied = list.filter(f => f.kills === top);
  if (tied.length > 1) return { kind: P.kills === top ? 'draw' : 'lose', text: 'Empate a ' + top + ' kills: ' + tied.map(f => f.name).join(', ') };
  return { kind: list[0] === P ? 'win' : 'lose', text: 'Gana ' + list[0].name + ' con ' + top + ' kills' };
}
function buildEndScreen(res) {
  const t = $('end-title');
  t.textContent = res.kind === 'win' ? 'VICTORIA' : res.kind === 'draw' ? 'EMPATE' : 'DERROTA';
  t.className = res.kind === 'win' ? 'win' : res.kind === 'draw' ? '' : 'lose';
  $('end-sub').textContent = res.text;
  const list = standings();
  let h = '<tr><th></th><th>JUGADOR</th>' + (match.teams ? '<th>EQUIPO</th>' : '') + '<th>KILLS</th><th>MUERTES</th></tr>';
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    h += '<tr class="' + (f === P ? 'me' : '') + '"><td>' + (i + 1) + '</td><td><i style="background:' + FIGHTER_INFO[f.id].css + '"></i>' + f.name + '</td>' +
         (match.teams ? '<td style="color:' + TEAM_INFO[f.team].css + '">' + TEAM_INFO[f.team].name + '</td>' : '') +
         '<td>' + f.kills + '</td><td>' + f.deaths + '</td></tr>';
  }
  $('end-table').innerHTML = h;
  return res;
}
function endMatch() {
  state = 'ended'; endDelay = 2.0; endShown = false;
  mouse.left = mouse.right = false; P.aim = false;
  const res = buildEndScreen(computeResult());
  Snd.play(res.kind === 'win' ? 'win' : 'lose');
  showMsg('¡TIEMPO!', 2.2, true);
  updateBoard();
}
function goTitle() {
  state = 'title';
  el.hud.classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  applyPreview();
  showScreen('title');
}
function goSetup() { state = 'setup'; applyPreview(); showScreen('setup'); }

function wireUI() {
  const teamConfig = $('team-config');
  const distribution = $('team-distribution');
  function normalizeTeamSizes() {
    const n = setup.total, count = setup.teamCount;
    const sizes = [0, 0, 0, 0];
    for (let i = 0; i < count; i++) sizes[i] = Math.floor(n / count) + (i < n % count ? 1 : 0);
    setup.teamSizes = sizes;
  }
  function renderTeamSizes() {
    distribution.innerHTML = '';
    for (let i = 0; i < setup.teamCount; i++) {
      const row = document.createElement('label');
      row.className = 'team-size-row';
      row.innerHTML = '<span style="color:' + TEAM_INFO[i].css + '">' + TEAM_INFO[i].name + '</span><select data-team-size="' + i + '">' +
        Array.from({length: setup.total + 1}, (_, n) => '<option value="' + n + '"' + (n === setup.teamSizes[i] ? ' selected' : '') + '>' + n + '</option>').join('') +
        '</select>';
      distribution.appendChild(row);
    }
  }
  function validateTeams() {
    const sum = setup.teamSizes.slice(0, setup.teamCount).reduce((a, b) => a + b, 0);
    const valid = sum === setup.total && setup.teamSizes[0] >= 1 && setup.teamSizes.slice(0, setup.teamCount).every(n => n >= 1);
    $('team-validation').textContent = valid
      ? 'Distribución correcta: ' + sum + ' de ' + setup.total + ' personajes. Tú formas parte de OMEGA.'
      : 'La suma debe ser ' + setup.total + '. Cada equipo debe tener al menos 1 miembro y OMEGA debe incluirte.';
    $('team-validation').style.color = valid ? '#65e58a' : '#ff8a8a';
    $('btn-start').disabled = setup.teams && !valid;
    $('btn-start').style.opacity = setup.teams && !valid ? '0.45' : '1';
    return valid;
  }
  const markSel = () => {
    document.querySelectorAll('#opt-total .opt').forEach(b => b.classList.toggle('sel', +b.dataset.total === setup.total));
    document.querySelectorAll('#opt-mode .opt').forEach(b => b.classList.toggle('sel', (b.dataset.teams === '1') === setup.teams));
    document.querySelectorAll('#opt-team-count .opt').forEach(b => { b.classList.toggle('sel', +b.dataset.teamCount === setup.teamCount); b.disabled = +b.dataset.teamCount > setup.total; });
    teamConfig.hidden = !setup.teams;
    $('mode-desc').textContent = setup.teams
      ? 'Elige 2, 3 o 4 equipos y asigna manualmente sus miembros. El jugador humano siempre pertenece a OMEGA. El fuego amigo no suma kills.'
      : 'Todos contra todos: cada jugador va por su cuenta y gana quien consiga más kills.';
    renderTeamSizes();
    validateTeams();
  };
  document.querySelectorAll('#opt-total .opt').forEach(b => b.addEventListener('click', () => {
    setup.total = +b.dataset.total; setup.teamCount = Math.min(setup.teamCount, setup.total); normalizeTeamSizes(); markSel(); applyPreview();
  }));
  document.querySelectorAll('#opt-mode .opt').forEach(b => b.addEventListener('click', () => {
    setup.teams = b.dataset.teams === '1'; markSel(); applyPreview();
  }));
  document.querySelectorAll('#opt-team-count .opt').forEach(b => b.addEventListener('click', () => {
    setup.teamCount = +b.dataset.teamCount; normalizeTeamSizes(); markSel(); applyPreview();
  }));
  distribution.addEventListener('change', e => {
    const t = e.target.dataset.teamSize;
    if (t === undefined) return;
    setup.teamSizes[+t] = +e.target.value;
    validateTeams(); applyPreview();
  });
  normalizeTeamSizes();
  markSel();
  $('btn-title-play').addEventListener('click', () => { Snd.init(); goSetup(); });
  $('map-select').value=selectedMap;
  $('map-select').addEventListener('change', e => { loadMap(e.target.value); applyPreview(); });
  $('btn-back').addEventListener('click', goTitle);
  $('btn-start').addEventListener('click', () => { if (!setup.teams || validateTeams()) startMatch(); });
  $('btn-resume').addEventListener('click', () => { Snd.init(); requestLock(); });
  $('btn-quit').addEventListener('click', goTitle);
  $('btn-again').addEventListener('click', startMatch);
  $('btn-menu').addEventListener('click', goTitle);
}
wireUI();

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    if (state === 'paused') state = 'playing';
    showScreen(null);
  } else {
    mouse.left = mouse.right = false;
    for (const k in keys) keys[k] = false;
    if (state === 'playing') { state = 'paused'; showScreen('pause'); }
  }
});
document.addEventListener('pointerlockerror', () => { /* el usuario puede volver a hacer clic */ });

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing' || document.pointerLockElement !== canvas || !P.alive) return;
  P.yaw -= e.movementX * CFG.sens;
  P.pitch = pitchClamp(P.pitch - e.movementY * CFG.sens);
});
document.addEventListener('mousedown', (e) => {
  if (state !== 'playing' || document.pointerLockElement !== canvas || !P.alive) return;
  if (e.button === 0) mouse.left = true;
  if (e.button === 2) mouse.right = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.left = false;
  if (e.button === 2) mouse.right = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].indexOf(e.code) >= 0) e.preventDefault();
  if (state !== 'playing') return;
  keys[e.code] = true;
  if (e.code === 'KeyF' && !e.repeat) pendingKnife = true;
  if (e.code === 'KeyR' && !e.repeat) {
    fpMode = !fpMode;
    if (!fpMode) P.pitch = pitchClamp(P.pitch);
    cam.init = false;
    showMsg(fpMode ? 'PRIMERA PERSONA' : 'TERCERA PERSONA', 0.8);
  }
  if (e.code === 'KeyQ' && !e.repeat && mouse.right) {
    // Apuntando: Q cambia el hombro de la cámara (para asomarse a un lado de la cobertura)
    shoulderSide = -shoulderSide;
    showMsg(shoulderSide > 0 ? 'HOMBRO DERECHO' : 'HOMBRO IZQUIERDO', 0.7);
  }
});
document.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.left = mouse.right = false; });

/* -------------------------------------------------------------- BUCLE */
function simulate(dt) {
  match.timeLeft -= dt;
  const sec = Math.ceil(match.timeLeft);
  if (sec !== lastSec) { lastSec = sec; if (sec <= 5 && sec > 0) Snd.play('tick'); }
  if (P.alive) updatePlayer(dt);
  else {
    P.ch.animate(dt, DEADA);
    P.respawnT -= dt;
    if (P.respawnT <= 0) respawnPlayer();
  }
  for (let i = 0; i < enemies.length; i++) if (enemies[i].active) enemies[i].update(dt);
  separate();
  updateBullets(dt);
  if (match.timeLeft <= 0) { match.timeLeft = 0; endMatch(); }
}

function update(dt) {
  time += dt; navBudget = 4;
  if (state === 'playing') {
    simulate(dt);
  } else if (state === 'ended') {
    // Acción congelada: los personajes quedan en su sitio
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i]; if (!f.active) continue;
      f.ch.animate(dt, f.alive ? IDLE : DEADA);
    }
    endDelay -= dt;
    if (endDelay <= 0 && !endShown) {
      endShown = true; showScreen('end'); el.hud.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    }
  } else if (state === 'title' || state === 'setup') {
    // Vista previa: los personajes giran lentamente
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i]; if (!f.active) continue;
      f.ch.animate(dt, IDLE);
      if (f === P) { P.cy += dt * 0.3; P.ch.root.rotation.y = P.cy; }
      else { f.yaw += dt * 0.3; f.sync(); }
    }
  }
  if(state==='playing')updateAmmoDrops(dt);
  if (muzzleLight.intensity > 0) muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 40);
  updateParticles(dt);
  if (isFP() && state === 'playing') {
    VM.update(dt, {
      speed: P.onGround ? Math.hypot(P.vx, P.vz) : 0, aim: P.aim, kick: P.ch.kick, flashOn: P.ch.muzzleT > 0,
      stab: P.stabT >= 0 ? P.stabT / 0.32 : -1, reload:P.reloadT>0?1-P.reloadT/RELOAD_TIME:-1, run: !!keys.KeyC
    });
  }
  updateCamera(dt);
  if (state === 'playing' || state === 'ended') updateHudFrame(dt);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  if (state !== 'paused') update(dt);
  renderer.render(scene, camera);
}
applyPreview();
showScreen('title');
requestAnimationFrame(frame);

// Acceso para depuración
window.__CS = {
  loadMap: loadMap, MAPS: MAPS, colliders: colliders, HOMES: HOMES, surfaceH: surfaceH,
  colliders: colliders, rayWorld: rayWorld,
  findPath: findPath, chooseCover: chooseCover, COVER: COVER, NAV: NAV, coverQuality: coverQuality, findPeek: findPeek, WP: WP,
  update: update, P: P, enemies: enemies, fighters: fighters, match: match, setup: setup, startMatch: startMatch,
  getState: () => state, keys: keys, mouse: mouse, damagePlayer: damagePlayer, goSetup: goSetup, goTitle: goTitle
};

})();
