import * as T from "three";
import type { LevelStationSpec, StationState } from "../engine/types.ts";
import { group, LabModels, liquids, makeSample, spectralColors } from "./labModels.ts";
import { counterHeight } from "./labRoom.ts";

const ink = "#182732",
  white = "#e6edef",
  red = "#d53328";

export function buildStation(
  m: LabModels,
  scene: T.Scene,
  spec: LevelStationSpec,
  [x, z]: [number, number],
) {
  const base = group(scene, x, counterHeight, z);
  m.contact(base, 0, 0, spec.kind === "deliver" ? 2.05 : 1.56, 1.59);
  const frame = group(base);
  const mint = m.light("#57fcd9");
  const { steel, glass } = m;
  const accent = spec.tint ?? "#148293";
  const led = m.light("#7de4ff");
  const liquid = (color: string, r: number, h: number, y: number) => {
    const fluid = m.tube(base, color, 0, y, 0, r, h);
    fluid.visible = false;
    return fluid;
  };
  let animate: (st: StationState, t: number, tripped: boolean) => void = () => {};
  if (spec.kind === "source") {
    if (spec.id === "sample" || spec.id === "balance") {
      m.box(frame, ink, 0, 0.087, 0, 1.24, 0.17, 0.85, 0.04);
      for (const side of [-1, 1]) {
        m.box(frame, steel, side * 0.579, 0.279, 0, 0.06, 0.347, 0.76, 0.018);
        for (let j = -1; j <= 1; j++) {
          const tube = makeSample(m, base, spec.id);
          tube.scale.setScalar(1.29);
          tube.position.set(j * 0.359, 0.172, side * 0.192);
        }
      }
      m.box(frame, accent, 0, 0.408, 0, 1.238, 0.095, 0.823, 0.023);
      m.box(frame, white, 0, 0.409, 0.414, 0.54, 0.032, 0.01);
    } else if (
      ["cell", "lens", "wire", "bud", "leaf", "board", "seed"].includes(spec.providesItem!)
    ) {
      m.box(frame, ink, 0, 0.109, 0, 1.24, 0.214, 0.94, 0.067);
      m.box(frame, accent, 0, 0.206, 0, 1.256, 0.068, 0.962, 0.031);
      for (const s of [-1, 1]) {
        const sample = makeSample(m, base, spec.providesItem!);
        sample.position.set(s * 0.29, 0.239, s * 0.081);
        sample.scale.setScalar(1.51);
        sample.rotation.y = 0.31 * s;
      }
    } else if (spec.providesItem === "lemon") {
      m.tube(frame, steel, 0, 0.161, 0, 0.356, 0.32, 0.58);
      m.ring(frame, white, 0, 0.316, 0, 0.571, 0.028);
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4,
          r = 0.121 * Math.sqrt(i);
        const lemon = makeSample(m, base, "lemon");
        lemon.position.set(r * Math.sin(a), 0.464 - r * 0.54, r * Math.cos(a));
        lemon.rotation.set(i * 0.035, a, 0.31 * Math.sin(i));
      }
    } else {
      const color = liquids[spec.providesItem!]!;
      m.tube(frame, ink, 0, 0.075, 0, 0.48, 0.15);
      m.tube(frame, glass, 0, 0.554, 0, 0.443, 0.807);
      m.tube(frame, color, 0, 0.432, 0, 0.412, 0.59);
      m.tube(frame, steel, 0, 0.973, 0, 0.457, 0.087);
      m.tube(frame, ink, 0, 1.035, 0, 0.228, 0.061);
      m.tube(frame, color, 0, 1.079, 0, 0.213, 0.044);
      m.ring(frame, steel, 0, 0.19, 0, 0.438, 0.029);
      m.tube(frame, steel, 0, 0.334, 0.501, 0.048, 0.19).rotation.x = Math.PI / 2;
      m.tube(frame, ink, 0, 0.319, 0.58, 0.056, 0.139);
      for (let i = 0; i < 6; i++)
        m.box(
          frame,
          white,
          -0.188,
          0.29 + 0.1 * i,
          0.393,
          i % 2 ? 0.08 : 0.143,
          0.016,
          0.011,
        ).rotation.y = -0.44;
    }
  } else if (spec.kind === "processor") {
    m.box(frame, ink, 0, 0.109, 0, 1.075, 0.22, 0.979, 0.048);
    m.box(frame, steel, 0, 0.226, 0, 1.042, 0.059, 0.926, 0.025);
    m.box(frame, led, -0.207, 0.118, 0.493, 0.322, 0.088, 0.011);
    for (let i = 0; i < 2; i++)
      m.tube(frame, steel, 0.171 + i * 0.17, 0.107, 0.501, 0.056, 0.058).rotation.x = Math.PI / 2;
    // Match the coloured bezel to the order ticket, even while the vessel is empty.
    const bezel =
      spec.tint ??
      (spec.stationType === "stove"
        ? "#ed753e"
        : spec.stationType === "mixer"
          ? "#df4271"
          : "#348fdb");
    for (const s of [-1, 1]) m.box(frame, bezel, 0.497 * s, 0.26, 0, 0.067, 0.06, 0.907, 0.021);
    if (spec.id === "centrifuge") {
      m.tube(frame, white, 0, 0.411, 0, 0.514, 0.319, 0.569);
      m.ring(frame, accent, 0, 0.557, 0, 0.548, 0.05);
      m.tube(frame, ink, 0, 0.572, 0, 0.502, 0.04);
      m.ring(frame, steel, 0, 0.597, 0, 0.485, 0.014);
      const rotor = group(base, 0, 0.609, 0);
      m.box(rotor, steel, 0, 0.043, 0, 0.709, 0.074, 0.208, 0.029);
      m.tube(rotor, white, 0, 0.081, 0, 0.127, 0.156);
      m.tube(rotor, accent, 0, 0.163, 0, 0.093, 0.02);
      for (const s of [-1, 1]) {
        m.tube(rotor, steel, s * 0.32, 0.078, 0, 0.139, 0.134);
        m.tube(rotor, ink, s * 0.32, 0.146, 0, 0.11, 0.016);
      }
      m.bake(rotor);
      const tubes = ["sample", "balance"].map((id, i) => {
        const tube = makeSample(m, rotor, id);
        tube.scale.setScalar(0.81);
        tube.position.x = i ? 0.32 : -0.32;
        return { tube, id };
      });
      const result = makeSample(m, base, "fraction");
      result.position.y = 0.785;
      const warning = m.box(base, m.light("#ff6733"), 0, 0.411, 0.542, 0.33, 0.059, 0.019);
      animate = (st, t) => {
        const progress = st.left > 0 ? 1 - st.left / st.duration : 0;
        // Smoothly accelerate and brake through ten full turns.
        rotor.rotation.y = 20 * Math.PI * progress ** 2 * (3 - 2 * progress);
        for (const { tube, id } of tubes) tube.visible = !st.ready && st.input.includes(id);
        result.visible = st.ready;
        warning.visible = st.input.length === 1 && Math.sin(t * 9) > 0;
      };
    } else if (spec.id === "spectrometer") {
      m.box(frame, accent, 0, 0.71, -0.305, 1.09, 0.91, 0.326, 0.068);
      m.box(frame, ink, 0, 0.807, -0.141, 0.973, 0.587, 0.061, 0.024);
      for (const [j, c] of spectralColors.entries()) {
        const h = 0.24 + 0.19 * Math.sin(1.71 * j + 1);
        m.box(frame, m.light(c), (j - 2) * 0.166, 0.569 + h / 2, -0.098, 0.119, h, 0.026);
      }
      const scan = m.box(base, mint, 0, 0.81, -0.074, 0.024, 0.506, 0.013);
      m.tube(frame, steel, 0, 0.331, 0.192, 0.197, 0.154);
      const vial = makeSample(m, base, "fraction");
      vial.position.set(0, 0.348, 0.192);
      const result = makeSample(m, base, "spectrum");
      result.position.set(0, 0.395, 0.192);
      animate = (st, t) => {
        scan.visible = vial.visible = st.left > 0;
        scan.position.x = 0.409 * Math.sin(t * 5);
        result.visible = st.ready;
      };
    } else if (spec.id === "rail") {
      for (const s of [-1, 1]) {
        m.box(frame, ink, 1.98, 0.211, s * 0.389, 3.96, 0.112, 0.102);
        m.box(frame, led, 1.98, 0.276, s * 0.389, 3.96, 0.023, 0.049);
        for (let i = 0; i < 4; i++)
          m.box(frame, mint, 0.83 + i * 0.73, 0.102, s * 0.082, 0.277, 0.028, 0.051).rotation.y =
            s * 0.69;
      }
      const shuttle = makeSample(m, base, "module");
      shuttle.scale.setScalar(1.82);
      animate = (st) => {
        shuttle.visible = st.left > 0;
        if (shuttle.visible) shuttle.position.set(3.96 * (1 - st.left / st.duration), 0.27, 0);
      };
    } else if (spec.id === "stove") {
      m.tube(frame, ink, 0, 0.28, 0, 0.458, 0.05);
      const coil = m.ring(base, m.light("#ff5c14"), 0, 0.32, 0, 0.437, 0.037);
      m.tube(frame, steel, 0, 0.367, 0, 0.314, 0.096, 0.444);
      m.tube(frame, white, 0, 0.421, 0, 0.419, 0.024);
      m.ring(frame, steel, 0, 0.455, 0, 0.428, 0.035);
      const water = liquid(liquids.clear!, 0.37, 0.033, 0.452);
      const salt = group(base, 0, 0.455, 0);
      for (let i = 0; i < 26; i++) {
        const r = 0.055 * Math.sqrt(i),
          a = i * 2.4;
        m.box(
          salt,
          white,
          Math.cos(a) * r,
          0.137 - r * 0.34,
          Math.sin(a) * r,
          0.082,
          0.087,
          0.106,
        ).rotation.set(i, a, a);
      }
      m.bake(salt);
      animate = (st) => {
        water.visible = st.left > 0;
        coil.visible = st.left > 0 || (st.ready && st.burnTimer > 0);
        salt.visible = st.ready || st.left > 0;
        salt.scale.setScalar(
          st.ready ? 1 : Math.max(0.001, 1 - st.left / Math.max(0.01, st.duration)),
        );
      };
    } else if (spec.stationType === "filter") {
      m.tube(frame, steel, -0.423, 0.911, -0.303, 0.038, 1.39);
      m.box(frame, ink, -0.215, 1.216, -0.3, 0.492, 0.071, 0.068);
      m.ring(frame, steel, 0, 1.2, 0, 0.315, 0.034);
      m.tube(frame, glass, 0, 1.187, 0, 0.047, 0.511, 0.422);
      m.ring(frame, white, 0, 1.439, 0, 0.424, 0.025);
      m.tube(frame, glass, 0, 0.517, 0, 0.284, 0.53);
      m.ring(frame, white, 0, 0.786, 0, 0.286, 0.015);
      const sediment = liquid(liquids.mud!, 0.323, 0.032, 1.345);
      const water = liquid(liquids.clear!, 0.268, 0.443, 0.481);
      const drop = m.oval(base, liquids.clear!, 0, 0.816, 0, 0.037, 0.066, 0.037);
      animate = (st, t) => {
        water.visible = st.left > 0 || st.ready;
        sediment.visible = drop.visible = st.left > 0;
        const progress = st.ready ? 1 : 1 - st.left / Math.max(st.duration, 0.01);
        water.scale.y = 0.443 * Math.max(progress, 0.01);
        water.position.y = 0.26 + water.scale.y / 2;
        drop.position.y = 0.93 - ((t * 2.5) % 1) * (0.67 - progress * 0.44);
      };
    } else if (spec.id !== "mixer") {
      const rotor = group(base, 0, 0.279, 0);
      if (spec.id === "magnet") {
        m.tube(rotor, ink, 0, 0.398, 0, 0.193, 0.792);
        for (let j = 0; j < 8; j++) m.ring(rotor, "#da7636", 0, 0.083 + j * 0.081, 0, 0.254, 0.043);
        m.box(rotor, white, 0.07, 0.8, 0, 0.256, 0.028, 0.05);
      } else if (spec.id === "scanner") {
        m.box(frame, ink, 0, 0.29, 0.07, 0.777, 0.064, 0.681, 0.025);
        m.box(frame, mint, 0, 0.325, 0.071, 0.59, 0.013, 0.53);
        for (const s of [-1, 1]) m.box(frame, steel, s * 0.429, 0.311, 0, 0.056, 0.092, 0.828);
        m.box(frame, ink, 0, 0.732, -0.387, 0.188, 0.938, 0.126, 0.043);
        m.box(frame, white, 0, 1.167, -0.209, 0.261, 0.195, 0.501, 0.039);
        m.tube(frame, accent, 0, 1.122, 0, 0.226, 0.327);
        m.tube(frame, ink, 0, 1.296, 0, 0.178, 0.047);
        m.tube(frame, steel, 0, 0.914, 0, 0.105, 0.134, 0.173);
        m.tube(frame, led, 0, 0.847, 0, 0.091, 0.034);
        m.box(rotor, led, 0, 0.264, 0, 0.685, 0.027, 0.026);
      } else if (spec.id === "optics") {
        for (const s of [-1, 1]) {
          m.box(frame, ink, s * 0.336, 0.56, 0, 0.088, 0.612, 0.084);
          m.ring(frame, steel, s * 0.336, 0.93, 0, 0.269, 0.037).rotation.set(0, Math.PI / 2, 0);
          m.oval(frame, glass, s * 0.336, 0.93, 0, 0.075, 0.26, 0.26);
        }
        m.box(rotor, led, 0, 0.654, 0, 0.955, 0.03, 0.029);
      } else if (spec.id === "charger" || spec.id === "assembler") {
        for (const s of [-1, 1]) m.box(frame, accent, s * 0.384, 0.53, 0, 0.13, 0.56, 0.56, 0.048);
        m.box(rotor, ink, 0, 0.544, 0, 0.69, 0.144, 0.52, 0.04);
        m.box(rotor, mint, 0, 0.562, 0.266, 0.38, 0.042, 0.014);
      } else {
        if (spec.id === "nursery" || spec.id === "dye") {
          for (const s of [-1, 1]) {
            m.box(frame, steel, s * 0.358, 0.69, -0.222, 0.067, 0.828, 0.075);
            m.box(frame, white, s * 0.359, 0.69, 0.226, 0.048, 0.828, 0.067);
          }
          m.ring(frame, mint, 0, 1.062, 0, 0.423, 0.014);
          m.tube(frame, ink, 0, 1.179, 0, 0.293, 0.046);
          for (let i = -2; i <= 2; i++) m.box(frame, steel, 0, 1.21, i * 0.071, 0.39, 0.023, 0.029);
        }
        m.tube(frame, glass, 0, 0.674, 0, 0.414, 0.829);
        m.tube(frame, accent, 0, 1.12, 0, 0.453, 0.09);
        m.ring(frame, steel, 0, 0.304, 0, 0.407, 0.035);
        m.box(rotor, led, 0, 0.085, 0, 0.654, 0.047, 0.038);
      }
      m.bake(rotor);
      const samples = new Map<string, T.Group>();
      animate = (st, t, tripped) => {
        const moving = st.left > 0 && !tripped && !st.queued;
        if (spec.id === "charger" || spec.id === "assembler")
          rotor.position.y = moving ? 0.22 + 0.065 * Math.sin(t * 5) : 0.279;
        else if (spec.id === "optics" || spec.id === "scanner") {
          rotor.visible = moving;
          if (spec.id === "scanner") rotor.position.z = 0.23 * Math.sin(t * 4);
        } else rotor.rotation.y = moving ? t * 4 : 0;
        const key = st.ready ? st.out : st.input[0];
        if (key && !samples.has(key)) {
          const sample = makeSample(m, base, key);
          sample.scale.setScalar(1.3);
          sample.position.y = spec.id === "scanner" ? 0.329 : 0.301;
          samples.set(key, sample);
        }
        for (const [id, sample] of samples) sample.visible = id === key;
        if (spec.id === "magnet") rotor.visible = !st.ready;
      };
    } else {
      m.tube(frame, glass, 0, 0.686, 0, 0.384, 0.842);
      m.ring(frame, steel, 0, 1.096, 0, 0.387, 0.03);
      m.box(frame, ink, 0, 0.881, -0.415, 0.159, 1.314, 0.134, 0.018);
      m.box(frame, "#308492", 0, 1.431, -0.125, 0.371, 0.276, 0.79, 0.064);
      m.box(frame, led, 0, 1.45, 0.272, 0.21, 0.04, 0.012);
      m.tube(frame, steel, 0, 0.897, 0, 0.033, 0.8);
      const blade = m.box(base, steel, 0, 0.847, 0, 0.585, 0.047, 0.073);
      const fluids = ["purple", "lemon", "rose"].map((id) =>
        liquid(liquids[id]!, 0.364, 0.464, 0.516),
      );
      animate = (st, t) => {
        blade.rotation.y = st.left > 0 ? t * 17 : 0;
        fluids.forEach((v, i) => {
          v.visible =
            st.ready || st.left > 0
              ? i === 2
              : st.input.length === 1 && i === (st.input[0] === "lemon" ? 1 : 0);
        });
      };
    }
  } else if (spec.kind === "breaker") {
    m.box(frame, ink, 0, 0.14, 0, 1.03, 0.28, 0.89, 0.055);
    m.box(frame, accent, 0, 0.285, 0, 0.886, 0.055, 0.774);
    const lever = group(base, 0, 0.312, 0);
    for (const s of [-1, 1]) m.tube(lever, steel, s * 0.237, 0.243, 0, 0.047, 0.49);
    m.box(lever, red, 0, 0.518, 0, 0.744, 0.139, 0.142, 0.055);
    m.bake(lever);
    animate = (_st, _t, tripped) => {
      lever.rotation.x = tripped ? 0.87 : -0.87;
    };
  } else if (spec.kind === "extinguisher") {
    m.box(frame, red, 0, 0.033, 0, 0.99, 0.064, 0.88, 0.031);
    m.box(frame, white, 0, 0.072, 0, 0.87, 0.027, 0.769);
    const tank = makeSample(m, base, "extinguisher");
    tank.scale.setScalar(2.16);
    tank.position.y = 0.099;
  } else if (spec.kind === "deliver") {
    m.box(frame, ink, 0, 0.076, 0, 1.69, 0.144, 1.43, 0.035);
    for (let i = 0; i < 9; i++)
      m.tube(frame, steel, 0, 0.138, (i - 4) * 0.147, 0.068, 1.286).rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) {
      m.box(frame, accent, s * 0.746, 0.182, 0, 0.177, 0.19, 1.42, 0.032);
      m.box(frame, mint, s * 0.746, 0.285, 0, 0.055, 0.025, 1.239);
      for (let i = 0; i < 2; i++)
        m.box(frame, mint, s * 0.147, 0.219, 0.32 * i - 0.187, 0.386, 0.026, 0.072).rotation.y =
          s * 0.55;
    }
  } else {
    m.box(frame, accent, 0, 0.083, 0, 1.14, 0.165, 1.006, 0.048);
    m.box(frame, ink, 0, 0.168, 0, 1.004, 0.034, 0.841, 0.015);
    if (spec.kind === "bin") {
      for (let i = 0; i < 10; i++)
        m.box(frame, "#484a4f", (i - 4.5) * 0.091, 0.191, 0, 0.068, 0.031, 0.531).rotation.z = 0.49;
      m.box(frame, red, 0, 0.205, 0.373, 0.69, 0.031, 0.064);
    } else {
      m.box(frame, steel, 0, 0.196, 0, 0.94, 0.036, 0.798);
      m.ring(frame, led, 0, 0.233, 0, 0.319, 0.021);
      if (spec.id === "fridge") {
        m.box(frame, glass, 0, 0.612, 0, 1.027, 0.82, 0.849);
        m.box(frame, white, 0, 1.043, 0, 1.063, 0.067, 0.861, 0.03);
        for (const i of [-1, 0, 1])
          m.box(frame, led, 0, 1.081, 0, 0.64, 0.02, 0.052).rotation.y = (i * Math.PI) / 3;
      }
      const stash = new Map<string, T.Group>();
      animate = (st) => {
        if (st.stash && !stash.has(st.stash)) {
          const item = makeSample(m, base, st.stash);
          item.scale.setScalar(1.6);
          item.position.y = 0.218;
          stash.set(st.stash, item);
        }
        for (const [id, item] of stash) item.visible = id === st.stash;
      };
    }
  }
  m.bake(frame);
  return animate;
}
