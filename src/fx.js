import * as THREE from 'three';

export class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0; this.i = 0;
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max).fill(1); this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; uniform float uScale; varying float vA; varying vec3 vC;
        void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC, smoothstep(1.0, 0.0, d) * vA); }`,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; scene.add(this.pts);
    this.life.fill(0);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a = 1) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.col.set([r, g, b], i * 3); this.a0[i] = a;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt; const t = 1 - this.life[i] / this.maxLife[i];
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3 + 1] -= 6 * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t; this.alpha[i] = this.a0[i] * (1 - t);
    }
    const g = this.pts.geometry; ['position', 'size', 'alpha', 'color'].forEach(k => g.attributes[k].needsUpdate = true);
  }
}

export class Skids {
  constructor(scene, max = 700) {
    this.max = max; this.i = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.4, 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), max);
    this.mesh.frustumCulled = false;
    const m = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, m);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1); this.y = new THREE.Vector3(0, 1, 0);
    scene.add(this.mesh);
  }
  add(x, z, yaw) { this.m.compose(this.v.set(x, 0.11, z), this.q.setFromAxisAngle(this.y, yaw), this.s); this.mesh.setMatrixAt(this.i, this.m); this.i = (this.i + 1) % this.max; this.mesh.instanceMatrix.needsUpdate = true; }
}
