import * as THREE from 'three';
import { P, LAND, ISLANDS, LAKES, PLACES, ROADS, ROUTES, pointInPoly, rng } from './geo.js';

const WID = { hwy: 22, main: 17, bridge: 18, local: 12 };
const CELL = 48;
const key = (cx, cz) => (cx + 1000) * 4096 + (cz + 1000);

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function buildWorld(scene, opts = {}) {
  const rnd = rng(20261215);
  const landXZ = LAND.map(([a, b]) => P(a, b));
  const islandsXZ = ISLANDS.map(p => p.map(([a, b]) => P(a, b)));
  const lakesXZ = LAKES.map(([la, lo, r]) => {
    const [cx, cz] = P(la, lo); const rr = r * 105250 / 7;
    return Array.from({ length: 28 }, (_, i) => [cx + Math.cos(i / 28 * 6.2832) * rr, cz + Math.sin(i / 28 * 6.2832) * rr * 0.8]);
  });
  const onLand = (x, z) => {
    for (const l of lakesXZ) if (pointInPoly(x, z, l)) return false;
    if (pointInPoly(x, z, landXZ)) return true;
    for (const i of islandsXZ) if (pointInPoly(x, z, i)) return true;
    return false;
  };
  const places = PLACES.map(([name, la, lo, tier]) => { const [x, z] = P(la, lo); return { name, x, z, tier, r: [220, 300, 380, 440, 470][tier] }; });

  // ---------- ground & water ----------
  const groundTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6a6860'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 80 + Math.random() * 40; g.fillStyle = `rgb(${v},${v - 2},${v - 8})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  });
  groundTex.repeat.set(1 / 60, 1 / 60);
  const landShape = new THREE.Shape(landXZ.map(([x, z]) => new THREE.Vector2(x, z)));
  for (const l of lakesXZ) landShape.holes.push(new THREE.Path(l.map(([x, z]) => new THREE.Vector2(x, z))));
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const mkLand = (shape) => { const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2); const m = new THREE.Mesh(g, groundMat); m.receiveShadow = true; scene.add(m); };
  mkLand(landShape);
  for (const isl of islandsXZ) mkLand(new THREE.Shape(isl.map(([x, z]) => new THREE.Vector2(x, z))));

  const waterNormal = canvasTex(256, 256, (g, w, h) => {
    const id = g.createImageData(w, h);
    const hgt = new Float32Array(w * h);
    for (let k = 0; k < 6; k++) { const fx = 1 + (rnd() * 4 | 0), fy = 1 + (rnd() * 4 | 0), ph = rnd() * 6.28;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) hgt[y * w + x] += Math.sin(x / w * 6.2832 * fx + y / h * 6.2832 * fy + ph) / (k + 1); }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = hgt[y * w + (x + 1) % w] - hgt[y * w + (x + w - 1) % w], dy = hgt[((y + 1) % h) * w + x] - hgt[((y + h - 1) % h) * w + x];
      const i = (y * w + x) * 4; id.data[i] = 128 + dx * 40; id.data[i + 1] = 128 + dy * 40; id.data[i + 2] = 255; id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  });
  waterNormal.colorSpace = THREE.NoColorSpace; waterNormal.repeat.set(220, 220);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x06203a, roughness: 0.1, metalness: 0.75, normalMap: waterNormal, normalScale: new THREE.Vector2(0.5, 0.5) }));
  water.position.set(3000, -0.5, -3100); scene.add(water);

  // ---------- roads ----------
  const roads = [];
  const addRoad = (name, type, xz) => {
    const curve = new THREE.CatmullRomCurve3(xz.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const L = curve.getLength();
    const pts = curve.getSpacedPoints(Math.max(3, Math.ceil(L / 6))).map(v => ({ x: v.x, z: v.z, tx: 0, tz: 0 }));
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; pts[i].tx = dx / l; pts[i].tz = dz / l;
    }
    roads.push({ name, type, w: WID[type], pts, len: L });
  };
  for (const [name, type, ll] of ROADS) addRoad(name, type, ll.map(([a, b]) => P(a, b)));

  // generated local street grids around every district
  for (const pl of places) {
    if (pl.tier < 1) continue;
    const n = [0, 2, 3, 3, 4][pl.tier], sp = [0, 70, 80, 70, 62][pl.tier], half = pl.tier === 1 ? 170 : 210;
    const a0 = rnd() * Math.PI;
    for (let o = 0; o < 2; o++) {
      const a = a0 + o * Math.PI / 2, dx = Math.cos(a), dz = Math.sin(a), nx = -dz, nz = dx;
      for (let i = -n; i <= n; i++) {
        const off = i * sp + (rnd() - 0.5) * 8, cx = pl.x + nx * off, cz = pl.z + nz * off;
        let run = [];
        const flush = () => { if (run.length >= 5) { const r = run.filter((_, k) => k % 3 === 0); r.push(run[run.length - 1]); addRoad('Local street', 'local', r); } run = []; };
        for (let t = -half; t <= half; t += 10) { const x = cx + dx * t, z = cz + dz * t; if (onLand(x, z)) run.push([x, z]); else flush(); }
        flush();
      }
    }
  }

  // spatial grid of road segments
  const grid = new Map();
  roads.forEach((r, ri) => {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const c0 = Math.floor(Math.min(a.x, b.x) / CELL), c1 = Math.floor(Math.max(a.x, b.x) / CELL);
      const d0 = Math.floor(Math.min(a.z, b.z) / CELL), d1 = Math.floor(Math.max(a.z, b.z) / CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
        const k = key(cx, cz); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(ri, i);
      }
    }
  });
  function nearestRoad(x, z, maxD = 1e9) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = null, bd = maxD;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get(key(cx + i, cz + j)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        const r = roads[l[k]], a = r.pts[l[k + 1]], b = r.pts[l[k + 1] + 1];
        const sx = b.x - a.x, sz = b.z - a.z, ll = sx * sx + sz * sz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / ll));
        const px = a.x + sx * t, pz = a.z + sz * t, d = Math.hypot(x - px, z - pz);
        if (d < bd) { bd = d; best = { d, x: px, z: pz, tx: a.tx, tz: a.tz, road: r, idx: l[k + 1] }; }
      }
    }
    return best;
  }
  function clearOfRoads(x, z, rad) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get(key(cx + i, cz + j)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        const r = roads[l[k]], a = r.pts[l[k + 1]], b = r.pts[l[k + 1] + 1];
        const sx = b.x - a.x, sz = b.z - a.z, ll = sx * sx + sz * sz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / ll));
        if (Math.hypot(x - (a.x + sx * t), z - (a.z + sz * t)) < r.w / 2 + rad + 1.5) return false;
      }
    }
    return true;
  }

  // ---------- road meshes ----------
  const roadTex = (local) => canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#17181f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) { const v = 20 + Math.random() * 18; g.fillStyle = `rgb(${v},${v},${v + 5})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#d9d9d9'; g.fillRect(10, 0, 5, h); g.fillRect(w - 15, 0, 5, h);
    if (local) { g.fillStyle = '#e8e8e8'; for (let y = 0; y < h; y += 128) g.fillRect(w / 2 - 3, y, 6, 64); }
    else {
      g.fillStyle = '#f2b81c'; g.fillRect(w / 2 - 7, 0, 4, h); g.fillRect(w / 2 + 3, 0, 4, h);
      g.fillStyle = '#e8e8e8'; for (let y = 0; y < h; y += 128) { g.fillRect(w * 0.27, y, 4, 64); g.fillRect(w * 0.73, y, 4, 64); }
    }
  });
  const mkRoadMesh = (list, local) => {
    const pos = [], uv = [], idx = [];
    for (const r of list) {
      const base = pos.length / 3; let dist = 0;
      r.pts.forEach((p, i) => {
        if (i) dist += Math.hypot(p.x - r.pts[i - 1].x, p.z - r.pts[i - 1].z);
        const nx = -p.tz * r.w / 2, nz = p.tx * r.w / 2;
        pos.push(p.x + nx, 0.06, p.z + nz, p.x - nx, 0.06, p.z - nz); uv.push(0, dist / 40, 1, dist / 40);
        if (i) { const q = base + (i - 1) * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: roadTex(local), roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.receiveShadow = true; scene.add(m);
  };
  mkRoadMesh(roads.filter(r => r.type !== 'local'), false);
  mkRoadMesh(roads.filter(r => r.type === 'local'), true);

  // bridge decks, side walls
  {
    const pos = [], idx = [];
    const quad = (a, b, c, d) => { const q = pos.length / 3; pos.push(...a, ...b, ...c, ...d); idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); };
    for (const r of roads.filter(r => r.type === 'bridge')) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1], h = r.w / 2 + 0.3;
        for (const s of [-1, 1]) {
          const A = [a.x - a.tz * h * s, a.z + a.tx * h * s], B = [b.x - b.tz * h * s, b.z + b.tx * h * s];
          quad([A[0], -1.8, A[1]], [A[0], 1.1, A[1]], [B[0], -1.8, B[1]], [B[0], 1.1, B[1]]);
        }
        const A1 = [a.x - a.tz * h, a.z + a.tx * h], A2 = [a.x + a.tz * h, a.z - a.tx * h], B1 = [b.x - b.tz * h, b.z + b.tx * h], B2 = [b.x + b.tz * h, b.z - b.tx * h];
        quad([A1[0], -1.8, A1[1]], [A2[0], -1.8, A2[1]], [B1[0], -1.8, B1[1]], [B2[0], -1.8, B2[1]]);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8b93a3, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide })));
  }

  // ---------- street lamps ----------
  const lampPos = [];
  for (const r of roads) {
    if (r.type === 'local') continue;
    const step = r.type === 'bridge' ? 8 : 7; // sample index step ~ 44-48 units
    for (let i = 2; i < r.pts.length - 2; i += step) {
      const p = r.pts[i];
      for (const s of [-1, 1]) {
        const off = r.w / 2 + 1.2, x = p.x - p.tz * off * s, z = p.z + p.tx * off * s;
        if (r.type !== 'bridge' && !onLand(x, z)) continue;
        lampPos.push([x, z, -p.tz * s, p.tx * s]);
      }
    }
  }
  const lampN = lampPos.length;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 10, 6).translate(0, 5, 0), new THREE.MeshStandardMaterial({ color: 0x2a2d36, roughness: 0.6, metalness: 0.5 }), lampN);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.4, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.1, 1.5), toneMapped: false }), lampN);
  const poolTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,225,170,.8)'); gr.addColorStop(1, 'rgba(255,210,140,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }, false);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), lampN);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  lampPos.forEach(([x, z, nx, nz], i) => {
    Q.setFromAxisAngle(Y, Math.atan2(nx, nz)); M.compose(V.set(x, 0, z), Q, SC); poles.setMatrixAt(i, M);
    M.compose(V.set(x + nx * -1.1, 10, z + nz * -1.1), Q.setFromAxisAngle(Y, Math.atan2(-nz, nx)), SC); heads.setMatrixAt(i, M);
    M.compose(V.set(x - nx * 6, 0.14, z - nz * 6), Q.identity(), SC); pools.setMatrixAt(i, M);
  });
  [poles, heads, pools].forEach(m => { scene.add(m); m.frustumCulled = false; });

  // ---------- buildings ----------
  const circles = []; const cgrid = new Map(); const CC = 40;
  const addCircle = (x, z, r) => {
    const c = { x, z, r }; circles.push(c);
    const k = key(Math.floor(x / CC), Math.floor(z / CC)); let l = cgrid.get(k); if (!l) cgrid.set(k, l = []); l.push(c);
  };
  const circleFree = (x, z, r) => {
    const cx = Math.floor(x / CC), cz = Math.floor(z / CC);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = cgrid.get(key(cx + i, cz + j)); if (l) for (const c of l) if (Math.hypot(c.x - x, c.z - z) < (c.r + r) * 0.9) return false; }
    return true;
  };
  function nearestPlace(x, z) {
    let b = null, bd = 1e9;
    for (const p of places) { const d = Math.hypot(p.x - x, p.z - z) / p.r; if (d < bd) { bd = d; b = p; } }
    return { place: b, k: bd };
  }
  const HT = [[8, 24], [5, 15], [20, 55], [40, 110], [75, 190]];
  const bInst = [], neon = [];
  const NEON = [[0.2, 2.2, 3.2], [3.2, 0.3, 2.2], [3.2, 1.5, 0.2], [0.4, 3.0, 1.0], [2.6, 0.5, 3.4]];
  const CAP = opts.maxBuildings || 11000;
  outer: for (const r of roads) {
    for (let s = 6; s < r.len - 6; s += 18 + rnd() * 8) {
      const p = r.pts[Math.min(r.pts.length - 1, Math.floor(s / 6))];
      for (const side of [-1, 1]) {
        if (bInst.length >= CAP) break outer;
        const { place, k } = nearestPlace(p.x, p.z);
        const tier = k < 1 ? place.tier : 0;
        if (rnd() > [0.3, 0.8, 0.7, 0.8, 0.9][tier]) continue;
        const w = (tier === 1 ? 9 : 12) + rnd() * (tier >= 3 ? 16 : 11), d = (tier === 1 ? 9 : 11) + rnd() * 12;
        const off = r.w / 2 + 3 + d / 2 + rnd() * 3;
        const x = p.x - p.tz * off * side, z = p.z + p.tx * off * side, rad = Math.hypot(w, d) * 0.38;
        if (!onLand(x, z) || !clearOfRoads(x, z, rad) || !circleFree(x, z, rad)) continue;
        const [lo, hi] = HT[tier]; const fall = tier ? 0.5 + 0.5 * (1 - k) : 1;
        const h = (lo + rnd() * rnd() * (hi - lo) + (rnd() < 0.08 ? hi * 0.5 : 0)) * fall;
        const yaw = Math.atan2(-p.tz, p.tx);
        bInst.push({ x, z, w, d, h, yaw, tier });
        addCircle(x, z, rad);
        if (rnd() < 0.1 && h > 18) { // neon sign facing the road
          const nx = -p.tz, nz = p.tx; // road normal
          const col = NEON[(rnd() * NEON.length) | 0];
          neon.push({ x: x - nx * side * (d / 2 + 0.2), z: z - nz * side * (d / 2 + 0.2), y: h * (0.35 + rnd() * 0.5), w: w * 0.6, h: 2 + rnd() * 3, yaw, col });
        }
      }
    }
  }
  const winU = { value: 1 };
  const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.12 });
  bm.onBeforeCompile = (sh) => {
    sh.uniforms.uWin = winU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vN0; varying float vSeed, vH;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vL = vec3(transformed.x * sc.x, transformed.y * sc.y + sc.y * 0.5, transformed.z * sc.z);
        vN0 = normal; vSeed = float(gl_InstanceID); vH = sc.y;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vL; varying vec3 vN0; varying float vSeed, vH; uniform float uWin;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 an = abs(vN0); float H = vH;
          diffuseColor.rgb *= 0.93 + h21(floor(vL.xy * 16.0) + floor(vL.zz * 16.0) + vSeed) * 0.14; // concrete grain
          if (an.y > 0.5) { diffuseColor.rgb *= 0.45; roughnessFactor = 0.95; } // tar roof
          else {
            float u = an.x > an.z ? vL.z : vL.x;
            float fl = vL.y / 3.6, fi = floor(fl), ff = fract(fl), bay = u / 3.4, bi = floor(bay), bf = fract(bay);
            float r = h21(vec2(bi, fi) + vec2(vSeed * 1.7, vSeed * 0.37)), r2 = h21(vec2(bi + 7.0, fi + 3.0) + vSeed);
            float shop = 1.0 - step(1.0, fi);
            float win = shop > 0.5 ? step(0.08, bf) * step(bf, 0.92) * step(0.12, ff) * step(ff, 0.75) : step(0.16, bf) * step(bf, 0.84) * step(0.22, ff) * step(ff, 0.8);
            diffuseColor.rgb *= 1.0 - (1.0 - step(0.12, ff)) * 0.25; // floor slab line
            float st = h21(vec2(floor(u * 1.5), vSeed));
            diffuseColor.rgb *= 1.0 - st * 0.3 * (smoothstep(H - 6.0, H, vL.y) + 1.0 - smoothstep(0.0, 6.0, vL.y)); // rain streaks and street grime
            float ac = step(0.72, r2) * step(0.1, bf) * step(bf, 0.45) * step(0.04, ff) * step(ff, 0.2) * (1.0 - shop) * step(H, 60.0); // air conditioner boxes
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.25, 0.26), ac * 0.85);
            float glass = win * (1.0 - ac);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.06, 0.09), glass * 0.88);
            roughnessFactor = mix(roughnessFactor, 0.05, glass); metalnessFactor = mix(metalnessFactor, 0.92, glass);
            float on = shop > 0.5 ? step(0.2, r) : step(0.42, r);
            vec3 wc = mix(mix(vec3(1.0, 0.72, 0.4), vec3(0.85, 0.92, 1.0), step(0.6, r2)), vec3(0.4, 0.55, 1.0), step(0.93, r2));
            totalEmissiveRadiance += glass * on * wc * (0.7 + r * 0.8) * uWin;
            diffuseColor.rgb *= 1.0 + step(H - 0.9, vL.y) * 0.15; // parapet
          } }`);
  };
  let bcnMesh;
  const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bm, bInst.length);
  const col = new THREE.Color();
  bInst.forEach((b, i) => {
    M.compose(V.set(b.x, b.h / 2, b.z), Q.setFromAxisAngle(Y, b.yaw), SC.set(b.w, b.h, b.d)); bMesh.setMatrixAt(i, M);
    if (b.tier === 1 && rnd() < 0.6) col.setHSL([0.08, 0.11, 0.55, 0.03, 0.14][(rnd() * 5) | 0], 0.25 + rnd() * 0.2, 0.42 + rnd() * 0.2); else col.setHSL(0.1 + rnd() * 0.5, 0.03 + rnd() * 0.1, 0.38 + rnd() * 0.3);
    bMesh.setColorAt(i, col);
  });
  SC.set(1, 1, 1);
  bMesh.castShadow = bMesh.receiveShadow = true; bMesh.frustumCulled = false; scene.add(bMesh);
  const nMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.3), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), neon.length);
  neon.forEach((n, i) => { M.compose(V.set(n.x, n.y, n.z), Q.setFromAxisAngle(Y, n.yaw), SC.set(n.w, n.h, 1)); nMesh.setMatrixAt(i, M); nMesh.setColorAt(i, col.setRGB(...n.col)); });
  SC.set(1, 1, 1); nMesh.frustumCulled = false; scene.add(nMesh);

  { // rooftop penthouses, water tanks and aviation beacons
    const rr = rng(4242), pen = [], tnk = [], bcn = [];
    for (const b of bInst) {
      if (b.h < 12) continue; const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), at = (ox, oz) => [b.x + ox * c + oz * sn, b.z - ox * sn + oz * c];
      const ph = 2.4 + rr() * 2, [px, pz] = at((rr() - 0.5) * b.w * 0.4, (rr() - 0.5) * b.d * 0.4); pen.push([px, b.h + ph / 2, pz, b.w * 0.3, ph, b.d * 0.3, b.yaw]);
      if (b.tier <= 2 && rr() < 0.7) { const [tx, tz] = at((rr() - 0.5) * b.w * 0.6, (rr() - 0.5) * b.d * 0.6); tnk.push([tx, b.h + 1, tz]); }
      if (b.h > 70) bcn.push([b.x, b.h + 4, b.z]);
    }
    const mk = (geo, mat, list, fn) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); m.count = list.length; list.forEach((e, i) => { fn(e); m.setMatrixAt(i, M); }); m.frustumCulled = false; scene.add(m); return m; };
    mk(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.9 }), pen, ([x, y, z, w, h, d, yaw]) => M.compose(V.set(x, y, z), Q.setFromAxisAngle(Y, yaw), SC.set(w, h, d)));
    SC.set(1, 1, 1); mk(new THREE.CylinderGeometry(0.9, 0.9, 2, 10), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5 }), tnk, ([x, y, z]) => M.compose(V.set(x, y, z), Q.identity(), SC));
    bcnMesh = mk(new THREE.SphereGeometry(0.6, 6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.2), toneMapped: false }), bcn, ([x, y, z]) => M.compose(V.set(x, y, z), Q.identity(), SC));
  }

  // ---------- landmarks ----------
  const at = (name) => places.find(p => p.name === name);
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 0.7, emissive: 0x3a2a10, emissiveIntensity: 0.8 });
  {
    const g = at('Gateway of India'), nr = nearestRoad(g.x, g.z), grp = new THREE.Group();
    const box = (w, h, d, x, y, z, m = gold) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; grp.add(b); return b; };
    box(7, 24, 10, -8.5, 12, 0); box(7, 24, 10, 8.5, 12, 0); box(26, 7, 10, 0, 22, 0); box(26, 2, 11, 0, 26.5, 0);
    for (const sx of [-12, 12]) for (const sz of [-4.5, 4.5]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 7, 8), gold); t.position.set(sx, 29, sz); grp.add(t); const c = new THREE.Mesh(new THREE.SphereGeometry(1.3, 8, 6), gold); c.position.set(sx, 33, sz); grp.add(c); }
    grp.position.set(nr.x + nr.tz * 38, 0, nr.z - nr.tx * 38); grp.rotation.y = Math.atan2(-nr.tz, nr.tx) + Math.PI; scene.add(grp);
    addCircle(grp.position.x, grp.position.z, 15);
  }
  {
    const c = at('Chhatrapati Shivaji Terminus'), nr = nearestRoad(c.x, c.z), grp = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0xb59467, roughness: 0.75, emissive: 0x2a1c0a, emissiveIntensity: 0.7 });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(70, 20, 22), m); b1.position.y = 10; grp.add(b1);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 10, 0, 6.28, 0, 1.5), m); dome.position.y = 30; grp.add(dome);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(9, 10, 11, 16), m); drum.position.y = 25; grp.add(drum);
    for (const sx of [-30, 30]) { const sp = new THREE.Mesh(new THREE.ConeGeometry(3, 16, 6), m); sp.position.set(sx, 28, 0); grp.add(sp); }
    grp.children.forEach(o => o.castShadow = true);
    grp.position.set(nr.x + nr.tz * 40, 0, nr.z - nr.tx * 40); grp.rotation.y = Math.atan2(-nr.tz, nr.tx); scene.add(grp);
    addCircle(grp.position.x, grp.position.z, 30);
  }
  { // Bandra-Worli Sea Link cable-stayed towers
    const sl = roads.find(r => r.name === 'Bandra-Worli Sea Link');
    const steel = new THREE.MeshStandardMaterial({ color: 0xd9dee9, roughness: 0.4, metalness: 0.5, emissive: 0x1a2c60, emissiveIntensity: 1.2 });
    const cables = []; const H = 95;
    for (const f of [0.38, 0.66]) {
      const ci = Math.floor(sl.pts.length * f), c = sl.pts[ci];
      for (const s of [-1, 1]) {
        const off = sl.w / 2 + 2, bx = c.x - c.tz * off * s, bz = c.z + c.tx * off * s;
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.4, H, 2.4), steel); leg.position.set(bx, H / 2, bz); leg.castShadow = true; scene.add(leg);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.3), toneMapped: false })); tip.position.set(bx, H + 1, bz); scene.add(tip);
        for (let k = -16; k <= 16; k++) { if (!k) continue; const q = sl.pts[Math.max(0, Math.min(sl.pts.length - 1, ci + k * 2))]; cables.push(bx, H - 4, bz, q.x - q.tz * off * s, 1, q.z + q.tx * off * s); }
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(sl.w + 6, 2, 2), steel); beam.position.set(c.x, H - 3, c.z); beam.rotation.y = Math.atan2(c.tx, c.tz) + Math.PI / 2; scene.add(beam);
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cables, 3));
    scene.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xaecbff, transparent: true, opacity: 0.8 })));
  }

  // ---------- sky ----------
  const V3 = () => ({ value: new THREE.Vector3() });
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: V3(), uMid: V3(), uHor: V3(), uLow: V3(), uSun: V3(), uSunDir: V3(), uCloud: V3(), uSunI: { value: 0 }, uStars: { value: 1 }, uMoon: { value: 1 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 uTop, uMid, uHor, uLow, uSun, uSunDir, uCloud; uniform float uSunI, uStars, uMoon;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); float a = h(vec3(i,1.0)), b = h(vec3(i+vec2(1,0),1.0)), c = h(vec3(i+vec2(0,1),1.0)), d = h(vec3(i+vec2(1,1),1.0)); return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
      void main(){
        vec3 d = normalize(vP); float y = max(d.y, 0.0);
        vec3 c = mix(uLow, uHor, smoothstep(0.0,0.04,y)); c = mix(c, uMid, smoothstep(0.03,0.3,y)); c = mix(c, uTop, smoothstep(0.2,0.9,y));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        c += uSun * (pow(sd, 6.0) * 0.12 + pow(sd, 48.0) * 0.45 + smoothstep(0.9994, 0.9998, sd) * 8.0) * uSunI;
        vec2 cp = d.xz / (d.y + 0.25) * 2.2; float cl = n2(cp) * 0.55 + n2(cp * 2.3) * 0.3 + n2(cp * 5.1) * 0.15;
        c = mix(c, uCloud * (0.75 + 0.5 * pow(sd, 3.0) * uSunI), smoothstep(0.52, 0.82, cl) * smoothstep(0.02, 0.22, d.y) * 0.85);
        vec3 g = floor(d * 260.0); c += vec3(step(0.9975, h(g)) * smoothstep(0.12, 0.5, y) * uStars);
        vec3 md = normalize(vec3(-0.55,0.42,-0.72)); float m = smoothstep(0.9985, 0.9994, dot(d, md)); c += (vec3(1.2,1.2,1.0) * m + vec3(0.25,0.28,0.4) * pow(max(dot(d, md),0.0), 90.0)) * uMoon;
        if (d.y < 0.0) c = uLow;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), skyMat); sky.renderOrder = -1; scene.add(sky);

  // checkpoint resolve
  function routeCheckpoints(route) {
    return route.stops.map(n => { const p = at(n); const nr = nearestRoad(p.x, p.z); return { name: n, x: nr.x, z: nr.z, tx: nr.tx, tz: nr.tz }; });
  }
  function placeInfo(x, z) {
    let b = null, bd = 1e9; for (const p of places) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; b = p; } }
    return bd < 260 ? b.name : null;
  }
  function collide(x, z, r) { // returns push-out vector {x,z,nx,nz,depth} for the deepest overlap
    const cx = Math.floor(x / CC), cz = Math.floor(z / CC); let best = null, bd = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = cgrid.get(key(cx + i, cz + j)); if (!l) continue;
      for (const c of l) { const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), pen = c.r + r - d; if (pen > bd) { bd = pen; best = { nx: dx / (d || 1), nz: dz / (d || 1), depth: pen }; } } }
    return best;
  }
  const bounds = { minX: -200, maxX: 6300, minZ: -6500, maxZ: 400 };
  const setNight = (k) => {
    winU.value = k; heads.material.color.setRGB(0.25 + 2.35 * k, 0.25 + 1.85 * k, 0.25 + 1.25 * k); pools.material.opacity = 0.12 * k; pools.visible = k > 0.05; if (bcnMesh) bcnMesh.visible = k > 0.3; nMesh.material.color.setScalar(0.12 + 0.88 * k);
  };
  return { setNight, sky, water, waterNormal, roads, places, landXZ, islandsXZ, lakesXZ, onLand, nearestRoad, collide, routeCheckpoints, placeInfo, bounds, buildingCount: bInst.length };
}
