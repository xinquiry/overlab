import { suiteProps } from "./details.ts";
import { wallDetails, busway, analyticalScreen, exclusionZone } from "./robotDetails.ts";
import * as T from "three";
import { computeSkillValue } from "../../engine/simulation.ts";
import type { StationState } from "../../engine/types.ts";
import { group, makeSample, sampleRack, sampleScale } from "../labModels.ts";
import { counterHeight, dockYaw } from "../labRoom.ts";
import type { BayRenderContext, BayRenderPlugin } from "./types.ts";

const { smoothstep: smooth, lerp, damp } = T.MathUtils;
const cobalt = "#3b82f6";
const cyan = "#26edff";
const amber = "#f59e0b";

// Inverse poses for a vertical pinch 0.78 m west of the shoulder, in ascending order.
const slidePose = {
  height: 0.064,
  yaw: -0.120757,
  upper: 0.362382,
  fore: 0.693761,
  roll: -0.799091,
  pitch: -0.303751,
};
const vialPose = {
  height: 0.437,
  yaw: -0.098649,
  upper: -0.097763,
  fore: 0.455863,
  roll: -0.185917,
  pitch: -0.143991,
};
const tubePose = {
  height: 0.55,
  yaw: -0.096507,
  upper: -0.15555,
  fore: 0.32026,
  roll: -0.024925,
  pitch: -0.088173,
};
const scanPose = {
  height: 0.76,
  yaw: -0.096691,
  upper: -0.174388,
  fore: -0.000822,
  roll: 0.25711,
  pitch: 0.012084,
};
const liftPose = {
  height: 1,
  yaw: -0.103828,
  upper: -0.058897,
  fore: -0.520112,
  roll: 0.601325,
  pitch: 0.122174,
};
const poses = [slidePose, vialPose, tubePose, scanPose, liftPose];
const capRadii: Record<string, number> = {
  raw_sample: 0.079,
  standard: 0.064,
  solvent_d: 0.074,
  fraction: 0.11,
  nmr_spectrum: 0.049,
  ir_profile: 0.0875,
  gc_report: 0.088,
};

function indicator(ctx: BayRenderContext, color: string) {
  const mat = new T.MeshStandardMaterial({
    color: "#162538",
    emissive: color,
    emissiveIntensity: 0.3,
    roughness: 0.25,
  });
  ctx.registerDisposableMat(mat);
  return mat;
}

export const ROBOT_BAY_PLUGIN: BayRenderPlugin = {
  id: "robot",
  mountWall: wallDetails,
  roomTheme: {
    sunColor: "#839eff",
    sunIntensity: 1.45,
    fillColor: "#adcfff",
    fillIntensity: 0.39,
    hemiColor: "#a6c4ff",
    groundColor: "#747c99",
    hemiIntensity: 0.32,
    bounceColor: "#f2f7ff",
    bounceIntensity: 1.72,
    skyColor: "#24395e",
    fogColor: "#40527a",
    wallColor: "#c8c8c3",
    windowTint: "#94b2ed",
    floorTint: "#fcfdff",
    counterTint: "#d5dde4",
    cabinetColor: "#979fa2",
    trimColor: "#383e43",
    guideColor: "#bc9044",
  },

  mountRoomProps(ctx) {
    if (suiteProps(ctx)) return;
    busway(ctx);
    const { scene, models: m, loadGlbInto, captureJoint, setJointValue } = ctx;
    for (const side of [-1, 1]) {
      const rim = new T.DirectionalLight(side > 0 ? "#f6e2c1" : "#d1eaff", 0.16);
      rim.position.set(side * 7, 3, -3);
      scene.add(rim);
    }
    const bx = 5.25,
      bz = -3.62;
    loadGlbInto(group(scene, bx, counterHeight, bz), "balance.glb", 0.35, -0.42);
    ctx.addPropPickBox(
      "analytical_balance",
      "analytical_balance",
      "精密分析天平",
      bx,
      counterHeight,
      bz,
      0.55,
      0.45,
      0.55,
    );
    ctx.addPropPickBox(
      "plate_hotel",
      "plate_hotel",
      "自动微孔板堆栈",
      -5.25,
      counterHeight,
      -3.72,
      0.63,
      0.86,
      0.76,
    );

    const hotel = group(scene, -5.25, counterHeight, -3.72);
    loadGlbInto(hotel, "plate_hotel.glb", 0.86, 0.42, (root) => {
      const carrier = captureJoint(root, "transfer_carrier_link", [0, 0, -1], "prismatic");
      const lift = captureJoint(root, "gripper_arm_link", [0, 1, 0], "prismatic");
      const wrist = captureJoint(root, "rotary_gripper_link", [0, 1, 0], "revolute");
      const plate = group(wrist!.node, -0.061, -0.054, 0);
      m.box(plate, "#cadbe8", 0, 0, 0, 0.12, 0.013, 0.076, 0.003);
      m.box(plate, m.light(cyan), 0, 0, 0.038, 0.092, 0.004, 0.001);
      ctx.registerUpdate((_world, _dt, t) => {
        const phase = (t / 5.4) % 1;
        const slide = smooth(phase, 0, 0.23) - smooth(phase, 0.62, 0.85);
        const turn = smooth(phase, 0.36, 0.51) - smooth(phase, 0.7, 0.92);
        const dip =
          smooth(phase, 0.23, 0.29) -
          smooth(phase, 0.3, 0.36) +
          smooth(phase, 0.51, 0.57) -
          smooth(phase, 0.61, 0.68);
        plate.visible = phase >= 0.29 && phase < 0.59;
        setJointValue(carrier, -0.15 * slide);
        setJointValue(lift, -0.032 * dip);
        setJointValue(wrist, -1.57 * turn);
      });
    });
  },

  buildProcessorStation(ctx, spec, base, anchor, pos, updateCommon) {
    const { models: m, captureJoint, setJointValue } = ctx;
    const id = spec.id;
    const imp = ctx.getStationImpulse(spec.id);
    const sparks = new T.Vector3();
    const arc = (node: T.Object3D, dt: number, color: string, intensity: number) => {
      const { x, y, z } = node.getWorldPosition(sparks);
      ctx.vfx.emitElectricArc(id, x, y, z, dt, color, intensity);
    };
    const hand = (node: T.Object3D) => ctx.registerHandTarget(id, node);
    const inlet = (node: T.Object3D) => ctx.registerInlet(id, node);
    type Animation = (
      st: StationState,
      dt: number,
      t: number,
      amount: number,
      preview: boolean,
      insert: number,
    ) => void;
    let animate: Animation | undefined;
    const instrument = (
      file: string,
      height: number,
      yaw: number,
      setup: (root: T.Group) => Animation,
      mount = base,
    ) => {
      yaw = dockYaw(ctx.level, id, anchor.x, anchor.z, yaw);
      analyticalScreen(ctx, base, id, yaw);
      if (spec.stationType === "nmr") exclusionZone(ctx, anchor.x, anchor.z, yaw);
      ctx.loadGlbInto(
        mount,
        file,
        height,
        yaw,
        (root) => {
          animate = setup(root);
        },
        0.037,
      );
    };

    if (spec.stationType === "hplc") {
      instrument("hplc_stack.glb", 1.08, Math.PI / 2, (root) => {
        const tray = captureJoint(root, "tray_link", [0, 0, 1], "prismatic");
        const access = captureJoint(root, "als_door_link", [0, -1, 0], "revolute");
        const oven = captureJoint(root, "tcc_door_link", [1, 0, 0], "revolute");
        const detector = captureJoint(root, "mwd_door_link", [0, -1, 0], "revolute");
        const segments = [cobalt, "#268fff", "#00caff", cyan].map((color, i) => {
          const led = indicator(ctx, color);
          m.box(root, led, 0.088, 0.658 + 0.033 * i, 0.216, 0.104, 0.021, 0.009, 0.003);
          return led;
        });
        hand(group(root, 0.109, 0.515, 0.214));
        const port = group(tray!.node, 0.023, 0.026, 0.097);
        inlet(port);
        const fraction = group(port);
        fraction.scale.setScalar(0.28);
        makeSample(m, fraction, "fraction").scale.setScalar(1 / sampleScale);
        m.ring(fraction, m.light("#65caff"), 0, 0.31, 0, 0.103, 0.016);

        // Sight glass in the clear reservoir above the pump stack.
        const reservoir = group(root, -0.043, 0.911, 0.025);
        const fluid = m.fluid(reservoir, cobalt, () => 0.043);
        const skill = ctx.discipline.stationSkills.hplc;
        return (st, dt, _t, amount, _preview, insert) => {
          const running = st.left > 0;
          const open = !st.onFire && (st.ready || (!insert && (!running || amount < 0.96)));
          setJointValue(tray, open ? 0.155 : 0, dt, open ? 10 : 15 + insert * 12);
          setJointValue(access, open || tray!.current > 0.046 ? 1.25 : 0, dt, 20 + insert * 8);
          fraction.visible = st.ready && tray!.current > 0.078;
          setJointValue(oven, st.ready ? 0.18 : 0, dt, 5);
          setJointValue(detector, st.ready ? 0.13 : 0, dt, 6);
          const value = running && skill ? computeSkillValue(st, skill) : 0;
          const peak =
            skill?.kind === "window"
              ? 1 - smooth(Math.abs(value - (skill.low + skill.high) / 2), 0, 0.3)
              : 0;
          const progress = st.ready ? 1 : running ? 1 - st.left / st.duration : 0;
          segments.forEach((led, i) => {
            const lit = smooth(progress * 4, i, i + 0.55);
            led.emissiveIntensity = 0.12 + lit * (1.9 + peak) + 5 * imp.assist;
          });
          fluid.fill(0, 0.13 * amount);
          fluid.tint(cobalt, "#93c5fd", peak * 0.52, 0.2 + peak);
        };
      });
    } else if (spec.stationType === "nmr") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "dial");
      instrument("nmr_benchtop.glb", 0.58, Math.PI / 2, (root) => {
        const plug = captureJoint(root, "plug_link", [0, 1, 0], "prismatic");
        const button = captureJoint(root, "button_link", [0, 0, -1], "prismatic");
        hand(button!.node);
        const bore = group(root, 0, 0.431, 0.069);
        const coil = indicator(ctx, cobalt);
        for (let j = 0; j < 3; j++) m.ring(bore, coil, 0, j * 0.007, 0, 0.043, 0.0025);
        m.tube(plug!.node, m.steel, 0, -0.017, 0, 0.012, 0.035);
        const tube = group(plug!.node);
        m.tube(tube, m.lip, 0, 0.055, 0, 0.01, 0.11);
        m.ring(tube, m.lip, 0, 0.11, 0, 0.01, 0.0015);
        const cap = indicator(ctx, "#fbbf24");
        m.ring(tube, cap, 0, 0.097, 0, 0.01, 0.0025);
        const sample = m.fluid(tube, amber, () => 0.008);
        inlet(group(tube, 0, 0.11, 0));
        const halos = [0, 1, 2].map(() => {
          const mat = indicator(ctx, "#fbbf24");
          mat.transparent = true;
          mat.depthWrite = false;
          return m.ring(bore, mat, 0, 0, 0, 0.064, 0.002);
        });
        const field = new T.PointLight(amber, 0, 0.84);
        field.position.y = 0.11;
        bore.add(field);
        const skill = ctx.discipline.stationSkills.nmr;
        const low = skill?.kind === "hold" ? skill.low : 0.44;
        const high = skill?.kind === "hold" ? skill.high : 0.82;
        let phase = 0;
        return (st, dt, _t, amount, preview, insert) => {
          const running = st.left > 0;
          const seated = !st.ready && (insert > 0.4 || (running && amount >= 0.96) || st.onFire);
          setJointValue(plug, seated ? 0 : 0.026, dt, 10 + 6 * insert);
          setJointValue(button, st.heat > 0 && running ? 0.001 : 0, dt, 20);
          tube.position.y = damp(tube.position.y, seated ? -0.107 : 0.01, 10 + 6 * insert, dt);
          ctx.tintMixtureFluid(sample, st, preview, "nmr_spectrum");
          sample.fill(0.003, 0.003 + 0.083 * amount);
          const overload = running && st.heat > high;
          const tuned = smooth(st.heat, 0, low);
          phase = (phase + dt * (overload ? 4.5 : 0.78 + 1.65 * tuned)) % 1;
          const pulse = 0.5 - 0.5 * Math.cos(phase * 2 * Math.PI);
          const power = (running ? 0.65 + tuned + pulse : st.ready ? 1 : 0.12) + 3 * imp.assist;
          cap.emissive.set(overload ? "#ff4212" : "#fbbf24");
          cap.emissiveIntensity = power * 1.7;
          coil.emissiveIntensity = running ? 1.2 + 3 * pulse : 0.25;
          field.color.copy(cap.emissive);
          field.intensity = power * 0.29;
          halos.forEach((halo, i) => {
            halo.visible = running || imp.assist > 0;
            const rise = (phase + i / 3) % 1;
            halo.position.y = 0.012 + 0.143 * rise;
            halo.scale.setScalar(0.85 + 1.12 * rise);
            const mat = halo.material as T.MeshStandardMaterial;
            mat.opacity = Math.sin(Math.PI * rise);
            mat.emissive.copy(cap.emissive);
            mat.emissiveIntensity = 1.8 * power;
          });
          if (running || imp.assist) arc(bore, dt, "#fbbf24", power);
        };
      });
    } else if (spec.stationType === "ftir") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "keys");
      instrument("ftir_atr.glb", 0.48, -Math.PI / 2, (root) => {
        const tower = captureJoint(root, "tower_arm_link", [0, 1, 0], "revolute");
        const knob = captureJoint(root, "pressure_knob_link", [0, 1, 0], "continuous");
        const anvil = captureJoint(root, "anvil_plunger_link", [0, 1, 0], "prismatic");
        hand(group(knob!.node, 0, 0.038, 0));
        const crystal = group(root, 0, 0.2045, 0.02);
        inlet(crystal);
        const laser = indicator(ctx, "#ec4899");
        m.ring(crystal, laser, 0, 0, 0, 0.012, 0.0016);
        const sample = m.oval(crystal, m.solution("#ec4899"), 0, 0, 0, 0.008, 0.004, 0.008);
        const beam = m.tube(crystal, laser, 0, 0, 0, 0.0016, 0.008);
        const slide = group(crystal);
        slide.scale.setScalar(0.26);
        makeSample(m, slide, "ir_profile").scale.setScalar(1 / sampleScale);
        m.box(slide, m.light("#ff56c7"), 0, 0.062, 0, 0.127, 0.009, 0.127);
        const scan = indicator(ctx, "#ff368c");
        scan.transparent = true;
        scan.depthWrite = false;
        const wave = m.ring(crystal, scan, 0, 0.012, 0, 0.025, 0.0011);
        let angle = 0;
        return (st, dt, t, amount, _preview, insert) => {
          const scanning = st.left > 0 && amount >= 0.96;
          const close = !st.ready && (scanning || insert > 0.5);
          setJointValue(tower, close ? 0 : -1.15, dt, 13 + 10 * insert);
          const aligned = scanning && Math.abs(tower!.current) < 0.025;
          setJointValue(anvil, aligned ? -0.008 : 0, dt, 21 + 20 * imp.assist);
          angle += ((aligned ? 7 : 0) + imp.assist * 28) * dt;
          setJointValue(knob, angle);
          sample.visible = amount > 0 && !st.ready;
          sample.scale.y = Math.min(0.004 * amount, 0.0085 + anvil!.current);
          slide.visible = st.ready && tower!.current < -0.5;
          beam.visible = aligned;
          beam.scale.y = 0.0085 + anvil!.current;
          beam.position.y = beam.scale.y / 2;
          laser.emissiveIntensity =
            (aligned ? 1.6 + 0.45 * Math.sin(t * 17) : 0.15) + 3 * imp.assist;
          wave.visible = imp.assist > 0;
          wave.scale.setScalar(1 + 3.2 * (1 - imp.assist));
          scan.opacity = Math.sqrt(imp.assist);
          scan.emissiveIntensity = 2 + 4 * imp.assist;
          if (aligned || imp.assist) arc(crystal, dt, "#f472b6", 0.5 + 3 * imp.assist);
        };
      });
    } else if (spec.stationType === "gc_gantry") {
      // Bridge the raised spill-tray rim under the full-width rail cabinet.
      m.box(base, m.steel, 0, 0.051, 0, 1.075, 0.028, 0.59, 0.008).rotation.y = dockYaw(
        ctx.level,
        id,
        anchor.x,
        anchor.z,
        -Math.PI / 2,
      );
      instrument(
        "gc_gantry.glb",
        1.08,
        -Math.PI / 2,
        (root) => {
          const rail = captureJoint(root, "carriage_link", [1, 0, 0], "prismatic");
          const cross = captureJoint(root, "tower_link", [0, 0, 1], "prismatic");
          const grip = captureJoint(root, "gripper_link", [0, -1, 0], "prismatic");
          const oven = captureJoint(root, "oven_link", [0, -1, 0], "revolute");
          const door = captureJoint(root, "smokeddoor_link", [0, -1, 0], "revolute");
          const hood = captureJoint(root, "hood_link", [-1, 0, 0], "revolute");
          const port = group(root, -0.158, 0.473, 0.165);
          inlet(port);
          hand(group(root, 0.309, 0.334, 0.311));
          const vial = group(root, -0.478, 0.646, 0.097);
          m.tube(vial, m.glass, 0, 0.009, 0, 0.007, 0.018);
          m.ring(vial, m.steel, 0, 0.018, 0, 0.006, 0.001);
          const sample = m.fluid(vial, "#38bdf8", () => 0.006);
          const needle = m.tube(grip!.node, m.steel, 0, 0, 0, 0.003, 0.01);
          const glow = new T.PointLight("#38bdf8", 0, 0.66);
          glow.position.set(0.22, 0.03, 0.103);
          oven!.node.add(glow);
          const strip = indicator(ctx, "#38bdf8");
          m.box(oven!.node, strip, 0.25, 0.178, 0.002, 0.18, 0.008, 0.004);
          const hot = new T.Color("#ff792f");
          const flash = indicator(ctx, cyan);
          m.ring(port, flash, 0, 0.004, 0, 0.032, 0.004);
          const slot = group(oven!.node, 0.376, -0.145, 0.052);
          m.box(slot, "#16243b", 0, -0.009, 0, 0.124, 0.018, 0.11, 0.006);
          const cartridge = group(slot);
          cartridge.scale.setScalar(0.4);
          makeSample(m, cartridge, "gc_report").scale.setScalar(1 / sampleScale);
          m.ring(cartridge, m.light(cyan), 0, 0.325, 0, 0.11, 0.012);
          const cold = new T.Color(cyan);
          let phase = 0;
          return (st, dt, _t, amount, preview, insert) => {
            const running = st.left > 0 && amount >= 0.96;
            const cycle = (running || preview) && insert < 0.6;
            phase = cycle ? (phase + dt / (preview ? 5.8 : 2.3 - 0.72 * st.heat)) % 1 : 0;
            const sweep = smooth(phase, 0.22, 0.52) - smooth(phase, 0.78, 1);
            const draw = smooth(phase, 0.02, 0.09) - smooth(phase, 0.14, 0.21);
            const inject = smooth(phase, 0.53, 0.61) - smooth(phase, 0.69, 0.77);
            ctx.tintMixtureFluid(sample, st, preview, "gc_report");
            sample.fill(0, 0.015 * amount);
            // The jaws start at (-314, 725, 49) mm. Only extend the needle
            // below the vial deck once the carriage is over the brass inlet.
            const parked = !cycle && !insert;
            setJointValue(
              rail,
              parked ? -0.045 : lerp(-0.164, 0.156, sweep),
              dt,
              cycle ? 0 : 12 + 16 * insert,
            );
            setJointValue(
              cross,
              parked ? 0 : lerp(0.048, 0.116, sweep),
              dt,
              cycle ? 0 : 12 + 16 * insert,
            );
            setJointValue(grip, 0.025 * (draw + inject));
            needle.scale.y = 0.01 + 0.026 * draw + 0.217 * inject;
            needle.position.y = -0.018 - needle.scale.y / 2;
            const open = parked && !st.onFire && !st.left;
            setJointValue(oven, open ? (st.ready ? 0.42 : 0.1) : 0, dt, 9 + 16 * insert);
            setJointValue(door, st.ready ? 0.16 : 0, dt, 8);
            setJointValue(hood, open ? 0.24 : 0, dt, 10 + 14 * insert);
            slot.visible = st.ready;
            const ion = smooth(inject, 0.83, 1) + imp.assist;
            flash.emissiveIntensity = 0.25 + ion * 6;
            strip.emissive.copy(hot).lerp(cold, st.ready ? 1 : smooth(st.heat, 0.1, 0.78));
            strip.emissiveIntensity = (running ? 1.1 + st.heat : 0.42) + ion * 3;
            glow.color.copy(strip.emissive);
            glow.intensity = (running ? 0.12 + 0.2 * st.heat : st.ready ? 0.15 : 0) + ion * 0.55;
            if (running && st.heat > 0.72) {
              port.getWorldPosition(sparks);
              ctx.vfx.emitFurnaceHeat(id, sparks.x, sparks.y, sparks.z, dt, st.heat);
            }
            if (ion) arc(port, dt, cyan, ion * 3);
          };
        },
        group(base, 0, 0.028, 0),
      );
    } else return false;

    ctx.registerUpdate((world, dt, t) => {
      const st = world.stations[id];
      if (!st) return;
      updateCommon(st, dt, t);
      // Hub transfers bypass the player's insertion events. Latch as the jaws clear the inlet.
      const trip = world.robotTransfer;
      const drop = trip?.toStationId === id && trip.elapsed >= trip.duration * 0.84;
      animate?.(
        st,
        dt,
        t,
        ctx.computeCharge(world, st, spec),
        world.mode === "ready",
        drop ? 1 : imp.insert,
      );
    });
    return true;
  },

  mountExtraChoreography(ctx) {
    const { models: m, captureJoint, setJointValue } = ctx;
    const hub = ctx.level.lab?.benches?.find((b) => b.id === "robot-hub");
    if (ctx.level.lab?.rooms?.length && !hub) return;
    const pedestal = group(ctx.scene, hub?.x ?? 0, counterHeight, hub?.z ?? 0);
    const led = indicator(ctx, cobalt);
    m.contact(pedestal, 0, 0, 0.57, 0.68);
    m.box(pedestal, "#172335", 0, 0.019, 0, 0.51, 0.038, 0.55, 0.018);
    m.tube(pedestal, m.steel, 0, 0.077, 0, 0.229, 0.078, 0.194);
    m.ring(pedestal, led, 0, 0.065, 0, 0.222, 0.012);
    m.ring(pedestal, led, 0, 0.117, 0, 0.179, 0.008);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) m.tube(pedestal, m.steel, sx * 0.21, 0.043, sz * 0.23, 0.016, 0.01);
    const light = new T.PointLight(cobalt, 1, 1.85);
    light.position.set(0, 0.28, 0.17);
    pedestal.add(light);

    // Retain the flange origin. These poses put the vertical tool at radius 0.78 m
    // at the tray, or 1 m above the counter at the top of the lift.
    ctx.loadGlbInto(pedestal, "robot_arm.glb", null, 0, (root) => {
      const scale = 1.74;
      root.scale.setScalar(scale);
      root.position.y = 0.116 - 0.014 * scale;
      const turret = captureJoint(root, "turret_link", [0, 1, 0], "revolute");
      const upper = captureJoint(root, "upper_link", [0.498742, 0.01, 0.866693], "revolute");
      const fore = captureJoint(root, "fore_link", [0.498742, 0.01, 0.866693], "revolute");
      const roll = captureJoint(root, "roll_link", [0.257399, 0.01146, 0.966237], "revolute");
      const pitch = captureJoint(root, "pitch_link", [0.97386, 0.049019, 0.221797], "revolute");
      const tool = captureJoint(root, "tool_link", [0.098785, 0.995064, 0.009461], "revolute");
      const front = captureJoint(
        root,
        "jawfront_link",
        [0.000935, 0.009415, -0.999955],
        "prismatic",
      );
      const rear = captureJoint(
        root,
        "jawrear_link",
        [-0.000935, -0.009415, 0.999955],
        "prismatic",
      );

      if (!fore || !roll || !tool) return;
      const grip = group(tool.node);
      grip.position.copy(tool.axis).multiplyScalar(-0.21);
      const wristUp = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), tool.axis);
      const carry = group(ctx.scene);
      const rack = sampleRack(
        m,
        carry,
        Object.keys(ctx.discipline.items).filter((id) => id !== "extinguisher"),
      );
      const origin = new T.Vector3();
      const target = new T.Vector3();
      const tip = new T.Vector3();
      const reach = new T.Vector3();
      const rotation = new T.Quaternion();
      const up = new T.Vector3(0, 1, 0);

      // A nested linear stage between the forearm and wrist bridges the aisle.
      // Move the complete roll subtree so jaws and sample never part in flight.
      const stage = group(fore.node);
      stage.position.copy(roll.restPos);
      const sleeves = [0.031, 0.026, 0.021, 0.016].map((r, i) => {
        const sleeve = m.tube(stage, i % 2 ? m.steel : "#273c56", 0, 0, 0, r, 1);
        const collar = m.ring(stage, led, 0, 0, 0, r, 0.003);
        return { sleeve, collar };
      });
      const locate = (id: string, point: T.Vector3) => {
        const anchor = ctx.getStationAnchor(id);
        if (!anchor) return;
        point.copy(anchor);
        point.y += 0.037;
        ctx.getStationInlet(id)?.getWorldPosition(point);
      };

      let released = false;
      let sweepPhase = 0;
      ctx.registerUpdate((world, dt, t) => {
        const trip = world.robotTransfer;
        const p = trip ? trip.elapsed / trip.duration : 0;
        const alert = world.powerOverload;
        const fast = world.overclockUntil > world.elapsed;
        const reset = fast ? ctx.getStationImpulse("breaker").assist : 0;
        const blink = Math.sin(t * 18);
        led.emissive.set(alert ? (blink > 0 ? "#ff3014" : amber) : fast ? cyan : cobalt);
        led.emissiveIntensity = alert
          ? 2.8 + 1.8 * blink
          : fast
            ? 3 + 3 * reset
            : 1.65 + 0.4 * Math.sin(t * 3);
        light.color.copy(led.emissive);
        light.intensity = 0.56 * led.emissiveIntensity;

        if (trip) {
          locate(trip.fromStationId, origin);
          locate(trip.toStationId, target);
        }
        // The exported arm points west at zero yaw. Sweep through the south
        // aisle for south-bound loads and through the north for north-bound loads.
        const pickupYaw = Math.atan2(
          origin.z - pedestal.position.z,
          pedestal.position.x - origin.x,
        );
        const dropYaw = Math.atan2(target.z - pedestal.position.z, pedestal.position.x - target.x);
        const active = smooth(p, 0, 0.2) - smooth(p, 0.81, 1);
        const swing = smooth(p, 0.32, 0.58);
        const extend = smooth(p, 0.46, 0.78) - smooth(p, 0.81, 0.96);
        const close = smooth(p, 0.19, 0.25) - smooth(p, 0.78, 0.82);
        const stutter = alert ? 0.04 * Math.sin(Math.floor(t * 14) * 13) : 0;
        sweepPhase += dt * (fast ? 2.7 + 5 * reset : 0.94);
        const idleYaw = 0.35 + 0.35 * Math.sin(sweepPhase) + stutter;
        const yaw = lerp(idleYaw, lerp(pickupYaw, dropYaw, swing), active);
        const slide = trip?.item === "ir_profile";
        const tube = trip?.item === "nmr_spectrum";
        const pose = slide ? slidePose : tube ? tubePose : vialPose;
        const neck = (pose.height - 0.037) * sampleScale;
        const scan = alert
          ? 0.51 + stutter
          : fast
            ? 0.84 + 0.16 * reset
            : 0.71 + 0.05 * Math.cos(t * 1.88);
        const apex = alert ? 0.91 + stutter : liftPose.height;
        const height = lerp(scan, lerp(pose.height, apex, smooth(p, 0.25, 0.44)), active);
        let i = 1;
        while (i < poses.length - 1 && height > poses[i]!.height) i++;
        const a = poses[i - 1]!,
          b = poses[i]!;
        const u = (height - a.height) / (b.height - a.height);
        setJointValue(turret, yaw + lerp(a.yaw, b.yaw, u));
        setJointValue(upper, lerp(a.upper, b.upper, u));
        setJointValue(fore, lerp(a.fore, b.fore, u));
        setJointValue(roll, lerp(a.roll, b.roll, u));
        setJointValue(pitch, lerp(a.pitch, b.pitch, u));
        setJointValue(tool, -yaw + (slide ? 0.047 * active : 0));
        const radius = trip ? (capRadii[trip.item] ?? 0.08) * sampleScale : 0.08;
        const travel = lerp(-0.022, 0.051575 - radius / scale, close);
        setJointValue(front, travel);
        setJointValue(rear, travel);

        roll.node.position.copy(roll.restPos);
        grip.getWorldPosition(tip);
        // Settle the wrist onto the smaller cap before lifting, using the
        // same telescoping stage that carries the load across the aisle.
        const gripTravel = smooth(p, 0.08, 0.19) - smooth(p, 0.25, 0.44);
        stage.visible = extend > 0 || gripTravel > 0;
        if (stage.visible) {
          const pickup = gripTravel > 0;
          reach.copy(pickup ? origin : target).sub(tip);
          reach.y += neck + (pickup ? 0 : 0.12);
          reach.multiplyScalar(pickup ? gripTravel : extend);
          // Keep the wrist below the shield door header throughout extension and retraction.
          const throughShield = trip?.toStationId === ctx.level.magneticHazard?.targetStationId;
          reach.y += (throughShield ? 0.12 : 0.74) * Math.sin(extend * Math.PI);
          tip.add(reach);
          fore.node.getWorldQuaternion(rotation);
          reach.applyQuaternion(rotation.invert()).divideScalar(scale);
          roll.node.position.add(reach);
          const stroke = reach.length() / sleeves.length;
          stage.quaternion.setFromUnitVectors(up, reach.normalize());
          sleeves.forEach(({ sleeve, collar }, i) => {
            sleeve.scale.y = stroke + 0.006;
            sleeve.position.y = (i + 0.5) * stroke;
            collar.position.y = (i + 1) * stroke;
          });
        }

        if (alert) ctx.vfx.emitElectricArc("robot-hub", tip.x, tip.y, tip.z, dt, "#f59e0b", 1.7);
        else if ((p > 0.25 && p < 0.78) || reset)
          ctx.vfx.emitElectricArc("robot-hub", tip.x, tip.y, tip.z, dt, cyan, 2 + 3 * reset);

        // The shared player-to-tray animation owns the sample for its first 300 ms.
        carry.visible = !!trip && trip.elapsed >= 0.3 && p < 0.85;
        if (p < 0.78) released = false;
        if (!trip) return;
        if (carry.visible) {
          for (const [id, mesh] of rack) mesh.visible = id === trip.item;
          const release = smooth(p, 0.78, 0.85);
          if (p < 0.25) {
            carry.position.copy(origin);
            carry.quaternion.identity();
          } else if (p < 0.78) {
            grip.getWorldQuaternion(carry.quaternion).multiply(wristUp);
            carry.position.set(0, -neck, 0).applyQuaternion(carry.quaternion).add(tip);
          } else {
            carry.position.copy(target);
            carry.position.y += 0.12 * (1 - release);
          }
          carry.scale.setScalar(1 - release);
        }
        if (p >= 0.82 && !released) {
          released = true;
          ctx.vfx.triggerInsertionSplash(target.x, target.y, target.z, cyan, false);
        }
      });
    });
  },
};
