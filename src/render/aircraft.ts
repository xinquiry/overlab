import * as T from "three";

// Sections are measured nose to tail (+Z), with independent width, height and centreline.
type Section = [z: number, halfWidth: number, halfHeight: number, y: number];
function hull(sections: Section[]) {
  const pos: number[] = [],
    faces: number[] = [];
  const n = 32;
  sections.forEach(([z, w, h, y], i) => {
    for (let j = 0; j < n; j++) {
      const a = (j * 2 * Math.PI) / n;
      pos.push(w * Math.cos(a), y + h * Math.sin(a), z);
      if (i) {
        const a = (i - 1) * n + j,
          b = (i - 1) * n + ((j + 1) % n);
        faces.push(a, b, a + n, b, b + n, a + n);
      }
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return geo;
}

function airfoil(span: number, chord: number, thickness: number) {
  const shape = new T.Shape();
  shape.moveTo(-0.5 * chord, 0);
  shape.bezierCurveTo(-0.51 * chord, thickness, -0.12 * chord, thickness, 0.5 * chord, 0);
  shape.bezierCurveTo(0, -thickness * 0.24, -0.5 * chord, -thickness * 0.55, -0.5 * chord, 0);
  const geo = new T.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelThickness: 0.035,
    bevelSize: 0.024,
  });
  return geo.translate(0, 0, -span / 2).rotateY(-Math.PI / 2);
}

// Riveted aluminium panels and the airframe registration follow the wing's curvature.
function wingFinish(geometry: T.BufferGeometry, base: T.MeshStandardMaterial) {
  const pos = geometry.getAttribute("position"),
    uv = geometry.getAttribute("uv");
  for (let i = 0; i < pos.count; i++)
    uv.setXY(i, 0.5 + pos.getX(i) / 15.5, 0.5 - pos.getZ(i) / 2.18);
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 288;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 2048, 288);
  for (let i = 0; i < 58000; i++) {
    c.fillStyle = "rgba(59,65,70,0.045)";
    c.fillRect(Math.random() * 2048, Math.random() * 288, 1, 1);
  }
  c.fillStyle = "#888d90";
  for (let x = 64; x < 2048; x += 128) {
    c.fillRect(x, 0, 1, 288);
    for (let y = 6; y < 288; y += 10) c.fillRect(x + 4, y, 2, 2);
  }
  for (const y of [45, 218]) {
    c.fillRect(0, y, 2048, 2);
    for (let x = 0; x < 2048; x += 9) c.fillRect(x, y + 5, 2, 2);
  }
  c.font = "bold 115px Arial";
  c.fillStyle = "#243848";
  c.fillText("OL–07", 1390, 174);
  c.beginPath();
  c.arc(482, 132, 70, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#f3f5ef";
  c.lineWidth = 10;
  c.beginPath();
  c.moveTo(430, 168);
  c.lineTo(482, 84);
  c.lineTo(534, 168);
  c.lineTo(482, 141);
  c.closePath();
  c.stroke();
  const material = base.clone();
  material.map = new T.CanvasTexture(canvas);
  material.map.colorSpace = T.SRGBColorSpace;
  material.map.anisotropy = 8;
  material.roughnessMap = material.map;
  return material;
}

export function buildAircraft(sky: T.Texture) {
  sky.mapping = T.EquirectangularReflectionMapping;
  const body = new T.Group();
  const paint = (color: number, metalness = 0.32, roughness = 0.31) =>
    new T.MeshStandardMaterial({ color, metalness, roughness, envMap: sky, envMapIntensity: 0.81 });
  const enamel = paint(0xf3edda),
    red = paint(0xd84013),
    ink = paint(0x192936),
    steel = paint(0x929998, 0.82),
    glass = paint(0x183749, 0.56, 0.14);
  const fit = (g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0, parent = body) => {
    const part = new T.Mesh(g, m);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  };
  function brace(from: number[], to: number[], radius: number, m: T.Material) {
    const a = new T.Vector3().fromArray(from),
      b = new T.Vector3().fromArray(to);
    const center = a.clone().lerp(b, 0.5);
    const rod = fit(
      new T.CylinderGeometry(radius, radius, a.distanceTo(b), 10),
      m,
      center.x,
      center.y,
      center.z,
    );
    rod.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
  }
  const sphere = new T.SphereGeometry(1, 24, 16);
  fit(
    hull([
      [-4.12, 0.01, 0.01, 0],
      [-4.1, 0.57, 0.57, 0],
      [-3.89, 0.79, 0.79, 0],
      [-3.05, 0.82, 0.82, 0],
      [-2.99, 0.75, 0.75, 0],
    ]),
    red,
  );
  fit(
    hull([
      [-3.04, 0.77, 0.77, 0],
      [-2.84, 0.8, 0.8, 0],
      [-1.5, 0.98, 1, 0.04],
      [0.55, 0.96, 0.98, 0.04],
      [1.5, 0.81, 0.81, 0.1],
      [3.6, 0.46, 0.46, 0.22],
      [5.6, 0.2, 0.25, 0.29],
      [5.92, 0.01, 0.01, 0.3],
    ]),
    enamel,
  );
  fit(
    hull([
      [-4.48, 0.01, 0.01, 0],
      [-4.27, 0.24, 0.24, 0],
      [-4.05, 0.28, 0.28, 0],
    ]),
    steel,
  );
  fit(
    hull([
      [-2.68, 0.48, 0.38, 0.32],
      [-1.56, 0.956, 0.67, 0.61],
      [0.68, 0.934, 0.66, 0.57],
      [1.52, 0.66, 0.4, 0.51],
    ]),
    glass,
  );
  const wing = airfoil(15.4, 2.1, 0.26);
  fit(wing, wingFinish(wing, enamel), 0, 1.15, -0.66);
  fit(airfoil(5.6, 1.32, 0.14), enamel, 0, 0.52, 4.75);
  const finShape = new T.Shape();
  finShape.moveTo(3.21, 0.49);
  finShape.lineTo(4.86, 2.55);
  finShape.quadraticCurveTo(4.99, 2.71, 5.24, 2.71);
  finShape.lineTo(5.76, 2.71);
  finShape.lineTo(5.69, 0.32);
  finShape.closePath();
  const fin = new T.ExtrudeGeometry(finShape, {
    depth: 0.105,
    bevelSegments: 3,
    bevelSize: 0.045,
    bevelThickness: 0.045,
  });
  fit(fin.translate(0, 0, -0.0525).rotateY(-Math.PI / 2), red);
  // Separate control surfaces pivot along the trailing edge, in aircraft coordinates.
  const surfaces = [-1, 1].map((side) => {
    function hinge(x: number, y: number, z: number, w: number, chord: number) {
      const panel = new T.Group();
      panel.position.set(x * side, y, z);
      body.add(panel);
      fit(new T.BoxGeometry(w, 0.044, chord), enamel, 0, 0, chord / 2, panel);
      fit(new T.BoxGeometry(w, 0.05, 0.038), ink, 0, 0, 0, panel);
      fit(new T.BoxGeometry(w, 0.047, 0.064), red, 0, 0, chord - 0.035, panel);
      return panel;
    }
    const flap = hinge(2.54, 1.15, 0.394, 2.97, 0.362);
    const aileron = hinge(5.43, 1.15, 0.394, 2.69, 0.282);
    const elevator = hinge(1.26, 0.52, 5.412, 1.9, 0.231);
    // Streamlined survey pods and forward-facing optical ports.
    fit(sphere, ink, side * 5.74, 0.934, -0.82).scale.set(0.188, 0.198, 0.825);
    fit(sphere, steel, side * 5.74, 0.932, -1.508).scale.set(0.136, 0.144, 0.21);
    fit(sphere, glass, side * 5.74, 0.932, -1.65).scale.set(0.101, 0.101, 0.091);
    fit(sphere, red, side * 5.74, 0.939, -0.15).scale.set(0.115, 0.124, 0.2);
    return { side, flap, aileron, elevator };
  });
  const beacon = new T.MeshBasicMaterial({ color: 0xff4631 });
  fit(sphere, beacon, 0, 2.766, 5.43).scale.set(0.087, 0.072, 0.138);
  brace([0, 0.91, 1.65], [0, 1.44, 1.93], 0.037, ink);
  brace([0, 1.44, 1.93], [0, 2.68, 5.18], 0.009, steel);
  const rubber = paint(0x15191d, 0.04, 0.86);
  function wheel(x: number, z: number, r: number) {
    const y = -2.06 + r;
    fit(new T.TorusGeometry(r * 0.7, r * 0.3, 14, 32).rotateY(Math.PI / 2), rubber, x, y, z);
    fit(new T.CylinderGeometry(r * 0.44, r * 0.44, 0.19, 28).rotateZ(Math.PI / 2), steel, x, y, z);
    fit(new T.CylinderGeometry(r * 0.2, r * 0.2, 0.23, 20).rotateZ(Math.PI / 2), enamel, x, y, z);
  }
  wheel(0, -2.94, 0.306);
  brace([0, -0.5, -2.68], [0, -1.75, -2.94], 0.072, steel);
  brace([0, -0.73, -2.2], [0, -1.52, -2.87], 0.04, steel);
  for (const s of [-1, 1]) {
    wheel(s * 1.6, 0.59, 0.41);
    brace([s * 0.48, -0.64, 0.1], [s * 1.54, -1.65, 0.59], 0.105, enamel);
    brace([s * 0.46, -0.55, 1.3], [s * 1.54, -1.65, 0.59], 0.043, steel);
    brace([s * 0.48, -0.69, -0.34], [s * 1.54, -1.65, 0.59], 0.03, ink);
    // Window posts wrap around the curved cockpit glazing.
    for (const z of [-1.55, -0.41, 0.57]) {
      brace([s * 0.96, 0.26, z], [s * 0.945, 0.68, z], 0.045, enamel);
      brace([s * 0.945, 0.68, z], [s * 0.57, 1.18, z], 0.044, enamel);
    }
    brace([s * 0.93, 0.29, 0.82], [s * 0.66, 1.07, 1.03], 0.046, ink);
    brace([s * 0.95, 0.31, -1.57], [s * 0.95, 0.31, 0.75], 0.031, ink);
    brace([s * 0.86, 0.2, -3.14], [s * 0.87, 0.2, -3.66], 0.044, steel);
    brace([s * 0.13, 1.87, 4.86], [s * 0.13, 1.87, 5.67], 0.024, enamel);
    for (const z of [-1.38, 0.14])
      brace([s * 0.74, -0.52, -0.68], [s * 5.27, 1.13, z], 0.058, enamel);

    brace([s * 0.08, 0.75, 4.95], [s * 1.96, 0.5, 4.79], 0.014, steel);
    fit(airfoil(1.12, 2.104, 0.265), red, s * 7.19, 1.15, -0.66);
    fit(airfoil(0.22, 2.105, 0.265), ink, s * 6.3, 1.15, -0.66);
    fit(airfoil(0.59, 1.324, 0.146), red, s * 2.538, 0.52, 4.75);
    for (const x of [2.4, 4.95, 6.05]) {
      fit(airfoil(0.008, 2.102, 0.261), steel, s * x, 1.15, -0.66);
    }
    fit(new T.BoxGeometry(6.68, 0.012, 0.022), ink, 3.94 * s, 1.28, -0.07);
    fit(new T.BoxGeometry(0.014, 0.195, 0.759), enamel, s * 0.106, 2.06, 5.318);
    fit(new T.BoxGeometry(0.014, 0.067, 0.842), ink, s * 0.106, 1.88, 5.274);
    const light = new T.MeshBasicMaterial({ color: s > 0 ? 0x41ffac : 0xff2405 });
    fit(sphere, light, s * 7.79, 1.18, -1.12).scale.set(0.07, 0.075, 0.14);
    const stripe = new T.BufferGeometry();
    const pts: number[] = [];
    for (const [z, x, y] of [
      [-2.9, 0.79, -0.08],
      [-1.5, 0.982, -0.08],
      [0.55, 0.97, 0],
      [1.5, 0.82, 0.08],
      [3.6, 0.47, 0.23],
      [5.57, 0.21, 0.28],
    ] as const) {
      pts.push(s * x, y - 0.09, z, s * x, y + 0.09, z);
    }
    stripe.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    stripe.setIndex(
      Array.from({ length: 5 }, (_, i) => [
        2 * i,
        2 * i + 1,
        2 * i + 2,
        2 * i + 1,
        2 * i + 2,
        2 * i + 3,
      ]).flat(),
    );
    stripe.computeVertexNormals();
    red.side = T.DoubleSide;
    fit(stripe, red);
  }
  const propeller = new T.Group();
  propeller.position.z = -4.17;
  body.add(propeller);
  const blur = new T.MeshBasicMaterial({
    color: 0xbec6cb,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const disc = fit(new T.CircleGeometry(1.62, 64), blur, 0, 0, 0, propeller);
  for (const sign of [-1, 1])
    fit(sphere, ink, 0, 0.83 * sign, 0, propeller).scale.set(0.095, 0.8, 0.026);
  for (const sign of [-1, 1])
    fit(sphere, red, 0, sign * 1.545, 0, propeller).scale.set(0.052, 0.09, 0.031);
  function animate(
    time: number,
    dt: number,
    bank: number,
    pitch: number,
    landing: boolean,
    parked: boolean,
  ) {
    disc.visible = !parked;
    if (!parked) propeller.rotation.z += dt * 57;
    beacon.color.setHex(!parked && time % 1.3 < 0.12 ? 0xfff1bc : 0xdf3014);
    for (const { side, flap, aileron, elevator } of surfaces) {
      flap.rotation.x = T.MathUtils.damp(flap.rotation.x, landing ? 0.5 : 0, 4, dt);
      aileron.rotation.x = -side * bank * 0.74;
      elevator.rotation.x = -pitch * 1.3;
    }
  }
  return { body, animate };
}
