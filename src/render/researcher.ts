import * as T from "three";
import { getCharacter } from "../content/characters/index.ts";
import type { PlayerState, SkillConfig } from "../engine/types.ts";
import { group, LabModels, makeSample, sampleRack, sampleProfile, hornTip } from "./labModels.ts";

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
    roughness: 0.14,
    metalness: 0.34,
    ior: 1.59,
    clearcoat: 1,
    clearcoatRoughness: 0.068,
    envMapIntensity: 1.42,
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
  const readout = group(head, 0, -0.041, 0);
  const indicator = m.finish("indicator" + head.id, {
    color: accent.color,
    emissive: accent.color,
    roughness: 0.26,
  });
  patch(m, readout, indicator, 18, 1, (u, v) => {
    const [x, y, z] = shield(0.57 + u * 0.162, 0.292 + 0.024 * v, 0.85);
    return [x, y + 41, z];
  });
  const [x, y, z] = shield(0.753, 0.303, 0.6);
  m.oval(head, indicator, x / 1000, y / 1000, z / 1000, 0.0022);
  return { head, readout, indicator };
}

/** A persistent pose per player, including modifiers that can overlap an interaction. */
export interface ResearchAction {
  kind: "idle" | "insert" | "pour" | "throw" | "adjust" | "spray";
  target: T.Vector3;
  item: string;
  progress: number;
  twist: number;
  insertPulse: number;
  assistPulse: number;
  assistKind: SkillConfig["kind"];
  holdingHeat: number;
  skatingTilt: { x: number; z: number };
  freshGlow: number;
  freshColor: string;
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
  const hem = group(hip);
  loft(
    m,
    hem,
    coat,
    [
      [-276, 231, 171, 0, 0.76],
      [-272, 237, 174],
      [-263, 236, 174],
      [-143, 223, 154],
      [-76, 222, 151],
      [-10, 213, 141],
      [31, 197, 126, 0, 0.62],
    ],
    0.88,
    5,
  );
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
      [164, 194, 128],
      [254, 202, 135],
      [346, 217, 147],
      [410, 220, 149],
      [469, 216, 141],
      [501, 202, 126],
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
  // Shaped facing, collar roll and the pressed fold on each notched lapel.
  patch(m, body, navy, 14, 9, (u, v) => [
    (u - 0.5) * (15 + 112 * v),
    323 + 238 * v,
    154 - 67 * v ** 4 - 25 * (u - 0.5) ** 2,
    0.85,
  ]);
  piping(m, body, accent, 3.1, [
    [0, 330, 155],
    [0, 441, 152],
    [0, 500, 137],
    [0, 551, 99],
  ]);
  for (const s of [-1, 1]) {
    const lapel = [
      [8, 6, 307, 153, 153],
      [56, 5, 377, 155, 161],
      [121, 18, 469, 128, 161],
      [95, 26, 482, 138, 158],
      [135, 42, 505, 111, 149],
      [93, 52, 548, 93, 129],
      [74, 61, 568, 71, 94],
    ];
    patch(m, body, "#f5f6f1", 8, lapel.length - 1, (u, _v, row) => {
      const [outer, inner, y, z, front] = lapel[row]! as [number, number, number, number, number];
      const t = s < 0 ? u : 1 - u;
      return [
        s * T.MathUtils.lerp(outer, inner, t),
        y,
        T.MathUtils.lerp(z, front, t) + 9 * Math.sin(t * Math.PI),
        0.81 + 0.23 * Math.sin(t * Math.PI),
      ];
    });
    piping(m, body, seam, 1.9, [
      [s * 8, 307, 155],
      [s * 56, 377, 157],
      [s * 121, 469, 130],
      [s * 95, 482, 140],
      [s * 135, 505, 113],
      [s * 93, 548, 95],
    ]);
    // Bias-cut patch pockets hugging the hip, with a welt and stitching.
    const pocket = (u: number, v: number): Vertex => {
      const t = s < 0 ? 1 - u : u;
      return [
        s * (62 + 127 * t),
        -147 + 139 * v + 11 * t + 14 * Math.abs(t - 0.5) ** 5,
        159 + 15 * (1 - v) - 58 * t ** 1.6,
        0.79 + 0.21 * v,
      ];
    };
    patch(m, hem, coat, 12, 5, pocket);
    for (const v of [0.02, 0.93, 1])
      piping(
        m,
        hem,
        v === 1 ? coat : seam,
        v === 1 ? 4 : 1.3,
        [0, 0.25, 0.5, 0.75, 1].map((u) => pocket(u, v)),
      );
    piping(m, body, seam, 1.8, [
      [s * 183, 436, -90],
      [s * 110, 418, -141],
      [0, 416, -152],
    ]);
    piping(m, body, "#d3dddb", 1.7, [
      [s * 136, 411, -129],
      [s * 111, 282, -126],
      [s * 88, 123, -121],
      [s * 120, 0, -130],
    ]);
    m.oval(body, m.steel, s * 0.088, 0.094, -0.134, 0.008, 0.008, 0.004);
  }
  piping(m, hem, seam, 2, [
    [5, -272, 178],
    [5, -148, 157],
    [5, -78, 154],
    [5, -7, 144],
  ]);
  piping(m, body, seam, 2, [
    [4, -11, 149],
    [4, 103, 135],
    [4, 175, 133],
    [4, 259, 140],
    [4, 320, 151],
  ]);
  for (let i = 0; i < 6; i++) {
    const y = 0.303 - 0.099 * i;
    m.oval(
      y < 0 ? hem : body,
      m.steel,
      0.021,
      y,
      [0.15, 0.137, 0.134, 0.147, 0.16, 0.169][i]!,
      0.007,
      0.007,
      0.003,
    );
  }
  m.box(body, coat, 0, 0.095, -0.125, 0.224, 0.035, 0.013, 0.005);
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
  m.bake(hem);
  m.bake(body);
  const { head, readout, indicator } = makeHead(m, body, accent);
  const limbs = [-1, 1].map((s) => {
    const leg = group(hip, s * 0.101, 0, 0);
    loft(
      m,
      leg,
      navy,
      [
        [-523, 8, 8],
        [-510, 51, 51],
        [-487, 74, 76],
        [-454, 81, 84, 5],
        [-427, 78, 82, 5, 0.79],
        [-401, 85, 90],
        [-374, 81, 83],
        [-214, 94, 107],
        [0, 98, 114],
      ],
      0.89,
      2,
    );
    m.bake(leg);
    const knee = group(leg, 0, -0.45, 0);
    loft(
      m,
      knee,
      navy,
      [
        [-389, 68, 68, 0, 0.6],
        [-345, 75, 77],
        [-330, 76, 76],
        [-313, 70, 70, -6, 0.73],
        [-292, 76, 76, -6],
        [-271, 71, 75, -9],
        [-178, 77, 82, -15],
        [-117, 83, 85, -13],
        [-55, 78, 76, 0, 0.81],
        [-33, 83, 79],
        [0, 79, 80],
      ],
      0.91,
      2.7,
    );
    // Toe spring, heel counter and two densities of moulded outsole.
    const shoe = group(knee, 0, 0, 0.045);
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
    m.bake(knee);
    const arm = group(body, s * 0.201, 0.479, 0);
    loft(
      m,
      arm,
      coat,
      [
        [-401, 0, 0],
        [-384, 45, 46],
        [-351, 69, 70],
        [-324, 71, 74],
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
    const elbow = group(arm, 0, -0.331, 0);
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
      [-304, 29, 39],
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
    m.bake(elbow);
    const palm = group(elbow, 0, -0.343, 0);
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
    piping(m, palm, glove, 13, [
      [0, 27, 26],
      [-s * 17, 11, 44],
      [-s * 31, -9, 45],
      [-s * 42, -21, 34],
    ]);
    m.oval(palm, glove, -s * 0.042, -0.021, 0.034, 0.013);
    m.bake(palm);
    const fingers = group(palm, 0, -0.019, 0);
    for (let i = 0; i < 4; i++) {
      const digit = group(fingers, 0, 0, (i - 1.5) * 0.022);
      const len = [55, 68, 73, 66][i]!;
      piping(m, digit, glove, 10.6, [
        [0, 6, 0],
        [0, -len * 0.41, 0],
        [-s * 6, -len * 0.64, 0],
        [-s * 21, -len * 0.86, 0],
        [-s * 35, -len * 0.91, 0],
      ]);
      m.oval(digit, glove, -s * 0.035, -len * 0.00091, 0, 0.0105);
    }
    m.bake(fingers);
    return { leg, knee, arm, elbow, palm, fingers, s };
  });
  const load = group(hip, 0, 0.035, 0.47);
  const glow = new T.PointLight(0xffffff, 0, 0.8, 1.5);
  load.add(glow);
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
    forearm = 0.343,
  ) {
    const { arm, elbow, palm, s } = limb;
    direction.copy(body.worldToLocal(target)).sub(arm.position);
    const distance = T.MathUtils.clamp(direction.length(), 0.105, 0.33 + forearm);
    direction.normalize();
    pole
      .set(s * 0.47, -1, -0.32)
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
  // Palm across the handle, thumb inboard. The wrist tracks its own
  // attachment instead of inheriting the forearm's roll as the body turns.
  const leverPose = new T.Quaternion().setFromRotationMatrix(
    new T.Matrix4().makeBasis(
      new T.Vector3(0, 1, 0),
      new T.Vector3(0, 0, -1),
      new T.Vector3(-1, 0, 0),
    ),
  );
  const hosePose = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), Math.PI / 2);
  const wrist = new T.Vector3(0, -0.287, 0);
  let oriented = false,
    stunAge = 0;
  const offset = new T.Vector3();
  function update(p: PlayerState, t: number, dt: number, action: ResearchAction) {
    if (characterId !== p.characterId) {
      characterId = p.characterId;
      accent.color.set(getCharacter(characterId).accentColor);
      indicator.color.copy(accent.color);
      indicator.emissive.copy(accent.color);
    }
    const aim = action.kind === "idle" ? undefined : action.target;
    const yaw = aim ? Math.atan2(aim.x - p.x, aim.z - p.y) : (p.face * Math.PI) / 4;
    const turn = Math.atan2(Math.sin(yaw - root.rotation.y), Math.cos(yaw - root.rotation.y));
    if (p.stun && !stunAge && oriented)
      offset
        .copy(root.position)
        .sub(point.set(p.x, 0, p.y))
        .clampLength(0, 0.78);
    stunAge = p.stun ? stunAge + dt : 0;
    offset.multiplyScalar(Math.exp(-dt * 13));
    root.position.set(p.x, 0, p.y).add(offset);
    root.rotation.y =
      oriented && dt > 0 && action.kind !== "spray"
        ? root.rotation.y + turn * (1 - Math.exp(-dt * (aim ? 32 : 20)))
        : yaw;
    oriented = true;
    const phase = (p.walk * Math.PI) / 2,
      running = p.dash > 0;
    const { progress: u, insertPulse, assistPulse, holdingHeat, skatingTilt } = action;
    const placing = action.kind === "insert";
    const skid = Math.hypot(skatingTilt.x, skatingTilt.z);
    const sideways =
      Math.cos(root.rotation.y) * skatingTilt.x - Math.sin(root.rotation.y) * skatingTilt.z;
    const stride = Math.sin(phase) * (running ? 0.82 : 0.54) * (1 - 0.68 * skid);
    const tremor = holdingHeat ** 3 * Math.sin(t * 54);
    const snap = assistPulse * (action.assistKind === "mash" ? 1 : 0.62);
    const pour = action.kind === "pour";
    const throwing = action.kind === "throw";
    const spray = action.kind === "spray";
    const wind = throwing ? Math.sin(Math.PI * Math.min(1, u / 0.34)) : 0;
    const swing = throwing
      ? T.MathUtils.smoothstep(u, 0.17, 0.34) * (1 - T.MathUtils.smoothstep(u, 0.43, 0.9))
      : 0;
    const tilt = pour
      ? T.MathUtils.smoothstep(u, 0.07, 0.38) * (1 - T.MathUtils.smoothstep(u, 0.76, 0.99))
      : 0;
    const reach =
      t < p.reach ? Math.sin(Math.PI * T.MathUtils.clamp((p.reach - t) / 0.24, 0, 1)) : 0;
    const work =
      action.kind === "adjust"
        ? u
        : pour || placing
          ? insertPulse
          : spray
            ? 1
            : throwing
              ? 0
              : reach * 0.65;
    const recoil = p.stun ? Math.sin(Math.min(1, stunAge / 0.34) * Math.PI) : 0;
    const stagger = p.stun ? Math.min(1, p.stun * 4) : 0;
    const adjust = action.kind === "adjust" ? work : 0;
    const reachDistance = aim ? Math.hypot(aim.x - p.x, aim.z - p.y) : 0;
    const extend = adjust * T.MathUtils.smoothstep(reachDistance, 0.56, 0.86);
    const lean =
      work * (pour ? 0.21 : placing ? 0.32 : spray ? 0.163 : aim && aim.y > 1.68 ? 0.29 : 0.42) +
      0.095 * snap +
      0.014 * tremor +
      0.16 * skid;
    hem.rotation.x = lean * 0.08;
    hem.scale.z = 1 + Math.abs(stride) * 0.39;
    hip.position.set(
      0.039 * stride,
      0.96 -
        (p.walk ? 0.047 * Math.abs(stride) : -0.004 * Math.sin(t * 3)) -
        0.08 * stagger -
        0.066 * skid -
        0.025 * holdingHeat,
      work * 0.075 + 0.075 * extend - 0.081 * recoil,
    );
    body.rotation.set(
      lean +
        (running ? 0.25 : p.walk ? 0.105 : 0) +
        0.26 * stagger -
        0.84 * recoil -
        0.21 * wind +
        0.17 * swing,
      -0.078 * stride + 0.47 * wind - 0.37 * swing + 0.6 * extend,
      0.32 * sideways + 0.036 * stride + stagger * 0.16 * Math.sin(stunAge * 12) - 0.16 * extend,
    );
    head.rotation.set(
      0.045 +
        work * 0.16 -
        lean -
        (aim ? T.MathUtils.clamp(aim.y - 1.52, -0.35, 0.35) * work : 0) -
        0.36 * recoil,
      0.05 * Math.sin(t * 2) + T.MathUtils.clamp(turn, -0.38, 0.38) - 0.49 * extend,
      stagger * 0.18 * Math.cos(t * 12) - 0.04 * stride,
    );
    const blink = Math.pow(Math.max(0, Math.cos(t * 1.73 + 1.9)), 180);
    readout.scale.y = p.stun ? 0.24 : 1 - 0.84 * blink;
    indicator.emissiveIntensity = p.stun ? 0.09 : 0.45 + 0.52 * work + 0.22 * swing;
    const item = placing || pour || (throwing && u < 0.34) ? action.item : p.hand;
    // The moving sample owns the mesh until the transfer completes. Keep
    // solving both wrists against the hand socket throughout the handoff.
    const carry = !!item && (placing || pour || throwing || spray || t >= p.showHandAt);
    const profile = sampleProfile(item);
    const extinguisher = item === "extinguisher";
    for (const sample of samples.values()) sample.visible = false;
    load.position.set(0, 0.184 + 0.021 * stride, 0.48);
    load.rotation.set(0, 0, -stride * 0.05);
    if (extinguisher) {
      if (spray && aim) {
        // Pivot on the horn axis. Roll the tank out to the operator's
        // side for steep downward shots so its base clears the coat.
        const local = hip.worldToLocal(point.copy(aim));
        const pivotY = 0.33;
        const pivotZ = 0.323;
        const pitch = Math.atan2(pivotY - local.y, local.z - pivotZ);
        const roll = 1.08 * T.MathUtils.smoothstep(pitch, 0.12, 0.78);
        load.rotation.set(pitch, 0, roll);
        load.position
          .set(local.x, pivotY, pivotZ)
          .sub(point.set(hornTip.x, hornTip.y, 0).applyQuaternion(load.quaternion));
      } else {
        load.rotation.x = 0.14;
        load.position
          .set(0.038, 0.253, 0.302)
          .sub(point.set(0, 0.58, 0).applyQuaternion(load.quaternion));
      }
    } else if (pour && aim) {
      const local = hip.worldToLocal(point.copy(aim));
      const angle = tilt * 1.82;
      // Raise the flask close to the body for high inlets. Clamping just
      // the hand IK would leave the neck outside the right arm's reach.
      const height = Math.min(1.045, local.y + 0.111 - profile.mouth * Math.cos(angle));
      const wristY = height + profile.grip[3] * Math.cos(angle) - 0.479 * Math.cos(lean);
      const reachZ =
        0.479 * Math.sin(lean) +
        Math.sqrt(Math.max(0, 0.667 ** 2 - 0.145 ** 2 - wristY ** 2)) -
        profile.grip[3] * Math.sin(angle);
      const forward = T.MathUtils.clamp(
        local.z - profile.mouth * Math.sin(angle) - 0.08,
        0.13,
        Math.min(0.516, Math.max(0.13, reachZ)),
      );
      load.position.lerp(
        unit.set(0, height, forward),
        T.MathUtils.smoothstep(u, 0, 0.29) * (1 - T.MathUtils.smoothstep(u, 0.84, 1)),
      );
      load.rotation.x = angle;
    } else if (placing) {
      load.position.y += 0.128 * insertPulse;
      load.position.z += 0.223 * insertPulse;
      load.rotation.x = 0.22 * insertPulse;
    } else if (throwing) {
      load.position.set(
        -0.25 * wind,
        0.18 + 0.48 * wind + 0.31 * swing,
        0.48 - 0.47 * wind + 0.23 * swing,
      );
      load.rotation.x = -0.69 * wind + 0.46 * swing;
    }
    glow.intensity = carry && !placing && !pour ? 0.37 * action.freshGlow : 0;
    if (glow.intensity) {
      glow.position.set(0, profile.mouth * 0.6 + 0.11, 0.08);
      glow.color.set(action.freshColor);
    }
    if (carry && !placing && !pour) {
      if (!samples.has(item)) samples.set(item, makeSample(m, load, item));
      const sample = samples.get(item)!;
      sample.visible = true;
      const liquid = sample.userData.solution as ReturnType<LabModels["fluid"]> | undefined;
      if (liquid) {
        liquid.mesh.quaternion.copy(load.quaternion).invert();
        liquid.fill(-0.142, 0.041);
      }
    }
    for (const limb of limbs) {
      const { leg, knee, arm, elbow, palm, s } = limb;
      const bend =
        (p.walk ? Math.max(0, -s * Math.cos(phase)) * (running ? 1.1 : 0.72) * (1 - skid) : 0) +
        0.44 * skid +
        stagger * (0.68 + 0.28 * s);
      leg.rotation.x = -stride * s - bend * 0.44 + recoil * s * 0.24;
      leg.rotation.z = s * skid * 0.117;
      knee.rotation.x = bend;
      arm.rotation.set(
        stride * s - 0.13 - work * 0.38 - stagger * 1.13,
        0,
        s * (0.11 + recoil * 0.82),
      );
      elbow.rotation.set(-0.23 - (running ? 0.69 : 0) - stagger * 1.22, 0, 0);
      palm.rotation.set(0, 0, 0);
      palm.position.set(0, -0.343, 0);
      limb.fingers.rotation.z = -s * (carry ? 1.03 : action.kind === "adjust" ? 0.58 : 0.08);
      if (carry || throwing) {
        if (extinguisher) {
          if (s < 0) grip.set(hornTip.x - 0.056, hornTip.y - 0.041, 0.211);
          else grip.set(0.103, 0.633, -0.05);
          reachHand(limb, load.localToWorld(grip), 1, 0, 0.287);
          elbow.getWorldQuaternion(upper).invert();
          palm.quaternion
            .copy(upper)
            .multiply(load.getWorldQuaternion(lower))
            .multiply(s < 0 ? hosePose : leverPose);
          palm.position.set(0, -0.056, 0).applyQuaternion(palm.quaternion).add(wrist);
          limb.fingers.rotation.z = s < 0 ? 0.77 : -0.67;
          continue;
        }
        const [lx, ly, rx, ry] = profile.grip;
        grip.set(s < 0 ? lx : rx, s < 0 ? ly : ry, 0);
        if (ly !== ry) limb.fingers.rotation.z = -s * (s < 0 ? 0.06 : 0.62);
        reachHand(limb, load.localToWorld(grip), carry ? 1 : swing, tilt * 0.38);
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
    }
  }
  return { root, update, load };
}
