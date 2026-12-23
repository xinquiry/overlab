import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const node = new T.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

// Keep the geometry and material cache local to the lifetime of a room or portrait.
export class LabModels {
  private geometries = new Map<string, T.BufferGeometry>();
  private paints = new Map<string, T.Material>();
  private solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 });
  readonly steel = new T.MeshStandardMaterial({
    color: 0xc0ced3,
    metalness: 0.72,
    roughness: 0.25,
  });
  readonly glass = new T.MeshStandardMaterial({
    color: 0xb4eaff,
    roughness: 0.12,
    metalness: 0.15,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: T.DoubleSide,
  });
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
    shade.rotation.x = -Math.PI / 2;
    shade.scale.set(w, d, 1);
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
      this.geo("sphere", () => new T.SphereGeometry(1, 16, 12)),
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
      if (mat instanceof T.MeshStandardMaterial && mat !== this.steel && !mat.map) {
        const count = g.getAttribute("position").count;
        const color = new T.BufferAttribute(new Float32Array(count * 3), 3);
        for (let i = 0; i < count; i++) color.setXYZ(i, mat.color.r, mat.color.g, mat.color.b);
        g.setAttribute("color", color);
        mat = this.solid;
      }
      if (!batches.has(mat)) batches.set(mat, []);
      batches.get(mat)!.push(g);
    });
    for (const m of remove) m.removeFromParent();
    for (const [mat, parts] of batches) {
      const g = mergeGeometries(parts);
      this.geometries.set("merged" + g.id, g);
      this.mesh(node, g, mat, 0, 0, 0);
    }
  }
  dispose() {
    this.shadowMap?.dispose();
    for (const g of this.geometries.values()) g.dispose();
    for (const mat of [...this.paints.values(), this.solid, this.glass, this.steel]) mat.dispose();
  }
}

export const liquids: Record<string, string> = {
  mud: "#a25121",
  clear: "#00bdfa",
  purple: "#8f25d9",
  rose: "#fa3075",
  salt: "#ffffff",
  lemon: "#ffbd02",
};

export function makeSample(m: LabModels, p: T.Object3D, id: string) {
  const sample = group(p);
  if (id === "extinguisher") {
    m.tube(sample, "#c51d13", 0, 0.24, 0, 0.15, 0.46);
    m.oval(sample, "#e32614", 0, 0.46, 0, 0.15, 0.09, 0.15);
    m.tube(sample, "#faf5e4", 0, 0.26, 0, 0.152, 0.18);
    m.tube(sample, "#202735", 0, 0.548, 0, 0.06, 0.12);
    m.box(sample, "#252731", 0.05, 0.62, 0, 0.28, 0.04, 0.06, 0.01);
    m.box(sample, m.steel, 0.07, 0.58, 0, 0.22, 0.028, 0.05).rotation.z = -0.18;
    m.tube(sample, "#222933", -0.164, 0.46, 0, 0.052, 0.25, 0.024).rotation.z = -0.32;
  } else if (id === "lemon") {
    m.oval(sample, liquids.lemon!, 0, 0.13, 0, 0.19, 0.14, 0.135);
    m.oval(sample, "#518636", 0.11, 0.26, 0, 0.108, 0.024, 0.054).rotation.z = 0.48;
  } else {
    m.tube(sample, m.glass, 0, 0.21, 0, 0.162, 0.42);
    m.tube(sample, liquids[id] ?? "#ccc", 0, 0.147, 0, 0.15, 0.27);
    m.ring(sample, "#ebfaff", 0, 0.419, 0, 0.163, 0.012);
    m.ring(sample, m.steel, 0, 0.02, 0, 0.155, 0.01);
    for (let i = 0; i < 4; i++)
      m.box(sample, "#ffffff", 0.04, 0.13 + 0.056 * i, 0.151, 0.075, 0.009, 0.01);
  }
  m.bake(sample);
  return sample;
}
