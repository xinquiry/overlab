import * as T from "three";
import { getCharacter } from "../content/characters/index.ts";
import type { PlayerState } from "../engine/types.ts";
import { group, LabModels, makeSample } from "./labModels.ts";

const uniforms: Record<string, [string, string]> = {
  cat: ["#b96638", "#66331e"],
  calico: ["#e6a577", "#261d1d"],
  berry: ["#86462c", "#16181d"],
  plum: ["#d59771", "#462739"],
};

function makeHead(m: LabModels, body: T.Group, id: string, accent: string) {
  const [skin, hair] = uniforms[id] ?? uniforms.cat!;
  const head = group(body, 0, 0.745, 0);
  m.oval(head, skin, 0, 0, 0, 0.151, 0.184, 0.161);
  m.oval(head, skin, 0, -0.071, 0.024, 0.124, 0.127, 0.13);
  for (const s of [-1, 1]) {
    m.oval(head, skin, 0.147 * s, -0.02, -0.005, 0.026, 0.045, 0.027);
    m.box(head, "#263338", s * 0.143, 0.002, 0.042, 0.022, 0.034, 0.18, 0.01);
  }
  // Respirator, nose bridge and panoramic safety visor
  m.oval(head, "#aacfd4", 0, -0.105, 0.096, 0.124, 0.094, 0.098);
  for (let i = 0; i < 3; i++)
    m.box(head, "#7daaad", 0, -0.07 - i * 0.031, 0.19 - i * 0.004, 0.102, 0.008, 0.007);
  // A coloured gasket frames clear goggles. Separate eyelids keep the gaze readable from above.
  const eyes = group(head, 0, 0.009, 0.17);
  m.box(head, "#153040", 0, 0.006, 0.133, 0.335, 0.123, 0.081, 0.036);
  m.box(head, accent, 0, 0.009, 0.161, 0.324, 0.112, 0.044, 0.021);
  for (const side of [-1, 1]) {
    const x = side * 0.078;
    m.box(head, "#dff6f5", x, 0.009, 0.182, 0.142, 0.086, 0.018, 0.009);
    m.oval(eyes, "#172539", x * 0.87, 0.004, 0.024, 0.026, 0.038, 0.012);
    m.oval(eyes, "#ffffff", x * 0.87 - 0.007, 0.018, 0.035, 0.008);
    m.box(head, hair, x, 0.061, 0.176, 0.091, 0.014, 0.016, 0.006).rotation.z = side * 0.085;
    m.box(head, accent, side * 0.157, 0.004, 0.057, 0.023, 0.051, 0.155, 0.011);
    m.oval(head, "#214555", side * 0.087, -0.102, 0.166, 0.037, 0.036, 0.021);
    m.oval(head, accent, side * 0.087, -0.102, 0.18, 0.025, 0.025, 0.012);
  }
  eyes.removeFromParent();
  m.bake(eyes);
  m.oval(head, hair, 0, 0.082, -0.024, 0.17, 0.15, 0.177);
  m.oval(head, hair, 0, 0.006, -0.102, 0.146, 0.155, 0.095);
  if (id === "berry") {
    for (let i = 0; i < 46; i++) {
      const angle = i * 2.4,
        r = 0.145 * Math.sqrt(i / 45);
      m.oval(
        head,
        hair,
        Math.cos(angle) * r,
        0.197 - 0.093 * (i / 45),
        Math.sin(angle) * r - 0.01,
        0.05,
        0.052,
        0.054,
      );
    }
  } else {
    for (let i = -4; i <= 4; i++) {
      const strand = m.oval(
        head,
        hair,
        0.031 * i,
        0.164 - 0.003 * i * i,
        0.012,
        0.053,
        0.096,
        0.168 - 0.003 * i * i,
      );
      strand.rotation.set(0.22, 0.32, -0.3);
    }
  }
  if (id === "calico" || id === "plum") {
    m.oval(head, accent, 0, 0.127, -0.167, 0.105, 0.087, 0.073);
    m.oval(head, hair, 0, 0.16, -0.204, 0.119, 0.118, 0.117);
    if (id === "plum") m.oval(head, hair, 0, -0.02, -0.259, 0.104, 0.233, 0.091).rotation.x = 0.29;
  }
  m.bake(head);
  head.add(eyes);
  head.scale.setScalar(1.38);
  head.position.y = 0.82;
  return { head, eyes };
}

export function researcher(m: LabModels, parent: T.Object3D, id: string) {
  const root = group(parent);
  const hip = group(root, 0, 0.96, 0);
  const body = group(hip);
  const accent = getCharacter(id).accentColor;
  const coat = "#f2f6f5",
    seam = "#b8cdd1",
    navy = "#23364a",
    glove = "#268fa7";
  m.oval(body, navy, 0, 0.01, 0, 0.212, 0.165, 0.14);
  m.tube(body, coat, 0, 0.302, 0, 0.184, 0.492, 0.25).scale.z = 0.13;
  m.oval(body, coat, 0, 0.515, 0, 0.263, 0.091, 0.136);
  m.tube(body, coat, 0, -0.065, 0, 0.274, 0.34, 0.189).scale.z = 0.2;
  m.tube(body, accent, 0, 0.594, 0, 0.131, 0.112, 0.104);
  m.box(body, accent, 0, 0.469, 0.127, 0.115, 0.216, 0.022);
  m.box(body, seam, 0, 0.042, 0.154, 0.011, 0.572, 0.012);
  m.box(body, accent, 0, 0.451, -0.134, 0.35, 0.077, 0.016, 0.005);
  for (let i = 0; i < 4; i++) m.oval(body, navy, 0.024, 0.268 - 0.119 * i, 0.157, 0.012);
  for (const s of [-1, 1]) {
    m.box(body, coat, 0.091 * s, 0.473, 0.143, 0.088, 0.268, 0.043, 0.016).rotation.z = -0.43 * s;
    m.box(body, seam, 0.133 * s, -0.04, 0.133, 0.13, 0.137, 0.022, 0.008).rotation.y = s * 0.38;
  }
  m.box(body, navy, -0.139, 0.31, 0.132, 0.116, 0.14, 0.013, 0.009);
  m.box(body, accent, -0.139, 0.321, 0.142, 0.101, 0.084, 0.009);
  m.box(body, coat, -0.139, 0.288, 0.149, 0.083, 0.022, 0.005);
  // A back yoke, utility pouch and clipped pens distinguish players walking away.
  m.box(body, navy, 0, 0.25, -0.141, 0.24, 0.24, 0.064, 0.03);
  m.box(body, accent, 0, 0.27, -0.18, 0.21, 0.14, 0.028, 0.013);
  for (const s of [-1, 1]) {
    m.box(body, accent, s * 0.16, 0.416, -0.111, 0.041, 0.202, 0.038, 0.013).rotation.z = -s * 0.23;
    m.tube(body, s === 1 ? accent : navy, 0.123 + s * 0.025, 0.049, 0.137, 0.014, 0.091);
  }
  m.bake(body);
  const { head, eyes } = makeHead(m, body, id, accent);
  const limbs = [-1, 1].map((s) => {
    const leg = group(hip, s * 0.117, 0, 0);
    m.tube(leg, navy, 0, -0.235, 0, 0.087, 0.451, 0.115);
    m.oval(leg, navy, 0, -0.45, 0, 0.09, 0.09, 0.094);
    m.bake(leg);
    const knee = group(leg, 0, -0.45, 0);
    m.tube(knee, navy, 0, -0.204, 0, 0.073, 0.415, 0.092);
    m.box(knee, "#142330", 0, -0.421, 0.05, 0.169, 0.15, 0.305, 0.058);
    m.box(knee, "#47565d", 0, -0.487, 0.052, 0.173, 0.037, 0.315, 0.016);
    m.box(knee, accent, 0, -0.37, 0.094, 0.157, 0.033, 0.052, 0.015);
    m.bake(knee);
    const arm = group(body, s * 0.247, 0.479, 0);
    m.oval(arm, coat, 0, -0.027, 0, 0.098, 0.117, 0.106);
    m.tube(arm, coat, 0, -0.18, 0, 0.077, 0.306, 0.097);
    m.tube(arm, accent, 0, -0.128, 0, 0.097, 0.084, 0.099);
    m.oval(arm, coat, 0, -0.331, 0, 0.08);
    m.bake(arm);
    const elbow = group(arm, 0, -0.331, 0);
    m.tube(elbow, coat, 0, -0.137, 0, 0.061, 0.266, 0.084);
    m.tube(elbow, glove, 0, -0.264, 0, 0.059, 0.07, 0.068);
    // This transform survives baking the glove geometry into the forearm.
    const palm = group(elbow, 0, -0.343, 0);
    m.oval(palm, glove, 0, 0, 0, 0.054, 0.093, 0.064);
    m.oval(elbow, glove, -s * 0.044, -0.327, 0.047, 0.029, 0.049, 0.027);
    m.bake(elbow);
    return { leg, knee, arm, elbow, palm, s };
  });
  const load = group(hip, 0, 0.035, 0.47);
  const samples = new Map<string, T.Group>();
  const grip = new T.Vector3();
  let oriented = false;
  function update(p: PlayerState, t: number, dt: number) {
    const a = (p.face * Math.PI) / 4,
      delta = a - root.rotation.y;
    root.position.set(p.x, 0, p.y);
    root.rotation.y =
      oriented && dt > 0
        ? root.rotation.y + Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 24))
        : a;
    oriented = true;
    const phase = (p.walk * Math.PI) / 2;
    const running = p.dash > 0;
    const reach = t < p.reach ? Math.sin(Math.PI * Math.min(1, (p.reach - t) / 0.24)) : 0;
    const working = p.holdingHeatStation ? 0.72 + 0.16 * Math.sin(t * 11) : reach;
    const stride = Math.sin(phase) * (running ? 0.91 : 0.61);
    hip.position.y =
      0.96 +
      (p.walk ? -0.052 * Math.abs(Math.sin(phase)) : 0.006 * Math.sin(t * 3)) +
      0.127 * Math.sin((Math.PI * p.bump) / 0.24);
    body.rotation.x = p.stun ? 0.53 : working * 0.21 + (running ? 0.34 : p.walk ? 0.116 : 0);
    body.rotation.z = p.stun ? 0.18 * Math.sin(t * 13) : 0.037 * stride;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    head.rotation.set(
      -0.33 + working * 0.33 + (p.stun ? 0.26 : 0),
      0.075 * Math.sin(t * 2) + T.MathUtils.clamp(turn, -0.38, 0.38),
      p.stun ? 0.22 * Math.cos(t * 13) : -0.045 * stride,
    );
    eyes.scale.y = p.stun ? 0.13 : 1 - 0.94 * Math.pow(Math.max(0, Math.cos(t * 1.73)), 180);
    body.rotation.y = p.hand ? 0 : -0.086 * stride;
    const carry = !!p.hand;
    for (const { leg, knee, arm, elbow, s } of limbs) {
      const bend = p.walk ? Math.max(0, -s * Math.cos(phase)) * (running ? 1.15 : 0.72) : 0;
      leg.rotation.x = -stride * s - bend * 0.38;
      knee.rotation.x = bend;
      arm.rotation.z = s * (carry ? 0.056 : 0.113);
      arm.rotation.x = carry ? -0.58 - working * 0.3 : stride * s - 0.13 - working * 0.97;
      elbow.rotation.x = carry ? -1.24 : -0.29 - working * 0.59 - (running ? 0.79 : 0);
      elbow.rotation.z = carry ? -s * 0.245 : 0;
    }
    for (const sample of samples.values()) sample.visible = false;
    if (p.hand && t >= p.showHandAt) {
      if (!samples.has(p.hand)) samples.set(p.hand, makeSample(m, load, p.hand));
      samples.get(p.hand)!.visible = true;
      // Keep the container upright between both gloves, including during a dash.
      load.position.set(0, 0, 0);
      for (const { palm } of limbs) {
        palm.getWorldPosition(grip);
        load.position.addScaledVector(hip.worldToLocal(grip), 0.5);
      }
      load.position.y -= p.hand === "lemon" ? 0.13 : 0.187;
      load.rotation.z = -stride * 0.06;
    }
  }
  return { root, update, load };
}

// Render the same rig in the wardrobe. Copy immediately, before the flight scene redraws.
export function portrait(renderer: T.WebGLRenderer, id: string) {
  const scene = new T.Scene(),
    models = new LabModels();
  const camera = new T.OrthographicCamera(-0.68, 0.68, 0.68, -0.68, 0.01, 12);
  camera.position.set(1.28, 2.07, 4);
  camera.lookAt(0, 1.54, 0);
  scene.background = new T.Color("#243a4a");
  const light = new T.DirectionalLight("#fff1db", 2.4);
  light.position.set(2, 4, 3);
  scene.add(light, new T.HemisphereLight("#d4edff", "#ccc2ad", 1.85));
  researcher(models, scene, id);
  const size = renderer.getSize(new T.Vector2());
  const side = Math.min(size.x, size.y, 320);
  renderer.setViewport(0, 0, side, side);
  renderer.render(scene, camera);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const px = side * renderer.getPixelRatio();
  canvas
    .getContext("2d")!
    .drawImage(renderer.domElement, 0, renderer.domElement.height - px, px, px, 0, 0, 256, 256);
  renderer.setViewport(0, 0, size.x, size.y);
  models.dispose();
  return canvas;
}
