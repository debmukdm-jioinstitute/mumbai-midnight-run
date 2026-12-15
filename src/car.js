import * as THREE from 'three';

const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();

export const CAR_COLORS = [0xe11d48, 0x2563eb, 0xfacc15, 0x10b981, 0xf97316, 0xa855f7, 0xf1f5f9, 0x111827];
export const NEON_COLORS = [0xff2d6f, 0x2d9bff, 0xffd22d, 0x2dffb0, 0xff7a2d, 0xc02dff, 0x9fe8ff, 0x2dffe0];

function extrudeProfile(pts, depth, bevel = 0.06) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); g.translate(depth / 2, 0, 0); return g;
}
const NOSE = [[-1.9, 0.38], [-1.9, 0.78], [-0.5, 0.86], [0.3, 0.84], [1.0, 0.62], [2.1, 0.42], [2.55, 0.34], [2.5, 0.3], [1.0, 0.26], [-1.6, 0.26]];
let GEO = null;

// Open-wheel Formula 1 style car: faces +z, wheels at +-0.95 x, +-1.5 z.
export function createCarMesh(colorIdx = 0, withLight = false) {
  GEO ||= { mono: extrudeProfile(NOSE, 0.62, 0.05), wheel: new THREE.CylinderGeometry(0.42, 0.42, 0.44, 20).rotateZ(Math.PI / 2), rim: new THREE.CylinderGeometry(0.26, 0.26, 0.46, 10).rotateZ(Math.PI / 2), box: new THREE.BoxGeometry(1, 1, 1) };
  const root = new THREE.Group(), color = CAR_COLORS[colorIdx % 8], neon = NEON_COLORS[colorIdx % 8];
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.6, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x0c0d11, metalness: 0.5, roughness: 0.35 });
  const add = (mat, w, h, d, x, y, z, rx = 0, ry = 0) => { const m = new THREE.Mesh(GEO.box, mat); m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.castShadow = true; root.add(m); return m; };
  const mono = new THREE.Mesh(GEO.mono, paint); mono.castShadow = true; root.add(mono);
  add(paint, 0.55, 0.42, 1.7, -0.58, 0.55, -0.1); add(paint, 0.55, 0.42, 1.7, 0.58, 0.55, -0.1); // sidepods
  add(carbon, 1.5, 0.05, 3.7, 0, 0.2, 0.1); // floor
  add(paint, 0.34, 0.46, 0.9, 0, 1.05, -0.75); // airbox
  add(carbon, 0.5, 0.35, 0.8, 0, 0.62, -1.9); // gearbox
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.3, roughness: 0.25 })); helm.position.set(0, 0.98, 0.2); root.add(helm);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 6, 14, Math.PI), carbon); halo.rotation.set(Math.PI / 2, 0, Math.PI / 2); halo.position.set(0, 0.96, 0.15); root.add(halo);
  add(carbon, 2.1, 0.06, 0.5, 0, 0.24, 2.4); add(paint, 1.9, 0.04, 0.3, 0, 0.32, 2.2); // front wing
  for (const x of [-1.05, 1.05]) add(paint, 0.05, 0.28, 0.7, x, 0.33, 2.35);
  add(carbon, 1.7, 0.06, 0.5, 0, 1.28, -2.3); add(paint, 1.7, 0.05, 0.3, 0, 1.46, -2.38); // rear wing
  for (const x of [-0.86, 0.86]) add(paint, 0.05, 0.55, 0.8, x, 1.2, -2.35);
  add(carbon, 0.06, 0.4, 0.2, 0, 1.12, -2.25);
  for (const x of [-0.5, 0.5]) for (const z of [1.5, -1.5]) add(carbon, 0.55, 0.035, 0.05, x, 0.5, z, 0, 0); // suspension arms
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.85 }), rimM = new THREE.MeshStandardMaterial({ color: 0xcfd6e3, metalness: 1, roughness: 0.2 });
  const wheels = [];
  for (const [x, z] of [[-0.95, 1.5], [0.95, 1.5], [-0.95, -1.5], [0.95, -1.5]]) {
    const w = new THREE.Group(); w.add(new THREE.Mesh(GEO.wheel, rubber), new THREE.Mesh(GEO.rim, rimM)); w.position.set(x, 0.42, z); root.add(w); wheels.push(w);
  }
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.05, 0.05), toneMapped: false });
  const strip = new THREE.Mesh(GEO.box, tail); strip.scale.set(0.3, 0.12, 0.05); strip.position.set(0, 0.7, -2.31); root.add(strip); // rain light
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, color: new THREE.Color(neon).multiplyScalar(1.2), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.position.y = 0.14; root.add(glow);
  const flameM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.4, 4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const flames = new THREE.Group();
  const f = new THREE.Mesh(new THREE.ConeGeometry(0.16, 2.2, 8).rotateX(-Math.PI / 2).translate(0, 0, -1.1), flameM); f.position.set(0, 0.7, -2.4); flames.add(f);
  flames.visible = false; root.add(flames);
  let spot = null, underL = null;
  if (withLight) {
    spot = new THREE.SpotLight(0xfff6ea, 450, 120, 0.42, 0.9, 1.6); spot.position.set(0, 1, 2); spot.target.position.set(0, 0, 40); root.add(spot, spot.target);
    const under = new THREE.PointLight(neon, 120, 14, 2); under.position.set(0, 0.6, 0); root.add(under); underL = under;
  }
  return { root, paint, wheels, tail, flames, glow, spot, under: underL, setColor(i) { paint.color.setHex(CAR_COLORS[i % 8]); glow.material.color.setHex(NEON_COLORS[i % 8]).multiplyScalar(1.2); } };
}

export class Vehicle {
  constructor() { this.x = 0; this.z = 0; this.th = 0; this.vx = 0; this.vz = 0; this.steerS = 0; this.nitro = 1; this.nitroOn = false; this.kmh = 0; this.vf = 0; this.vl = 0; this.drift = 0; this.impact = 0; this.drowned = 0; this.offroad = false; this.safe = { x: 0, z: 0, th: 0 }; this.safeT = 0; this.brakeLit = false; }
  place(x, z, th) { this.x = x; this.z = z; this.th = th; this.vx = this.vz = 0; this.steerS = 0; this.drowned = 0; this.safe = { x, z, th }; }
  update(dt, inp, world, frozen) {
    const fx = Math.sin(this.th), fz = Math.cos(this.th), lx = Math.cos(this.th), lz = -Math.sin(this.th);
    let vf = this.vx * fx + this.vz * fz, vl = this.vx * lx + this.vz * lz;
    const sp = Math.abs(vf);
    if (frozen) inp = { throttle: 0, brake: 1, steer: 0, handbrake: true, nitro: false };
    const nitroActive = inp.nitro && this.nitro > 0 && inp.throttle > 0 && vf > 5;
    this.nitroOn = nitroActive;
    const maxS = nitroActive ? 130 : 95;
    if (inp.throttle > 0) vf += (nitroActive ? 80 : 46) * inp.throttle * Math.max(0, 1 - vf / maxS) * dt;
    this.brakeLit = inp.brake > 0 && vf > 0.5;
    if (inp.brake > 0) { if (vf > 0.5) vf = Math.max(0, vf - 82 * inp.brake * dt); else vf -= 24 * inp.brake * Math.max(0, 1 + vf / 22) * dt; }
    vf *= 1 - 0.14 * dt; if (!inp.throttle && !inp.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 5 * dt);
    if (nitroActive) this.nitro = Math.max(0, this.nitro - 0.26 * dt);
    const nr = world.nearestRoad(this.x, this.z, 90);
    this.offroad = !nr || nr.d > nr.road.w / 2 + 2;
    if (this.offroad) vf *= 1 - 0.55 * dt * Math.min(1, sp / 25);
    const grip = inp.handbrake ? 1.5 : this.offroad ? 5.5 : 8;
    vl *= Math.exp(-grip * dt);
    this.drift = Math.abs(vl);
    if (this.drift > 7 && sp > 15) this.nitro = Math.min(1, this.nitro + 0.1 * dt);
    this.steerS += (inp.steer - this.steerS) * Math.min(1, 9 * dt);
    const rate = (1.9 / (1 + sp / 55) + 0.35) * (inp.handbrake ? 1.5 : 1), sm = Math.min(1, sp / 6);
    this.th -= this.steerS * rate * sm * (vf >= -0.5 ? 1 : -1) * dt;
    const f2x = Math.sin(this.th), f2z = Math.cos(this.th), l2x = Math.cos(this.th), l2z = -Math.sin(this.th);
    this.vx = f2x * vf + l2x * vl; this.vz = f2z * vf + l2z * vl;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.impact = 0;
    const bump = (nx, nz, pen) => {
      this.x += nx * pen; this.z += nz * pen;
      const vn = this.vx * nx + this.vz * nz;
      if (vn < 0) { this.vx -= 1.3 * vn * nx; this.vz -= 1.3 * vn * nz; this.vx *= 0.9; this.vz *= 0.9; this.impact = Math.max(this.impact, -vn); }
    };
    for (let i = 0; i < 2; i++) { const c = world.collide(this.x, this.z, 2.3); if (c) bump(c.nx, c.nz, c.depth); }
    if (nr && nr.road.type === 'bridge') { // guard rails
      const lim = nr.road.w / 2 - 1.3, dx = this.x - nr.x, dz = this.z - nr.z, d = Math.hypot(dx, dz);
      if (d > lim) { const nx = -dx / d, nz = -dz / d; bump(nx, nz, d - lim); }
    }
    const b = world.bounds; this.x = Math.max(b.minX, Math.min(b.maxX, this.x)); this.z = Math.max(b.minZ, Math.min(b.maxZ, this.z));
    this.vf = vf; this.vl = vl; this.kmh = Math.hypot(this.vx, this.vz) * 3.2;
    // water => respawn
    const wet = !world.onLand(this.x, this.z) && (!nr || nr.d > nr.road.w / 2 + 3);
    this.drowned = wet ? this.drowned + dt : 0;
    this.safeT -= dt;
    if (nr && nr.d < nr.road.w / 2 - 2 && this.safeT <= 0 && sp > 3) { this.safe = { x: nr.x, z: nr.z, th: Math.atan2(Math.sign(vf) * nr.tx, Math.sign(vf) * nr.tz) }; this.safeT = 0.6; }
  }
}
