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

export const spectralColors = ["#9869ff", "#46c8ff", "#4df29d", "#ffcf45", "#ff5763"];

export const liquids: Record<string, string> = {
  water: "#54caff",
  acid: "#ff932c",
  seed: "#93bcff",
  buffer: "#1cc6b1",
  glow: "#bd81ff",
  cell: "#687f9c",
  battery: "#2dd399",
  wire: "#de7f36",
  coil: "#f89641",
  lens: "#70c3fa",
  prism: "#7793fd",
  sample: "#ff913e",
  balance: "#1fc6ed",
  fraction: "#f9c946",
  spectrum: "#ab76f8",
  board: "#299c68",
  module: "#289494",
  circuit: "#216d75",
  bud: "#80bc56",
  leaf: "#2aaf6f",
  drop: "#e9588a",
  bloom: "#ffbc31",
  slide: "#3ccab2",
  stain: "#de588e",
  mud: "#a25121",
  clear: "#00bdfa",
  purple: "#8f25d9",
  rose: "#fa3075",
  salt: "#ffffff",
  lemon: "#ffbd02",
};

export function makeSample(m: LabModels, p: T.Object3D, id: string) {
  const sample = group(p);
  const color = liquids[id] ?? "#adc5d1";
  if (["sample", "balance", "fraction"].includes(id)) {
    m.tube(sample, m.glass, 0, 0.247, 0, 0.117, 0.375);
    m.tube(sample, color, 0, 0.195, 0, 0.106, 0.257);
    m.oval(sample, color, 0, 0.083, 0, 0.106, 0.08, 0.106);
    m.tube(sample, "#effaff", 0, 0.421, 0, 0.121, 0.043);
    m.tube(sample, color, 0, 0.476, 0, 0.133, 0.079);
    for (let i = 0; i < 3; i++)
      m.box(sample, "#ffffff", 0, 0.163 + i * 0.056, 0.108, i === 1 ? 0.046 : 0.096, 0.013, 0.012);
  } else if (id === "spectrum") {
    m.box(sample, "#263351", 0, 0.155, 0, 0.438, 0.296, 0.074, 0.018);
    for (const [i, c] of spectralColors.entries())
      m.box(sample, c, (i - 2) * 0.073, 0.159, 0, 0.052, 0.209, 0.079);
  } else if (["cell", "battery"].includes(id)) {
    m.tube(sample, color, 0, 0.2, 0, 0.146, 0.38);
    m.tube(sample, m.steel, 0, 0.4, 0, 0.144, 0.032);
    m.tube(sample, "#273041", 0, 0.437, 0, 0.068, 0.052);
    for (const angle of [0, Math.PI / 2])
      m.box(sample, "#ffffff", 0, 0.223, 0.145, 0.139, 0.032, 0.011).rotation.z = angle;
  } else if (["wire", "coil"].includes(id)) {
    m.tube(sample, "#253d4d", 0, 0.167, 0, 0.119, 0.334);
    for (const y of [0.034, 0.304]) m.tube(sample, m.steel, 0, y, 0, 0.18, 0.047);
    for (let j = 0; j < 6; j++) m.ring(sample, color, 0, 0.074 + j * 0.038, 0, 0.131, 0.021);
  } else if (id === "slide" || id === "stain") {
    m.box(sample, "#c8f1fa", 0, 0.058, 0, 0.461, 0.053, 0.257, 0.018);
    m.box(sample, color, -0.18, 0.087, 0, 0.083, 0.018, 0.235);
    m.oval(sample, color, 0.035, 0.092, 0, 0.102, 0.021, 0.084);
    m.box(sample, m.glass, 0.035, 0.112, 0, 0.225, 0.016, 0.19);
  } else if (["board", "module", "circuit"].includes(id)) {
    m.box(sample, color, 0, 0.117, 0, 0.363, 0.173, 0.29, 0.024);
    m.box(sample, "#1e3541", 0, 0.217, 0, 0.139, 0.042, 0.127, 0.015);
    for (const s of [-1, 1])
      for (let j = -1; j <= 1; j++)
        m.box(sample, "#f2cc65", s * 0.114, 0.208, j * 0.073, 0.07, 0.014, 0.026);
  } else if (id === "leaf") {
    m.tube(sample, "#387589", 0, 0.06, 0, 0.112, 0.12, 0.139);
    m.ring(sample, "#90dfdc", 0, 0.116, 0, 0.137, 0.012);
    for (let j = 0; j < 3; j++) {
      const blade = group(sample, 0, 0.115, 0);
      blade.rotation.y = j * 2.094;
      blade.rotation.x = j === 0 ? 0.36 : 0.81;
      m.oval(blade, j === 0 ? "#66d1bd" : "#1d9b85", 0, 0.151, 0, 0.093, 0.179, 0.038);
      m.oval(blade, "#b8f8be", 0, 0.148, 0.034, 0.009, 0.136, 0.008);
    }
  } else if (id === "bud" || id === "bloom") {
    m.tube(sample, "#bb7048", 0, 0.087, 0, 0.105, 0.168, 0.149);
    m.tube(sample, "#438746", 0, 0.227, 0, 0.018, 0.158);
    for (let j = 0; j < 6; j++) {
      const branch = group(sample, 0, 0.189 + j * 0.019, 0);
      branch.rotation.y = j * 2.4;
      m.oval(
        branch,
        j % 2 ? "#559646" : "#8aba34",
        0,
        0.051,
        0.077,
        0.047,
        0.023,
        0.116,
      ).rotation.x = -0.64;
    }
    if (id === "bud") {
      m.tube(sample, "#438746", 0, 0.344, 0, 0.017, 0.104);
      m.oval(sample, "#ffae35", 0, 0.407, 0, 0.066, 0.091, 0.066);
      m.oval(sample, "#fff18d", 0, 0.465, 0, 0.041);
    } else
      for (let j = 0; j < 6; j++)
        m.oval(
          sample,
          color,
          0.085 * Math.cos((j * Math.PI) / 3),
          0.411,
          0.085 * Math.sin((j * Math.PI) / 3),
          0.061,
        );
  } else if (id === "seed" || id === "glow" || id === "prism") {
    for (let i = -1; i <= 1; i++)
      m.tube(sample, color, i * 0.087, 0.162, 0, 0.086, i ? 0.247 : 0.392, 0.01).rotation.z =
        -0.37 * i;
  } else if (id === "lens") {
    m.oval(sample, color, 0, 0.135, 0, 0.201, 0.103, 0.201);
    m.ring(sample, m.steel, 0, 0.135, 0, 0.198, 0.018);
  } else if (id === "extinguisher") {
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
