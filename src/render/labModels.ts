import * as T from "three";
import { isShared } from "./sharedResources.ts";
import { DISCIPLINES, getDiscipline } from "../content/disciplines/index.ts";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const node = new T.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

// Reflect the room at grazing angles while keeping nested glassware and
// transparent liquid visible without a downsampled transmission buffer.
export function borosilicate(tint = "#d6f3fa", opacity = 0.085, roughness = 0.048) {
  const mat = new T.MeshPhysicalMaterial({
    color: tint,
    roughness,
    ior: 1.473,
    clearcoat: 0.65,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity,
    depthWrite: false,
    envMapIntensity: 1.85,
  });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      float incidence = abs(dot(normal, normalize(vViewPosition)));
      // A cool absorption band just inside the bright grazing reflection
      // keeps the silhouette legible over both sunlit porcelain and epoxy.
      float rim = pow(1.0 - saturate(incidence), 2.6);
      float edge = 1.0 - smoothstep(0.025, 0.17, incidence);
      float glint = max3(totalSpecular);
      diffuseColor.a = min(0.98, diffuseColor.a + 0.93 * rim + 1.2 * glint);
      outgoingLight = mix(outgoingLight, vec3(0.024,0.104,0.135) + totalSpecular,
                          smoothstep(0.09,0.49,rim));
      outgoingLight += edge * vec3(0.94,1.15,1.24);
      #include <opaque_fragment>
    `,
    );
  };
  return mat;
}

// Keep the geometry and material cache local to the lifetime of a room or portrait.
export class LabModels {
  constructor(readonly mountProp?: (parent: T.Group, name: string) => void) {}

  // Custom rig surfaces participate in the same room lifetime as the primitives.
  surface(parent: T.Object3D, paint: string | T.Material, geometry: T.BufferGeometry) {
    this.geometries.set("surface" + geometry.id, geometry);
    return this.mesh(parent, geometry, paint, 0, 0, 0);
  }
  finish(name: string, options: T.MeshPhysicalMaterialParameters) {
    if (!this.paints.has(name)) this.paints.set(name, new T.MeshPhysicalMaterial(options));
    return this.paints.get(name) as T.MeshPhysicalMaterial;
  }

  private geometries = new Map<string, T.BufferGeometry>();
  private paints = new Map<string, T.Material>();
  // Only string paints may be consolidated. Preserve authored finishes, and
  // bake the rig's vertex occlusion into each class's diffuse colour.
  private readonly baked = new Map<T.Material, T.Material>();
  private paint(color: string) {
    const physical = (key: string, parameters: T.MeshPhysicalMaterialParameters) => {
      const source = new T.MeshPhysicalMaterial({ color, ...parameters });
      this.baked.set(source, this.finish("batch-" + key, { ...parameters, vertexColors: true }));
      return source;
    };
    switch (color) {
      case "#f4f5f2":
        return physical("polycarbonate", {
          roughness: 0.14,
          clearcoat: 0.95,
          clearcoatRoughness: 0.06,
        });
      case "#e9eeed":
      case "#afc1c5":
      case "#243647":
        return physical("cotton", {
          roughness: 0.84,
          sheen: 0.7,
          sheenColor: "#b3c2cc",
          sheenRoughness: 0.78,
        });
      case "#217993":
        return physical("nitrile", {
          roughness: 0.68,
          specularIntensity: 0.45,
          envMapIntensity: 0.55,
        });
      case "#202c35":
        return physical("rubber", { roughness: 0.88 });
      default: {
        const source = new T.MeshStandardMaterial({ color, roughness: 0.56 });
        if (!this.paints.has("batch-solid"))
          this.paints.set(
            "batch-solid",
            new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 }),
          );
        this.baked.set(source, this.paints.get("batch-solid")!);
        return source;
      }
    }
  }
  readonly steel = new T.MeshStandardMaterial({
    color: 0xc0ced3,
    metalness: 0.72,
    roughness: 0.25,
  });
  readonly glass = borosilicate();
  readonly lip = borosilicate("#bfe4ec", 0.36, 0.055);

  // Fired enamel follows the outer wall. Draw both scales and their fine
  // keylines as a single mesh, including on the round-bottom vessels.
  graduations(
    parent: T.Object3D,
    bottom: number,
    top: number,
    radius: (y: number) => number,
    angle = 0,
  ) {
    const g = this.geo(
      "ticks/" + [bottom, top, angle, radius(bottom), radius(top)].join("/"),
      () => {
        const n = 10;
        const points: number[] = [],
          colors: number[] = [];
        const height = (top - bottom) / 68;
        for (const side of [angle, angle + Math.PI]) {
          for (let i = 0; i <= n; i++) {
            const y = T.MathUtils.lerp(bottom, top, i / n);
            const span = i % 5 === 0 ? 0.54 : i % 2 === 0 ? 0.34 : 0.21;
            for (const ink of [false, true]) {
              const h = height * (ink ? 0.58 : 1.04);
              const width = span + (ink ? 0 : 0.018);
              for (let j = 0; j < 6; j++) {
                for (const k of [0, 1, 2, 2, 1, 3]) {
                  const a = side - 0.24 + ((j + (k % 2)) * width) / 6;
                  const v = y + (k < 2 ? -h : h);
                  const r = radius(v) + height * (ink ? 0.52 : 0.36);
                  points.push(Math.sin(a) * r, v, Math.cos(a) * r);
                  if (ink) colors.push(0.94, 0.98, 1);
                  else colors.push(0.045, 0.115, 0.14);
                }
              }
            }
          }
        }
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
        geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
        return geometry;
      },
    );
    if (!this.paints.has("scale"))
      this.paints.set(
        "scale",
        new T.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          depthWrite: false,
        }),
      );
    this.mesh(parent, g, this.paints.get("scale")!, 0, 0, 0).renderOrder = 3;
  }

  flask(parent: T.Group) {
    this.mountProp?.(parent, "flask");
    this.ring(parent, this.lip, 0, 0.1578, 0, 0.0145, 0.0015);
    this.graduations(parent, 0.025, 0.079, (y) => Math.sqrt(0.052 ** 2 - (y - 0.052) ** 2), -0.29);
  }

  solution(color: string): T.MeshPhysicalMaterial {
    const key = "solution" + color;
    if (!this.paints.has(key)) {
      this.paints.set(
        key,
        new T.MeshPhysicalMaterial({
          color,
          transparent: true,
          opacity: 0.86,
          roughness: 0.105,
          emissive: color,
          emissiveIntensity: 0.16,
          ior: 1.337,
          clearcoat: 0.8,
          clearcoatRoughness: 0.052,
          depthWrite: false,
        }),
      );
    }
    return this.paints.get(key) as T.MeshPhysicalMaterial;
  }

  lathe(
    parent: T.Object3D,
    paint: string | T.Material,
    profile: [number, number][],
    segments = 48,
  ) {
    return this.mesh(
      parent,
      this.geo(
        "profile" + segments + "/" + profile.flat().join("/"),
        () =>
          new T.LatheGeometry(
            profile.map(([r, y]) => new T.Vector2(r, y)),
            segments,
          ),
      ),
      paint,
      0,
      0,
      0,
    );
  }

  // Sample the vessel's inner wall at each height. The last rings form a
  // concave meniscus, with optional depression from magnetic stirring.
  fluid(parent: T.Object3D, color: string, radius: (y: number) => number) {
    const n = 36,
      rows = 21;
    const g = new T.PlaneGeometry(1, 1, n, rows);
    this.geometries.set("liquid" + g.id, g);
    // A vessel may react independently of identical samples in a player's rack.
    const material = this.solution(color).clone();
    this.paints.set("fill" + g.id, material);
    const mesh = this.mesh(parent, g, material, 0, 0, 0);
    const secondary = new T.Color();
    function tint(
      from: T.ColorRepresentation,
      to: T.ColorRepresentation = from,
      progress = 0,
      glow = 0.16,
    ) {
      material.color.set(from).lerp(secondary.set(to), progress);
      material.emissive.copy(material.color);
      material.emissiveIntensity = glow;
    }
    mesh.renderOrder = 1;
    const pos = g.getAttribute("position");
    let lastBottom = NaN,
      lastTop = NaN,
      lastVortex = NaN;
    function fill(bottom: number, top: number, vortex = 0) {
      mesh.visible = top > bottom + 0.0001;
      if (!mesh.visible || (lastBottom === bottom && lastTop === top && lastVortex === vortex))
        return;
      lastBottom = bottom;
      lastTop = top;
      lastVortex = vortex;
      for (let j = 0; j <= rows; j++) {
        const u = Math.max(0, (j - 12) / (rows - 12));
        const h = T.MathUtils.lerp(bottom, top, T.MathUtils.clamp((j - 1) / 11, 0, 1));
        const r = j === 0 ? 0 : radius(h) * (1 - u);
        const y =
          h - (u > 0 ? Math.min(radius(top) * 0.042, (top - bottom) * 0.05) + vortex * u ** 4 : 0);
        for (let i = 0; i <= n; i++) {
          const angle = (-i / n) * Math.PI * 2;
          pos.setXYZ(j * (n + 1) + i, Math.sin(angle) * r, y, Math.cos(angle) * r);
        }
      }
      pos.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    }
    return { mesh, fill, tint };
  }

  private shadowMap?: T.CanvasTexture;
  contact(parent: T.Object3D, x: number, z: number, w: number, d: number) {
    if (!this.shadowMap) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext("2d")!;
      const fade = ctx.createRadialGradient(64, 64, 9, 64, 64, 64);
      fade.addColorStop(0, "#0a1a2ac9");
      fade.addColorStop(0.58, "#0a1a2a55");
      fade.addColorStop(1, "#0a1a2a00");
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, 128, 128);
      this.shadowMap = new T.CanvasTexture(canvas);
      this.shadowMap.colorSpace = T.SRGBColorSpace;
      this.paints.set(
        "contact",
        new T.MeshBasicMaterial({ map: this.shadowMap, transparent: true, depthWrite: false }),
      );
    }
    const shade = this.mesh(
      parent,
      this.geo("contact", () => new T.PlaneGeometry()),
      this.paints.get("contact")!,
      x,
      0.004,
      z,
    );
    shade.renderOrder = 0;
    shade.rotation.x = -Math.PI / 2;
    shade.scale.set(w, d, 1);
    return shade;
  }
  private geo(key: string, make: () => T.BufferGeometry) {
    if (!this.geometries.has(key)) this.geometries.set(key, make());
    return this.geometries.get(key)!;
  }
  light(color: string) {
    const key = "lit" + color;
    if (!this.paints.has(key)) this.paints.set(key, new T.MeshBasicMaterial({ color }));
    return this.paints.get(key)!;
  }
  mesh(
    p: T.Object3D,
    g: T.BufferGeometry,
    c: string | T.Material,
    x: number,
    y: number,
    z: number,
  ) {
    if (typeof c === "string" && !this.paints.has(c)) this.paints.set(c, this.paint(c));
    const m = new T.Mesh(g, typeof c === "string" ? this.paints.get(c)! : c);
    m.position.set(x, y, z);
    m.castShadow = !m.material.transparent;
    if (m.material.transparent) m.renderOrder = 2;
    m.receiveShadow = true;
    p.add(m);
    return m;
  }
  box(
    p: T.Object3D,
    c: string | T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    segments = 1,
  ) {
    const g = r
      ? this.geo(
          [w, h, d, r, segments].join("/"),
          () => new RoundedBoxGeometry(w, h, d, segments, r),
        )
      : this.geo("box", () => new T.BoxGeometry());
    const m = this.mesh(p, g, c, x, y, z);
    if (!r) m.scale.set(w, h, d);
    return m;
  }
  oval(
    p: T.Object3D,
    c: string | T.Material,
    x: number,
    y: number,
    z: number,
    a: number,
    b = a,
    d = a,
  ) {
    const m = this.mesh(
      p,
      this.geo("sphere", () => new T.SphereGeometry(1, 24, 16)),
      c,
      x,
      y,
      z,
    );
    m.scale.set(a, b, d);
    return m;
  }
  tube(
    p: T.Object3D,
    c: string | T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    top = r,
  ) {
    const ratio = top / r;
    const m = this.mesh(
      p,
      this.geo("tube" + ratio, () => new T.CylinderGeometry(ratio, 1, 1, 28)),
      c,
      x,
      y,
      z,
    );
    m.scale.set(r, h, r);
    return m;
  }
  ring(
    p: T.Object3D,
    c: string | T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    width: number,
  ) {
    const m = this.mesh(
      p,
      this.geo("ring" + r + "/" + width, () => new T.TorusGeometry(r, width, 6, 36)),
      c,
      x,
      y,
      z,
    );
    m.rotation.x = Math.PI / 2;
    return m;
  }

  // One shared geometry per rack design, including the complete 8 x 12 array.
  wells(parent: T.Group, paint: T.Material) {
    const geometry = this.geo("96-wells", () => {
      const well = new T.CylinderGeometry(0.011, 0.009, 0.012, 10);
      const parts = Array.from({ length: 96 }, (_, i) =>
        well.clone().translate(((i % 12) - 5.5) * 0.031, 0.072, (Math.floor(i / 12) - 3.5) * 0.031),
      );
      const merged = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      well.dispose();
      return merged;
    });
    this.mesh(parent, geometry, paint, 0, 0, 0);
  }

  /** Consolidate repeated static meshes without copying their vertex buffers. */
  instanceRepeats(node: T.Group) {
    const batches = new Map<string, T.Mesh[]>();
    node.updateWorldMatrix(true, true);
    const inv = node.matrixWorld.clone().invert();
    node.traverse((obj) => {
      if (!(obj instanceof T.Mesh) || Array.isArray(obj.material) || obj.material.transparent)
        return;
      const key = obj.geometry.id + "/" + obj.material.id;
      const batch = batches.get(key);
      if (batch) batch.push(obj);
      else batches.set(key, [obj]);
    });
    const transform = new T.Matrix4();
    for (const batch of batches.values()) {
      if (batch.length < 2) continue;
      const first = batch[0]!;
      const instances = new T.InstancedMesh(first.geometry, first.material, batch.length);
      instances.castShadow = first.castShadow;
      instances.receiveShadow = first.receiveShadow;
      batch.forEach((mesh, i) => {
        instances.setMatrixAt(i, transform.multiplyMatrices(inv, mesh.matrixWorld));
        mesh.removeFromParent();
      });
      node.add(instances);
    }
  }

  // Bake static subassemblies into one draw per finish. Moving joints stay separate.
  bake(node: T.Group) {
    const batches = new Map<T.Material, T.BufferGeometry[]>();
    node.updateWorldMatrix(true, true);
    const inv = node.matrixWorld.clone().invert();
    const remove: T.Mesh[] = [];
    node.traverse((m) => {
      if (!(m instanceof T.Mesh) || m.material.transparent) return;
      remove.push(m);
      const g: T.BufferGeometry = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      let mat: T.Material = m.material;
      const batch = this.baked.get(mat);
      if (batch && mat instanceof T.MeshStandardMaterial) {
        const count = g.getAttribute("position").count;
        const color = new T.BufferAttribute(new Float32Array(count * 3), 3);
        const shade = g.getAttribute("color");
        for (let i = 0; i < count; i++) {
          const ao = shade?.getX(i) ?? 1;
          color.setXYZ(i, mat.color.r * ao, mat.color.g * ao, mat.color.b * ao);
        }
        g.setAttribute("color", color);
        mat = batch;
      }
      if (!batches.has(mat)) batches.set(mat, []);
      batches.get(mat)!.push(g);
    });
    for (const m of remove) m.removeFromParent();
    for (const [mat, parts] of batches) {
      const g = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      this.geometries.set("merged" + g.id, g);
      this.mesh(node, g, mat, 0, 0, 0);
    }
  }
  /** Include cached resources even if a baked batch replaced its source meshes. */
  dispose(geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>()) {
    for (const g of this.geometries.values()) geometries.add(g);
    for (const mat of [...this.paints.values(), this.glass, this.lip, this.steel])
      materials.add(mat);
    this.geometries.clear();
    this.paints.clear();
    this.baked.clear();
    disposeResources(geometries, materials);
  }
}

/** GLB clones and procedural meshes often share finishes, maps and image data. */
export function disposeResources(geometries: Set<T.BufferGeometry>, materials: Set<T.Material>) {
  const textures = new Set<T.Texture>();
  const images = new Set<ImageBitmap>();
  for (const geometry of geometries) if (!isShared(geometry)) geometry.dispose();
  for (const material of materials) {
    if (isShared(material)) continue;
    for (const value of Object.values(material)) {
      if (value instanceof T.Texture && !value.isRenderTargetTexture) textures.add(value);
    }
    if (material instanceof T.ShaderMaterial) {
      for (const { value } of Object.values(material.uniforms)) {
        if (value instanceof T.Texture && !value.isRenderTargetTexture) textures.add(value);
      }
    }
    material.dispose();
  }
  for (const texture of textures) {
    if (isShared(texture)) continue;
    if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap)
      images.add(texture.image);
    texture.dispose();
  }
  for (const image of images) image.close();
}

// Liquid colours come from the same definitions as simulation transfers.
// Solids can have a different finish from the recipe card.
export const liquids: Record<string, string> = {
  crystal: "#dff4ff",
  pellet: "#059669",
  extinguisher: "#c4382f",
};
for (const discipline of Object.values(DISCIPLINES)) {
  for (const item of Object.values(discipline.items)) {
    liquids[item.id] ??=
      item.pourColor ?? discipline.recipes[item.id]?.color ?? discipline.accentColor;
  }
}
liquids.dispatchCrystal = liquids.crystal!;

export function getSamplesForDiscipline(disciplineId: string): string[] {
  const ids = Object.keys(getDiscipline(disciplineId)?.items ?? {}).filter(
    (id) => id !== "extinguisher",
  );
  if (disciplineId === "organic") ids.push("dispatchCrystal");
  ids.push("extinguisher");
  return ids;
}

export const organicSamples = getSamplesForDiscipline("organic");
export const allSampleIds = [...new Set(Object.keys(DISCIPLINES).flatMap(getSamplesForDiscipline))];

// The wrist joint is 50 mm back from the centre of the glove.
export const wristOffset = 0.05;

// All sockets use the carried mesh's own coordinates. The glove extends
// towards local -Y, curls about Z and has its thumb on the +Z edge.
export function handPose(
  x: number,
  y: number,
  z: number,
  pitch: number,
  yaw: number,
  roll: number,
  curl: number,
  thumb: number,
) {
  const matrix = new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch, yaw, roll, "YXZ"));
  matrix.setPosition(x / 1000, y / 1000, z / 1000);
  const wrist = new T.Vector3(0, wristOffset, 0).applyMatrix4(matrix);
  return { matrix, wrist, curl, thumb };
}
export type HandPose = ReturnType<typeof handPose>;

interface SampleProfile {
  style:
    | "flask"
    | "vial"
    | "bottle"
    | "plate"
    | "tube"
    | "crucible"
    | "block"
    | "scoop"
    | "extinguisher";
  twoHanded: boolean;
  carryYaw?: number;
  right: HandPose;
  left: HandPose;
  mouth: number;
  flask?: boolean;
  glow?: number;
  dispatch?: string;
}

// Procedural samples were authored around a 455 mm vial. Glove dimensions
// and socket measurements below are in final millimetres, in both views.
export const sampleScale = 0.28 / 0.455;
function profile(
  style: SampleProfile["style"],
  mouth: number,
  twoHanded: boolean,
  pose: (s: number) => HandPose,
): SampleProfile {
  return { style, mouth: mouth * sampleScale, twoHanded, right: pose(-1), left: pose(1) };
}

// Allow for palm thickness on the near side. Angle the wrist and opposing
// thumb around the barrel, keeping the knuckles clear of the cap and base.
export function barrelGrip(
  s: number,
  radius: number,
  height: number,
  curl: number,
  thumb: number,
  yaw = 0,
) {
  const x = s * (radius + 26.5);
  return handPose(
    x * Math.cos(yaw) - 8 * Math.sin(yaw),
    height,
    -x * Math.sin(yaw) - 8 * Math.cos(yaw),
    -Math.PI / 2,
    yaw,
    0,
    curl,
    thumb,
  );
}
function upright(
  style: SampleProfile["style"],
  radius: number,
  height: number,
  curl: number,
  thumb: number,
  twoHanded = false,
  mouth = 0.455,
) {
  return profile(style, mouth, twoHanded, (s) => barrelGrip(s, radius, height, curl, thumb));
}
// Cradle the underside with the four fingers. Roll the heel of the hand
// away from the side wall to leave room for the flared cuff.
function edge(
  style: "plate" | "block",
  mouth: number,
  x: number,
  y: number,
  curl: number,
  thumb: number,
) {
  return profile(style, mouth, true, (s) => handPose(s * x, y, 0, 0, 0, -s * 0.26, curl, thumb));
}
const flask = { ...upright("flask", 26, 227, 0.67, 0.925), flask: true };
const vial = upright("vial", 60.4, 110, 0.28, 1.36);
const plate = edge("plate", 0.08, 156.6, 15, 0.69, 1.001);
const profiles: Record<string, SampleProfile> = {
  "": flask,
  crude: flask,
  amber: flask,
  catalyst: flask,
  extract: flask,
  ester: flask,
  dispatchCrystal: flask,
  photoglow: { ...flask, glow: 0.54 },
  solvent_org: upright("bottle", 83.2, 109, 0.177, 1.53, true),
  crystal: { ...edge("plate", 0.06, 144.8, 13, 0.742, 0.854), dispatch: "dispatchCrystal" },
  precursor: upright("crucible", 94, 92, 0.135, 1.59, true, 0.28),
  dopant: vial,
  ln2: upright("bottle", 78.2, 111, 0.193, 1.49, true),
  ceramic: { ...edge("block", 0.16, 134, 7, 0.826, 1.685), glow: 0.37 },
  doped_ingot: {
    ...profile("block", 0.145, true, (s) =>
      handPose(s * 78, 12, s * 78, 0, -Math.PI / 4, -s * 0.26, 0.7, 1.64),
    ),
    carryYaw: Math.PI / 4,
  },
  superconductor: { ...edge("block", 0.23, 133, 19, 0.647, 0.915), glow: 0.34 },
  quantum_crystal: { ...upright("block", 76, 111, 0.2, 1.48, true, 0.39), glow: 0.52 },
  cell_stock: upright("bottle", 87, 64, 0.27, 1.36, true),
  buffer: profile("bottle", 0.455, true, (s) =>
    handPose(s * 106, 12, 0, 0, 0, -s * 0.42, 0.57, 1.76),
  ),
  primer: upright("tube", 39.5, 151, 0.455, 1.138),
  pellet: upright("tube", 48.7, 151, 0.365, 1.25),
  aliquot: plate,
  amplicon: { ...plate, glow: 0.58 },
  fluor_assay: { ...edge("plate", 0.08, 156.6, 10, 0.783, 0.829), glow: 0.48 },
  raw_sample: vial,
  solvent_d: upright("bottle", 89.5, 65, 0.15, 1.56, true),
  standard: upright("vial", 46.9, 111, 0.38, 1.23),
  fraction: vial,
  ir_profile: { ...edge("plate", 0.057, 145, 10, 0.783, 0.815), glow: 0.45 },
  nmr_spectrum: upright("tube", 22.8, 167, 0.74, 0.86, false, 0.56),
  gc_report: upright("vial", 72.8, 78, 0.215, 1.46),
  fire_sand: {
    ...profile("scoop", 0.115, false, (s) =>
      handPose(173, 7.4, s * 14.39, 0, -Math.PI / 2, -s * 1.42, 0.925, 0.73),
    ),
    carryYaw: 1.79,
  },
  // The articulated tool uses separate local frames for barrel and lever.
  extinguisher: {
    style: "extinguisher",
    mouth: 0.455,
    twoHanded: true,
    right: handPose(-8, -51.5, 4, 0, 0, Math.PI / 2, 0.69, 0.91),
    left: handPose(50, -6, -145, 0, 0, -0.52, 0.23, 1.22),
  },
};
export function sampleProfile(id: string): SampleProfile {
  return profiles[id] ?? (organicSamples.includes(id) ? flask : vial);
}

export function sampleRack(m: LabModels, parent: T.Object3D, items = organicSamples) {
  const rack = new Map<string, T.Group>();
  for (const key of items) {
    const sample = makeSample(m, parent, key);
    sample.name = key;
    sample.visible = false;
    rack.set(key, sample);
  }
  return rack;
}

// Both decant rigs change fill levels and remove the cap. These handles
// point at room-local transforms, never at the shared GLB or material cache.
export function setSampleFill(sample: T.Group, amount: number, capped: boolean) {
  const { cap, contents } = sample.userData as {
    cap?: T.Group;
    contents?: { fill: T.Group; bottom: number };
  };
  if (cap) cap.visible = capped;
  if (contents) {
    contents.fill.scale.y = Math.max(0.001, amount);
    contents.fill.position.y = contents.bottom * (1 - contents.fill.scale.y);
  }
}

// Flask pole to mouth is 159 mm in the upright LabReplica export.
export const flaskScale = 0.28 / 0.159;
export const bulbHeight = flaskScale * 0.052;
export const hornTip = new T.Vector3(-0.11, 0.545, 0.379);

export function makeSample(m: LabModels, p: T.Object3D, id: string) {
  const sample = group(p);
  const color = liquids[id] ?? "#adc5d1";
  if (id === "crystal") {
    const dish = group(sample);
    dish.scale.setScalar(2.6);
    m.mountProp?.(dish, "petri");
    m.ring(dish, m.lip, 0, 0.0137, 0, 0.0442, 0.00072);
    m.ring(dish, m.lip, 0, 0.0014, 0, 0.044, 0.00068);
    const crystals = group(sample, 0, 0.004, 0);
    crystals.scale.setScalar(2.6 / 4.25);
    m.mountProp?.(crystals, "quartz");
  } else if (id === "extinguisher" && m.mountProp) {
    m.mountProp(sample, id);
  } else if (sampleProfile(id).flask) {
    const vessel = group(sample);
    vessel.scale.setScalar(flaskScale);
    m.flask(vessel);
    if (id === "dispatchCrystal") {
      const cargo = group(sample, 0, 0.048 * sampleScale, 0);
      cargo.scale.setScalar(0.67 * sampleScale);
      m.mountProp?.(cargo, "quartz");
    } else {
      // The carry rig and insertion animation use the original local fill depths.
      const bulb = group(sample, 0, bulbHeight, 0);
      bulb.scale.setScalar(sampleScale);
      const fluid = m.fluid(bulb, color, (y) => Math.sqrt(Math.max(0, 0.142 ** 2 - y * y)));
      fluid.fill(-0.142, 0.041);
      sample.userData.solution = fluid;
    }
  } else {
    const model = group(sample);
    model.scale.setScalar(sampleScale);
    if (sampleBuilders[id]) {
      sampleBuilders[id](m, model, color, id);
      sample.userData = model.userData;
      model.userData = {};
    } else {
      m.tube(model, m.glass, 0, 0.21, 0, 0.162, 0.42);
      m.tube(model, color, 0, 0.147, 0, 0.15, 0.27);
      m.ring(model, "#ebfaff", 0, 0.419, 0, 0.163, 0.012);
      m.ring(model, m.steel, 0, 0.02, 0, 0.155, 0.01);
    }
  }
  if (!m.mountProp) m.bake(sample);
  return sample;
}

// Shared shapes keep their geometry and finishes in the room-local LabModels cache.
type SampleBuilder = (m: LabModels, sample: T.Group, color: string, id: string) => void;
const sampleBuilders: Record<string, SampleBuilder> = {
  fire_sand: makeSandScoop,
  solvent_org: makeSolvent,
  precursor: makeCrucible,
  ln2: makeDewar,
  ceramic: makeBillet,
  doped_ingot: makeIngot,
  superconductor: makeCrystal,
  quantum_crystal: makeCrystal,
  cell_stock: makeCultureFlask,
  solvent_d: makeCultureFlask,
  primer: makeMicrotube,
  pellet: makeMicrotube,
  buffer: makeBufferBottle,
  aliquot: makeMicroplate,
  amplicon: makeMicroplate,
  fluor_assay: makeOpticalSlide,
  ir_profile: makeOpticalSlide,
  nmr_spectrum: makeNmrTube,
  dopant: makeVial,
  raw_sample: makeVial,
  standard: makeVial,
  fraction: makeVial,
  gc_report: makeVial,
};

function makeSandScoop(m: LabModels, sample: T.Group) {
  const red = m.finish("scoop enamel", {
    color: "#e4331f",
    metalness: 0.48,
    roughness: 0.3,
    clearcoat: 0.62,
  });
  const bowl = group(sample, -0.023, 0, 0);
  bowl.scale.x = 1.22;
  m.lathe(bowl, red, [
    [0, 0],
    [0.091, 0],
    [0.129, 0.083],
    [0.126, 0.09],
    [0.118, 0.086],
    [0.084, 0.009],
    [0, 0.009],
  ]);
  m.ring(bowl, m.steel, 0, 0.087, 0, 0.125, 0.004);
  m.oval(
    bowl,
    m.finish("dry sand", { color: "#ebc079", roughness: 1 }),
    0,
    0.077,
    0,
    0.119,
    0.046,
    0.119,
  );
  m.tube(sample, red, 0.239, 0.079, 0, 0.021, 0.227).rotation.z = Math.PI / 2;
  m.tube(sample, "#682529", 0.271, 0.079, 0, 0.027, 0.159).rotation.z = Math.PI / 2;
  for (const x of [0.191, 0.35])
    m.tube(sample, m.steel, x, 0.079, 0, 0.028, 0.008).rotation.z = Math.PI / 2;
  for (let i = 0; i < 22; i++) {
    const r = 0.102 * Math.sqrt(i / 22);
    m.oval(
      bowl,
      i % 3 ? "#d8a450" : "#ffe6a4",
      r * Math.sin(i * 2.4),
      0.077 + 0.046 * Math.sqrt(1 - (r / 0.119) ** 2),
      r * Math.cos(i * 2.4),
      0.004,
    );
  }
  m.bake(sample);
}

function makeSolvent(m: LabModels, sample: T.Group) {
  const amber = m.finish("amber glass", {
    color: "#d88734",
    clearcoat: 1,
    roughness: 0.1,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    side: T.DoubleSide,
  });
  m.lathe(sample, amber, [
    [0, 0],
    [0.114, 0],
    [0.126, 0.014],
    [0.126, 0.28],
    [0.119, 0.31],
    [0.061, 0.361],
    [0.061, 0.415],
    [0.068, 0.42],
    [0.068, 0.433],
    [0.055, 0.433],
  ]);
  const fill = group(sample);
  sample.userData.contents = { fill, bottom: 0.013 };
  m.tube(fill, m.solution("#e59f42"), 0, 0.123, 0, 0.119, 0.22).renderOrder = 1;
  m.graduations(sample, 0.04, 0.272, () => 0.126);
  m.ring(sample, m.lip, 0, 0.016, 0, 0.124, 0.004);
  const cap = group(sample);
  sample.userData.cap = cap;
  m.tube(cap, "#233444", 0, 0.424, 0, 0.073, 0.062);
  m.ring(cap, "#f5e6c1", 0, 0.397, 0, 0.073, 0.004);
  for (const sign of [-1, 1]) {
    m.box(sample, "#fff6e3", sign * 0.126, 0.177, 0, 0.004, 0.122, 0.107);
    m.box(sample, "#c94127", sign * 0.13, 0.177, 0, 0.004, 0.062, 0.062).rotation.x = Math.PI / 4;
    m.box(sample, "#fff6e3", sign * 0.133, 0.177, 0, 0.004, 0.045, 0.045).rotation.x = Math.PI / 4;
  }
}

function makeCrucible(m: LabModels, sample: T.Group, color: string) {
  m.lathe(sample, "#efe3d5", [
    [0, 0],
    [0.102, 0],
    [0.15, 0.208],
    [0.156, 0.22],
    [0.156, 0.229],
    [0.138, 0.229],
    [0.13, 0.184],
    [0, 0.184],
  ]);
  m.ring(sample, "#a7907c", 0, 0.013, 0, 0.103, 0.007);
  const oxide = m.finish("oxide", { color, roughness: 0.97, flatShading: true });
  const fill = group(sample);
  sample.userData.contents = { fill, bottom: 0.184 };
  m.lathe(
    fill,
    oxide,
    [
      [0.13, 0.185],
      [0.136, 0.216],
      [0.069, 0.264],
      [0.022, 0.297],
      [0, 0.302],
    ],
    18,
  );
}

function makeDewar(m: LabModels, sample: T.Group, color: string) {
  const frost = m.finish("dewar", {
    color: "#b7d6e5",
    metalness: 0.73,
    roughness: 0.38,
    clearcoat: 0.3,
  });
  m.lathe(sample, frost, [
    [0, 0],
    [0.109, 0],
    [0.126, 0.024],
    [0.126, 0.297],
    [0.117, 0.321],
    [0.069, 0.353],
    [0.069, 0.43],
    [0, 0.43],
  ]);
  m.tube(sample, "#253f53", 0, 0.029, 0, 0.13, 0.051);
  m.tube(sample, color, 0, 0.22, 0, 0.127, 0.072);
  m.tube(sample, m.steel, 0, 0.401, 0, 0.093, 0.061);
  m.ring(sample, m.light("#b3f3ff"), 0, 0.377, 0, 0.091, 0.008);
  const cap = group(sample);
  sample.userData.cap = cap;
  m.tube(cap, color, 0, 0.444, 0, 0.08, 0.022);
}

function makeBillet(m: LabModels, sample: T.Group, color: string, id: string) {
  m.box(sample, "#e4dccc", 0, 0.02, 0, 0.344, 0.04, 0.324, 0.011);
  const kiln = m.finish(id, {
    color,
    roughness: 0.75,
    emissive: color,
    emissiveIntensity: 0.54,
    flatShading: true,
  });
  m.lathe(
    sample,
    kiln,
    [
      [0, 0.04],
      [0.14, 0.04],
      [0.16, 0.058],
      [0.16, 0.139],
      [0.147, 0.156],
      [0, 0.156],
    ],
    6,
  );
  m.lathe(
    sample,
    m.light("#ffb454"),
    [
      [0.161, 0.061],
      [0.161, 0.07],
    ],
    6,
  );
}

function makeIngot(m: LabModels, sample: T.Group, color: string, id: string) {
  const alloy = m.finish(id, {
    color,
    roughness: 0.32,
    metalness: 0.84,
    anisotropy: 0.75,
    envMapIntensity: 1.95,
    flatShading: true,
  });
  const billet = m.lathe(
    sample,
    alloy,
    [
      [0, 0],
      [0.15, 0],
      [0.165, 0.016],
      [0.122, 0.135],
      [0.11, 0.145],
      [0, 0.145],
    ],
    4,
  );
  billet.rotation.y = Math.PI / 4;
  billet.scale.z = 0.83;
  billet.scale.x = 1.49;
  for (const x of [-0.061, -0.041, 0.068])
    m.box(sample, "#79d6b5", x, 0.146, 0, 0.005, 0.003, 0.079);
}

function makeCrystal(m: LabModels, sample: T.Group, color: string, id: string) {
  const disc = id === "superconductor";
  const facet = m.finish(id, {
    color,
    roughness: 0.11,
    clearcoat: 1,
    transparent: true,
    opacity: 0.69,
    flatShading: true,
    emissive: color,
    emissiveIntensity: 0.29,
    depthWrite: false,
    side: T.DoubleSide,
  });
  if (disc) {
    m.tube(sample, "#1e2b3c", 0, 0.038, 0, 0.166, 0.076);
    m.ring(sample, m.steel, 0, 0.054, 0, 0.164, 0.006);
    m.ring(sample, m.light(color), 0, 0.079, 0, 0.106, 0.005);
    m.lathe(
      sample,
      facet,
      [
        [0, 0.128],
        [0.115, 0.128],
        [0.149, 0.152],
        [0.149, 0.197],
        [0.114, 0.228],
        [0, 0.228],
      ],
      12,
    );
    m.tube(sample, m.light("#adf6ff"), 0, 0.176, 0, 0.108, 0.04);
  } else {
    m.lathe(
      sample,
      facet,
      [
        [0, 0],
        [0.078, 0],
        [0.128, 0.094],
        [0.122, 0.282],
        [0.051, 0.366],
        [0, 0.394],
      ],
      7,
    );
    m.lathe(
      sample,
      m.light("#debaff"),
      [
        [0, 0.044],
        [0.066, 0.124],
        [0.058, 0.246],
        [0, 0.34],
      ],
      5,
    );
  }
}

function makeCultureFlask(m: LabModels, sample: T.Group, color: string, id: string) {
  const culture = id === "cell_stock";
  const vessel = group(sample);
  if (culture) vessel.scale.z = 0.68;
  m.lathe(vessel, m.glass, [
    [0, 0],
    [0.124, 0],
    [0.145, 0.026],
    [0.142, 0.167],
    [0.056, 0.302],
    [0.056, 0.428],
    [0, 0.428],
  ]);
  const fill = group(vessel);
  sample.userData.contents = { fill, bottom: 0.009 };
  m.lathe(fill, m.solution(color), [
    [0, 0.009],
    [0.117, 0.009],
    [0.136, 0.03],
    [0.134, 0.163],
    [0.108, 0.203],
    [0, 0.203],
  ]).renderOrder = 1;
  m.ring(vessel, m.lip, 0, 0.021, 0, 0.14, 0.006);
  const cap = group(vessel);
  sample.userData.cap = cap;
  m.tube(cap, culture ? "#19596c" : m.steel, 0, 0.418, 0, 0.074, 0.074);
  m.ring(cap, color, 0, 0.397, 0, 0.074, 0.005);
  m.graduations(vessel, 0.035, 0.153, () => 0.145);
}

function makeMicrotube(m: LabModels, sample: T.Group, color: string, id: string) {
  const centrifuge = id === "pellet";
  const r = centrifuge ? 0.079 : 0.064;
  m.lathe(sample, m.glass, [
    [0, 0],
    [0.016, 0],
    [r, 0.14],
    [r, 0.417],
    [0, 0.417],
  ]);
  if (centrifuge) {
    m.lathe(sample, color, [
      [0, 0.006],
      [0.013, 0.006],
      [0.033, 0.058],
      [0, 0.063],
    ]);
    m.lathe(
      sample,
      m.finish("supernatant", {
        color: "#d8fff0",
        transparent: true,
        opacity: 0.29,
        roughness: 0.09,
        depthWrite: false,
        clearcoat: 0.8,
      }),
      [
        [0.033, 0.061],
        [0.073, 0.145],
        [0.073, 0.267],
        [0, 0.267],
      ],
    ).renderOrder = 1;
  } else {
    const fill = group(sample);
    sample.userData.contents = { fill, bottom: 0.008 };
    m.lathe(fill, m.solution(color), [
      [0, 0.008],
      [0.013, 0.008],
      [0.058, 0.144],
      [0.058, 0.24],
      [0, 0.24],
    ]).renderOrder = 1;
    m.box(sample, "#b9edfc", 0, 0.42, -0.086, 0.046, 0.019, 0.071, 0.007);
  }
  m.graduations(sample, 0.16, 0.366, () => r);
  const cap = group(sample);
  sample.userData.cap = cap;
  m.tube(cap, centrifuge ? "#205478" : "#bcf2fb", 0, 0.428, 0, r + 0.013, 0.054);
  m.ring(cap, color, 0, 0.409, 0, r + 0.013, 0.005);
}

function makeBufferBottle(m: LabModels, sample: T.Group, color: string) {
  m.box(sample, m.glass, 0, 0.161, 0, 0.248, 0.322, 0.216, 0.031);
  const fill = group(sample);
  sample.userData.contents = { fill, bottom: 0.01 };
  m.box(fill, m.solution(color), 0, 0.119, 0, 0.228, 0.218, 0.196, 0.022).renderOrder = 1;
  m.tube(sample, m.lip, 0, 0.346, 0, 0.073, 0.063);
  const cap = group(sample);
  sample.userData.cap = cap;
  m.tube(cap, "#43366f", 0, 0.413, 0, 0.086, 0.084);
  m.ring(cap, color, 0, 0.381, 0, 0.086, 0.006);
  m.box(sample, "#f8f9fe", 0, 0.173, 0.109, 0.151, 0.075, 0.002);
  m.box(sample, color, 0, 0.193, 0.111, 0.126, 0.012, 0.002);
}

function makeMicroplate(m: LabModels, sample: T.Group, color: string, id: string) {
  const pcr = id === "amplicon";
  m.box(sample, pcr ? "#214063" : "#d8eeec", 0, 0.033, 0, 0.418, 0.066, 0.29, 0.014);
  m.box(sample, pcr ? "#11314e" : "#4d727a", 0, 0.065, 0, 0.38, 0.007, 0.255, 0.004);
  m.wells(
    sample,
    m.finish(id, { color, emissive: color, emissiveIntensity: pcr ? 1.8 : 0.32, clearcoat: 0.8 }),
  );
  m.box(sample, pcr ? m.light(color) : color, 0, 0.035, 0.145, 0.346, 0.011, 0.003);
}

function makeOpticalSlide(m: LabModels, sample: T.Group, color: string, id: string) {
  const gel = id === "fluor_assay";
  m.box(sample, "#172539", 0, 0.025, 0, gel ? 0.418 : 0.38, 0.05, gel ? 0.276 : 0.175, 0.012);
  if (gel) {
    m.box(sample, "#071127", 0, 0.052, 0, 0.367, 0.006, 0.238);
    for (let lane = 0; lane < 7; lane++) {
      for (let band = 0; band < 3; band++) {
        const z = (band - 1) * 0.072 + 0.023 * Math.sin(lane * 3.7 + band);
        m.box(
          sample,
          m.light((lane + band) % 3 ? color : "#22d3ee"),
          (lane - 3) * 0.049,
          0.057,
          z,
          0.032,
          0.004,
          0.011,
        );
      }
    }
  } else {
    m.box(sample, m.steel, 0, 0.052, 0, 0.143, 0.009, 0.143, 0.006);
    m.box(sample, m.light(color), 0, 0.059, 0, 0.085, 0.008, 0.085).rotation.y = Math.PI / 4;
    for (const x of [-0.148, 0.148]) m.tube(sample, m.steel, x, 0.051, 0, 0.013, 0.006);
  }
}

function makeNmrTube(m: LabModels, sample: T.Group, color: string) {
  m.tube(sample, m.glass, 0, 0.276, 0, 0.037, 0.493);
  m.oval(sample, m.glass, 0, 0.035, 0, 0.037, 0.035, 0.037);
  m.tube(sample, m.solution(color), 0, 0.16, 0, 0.032, 0.284).renderOrder = 1;
  m.tube(sample, "#273651", 0, 0.52, 0, 0.049, 0.08);
  m.ring(sample, color, 0, 0.488, 0, 0.049, 0.004);
}

function makeVial(m: LabModels, sample: T.Group, color: string, id: string) {
  const crimp = id === "raw_sample" || id === "gc_report";
  const r = id === "standard" ? 0.076 : id === "gc_report" ? 0.112 : 0.098;
  const neck = id === "fraction" ? r : r * 0.68;
  m.lathe(sample, m.glass, [
    [0, 0],
    [r - 0.01, 0],
    [r, 0.012],
    [r, 0.317],
    [neck, 0.349],
    [neck, 0.41],
    [0, 0.41],
  ]);
  const fill = group(sample);
  sample.userData.contents = { fill, bottom: 0.013 };
  m.tube(fill, m.solution(color), 0, 0.131, 0, r - 0.007, 0.236).renderOrder = 1;
  m.ring(sample, m.lip, 0, 0.012, 0, r, 0.005);
  m.graduations(sample, 0.045, 0.291, () => r);
  const cap = group(sample);
  sample.userData.cap = cap;
  m.tube(cap, crimp ? m.steel : "#1f2b3b", 0, 0.418, 0, neck + 0.012, 0.074);
  m.tube(cap, crimp ? "#273347" : color, 0, 0.455, 0, neck * 0.62, 0.003);
  m.ring(cap, crimp ? m.steel : color, 0, 0.388, 0, neck + 0.012, 0.005);
  if (id === "gc_report") {
    m.tube(sample, m.steel, 0, 0.077, 0, r + 0.005, 0.154);
    m.tube(sample, m.light(color), 0, 0.124, 0, r + 0.006, 0.026);
  }
}
