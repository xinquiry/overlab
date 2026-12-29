import * as T from "three";
import { decantRig, extinguisherRig, type SourceBottle } from "./actionRigs.ts";
import { getCharacter } from "../content/characters/index.ts";
import type { PlayerState, SkillConfig } from "../engine/types.ts";
import {
  group,
  LabModels,
  makeSample,
  sampleRack,
  sampleProfile,
  setSampleFill,
  type HandPose,
  wristOffset,
} from "./labModels.ts";
import { counterHeight } from "./labRoom.ts";

// Cross sections and patches are specified in millimetres. The last channel
// is diffuse occlusion in creases, under overlapping cloth and at the roots.
type Vertex = [number, number, number, number?];
type Section = [y: number, width: number, depth: number, z?: number, shade?: number];

function patch(
  m: LabModels,
  parent: T.Group,
  paint: string | T.Material,
  columns: number,
  rows: number,
  point: (u: number, v: number, row: number) => Vertex,
) {
  const g = new T.PlaneGeometry(1, 1, columns, rows);
  const pos = g.getAttribute("position");
  const colors = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const [x, y, z, ao = 1] = point(i / columns, j / rows, j);
      const index = (rows - j) * (columns + 1) + i;
      pos.setXYZ(index, x / 1000, y / 1000, z / 1000);
      colors.setXYZ(index, ao, ao, ao);
    }
  if (typeof paint === "string" || paint.vertexColors) g.setAttribute("color", colors);
  g.computeVertexNormals();
  return m.surface(parent, paint, g);
}

function loft(
  m: LabModels,
  parent: T.Group,
  paint: string | T.Material,
  sections: Section[],
  power = 1,
  fold = 0,
) {
  const curve = (v: number) => Math.sign(v) * Math.abs(v) ** power;
  const surface = patch(m, parent, paint, 32, sections.length - 1, (u, _v, row) => {
    const [y, w, d, z = 0, ao = 1] = sections[row]!;
    const a = u * Math.PI * 2 - Math.PI;
    const pleat = fold * (0.55 * Math.sin(7 * a + y * 0.005) + 0.35 * Math.cos(11 * a - y * 0.002));
    return [
      curve(Math.sin(a)) * (w + pleat),
      y,
      z + curve(Math.cos(a)) * (d + pleat),
      ao * (1 + pleat * 0.019),
    ];
  });
  // The two UV edges meet down the back of each closed section.
  const normals = surface.geometry.getAttribute("normal");
  const n = new T.Vector3(),
    opposite = new T.Vector3();
  for (let i = 0; i < normals.count; i += 33) {
    n.fromBufferAttribute(normals, i)
      .add(opposite.fromBufferAttribute(normals, i + 32))
      .normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
    normals.setXYZ(i + 32, n.x, n.y, n.z);
  }
  return surface;
}

function piping(
  m: LabModels,
  node: T.Group,
  color: string | T.Material,
  r: number,
  points: Vertex[],
) {
  const curve = new T.CatmullRomCurve3(
    points.map(([x, y, z]) => new T.Vector3(x / 1000, y / 1000, z / 1000)),
  );
  return m.surface(node, color, new T.TubeGeometry(curve, points.length * 2, r / 1000, 6));
}

type Expression = "calm" | "focused" | "shocked" | "wince" | "happy" | "mischief";

// Tangent displays follow the bowed shield. Keep the emitters opaque so
// smoke, glass reflections and the visor itself composite over them in HDR.
function makeEyes(m: LabModels, head: T.Group) {
  const ink = m.finish("OLED " + head.id, {
    color: "#11232e",
    emissive: "#89f7ff",
    emissiveIntensity: 2.1,
    roughness: 1,
    envMapIntensity: 0,
  });
  const eyes = [-1, 1].map((s) => {
    const socket = group(head, s * 0.046, -0.012, 0.142);
    socket.rotation.y = s * 0.41;
    const eye = group(socket);
    const pill = m.oval(eye, ink, 0, 0, 0, 0.014, 0.029, 0.002);
    const ring = m.ring(eye, ink, 0, 0, 0, 0.022, 0.0058);
    ring.rotation.x = 0;
    const smile = piping(m, eye, ink, 6.4, [
      [-23, -9, 0],
      [-15, 5, 0],
      [0, 12, 0],
      [15, 5, 0],
      [23, -9, 0],
    ]);
    const pinch = piping(m, eye, ink, 6.2, [
      [s * 16, -18, 0],
      [-s * 16, 0, 0],
      [s * 16, 18, 0],
    ]);
    for (const glyph of [pill, ring, smile, pinch]) {
      glyph.visible = false;
      glyph.castShadow = glyph.receiveShadow = false;
    }
    return { s, eye, pill, ring, smile, pinch };
  });
  return (mood: Expression, t: number, look: number, down: number) => {
    const blink = Math.max(0, Math.cos(t * 1.85 + 0.62 * Math.sin(t * 0.79) + head.id)) ** 156;
    ink.emissiveIntensity = (mood === "shocked" ? 2.35 : 2.08) + 0.045 * Math.sin(t * 4.2);
    for (const { s, eye, pill, ring, smile, pinch } of eyes) {
      ring.visible = mood === "shocked";
      smile.visible = mood === "happy";
      pinch.visible = mood === "wince";
      pill.visible = !(ring.visible || smile.visible || pinch.visible);
      eye.position.set(0.008 * look, -0.007 * down, 0);
      const sly = mood === "mischief",
        focused = mood === "focused";
      pill.scale.set(
        sly || focused ? 0.022 : 0.014,
        (focused ? 0.011 : sly ? 0.013 : 0.028) * (1 - 0.94 * blink),
        0.002,
      );
      pill.rotation.z = s * (sly ? 0.54 : focused ? 0.26 : 0);
      smile.scale.y = 1 + 0.12 * Math.sin(t * 11);
    }
  };
}

function makeHead(m: LabModels, body: T.Group, accent: T.MeshPhysicalMaterial) {
  const head = group(body, 0, 0.738, 0.017);
  const shell = "#f4f5f2",
    gasket = "#202c35",
    joint = "#53646e";
  // The pressure seal sits behind the optical shield. The lower band rolls
  // under the chin and overlaps the articulated bellows on the neck.
  loft(
    m,
    head,
    gasket,
    [
      [-149, 74, 78, -6],
      [-139, 93, 101],
      [-94, 111, 125],
      [-57, 119, 134],
      [34, 122, 136],
      [80, 110, 127],
      [119, 0, 0],
    ],
    1,
  );
  loft(
    m,
    head,
    shell,
    [
      [-140, 84, 97, -3, 0.55],
      [-136, 94, 109, 0, 0.77],
      [-119, 106, 120, 5],
      [-97, 116, 131, 6],
      [-86, 120, 137, 4],
      [-82, 120, 138, 4],
      [-80, 116, 134, 3, 0.61],
    ],
    0.86,
  );

  loft(m, head, gasket, [
    [-85, 119, 137, 4],
    [-80, 122, 143, 4],
    [-73, 122, 143, 4],
    [-52, 118, 126],
  ]);
  // Continuous crown, with a shadow reveal and an inlaid band that is
  // legible even when looking down on a player from behind.
  loft(
    m,
    head,
    joint,
    [
      [44, 125, 140],
      [56, 127, 142],
      [62, 124, 140],
    ],
    0.9,
  );
  loft(
    m,
    head,
    accent,
    [
      [50, 127, 143],
      [52, 129, 145],
      [64, 128, 143],
    ],
    0.9,
  );
  loft(
    m,
    head,
    shell,
    [
      [61, 125, 142, 0, 0.73],
      [63, 129, 145],
      [67, 129, 145],
      [80, 125, 141, -2],
      [99, 116, 132, -4],
      [116, 104, 119, -6],
      [131, 87, 101, -8],
      [143, 65, 78, -9],
      [151, 41, 50, -9],
      [155, 19, 23, -9],
      [156, 0, 0, -9],
    ],
    0.9,
  );
  patch(m, head, shell, 40, 8, (u, v) => {
    const a = 1.54 + u * (2 * Math.PI - 3.08);
    const r = 119 + 7 * v + 5 * Math.sin(v * Math.PI);
    return [
      r * Math.sin(a),
      -84 + 132 * v,
      (r + 16) * Math.cos(a) - 1,
      0.8 + 0.2 * Math.sin(v * Math.PI),
    ];
  });
  // A recessed rear latch keeps the team color visible from the follow camera.
  m.box(head, gasket, 0, -0.017, -0.146, 0.082, 0.035, 0.009, 0.004);
  m.box(head, accent, 0, -0.016, -0.151, 0.068, 0.022, 0.004, 0.002);
  for (const side of [-1, 1])
    m.box(head, joint, side * 0.026, -0.016, -0.153, 0.0025, 0.014, 0.001);
  // Double curvature gives the shield a continuous moving softbox reflection.
  const visor = m.finish("smoked shield", {
    color: "#102432",
    transparent: true,
    opacity: 0.29,
    depthWrite: false,
    roughness: 0.14,
    metalness: 0.34,
    ior: 1.59,
    clearcoat: 1,
    clearcoatRoughness: 0.068,
    envMapIntensity: 1.6,
  });
  // Resolve the long strip lights that the low-resolution room probe
  // loses. Use world-space reflection so they slide as the head turns.
  visor.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      float grazing=pow(1.0-saturate(dot(normal,normalize(vViewPosition))),3.);
      float panels=smoothstep(0.04,0.085,abs(sin(5.0*atan(ray.x,ray.z))));
      float skylight=1.0-smoothstep(0.092,0.116,abs(ray.y-0.32));
      outgoingLight += vec3(0.47,0.68,0.88)*(0.12+grazing)*
        (0.44*smoothstep(-0.12,0.78,ray.y)+panels*skylight*0.72);
      #include <opaque_fragment>
    `,
    );
  };
  const shield = (u: number, v: number, lift = 0): Vertex => {
    const a = (u - 0.5) * (3.03 + 0.26 * Math.sin(Math.PI * v));
    const edge = 1 - Math.cos(a);
    const bow = 10 * (1 - (2 * v - 1) ** 2);
    return [
      (124 + bow + lift) * Math.sin(a),
      -80 + v * 126 + (30 - 24 * v) * edge ** 2,
      (148 + bow + lift) * Math.cos(a) + 4,
    ];
  };
  patch(m, head, "#071724", 48, 12, (u, v) => shield(u, v, -18));
  patch(m, head, visor, 64, 16, (u, v) => shield(u, v));
  for (const v of [0, 1]) {
    const edge = Array.from({ length: 41 }, (_, i) => shield(i / 40, v));
    piping(m, head, gasket, 5.3, edge);
    piping(
      m,
      head,
      joint,
      1.2,
      Array.from({ length: 41 }, (_, i) => shield(i / 40, v, 5)),
    );
  }
  // Recessed acoustic filters with a perforated disk and bayonet bezel.
  for (const side of [-1, 1]) {
    const ear = group(head, side * 0.122, -0.017, -0.023);
    ear.rotation.z = (-side * Math.PI) / 2;
    loft(m, ear, gasket, [
      [-22, 56, 56],
      [4, 57, 57],
      [10, 54, 54],
      [13, 47, 47],
    ]);
    loft(m, ear, shell, [
      [7, 51, 51],
      [11, 54, 54],
      [18, 51, 51],
      [21, 47, 47],
      [21, 34, 34],
      [19, 31, 31],
    ]);
    m.ring(ear, accent, 0, 0.021, 0, 0.039, 0.004);
    m.tube(ear, joint, 0, 0.016, 0, 0.034, 0.007);
    for (let i = -3; i <= 3; i++)
      m.box(ear, gasket, i * 0.007, 0.0195, 0, 0.0038, 0.002, 0.049 - i * i * 0.003, 0.001);
    // A flush panel joint follows the crown back to the filter housing.
    piping(m, head, joint, 1.2, [
      [side * 124, 65, -47],
      [side * 117, 80, -61],
      [side * 103, 99, -76],
      [side * 85, 116, -84],
      [side * 62, 131, -85],
      [side * 42, 139, -80],
    ]);
    for (let i = 0; i < 3; i++)
      m.box(
        head,
        gasket,
        side * (0.018 + i * 0.009),
        -0.101,
        0.135 - i * 0.002,
        0.004,
        0.014,
        0.004,
        0.001,
      ).rotation.x = 0.37;
  }
  m.bake(head);
  // A short optical strip sits against the lower left of the shield.
  const readout = group(head, 0, -0.055, 0);
  const indicator = m.finish("indicator" + head.id, {
    color: accent.color,
    emissive: accent.color,
    roughness: 0.26,
  });
  patch(m, readout, indicator, 18, 1, (u, v) => {
    const [x, y, z] = shield(0.57 + u * 0.162, 0.182 + 0.024 * v, 0.85);
    return [x, y + 55, z];
  });
  const [x, y, z] = shield(0.753, 0.193, 0.6);
  m.oval(head, indicator, x / 1000, y / 1000, z / 1000, 0.0022);
  head.scale.setScalar(1.105);
  return { head, readout, indicator, express: makeEyes(m, head) };
}

// Taper each glove finger from knuckle to pad, closing the last few
// millimetres along the bend so there is no separate sphere at the seam.
function gloveDigit(
  m: LabModels,
  parent: T.Group,
  glove: string,
  radius: number,
  points: Vertex[],
) {
  const curve = new T.CatmullRomCurve3(
    points.map(([x, y, z]) => new T.Vector3(x, y, z).multiplyScalar(0.001)),
  );
  const segments = 18,
    sides = 10;
  const tube = new T.TubeGeometry(curve, segments, radius / 1000, sides);
  const positions = tube.getAttribute("position");
  const center = new T.Vector3(),
    point = new T.Vector3();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, center);
    const cap = T.MathUtils.clamp((u - 0.84) / 0.16, 0, 1);
    const scale = (1 - 0.22 * u) * Math.sqrt(1 - cap * cap);
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j;
      point.fromBufferAttribute(positions, index).lerp(center, 1 - scale);
      positions.setXYZ(index, point.x, point.y, point.z);
    }
  }
  tube.computeVertexNormals();
  m.surface(parent, glove, tube);
}

export const elbowToPalm = 0.343;
export const elbowToWrist = elbowToPalm - wristOffset;

export function forearm(m: LabModels, arm: T.Group, s: number, accent: T.Material, glove: string) {
  const coat = "#e9eeed";
  const elbow = group(arm);
  loft(
    m,
    elbow,
    coat,
    [
      [-246, 46, 47, 0, 0.61],
      [-225, 55, 57],
      [-212, 51, 55, 0, 0.73],
      [-187, 60, 60],
      [-166, 55, 57],
      [-89, 68, 72],
      [-49, 73, 74],
      [-28, 67, 67, 0, 0.76],
      [0, 61, 63],
    ],
    1,
    2.7,
  );
  loft(m, elbow, glove, [
    [-306, 0, 0],
    [-299, 27, 33],
    [-282, 34, 42],
    [-258, 45, 48, 0, 0.66],
    [-229, 45, 46],
  ]);
  loft(m, elbow, "#f8f8f4", [
    [-260, 42, 43, 0, 0.65],
    [-257, 50, 52],
    [-250, 52, 53],
    [-216, 59, 61],
    [-212, 58, 60],
    [-210, 49, 54, 0, 0.7],
  ]);
  loft(m, elbow, accent, [
    [-254, 52, 54],
    [-245, 54, 56],
  ]);
  m.oval(elbow, m.steel, s * 0.055, -0.235, 0, 0.004, 0.007, 0.007);
  // The lens sees the inside of the cuff, looking back along the sleeve.
  patch(m, elbow, "#202c35", 12, 2, (u, v) => {
    const a = -s * 1.32 + (u - 0.5) * 1.22;
    return [(57 + 5 * v) * Math.sin(a), -243 + 28 * v, (59 + 5 * v) * Math.cos(a)];
  });
  for (let i = 0; i < 5; i++) {
    const a = -s * (0.9 + i * 0.21);
    m.box(
      elbow,
      accent,
      Math.sin(a) * 0.061,
      -0.229,
      Math.cos(a) * 0.063,
      0.008,
      0.009 + i * 0.003,
      0.004,
      0.001,
    ).rotation.y = a;
  }
  m.bake(elbow);
  const palm = group(elbow, 0, -elbowToPalm, 0);
  loft(
    m,
    palm,
    glove,
    [
      [-31, 0, 0, 0, 0.6],
      [-30, 13, 33, 0, 0.73],
      [-21, 22, 47],
      [8, 25, 47],
      [31, 27, 41],
      [54, 31, 37],
      [65, 25, 35],
      [67, 0, 0],
    ],
    0.83,
  );
  m.bake(palm);
  const thumb = group(palm, 0, 0.027, 0.026);
  gloveDigit(m, thumb, glove, 13, [
    [0, 0, 0],
    [-s * 17, -16, 18],
    [-s * 31, -36, 19],
    [-s * 46, -53, 2],
  ]);
  const fingers = group(palm, 0, -0.019, 0);
  for (let i = 0; i < 4; i++) {
    const digit = group(fingers, 0, 0, (i - 1.5) * 0.021);
    const len = [57, 70, 76, 69][i]!;
    gloveDigit(m, digit, glove, i === 0 ? 9.4 : 10.7, [
      [0, 6, 0],
      [0, -len * 0.41, 0],
      [-s * 6, -len * 0.64, 0],
      [-s * 21, -len * 0.86, 0],
      [-s * 39, -len * 0.96, 0],
    ]);
  }
  m.bake(fingers);

  // Resolve the wrist first. Cancel the entire forearm transform at the
  // glove so sleeve stretch and torso breathing cannot disturb contact.
  function hold(frame: T.Group, pose: HandPose) {
    elbow.updateWorldMatrix(true, false);
    palm.matrixAutoUpdate = false;
    palm.matrix.copy(elbow.matrixWorld).invert().multiply(frame.matrixWorld).multiply(pose.matrix);
    palm.matrixWorldNeedsUpdate = true;
    fingers.rotation.z = -s * pose.curl;
    thumb.rotation.z = -s * pose.thumb;
  }
  function relax() {
    palm.matrixAutoUpdate = true;
    thumb.rotation.z = 0;
    elbow.scale.y = 1;
  }
  return { elbow, palm, fingers, s, hold, relax };
}

// Keep the camera dip, arm lift and torso lean in phase throughout a vault.
export function vaultPulse(remaining: number, duration = 0.22): number {
  if (!(remaining > 0)) return 0;
  const climbPhase = 1 - Math.min(1, remaining / Math.max(0.01, duration));
  return Math.sin(climbPhase * Math.PI);
}

/** A persistent pose per player, including modifiers that can overlap an interaction. */
export interface ResearchAction {
  kind: "idle" | "insert" | "pour" | "throw" | "adjust" | "spray" | "decant" | "slip";
  bottle: SourceBottle | null;
  target: T.Vector3;
  item: string;
  progress: number;
  twist: number;
  insertPulse: number;
  assistPulse: number;
  assistKind: SkillConfig["kind"];
  holdingHeat: number;
  skatingTilt: { x: number; z: number };
  alertLevel: number;
  happyUntil: number;
  glance?: T.Vector3;
  previewYaw?: number;
  freshGlow: number;
  freshColor: string;
}

// Each quarter has its own waist hinge. The longer back panels overlap at
// the side seam and open into a high centre vent as the legs separate.
function coatPanel(m: LabModels, hip: T.Group, side: number, rear: boolean) {
  const node = group(hip);
  node.name = rear ? "vent" : "flap";
  const surface = (u: number, v: number): Vertex => {
    const f = 1 - v;
    const a = (side < 0 !== rear ? 1 - u : u) * (1.57 + 0.074 * v) + 0.065 * f * f;
    const pleat = 4 * Math.sin(a * 7 + f) * f;
    return [
      side * (210 + 35 * f + pleat) * Math.sin(a),
      46 - (rear ? 390 : 322) * f + f ** 3 * (32 * Math.cos(a) ** 8 + 14 * Math.sin(a)),
      (rear ? -1 : 1) * (143 + 46 * f + pleat) * Math.cos(a),
      0.8 + 0.18 * Math.sin(v * 2.7) + pleat * 0.016,
    ];
  };
  patch(
    m,
    node,
    m.finish("vented twill", {
      color: "#e9eeed",
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.82,
    }),
    16,
    8,
    surface,
  );
  piping(
    m,
    node,
    "#afc1c5",
    2.5,
    Array.from({ length: 13 }, (_, i) => surface(i / 12, 0.026)),
  );
  if (!rear) {
    const pocket = (u: number, v: number): Vertex => {
      const [x, y, z] = surface(0.5 + (u - 0.5) * 0.42, 0.46 + v * 0.38);
      return [x + side * 4, y, z + 5, 0.79 + 0.21 * v];
    };
    patch(m, node, "#e9eeed", 10, 5, pocket);
    piping(
      m,
      node,
      "#afc1c5",
      3.5,
      [0, 0.25, 0.5, 0.75, 1].map((u) => pocket(u, 1)),
    );
  }
  m.bake(node);
  return node;
}

function utilityBelt(m: LabModels, hip: T.Group, accent: T.Material) {
  const belt = group(hip, 0, 0.065, 0);
  const rubber = "#202c35";
  loft(
    m,
    belt,
    rubber,
    [
      [-48, 208, 141],
      [-43, 217, 149],
      [36, 207, 140],
      [41, 196, 132],
    ],
    0.82,
  );
  m.box(belt, "#485965", 0, 0, 0.149, 0.134, 0.066, 0.022, 0.009);
  m.box(belt, rubber, 0.019, 0, 0.16, 0.073, 0.04, 0.005, 0.003);
  m.box(belt, accent, -0.036, 0, 0.161, 0.014, 0.043, 0.004);
  const badge = group(belt, -0.144, -0.015, 0.122);
  badge.rotation.y = -0.52;
  m.box(badge, "#46555e", 0, 0.039, 0, 0.052, 0.066, 0.022, 0.005);
  m.box(badge, "#d6e0e3", 0, 0, 0.013, 0.082, 0.113, 0.024, 0.008);
  m.box(badge, "#0e2330", 0, 0.012, 0.026, 0.066, 0.055, 0.005, 0.004);
  const led = m.finish("dosimeter", {
    color: "#113535",
    emissive: "#55fcd9",
    emissiveIntensity: 1.35,
  });
  m.oval(badge, led, 0.021, -0.034, 0.028, 0.005);
  for (let i = 0; i < 5; i++)
    m.box(badge, led, -0.021 + i * 0.01, 0.01, 0.029, 0.005, 0.008 + i * 0.004, 0.002);
  const rack = group(belt, 0.156, 0.008, 0.112);
  rack.rotation.y = 0.72;
  for (const s of [-1, 1]) {
    m.tube(rack, "#9bcace", 0.024 * s, 0.008, 0.014, 0.019, 0.114);
    m.tube(rack, accent, 0.024 * s, 0.063, 0.014, 0.021, 0.023);
  }
  m.box(rack, rubber, 0, -0.028, 0.021, 0.104, 0.065, 0.05, 0.009);
  m.box(rack, "#667987", 0, -0.015, 0.046, 0.097, 0.013, 0.004);
  return belt;
}

export function researcher(m: LabModels, parent: T.Object3D, id: string, items?: string[]) {
  const root = group(parent);
  const hip = group(root, 0, 0.96, 0);
  const body = group(hip);
  // Keep the trim as an independent finish when baking the joints. Swapping
  // specialists only changes uniforms on the already uploaded rig.
  const accent = m.finish("trim" + root.id, {
    color: getCharacter(id).accentColor,
    roughness: 0.48,
  });
  let characterId = id;
  const coat = "#e9eeed",
    seam = "#afc1c5",
    navy = "#243647",
    glove = "#217993";
  const belt = utilityBelt(m, hip, accent);
  m.bake(belt);
  m.oval(hip, navy, 0, 0, 0, 0.209, 0.115, 0.143);
  loft(
    m,
    body,
    coat,
    [
      [-17, 213, 143, 0, 0.83],
      [12, 211, 141],
      [59, 199, 132],
      [84, 195, 126],
      [104, 198, 128],
      [121, 195, 126, 0, 0.88],
      [164, 184, 121],
      [254, 202, 135],
      [346, 217, 147],
      [410, 220, 149],
      [469, 239, 146],
      [501, 222, 131],
      [526, 173, 109],
      [544, 121, 92, 0, 0.75],
      [555, 78, 73, 0, 0.59],
      [557, 0, 0],
    ],
    0.86,
    3.2,
  );
  loft(m, body, navy, [
    [528, 82, 84],
    [562, 74, 76],
    [604, 76, 81],
    [644, 68, 72],
  ]);
  for (const y of [0.574, 0.587, 0.6]) m.ring(body, "#384954", 0, y, 0.006, 0.08, 0.006);
  m.ring(body, accent, 0, 0.606, 0.006, 0.084, 0.004);
  loft(m, body, navy, [
    [519, 95, 105],
    [552, 86, 88],
    [565, 74, 76],
    [577, 70, 72],
    [579, 61, 62, 0, 0.7],
  ]);
  // Raised rear collar with the two ends turning down onto the lapels.
  patch(m, body, coat, 44, 5, (u, v) => {
    const a = 0.68 + u * (Math.PI * 2 - 1.36);
    return [
      (92 - 9 * v) * Math.sin(a),
      536 + 55 * v - 21 * v * Math.cos(a),
      (102 - 9 * v) * Math.cos(a),
      0.66 + v * 0.35,
    ];
  });
  // A sealed storm zip meets the standing collar. The contoured yoke
  // wraps both shoulders and drops to a shallow V between the scapulae.
  loft(
    m,
    body,
    "#364957",
    [
      [409, 217, 146],
      [424, 230, 155],
      [465, 244, 152],
      [505, 223, 136],
      [530, 180, 114],
      [545, 126, 94],
      [552, 85, 86],
    ],
    0.86,
  );
  for (const s of [-1, 1]) {
    for (const front of [-1, 1]) {
      piping(m, body, accent, 5, [
        [0, 423, front * 156],
        [s * 114, 428, front * 142],
        [s * 188, 440, front * 103],
        [s * 223, 451, front * 66],
      ]);
      piping(m, body, "#dbe6e7", 2.5, [
        [s * 90, 537, front * 93],
        [s * 147, 516, front * 99],
        [s * 211, 490, front * 71],
      ]);
    }
    piping(m, body, "#d3dddb", 1.7, [
      [s * 136, 411, -129],
      [s * 111, 282, -126],
      [s * 88, 123, -121],
      [s * 120, 0, -130],
    ]);
    m.oval(body, m.steel, s * 0.088, 0.094, -0.134, 0.008, 0.008, 0.004);
  }
  piping(m, body, "#344853", 5, [
    [0, 103, 135],
    [0, 169, 129],
    [0, 255, 143],
    [0, 348, 154],
    [0, 426, 161],
    [0, 492, 146],
    [0, 535, 111],
    [0, 559, 87],
  ]);
  m.box(body, m.steel, 0, 0.402, 0.159, 0.017, 0.044, 0.009, 0.004);
  const badge = group(body, -0.121, 0.333, 0.133);
  badge.rotation.y = -0.38;
  m.box(badge, navy, 0, 0, 0, 0.09, 0.122, 0.009, 0.004);
  m.box(badge, "#f9faf8", 0, 0, 0.005, 0.082, 0.113, 0.003, 0.002);
  m.box(badge, accent, 0, 0.042, 0.008, 0.082, 0.023, 0.003);
  m.box(badge, navy, -0.018, 0.005, 0.008, 0.031, 0.035, 0.002);
  m.box(badge, m.steel, 0, 0.062, 0.01, 0.019, 0.027, 0.004, 0.002);
  for (let i = 0; i < 4; i++)
    m.box(badge, navy, 0.019, 0.015 - i * 0.007, 0.008, 0.027, 0.002, 0.001);
  for (let i = 0; i < 18; i++)
    m.box(badge, navy, 0.0036 * i - 0.031, -0.035, 0.008, i % 3 ? 0.001 : 0.0026, 0.015, 0.001);
  const breast = group(body, 0.121, 0.325, 0.134);
  breast.rotation.y = 0.39;
  m.box(breast, coat, 0, 0, 0, 0.108, 0.114, 0.009, 0.004);
  m.box(breast, seam, 0, 0.045, 0.005, 0.106, 0.003, 0.002);
  for (const s of [-1, 1]) {
    m.tube(breast, s < 0 ? accent : navy, 0.018 + s * 0.011, 0.073, 0.004, 0.006, 0.044);
    m.box(breast, m.steel, 0.018 + s * 0.011, 0.056, 0.009, 0.004, 0.044, 0.004);
  }
  m.bake(body);
  const { head, readout, indicator, express } = makeHead(m, body, accent);
  const limbs = [-1, 1].map((s) => {
    const front = coatPanel(m, hip, s, false),
      rear = coatPanel(m, hip, s, true);
    const leg = group(hip, s * 0.101, 0, 0);
    loft(
      m,
      leg,
      navy,
      [
        [-443, 65, 69],
        [-421, 78, 81, 1, 0.76],
        [-412, 84, 86],
        [-401, 85, 90],
        [-374, 81, 83],
        [-214, 94, 107],
        [0, 98, 114],
      ],
      0.89,
      2,
    );
    m.oval(leg, "#202c35", 0, -0.45, 0, 0.083, 0.085, 0.086);
    m.bake(leg);
    const knee = group(leg, 0, -0.45, 0);
    loft(
      m,
      knee,
      navy,
      [
        [-389, 49, 51, 0, 0.6],
        [-345, 53, 55],
        [-330, 59, 61],
        [-313, 70, 70, -6, 0.73],
        [-292, 76, 76, -6],
        [-271, 71, 75, -9],
        [-178, 77, 82, -15],
        [-117, 83, 85, -13],
        [-55, 78, 76, 0, 0.81],
        [-33, 77, 76],
        [-21, 67, 69, 0, 0.74],
      ],
      0.91,
      2.7,
    );
    // Toe spring, heel counter and two densities of moulded outsole.
    for (const h of [-0.012, -0.028]) m.ring(knee, "#202c35", 0, h, 0, 0.079, 0.005);
    m.oval(knee, "#202c35", 0, -0.397, 0, 0.062, 0.073, 0.064);
    m.ring(knee, "#202c35", 0, -0.322, 0, 0.065, 0.007);
    m.bake(knee);
    const ankle = group(knee, 0, -0.42, 0);
    ankle.name = "ankle";
    const shoe = group(ankle, 0, 0.42, 0.045);
    shoe.rotation.y = 0.085 * s;
    loft(
      m,
      shoe,
      "#18232a",
      [
        [-508, 0, 0, 8],
        [-508, 69, 134, 8],
        [-504, 78, 148, 9],
        [-489, 79, 149, 9],
        [-484, 78, 146, 9],
      ],
      0.67,
    );
    loft(
      m,
      shoe,
      "#f4f6f5",
      [
        [-490, 79, 149, 9],
        [-483, 80, 150, 9],
        [-469, 78, 146, 9],
        [-462, 75, 144, 9],
      ],
      0.67,
    );
    loft(
      m,
      shoe,
      "#d6e0e3",
      [
        [-471, 76, 145, 10],
        [-448, 75, 142, 11],
        [-434, 74, 133, 7],
        [-418, 72, 106, -14],
        [-388, 71, 86, -36],
        [-349, 74, 80, -44],
        [-333, 73, 77, -44],
        [-331, 59, 62, -44, 0.61],
      ],
      0.72,
    );
    for (let i = 0; i < 4; i++) {
      const y = -409 + i * 12,
        z = 90 - i * 13;
      piping(m, shoe, i === 3 ? accent : "#677885", 3.2, [
        [-43, y, z - 11],
        [0, y + 3, z],
        [43, y, z - 11],
      ]);
    }
    piping(m, shoe, accent, 3, [
      [s * 75, -444, 36],
      [s * 74, -417, -23],
      [s * 68, -410, -88],
    ]);
    m.bake(ankle);
    const arm = group(body, s * 0.224, 0.479, 0);
    m.oval(arm, "#202c35", 0, 0, 0, 0.076, 0.067, 0.082);
    m.oval(arm, "#202c35", 0, -0.331, 0, 0.073, 0.075, 0.074);
    for (const h of [-0.315, -0.331, -0.347]) m.ring(arm, "#202c35", 0, h, 0, 0.071, 0.005);
    loft(
      m,
      arm,
      coat,
      [
        [-324, 55, 56],
        [-311, 67, 68],
        [-291, 64, 69, 0, 0.8],
        [-269, 72, 73],
        [-245, 68, 72],
        [-153, 75, 81],
        [-73, 78, 85],
        [-25, 76, 81],
        [11, 66, 70],
        [33, 46, 53],
        [43, 19, 27],
        [45, 0, 0],
      ],
      1,
      2.4,
    );
    loft(
      m,
      arm,
      accent,
      [
        [-81, 81, 88],
        [-70, 81, 88],
      ],
      1,
      2.4,
    );
    const tab = group(arm, s * 0.076, -0.119, 0);
    m.box(tab, navy, 0, 0, 0, 0.01, 0.072, 0.064, 0.005);
    m.box(tab, accent, s * 0.005, 0.012, 0, 0.004, 0.036, 0.057, 0.002);
    m.box(tab, coat, s * 0.005, -0.018, 0, 0.004, 0.006, 0.042);
    m.bake(arm);
    const sleeve = forearm(m, arm, s, accent, glove);
    sleeve.elbow.position.y = -0.331;
    return { leg, knee, ankle, front, rear, ventVelocity: 0, arm, ...sleeve };
  });
  const extinguisherRig3D = extinguisherRig(m, hip);
  const decanter = decantRig(m, hip);
  const load = group(hip, 0, 0.035, 0.47);
  const glow = new T.PointLight(0xffffff, 0, 0.8, 1.5);
  // Keep the light count constant across camera and player changes. Hiding
  // a parent light would force WebGL to recompile the entire room.
  parent.add(glow);
  const samples = m.mountProp ? sampleRack(m, load, items) : new Map<string, T.Group>();
  const upper = new T.Quaternion(),
    lower = new T.Quaternion(),
    unit = new T.Vector3(),
    point = new T.Vector3(),
    grip = new T.Vector3();
  const down = new T.Vector3(0, -1, 0);
  const direction = new T.Vector3(),
    pole = new T.Vector3(),
    joint = new T.Vector3();
  // Solve in torso space. A downward, outward pole keeps the elbow off
  // the chest while the wrist tracks a grip or a moving switch.
  function reachHand(
    limb: (typeof limbs)[number],
    target: T.Vector3,
    amount: number,
    twist: number,
    gripKind?: "stock" | "neck" | "carry",
  ) {
    const { arm, elbow, palm, s } = limb;
    direction.copy(body.worldToLocal(target)).sub(arm.position);
    const forearm = gripKind ? Math.max(elbowToWrist, direction.length() - 0.33) : elbowToPalm;
    if (gripKind) elbow.scale.y = forearm / elbowToWrist;
    const distance = T.MathUtils.clamp(direction.length(), 0.105, 0.33 + forearm);
    direction.normalize();
    // Flare the elbow for wide objects and lift it clear of a flask's
    // bulb. Let it drop under the inverted stock bottle during decanting.
    const flare = gripKind && gripKind !== "stock" ? 2 : 0.47;
    pole
      .set(s * flare, gripKind === "neck" ? -0.22 : -1, -0.32)
      .addScaledVector(direction, -pole.dot(direction))
      .normalize();
    const along = (0.331 ** 2 - forearm ** 2 + distance ** 2) / (2 * distance);
    joint
      .copy(direction)
      .multiplyScalar(along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, 0.331 ** 2 - along ** 2)));
    upper.setFromUnitVectors(down, unit.copy(joint).normalize());
    lower.setFromUnitVectors(down, direction.multiplyScalar(distance).sub(joint).normalize());
    arm.quaternion.slerp(upper, amount);
    elbow.quaternion.slerp(upper.invert().multiply(lower), amount);
    palm.rotation.y = twist * amount;
  }
  let oriented = false,
    stunAge = 0;
  let heading = 0,
    face = -1,
    prevX = 0,
    prevZ = 0;
  let speedSmooth = 0,
    jumpBlend = 0,
    walkBlend = 0,
    runBlend = 0,
    carryBlend = 0,
    workBlend = 0,
    slipBlend = 0,
    sprayBlend = 0;
  let phase = 0,
    yawRate = 0,
    coatLagX = 0,
    coatLagZ = 0,
    gaze = 0,
    settle = 0;
  let lastItem = "",
    activeSample: T.Group | undefined;
  const { damp, clamp, smoothstep, lerp } = T.MathUtils;
  const offset = new T.Vector3();
  function reset() {
    oriented = false;
    stunAge =
      speedSmooth =
      jumpBlend =
      walkBlend =
      runBlend =
      carryBlend =
      workBlend =
      slipBlend =
      sprayBlend =
        0;
    phase = yawRate = coatLagX = coatLagZ = gaze = settle = 0;
    lastItem = "";
    for (const limb of limbs) {
      limb.front.rotation.x = limb.rear.rotation.x = limb.ventVelocity = 0;
    }
    offset.setScalar(0);
    glow.intensity = 0;
    express("calm", 0, 0, 0);
  }
  function update(p: PlayerState, t: number, dt: number, action: ResearchAction) {
    if (characterId !== p.characterId) {
      characterId = p.characterId;
      accent.color.set(getCharacter(characterId).accentColor);
      indicator.color.copy(accent.color);
      indicator.emissive.copy(accent.color);
    }
    const aim = action.kind === "idle" ? undefined : action.target;
    // Routed movement is integrated directly into position by the simulator.
    // Preserve the last continuous heading while the discrete face is unchanged.
    const speed = Math.hypot(p.vx, p.vy);
    const dx = p.x - prevX,
      dz = p.y - prevZ;
    const travel = oriented && dt > 0 ? Math.min(15, Math.hypot(dx, dz) / dt) : 0;
    prevX = p.x;
    prevZ = p.y;
    if (action.previewYaw !== undefined) heading = action.previewYaw;
    else if (aim) heading = Math.atan2(aim.x - p.x, aim.z - p.y);
    else if (speed > 0.18) heading = Math.atan2(p.vx, p.vy);
    else if (travel > 0.18 && p.walk) heading = Math.atan2(dx, dz);
    else if (!oriented || p.face !== face) heading = (p.face * Math.PI) / 4;
    face = action.previewYaw === undefined ? p.face : -1;
    const turn = Math.atan2(
      Math.sin(heading - root.rotation.y),
      Math.cos(heading - root.rotation.y),
    );
    if (p.stun && !stunAge && oriented)
      offset
        .copy(root.position)
        .sub(point.set(p.x, p.z, p.y))
        .clampLength(0, 0.78);
    stunAge = p.stun ? stunAge + dt : 0;
    offset.multiplyScalar(Math.exp(-dt * 13));
    root.position.set(p.x, p.z, p.y).add(offset);
    const step = damp(0, turn, aim ? 26 : 14, dt);
    root.rotation.y = oriented ? root.rotation.y + step : heading;
    yawRate = damp(yawRate, oriented && dt > 0 ? clamp(step / dt, -8, 8) : 0, 11, dt);
    oriented = true;
    const pace = p.stun || p.slipTimer ? 0 : speed > 0.18 ? speed : travel;
    speedSmooth = damp(speedSmooth, pace, 11, dt);
    settle = damp(settle, clamp((pace - speedSmooth) / 4.5, -1, 1), 15, dt);
    walkBlend = damp(walkBlend, smoothstep(pace, 0.06, 2.7), 14, dt);
    runBlend = damp(runBlend, p.dash > 0 ? 1 : smoothstep(pace, 5, 9), 16, dt);
    phase =
      (phase + dt * (5.5 + Math.min(speedSmooth, 6) * 1.72 + 5 * runBlend) * walkBlend) %
      (Math.PI * 2);
    const { progress: u, insertPulse, assistPulse, holdingHeat, skatingTilt } = action;
    const placing = action.kind === "insert";
    const skid = Math.hypot(skatingTilt.x, skatingTilt.z);
    const sideways =
      Math.cos(root.rotation.y) * skatingTilt.x - Math.sin(root.rotation.y) * skatingTilt.z;
    const vault = p.slipTimer ? 0 : vaultPulse(p.climbing, p.climbDuration || 0.22);
    const onBench = p.vz === 0 && Math.abs(p.z - counterHeight) < 0.01;
    const jumping = p.z > 0.06 && !p.slipTimer && !onBench;
    jumpBlend = damp(jumpBlend, jumping ? 1 : 0, 20, dt);
    const tuck = Math.max(jumpBlend, vault);
    const gait = walkBlend * (1 - 0.87 * skid) * (1 - 0.85 * tuck);
    const stride = Math.sin(phase) * (0.52 + 0.26 * runBlend) * gait;
    const bank = clamp(yawRate * 0.029, -0.21, 0.21) * walkBlend;
    const breath = Math.sin(t * 2.7 + root.id) * (1 - walkBlend);
    const weight = Math.sin(t * 1.32 + root.id) * (1 - walkBlend);
    const tremor = holdingHeat ** 3 * Math.sin(t * 54);
    const snap = assistPulse * (action.assistKind === "mash" ? 1 : 0.62);
    const pour = action.kind === "pour";
    const throwing = action.kind === "throw";
    const spray = action.kind === "spray";
    const slipping = action.kind === "slip";
    const decant = action.kind === "decant";
    const fall = slipping ? smoothstep(u, 0, 0.28) : 0;
    const rise = slipping ? T.MathUtils.smoothstep(u, 0.68, 1) : 0;
    const brace = slipping
      ? T.MathUtils.smoothstep(u, 0.58, 0.76) * (1 - T.MathUtils.smoothstep(u, 0.8, 0.99))
      : 0;
    const wind = throwing ? Math.sin(Math.PI * Math.min(1, u / 0.34)) : 0;
    const swing = throwing
      ? T.MathUtils.smoothstep(u, 0.17, 0.34) * (1 - T.MathUtils.smoothstep(u, 0.43, 0.9))
      : 0;
    const tilt = pour
      ? T.MathUtils.smoothstep(u, 0.07, 0.38) * (1 - T.MathUtils.smoothstep(u, 0.76, 0.99))
      : 0;
    const reach =
      t < p.reach ? Math.sin(Math.PI * T.MathUtils.clamp((p.reach - t) / 0.24, 0, 1)) : 0;
    const workTarget =
      action.kind === "adjust"
        ? u
        : decant
          ? Math.sin(u * Math.PI) * 0.67
          : pour || placing
            ? insertPulse
            : spray
              ? 1
              : throwing
                ? 0
                : reach * 0.65;
    workBlend = damp(workBlend, workTarget, 24, dt);
    const work = workBlend;
    sprayBlend = damp(sprayBlend, spray ? 1 : 0, 24, dt);
    slipBlend = damp(slipBlend, fall * (1 - rise), 45, dt);
    const recoil = p.stun ? Math.sin(Math.min(1, stunAge / 0.34) * Math.PI) : 0;
    const stagger = p.stun ? Math.min(1, p.stun * 4) : 0;
    const adjust = action.kind === "adjust" ? work : 0;
    const reachDistance = aim ? Math.hypot(aim.x - p.x, aim.z - p.y) : 0;
    const extend = adjust * T.MathUtils.smoothstep(reachDistance, 0.56, 0.86);
    const lean =
      work * (pour ? 0.21 : placing ? 0.32 : decant ? 0.18 : aim && aim.y > 1.68 ? 0.29 : 0.37) -
      0.51 * sprayBlend +
      0.095 * snap +
      0.014 * tremor +
      0.16 * skid +
      0.24 * vault;
    const pitch = walkBlend * 0.105 + runBlend * 0.14 + settle * 0.13;
    const contact = Math.sin(phase) ** 2;
    const sway = -0.032 * Math.cos(phase) * gait + 0.017 * weight;
    const twist = stride * 0.21 * (1 - work * 0.76);
    hip.rotation.y = -twist;
    hip.position.set(
      sway,
      0.957 -
        gait * (0.009 + contact * (0.048 + 0.038 * runBlend)) -
        0.019 * Math.max(0, -settle) -
        0.08 * stagger -
        0.066 * skid -
        0.025 * holdingHeat -
        0.046 * sprayBlend,
      work * 0.075 + 0.075 * extend - 0.081 * recoil - 0.17 * sprayBlend,
    );
    body.position.y = 0.006 * breath;
    body.scale.x = 1 + 0.009 * breath;
    body.rotation.set(
      lean +
        pitch +
        0.26 * stagger -
        0.84 * recoil -
        0.28 * wind +
        0.24 * swing +
        0.012 * sprayBlend * Math.sin(t * 46),
      2 * twist + 0.72 * wind - 0.54 * swing + 0.6 * extend - 0.13 * work * Number(decant),
      0.32 * sideways -
        bank -
        0.52 * sway +
        stagger * 0.16 * Math.sin(stunAge * 12) -
        0.16 * extend,
    );
    const glance = action.glance;
    const target = glance ? Math.atan2(glance.x - p.x, glance.z - p.y) - root.rotation.y : 0;
    const scan = 0.084 * Math.sin(t * 1.43 + root.id) + 0.034 * Math.cos(t * 3.26);
    gaze = damp(
      gaze,
      clamp(
        0.052 * yawRate + (scan + 0.32 * Math.sin(target)) * (1 - walkBlend) * (1 - work),
        -0.42,
        0.42,
      ),
      10,
      dt,
    );
    head.rotation.set(
      0.045 +
        0.14 * carryBlend +
        work * 0.16 -
        lean -
        pitch * 0.67 +
        0.019 * breath -
        (aim ? clamp(aim.y - 1.52, -0.35, 0.35) * work : 0) -
        0.36 * recoil,
      gaze - twist - 0.49 * extend - 0.32 * wind + 0.22 * swing,
      stagger * 0.18 * Math.cos(t * 12) - 0.04 * stride + bank * 0.44,
    );
    if (slipping) {
      const downAmount = slipBlend;
      hip.position.set(0.055 * downAmount, 0.96 - 0.765 * downAmount, 0.074 * brace);
      body.rotation.set(
        -1.47 * downAmount + 0.67 * brace,
        0.094 * downAmount,
        0.11 * downAmount * Math.sin(t * 12),
      );
      head.rotation.set(
        0.29 * downAmount,
        0.18 * downAmount * Math.sin(t * 21),
        0.14 * downAmount * Math.cos(t * 18),
      );
    }
    belt.rotation.x = -1.2 * slipBlend;
    belt.position.z = -0.061 * slipBlend;
    coatLagX = damp(
      coatLagX,
      0.026 * speedSmooth + 0.21 * runBlend + 0.15 * slipBlend + 0.11 * settle,
      8,
      dt,
    );
    coatLagZ = damp(coatLagZ, bank * 1.12 + 0.23 * sideways, 7, dt);
    const mood: Expression =
      p.stun > 0 || (slipping && u < 0.23)
        ? "shocked"
        : slipping
          ? "wince"
          : t < action.happyUntil
            ? "happy"
            : spray || action.alertLevel >= 3
              ? "mischief"
              : p.dash > 0 || pour || decant || action.kind === "adjust"
                ? "focused"
                : "calm";
    express(mood, t, clamp(3 * gaze, -1, 1), carryBlend + 0.24 * work + 0.17 * breath);
    readout.scale.y = p.stun ? 0.24 : 1;
    indicator.emissiveIntensity = p.stun ? 0.09 : 0.45 + 0.52 * work + 0.22 * swing;
    const item = placing || pour || (throwing && u < 0.34) ? action.item : p.hand;
    // The moving sample owns the mesh until the transfer completes. Keep
    // solving both wrists against the hand socket throughout the handoff.
    const carry =
      !slipping && !decant && !!item && (placing || pour || throwing || spray || t >= p.showHandAt);
    carryBlend = damp(carryBlend, carry || decant ? 1 : 0, 24, dt);
    if (carry) lastItem = item;
    const profile = sampleProfile(item || lastItem);
    const extinguisher = item === "extinguisher";
    if (activeSample) activeSample.visible = false;
    activeSample = undefined;
    load.position.set(
      profile.twoHanded ? 0 : -0.115,
      0.184 + 0.021 * stride + 0.055 * tuck + 0.065 * vault,
      0.48,
    );
    load.rotation.set(0, profile.carryYaw ?? 0, -stride * 0.05);
    extinguisherRig3D.root.visible = false;
    decanter.root.visible = false;
    if (root.visible && decant && p.decanting && action.bottle) {
      const id = p.decanting.item;
      if (!sampleProfile(id).flask) {
        if (!samples.has(id)) samples.set(id, makeSample(m, load, id));
        activeSample = samples.get(id);
      }
      decanter.pose(p.decanting, action.bottle, activeSample);
    } else if (extinguisher && carry && !placing) {
      extinguisherRig3D.pose(t, spray, spray ? aim : undefined);
    } else if (pour && aim) {
      const local = hip.worldToLocal(point.copy(aim));
      const angle = tilt * 1.82;
      // Raise the flask close to the body for high inlets. Clamping just
      // the hand IK would leave the neck outside the right arm's reach.
      const height = Math.min(0.865, local.y + 0.14 - profile.mouth * Math.cos(angle));
      const wristY = height + profile.right.wrist.y * Math.cos(angle) - 0.479 * Math.cos(lean);
      const reachZ =
        0.479 * Math.sin(lean) +
        Math.sqrt(Math.max(0, 0.51 ** 2 - 0.145 ** 2 - wristY ** 2)) -
        profile.right.wrist.y * Math.sin(angle);
      const forward = T.MathUtils.clamp(
        local.z - profile.mouth * Math.sin(angle) - 0.08,
        0.13,
        Math.min(0.455, Math.max(0.13, reachZ)),
      );
      load.position.lerp(
        unit.set(0, height, forward),
        T.MathUtils.smoothstep(u, 0, 0.29) * (1 - T.MathUtils.smoothstep(u, 0.84, 1)),
      );
      load.rotation.x = angle;
      if (profile.flask) load.rotation.y = 0.94 * tilt;
    } else if (placing) {
      load.position.y += 0.128 * insertPulse;
      load.position.z += 0.223 * insertPulse;
      load.rotation.x = 0.22 * insertPulse;
    } else if (throwing) {
      load.position.set(
        -(profile.twoHanded ? 0.045 : 0.13) * wind,
        0.18 + 0.42 * wind + 0.26 * swing,
        0.48 - 0.29 * wind + 0.09 * swing,
      );
      load.rotation.x = -0.29 * wind + 0.46 * swing;
      if (profile.flask) load.rotation.y = 0.57 * wind;
    }
    glow.intensity = carry && !placing && !pour ? 0.37 * action.freshGlow : 0;
    if (glow.intensity) {
      parent.worldToLocal(
        load.localToWorld(glow.position.set(0, profile.mouth * 0.6 + 0.11, 0.08)),
      );
      glow.color.set(action.freshColor);
    }
    if (carry && !placing && !pour && !extinguisher) {
      if (!samples.has(item)) samples.set(item, makeSample(m, load, item));
      const sample = samples.get(item)!;
      if (sample.parent !== load) {
        load.add(sample);
        setSampleFill(sample, 1, true);
      }
      activeSample = sample;
      sample.visible = true;
      const liquid = sample.userData.solution as ReturnType<LabModels["fluid"]> | undefined;
      if (liquid) {
        liquid.mesh.quaternion.copy(load.quaternion).invert();
        liquid.fill(-0.142, 0.041);
      }
    }
    for (const limb of limbs) {
      const { leg, knee, ankle, front, rear, arm, elbow, palm, s } = limb;
      // Solve both links to the rolling sole, so hip bounce cannot drive a
      // planted heel through the floor. Positive cosine is the swing leg.
      const lift = Math.max(0, s * Math.cos(phase)),
        advance = s * Math.sin(phase);
      const push = smoothstep(-advance, 0.55, 1);
      const heel = smoothstep(advance, 0.68, 1);
      const roll = gait * (0.49 * push - 0.19 * heel + 0.09 * lift);
      const sole = 0.088 * Math.cos(roll) + Math.sin(roll) * (roll > 0 ? 0.183 : -0.082);
      const footY =
        hip.position.y -
        sole -
        gait * lift ** 2 * (0.15 + 0.11 * runBlend) -
        (0.12 + 0.035 * s) * tuck -
        0.085 * vault;
      const footZ = gait * advance * (0.29 + 0.116 * runBlend) + s * 0.1 * tuck;
      const jointCos = (footY ** 2 + footZ ** 2 - 0.45 ** 2 - 0.42 ** 2) / (2 * 0.45 * 0.42);
      const bend = Math.acos(clamp(jointCos, -1, 1));
      leg.rotation.x =
        -Math.atan2(footZ, footY) -
        Math.atan2(0.42 * Math.sin(bend), 0.45 + 0.42 * Math.cos(bend)) +
        recoil * s * 0.24;
      leg.rotation.z = s * skid * 0.117;
      knee.rotation.x = bend;
      ankle.rotation.x = roll - leg.rotation.x - bend;
      arm.rotation.set(
        stride * s -
          0.08 -
          work * 0.38 -
          stagger * 1.13 +
          0.026 * breath -
          0.38 * tuck -
          0.9 * vault,
        0,
        s * (0.13 + recoil * 0.82 + 0.025 * runBlend + 0.18 * tuck),
      );
      elbow.rotation.set(
        -0.26 -
          0.74 * runBlend -
          stagger * 1.22 +
          0.21 * gait * s * Math.sin(phase - 0.55) +
          0.026 * breath,
        0,
        0,
      );
      limb.relax();
      palm.rotation.set(0, 0, 0);
      palm.position.set(0, -elbowToPalm, 0);
      limb.fingers.rotation.z =
        -s * (0.08 + (s < 0 || profile.twoHanded ? 0.95 : 0.19) * carryBlend + 0.5 * adjust);
      if (slipping) {
        const slide = slipBlend;
        const kick = Math.sin(u * 34 + s * 1.57);
        const fling =
          T.MathUtils.smoothstep(u, 0, 0.155) * (1 - T.MathUtils.smoothstep(u, 0.26, 0.55));
        const plant = smoothstep(u, 0.54, 0.76);
        // Lift the thighs before dropping the hips, then fold both shins
        // underneath for the push back to standing.
        const thigh = Math.acos(T.MathUtils.clamp((hip.position.y - 0.09) / 0.87, -1, 1));
        // Tuck the heel back under the knee before the arms push off. Solve
        // against a foot fixed on the floor throughout the rising phase.
        const reachY = hip.position.y - 0.088;
        const reachZ = (0.48 + 0.08 * s) * slide;
        const fold = Math.acos(
          clamp((reachY ** 2 + reachZ ** 2 - 0.45 ** 2 - 0.42 ** 2) / (2 * 0.45 * 0.42), -1, 1),
        );
        const squat =
          -Math.atan2(reachZ, reachY) -
          Math.atan2(0.42 * Math.sin(fold), 0.45 + 0.42 * Math.cos(fold));
        leg.rotation.set(
          lerp(-thigh - (0.41 + 0.18 * kick) * slide, squat, plant),
          0,
          s * slide * 0.15,
        );
        knee.rotation.x = lerp((0.44 + 0.27 * kick) * slide, fold, plant);
        ankle.rotation.x = lerp((0.22 * kick - 0.23) * slide, -squat - fold, plant);
        arm.rotation.set(
          -0.14 - 1.79 * fling + 0.33 * kick * slide,
          0,
          s * (0.12 + 1.19 * slide + 0.72 * fling),
        );
        elbow.rotation.x = -0.21 - 0.59 * fling;
        palm.rotation.x = 0.41 * slide;
        if (brace > 0) {
          root.localToWorld(grip.set(s * 0.353, 0.064, -0.212));
          reachHand(limb, grip, brace, s * 0.8);
        }
      } else if (decanter.root.visible || extinguisherRig3D.root.visible) {
        const tool = decanter.root.visible ? decanter : extinguisherRig3D;
        const { frame, pose } = s < 0 ? tool.handR : tool.handL;
        const kind = s < 0 && tool === decanter ? "stock" : "carry";
        reachHand(limb, frame.localToWorld(grip.copy(pose.wrist)), 1, 0, kind);
        limb.hold(frame, pose);
      } else if (carry || throwing || (carryBlend > 0.01 && action.kind === "idle")) {
        if (s < 0 || profile.twoHanded) {
          const pose = s < 0 ? profile.right : profile.left;
          const target = load.localToWorld(grip.copy(pose.wrist));
          if (carry) {
            reachHand(limb, target, 1, 0, profile.flask ? "neck" : "carry");
            limb.hold(load, pose);
          } else reachHand(limb, target, Math.max(carryBlend, swing), 0);
        }
      } else if (action.kind === "adjust") {
        const hand = point.copy(action.target);
        if (s > 0) {
          if (holdingHeat > 0 || (assistPulse && action.assistKind === "hold")) {
            hand.x += 0.16 * Math.cos(root.rotation.y);
            hand.z -= 0.16 * Math.sin(root.rotation.y);
            hand.y -= 0.07;
          } else root.localToWorld(hand.set(0.31, 1.053, 0.355));
        } else hand.y += 0.013 * tremor - 0.064 * snap;
        reachHand(limb, hand, work, s < 0 ? action.twist + 0.074 * tremor : -0.28 * holdingHeat);
      }
      if (sprayBlend > 0.001 && !slipping) {
        leg.rotation.x = lerp(leg.rotation.x, -0.215 + s * 0.178, sprayBlend);
        leg.rotation.z = lerp(leg.rotation.z, s * 0.165, sprayBlend);
        knee.rotation.x = lerp(knee.rotation.x, 0.36 - s * 0.124, sprayBlend);
        ankle.rotation.x = roll * (1 - sprayBlend) - leg.rotation.x - knee.rotation.x;
      }
      const flare = 0.06 * runBlend + 0.24 * slipBlend + 0.18 * Math.abs(coatLagZ);
      // Fast compression clears the advancing knee. Slower release preserves
      // motion after it passes, with the back vents lagging the forward pace.
      const part = Math.min(0, leg.rotation.x + 0.115) * 0.95;
      front.rotation.x = damp(
        front.rotation.x,
        part + 0.13 * coatLagX,
        part < front.rotation.x ? 56 : 14,
        dt,
      );
      // Exact critically damped spring for the split vent (stable at long dt).
      const target =
        coatLagX + 0.52 * Math.max(0, leg.rotation.x) + 0.045 * stride * s + 1.17 * slipBlend;
      const delta = rear.rotation.x - target;
      const impulse = limb.ventVelocity + 23 * delta;
      const decay = Math.exp(-23 * dt);
      rear.rotation.x = target + (delta + impulse * dt) * decay;
      limb.ventVelocity = (limb.ventVelocity - 23 * impulse * dt) * decay;
      front.rotation.z = s * (0.02 + flare) - coatLagZ * 0.42;
      rear.rotation.z = s * flare - coatLagZ;
    }
  }
  return { root, update, reset, load, glow, hornTip: extinguisherRig3D.hornTip };
}
