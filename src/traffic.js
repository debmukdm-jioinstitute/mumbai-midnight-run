import * as THREE from 'three';
import { rng } from './geo.js';

// kind: 0 taxi (black and yellow), 1 sedan, 2 BEST bus, 3 auto-rickshaw
const KINDS = [
  { w: 1.9, h: 0.85, l: 4.2, r: 2.3, cab: [1.6, 0.6, 2.0], body: [0.95, 0.75, 0.05], roof: [0.04, 0.04, 0.04] },
  { w: 1.9, h: 0.85, l: 4.3, r: 2.3, cab: [1.6, 0.6, 2.1], body: [0.8, 0.8, 0.85], roof: [0.8, 0.8, 0.85] },
  { w: 2.6, h: 2.6, l: 10.5, r: 4.6, cab: null, body: [0.75, 0.05, 0.07], roof: [0.75, 0.05, 0.07] },
  { w: 1.4, h: 1.3, l: 2.6, r: 1.6, cab: [1.2, 0.5, 1.4], body: [0.1, 0.5, 0.15], roof: [0.04, 0.04, 0.04] },
];

export class Traffic {
  constructor(scene, world, count = 90) {
    const rnd = rng(99);
    this.world = world; this.cars = [];
    const roads = world.roads.filter(r => r.type !== 'local'), locals = world.roads.filter(r => r.type === 'local');
    const tot = roads.reduce((a, r) => a + r.len, 0);
    for (let i = 0; i < count; i++) {
      let road; if (rnd() < 0.2 && locals.length) road = locals[(rnd() * locals.length) | 0]; else { let t = rnd() * tot; road = roads.find(r => (t -= r.len) < 0) || roads[0]; }
      const k = rnd() < 0.3 ? 0 : rnd() < 0.55 ? 1 : rnd() < 0.5 ? 2 : 3;
      this.cars.push({ road, idx: rnd() * (road.pts.length - 2), dir: rnd() < 0.5 ? 1 : -1, speed: 12 + rnd() * 16, base: 12 + rnd() * 16, k, x: 0, z: 0, th: 0, r: KINDS[k].r });
    }
    const box = new THREE.BoxGeometry(1, 1, 1), mat = () => new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4 });
    this.body = new THREE.InstancedMesh(box, mat(), count); this.cab = new THREE.InstancedMesh(box, mat(), count);
    this.tail = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.1, 0.1), toneMapped: false }), count);
    this.head = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 2.4), toneMapped: false }), count * 2);
    this.cars.forEach((c, i) => { const K = KINDS[c.k]; this.body.setColorAt(i, new THREE.Color(...K.body)); this.cab.setColorAt(i, new THREE.Color(...(K.cab ? K.roof : [0.02, 0.02, 0.03]))); });
    for (const m of [this.body, this.cab, this.tail, this.head]) { m.frustumCulled = false; scene.add(m); }
    this.body.castShadow = true;
    this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.V = new THREE.Vector3(); this.S = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0);
    this.update(0);
  }
  update(dt) {
    const { M, Q, V, S, Y } = this;
    this.cars.forEach((c, i) => {
      const r = c.road, K = KINDS[c.k];
      c.speed += (c.base - c.speed) * Math.min(1, dt * 0.8);
      c.idx += c.dir * c.speed * dt / 6;
      if (c.idx < 0 || c.idx > r.pts.length - 2) { c.dir = -c.dir; c.idx = Math.max(0, Math.min(r.pts.length - 2, c.idx)); }
      const a = Math.floor(c.idx), f = c.idx - a, p = r.pts[a], q = r.pts[Math.min(r.pts.length - 1, a + 1)];
      const tx = (p.tx + (q.tx - p.tx) * f) * c.dir, tz = (p.tz + (q.tz - p.tz) * f) * c.dir;
      const lane = r.w * 0.2 * (c.k === 2 ? 0.8 : 1), lx = tz, lz = -tx; // drive on the left
      c.x = p.x + (q.x - p.x) * f + lx * lane; c.z = p.z + (q.z - p.z) * f + lz * lane; c.th = Math.atan2(tx, tz);
      Q.setFromAxisAngle(Y, c.th);
      const fx = Math.sin(c.th), fz = Math.cos(c.th);
      M.compose(V.set(c.x, K.h / 2 + 0.35, c.z), Q, S.set(K.w, K.h, K.l)); this.body.setMatrixAt(i, M);
      if (K.cab) M.compose(V.set(c.x - fx * 0.2, K.h + 0.35 + K.cab[1] / 2, c.z - fz * 0.2), Q, S.set(...K.cab)); else M.compose(V.set(c.x, 0, c.z), Q, S.set(0, 0, 0));
      this.cab.setMatrixAt(i, M);
      M.compose(V.set(c.x - fx * K.l / 2, 0.35 + K.h * 0.45, c.z - fz * K.l / 2), Q, S.set(K.w * 0.8, 0.14, 0.08)); this.tail.setMatrixAt(i, M);
      for (const s of [-1, 1]) { M.compose(V.set(c.x + fx * K.l / 2 + fz * s * K.w * 0.32, 0.35 + K.h * 0.4, c.z + fz * K.l / 2 - fx * s * K.w * 0.32), Q, S.set(0.4, 0.14, 0.08)); this.head.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), M); }
    });
    for (const m of [this.body, this.cab, this.tail, this.head]) m.instanceMatrix.needsUpdate = true;
  }
}
