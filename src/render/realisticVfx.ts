import * as T from "three";
import { retain } from "./sharedResources.ts";
import { Bolt, plume } from "./particleShaders.ts";
import type { LevelDefinition, SpillMatter } from "../engine/types.ts";
import { benchAt, counterHeight } from "./labRoom.ts";

interface PuffSprite {
  data: T.Vector4;
  sprite: T.Sprite;
  mat: T.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  gravity: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  startOpacity: number;
  spin: number;
  aspect: number;
  flame: boolean;
  phase: number;
  colorStart: T.Color;
  colorEnd: T.Color;
}

interface DebrisPiece {
  mesh: T.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  maxAge: number;
  restitution: number;
}

interface ShockwaveRing {
  mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  mat: T.MeshBasicMaterial;
  age: number;
  duration: number;
  maxRadius: number;
}

interface ScorchDecal {
  mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  mat: T.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

const blastWhite = new T.Color(6, 4, 2);
const blastHot = new T.Color(5, 2.25, 0.45);
const blastCool = new T.Color(1.7, 0.49, 0.085);
const blastFade = new T.Color(0.15, 0.026, 0.009);
const flameBase = new T.Color(1.52, 0.89, 0.056);
const flameTip = new T.Color(1.06, 0.145, 0.004);
const sparkBase = new T.Color(6.4, 3.8, 0.95);
const sparkTip = new T.Color(1.5, 0.3, 0.05);
// Shared topology for an uneven wet film, its rounded edge and scattered
// satellite drops. All lobes of one spill draw in a single pass.
function filmGeometry() {
  const points: number[] = [],
    faces: number[] = [];
  for (let lobe = 0; lobe < 18; lobe++) {
    const a = 1 + 2.4 * lobe;
    const dx = lobe ? Math.cos(a) * (0.89 + 0.082 * Math.sin(a * 7)) : 0;
    const dz = lobe ? Math.sin(a) * (0.91 + 0.115 * Math.sin(a * 3)) : 0;
    const n = lobe ? 12 : 112;
    const offset = points.length / 3;
    for (const [row, f] of [0, 0.45, 0.87, 0.977, 1].entries()) {
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2;
        const size = lobe
          ? 0.036 + 0.022 * Math.sin(a)
          : 0.76 +
            0.121 * Math.sin(t * 3 + 1) +
            0.061 * Math.sin(t * 7 - a) +
            0.039 * Math.cos(t * 13 + a) +
            0.02 * Math.sin(t * 21);
        const h = row === 4 ? 0 : row === 3 ? 0.004 : 0.007 + 0.0016 * Math.sin(t * 6 + a) * f;
        points.push(dx + f * size * Math.cos(t), h, dz + f * size * Math.sin(t));
        if (row) {
          const i = offset + row * n + k,
            j = offset + row * n + ((k + 1) % n);
          faces.push(i - n, j, i, i - n, j - n, j);
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

function wetFilm(geometry: T.BufferGeometry, time: T.Uniform<number>) {
  const mat = new T.MeshPhysicalMaterial({
    roughness: 0.065,
    ior: 1.34,
    clearcoat: 1,
    clearcoatRoughness: 0.026,
    envMapIntensity: 1.65,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wetTime = time;
    shader.vertexShader =
      "varying vec3 filmPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfilmPoint=position;",
      );
    shader.fragmentShader =
      "varying vec3 filmPoint; uniform float wetTime;\n" +
      shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `
      #include <normal_fragment_maps>
      vec2 d=filmPoint.xz-vec2(.14,-.08);
      float phase=length(d)*47.-wetTime*3.5;
      vec2 ripple=.019*sin(phase)*d/max(.01,length(d))+.009*cos(31.*d+wetTime);
      normal=normalize(normal+mat3(viewMatrix)*vec3(ripple.x,0.,ripple.y));
      float rim=1.-smoothstep(.001,.006,filmPoint.y);
      diffuseColor.rgb*=1.-.57*rim;
      diffuseColor.a+=rim*.2;
    `,
        )
        .replace(
          "#include <clearcoat_normal_fragment_maps>",
          "#include <clearcoat_normal_fragment_maps>\nclearcoatNormal=normal;",
        );
  };
  const film = new T.Mesh(geometry, mat);
  film.receiveShadow = true;
  film.renderOrder = 1;
  return film;
}

function powderGeometry() {
  const points: number[] = [];
  const faces: number[] = [];
  // Central dry granular powder/sand mound + 16 scattered satellite mini-mounds
  const mounds: [number, number, number, number][] = [[0, 0, 0.72, 0.068]];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.39996 + 0.4;
    const dist = 0.44 + (i % 4) * 0.12 + 0.05 * Math.sin(i * 3.1);
    const rad = 0.055 + (i % 3) * 0.025;
    const h = 0.014 + (i % 3) * 0.008;
    mounds.push([Math.cos(a) * dist, Math.sin(a) * dist, rad, h]);
  }
  const n = 18;
  for (let mIdx = 0; mIdx < mounds.length; mIdx++) {
    const [cx, cz, rad, peakH] = mounds[mIdx]!;
    const offset = points.length / 3;
    const rings = mIdx === 0 ? [0, 0.28, 0.58, 0.84, 1] : [0, 0.55, 1];
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const f = rings[rIdx]!;
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2;
        const wobble =
          1 +
          0.16 * Math.sin(t * 3 + mIdx * 1.7) +
          0.09 * Math.cos(t * 5 - mIdx * 2.3) +
          0.05 * Math.sin(t * 9 + mIdx);
        const r = f * rad * wobble;
        const profile = Math.max(0, (1 - f * f) ** 1.35);
        const grain = f > 0 && f < 1 ? 0.005 * Math.sin(k * 7 + rIdx * 5 + mIdx * 3) : 0;
        const y = f === 1 ? 0 : peakH * profile + Math.max(0, grain);
        points.push(cx + r * Math.cos(t), y, cz + r * Math.sin(t));
        if (rIdx > 0) {
          const i = offset + rIdx * n + k;
          const j = offset + rIdx * n + ((k + 1) % n);
          faces.push(i - n, j, i, i - n, j - n, j);
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

function powderPile(geometry: T.BufferGeometry) {
  const mat = new T.MeshStandardMaterial({
    roughness: 0.98,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.98,
  });
  const mesh = new T.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function shardsGeometry() {
  // Cluster of 16 angular 3D solid ceramic/crystal chunks resting on y = 0
  const points: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.39996 + 0.15;
    const dist = i === 0 ? 0.05 : 0.14 + Math.sqrt(i / 16) * 0.62;
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist;
    const sx = (i < 4 ? 0.075 : 0.038) * (0.75 + 0.45 * ((i * 37) % 10) * 0.1);
    const sz = sx * (0.65 + 0.55 * ((i * 53) % 10) * 0.1);
    const sy = (i < 4 ? 0.052 : 0.026) * (0.7 + 0.5 * ((i * 19) % 10) * 0.1);
    const yaw = i * 1.47;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const base = points.length / 3;
    // Irregular 5-sided faceted prism/pyramid chunk sitting flat on floor
    const sides = 5;
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const rScale = 0.8 + 0.35 * Math.sin(k * 2.7 + i);
      const lx = Math.cos(ang) * sx * rScale;
      const lz = Math.sin(ang) * sz * rScale;
      points.push(cx + lx * cosY - lz * sinY, 0.002, cz + lx * sinY + lz * cosY);
    }
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2 + 0.25;
      const rScale = 0.42 + 0.28 * Math.cos(k * 3.1 + i * 2);
      const lx = Math.cos(ang) * sx * rScale;
      const lz = Math.sin(ang) * sz * rScale;
      const topH = sy * (0.72 + 0.38 * Math.sin(k * 1.9 + i));
      points.push(cx + lx * cosY - lz * sinY, topH, cz + lx * sinY + lz * cosY);
    }
    const apex = base + sides * 2;
    points.push(cx + sx * 0.08 * cosY, sy * 1.08, cz + sx * 0.08 * sinY);
    for (let k = 0; k < sides; k++) {
      const next = (k + 1) % sides;
      const b0 = base + k;
      const b1 = base + next;
      const t0 = base + sides + k;
      const t1 = base + sides + next;
      faces.push(b0, b1, t1, b0, t1, t0);
      faces.push(t0, t1, apex);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

function solidDebris(geometry: T.BufferGeometry) {
  const mat = new T.MeshStandardMaterial({
    roughness: 0.44,
    metalness: 0.16,
    flatShading: true,
    transparent: true,
    opacity: 1,
  });
  const mesh = new T.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function frostPatch(geometry: T.BufferGeometry) {
  const mat = new T.MeshPhysicalMaterial({
    color: "#d4f3ff",
    emissive: "#69cfff",
    emissiveIntensity: 0.14,
    roughness: 0.54,
    metalness: 0.05,
    clearcoat: 0.38,
    clearcoatRoughness: 0.45,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const mesh = new T.Mesh(geometry, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

export type FloorResidueMesh = T.Mesh<
  T.BufferGeometry,
  T.MeshStandardMaterial | T.MeshPhysicalMaterial
>;

const cloudTextures = new Map<string, T.CanvasTexture>();
function makeSoftCloudTexture(
  kind: "smoke" | "fire" | "spark" | "scorch" | "tongue" | "glint" | "ice" | "drop",
): T.CanvasTexture {
  const cached = cloudTextures.get(kind);
  if (cached) return cached;
  const size = kind === "fire" || kind === "smoke" || kind === "tongue" ? 256 : 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const half = size / 2;

  if (kind === "ice") {
    const facet = ctx.createLinearGradient(0, 0, size, 0);
    facet.addColorStop(0, "#b4f1ff");
    facet.addColorStop(0.49, "#ffffff");
    facet.addColorStop(0.5, "#4ba2df");
    facet.addColorStop(1, "#deffff");
    ctx.fillStyle = facet;
    ctx.beginPath();
    ctx.moveTo(half, 3);
    ctx.lineTo(size - 15, half);
    ctx.lineTo(half, size - 3);
    ctx.lineTo(15, half);
    ctx.fill();
  } else if (kind === "drop") {
    const lens = ctx.createRadialGradient(half, half, 2, half, half, half);
    lens.addColorStop(0, "#ffffff86");
    lens.addColorStop(0.62, "#ffffffcc");
    lens.addColorStop(0.74, "#99bada");
    lens.addColorStop(0.79, "#ffffff00");
    ctx.fillStyle = lens;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(half * 0.74, half * 0.7, 12, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "glint") {
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.15, "#ffffffef");
    g.addColorStop(0.47, "#ffffff52");
    g.addColorStop(1, "#ffffff00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else if (kind === "spark") {
    const g = ctx.createRadialGradient(half, half, 1, half, half, half);
    g.addColorStop(0, "rgba(255,255,245,1)");
    g.addColorStop(0.22, "rgba(255,220,130,0.95)");
    g.addColorStop(0.6, "rgba(255,120,25,0.4)");
    g.addColorStop(1, "rgba(255,60,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else if (kind === "scorch") {
    const g = ctx.createRadialGradient(half, half, 4, half, half, half);
    g.addColorStop(0, "rgba(12,11,10,0.88)");
    g.addColorStop(0.42, "rgba(22,20,18,0.68)");
    g.addColorStop(0.75, "rgba(35,32,28,0.22)");
    g.addColorStop(1, "rgba(35,32,28,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    // Irregular soot tendrils
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.sin(i * 3.1) * 0.2;
      const dist = 14 + (i % 5) * 8;
      const r = 10 + (i % 4) * 5;
      const sg = ctx.createRadialGradient(
        half + Math.cos(a) * dist,
        half + Math.sin(a) * dist,
        1,
        half + Math.cos(a) * dist,
        half + Math.sin(a) * dist,
        r,
      );
      sg.addColorStop(0, "rgba(15,13,12,0.34)");
      sg.addColorStop(1, "rgba(15,13,12,0)");
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(half + Math.cos(a) * dist, half + Math.sin(a) * dist, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Domain-warped value noise with a directional lighting gradient. The
    // low frequencies shape rolls of smoke, finer octaves erode their edges.
    const data = ctx.createImageData(size, size);
    let seed = 937;
    const table = Float32Array.from(
      { length: 4096 },
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    const hash = (x: number, y: number) => table[(x + 64 * y) & 4095]!;
    function noise(x: number, y: number) {
      const i = Math.floor(x),
        j = Math.floor(y);
      const a = T.MathUtils.smoothstep(x - i, 0, 1),
        b = T.MathUtils.smoothstep(y - j, 0, 1);
      return T.MathUtils.lerp(
        T.MathUtils.lerp(hash(i, j), hash(i + 1, j), a),
        T.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), a),
        b,
      );
    }
    const fire = kind === "fire";
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = x / half - 1,
          v = y / half - 1;
        const a = u + noise(u * 3, v * 2) * 0.48,
          b = v + noise(8 + u * 2, v * 3) * 0.42;
        let n = 0;
        for (let f = 2; f <= 64; f *= 2) n += ((noise(a * f, b * f) - 0.5) * 2) / f;
        // An asymmetric, tapered envelope keeps the bright heart low.
        // The same turbulence breaks up the edges of the rising tongues.
        if (kind === "tongue") {
          const curl = u + 0.19 * Math.sin(v * 5 + 0.8) + 0.32 * n;
          const width = 0.46 + 0.37 * v;
          const heat = 1 - Math.hypot(curl / width, v - 0.15) + 0.43 * n;
          const k = 4 * (x + size * y);
          data.data[k] = 255;
          data.data[k + 1] = 75 + 176 * T.MathUtils.smoothstep(heat, 0, 0.73);
          data.data[k + 2] = 12 + 110 * T.MathUtils.smoothstep(heat, 0.36, 0.96);
          data.data[k + 3] =
            255 *
            T.MathUtils.smoothstep(heat, -0.24, 0.12) *
            T.MathUtils.smoothstep(1 - Math.max(Math.abs(u), Math.abs(v)), 0, 0.22);
          continue;
        }
        const density = 1 - Math.hypot(u, v) + n * 0.45;
        const feather = T.MathUtils.smoothstep(1 - Math.hypot(u, v), 0, 0.27);
        const opacity = feather * T.MathUtils.smoothstep(density, 0.035, fire ? 0.36 : 0.56);
        const k = 4 * (x + size * y);
        const light = 197 + 72 * n - 44 * v - 22 * u;
        data.data[k] = fire ? 255 : light;
        data.data[k + 1] = fire ? 78 + density * 194 : light;
        data.data[k + 2] = fire ? 12 + density ** 2 * 174 : light;
        data.data[k + 3] = opacity * 255;
      }
    ctx.putImageData(data, 0, 0);
  }

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  cloudTextures.set(kind, retain(tex));
  return tex;
}

/**
 * Photorealistic 3D VFX manager:
 * - Layered fireballs, dark billowing smoke columns, shockwave rings, dynamic flash lights
 * - Tumbling borosilicate glass shards & incandescent embers bouncing off the floor
 * - Soft steam wisps, pressurized CO2 extinguisher vapor, and persistent charred scorch decals
 */
export class RealisticVfxSystem {
  private readonly smokeTex = makeSoftCloudTexture("smoke");
  private readonly tongueTex = makeSoftCloudTexture("tongue");
  private readonly fireTex = makeSoftCloudTexture("fire");
  private readonly iceTex = makeSoftCloudTexture("ice");
  private readonly dropTex = makeSoftCloudTexture("drop");
  private readonly glintTex = makeSoftCloudTexture("glint");
  private readonly sparkTex = makeSoftCloudTexture("spark");
  private readonly scorchTex = makeSoftCloudTexture("scorch");

  private readonly shardGeo = new T.TetrahedronGeometry(0.055, 0);
  private readonly sparkStreakGeo = new T.BoxGeometry(0.024, 0.024, 0.24);
  private readonly glassShardMat = new T.MeshPhysicalMaterial({
    color: "#e6f2f6",
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.62,
  });
  // Each write replaces a complete scattering of fragments, with a fixed
  // instance buffer and scratch transform. No object creation on impact.
  private readonly fragments = new T.InstancedMesh(this.shardGeo, this.glassShardMat, 48 * 18);
  private readonly shardTransform = new T.Object3D();
  private fragmentCursor = 0;
  private readonly emberMat = new T.MeshBasicMaterial({
    color: new T.Color(7.2, 3.85, 0.85),
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  private readonly shockGeo = new T.RingGeometry(0.73, 1, 96, 8);
  private readonly scorchGeo = new T.PlaneGeometry(1, 1);

  private readonly foamGeo = new T.SphereGeometry(1, 10, 7);
  private readonly foamMat = new T.MeshPhysicalMaterial({
    color: "#ffffff",
    roughness: 0.17,
    clearcoat: 0.96,
    transparent: true,
    opacity: 0.71,
  });
  private readonly foam: { mesh: T.InstancedMesh; age: number }[] = [];
  private readonly foamTint = new T.Color();
  private readonly matrix = new T.Matrix4();
  private readonly jetDir = new T.Vector3();
  private readonly jetPoint = new T.Vector3();
  private readonly time = new T.Uniform(0);
  private readonly fire = new T.Vector4(0, 0, 0, 0);
  private readonly bolts = Array.from({ length: 12 }, () => new Bolt());
  private nextBolt = 0;
  private readonly filmGeo = filmGeometry();
  private readonly powderGeo = powderGeometry();
  private readonly shardsGeo = shardsGeometry();
  private readonly films = Array.from({ length: 48 }, () => wetFilm(this.filmGeo, this.time));
  private readonly powders = Array.from({ length: 24 }, () => powderPile(this.powderGeo));
  private readonly solidChunks = Array.from({ length: 24 }, () => solidDebris(this.shardsGeo));
  private readonly frosts = Array.from({ length: 16 }, () => frostPatch(this.filmGeo));
  private readonly spareFilms = [...this.films];
  private readonly sparePowders = [...this.powders];
  private readonly spareSolidChunks = [...this.solidChunks];
  private readonly spareFrosts = [...this.frosts];
  private readonly spareFoam: T.InstancedMesh[] = Array.from({ length: 4 }, () => {
    const mesh = new T.InstancedMesh(this.foamGeo, this.foamMat, 280);
    // Allocate instanceColor before compile so even the first spill uses
    // the warmed shader and buffer layout.
    mesh.setColorAt(0, this.foamMat.color);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    return mesh;
  });
  private readonly spareDebris: DebrisPiece[] = Array.from({ length: 192 }, () => ({
    mesh: this.fragments,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    age: 0,
    maxAge: 0,
    restitution: 0,
  }));
  private readonly spareShards: T.Mesh[] = Array.from(
    { length: 96 },
    () => new T.Mesh(this.shardGeo, this.glassShardMat),
  );
  private readonly spareSparks: T.Mesh[] = Array.from(
    { length: 96 },
    () => new T.Mesh(this.sparkStreakGeo, this.emberMat),
  );
  // Pool the simulation record alongside its sprite. Hidden sprites stay mounted
  // so steady emitters never splice children out of the scene graph.
  private readonly spareSprites: PuffSprite[] = Array.from({ length: 384 }, (_, i) => {
    const mat = new T.SpriteMaterial({
      map: [this.fireTex, this.sparkTex, this.smokeTex][i % 3]!,
      transparent: true,
      depthWrite: false,
    });
    const data = new T.Vector4(0, 0, 0, 0);
    plume(mat, data, this.fire);
    const sprite = new T.Sprite(mat);
    sprite.visible = false;
    return {
      sprite,
      data,
      mat,
      colorStart: new T.Color(),
      colorEnd: new T.Color(),
      vx: 0,
      vy: 0,
      vz: 0,
      drag: 0,
      gravity: 0,
      age: 0,
      maxAge: 0,
      startScale: 0,
      endScale: 0,
      startOpacity: 0,
      spin: 0,
      phase: 0,
      aspect: 1,
      flame: false,
    };
  });
  private readonly spareScorches: ScorchDecal["mesh"][] = Array.from(
    { length: 40 },
    () =>
      new T.Mesh(
        this.scorchGeo,
        new T.MeshBasicMaterial({
          map: this.scorchTex,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      ),
  );
  private waveIndex = 0;
  private readonly shockwaves: ShockwaveRing[] = Array.from({ length: 12 }, () => {
    const mesh = new T.Mesh(
      this.shockGeo,
      new T.MeshBasicMaterial({
        color: "#fff0d4",
        vertexColors: true,
        transparent: true,
        opacity: 0.65,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    return { mesh, mat: mesh.material, age: 0, duration: 0, maxRadius: 0 };
  });
  private readonly standby = new T.Group();
  private readonly puffs: PuffSprite[] = [];
  private readonly debris: DebrisPiece[] = [];
  private readonly pooledFlashes: T.PointLight[] = [];
  private flashIdx = 0;
  private readonly scorches: ScorchDecal[] = [];

  private readonly fireSpawnAccum = new Map<string, number>();
  private readonly steamClock = new Map<string, number>();
  private readonly sootClock = new Map<string, number>();
  private readonly jetClock = new Map<string, number>();

  setFireLight(light?: T.PointLight) {
    if (light) {
      const p = light.getWorldPosition(this.jetPoint);
      this.fire.set(p.x, p.y, p.z, light.intensity * 0.12);
    } else this.fire.w = 0;
  }
  constructor(
    private readonly scene: T.Scene,
    private readonly level?: LevelDefinition,
  ) {
    for (const bolt of this.bolts) scene.add(bolt.mesh);
    this.fragments.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.fragments.frustumCulled = false;
    this.fragments.count = 0;
    this.fragments.renderOrder = 2;
    this.fragments.receiveShadow = true;
    this.scene.add(this.fragments);
    this.foamMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
        float film=pow(1.0-abs(dot(normal,normalize(vViewPosition))),2.0);
        outgoingLight+=vec3(0.48,0.54,0.62)*film;
        diffuseColor.a+=film*0.27;
        #include <opaque_fragment>
      `,
      );
    };
    // Hidden batches are still included in renderer.compile. Moving a pooled
    // object into the live scene detaches it from this group automatically.
    this.standby.visible = false;
    this.standby.matrixWorldAutoUpdate = false;
    this.scene.add(this.standby);
    this.standby.add(
      ...this.films,
      ...this.powders,
      ...this.solidChunks,
      ...this.frosts,
      ...this.spareFoam,
      ...this.spareScorches,
      this.spareShards[0]!,
      this.spareSparks[0]!,
    );
    for (const wave of this.shockwaves) this.scene.add(wave.mesh);
    for (const p of this.spareSprites) this.scene.add(p.sprite);
    const pos = this.shockGeo.getAttribute("position");
    const rgba = new T.BufferAttribute(new Float32Array(4 * pos.count), 4);
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      rgba.setXYZW(
        i,
        1,
        1,
        1,
        Math.exp(-((r - 0.94) ** 2) / 0.0016) + 0.15 * Math.sin((Math.PI * (r - 0.73)) / 0.27),
      );
    }
    this.shockGeo.setAttribute("color", rgba);
    // Pre-allocate pooled flash lights to avoid WebGL shader recompilation hitches on explosion!
    for (let i = 0; i < 2; i++) {
      const l = new T.PointLight("#ffbe6b", 0, 14, 1.8);
      this.scene.add(l);
      this.pooledFlashes.push(l);
    }
  }

  warmup(renderer: T.WebGLRenderer) {
    for (const texture of [
      this.fireTex,
      this.tongueTex,
      this.smokeTex,
      this.sparkTex,
      this.glintTex,
      this.iceTex,
      this.dropTex,
      this.scorchTex,
    ])
      renderer.initTexture(texture);
  }
  acquireFilm() {
    const mesh = this.spareFilms.pop();
    if (mesh) this.scene.add(mesh);
    return mesh;
  }
  releaseFilm(mesh: ReturnType<typeof wetFilm>) {
    mesh.removeFromParent();
    this.spareFilms.push(mesh);
  }
  acquireResidue(matter: SpillMatter): FloorResidueMesh | undefined {
    const pool =
      matter === "powder"
        ? this.sparePowders
        : matter === "shards"
          ? this.spareSolidChunks
          : matter === "frost"
            ? this.spareFrosts
            : this.spareFilms;
    const mesh = pool.pop();
    if (mesh) this.scene.add(mesh);
    return mesh;
  }
  releaseResidue(matter: SpillMatter, mesh: FloorResidueMesh): void {
    mesh.removeFromParent();
    if (matter === "powder") this.sparePowders.push(mesh as ReturnType<typeof powderPile>);
    else if (matter === "shards")
      this.spareSolidChunks.push(mesh as ReturnType<typeof solidDebris>);
    else if (matter === "frost") this.spareFrosts.push(mesh as ReturnType<typeof frostPatch>);
    else this.spareFilms.push(mesh as ReturnType<typeof wetFilm>);
  }
  triggerDustCloud(x: number, y: number, z: number, color: string): void {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.45 + Math.random() * 1.15;
      this.addPuff({
        x: x + (Math.random() - 0.5) * 0.2,
        y: y + 0.06,
        z: z + (Math.random() - 0.5) * 0.2,
        vx: Math.cos(a) * spd,
        vy: 0.35 + Math.random() * 0.65,
        vz: Math.sin(a) * spd,
        drag: 2.2,
        gravity: -0.7,
        maxAge: 0.9 + Math.random() * 0.55,
        startScale: 0.16,
        endScale: 0.72,
        startOpacity: 0.62,
        colorStart: color,
        kind: "smoke",
        additive: false,
      });
    }
  }

  private addPuff(opts: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    drag?: number;
    gravity?: number;
    maxAge: number;
    startScale: number;
    endScale: number;
    startOpacity: number;
    colorStart: string | T.Color;
    colorEnd?: string | T.Color;
    kind: "smoke" | "fire" | "spark";
    additive?: boolean;
  }): void {
    const tex =
      opts.kind === "fire"
        ? opts.endScale < 1
          ? this.tongueTex
          : this.fireTex
        : opts.kind === "spark"
          ? this.sparkTex
          : this.smokeTex;
    const p = this.beginPuff(
      tex,
      opts.x,
      opts.y,
      opts.z,
      opts.startScale,
      opts.startOpacity,
      opts.colorStart,
      opts.colorEnd,
      opts.additive,
    );
    if (!p) return;
    p.vx = opts.vx;
    p.vy = opts.vy;
    p.vz = opts.vz;
    p.drag = opts.drag ?? 1.8;
    p.gravity = opts.gravity ?? 0.4;
    p.maxAge = opts.maxAge;
    p.endScale = opts.endScale;
    p.flame = opts.kind === "fire";
    if (p.flame && !opts.additive) p.sprite.renderOrder = 4;
  }

  private beginPuff(
    tex: T.Texture,
    x: number,
    y: number,
    z: number,
    scale: number,
    opacity: number,
    color: T.ColorRepresentation,
    end: T.ColorRepresentation = color,
    additive = false,
  ) {
    const p = this.spareSprites.pop();
    if (!p) return;
    const { sprite, mat } = p;
    p.colorStart.set(color);
    p.colorEnd.set(end);
    mat.map = tex;
    mat.color.copy(p.colorStart);
    mat.opacity = p.startOpacity = opacity;
    mat.blending = additive ? T.AdditiveBlending : T.NormalBlending;
    mat.rotation = Math.random() * Math.PI * 2;
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(scale);
    sprite.renderOrder = additive ? 5 : 3;
    sprite.visible = true;
    p.startScale = scale;
    p.age = 0;
    p.aspect = 1;
    p.flame = false;
    p.spin = (Math.random() - 0.5) * 2.25;
    p.phase = Math.random() * 6.28;
    const kind =
      tex === this.fireTex || tex === this.tongueTex
        ? 2
        : tex === this.smokeTex || tex === this.iceTex
          ? 1
          : 0;
    p.data.set(
      0,
      p.phase,
      kind,
      y >= counterHeight && this.level && benchAt(this.level, x, z) ? counterHeight : 0,
    );
    if (tex === this.sparkTex) p.colorStart.multiplyScalar(1.5);
    this.puffs.push(p);
    return p;
  }

  private addFlash(
    x: number,
    y: number,
    z: number,
    color: T.ColorRepresentation,
    peakIntensity: number,
  ): void {
    const light = this.pooledFlashes[this.flashIdx % this.pooledFlashes.length]!;
    this.flashIdx++;
    light.color.set(color);
    light.position.set(x, y, z);
    light.intensity = peakIntensity;
  }

  private scorchHeight(x: number, z: number) {
    return this.level && !benchAt(this.level, x, z) ? 0.004 : counterHeight + 0.037;
  }

  addScorch(x: number, y: number, z: number, size: number): void {
    // Ongoing burn damage refreshes one mark instead of evicting other debris.
    for (const sc of this.scorches) {
      const at = sc.mesh.position;
      if (Math.abs(at.y - y) < 0.02 && Math.hypot(at.x - x, at.z - z) < 0.22) {
        sc.age = 0;
        sc.mat.opacity = 0.78;
        return;
      }
    }
    const mesh = this.spareScorches.pop() ?? this.scorches.shift()!.mesh;
    const mat = mesh.material;
    mat.opacity = 0.78;
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(size);
    this.scene.add(mesh);
    this.scorches.push({ mesh, mat, age: 0, maxAge: 240 });
  }

  /** GTA-style layered chemical explosion: blinding flash + shockwave + fireball + thick dark smoke + hot sparks & glass debris. */
  triggerExplosion(x: number, y: number, z: number): void {
    // 1. Instantaneous pooled flash light bouncing off all lab steel & glass
    this.addFlash(x, y + 0.5, z, "#ffe2ad", 116);

    // 2. Rapidly expanding translucent blast shockwave ring
    this.wave(x, y + 0.12, z, 0xfff0d4, 0.32, 3.4);

    this.addPuff({
      x,
      y: y + 0.44,
      z,
      vx: 0,
      vy: 0.3,
      vz: 0,
      maxAge: 0.17,
      startScale: 1.6,
      endScale: 4.8,
      startOpacity: 1,
      colorStart: blastWhite,
      kind: "spark",
      additive: true,
    });
    // Layer a bright core over opaque, cooling outer rolls.
    for (let i = 0; i < 23; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.25 + Math.random() * 3.5;
      this.addPuff({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + 0.12 + Math.random() * 0.22,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(a) * spd,
        vy: 1.6 + Math.random() * 3.0,
        vz: Math.sin(a) * spd,
        drag: 3.6,
        gravity: 1.2,
        maxAge: 0.47 + Math.random() * 0.41,
        startScale: 0.45,
        endScale: 1.75 + Math.random() * 0.5,
        startOpacity: 0.95,
        colorStart: i % 3 === 0 ? blastHot : blastCool,
        colorEnd: blastFade,
        kind: "fire",
        additive: i % 3 === 0,
      });
    }

    // 4. Thick dark billowing smoke plume curling upward & lingering
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 2.1;
      this.addPuff({
        x: x + (Math.random() - 0.5) * 0.4,
        y: y + 0.25 + Math.random() * 0.35,
        z: z + (Math.random() - 0.5) * 0.4,
        vx: Math.cos(a) * spd,
        vy: 1.2 + Math.random() * 2.2,
        vz: Math.sin(a) * spd,
        drag: 1.9,
        gravity: 0.55,
        maxAge: 1.6 + Math.random() * 1.1,
        startScale: 0.55,
        endScale: 2.4 + Math.random() * 0.9,
        startOpacity: 0.97,
        colorStart: "#221d1a",
        colorEnd: "#444343",
        kind: "smoke",
        additive: false,
      });
    }

    // 5. Velocity-streaked hot sparks + tumbling borosilicate glass shards
    for (let i = 0; i < 52; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * 5.8;
      const isGlass = i % 3 === 0;
      const mesh = (isGlass ? this.spareShards : this.spareSparks).pop();
      if (!mesh) continue;
      mesh.position.set(x, y + 0.3, z);
      if (isGlass) {
        mesh.scale.set(
          0.8 + Math.random() * 1.3,
          0.095 + Math.random() * 0.18,
          0.9 + Math.random() * 1.2,
        );
      } else {
        mesh.scale.setScalar(0.8 + Math.random() * 0.6);
      }
      this.scene.add(mesh);
      const piece = this.spareDebris.pop()!;
      piece.mesh = mesh;
      piece.vx = Math.cos(a) * spd;
      piece.vy = 0.7 + Math.random() * 5.2;
      piece.vz = Math.sin(a) * spd;
      piece.rx = isGlass ? (Math.random() - 0.5) * 18 : 0;
      piece.ry = isGlass ? (Math.random() - 0.5) * 18 : 0;
      piece.rz = isGlass ? (Math.random() - 0.5) * 18 : 0;
      piece.age = 0;
      piece.maxAge = isGlass ? 1.8 + Math.random() * 0.8 : 1.12 + Math.random() * 0.52;
      piece.restitution = isGlass ? 0.38 : 0.52;
      this.debris.push(piece);
    }

    // 6. Leave realistic charred soot marks on bench & floor
    this.addScorch(x, this.scorchHeight(x, z), z, 1.37);
    this.addScorch(x + 0.12, 0.005, z + 0.82, 1.92);
  }

  triggerChemicalBoilover(x: number, y: number, z: number, tint = "#247a8c"): void {
    this.addFlash(x, y + 0.4, z, tint, 7);

    const mesh = this.spareFoam.pop() ?? this.foam.shift()!.mesh;
    mesh.position.set(x, y, z);
    this.foamTint.set(tint);
    for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, this.foamTint);
    mesh.instanceColor!.needsUpdate = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.foam.push({ mesh, age: 0 });
    // Dense billowing frothy foam & vapor plumes
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 2.2;
      this.addPuff({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + 0.2 + Math.random() * 0.2,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(a) * spd,
        vy: 1.8 + Math.random() * 2.8,
        vz: Math.sin(a) * spd,
        drag: 2.4,
        gravity: -2.2,
        maxAge: 1.45 + Math.random() * 0.8,
        startScale: 0.32,
        endScale: 1.25 + Math.random() * 0.55,
        startOpacity: 0.82,
        colorStart: tint,
        kind: "smoke",
        additive: false,
      });
    }

    // The slower fume layer keeps the same hue as it thins.
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      this.addPuff({
        x: x + (Math.random() - 0.5) * 0.3,
        y: y + 0.35,
        z: z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(a) * 0.7,
        vy: 0.63 + Math.random() * 1.4,
        vz: Math.sin(a) * 0.7,
        drag: 1.4,
        gravity: 0.4,
        maxAge: 1.8 + Math.random() * 0.8,
        startScale: 0.45,
        endScale: 1.9,
        startOpacity: 0.52,
        colorStart: tint,
        kind: "smoke",
        additive: false,
      });
    }

    this.triggerGlassShatter(x, y + 0.15, z, 12);
  }

  emitJet(id: string, nozzle: T.Vector3, target: T.Vector3, dt: number) {
    const n = (this.jetClock.get(id) ?? 0) + dt * 144;
    this.jetClock.set(id, n % 1);
    const dir = this.jetDir.subVectors(target, nozzle);
    const distance = dir.length();
    dir.normalize();
    for (let i = 0; i < Math.floor(n); i++) {
      const speed = 6.5 + Math.random() * 2.4;
      const offset = (i / Math.max(1, n)) * Math.min(dt * speed, distance);
      const pos = this.jetPoint
        .copy(nozzle)
        .addScaledVector(dir, offset - Math.min(dt, 0.025) * speed);
      const puff = this.beginPuff(
        this.smokeTex,
        pos.x,
        pos.y,
        pos.z,
        0.145,
        0.94,
        0xffffff,
        0xc6d9df,
      );
      if (!puff) break;
      puff.vx = dir.x * speed + Math.random() - 0.5;
      puff.vy = dir.y * speed + Math.random() - 0.5;
      puff.vz = dir.z * speed + Math.random() - 0.5;
      puff.drag = 0.45;
      puff.gravity = -0.45;
      puff.maxAge = 0.095 + distance / speed;
      puff.endScale = 0.26 + distance * 0.24;
    }
  }

  /** Realistic pressurized CO2 extinguisher cloud. */
  triggerExtinguisherCloud(x: number, y: number, z: number): void {
    const floor = y < 0.2;
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.5;
      this.addPuff({
        x: x + (Math.random() - 0.5) * 0.22,
        y: y + (floor ? 0.035 : 0.18) + Math.random() * 0.17,
        z: z + (Math.random() - 0.5) * 0.22,
        vx: Math.cos(a) * spd,
        vy: (floor ? 0.45 : 1) * (0.6 + Math.random() * 1.5),
        vz: Math.sin(a) * spd,
        drag: 2.5,
        gravity: -0.35,
        maxAge: 1.1 + Math.random() * 0.65,
        startScale: 0.35,
        endScale: floor ? 1.32 : 1.85,
        startOpacity: 0.76,
        colorStart: "#f5f9fc",
        colorEnd: "#dce6ee",
        kind: "smoke",
        additive: false,
      });
    }
  }

  scatterGlass(x: number, z: number) {
    const shard = this.shardTransform;
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const distance = 0.1 + Math.random() ** 1.35 * 0.88;
      shard.position.set(x + distance * Math.cos(a), 0.015, z + distance * Math.sin(a));
      shard.rotation.set(Math.random() * 0.25, Math.random() * 6.28, Math.random() * 0.17);
      shard.scale.set(
        0.56 + Math.random() * 1.25,
        0.12 + Math.random() * 0.14,
        0.65 + Math.random() * 1.46,
      );
      shard.updateMatrix();
      this.fragments.setMatrixAt(this.fragmentCursor++, shard.matrix);
    }
    this.fragments.count = Math.max(this.fragments.count, this.fragmentCursor);
    this.fragmentCursor %= this.fragments.instanceMatrix.count;
    this.fragments.instanceMatrix.needsUpdate = true;
  }

  emitSoot(id: string, x: number, y: number, z: number, dt: number) {
    if (!this.emissionCount(this.sootClock, id, dt, 3.6)) return;
    const p = this.beginPuff(
      this.smokeTex,
      x + Math.random() * 0.18,
      y,
      z,
      0.16,
      0.49,
      "#282828",
      "#63615e",
    );
    if (!p) return;
    p.vx = Math.random() * 0.24 - 0.08;
    p.vz = Math.random() * 0.16 - 0.08;
    p.vy = 0.65;
    p.drag = 0.62;
    p.gravity = 0.13;
    p.maxAge = 1.7 + Math.random() * 0.4;
    p.endScale = 0.64;
    p.aspect = 1.55;
  }

  /** Shattering borosilicate glass shards bouncing across the laboratory floor. */
  triggerGlassShatter(x: number, y: number, z: number, count = 16): void {
    this.scatter(x, y, z, sparkBase, Math.min(9, count), "spark");
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.4;
      const mesh = this.spareShards.pop();
      if (!mesh) break;
      mesh.position.set(x, y, z);
      mesh.scale.set(
        0.6 + Math.random() * 1.1,
        0.28 + Math.random() * 0.4,
        0.7 + Math.random() * 1.0,
      );
      this.scene.add(mesh);
      const piece = this.spareDebris.pop()!;
      piece.mesh = mesh;
      piece.vx = Math.cos(a) * spd;
      piece.vy = 1.4 + Math.random() * 2.8;
      piece.vz = Math.sin(a) * spd;
      piece.rx = (Math.random() - 0.5) * 20;
      piece.ry = (Math.random() - 0.5) * 20;
      piece.rz = (Math.random() - 0.5) * 20;
      piece.age = 0;
      piece.maxAge = 1.4 + Math.random() * 0.7;
      piece.restitution = 0.34;
      this.debris.push(piece);
    }
  }

  /** Gentle realistic steam wisps rising from heated water bath or hotplate. */
  emitSteam(id: string, x: number, y: number, z: number, dt: number, intensity = 1): void {
    const count = this.emissionCount(this.steamClock, id, dt, 5.5 * intensity);
    for (let i = 0; i < count; i++) {
      const p = this.beginPuff(
        this.smokeTex,
        x + (Math.random() - 0.5) * 0.22,
        y + Math.random() * 0.08,
        z + (Math.random() - 0.5) * 0.22,
        0.16,
        0.26 * Math.min(1.5, intensity),
        0xf4f6f8,
        0xffffff,
      );
      if (!p) break;
      p.vx = (Math.random() - 0.5) * 0.22;
      p.vy = 0.55 + Math.random() * 0.45 * intensity;
      p.vz = (Math.random() - 0.5) * 0.22;
      p.drag = 0.9;
      p.gravity = 0.2;
      p.maxAge = 0.95 + Math.random() * 0.45;
      p.endScale = 0.68 + Math.random() * 0.25;
    }
  }

  // Separate clocks let a station run several emitters under the same stable ID.
  private readonly skidClock = new Map<string, number>();
  private readonly mistClock = new Map<string, number>();
  private readonly heatClock = new Map<string, number>();
  private readonly bioClock = new Map<string, number>();
  private readonly arcClock = new Map<string, number>();
  private readonly emissionColor = new T.Color();

  private emissionCount(clock: Map<string, number>, id: string, dt: number, rate: number) {
    const total = (clock.get(id) ?? 0) + Math.max(0, dt * rate);
    const count = Math.floor(total);
    clock.set(id, total - count);
    return Math.min(count, this.spareSprites.length);
  }

  emitCryoMist(id: string, x: number, y: number, z: number, dt: number, intensity = 1): void {
    const count = this.emissionCount(this.mistClock, id, dt, 21 * intensity);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dx = Math.cos(angle),
        dz = Math.sin(angle);
      const p = this.beginPuff(
        this.smokeTex,
        x + dx * 0.095,
        y,
        z + dz * 0.095,
        0.15,
        0.46,
        0xe9faff,
        0xb4dcff,
      );
      if (!p) return;
      const speed = 0.34 + Math.random() * 0.36;
      p.vx = dx * speed;
      p.vz = dz * speed;
      p.vy = Math.random() * 0.105;
      p.gravity = -0.32;
      p.drag = 0.81;
      p.maxAge = 1.18 + Math.random() * 0.6;
      p.endScale = 0.58 + Math.random() * 0.38;
    }
  }

  emitFurnaceHeat(id: string, x: number, y: number, z: number, dt: number, intensity = 1): void {
    const count = this.emissionCount(this.heatClock, id, dt, 13 * intensity);
    for (let i = 0; i < count; i++) {
      const ember = Math.random() < 0.31;
      const p = this.beginPuff(
        ember ? this.glintTex : this.smokeTex,
        x + (Math.random() - 0.5) * 0.34,
        y,
        z + (Math.random() - 0.5) * 0.2,
        ember ? 0.056 : 0.27,
        ember ? 0.94 : 0.135,
        ember ? 0xffe29a : 0xff9b36,
        0xff5420,
        true,
      );
      if (!p) return;
      p.vx = (Math.random() - 0.5) * 0.22;
      p.vz = (Math.random() - 0.5) * 0.2;
      p.vy = 0.43 + Math.random() * 0.38;
      p.gravity = ember ? -0.34 : 0.24;
      p.drag = 0.86;
      p.maxAge = 0.45 + Math.random() * 0.51;
      p.endScale = ember ? 0.008 : 0.56;
    }
  }

  emitBioFluorescence(
    id: string,
    x: number,
    y: number,
    z: number,
    dt: number,
    color = "#22d3ee",
    intensity = 1,
  ): void {
    const count = this.emissionCount(this.bioClock, id, dt, 14 * intensity);
    if (!count) return;
    const tint = this.emissionColor.set(color).multiplyScalar(1.8);
    for (let i = 0; i < count; i++) {
      const p = this.beginPuff(
        this.glintTex,
        x + (Math.random() - 0.5) * 0.32,
        y,
        z + (Math.random() - 0.5) * 0.32,
        0.065 + Math.random() * 0.063,
        0.84,
        tint,
        0x45ffce,
        true,
      );
      if (!p) return;
      p.vx = p.vz = 0;
      p.vy = 0.16 + Math.random() * 0.24;
      p.gravity = 0.08;
      p.drag = 1;
      p.maxAge = 0.68 + Math.random() * 0.65;
      p.endScale = 0.021;
    }
  }

  emitElectricArc(
    id: string,
    x: number,
    y: number,
    z: number,
    dt: number,
    color = "#60a5fa",
    intensity = 1,
  ): void {
    const count = this.emissionCount(this.arcClock, id, dt, 9 * intensity);
    if (!count) return;
    const tint = this.emissionColor.set(color).multiplyScalar(2.25);
    for (let i = 0; i < count; i++) {
      this.bolts[this.nextBolt++ % this.bolts.length]!.strike(x, y, z, tint);
      if (Math.random() < 0.28) this.addFlash(x, y, z, tint, 0.28 * Math.min(2, intensity));
    }
  }

  private wave(
    x: number,
    y: number,
    z: number,
    color: T.ColorRepresentation,
    duration: number,
    radius: number,
  ) {
    const wave = this.shockwaves[this.waveIndex++ % this.shockwaves.length]!;
    wave.age = 0;
    wave.duration = duration;
    wave.maxRadius = radius;
    wave.mesh.position.set(x, y, z);
    wave.mesh.scale.setScalar(0.18);
    wave.mat.opacity = 0.65;
    wave.mat.color.set(color);
    wave.mesh.visible = true;
  }

  // Keep the sprite records mounted, including during rapid two-player mash inputs.
  private scatter(
    x: number,
    y: number,
    z: number,
    color: T.ColorRepresentation,
    count: number,
    kind: "drop" | "spark" | "pulse" | "frost" | "skid",
  ) {
    const drop = kind === "drop",
      pulse = kind === "pulse",
      skid = kind === "skid";
    const frost = skid || kind === "frost";
    const size = skid ? 0.046 : drop ? 0.052 : frost ? 0.072 : 0.113;
    const speed = pulse ? 2.65 : skid ? 0.62 : drop ? 1.12 : 1.75;
    for (let i = 0; i < count; i++) {
      const p = this.beginPuff(
        frost ? this.iceTex : drop ? this.dropTex : this.glintTex,
        x,
        y,
        z,
        size,
        1,
        drop ? color : 0xffffff,
        color,
        !drop && !frost,
      );
      if (!p) return;
      const angle = i * 2.4 + Math.random() * 0.42;
      const v = speed * (0.55 + Math.random() * 0.65);
      p.vx = Math.cos(angle) * v;
      p.vz = Math.sin(angle) * v;
      p.vy = pulse
        ? Math.random() * 0.6
        : (skid ? 0.54 : kind === "frost" ? 2.4 : 1.18) * (0.8 + Math.random());
      p.drag = pulse ? 2.9 : 1.6;
      p.gravity = pulse ? 0 : skid ? -6 : -10;
      p.maxAge = (skid ? 0.19 : kind === "frost" ? 0.53 : 0.32) * (0.7 + Math.random() * 0.45);
      p.endScale = 0.013;
      p.aspect = drop ? 1.46 : pulse ? 2.8 : 2;
      p.spin = (Math.random() - 0.5) * 12;
    }
  }

  triggerInsertionSplash(x: number, y: number, z: number, color: string, isLiquid: boolean): void {
    const tint = this.emissionColor.set(color).multiplyScalar(2.25);
    this.addFlash(x, y + 0.1, z, tint, 1.25);
    this.scatter(x, y, z, tint, isLiquid ? 16 : 10, isLiquid ? "drop" : "spark");
    if (isLiquid) {
      this.wave(x, y + 0.009, z, tint, 0.21, 0.16);
      this.scatter(x, y, z, 0xe0faff, 5, "spark");
    }
  }

  triggerAssistPulse(x: number, y: number, z: number, color: string): void {
    const tint = this.emissionColor.set(color).multiplyScalar(3);
    this.wave(x, y + 0.05, z, tint, 0.29, 0.55);
    this.addFlash(x, y + 0.16, z, tint, 1.7);
    this.scatter(x, y + 0.06, z, tint, 18, "pulse");
  }

  triggerThermalQuench(x: number, y: number, z: number): void {
    this.addFlash(x, y + 0.29, z, 0xc8faff, 13);
    this.wave(x, y, z, 0x84faff, 0.38, 0.86);
    this.scatter(x, y, z, 0x62cdff, 28, "frost");
    for (let i = 0; i < 25; i++) {
      const p = this.beginPuff(this.smokeTex, x, y, z, 0.18, 0.72, 0xffffff, 0x99e8ff);
      if (!p) break;
      p.vx = Math.sin(i * 2.4) * 1.35;
      p.vz = Math.cos(i * 2.4) * 1.35;
      p.vy = 0.45 + Math.random() * 2.28;
      p.gravity = -0.66;
      p.drag = 1.9;
      p.maxAge = 0.67 + Math.random() * 0.67;
      p.endScale = 0.68 + Math.random() * 0.65;
    }
  }

  triggerAirShowerBurst(x: number, y: number, z: number): void {
    this.addFlash(x, y - 0.1, z, 0x7cffff, 4);
    for (let i = 0; i < 48; i++) {
      const jet = i < 16;
      const p = this.beginPuff(
        jet ? this.glintTex : this.smokeTex,
        x + (i % 2 ? 0.21 : -0.21),
        y,
        z + ((Math.floor(i / 2) % 8) - 3.5) * 0.14,
        jet ? 0.059 : 0.15,
        jet ? 0.92 : 0.39,
        0xbcffff,
        0x6adaff,
        jet,
      );
      if (!p) break;
      p.aspect = jet ? 13 : 2.3;
      p.mat.rotation = 0;
      p.spin = 0;
      p.vx = p.vz = 0;
      p.vy = jet ? -6.8 : -2.2 - Math.random() * 3.4;
      p.gravity = -2;
      p.drag = 0;
      p.maxAge = jet ? 0.34 : 0.65;
      p.endScale = jet ? 0.095 : 0.46;
    }
  }

  emitIceSkidSparks(id: string, x: number, z: number, dt: number): void {
    this.scatter(x, 0.065, z, 0x68dfff, this.emissionCount(this.skidClock, id, dt, 42), "skid");
  }

  triggerIgnition(x: number, y: number, z: number) {
    this.addFlash(x, y + 0.44, z, "#ffac4b", 58);
    this.addScorch(x, this.scorchHeight(x, z), z, 1.37);
    this.addPuff({
      x,
      y: y + 0.3,
      z,
      vx: 0,
      vy: 0.8,
      vz: 0,
      maxAge: 0.21,
      startScale: 1.1,
      endScale: 2.35,
      startOpacity: 0.9,
      colorStart: blastHot,
      kind: "spark",
      additive: true,
    });
    this.burn(x, y, z, 16, true);
  }

  /** Keep the flame silhouette saturated against white cabinets in daylight. */
  emitFire(id: string, x: number, y: number, z: number, dt: number): void {
    // Skip countertop scorch decals for mobile player-burn effects so they never leave floating marks.
    if (!id.startsWith("player-burn-")) {
      // Also support entering the room with an already burning station.
      const surface = this.scorchHeight(x, z);
      let charred = false;
      for (const decal of this.scorches) {
        const pos = decal.mesh.position;
        if (pos.x === x && pos.z === z && pos.y === surface) {
          charred = true;
          decal.age = 0;
          decal.mat.opacity = 0.78;
          break;
        }
      }
      if (!charred) this.addScorch(x, surface, z, 1.37);
    }
    this.burn(x, y, z, this.emissionCount(this.fireSpawnAccum, id, dt, 46), false);
  }

  private burn(x: number, y: number, z: number, count: number, burst: boolean) {
    const spread = burst ? 1.95 : 0.72;
    for (let i = 0; i < count; i++) {
      const core = Math.random() < 0.21;
      const flame = this.beginPuff(
        this.tongueTex,
        x + (Math.random() - 0.5) * 0.76,
        y + 0.08,
        z + (Math.random() - 0.5) * 0.76,
        0.55,
        core ? 0.32 : 1,
        core ? blastHot : flameBase,
        flameTip,
        core,
      );
      if (!flame) break;
      flame.vx = (Math.random() - 0.5) * spread;
      flame.vy = 1.6 + Math.random() * 1.65;
      flame.vz = (Math.random() - 0.5) * spread;
      flame.drag = 1.6;
      flame.gravity = 0.6;
      flame.maxAge = 0.39 + Math.random() * 0.25;
      flame.endScale = 0.92;
      flame.flame = true;
      if (!core) flame.sprite.renderOrder = 4;
      if (burst ? i % 2 === 0 : Math.random() < 0.36) {
        const smoke = this.beginPuff(
          this.smokeTex,
          x + (Math.random() - 0.5) * 0.34,
          y + 0.79,
          z + (Math.random() - 0.5) * 0.34,
          0.54,
          0.92,
          0x292726,
          0x4d5054,
        );
        if (!smoke) break;
        smoke.vx = (Math.random() - 0.5) * 0.5;
        smoke.vy = 1.15 + Math.random() * 0.9;
        smoke.vz = (Math.random() - 0.5) * 0.5;
        smoke.drag = 1.1;
        smoke.gravity = 0.3;
        smoke.maxAge = 1.15 + Math.random() * 0.65;
        smoke.endScale = 1.48;
      }
      if (Math.random() < 0.35) {
        const ember = this.beginPuff(
          this.sparkTex,
          x + (Math.random() - 0.5) * 0.3,
          y + 0.25,
          z + (Math.random() - 0.5) * 0.3,
          0.115,
          1,
          sparkBase,
          sparkTip,
          true,
        );
        if (!ember) break;
        ember.vx = (Math.random() - 0.5) * 2.2;
        ember.vy = 2.2 + Math.random() * 1.8;
        ember.vz = (Math.random() - 0.5) * 2.2;
        ember.drag = 1.2;
        ember.gravity = -1.5;
        ember.maxAge = 0.75 + Math.random() * 0.5;
        ember.endScale = 0.02;
      }
    }
  }

  /** Subtle realistic warm spark confirmation when throwing/delivering cleanly. */
  triggerPrecisionSpark(x: number, y: number, z: number, color = "#ffd98a"): void {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 1.8;
      this.addPuff({
        x,
        y,
        z,
        vx: Math.cos(a) * spd,
        vy: 1.2 + Math.random() * 1.5,
        vz: Math.sin(a) * spd,
        drag: 2.8,
        gravity: -3.2,
        maxAge: 0.45 + Math.random() * 0.2,
        startScale: 0.14,
        endScale: 0.03,
        startOpacity: 0.9,
        colorStart: color,
        colorEnd: "#ffffff",
        kind: "spark",
        additive: true,
      });
    }
  }

  update(dt: number): void {
    this.time.value += dt;
    for (const bolt of this.bolts) bolt.update(dt);
    for (const f of this.foam) {
      f.age += dt;
      const matrix = this.matrix;
      for (let i = 0; i < f.mesh.count; i++) {
        const t = Math.max(0, f.age - (i % 17) * 0.035);
        const a = i * 2.4;
        const d = (0.21 + 0.085 * (i % 9)) * t;
        const h = Math.max(
          counterHeight + 0.054 - f.mesh.position.y,
          t * (1.72 + 0.28 * (i % 7) - 4.9 * t),
        );
        const size =
          (0.012 + 0.055 * ((i % 13) / 12) ** 2) *
          T.MathUtils.smoothstep(t, 0, 0.09) *
          (1 - T.MathUtils.smoothstep(t, 0.59, 1.02));
        matrix.makeScale(size, size * 0.91, size).setPosition(d * Math.sin(a), h, d * Math.cos(a));
        f.mesh.setMatrixAt(i, matrix);
      }
      f.mesh.instanceMatrix.needsUpdate = true;
    }
    while (this.foam.length && this.foam[0]!.age > 1.7) {
      const f = this.foam.shift()!;
      f.mesh.removeFromParent();
      this.spareFoam.push(f.mesh);
    }
    // Update billowing sprites
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]!;
      p.age += dt;
      p.data.x = p.age;
      if (p.age >= p.maxAge) {
        p.sprite.visible = false;
        this.spareSprites.push(p);
        const tail = this.puffs.pop()!;
        if (i < this.puffs.length) this.puffs[i] = tail;
        continue;
      }
      const u = p.age / p.maxAge;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy += p.gravity * dt;
      const curl = p.phase + p.age * (p.flame ? 12 : 4);
      const eddy = p.flame ? 0.39 : 0.19;
      p.sprite.position.x += (p.vx + eddy * Math.sin(curl)) * dt;
      p.sprite.position.y = Math.max(0.05, p.sprite.position.y + p.vy * dt);
      p.sprite.position.z += (p.vz + eddy * Math.cos(curl)) * dt;
      // A jet can cross a counter edge long after its nozzle left the bench.
      if (p.data.z && this.level) {
        const pos = p.sprite.position;
        const surface =
          pos.y > counterHeight - 0.08 && benchAt(this.level, pos.x, pos.z) ? counterHeight : 0;
        p.data.w = T.MathUtils.damp(p.data.w, surface, 26, dt);
      }
      p.mat.rotation += p.spin * dt;

      const scale = p.startScale + (p.endScale - p.startScale) * (1 - Math.pow(1 - u, 2));
      if (p.sprite.position.y > 3.59) {
        p.sprite.position.y = 3.59;
        p.vy = 0;
        p.vx += Math.sin(p.phase) * dt * 0.56;
        p.vz += Math.cos(p.phase) * dt * 0.56;
      }
      if (p.flame && p.endScale < 1) {
        p.sprite.scale.set(scale * (1 - 0.66 * u), scale * (1.48 + 0.5 * u), 1);
        p.mat.rotation = 0.28 * Math.sin(curl);
      } else p.sprite.scale.set(scale, scale * p.aspect, scale);
      p.mat.color.copy(p.colorStart).lerp(p.colorEnd, u);
      // Smooth fade-in then fade-out envelope
      const fadeIn = p.maxAge < 0.42 ? 1 : Math.min(1, u * (p.flame ? 18 : 8));
      const fadeOut = 1 - T.MathUtils.smoothstep(u, p.flame ? 0.1 : 0.27, 1);
      p.mat.opacity = p.startOpacity * fadeIn * fadeOut;
    }

    // Update bouncing glass shards & hot embers
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.age += dt;
      if (d.age >= d.maxAge) {
        d.mesh.removeFromParent();
        if (d.mesh.geometry === this.shardGeo) this.spareShards.push(d.mesh);
        else this.spareSparks.push(d.mesh);
        this.spareDebris.push(d);
        const last = this.debris.pop()!;
        if (i < this.debris.length) this.debris[i] = last;
        continue;
      }
      d.vy -= 11.5 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.mesh.position.y > 3.84) {
        d.mesh.position.y = 3.84;
        d.vy *= -0.29;
      }
      if (d.mesh.position.y < 0.04) {
        d.mesh.position.y = 0.04;
        d.vy = Math.abs(d.vy) * d.restitution;
        d.vx *= 0.65;
        d.vz *= 0.65;
        d.rx *= 0.5;
        d.ry *= 0.5;
        d.rz *= 0.5;
      }
      if (d.rx === 0 && d.ry === 0 && d.rz === 0) {
        const speed = Math.hypot(d.vx, d.vy, d.vz);
        const width = 0.44 * (1 - d.age / d.maxAge);
        d.mesh.scale.set(width, width, 0.172 * speed * width);
        // Velocity-align glowing spark streaks
        d.mesh.lookAt(d.mesh.position.x + d.vx, d.mesh.position.y + d.vy, d.mesh.position.z + d.vz);
      } else {
        d.mesh.rotation.x += d.rx * dt;
        d.mesh.rotation.y += d.ry * dt;
        d.mesh.rotation.z += d.rz * dt;
      }
      const u = d.age / d.maxAge;
      if (u > 0.78) {
        d.mesh.scale.multiplyScalar(Math.max(0.01, 1 - dt * 5));
      }
    }

    // Decay pooled explosion flash lights cleanly without shader recompilation
    for (const light of this.pooledFlashes) {
      if (light.intensity > 0.01) {
        light.intensity *= Math.exp(-11 * dt);
        if (light.intensity < 0.02) light.intensity = 0;
      }
    }

    // Update shockwave rings
    for (const s of this.shockwaves) {
      if (!s.mesh.visible) continue;
      s.age += dt;
      if (s.age >= s.duration) {
        s.mesh.visible = false;
        continue;
      }
      const u = s.age / s.duration;
      const ease = 1 - Math.pow(1 - u, 3);
      s.mesh.scale.setScalar(0.18 + ease * s.maxRadius);
      s.mat.opacity = 0.65 * (1 - u) * (1 - u);
    }

    // Slowly fade persistent scorch decals
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const sc = this.scorches[i]!;
      sc.age += dt;
      if (sc.age >= sc.maxAge) {
        sc.mesh.removeFromParent();
        this.spareScorches.push(sc.mesh);
        this.scorches.splice(i, 1);
        continue;
      }
      if (sc.age > sc.maxAge - 5) {
        sc.mat.opacity = 0.78 * ((sc.maxAge - sc.age) / 5);
      }
    }
  }

  /** Return all live VFX particles, foam, shockwaves, scorch decals, and flashes to their pools. */
  clear(): void {
    this.fragments.count = this.fragmentCursor = 0;
    while (this.foam.length > 0) {
      const f = this.foam.pop()!;
      f.mesh.removeFromParent();
      this.spareFoam.push(f.mesh);
    }
    while (this.puffs.length > 0) {
      const p = this.puffs.pop()!;
      p.sprite.visible = false;
      this.spareSprites.push(p);
    }
    while (this.debris.length > 0) {
      const d = this.debris.pop()!;
      this.spareDebris.push(d);
      d.mesh.removeFromParent();
      if (d.mesh.geometry === this.shardGeo) this.spareShards.push(d.mesh);
      else this.spareSparks.push(d.mesh);
    }
    for (const wave of this.shockwaves) wave.mesh.visible = false;
    while (this.scorches.length > 0) {
      const sc = this.scorches.pop()!;
      sc.mesh.removeFromParent();
      this.spareScorches.push(sc.mesh);
    }
    for (const light of this.pooledFlashes) {
      light.intensity = 0;
    }
    this.fire.setScalar(0);
    this.time.value = 0;
    this.waveIndex = this.flashIdx = this.nextBolt = 0;
    this.jetClock.clear();
    this.sootClock.clear();
    this.steamClock.clear();
    this.fireSpawnAccum.clear();
    this.skidClock.clear();
    this.mistClock.clear();
    this.heatClock.clear();
    this.bioClock.clear();
    this.arcClock.clear();
    for (const bolt of this.bolts) bolt.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.fragments.removeFromParent();
    this.fragments.dispose();
    this.standby.removeFromParent();
    this.filmGeo.dispose();
    this.powderGeo.dispose();
    this.shardsGeo.dispose();
    for (const film of this.films) {
      film.removeFromParent();
      film.material.dispose();
    }
    for (const pile of this.powders) {
      pile.removeFromParent();
      pile.material.dispose();
    }
    for (const chunk of this.solidChunks) {
      chunk.removeFromParent();
      chunk.material.dispose();
    }
    for (const frost of this.frosts) {
      frost.removeFromParent();
      frost.material.dispose();
    }
    for (const wave of this.shockwaves) {
      wave.mesh.removeFromParent();
      wave.mat.dispose();
    }
    for (const mesh of this.spareScorches) mesh.material.dispose();
    for (const f of this.spareFoam) f.dispose();
    for (const p of this.spareSprites) {
      p.sprite.removeFromParent();
      p.mat.dispose();
    }
    this.spareSprites[0]?.sprite.geometry.dispose();
    this.foamMat.dispose();
    this.foamGeo.dispose();
    this.shardGeo.dispose();
    this.sparkStreakGeo.dispose();
    this.glassShardMat.dispose();
    this.emberMat.dispose();
    this.shockGeo.dispose();
    this.scorchGeo.dispose();
    for (const bolt of this.bolts) bolt.dispose();
    for (const light of this.pooledFlashes) {
      light.removeFromParent();
      light.dispose();
    }
  }
}
