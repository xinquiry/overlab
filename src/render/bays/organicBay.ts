import * as T from "three";
import { group, liquids } from "../labModels.ts";
import { counterHeight } from "../labRoom.ts";
import type { StationState } from "../../engine/types.ts";
import type { BayRenderPlugin } from "./types.ts";

const smooth = T.MathUtils.smoothstep;
const mix = T.MathUtils.lerp;

export const ORGANIC_BAY_PLUGIN: BayRenderPlugin = {
  id: "organic",
  cameraClearance: { rotavap: 2.47, stirrer: 2.22 },
  roomTheme: {
    sunColor: "#fff2dd",
    sunIntensity: 2.15,
    fillColor: "#d6e6f7",
    fillIntensity: 0.58,
    hemiColor: "#f2f6fb",
    groundColor: "#b6afa4",
    hemiIntensity: 0.52,
    bounceColor: "#f3faff",
    bounceIntensity: 6.3,
    fogColor: "#d4dde4",
    windowTint: "#ffffff",
    wallColor: "#d0d4d4",
    floorTint: "#ffffff",
    counterTint: "#ffffff",
    cabinetColor: "#c7c5ba",
    trimColor: "#262b32",
    guideColor: "#1b8a7a",
  },
  mountRoomProps({ scene: room, southWall: south, loadGlbInto }) {
    for (const s of [-1, 1]) {
      const sx = s * 5.45;
      loadGlbInto(group(room, sx, 1.0, 3.94), "tap.glb", 0.58, Math.PI);
      loadGlbInto(
        group(room, s * 4.91, counterHeight, -1.74),
        "rack.glb",
        0.31,
        (-s * Math.PI) / 2,
      );
      loadGlbInto(group(room, s * 1.85, counterHeight, -3.71), "balance.glb", 0.57, -s * 0.2);
      loadGlbInto(group(south, s * 5.48, 0, 4.826), "refrigerator.glb", 2.34, Math.PI);
    }
    // Corner workstations
    for (const s of [-1, 1]) {
      const hoodSlot = group(room, s * 5.42, counterHeight, -3.52);
      loadGlbInto(hoodSlot, "fume_hood.glb", 1.52, s < 0 ? 0.35 : -0.35);
    }

    // Architectural lab potted plant + realistic rolling laboratory stool
    const plant = group(room, -5.55, counterHeight, 1.95);
    loadGlbInto(plant, "plant.glb", 0.87);
    loadGlbInto(group(room, 3.99, 0, 1.84), "stool.glb", 0.61, -0.36);
  },

  buildProcessorStation(ctx, spec, base, _anchor, [x, z], updateCommon) {
    if (!["rotavap", "photoreactor", "stirrer", "extractor"].includes(spec.stationType ?? ""))
      return false;
    const { models: m, captureJoint, setJointValue, tintMixtureFluid: react } = ctx;
    const station = spec.id;
    const control = (node: T.Object3D | undefined) => {
      if (node) ctx.registerHandTarget(station, node);
    };
    const inlet = (node: T.Object3D) => ctx.registerInlet(station, node);
    ctx.buildAuxiliaryPanels(base, spec, [x, z], spec.stationType === "rotavap" ? "dial" : "keys");
    const instrument = (
      file: string,
      height: number,
      rotation: number,
      setup: (
        root: T.Group,
      ) => (st: StationState, dt: number, t: number, amount: number, preview: boolean) => void,
      y = 0.036,
    ) => {
      let animate: ReturnType<typeof setup> | undefined;
      ctx.loadGlbInto(
        base,
        file + ".glb",
        height,
        rotation,
        (root) => {
          animate = setup(root);
        },
        y,
        file !== "extractor",
      );
      ctx.registerUpdate((w, dt, t) => {
        const st = w.stations[station];
        if (!st) return;
        updateCommon(st, dt, t);
        animate?.(st, dt, t, ctx.computeCharge(w, st, spec), w.mode === "ready");
      });
    };
    if (spec.stationType === "rotavap") {
      instrument("rotavap", 1.28, 0, (root) => {
        const lift = captureJoint(root, "head_link", [0, 1, 0], "prismatic");
        const spindle = captureJoint(root, "spindle_link", [0.8, -0.6, 0], "continuous");
        const dial = captureJoint(root, "speed_link", [0, 0, 1], "continuous");
        if (dial) control(group(dial.node, 0, 0, 0.031));
        const carriage = group(lift!.node, 0.033, -0.302, 0.111);
        const bath = group(root, 0.123, 0.172, 0.024);
        // Water surrounds the bulb. Composite it before the sample so the
        // bath surface never paints over the submerged reaction.
        const water = m.solution("#85a8b6");
        water.opacity = 0.46;
        m.tube(bath, water, 0, 0, 0, 0.13, 0.003).renderOrder = 0;
        const bulb = group(carriage, 0.1548, 0.1634, 0.036);
        const film = m.fluid(bulb, liquids.extract!, (y) =>
          Math.sqrt(Math.max(0, 0.055 ** 2 - y * y)),
        );
        const receiver = group(carriage, -0.151, 0.163, 0.036);
        const distillate = m.fluid(receiver, liquids.extract!, (y) =>
          Math.sqrt(Math.max(0, 0.069 ** 2 - y * y)),
        );
        m.graduations(bulb, -0.028, 0.028, (y) => Math.sqrt(0.058 ** 2 - y * y));
        m.graduations(receiver, -0.036, 0.036, (y) => Math.sqrt(0.072 ** 2 - y * y));
        const precipitate = group(bulb, 0, -0.046, 0);
        m.mountProp!(precipitate, "quartz");
        // A charging funnel feeds the evaporator through the head adapter.
        const feed = group(carriage, 0.032, 0.291, 0.106);
        m.lathe(feed, m.glass, [
          [0.006, 0],
          [0.006, 0.031],
          [0.037, 0.065],
          [0.037, 0.071],
          [0.034, 0.071],
          [0.034, 0.066],
          [0.004, 0.031],
          [0.004, 0],
        ]);
        m.ring(feed, m.lip, 0, 0.071, 0, 0.036, 0.002);
        m.tube(feed, m.steel, 0, 0.004, -0.034, 0.006, 0.073).rotation.x = Math.PI / 2;
        inlet(group(feed, 0, 0.071, 0));
        const beads = Array.from({ length: 13 }, (_, i) => {
          const a = i * 2.4;
          return m.oval(
            carriage,
            m.glass,
            -0.151 + 0.044 * Math.sin(a),
            0.49,
            0.036 + 0.044 * Math.cos(a),
            0.0028,
            0.005,
            0.0028,
          );
        });
        let angle = 0,
          rpm = 0;
        return (st, dt, t, amount, preview) => {
          const busy = st.left > 0;
          rpm = T.MathUtils.damp(rpm, busy ? 4 + st.heat * 10 : preview ? 2.4 : 0, 5, dt);
          angle += rpm * dt;
          const pct = st.ready ? 1 : busy ? 1 - st.left / st.duration : preview ? 0.42 : 0;
          setJointValue(spindle, angle);
          // Stay immersed in the heated bath while processing or awaiting collection
          // (so dry-bath burnout is physically consistent); lift once collected or on fire.
          setJointValue(lift, busy || (st.ready && !st.onFire) ? 0.024 : 0.067, dt, 4);
          setJointValue(dial, busy ? 0.76 + st.heat * 1.75 : 0, dt, 9);
          film.mesh.rotation.set(
            0.024 * rpm * Math.cos(angle),
            0,
            0.037 * rpm + 0.074 * Math.sin(angle) * Math.min(1, rpm),
          );
          const feedColor = liquids[st.input[0] ?? "extract"]!;
          const crystal = liquids[st.out || "crystal"]!;
          const growth = smooth(pct, 0.52, 1);
          film.tint(feedColor, crystal, growth ** 2);
          film.fill(-0.054, -0.054 + 0.077 * amount * (1 - 0.94 * pct));
          precipitate.visible = growth > 0;
          precipitate.scale.setScalar(0.2 * growth);
          // Condensed solvent in the receiving flask is clear colorless distillate,
          // while solute concentrates and crystallizes inside the evaporating bulb.
          distillate.tint("#dceaf0", "#eef6fa", 0.5, 0.04);
          distillate.fill(-0.068, -0.068 + 0.059 * pct);
          for (const [i, bead] of beads.entries()) {
            bead.visible = busy || preview;
            bead.position.y = 0.65 - 0.237 * ((t * (0.18 + 0.032 * (i % 4)) + i * 0.381) % 1) ** 2;
          }
          if (busy || preview)
            ctx.vfx.emitSteam(
              station,
              x + 0.23,
              counterHeight + 0.39,
              z,
              dt,
              busy ? 0.65 + st.heat : 0.18,
            );
        };
      });
    } else if (spec.stationType === "photoreactor") {
      const light = new T.PointLight("#7360e8", 0, 0.78, 2);
      base.add(light);
      const lamp = new T.MeshStandardMaterial({
        color: "#212536",
        emissive: "#5858da",
        emissiveIntensity: 0,
      });
      ctx.registerDisposableMat(lamp);
      instrument("photoreactor", 0.84, 0, (root) => {
        const head = captureJoint(root, "crosshead_link", [0, 1, 0], "prismatic");
        const keys = ["outlet", "left", "right"].map((key) =>
          captureJoint(root, key + "_link", [1, 0, 0], "revolute"),
        );
        const vial = group(head!.node, 0.018, -0.125, 0.069);
        m.lathe(vial, m.glass, [
          [0, 0],
          [0.026, 0],
          [0.031, 0.006],
          [0.031, 0.088],
          [0.029, 0.088],
          [0.029, 0.006],
          [0, 0.003],
        ]);
        m.ring(vial, m.lip, 0, 0.087, 0, 0.031, 0.002);
        m.ring(vial, m.steel, 0, 0.017, 0, 0.032, 0.002);
        inlet(group(vial, -0.017, 0.088, 0.012));
        m.graduations(vial, 0.024, 0.08, () => 0.031);
        const solution = m.fluid(vial, liquids.photoglow!, () => 0.028);
        m.ring(root, lamp, 0, 0.355, 0, 0.081, 0.006);
        m.tube(root, lamp, 0, 0.299, 0, 0.087, 0.003);
        root.add(light);
        light.position.set(0, 0.371, 0);
        let previous = 0,
          pulse = 0;
        return (st, dt, _t, amount, preview) => {
          const busy = st.left > 0 && amount > 0.94;
          if (st.taps !== previous) pulse = 1;
          previous = st.taps;
          pulse *= Math.exp(-dt * 8);
          control(keys[T.MathUtils.clamp(st.taps - 1, 0, 2)]?.node);
          setJointValue(head, busy ? -0.025 : 0.014, dt, 6);
          react(solution, st, preview, "photoglow");
          solution.fill(0.004, 0.004 + amount * 0.062);
          keys.forEach((key, i) =>
            setJointValue(
              key,
              ((busy || st.ready) && i < st.taps) || (preview && i === 0) ? 0.17 : -0.17,
              dt,
              26,
            ),
          );
          light.intensity = busy ? 0.33 + pulse * 0.33 : preview ? 0.085 : 0;
          lamp.emissiveIntensity = busy ? 2.1 + pulse : preview ? 0.72 : 0;
        };
      });
    } else if (spec.stationType === "stirrer") {
      instrument("stirrer", 1.19, -Math.PI / 2, (root) => {
        const dials = ["control1_link", "control2_link"].map((key) =>
          captureJoint(root, key, [0, 0.894, 0.447], "revolute"),
        );
        control(dials[1]?.node);
        const beaker = group(root, 0, 0.149, -0.031);
        m.lathe(beaker, m.glass, [
          [0, 0],
          [0.048, 0],
          [0.051, 0.003],
          [0.051, 0.098],
          [0.049, 0.098],
          [0.049, 0.004],
          [0, 0.004],
        ]);
        m.ring(beaker, m.lip, 0, 0.098, 0, 0.051, 0.002);
        m.graduations(beaker, 0.012, 0.085, () => 0.051);
        m.ring(beaker, m.lip, 0, 0.003, 0, 0.05, 0.0012);
        inlet(group(beaker, 0, 0.098, 0.023));
        const liquid = m.fluid(beaker, liquids.ester!, () => 0.048);
        const stirBar = m.box(beaker, "#fbfcff", 0, 0.011, 0, 0.052, 0.011, 0.012, 0.005);
        const orbit = group(beaker);
        const bubbles = Array.from({ length: 11 }, (_, i) =>
          m.oval(orbit, m.glass, 0.039 * Math.sin(i * 2.4), 0, 0.039 * Math.cos(i * 2.4), 0.0015),
        );
        let speed = 0;
        return (st, dt, t, amount, preview) => {
          const busy = st.left > 0;
          speed = T.MathUtils.damp(speed, busy ? 13 + st.taps * 5 : preview ? 5 : 0, 4.8, dt);
          stirBar.rotation.y += dt * speed;
          orbit.rotation.y += dt * speed * 0.4;
          orbit.visible = speed > 0.5;
          const h = amount * 0.078;
          react(liquid, st, preview, "ester");
          liquid.fill(0.005, 0.005 + h, Math.min(0.72, speed * 0.035) * h);
          bubbles.forEach((b, i) => (b.position.y = 0.006 + h * ((t * 0.88 + i * 0.618) % 1)));
          setJointValue(dials[0], busy ? 1.15 : 0, dt, 8);
          setJointValue(dials[1], busy ? 0.58 + st.taps * 0.3 : 0, dt, 12);
          if (busy) ctx.vfx.emitSteam(station, x, counterHeight + 0.66, z, dt, 0.56);
        };
      });
    } else if (spec.stationType === "extractor") {
      // Raise both rails above the collection beaker, leaving a clear drip gap.
      const deck = group(base);
      m.contact(deck, 0, 0, 0.53, 0.53).position.y = 0.037;
      for (const side of [-1, 1])
        m.box(deck, m.steel, 0, 0.116, side * 0.223, 0.24, 0.16, 0.101, 0.01);
      instrument(
        "extractor",
        0.78,
        Math.PI / 2,
        (root) => {
          const valve = captureJoint(root, "stopcock_link", [1, 0, 0], "revolute");
          if (valve) control(group(valve.node, 0.028, 0, 0.013));
          inlet(group(root, 0, 0.297, 0.006));
          const wall = [
            [0.071, 0.002],
            [0.086, 0.004],
            [0.123, 0.014],
            [0.17, 0.027],
            [0.189, 0.0312],
            [0.204, 0.0326],
            [0.215, 0.0319],
            [0.224, 0.0287],
            [0.236, 0.022],
            [0.245, 0.012],
          ] as const;
          function radius(y: number) {
            const i = wall.findIndex((row) => row[0] >= y);
            if (i <= 0) return 0.002;
            const a = wall[i - 1]!,
              b = wall[i]!;
            return mix(a[1], b[1], (y - a[0]) / (b[0] - a[0])) * 0.988;
          }
          m.graduations(root, 0.135, 0.219, (y) => radius(y) + 0.0021, -0.52);
          m.ring(root, m.lip, 0, 0.298, 0, 0.014, 0.0013);
          // Upper waste aqueous phase separates pale & translucent while the denser
          // emerald organic phase settles below and drains cleanly through the stopcock.
          const upper = m.fluid(root, "#c4d0cc", radius);
          const lower = m.fluid(root, liquids.crude!, radius);
          const drop = m.oval(root, m.solution(liquids.extract!), 0, 0, 0, 0.0038, 0.006, 0.0038);
          const cup = group(root, 0, -0.063, 0);
          m.lathe(cup, m.glass, [
            [0, 0],
            [0.031, 0],
            [0.033, 0.003],
            [0.033, 0.038],
            [0.031, 0.038],
            [0.031, 0.004],
            [0, 0.003],
          ]);
          m.ring(cup, m.lip, 0, 0.038, 0, 0.032, 0.0015);
          m.graduations(cup, 0.007, 0.033, () => 0.033);
          const collected = m.fluid(cup, liquids.extract!, () => 0.03);
          return (st, dt, t, amount, preview) => {
            const busy = st.left > 0;
            const pct = preview
              ? 0.42
              : st.ready
                ? 1
                : busy
                  ? smooth(1 - st.left / st.duration, 0.14, 0.99)
                  : 0;
            const drain = preview || (busy && amount > 0.92);
            setJointValue(valve, drain ? 1.53 : 0, dt, 11);
            const boundary = 0.072 + amount * 0.121 * (1 - pct ** 1.8);
            const feed = liquids[st.input[0] ?? "crude"]!;
            const product = liquids[st.out || "extract"]!;
            const split = smooth(pct, 0, 0.42);
            lower.tint(feed, product, split);
            upper.tint(feed, "#c4d0cc", split);
            collected.tint(product);
            lower.fill(0.072, boundary);
            upper.fill(boundary, 0.072 + amount * (0.158 - 0.033 * pct));
            collected.fill(0.003, 0.003 + pct * 0.028);
            const u = (t * 3.7) % 1;
            drop.visible = drain;
            drop.position.y = 0.007 - (0.067 - 0.028 * pct) * u ** 2;
            drop.scale.y = 0.004 + 0.003 * u;
          };
        },
        0.196,
      );
    }
    return true;
  },
};
