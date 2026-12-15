import * as THREE from 'three';
import { S, P } from './geo.js';

// Streams Esri World Imagery tiles (zoom 16, about 580 metres) around the player and drapes them on the ground.
const Z = 16, N = 2 ** Z, LAT0 = 18.9, LON0 = 72.8, KX = 105250, KZ = 110574;
const lon = (x) => x / N * 360 - 180, lat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / N))) * 180 / Math.PI;
const tileOf = (x, z) => [Math.floor((LON0 + x * S / KX + 180) / 360 * N), Math.floor((1 - Math.asinh(Math.tan((LAT0 - z * S / KZ) * Math.PI / 180)) / Math.PI) / 2 * N)];

export function makeSat(scene, world, radius) {
  const tiles = new Map(), loader = new THREE.TextureLoader().setCrossOrigin('anonymous'); let busy = 0, last = '', tint = 0x8d99bb;
  const add = (tx, ty, key) => {
    const [x0, z0] = P(lat(ty), lon(tx)), [x1, z1] = P(lat(ty + 1), lon(tx + 1));
    if (![[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]].some(([x, z]) => world.onLand(x, z))) { tiles.set(key, null); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0.02, z0, x0, 0.02, z1, x1, 0.02, z0, x1, 0.02, z1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 1, 1, 0], 2)); g.setIndex([0, 1, 2, 2, 1, 3]); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.visible = false; scene.add(mesh); tiles.set(key, { mesh, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 }); busy++;
    loader.load(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; m.map = t; m.needsUpdate = true; mesh.visible = true; busy--; }, undefined, () => { busy--; scene.remove(mesh); g.dispose(); m.dispose(); tiles.set(key, null); });
  };
  const update = function (px, pz) {
    if (!radius) return;
    const [cx, cy] = tileOf(px, pz), id = cx + ',' + cy; if (id === last && busy === 0) return; last = id;
    const r = Math.ceil(radius / 83); // tile is about 83 game units
    const want = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r && !tiles.has((cx + dx) + ',' + (cy + dy))) want.push([dx, dy]);
    want.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);
    for (const [dx, dy] of want) { if (busy > 8) break; add(cx + dx, cy + dy, (cx + dx) + ',' + (cy + dy)); }
    for (const [k, t] of tiles) if (t && Math.hypot(t.cx - px, t.cz - pz) > radius * 1.5) { scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.map?.dispose(); t.mesh.material.dispose(); tiles.delete(k); }
  };
  update.tint = (c) => { tint = c; for (const t of tiles.values()) t?.mesh.material.color.setHex(c); };
  return update;
}
