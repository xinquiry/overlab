import * as T from "three";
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
  private solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 });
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
    if (typeof c === "string" && !this.paints.has(c))
      this.paints.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.56 }));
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
  ) {
    const g = r
      ? this.geo([w, h, d, r].join("/"), () => new RoundedBoxGeometry(w, h, d, 1, r))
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
      if (
        mat instanceof T.MeshStandardMaterial &&
        mat !== this.steel &&
        !mat.map &&
        mat.metalness === 0 &&
        mat.roughness === 0.56 &&
        !mat.vertexColors
      ) {
        const count = g.getAttribute("position").count;
        const color = new T.BufferAttribute(new Float32Array(count * 3), 3);
        const shade = g.getAttribute("color");
        for (let i = 0; i < count; i++) {
          const ao = shade?.getX(i) ?? 1;
          color.setXYZ(i, mat.color.r * ao, mat.color.g * ao, mat.color.b * ao);
        }
        g.setAttribute("color", color);
        mat = this.solid;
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
  dispose() {
    this.shadowMap?.dispose();
    for (const g of this.geometries.values()) g.dispose();
    for (const mat of [...this.paints.values(), this.solid, this.glass, this.lip, this.steel])
      mat.dispose();
  }
}

export const liquids: Record<string, string> = {
  crude: "#247a8c",
  catalyst: "#7b46c4",
  amber: "#d98218",
  extract: "#19a88e",
  photoglow: "#7e4ce8",
  crystal: "#dff4ff",
  ester: "#e59a1a",
};

export const organicSamples = [
  "crude",
  "catalyst",
  "amber",
  "extract",
  "photoglow",
  "crystal",
  "ester",
  "dispatchCrystal",
  "extinguisher",
];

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

// Flask pole to mouth is 159 mm in the upright LabReplica export.
export const flaskScale = 0.455 / 0.159;
export const bulbHeight = flaskScale * 0.052;
export const hornTip = new T.Vector3(-0.11, 0.545, 0.379);

export function makeSample(m: LabModels, p: T.Object3D, id: string) {
  const sample = group(p);
  const color = liquids[id === "dispatchCrystal" ? "crystal" : id] ?? "#adc5d1";
  if (id === "crystal") {
    const dish = group(sample);
    dish.scale.setScalar(4.25);
    m.mountProp?.(dish, "petri");
    m.ring(dish, m.lip, 0, 0.0137, 0, 0.0442, 0.00072);
    m.ring(dish, m.lip, 0, 0.0014, 0, 0.044, 0.00068);
    m.mountProp?.(group(sample, 0, 0.006, 0), "quartz");
  } else if (id === "extinguisher" && m.mountProp) {
    m.mountProp(sample, id);
  } else if (organicSamples.includes(id) && id !== "extinguisher") {
    const vessel = group(sample);
    vessel.scale.setScalar(flaskScale);
    m.flask(vessel);
    if (id === "dispatchCrystal") {
      const cargo = group(sample, 0, 0.048, 0);
      cargo.scale.setScalar(0.67);
      m.mountProp?.(cargo, "quartz");
    } else {
      const fluid = m.fluid(sample, color, (y) => Math.sqrt(Math.max(0, 0.142 ** 2 - y * y)));
      fluid.mesh.position.y = bulbHeight;
      fluid.fill(-0.142, 0.041);
      sample.userData.solution = fluid;
    }
  } else {
    m.tube(sample, m.glass, 0, 0.21, 0, 0.162, 0.42);
    m.tube(sample, color, 0, 0.147, 0, 0.15, 0.27);
    m.ring(sample, "#ebfaff", 0, 0.419, 0, 0.163, 0.012);
    m.ring(sample, m.steel, 0, 0.02, 0, 0.155, 0.01);
  }
  if (!m.mountProp) m.bake(sample);
  return sample;
}
