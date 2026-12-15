import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildWorld } from './world.js';
import { makeSat } from './sat.js';
import { applyTod, TOD } from './tod.js';
import { ROUTES, S as METRES } from './geo.js';
import { createCarMesh, Vehicle, CAR_COLORS } from './car.js';
import { Traffic } from './traffic.js';
import { Particles, Skids } from './fx.js';
import { Sound } from './audio.js';
import { Net, newCode } from './net.js';
import { makeNav } from './nav.js';

const $ = (id) => document.getElementById(id);
const store = { get: (k, d) => localStorage.getItem('mmr_' + k) ?? d, set: (k, v) => localStorage.setItem('mmr_' + k, v) };
const QUAL = {
  high: { pr: 2, shadows: true, shadowSize: 2048, bloom: 0.5, msaa: 4, buildings: 11000, traffic: 90, sat: 420 },
  balanced: { pr: 1.5, shadows: true, shadowSize: 1024, bloom: 0.42, msaa: 2, buildings: 7500, traffic: 60, sat: 280 },
  low: { pr: 1, shadows: false, shadowSize: 512, bloom: 0.3, msaa: 0, buildings: 4500, traffic: 30, sat: 0 },
};
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
const fmt = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`; };
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// ---------- menu ----------
let colorIdx = +store.get('color', 0);
$('name').value = store.get('name', '');
$('quality').value = store.get('quality', isTouch ? 'balanced' : 'high');
$('tod').value = store.get('tod', 'morning'); $('tod').onchange = () => { store.set('tod', $('tod').value); if (G) applyTod(G, $('tod').value); };
ROUTES.forEach((r) => $('route').add(new Option(r.name, r.id)));
CAR_COLORS.forEach((c, i) => { const s = document.createElement('i'); s.style.background = '#' + c.toString(16).padStart(6, '0'); s.style.color = s.style.background; if (i === colorIdx) s.className = 'on'; s.onclick = () => { colorIdx = i; store.set('color', i); [...$('sw').children].forEach((e, j) => e.className = j === i ? 'on' : ''); }; $('sw').appendChild(s); });
const urlRoom = new URLSearchParams(location.search).get('room'); if (urlRoom) $('code').value = urlRoom.toUpperCase().slice(0, 5);
const setStatus = (t) => { $('status').textContent = t; };

// ---------- game state ----------
let G = null; // built lazily on first start
const sound = new Sound();
const net = new Net(onNetMsg, onNetClose);
const ST = { mode: 'menu', route: ROUTES[0], cps: [], cp: 1, state: 'roam', cdEnd: 0, t0: 0, time: 0, fin: 0, room: null, last: 0, area: '', areaT: 0, shake: 0, cam: 0, lastSend: 0 };
const players = new Map(); // remote id -> player
const roster = new Map(); // id -> {name,color} (host authority)
const keys = new Set();
const NAV = { from: null, to: null, route: null, idx: 0, remain: 0, name: '', pick: 'to', cum: [], t: 0 };
const touch = { l: 0, r: 0, g: 0, b: 0, n: 0, d: 0 };

async function boot() {
  const q = QUAL[$('quality').value]; store.set('quality', $('quality').value);
  const canvas = $('gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.pr)); renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = q.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb4c6d8, 0.0006);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 1.5, 7000);
  const hemi = new THREE.HemisphereLight(0xbcd4ff, 0x77746a, 0.9); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xa9b8ff, 1.1); moon.castShadow = q.shadows; moon.shadow.mapSize.set(q.shadowSize, q.shadowSize);
  const sc = moon.shadow.camera; sc.left = sc.bottom = -140; sc.right = sc.top = 140; sc.near = 10; sc.far = 600; moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.6;
  scene.add(moon, moon.target);
  const world = buildWorld(scene, { maxBuildings: q.buildings });
  const sat = makeSat(scene, world, q.sat);
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: q.msaa });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), q.bloom, 0.5, 1.0); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const veh = new Vehicle(), car = createCarMesh(colorIdx, true); scene.add(car.root);
  const traffic = new Traffic(scene, world, q.traffic);
  const smoke = new Particles(scene, 500, false), glow = new Particles(scene, 700, true), skids = new Skids(scene);
  const beams = [0, 1].map((i) => makeBeam(scene, i));
  const map = buildMap(world);
  const route = makeNav(world);
  const chev = new THREE.InstancedMesh(new THREE.ShapeGeometry(new THREE.Shape([[0, 3], [3.2, -2.4], [0, -0.6], [-3.2, -2.4]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 3.2), toneMapped: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }), 36);
  chev.frustumCulled = false; chev.count = 0; scene.add(chev);
  G = { hemi, sunDir: new THREE.Vector3(), route, chev, renderer, scene, camera, composer, bloom, moon, world, veh, car, traffic, sat, smoke, glow, skids, beams, map, q, fov: 62, camAng: 0, camPos: new THREE.Vector3(), mm: $('mini').getContext('2d') };
  applyTod(G, $('tod').value);
  addEventListener('resize', onResize); onResize();
  requestAnimationFrame(loop);
}

function onResize() {
  if (!G) return; const { renderer, composer, camera, bloom } = G;
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); bloom.resolution.set(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  const u = innerHeight * renderer.getPixelRatio() * 0.55; G.smoke.mat.uniforms.uScale.value = G.glow.mat.uniforms.uScale.value = u;
}

function makeBeam(scene, i) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 128, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
  const tex = new THREE.CanvasTexture(c), col = i ? new THREE.Color(2.4, 0.5, 2) : new THREE.Color(0.4, 1.7, 2.6);
  const grp = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 360, 20, 1, true).translate(0, 180, 0), new THREE.MeshBasicMaterial({ map: tex, color: col, transparent: true, opacity: i ? 0.35 : 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(15, 0.7, 8, 44).rotateX(Math.PI / 2).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
  grp.add(beam, ring); grp.visible = false; scene.add(grp); return grp;
}

function buildMap(world) {
  const sc = 0.2, b = world.bounds, W = Math.ceil((b.maxX - b.minX) * sc), H = Math.ceil((b.maxZ - b.minZ) * sc);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#0b1a2e'; g.fillRect(0, 0, W, H);
  const tx = (x) => (x - b.minX) * sc, tz = (z) => (z - b.minZ) * sc;
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([x, z], i) => i ? g.lineTo(tx(x), tz(z)) : g.moveTo(tx(x), tz(z))); g.closePath(); g.fillStyle = fill; g.fill(); };
  poly(world.landXZ, '#1c2735'); world.islandsXZ.forEach((p) => poly(p, '#1c2735')); world.lakesXZ.forEach((p) => poly(p, '#0b1a2e'));
  g.lineCap = g.lineJoin = 'round';
  const draw = (f, col, w) => { g.strokeStyle = col; g.lineWidth = w; for (const r of world.roads) { if (!f(r)) continue; g.beginPath(); r.pts.forEach((p, i) => i ? g.lineTo(tx(p.x), tz(p.z)) : g.moveTo(tx(p.x), tz(p.z))); g.stroke(); } };
  draw((r) => r.type === 'local', '#3b4a63', 1.1); draw((r) => r.type === 'main', '#8196bb', 2.2); draw((r) => r.type === 'hwy', '#ffb347', 3); draw((r) => r.type === 'bridge', '#2dd4ff', 3.2);
  g.font = '600 12px "Google Sans"'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.8)'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 3;
  for (const p of world.places) if (p.tier >= 2 || p.tier === 0) { g.strokeText(p.name, tx(p.x), tz(p.z) - 6); g.fillText(p.name, tx(p.x), tz(p.z) - 6); }
  return { c, sc, b };
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (ST.mode !== 'play') return;
  if (e.code === 'KeyT') { const k = Object.keys(TOD), n = k[(k.indexOf($('tod').value) + 1) % k.length]; $('tod').value = n; $('tod').onchange(); toast('View: ' + $('tod').selectedOptions[0].text); } if (e.code === 'KeyR') respawn(); if (e.code === 'KeyM') $('bigmapwrap').classList.toggle('hidden'); if (e.code === 'KeyC') ST.cam = (ST.cam + 1) % 3;
  if (e.code === 'KeyV') toast(sound.toggle() ? 'Sound off' : 'Sound on'); if (e.code === 'Escape') openMenu();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
[['tl', 'l'], ['tr', 'r'], ['tg', 'g'], ['tb', 'b'], ['tn', 'n'], ['td', 'd']].forEach(([id, k]) => {
  const el = $(id), on = (v) => (e) => { e.preventDefault(); touch[k] = v; el.classList.toggle('on', !!v); };
  el.addEventListener('pointerdown', on(1)); ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => el.addEventListener(n, on(0)));
});
$('mapclose').onclick = () => $('bigmapwrap').classList.add('hidden');
$('pickfrom').onclick = () => { NAV.pick = 'from'; $('pickfrom').style.outline = '2px solid #2dd4ff'; $('pickto').style.outline = ''; };
$('pickto').onclick = () => { NAV.pick = 'to'; $('pickto').style.outline = '2px solid #2dd4ff'; $('pickfrom').style.outline = ''; };
$('pickcar').onclick = () => { NAV.from = null; planRoute(); };
$('clearroute').onclick = () => { NAV.from = NAV.to = NAV.route = null; };
$('bigmap').onclick = (e) => {
  const c = e.currentTarget, r = c.getBoundingClientRect(), { map } = G;
  const x = (e.clientX - r.left) * c.width / r.width / map.sc + map.b.minX, z = (e.clientY - r.top) * c.height / r.height / map.sc + map.b.minZ;
  if (NAV.pick === 'from') NAV.from = { x, z }; else NAV.to = { x, z };
  planRoute();
};
function nearestName(x, z) { let b = null, bd = 1e9; for (const p of G.world.places) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; b = p; } } return b.name; }
function planRoute() {
  if (!NAV.to) return; const { veh } = G, a = NAV.from || { x: veh.x, z: veh.z };
  const r = G.route(a.x, a.z, NAV.to.x, NAV.to.z); NAV.t = performance.now();
  if (!r) { NAV.route = null; return toast('No road route found'); }
  NAV.route = r; NAV.idx = 0; NAV.name = nearestName(NAV.to.x, NAV.to.z); NAV.cum = [0]; for (let i = 1; i < r.length; i++) NAV.cum.push(NAV.cum[i - 1] + Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z));
}
function navTick() {
  if (ST.state === 'race' && ST.cps[ST.cp]) { const c = ST.cps[ST.cp]; if (!NAV.to || NAV.race !== ST.cp) { NAV.race = ST.cp; NAV.to = { x: c.x, z: c.z }; NAV.from = null; planRoute(); } }
  const r = NAV.route; if (!r) return; const { veh } = G;
  for (let i = 0; i < 40 && NAV.idx < r.length - 1 && Math.hypot(r[NAV.idx + 1].x - veh.x, r[NAV.idx + 1].z - veh.z) < Math.hypot(r[NAV.idx].x - veh.x, r[NAV.idx].z - veh.z); i++) NAV.idx++;
  NAV.remain = NAV.cum[r.length - 1] - NAV.cum[NAV.idx];
  if (NAV.remain < 45 && ST.state !== 'race') { toast('You have arrived: ' + NAV.name, 2600); NAV.from = NAV.to = NAV.route = null; }
  else if (Math.hypot(r[NAV.idx].x - veh.x, r[NAV.idx].z - veh.z) > 80 && performance.now() - NAV.t > 2500) planRoute(); // off route: reroute
}
function readInput() {
  const k = (...c) => c.some((x) => keys.has(x));
  const steer = (k('KeyD', 'ArrowRight') || touch.r ? 1 : 0) - (k('KeyA', 'ArrowLeft') || touch.l ? 1 : 0);
  return { throttle: k('KeyW', 'ArrowUp') || touch.g ? 1 : 0, brake: k('KeyS', 'ArrowDown') || touch.b ? 1 : 0, steer, handbrake: k('Space') || !!touch.d, nitro: k('ShiftLeft', 'ShiftRight') || !!touch.n };
}

// ---------- ui helpers ----------
let toastT = 0;
function toast(t, ms = 1800) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('show'), ms); }
function openMenu() { $('menu').classList.remove('hidden'); $('hud').classList.add('hidden'); $('touch').classList.add('hidden'); $('pausebtn').classList.add('hidden'); ST.mode = 'menu'; if (G) $('resume')?.classList.remove('hidden'); }
function enterGame() {
  ST.mode = 'play'; $('menu').classList.add('hidden'); $('hud').classList.remove('hidden'); $('pausebtn').classList.remove('hidden'); $('touch').classList.toggle('hidden', !isTouch);
  $('hint').classList.toggle('hidden', isTouch); sound.start();
}
$('pausebtn').onclick = openMenu;
{ const b = document.createElement('button'); b.id = 'resume'; b.className = 'alt hidden'; b.textContent = 'Resume driving'; b.style.cssText = 'width:100%;margin-top:10px'; b.onclick = enterGame; $('status').before(b); }

// ---------- race logic ----------
function setRoute(id) { ST.route = ROUTES.find((r) => r.id === id) || ROUTES[0]; ST.cps = ST.route.stops.length ? G.world.routeCheckpoints(ST.route) : []; ST.cp = 1; ST.state = 'roam'; $('route').value = ST.route.id; }
function spawnAt(slot = 0, count = 1) {
  const { veh, world } = G;
  if (ST.cps.length) {
    const a = ST.cps[0], b = ST.cps[1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    const sgn = Math.sign(a.tx * dx + a.tz * dz) || 1, fx = a.tx * sgn, fz = a.tz * sgn;
    const row = Math.floor(slot / 2), side = slot % 2 ? 1 : -1;
    veh.place(a.x - fx * (row * 10 + 3) + fz * side * 4, a.z - fz * (row * 10 + 3) - fx * side * 4, Math.atan2(fx, fz));
  } else {
    const p = world.places.find((q) => q.name === 'Marine Drive'), nr = world.nearestRoad(p.x, p.z);
    veh.place(nr.x + nr.tz * (slot % 2 ? 4 : -4) - nr.tx * slot * 6, nr.z - nr.tx * (slot % 2 ? 4 : -4) - nr.tz * slot * 6, Math.atan2(nr.tx, nr.tz));
  }
  if (world.collide(veh.x, veh.z, 3)) { const n = world.nearestRoad(veh.x, veh.z, 60); if (n) veh.place(n.x, n.z, veh.th); } // never spawn inside a building
  veh.nitro = 1;
}
function startRace(order, cd = 4) {
  if (!ST.cps.length) return; const slot = Math.max(0, order.indexOf(net.id || 'me'));
  spawnAt(slot); ST.cp = 1; ST.fin = 0; ST.state = 'countdown'; ST.cdEnd = performance.now() / 1000 + cd; $('results').classList.add('hidden');
  for (const p of players.values()) { p.f = 0; p.p = 0; }
}
function progress() {
  if (!ST.cps.length) return 0; if (ST.cp >= ST.cps.length) return ST.cps.length;
  const a = ST.cps[ST.cp - 1], b = ST.cps[ST.cp], { veh } = G;
  return ST.cp + Math.max(0, 1 - Math.hypot(b.x - veh.x, b.z - veh.z) / (Math.hypot(b.x - a.x, b.z - a.z) || 1));
}
function respawn() { const { veh } = G; veh.place(veh.safe.x, veh.safe.z, veh.safe.th); veh.nitro = Math.max(veh.nitro, 0.3); toast('Back on the road'); }
function finishRace() {
  ST.state = 'done'; ST.fin = ST.time; sound.beep(1320, 0.5, 'triangle'); toast('Finished! ' + fmt(ST.fin), 3000);
  if (net.active) net.send({ t: 's', r: 1, ...stateMsg() }); setTimeout(showResults, 1200);
}
function allEntries() {
  const me = { id: net.id || 'me', name: $('name').value || 'You', f: ST.fin, p: progress(), me: true };
  return [me, ...[...players.values()].map((p) => ({ id: p.id, name: p.name, f: p.f, p: p.p }))].sort((a, b) => (a.f && b.f ? a.f - b.f : a.f ? -1 : b.f ? 1 : b.p - a.p));
}
function showResults() {
  $('resl').innerHTML = allEntries().map((e) => `<li${e.me ? ' style="color:#2dd4ff"' : ''}>${e.name}: ${e.f ? fmt(e.f) : 'still racing'}</li>`).join('');
  $('again').style.display = !net.active || net.isHost ? '' : 'none'; $('results').classList.remove('hidden');
}
$('resclose').onclick = () => $('results').classList.add('hidden');
$('again').onclick = () => { $('results').classList.add('hidden'); hostStart(); };
function hostStart() {
  if (!ST.cps.length) return toast('Pick a race first');
  const order = net.active ? [...roster.keys()] : ['me'];
  if (net.active) net.send({ t: 'go', route: ST.route.id, order, cd: 4 });
  startRace(order, 4);
}

// ---------- multiplayer ----------
const stateMsg = () => { const v = G.veh; return { x: +v.x.toFixed(1), z: +v.z.toFixed(1), th: +v.th.toFixed(3), v: Math.round(v.kmh), n: v.nitroOn ? 1 : 0, p: +progress().toFixed(3), f: ST.fin, c: colorIdx, nm: $('name').value || 'Driver' }; };
function broadcastRoster() { net.send({ t: 'roster', route: ST.route.id, players: [...roster].map(([id, v]) => ({ id, ...v })) }); renderRoom(); }
function getPlayer(id, nm, c) {
  let p = players.get(id);
  if (!p) { const car = createCarMesh(c ?? 0); G.scene.add(car.root); const tag = document.createElement('div'); tag.className = 'tag'; $('tags').appendChild(tag); p = { id, name: nm || 'Driver', color: c ?? 0, car, tag, x: 0, z: 0, th: 0, tx: 0, tz: 0, tth: 0, kmh: 0, n: 0, p: 0, f: 0, init: false }; players.set(id, p); }
  return p;
}
function dropPlayer(id) { const p = players.get(id); if (!p) return; G.scene.remove(p.car.root); p.tag.remove(); players.delete(id); roster.delete(id); }
function onNetMsg(m) {
  if (!G) return;
  if (m.t === 'hi' && net.isHost) { roster.set(m.from, { name: m.name, color: m.color }); getPlayer(m.from, m.name, m.color); broadcastRoster(); toast(m.name + ' joined'); }
  else if (m.t === 'roster') {
    if (!net.isHost) { roster.clear(); m.players.forEach((p) => { roster.set(p.id, { name: p.name, color: p.color }); if (p.id !== net.id) { const q = getPlayer(p.id, p.name, p.color); q.name = p.name; } }); for (const id of [...players.keys()]) if (!roster.has(id)) dropPlayer(id); if (m.route !== ST.route.id && ST.state !== 'race') setRoute(m.route); }
    renderRoom();
  } else if (m.t === 'go') { setRoute(m.route); startRace(m.order, m.cd); enterGame(); }
  else if (m.t === 's') {
    const p = getPlayer(m.from, m.nm, m.c); p.name = m.nm || p.name; p.tx = m.x; p.tz = m.z; p.tth = m.th; p.kmh = m.v; p.n = m.n; p.p = m.p; p.f = m.f;
    if (!p.init) { p.x = m.x; p.z = m.z; p.th = m.th; p.init = true; }
    if (p.color !== m.c) { p.color = m.c; p.car.setColor(m.c); }
  }
}
function onNetClose(id) {
  if (!G) return;
  if (net.isHost) { toast((players.get(id)?.name || 'A player') + ' left'); dropPlayer(id); broadcastRoster(); }
  else { toast('Host left the room'); leaveRoom(); }
}
function leaveRoom() { net.leave(); for (const id of [...players.keys()]) dropPlayer(id); roster.clear(); ST.room = null; $('room').classList.add('hidden'); }
function renderRoom() {
  const el = $('room'); if (!net.active) { el.classList.add('hidden'); return; } el.classList.remove('hidden');
  const list = allEntries(); const racing = ST.state === 'race' || ST.state === 'done';
  el.innerHTML = `<h4>Online room</h4><div class="code">${ST.room}</div><ol>${list.map((e) => `<li class="${e.me ? 'me' : ''}">${e.name}${e.f ? ' · ' + fmt(e.f) : racing ? ' · checkpoint ' + Math.max(0, Math.floor(e.p) - 1) : ''}</li>`).join('')}</ol>` +
    `<button id="copy" class="alt">Copy invite link</button><button id="leave" class="alt">Leave room</button>` +
    (net.isHost ? `<div style="margin-top:6px"><select id="rr">${ROUTES.map((r) => `<option value="${r.id}"${r.id === ST.route.id ? ' selected' : ''}>${r.name}</option>`).join('')}</select><button id="start" style="margin-top:6px;width:100%">Start race</button></div>` : `<div style="margin-top:6px;color:#bdb0dd">Race: ${ST.route.name}. The host starts the race.</div>`);
  $('copy').onclick = () => { navigator.clipboard?.writeText(`${location.origin}/?room=${ST.room}`); toast('Invite link copied'); };
  $('leave').onclick = () => { leaveRoom(); toast('Left the room'); };
  if (net.isHost) { $('rr').onchange = (e) => { setRoute(e.target.value); broadcastRoster(); }; $('start').onclick = hostStart; }
}
let roomSig = '';

// ---------- start buttons ----------
async function begin(kind) {
  const name = $('name').value.trim() || 'Driver'; store.set('name', name);
  if (kind !== 'solo' && net.active) leaveRoom();
  $('loading').classList.remove('hidden'); await new Promise((r) => setTimeout(r, 60));
  try {
    if (!G) await boot();
    setRoute($('route').value);
    if (kind === 'solo') { leaveRoom(); spawnAt(); if (ST.cps.length) startRace(['me'], 3); }
    else if (kind === 'host') {
      const code = newCode(); await net.host(code); ST.room = code; roster.clear(); roster.set(net.id, { name, color: colorIdx }); spawnAt(); renderRoom();
      toast('Room ' + code + ' is live. Share the invite link.', 4000);
    } else {
      const code = $('code').value.trim().toUpperCase(); if (code.length !== 5) throw new Error('Enter the 5 character room code.');
      await net.join(code); ST.room = code; net.send({ t: 'hi', name, color: colorIdx }); spawnAt(); toast('Joined room ' + code, 3000);
    }
    enterGame(); G.car.setColor(colorIdx);
  } catch (e) { leaveRoom(); setStatus(e.type === 'unavailable-id' ? 'That room code is taken, try again.' : e.type === 'peer-unavailable' ? 'Room not found. Check the code.' : (e.message || 'Could not connect.')); }
  $('loading').classList.add('hidden');
}
$('solo').onclick = () => begin('solo'); $('host').onclick = () => begin('host'); $('join').onclick = () => begin('join');

// ---------- main loop ----------
const tmp = new THREE.Vector3();
function loop(now) {
  requestAnimationFrame(loop);
  const t = now / 1000, dt = Math.min(0.05, t - (ST.last || t)); ST.last = t; if (!G || dt <= 0) return;
  const { veh, world, car, camera, scene } = G;
  const frozen = ST.state === 'countdown';
  // simulation
  if (ST.mode === 'play' || net.active) {
    const inp = ST.mode === 'play' ? readInput() : { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    for (let i = 0; i < 2; i++) veh.update(dt / 2, inp, world, frozen);
    if (veh.drowned > 0.9) { respawn(); sound.beep(200, 0.3, 'sawtooth'); }
    if (veh.impact > 6) { G.shake = Math.max(G.shake || 0, Math.min(1, veh.impact / 40)); sound.crash(veh.impact); for (let i = 0; i < 8; i++) G.glow.emit(veh.x, 1, veh.z, (Math.random() - 0.5) * 30, 6 + Math.random() * 8, (Math.random() - 0.5) * 30, 0.5, 0.8, 0.1, 3, 2, 0.8); }
  }
  G.traffic.update(dt);
  for (const c of G.traffic.cars) { // bump into traffic
    const dx = veh.x - c.x, dz = veh.z - c.z, d = Math.hypot(dx, dz), r = 2.2 + c.r;
    if (d < r) { const nx = dx / d, nz = dz / d, rel = veh.vx * nx + veh.vz * nz; veh.x += nx * (r - d); veh.z += nz * (r - d); if (rel < 3) { veh.vx -= nx * rel * 1.2; veh.vz -= nz * rel * 1.2; veh.vx *= 0.93; veh.vz *= 0.93; c.speed *= 0.3; G.shake = Math.max(G.shake || 0, Math.min(1, -rel / 40 + 0.2)); sound.crash(-rel); for (let i = 0; i < 6; i++) G.glow.emit(veh.x, 1, veh.z, (Math.random() - 0.5) * 20, 5 + Math.random() * 6, (Math.random() - 0.5) * 20, 0.4, 0.7, 0.1, 3, 2, 0.8); } }
  }
  // race state
  const now2 = performance.now() / 1000;
  if (ST.state === 'countdown') { const left = ST.cdEnd - now2; $('count').textContent = left > 0 ? Math.ceil(left) : 'GO'; if (left <= 0) { ST.state = 'race'; ST.t0 = now2; sound.beep(1100, 0.4, 'square'); setTimeout(() => $('count').textContent = '', 700); } else if (Math.ceil(left) !== ST.lastCd) { ST.lastCd = Math.ceil(left); sound.beep(520, 0.15, 'square'); } }
  if (ST.state === 'race') {
    ST.time = now2 - ST.t0; const cp = ST.cps[ST.cp];
    if (cp && Math.hypot(cp.x - veh.x, cp.z - veh.z) < 46) { ST.cp++; sound.beep(980, 0.2, 'triangle'); if (ST.cp >= ST.cps.length) finishRace(); else toast(`${cp.name}: checkpoint ${ST.cp - 1} of ${ST.cps.length - 1}`); }
  }
  // network send
  if (net.active && t - ST.lastSend > 0.066) { ST.lastSend = t; net.send({ t: 's', r: 1, ...stateMsg() }); const sig = allEntries().map((e) => e.name + (e.f || Math.floor(e.p))).join('|'); if (sig !== roomSig) { roomSig = sig; renderRoom(); } }
  for (const p of players.values()) { const k = 1 - Math.exp(-12 * dt); p.x += (p.tx - p.x) * k; p.z += (p.tz - p.z) * k; p.th += angDiff(p.tth, p.th) * k; }
  updateVisuals(dt, t);
  G.composer.render();
}

function updateVisuals(dt, t) {
  const { veh, car, camera, world, moon } = G, sp = veh.kmh;
  car.root.position.set(veh.x, 0, veh.z); car.root.rotation.y = veh.th;
  const spin = veh.vf * dt / 0.42; car.wheels.forEach((w, i) => { w.children.forEach((c) => c.rotation.x += spin); if (i < 2) w.rotation.y = -veh.steerS * 0.45; });
  car.tail.color.setRGB(veh.brakeLit ? 5 : 1.6, 0.05, 0.05); car.flames.visible = veh.nitroOn; if (veh.nitroOn) car.flames.scale.setScalar(0.7 + Math.random() * 0.5);
  car.root.rotation.z = -veh.steerS * Math.min(1, Math.abs(veh.vf) / 80) * 0.05; car.root.rotation.order = 'YXZ';
  // other drivers
  const W = innerWidth, H = innerHeight;
  for (const p of players.values()) {
    p.car.root.position.set(p.x, 0, p.z); p.car.root.rotation.y = p.th; p.car.flames.visible = !!p.n; p.car.wheels.forEach((w) => w.children.forEach((c) => c.rotation.x += p.kmh / 3.2 * dt / 0.42));
    tmp.set(p.x, 3.5, p.z).project(G.camera); const vis = tmp.z < 1 && tmp.z > -1 && Math.hypot(p.x - veh.x, p.z - veh.z) < 500; p.tag.style.display = vis ? '' : 'none';
    if (vis) { p.tag.style.left = (tmp.x * 0.5 + 0.5) * W + 'px'; p.tag.style.top = (-tmp.y * 0.5 + 0.5) * H + 'px'; p.tag.textContent = p.name; p.tag.style.color = '#' + CAR_COLORS[p.color % 8].toString(16).padStart(6, '0'); }
  }
  // camera
  const f = [[9 + sp * 0.012, 3.6], [16 + sp * 0.02, 7.5], [-0.4, 1.3]][ST.cam];
  const vAng = Math.hypot(veh.vx, veh.vz) > 10 ? Math.atan2(veh.vx, veh.vz) : veh.th;
  G.camAng += angDiff(veh.th + angDiff(vAng, veh.th) * 0.35, G.camAng) * (1 - Math.exp(-(ST.cam === 2 ? 30 : 7) * dt));
  const ca = G.camAng, sx = Math.sin(ca), sz = Math.cos(ca);
  const target = tmp.set(veh.x - sx * f[0], f[1], veh.z - sz * f[0]);
  if (ST.cam === 2) camera.position.copy(target); else camera.position.lerp(target, 1 - Math.exp(-9 * dt));
  G.shake = Math.max(0, (G.shake || 0) - dt * 2.5); const sh = G.shake * 0.8 + (veh.nitroOn ? 0.12 : 0);
  camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh * 0.6;
  camera.lookAt(veh.x + sx * 8, ST.cam === 2 ? 1.2 : 1.6, veh.z + sz * 8);
  const fovT = 60 + Math.min(sp, 340) / 340 * 20 + (veh.nitroOn ? 12 : 0); G.fov += (fovT - G.fov) * Math.min(1, 4 * dt); camera.fov = G.fov; camera.updateProjectionMatrix();
  world.sky.position.copy(camera.position); world.water.position.x = veh.x; world.water.position.z = veh.z; world.waterNormal.offset.set(t * 0.004, t * 0.006);
  moon.position.set(veh.x + G.sunDir.x * 200, Math.max(G.sunDir.y, 0.12) * 200, veh.z + G.sunDir.z * 200); moon.target.position.set(veh.x, 0, veh.z);
  // effects
  const fx = Math.sin(veh.th), fz = Math.cos(veh.th), lx = Math.cos(veh.th), lz = -Math.sin(veh.th);
  const skidding = (veh.drift > 6 && Math.abs(veh.vf) > 12) || (veh.brakeLit && Math.abs(veh.vf) > 30);
  if (skidding) for (const s of [-1, 1]) {
    const x = veh.x - fx * 1.5 + lx * 0.95 * s, z = veh.z - fz * 1.5 + lz * 0.95 * s;
    G.skids.add(x, z, Math.atan2(veh.vx, veh.vz)); if (Math.random() < 0.7) G.smoke.emit(x, 0.3, z, (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3, 1.1, 1.2, 5, 0.75, 0.75, 0.8, 0.35);
  }
  if (veh.nitroOn) for (const s of [-1, 1]) G.glow.emit(veh.x - fx * 3 + lx * 0.45 * s, 0.7, veh.z - fz * 3 + lz * 0.45 * s, -fx * 20 + (Math.random() - 0.5) * 3, Math.random() * 2, -fz * 20 + (Math.random() - 0.5) * 3, 0.4, 1.6, 0.2, 0.5, 1.6, 4, 0.9);
  { const r = NAV.route, ch = G.chev; if (r) { const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0); let c = 0, acc = (t * 14) % 16, d = 0;
      for (let i = NAV.idx; i < r.length - 1 && c < 36; i++) { const a = r[i], b = r[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; d += l; while (acc < d && c < 36) { const u = 1 - (d - acc) / l; if (acc > 8) { const k = Math.max(0.5, 1 - (acc - 8) / 600); M.compose(V.set(a.x + (b.x - a.x) * u, 0.3, a.z + (b.z - a.z) * u), Q.setFromAxisAngle(Y, Math.atan2(b.x - a.x, b.z - a.z)), S.set(k, 1, k)); ch.setMatrixAt(c++, M); } acc += 16; } }
      ch.count = c; ch.instanceMatrix.needsUpdate = true; } else ch.count = 0; }
  G.smoke.update(dt); G.glow.update(dt);
  G.sat(veh.x, veh.z);
  sound.engine(veh.vf, ST.state === 'countdown' ? 0.3 : (readInput().throttle), veh.drift * (skidding ? 1 : 0.3), veh.nitroOn, Math.min(1, sp / 300));
  // hud
  hud(t);
}

let hudT = 0;
function hud(t) {
  const { veh, world } = G; if (t - hudT < 0.04) return; hudT = t;
  $('kmh').textContent = Math.round(veh.kmh); $('nitrofill').style.width = veh.nitro * 100 + '%'; $('nitrofill').classList.toggle('on', veh.nitroOn);
  $('speedlines').style.opacity = veh.nitroOn ? 0.9 : Math.min(0.5, Math.max(0, (veh.kmh - 200) / 220));
  const n = ST.cps.length, ent = allEntries(), rank = ent.findIndex((e) => e.me) + 1;
  $('rname').innerHTML = `<b>${ST.route.name}</b>`;
  $('rinfo').innerHTML = !n ? 'Drive anywhere. Explore the whole city.' : ST.state === 'roam' ? `Waiting at the start line.${net.active && !net.isHost ? ' The host starts the race.' : ''}` :
    `Checkpoint ${Math.min(ST.cp - 1, n - 1)} of ${n - 1}<br>Time ${fmt(ST.state === 'done' ? ST.fin : ST.time)}${ent.length > 1 ? `<br>Position ${rank} of ${ent.length}` : ''}`;
  navTick();
  let tgt = n ? (ST.state === 'roam' ? ST.cps[0] : ST.cp < n ? ST.cps[ST.cp] : null) : null;
  if (NAV.route) { const p = NAV.route[Math.min(NAV.idx + 10, NAV.route.length - 1)]; tgt = { x: p.x, z: p.z, name: ST.state === 'race' ? tgt?.name || NAV.name : NAV.name, d: NAV.remain }; }
  $('arrowbox').classList.toggle('hidden', !tgt);
  G.beams.forEach((b, i) => { const c = n ? (ST.state === 'roam' ? (i ? null : ST.cps[0]) : ST.cps[ST.cp + i]) : null; b.visible = !!c && ST.state !== 'done'; if (c) b.position.set(c.x, 0, c.z); });
  if (tgt) {
    const dx = tgt.x - veh.x, dz = tgt.z - veh.z, rel = Math.atan2(dx, dz) - G.camAng; $('arrow').style.transform = `rotate(${rel}rad)`;
    $('atext').textContent = `${tgt.name} · ${((tgt.d ?? Math.hypot(dx, dz)) * METRES / 1000).toFixed(1)} kilometres`;
  }
  const a = world.placeInfo(veh.x, veh.z); if (a && a !== ST.area) { ST.area = a; $('area').textContent = a; $('area').classList.add('show'); clearTimeout(ST.areaT); ST.areaT = setTimeout(() => $('area').classList.remove('show'), 2600); } else if (!a) ST.area = '';
  drawMini(); if (!$('bigmapwrap').classList.contains('hidden')) drawBig();
}

function drawMini() {
  const { mm, map, veh } = G, c = mm.canvas, W = c.width, k = W / 640 / map.sc; mm.clearRect(0, 0, W, W);
  mm.save(); mm.translate(W / 2, W / 2); mm.rotate(veh.th + Math.PI); mm.scale(k, k); mm.translate(-(veh.x - map.b.minX) * map.sc, -(veh.z - map.b.minZ) * map.sc);
  mm.drawImage(map.c, 0, 0); markers(mm, 9 / k); mm.restore();
  mm.fillStyle = '#fff'; mm.strokeStyle = '#ff2d6f'; mm.lineWidth = 3; mm.beginPath(); mm.moveTo(W / 2, W / 2 - 16); mm.lineTo(W / 2 + 11, W / 2 + 12); mm.lineTo(W / 2, W / 2 + 6); mm.lineTo(W / 2 - 11, W / 2 + 12); mm.closePath(); mm.fill(); mm.stroke();
}
function markers(g, r) {
  const { map } = G, P = (x, z) => [(x - map.b.minX) * map.sc, (z - map.b.minZ) * map.sc], n = ST.cps.length;
  if (NAV.route) { g.strokeStyle = '#2dffb0'; g.lineWidth = r / 2.2; g.lineJoin = 'round'; g.beginPath(); NAV.route.forEach((p, i) => { const [x, y] = P(p.x, p.z); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
  if (n) { const list = ST.state === 'roam' ? [ST.cps[0]] : ST.cps.slice(ST.cp, ST.cp + 2); list.forEach((c, i) => { const [x, y] = P(c.x, c.z); g.fillStyle = i ? '#ff2dd4' : '#2dd4ff'; g.strokeStyle = '#fff'; g.lineWidth = r / 5; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); g.stroke(); }); }
  for (const p of players.values()) { const [x, y] = P(p.x, p.z); g.fillStyle = '#' + CAR_COLORS[p.color % 8].toString(16).padStart(6, '0'); g.strokeStyle = '#000'; g.lineWidth = r / 6; g.beginPath(); g.arc(x, y, r * 0.8, 0, 6.3); g.fill(); g.stroke(); }
}
function drawBig() {
  const { map, veh } = G, c = $('bigmap'); if (c.width !== map.c.width) { c.width = map.c.width; c.height = map.c.height; }
  const g = c.getContext('2d'); g.drawImage(map.c, 0, 0); markers(g, 11);
  const x = (veh.x - map.b.minX) * map.sc, y = (veh.z - map.b.minZ) * map.sc; g.fillStyle = '#fff'; g.strokeStyle = '#ff2d6f'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 9, 0, 6.3); g.fill(); g.stroke();
  for (const [pt, col, txt] of [[NAV.from, '#ffd22d', 'Start'], [NAV.to, '#ff2d6f', 'Destination']]) if (pt) { const px = (pt.x - map.b.minX) * map.sc, py = (pt.z - map.b.minZ) * map.sc; g.fillStyle = col; g.strokeStyle = '#fff'; g.beginPath(); g.arc(px, py, 10, 0, 6.3); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.font = '700 14px "Google Sans"'; g.fillText(txt, px + 14, py + 5); }
}

// expose for quick debugging in the browser console
window.__mmr = { get G() { return G; }, ST, begin };
