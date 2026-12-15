import * as THREE from 'three';

// Time-of-day looks. k = how much artificial light is on (street lamps, windows, headlights, neon).
export const TOD = {
  morning: { top: [0.1, 0.27, 0.7], mid: [0.32, 0.52, 0.86], hor: [0.72, 0.8, 0.88], sun: [1, 0.92, 0.75], sunDir: [0.55, 0.5, -0.6], sunI: 1, stars: 0, moon: 0, cloud: [0.95, 0.95, 0.95],
    fog: 0xb4c6d8, fogD: 0.0004, light: 0xfff1da, lightI: 3.2, hSky: 0xbcd4ff, hGnd: 0x77746a, hI: 0.9, exp: 0.85, bloom: 0.25, env: 1, k: 0, sat: 0xa8a8a2, water: 0x2f6b78 },
  evening: { top: [0.08, 0.18, 0.5], mid: [0.38, 0.42, 0.62], hor: [1, 0.62, 0.3], sun: [1, 0.6, 0.28], sunDir: [-0.7, 0.14, -0.6], sunI: 1, stars: 0, moon: 0, cloud: [1, 0.68, 0.45],
    fog: 0xd9a779, fogD: 0.0008, light: 0xffa95c, lightI: 2.8, hSky: 0xffcf9e, hGnd: 0x4a3b30, hI: 0.6, exp: 0.95, bloom: 0.4, env: 0.8, k: 0.3, sat: 0x948068, water: 0x3b5666 },
  dusk: { top: [0.025, 0.05, 0.2], mid: [0.12, 0.16, 0.38], hor: [0.8, 0.42, 0.24], sun: [1, 0.5, 0.2], sunDir: [-0.7, -0.02, -0.7], sunI: 0.35, stars: 0.35, moon: 0, cloud: [0.28, 0.27, 0.4],
    fog: 0x39435f, fogD: 0.001, light: 0x8ea3d6, lightI: 0.7, hSky: 0x6f86c0, hGnd: 0x1c2030, hI: 0.55, exp: 1.05, bloom: 0.5, env: 0.6, k: 0.85, sat: 0x7a8298, water: 0x1a2e4a },
  night: { top: [0.004, 0.008, 0.028], mid: [0.012, 0.02, 0.06], hor: [0.045, 0.06, 0.12], sun: [1, 1, 1], sunDir: [-0.55, 0.42, -0.72], sunI: 0, stars: 1, moon: 1, cloud: [0.02, 0.03, 0.06],
    fog: 0x0a0f1d, fogD: 0.0011, light: 0x9fb4ff, lightI: 0.9, hSky: 0x2a3a66, hGnd: 0x090c16, hI: 0.4, exp: 1.1, bloom: 0.6, env: 0.5, k: 1, sat: 0x687390, water: 0x06203a },
};

export function applyTod(G, name) {
  const t = TOD[name] || TOD.morning, u = G.world.sky.material.uniforms, fog = new THREE.Color(t.fog);
  u.uTop.value.set(...t.top); u.uMid.value.set(...t.mid); u.uHor.value.set(...t.hor); u.uLow.value.set(fog.r, fog.g, fog.b);
  u.uSun.value.set(...t.sun); u.uSunDir.value.set(...t.sunDir).normalize(); u.uSunI.value = t.sunI; u.uStars.value = t.stars; u.uMoon.value = t.moon; u.uCloud.value.set(...t.cloud);
  G.scene.fog.color.copy(fog); G.scene.fog.density = t.fogD;
  G.moon.color.setHex(t.light); G.moon.intensity = t.lightI; G.sunDir.set(...t.sunDir).normalize();
  G.hemi.color.setHex(t.hSky); G.hemi.groundColor.setHex(t.hGnd); G.hemi.intensity = t.hI;
  G.renderer.toneMappingExposure = t.exp; G.bloom.strength = G.q.bloom * t.bloom;
  G.world.setNight(t.k); G.world.water.material.color.setHex(t.water); G.sat.tint(t.sat);
  if (G.car.spot) G.car.spot.intensity = 450 * t.k; G.car.glow.visible = t.k > 0.4; G.car.under && (G.car.under.intensity = 120 * t.k);
  const es = new THREE.Scene(); es.add(new THREE.Mesh(G.world.sky.geometry, G.world.sky.material));
  const pm = new THREE.PMREMGenerator(G.renderer); G.scene.environment?.dispose(); G.scene.environment = pm.fromScene(es, 0, 1, 7000).texture; G.scene.environmentIntensity = t.env; pm.dispose();
}
