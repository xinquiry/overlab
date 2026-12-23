import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RUNWAY, runwayHeading } from "../engine/runway.ts";
import type { OverworldNode } from "../engine/types.ts";
import { CAMPUS_IMAGES } from "../content/assets.ts";
import { addAirstrip } from "./airstrip.ts";
import { OVERWORLD_NODES, OUTER_ISLANDS } from "../content/overworld.ts";

function hash(x: number, z: number) {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
const smooth = (x: number) => x * x * (3 - 2 * x);
function noise(x: number, z: number) {
  const a = Math.floor(x),
    b = Math.floor(z);
  const u = smooth(x - a),
    v = smooth(z - b);
  return (
    (hash(a, b) * (1 - u) + hash(a + 1, b) * u) * (1 - v) +
    (hash(a, b + 1) * (1 - u) + hash(a + 1, b + 1) * u) * v
  );
}
function relief(x: number, z: number) {
  return (
    noise(x, z) * 0.55 +
    noise(x * 2.7, z * 2.7) * 0.26 +
    noise(x * 6, z * 6) * 0.12 +
    noise(x * 15, z * 15) * 0.07
  );
}

// Bake depth once for the water shader. One texel covers two metres.
export const COAST_SIZE = 2048;
const resolution = COAST_SIZE / 2;

export function buildCoast(scene: T.Scene) {
  const seabed = new Uint8Array(resolution * resolution);
  const pines: T.Matrix4[] = [],
    stones: T.Matrix4[] = [];
  const dummy = new T.Object3D();
  const sand = new T.Color(0xdec598),
    rock = new T.Color(0x6b6860),
    grass = new T.Color(0x738955),
    snow = new T.Color(0xd1d9db);
  const surface = new T.TextureLoader().load(CAMPUS_IMAGES.terrain);
  surface.wrapS = surface.wrapT = T.MirroredRepeatWrapping;
  surface.repeat.set(3, 3);
  surface.anisotropy = 4;
  // The texture modulates both the underlying biome colours and surface relief.
  const terrain = new T.MeshStandardMaterial({
    vertexColors: true,
    map: surface,
    bumpMap: surface,
    bumpScale: 0.42,
    roughness: 0.95,
  });
  function island(cx: number, cz: number, r: number, peak: number, station?: OverworldNode) {
    const biome = station?.station;
    const vegetation = new T.Color(
      biome === "greenhouse"
        ? 0x489960
        : biome === "industrial"
          ? 0x96964d
          : biome === "antenna"
            ? 0x507861
            : grass,
    );
    const beach = biome === "dome" ? new T.Color(0xf0e1be) : sand;
    const heading = station ? runwayHeading(station) : 0;
    const cos = Math.cos(heading),
      sin = Math.sin(heading);
    function clearing(x: number, z: number) {
      if (!station) return 1;
      const right = x * cos + z * sin,
        along = z * cos - x * sin;
      const apron = Math.max(Math.abs(right) - 40, Math.abs(along) - 56);
      const strip = Math.max(
        Math.abs(right - RUNWAY.offset) - 17,
        Math.abs(along) - RUNWAY.length / 2 - 4,
      );
      return T.MathUtils.smoothstep(Math.min(apron, strip), 0, 22);
    }
    const res = station ? 120 : r > 350 ? 84 : 65;
    const size = r * 2.7;
    const geo = new T.PlaneGeometry(size, size, res, res).rotateX(-Math.PI / 2);
    const attr = geo.getAttribute("position");
    const colors = [];
    const far = peak > 80;
    const shade = new T.Color();
    function elevation(x: number, z: number) {
      const m = relief(((x + cx) / r) * 4, ((z + cz) / r) * 4);
      const angle = Math.atan2(z, x);
      const headland = station
        ? 0.088 * Math.sin(angle * 3 + cx) + 0.046 * Math.cos(angle * 5 + cz)
        : 0;
      const d = (Math.hypot(x, z * 1.1) / r) * (1 + headland);
      const h = peak * (1.06 - d + (m - 0.56) * 1.03);
      return T.MathUtils.lerp(9, h, clearing(x, z));
    }
    if (!far) {
      const edge = Math.floor(size / 4);
      for (let j = -edge; j <= edge; j++) {
        for (let i = -edge; i <= edge; i++) {
          const u = Math.floor(cx / 2) + i + resolution / 2;
          const v = Math.floor(cz / 2) + j + resolution / 2;
          const h = elevation(2 * u + 1 - resolution - cx, 2 * v + 1 - resolution - cz);
          const index = v * resolution + u;
          seabed[index] = Math.max(seabed[index]!, 255 * T.MathUtils.clamp(1 + h / 9, 0, 1));
        }
      }
    }
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i),
        z = attr.getZ(i),
        wx = x + cx,
        wz = z + cz;
      const grain = hash(i, cx);
      const y = elevation(x, z);
      const runway = clearing(x, z);
      attr.setY(i, y);
      const turf = noise(wx / 19, wz / 19);
      shade
        .copy(rock)
        .lerp(vegetation, far ? 0.15 : turf)
        .lerp(beach, 1 - T.MathUtils.smoothstep(y, 1.1, biome === "greenhouse" ? 6 : 4));
      if (far) shade.lerp(snow, T.MathUtils.smoothstep(y + grain * 40, peak * 0.71, peak * 0.94));
      shade.multiplyScalar(1.26 + grain * 0.65);
      colors.push(shade.r, shade.g, shade.b);
      if (far || y < 0 || runway < 0.48) continue;
      if (station && Math.abs(x * cos + z * sin - RUNWAY.offset) < 20) continue;
      const tree = y > 4 && grain < 0.22 && turf > 0.25;
      if (!tree && grain > (y < 2.5 ? 0.108 : 0.045)) continue;
      const k = hash(i + 37, cz);
      dummy.position.set(wx, y - (tree ? 1 : 0.3), wz);
      dummy.rotation.set(tree ? 0 : k, grain * 40, tree ? k * 0.12 - 0.06 : grain);
      if (tree) dummy.scale.set(1.3 + k * 1.6, 5 + k * 9, 1.4 + k * 1.5);
      else dummy.scale.set(1 + k * 5, 1 + k * 4, 1 + k * 3);
      dummy.updateMatrix();
      (tree ? pines : stones).push(dummy.matrix.clone());
    }
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const land = new T.Mesh(geo, terrain);
    land.position.set(cx, 0, cz);
    land.receiveShadow = true;
    scene.add(land);
  }

  OVERWORLD_NODES.forEach((n) => {
    island(n.x, n.y, 136, n.station === "greenhouse" ? 31 : n.station === "antenna" ? 52 : 43, n);
    buildStation(scene, n);
  });
  for (const [x, z, r, h] of OUTER_ISLANDS) {
    // Leave new stations a full runway and clear approaches when scenery overlaps.
    if (OVERWORLD_NODES.every((n) => Math.hypot(x - n.x, z - n.y) > r + 148)) island(x, z, r, h);
  }
  for (let i = 0; i < 22; i++) {
    const a = (i * Math.PI) / 11;
    const d = 1650 + hash(i, 82) * 440;
    island(
      Math.round(Math.sin(a) * d),
      Math.round(Math.cos(a) * d),
      420 + hash(i, 13) * 260,
      85 + hash(i, 88) * 105,
    );
  }

  // Crossed foliage planes give the crowns depth from every flight direction.
  const fir = new T.TextureLoader().load(CAMPUS_IMAGES.fir);
  fir.colorSpace = T.SRGBColorSpace;
  const pine = mergeGeometries(
    [0, 1, 2].map((i) => {
      const crown = new T.PlaneGeometry(2.28, 1).translate(0, 0.5, 0).rotateY((i * Math.PI) / 3);
      // Bias lighting toward the sky to avoid alternating dark/light vertical faces.
      const normals = crown.getAttribute("normal");
      for (let j = 0; j < normals.count; j++) normals.setXYZ(j, 0, 1, 0);
      return crown;
    }),
  );
  const foliage = new T.MeshLambertMaterial({ map: fir, alphaTest: 0.34, side: T.DoubleSide });
  const stone = new T.MeshStandardMaterial({ map: surface, roughness: 0.92 });
  for (const [matrices, geometry, base, material] of [
    [pines, pine, 0xc5eaf0, foliage],
    [stones, new T.DodecahedronGeometry(1), 0xb6aca4, stone],
  ] as const) {
    const instances = new T.InstancedMesh(geometry, material, matrices.length);
    const color = new T.Color();
    matrices.forEach((m, i) => {
      instances.setMatrixAt(i, m);
      instances.setColorAt(i, color.setHex(base).multiplyScalar(0.51 + hash(i, 77) * 0.94));
    });
    instances.castShadow = instances.receiveShadow = true;
    scene.add(instances);
  }
  const shallows = new T.DataTexture(seabed, resolution, resolution, T.RedFormat);
  shallows.magFilter = shallows.minFilter = T.LinearFilter;
  shallows.needsUpdate = true;
  return shallows;
}

function buildStation(scene: T.Scene, node: OverworldNode) {
  const group = new T.Group();
  group.position.set(node.x, 9, node.y);
  group.rotation.y = -runwayHeading(node);
  scene.add(group);
  addAirstrip(group, node);
  // Merge static architecture into a single draw per site.
  const parts: T.BufferGeometry[] = [];
  const trim = { dome: 0xcb4e27, industrial: 0xc44523, antenna: 0x536478, greenhouse: 0x527866 }[
    node.station
  ];
  function part(g: T.BufferGeometry, color: number, px: number, py: number, pz: number) {
    const geom = g.index ? g.toNonIndexed() : g;
    geom.translate(px, py, pz);
    const rgb = new T.Color(color);
    const count = geom.getAttribute("position").count,
      colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(colors, 3 * i);
    geom.setAttribute("color", new T.BufferAttribute(colors, 3));
    parts.push(geom);
  }
  const box = (w: number, h: number, d: number, col: number, a: number, b: number, c: number) =>
    part(new T.BoxGeometry(w, h, d), col, a, b, c);
  const cylinder = (r: number, h: number, col: number, a: number, b: number, c: number) =>
    part(new T.CylinderGeometry(r, r, h, 20), col, a, b, c);
  box(78, 0.42, 104, 0x827f74, 0, 0, 0);
  box(RUNWAY.width + 3, 0.36, RUNWAY.length, 0x5c5a52, RUNWAY.offset, 0.19, 0);
  // Apron slabs, taxi guides, a corrugated maintenance hangar and windsock.
  for (let k = -5; k <= 5; k++) box(52, 0.012, 0.07, 0x514f49, 13, 0.214, k * 9);
  for (const z of [-15, 15]) box(22, 0.025, 0.25, 0xf8c75f, -1, 0.23, z);
  box(26, 8, 14, 0x85939a, 15, 4, 46);
  box(24, 7, 14.2, 0x394955, 15, 3.5, 46);
  for (let i = 0; i < 13; i++) box(0.15, 7, 14.3, 0x657680, 3 + i * 2, 3.5, 46);
  for (const side of [-1, 1])
    part(
      new T.BoxGeometry(14.1, 0.4, 15).rotateZ(-side * 0.19),
      0x4e616c,
      15 + side * 6.8,
      9.2,
      46,
    );
  cylinder(0.09, 7, 0xffffff, -9, 3.5, 49);
  for (let k = 0; k < 5; k++)
    part(
      new T.CylinderGeometry(0.51 - 0.06 * k, 0.45 - 0.06 * k, 0.78, 12).rotateZ(1.38),
      k % 2 ? 0xfff5df : 0xe14524,
      -9 + k * 0.73,
      7 - k * 0.14,
      49,
    );
  for (let j = 0; j < 3; j++) {
    const cx = 11 + j * 4,
      cz = -31 + j * 31;
    const ht = j === 1 ? 13 : 8;
    box(29, ht, 19, 0xb9b7a9, cx, ht / 2, cz);
    box(30, 0.8, 20, 0x535b60, cx, ht + 0.4, cz);
    box(29.5, 1.1, 19.5, trim, cx, ht - 1, cz);
    for (let floor = 3; floor < ht - 1; floor += 3) {
      box(29.3, 1.6, 19.3, 0x25414b, cx, floor, cz);
    }
    for (let k = -4; k <= 4; k++) box(29.65, ht - 1, 0.14, 0xa4adb1, cx, ht / 2, cz + k * 2.2);
    box(29.78, 0.32, 19.85, 0x657783, cx, 0.46, cz);
    box(29.8, 0.14, 19.8, 0xdce2df, cx, ht - 1.61, cz);
    box(29.6, 0.18, 19.75, 0x73858e, cx, 2.13, cz);
    for (let k = -3; k <= 3; k++) box(0.36, ht - 1, 19.6, 0xd7d6c8, cx + k * 4, ht / 2, cz);
    for (let k = 0; k < 3; k++) box(3, 1.4, 3, 0xabb4b5, cx + 8, ht + 1.32, cz - 5 + k * 5);
    if (node.station === "greenhouse" && node.levelId !== "bio-3-2")
      part(new T.SphereGeometry(8, 18, 10), 0x6c9da2, cx, ht, cz);
  }
  const white = 0xeee8d6;
  // The tower sits beyond the apron, clear of the chase camera on rollout.
  const towerX = 34;
  cylinder(3.3, 21, white, towerX, 10.5, 30);
  for (const y of [2, 14, 18]) cylinder(3.35, 0.7, trim, towerX, y, 30);
  for (let j = 0; j < 10; j++) {
    const angle = (j * Math.PI) / 5;
    cylinder(0.125, 3.1, white, towerX + 4.55 * Math.cos(angle), 22, 30 + 4.55 * Math.sin(angle));
  }
  cylinder(5.15, 1.1, trim, towerX, 20, 30);
  cylinder(4.6, 3, 0x263e4c, towerX, 22, 30);
  cylinder(5.1, 0.85, white, towerX, 23.7, 30);
  cylinder(0.18, 9, 0xb3b6b6, towerX, 28, 30);
  if (node.levelId === "bio-3-2") {
    for (const z of [-31, 0, 31]) {
      const y = z === 0 ? 14 : 9;
      const cx = 15 + (z * 4) / 31;
      box(24, 4, 15, white, cx, y + 2, z);
      box(24.1, 1.1, 15.1, 0x128c99, cx, y + 3.1, z);
      for (const x of [cx - 6, cx + 6]) {
        cylinder(5.2, 1.5, 0x356273, x, y + 4.7, z);
        cylinder(4.65, 1.55, 0x193444, x, y + 4.7, z);
        for (let j = 0; j < 4; j++)
          part(
            new T.BoxGeometry(8.6, 0.45, 1.12).rotateX(0.34).rotateY((j * Math.PI) / 4),
            0x91bec0,
            x,
            y + 5.61,
            z,
          );
        cylinder(1.22, 1.1, white, x, y + 5.73, z);
      }
    }
  } else if (node.station === "greenhouse") {
    for (const z of [-31, 0, 31]) {
      const y = z === 0 ? 13 : 8;
      for (let i = 0; i < 6; i++) {
        part(
          new T.TorusGeometry(8.1, 0.135, 5, 32).rotateY((i * Math.PI) / 6),
          0xb9ddd0,
          15 + (z * 4) / 31,
          y,
          z,
        );
      }
    }
  }
  if (node.levelId === "phys-2-2") {
    for (const x of [6, 21]) {
      for (const z of [-36, -17, 0, 17, 36]) cylinder(0.78, 18, trim, x, 9, z);
      box(2.8, 1, 78, 0x153653, x, 18, 0);
      for (const s of [-1, 1]) box(0.32, 0.2, 78, 0x67e1ec, x + s, 18.56, 0);
      for (let k = 0; k < 3; k++) {
        const z = (x === 6 ? -28 : 7) + k * 8;
        box(2.8, 2.5, 7.8, white, x, 19.85, z);
        box(2.93, 1, 7.9, 0x245670, x, 20, z);
      }
    }
  }
  if (node.levelId === "chem-1-3") {
    for (const z of [-30, 30]) {
      cylinder(7, 13, 0xb8dbde, 14, 15, z);
      for (const h of [12, 18, 21]) cylinder(7.18, 0.8, 0x18869c, 14, h, z);
      part(new T.SphereGeometry(7, 20, 10).scale(1, 0.36, 1), white, 14, 21, z);
    }
  }
  if (node.levelId === "phys-2-3") {
    // Paired orange and blue counterweights echo the rotor in the lab.
    cylinder(9.7, 2, 0x24455a, 15, 14.6, 0);
    cylinder(2.7, 11, white, 15, 19, 0);
    for (const angle of [0.45, -0.45])
      part(new T.TorusGeometry(12, 0.78, 8, 48).rotateX(Math.PI / 2 + angle), 0xbed6d7, 15, 22, 0);
    box(21, 1.6, 2.1, 0x233e51, 15, 22, 0);
    for (const s of [-1, 1]) {
      cylinder(3.2, 7, white, 15 + s * 10, 22, 0);
      cylinder(3.34, 3.8, s < 0 ? 0xf17b33 : 0x128abd, 15 + s * 10, 24, 0);
    }
  } else if (node.station === "dome") {
    part(new T.SphereGeometry(6.8, 20, 14), white, 10, 16, 0);
    cylinder(7, 1.3, trim, 10, 14, 0);
  }
  if (node.station === "antenna" && node.levelId !== "phys-2-2") {
    cylinder(1, 14, white, 12, 20, 0);
    part(
      new T.SphereGeometry(10, 28, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5)
        .scale(1, 0.4, 1)
        .rotateZ(0.53),
      white,
      12,
      29,
      0,
    );
    cylinder(0.42, 7, trim, 12, 30, 0);
  }
  if (node.station === "industrial" && node.levelId !== "chem-1-3")
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 7; j++) cylinder(1.7, 4, j % 2 ? white : trim, i * 6, 2 + j * 4, -14);
  for (let i = 0; i < 4; i++) {
    const z = -44 + i * 7;
    cylinder(2.7, 7, white, -7, 3.5, z);
    for (const y of [0.5, 2, 4, 6.96]) cylinder(2.74, 0.09, 0x717a7f, -7, y, z);
    cylinder(2.8, 0.45, 0x5b676e, -7, 0.46, z);
    cylinder(0.7, 0.27, 0x616e75, -7, 7.1, z);
    for (const dx of [-0.27, 0.27]) cylinder(0.041, 7.4, 0x4a535a, -9.77, 3.9, z + dx);
    for (let j = 0; j < 18; j++) box(0.048, 0.053, 0.58, 0x60686e, -9.77, 0.62 + j * 0.4, z);
    cylinder(2.75, 0.8, trim, -7, 5.6, -44 + i * 7);
  }
  const mesh = new T.Mesh(
    mergeGeometries(parts),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 }),
  );

  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
}
