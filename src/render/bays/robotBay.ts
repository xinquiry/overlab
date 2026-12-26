import * as T from "three";
import { computeSkillValue } from "../../engine/simulation.ts";
import type { StationState } from "../../engine/types.ts";
import { group } from "../labModels.ts";
import { counterHeight } from "../labRoom.ts";
import type { BayRenderContext, BayRenderPlugin } from "./types.ts";

const { smoothstep: smooth, lerp, damp } = T.MathUtils;
const cobalt = "#3b82f6";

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
  cameraClearance: { hplc: 1.5, gc_gantry: 1.5 },
  roomTheme: {
    sunColor: "#fffaf1",
    sunIntensity: 2.16,
    fillColor: "#d1e6ff",
    fillIntensity: 0.68,
    hemiColor: "#f0f7ff",
    groundColor: "#a8b5c7",
    hemiIntensity: 0.56,
    bounceColor: "#e8f5ff",
    bounceIntensity: 6.5,
    fogColor: "#d2deeb",
    wallColor: "#d4deea",
    windowTint: "#eef7ff",
    floorTint: "#f6faff",
    counterTint: "#c4d1e0",
    cabinetColor: "#a9bacb",
    trimColor: cobalt,
    guideColor: cobalt,
  },

  mountRoomProps(ctx) {
    const { scene, southWall, models: m, loadGlbInto, captureJoint, setJointValue } = ctx;
    for (const side of [-1, 1]) {
      loadGlbInto(group(scene, side * 5.45, 1, 3.94), "tap.glb", 0.58, Math.PI);
      loadGlbInto(
        group(scene, side * 5.38, counterHeight, -3.61),
        "fume_hood.glb",
        1.44,
        -side * 0.26,
      );
    }
    loadGlbInto(group(scene, -5.02, counterHeight, -1.81), "balance.glb", 0.59, Math.PI / 2);
    loadGlbInto(group(scene, 4.87, counterHeight, -1.78), "rack.glb", 0.36, -Math.PI / 2);
    loadGlbInto(group(southWall, 2.58, 0, 4.77), "stool.glb", 0.61, 0.45);

    // The operator faces south. Tilt the cradle about its centre so the
    // pendant's display faces up and toward the delivery aisle.
    const consoleBase = group(scene, 2.46, counterHeight, 3.47);
    consoleBase.rotation.y = Math.PI + 0.24;
    m.contact(consoleBase, 0, 0, 0.72, 0.59);
    m.box(consoleBase, "#243445", 0, 0.023, 0, 0.44, 0.046, 0.36, 0.018);
    m.tube(consoleBase, m.steel, 0, 0.16, 0, 0.054, 0.24);
    m.ring(consoleBase, cobalt, 0, 0.075, 0, 0.055, 0.009);
    const cradle = group(consoleBase, 0, 0.29, 0);
    cradle.rotation.x = 0.56;
    m.box(cradle, "#263342", 0, -0.016, 0, 0.46, 0.032, 0.36, 0.013);
    loadGlbInto(cradle, "teach_pendant.glb", 0.145);

    const hotel = group(scene, 1.81, counterHeight, -3.72);
    loadGlbInto(hotel, "plate_hotel.glb", 0.92, -0.15, (root) => {
      const carrier = captureJoint(root, "transfer_carrier_link", [0, 0, -1], "prismatic");
      const lift = captureJoint(root, "gripper_arm_link", [0, 1, 0], "prismatic");
      const wrist = captureJoint(root, "rotary_gripper_link", [0, 1, 0], "revolute");
      ctx.registerUpdate((_world, _dt, t) => {
        const phase = (t / 5.4) % 1;
        const slide = smooth(phase, 0, 0.23) - smooth(phase, 0.62, 0.85);
        const turn = smooth(phase, 0.36, 0.51) - smooth(phase, 0.7, 0.92);
        const dip =
          smooth(phase, 0.23, 0.29) -
          smooth(phase, 0.3, 0.36) +
          smooth(phase, 0.51, 0.57) -
          smooth(phase, 0.61, 0.68);
        setJointValue(carrier, -0.15 * slide);
        setJointValue(lift, -0.032 * dip);
        setJointValue(wrist, -1.57 * turn);
      });
    });
  },

  buildProcessorStation(ctx, spec, base, anchor, pos, updateCommon) {
    const { models: m, captureJoint, setJointValue } = ctx;
    const id = spec.id;
    const hand = (node: T.Object3D) => ctx.registerHandTarget(id, node);
    const inlet = (node: T.Object3D) => ctx.registerInlet(id, node);
    type Animation = (
      st: StationState,
      dt: number,
      t: number,
      amount: number,
      preview: boolean,
    ) => void;
    let animate: Animation | undefined;
    const instrument = (
      file: string,
      height: number,
      yaw: number,
      setup: (root: T.Group) => Animation,
      mount = base,
    ) => {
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
        const led = indicator(ctx, cobalt);
        m.box(detector!.node, led, 0.266, 0.003, 0.005, 0.069, 0.014, 0.005, 0.002);
        hand(group(root, 0.109, 0.515, 0.214));
        inlet(group(tray!.node, 0.04, 0.026, 0.097));

        // Sight glass in the clear reservoir above the pump stack.
        const reservoir = group(root, -0.043, 0.911, 0.025);
        const fluid = m.fluid(reservoir, cobalt, () => 0.043);
        const skill = ctx.discipline.stationSkills.hplc;
        return (st, dt, _t, amount) => {
          // Leave the sampler accessible until the incoming stream clears it.
          const running = st.left > 0 && amount >= 0.96;
          const open = !running && !st.onFire;
          setJointValue(access, open ? 0.65 : 0, dt, open ? 10 : 5);
          setJointValue(tray, open ? 0.14 : 0, dt, open ? 5 : 12);
          setJointValue(oven, st.ready ? 0.18 : 0, dt, 5);
          setJointValue(detector, st.ready ? 0.13 : 0, dt, 6);
          const value = running && skill ? computeSkillValue(st, skill) : 0;
          const peak =
            skill?.kind === "window"
              ? 1 - smooth(Math.abs(value - (skill.low + skill.high) / 2), 0, 0.3)
              : 0;
          led.emissiveIntensity = running ? 0.65 + 2.2 * peak : st.ready ? 1.5 : 0.3;
          fluid.fill(0, 0.13 * amount);
          fluid.tint(cobalt, "#93c5fd", peak * 0.52, 0.2 + peak);
        };
      });
    } else if (spec.stationType === "nmr") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "dial");
      // Tuck the deep magnet housing inside the tray, clear of the rear dial.
      const mount = group(base, 0, 0, 0.037);
      mount.scale.z = 0.86;
      instrument(
        "nmr_benchtop.glb",
        0.86,
        0,
        (root) => {
          const plug = captureJoint(root, "plug_link", [0, 1, 0], "prismatic");
          const button = captureJoint(root, "button_link", [0, 0, -1], "prismatic");
          hand(button!.node);
          // The exported plug is just the cap. Keep its guide sleeve seated
          // in the magnet bore even at the full 26 mm ejection stroke.
          m.tube(plug!.node, m.steel, 0, -0.017, 0, 0.012, 0.035);
          const tube = group(plug!.node);
          m.tube(tube, m.lip, 0, 0.055, 0, 0.009, 0.11);
          m.ring(tube, m.lip, 0, 0.11, 0, 0.009, 0.0015);
          m.ring(tube, m.steel, 0, 0.095, 0, 0.009, 0.0016);
          const sample = m.fluid(tube, "#f59e0b", () => 0.0075);
          inlet(group(tube, 0, 0.11, 0));
          const ring = indicator(ctx, "#f59e0b");
          m.ring(root, ring, 0, 0.431, 0.069, 0.049, 0.004);
          const field = new T.PointLight("#f59e0b", 0, 0.54);
          field.position.set(0, 0.482, 0.069);
          root.add(field);
          const skill = ctx.discipline.stationSkills.nmr;
          const low = skill?.kind === "hold" ? skill.low : 0.44;
          const high = skill?.kind === "hold" ? skill.high : 0.82;
          return (st, dt, t, amount, preview) => {
            const shimming = st.left > 0 && amount >= 0.96;
            const insert = shimming || st.onFire;
            setJointValue(plug, insert ? 0 : 0.026, dt, 6);
            setJointValue(button, st.heat > 0 && shimming ? 0.001 : 0, dt, 20);
            tube.position.y = damp(tube.position.y, insert ? -0.1 : 0, 6, dt);
            ctx.tintMixtureFluid(sample, st, preview, "nmr_spectrum");
            sample.fill(0.003, 0.003 + 0.083 * amount);
            const overload = st.heat > high && shimming;
            const intensity = overload
              ? 1.5 + 0.65 * Math.sin(t * 27)
              : shimming
                ? 0.42 + 0.66 * smooth(st.heat, 0, low) + 0.24 * st.heat
                : st.ready
                  ? 0.82
                  : preview
                    ? 0.36
                    : 0.1;
            ring.emissive.set(overload ? "#fff1ba" : "#f59e0b");
            ring.emissiveIntensity = intensity * 1.8;
            field.color.copy(ring.emissive);
            field.intensity = 0.14 * intensity;
            if (shimming || st.ready)
              ctx.vfx.emitElectricArc(
                id,
                anchor.x,
                anchor.y + 0.65,
                anchor.z,
                dt,
                "#fbbf24",
                intensity,
              );
          };
        },
        mount,
      );
    } else if (spec.stationType === "ftir") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "keys");
      instrument("ftir_atr.glb", 0.72, 0, (root) => {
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
        let angle = 0,
          previousTaps = 0,
          boost = 0;
        return (st, dt, t, amount) => {
          const scanning = st.left > 0 && amount >= 0.96;
          if (st.taps > previousTaps) boost = 1;
          previousTaps = st.taps;
          boost *= Math.exp(-7 * dt);
          setJointValue(tower, scanning ? 0 : -1.1, dt, 10);
          const aligned = scanning && Math.abs(tower!.current) < 0.025;
          setJointValue(anvil, aligned ? -0.008 : 0, dt, 17);
          angle += scanning ? (3 + boost * 19) * dt : 0;
          setJointValue(knob, angle);
          sample.visible = amount > 0;
          sample.scale.y = Math.min(0.004 * amount, 0.0085 + anvil!.current);
          beam.visible = aligned;
          beam.scale.y = 0.0085 + anvil!.current;
          beam.position.y = beam.scale.y / 2;
          laser.emissiveIntensity = aligned ? 1.6 + 0.45 * Math.sin(t * 17) + boost : 0.15;
          if (aligned)
            ctx.vfx.emitElectricArc(id, anchor.x, anchor.y + 0.42, anchor.z, dt, "#f472b6", 0.5);
        };
      });
    } else if (spec.stationType === "gc_gantry") {
      // Bridge the raised spill-tray rim under the full-width rail cabinet.
      m.box(base, m.steel, 0, 0.051, 0, 0.59, 0.028, 1.075, 0.008);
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
          const portWorld = new T.Vector3();
          let phase = 0;
          return (st, dt, _t, amount, preview) => {
            const running = st.left > 0 && amount >= 0.96;
            const cycle = running || preview;
            phase = cycle ? (phase + dt / (preview ? 5.8 : 2.45)) % 1 : 0;
            const sweep = smooth(phase, 0.22, 0.52) - smooth(phase, 0.78, 1);
            const draw = smooth(phase, 0.02, 0.09) - smooth(phase, 0.14, 0.21);
            const inject = smooth(phase, 0.53, 0.61) - smooth(phase, 0.69, 0.77);
            ctx.tintMixtureFluid(sample, st, preview, "gc_report");
            sample.fill(0, 0.015 * amount);
            // The jaws start at (-314, 725, 49) mm. Only extend the needle
            // below the vial deck once the carriage is over the brass inlet.
            setJointValue(rail, lerp(-0.164, 0.156, sweep), dt, 22);
            setJointValue(cross, lerp(0.048, 0.116, sweep), dt, 22);
            setJointValue(grip, 0.025 * (draw + inject));
            needle.scale.y = 0.01 + 0.026 * draw + 0.217 * inject;
            needle.position.y = -0.018 - needle.scale.y / 2;
            setJointValue(oven, st.ready ? 0.29 : 0, dt, 6);
            setJointValue(door, st.ready ? 0.16 : 0, dt, 5);
            setJointValue(hood, st.ready ? 0.19 : 0, dt, 5);
            strip.emissive.set("#38bdf8").lerp(hot, smooth(st.heat, 0, 0.82));
            strip.emissiveIntensity = running ? 1.1 + st.heat : 0.42;
            glow.color.copy(strip.emissive);
            glow.intensity = running ? 0.055 + 0.12 * st.heat : st.ready ? 0.05 : 0;
            if (st.heat > 0.72)
              ctx.vfx.emitFurnaceHeat(id, anchor.x - 0.27, anchor.y + 0.45, anchor.z, dt, st.heat);
            if (inject > 0.5) {
              port.getWorldPosition(portWorld);
              ctx.vfx.emitElectricArc(id, portWorld.x, portWorld.y, portWorld.z, dt, "#38bdf8");
            }
          };
        },
        group(base, 0, 0.028, 0),
      );
    } else return false;

    ctx.registerUpdate((world, dt, t) => {
      const st = world.stations[id];
      if (!st) return;
      updateCommon(st, dt, t);
      animate?.(st, dt, t, ctx.computeCharge(world, st, spec), world.mode === "ready");
    });
    return true;
  },

  mountExtraChoreography(ctx) {
    const { models: m, captureJoint, setJointValue } = ctx;
    const pedestal = group(ctx.scene, -1.78, counterHeight, -3.89);
    const led = indicator(ctx, cobalt);
    m.contact(pedestal, 0, 0, 1.08, 0.96);
    m.box(pedestal, "#273342", 0, 0.028, 0, 0.72, 0.056, 0.66, 0.022);
    m.tube(pedestal, m.steel, 0, 0.129, 0, 0.262, 0.15, 0.219);
    m.tube(pedestal, "#17283b", 0, 0.212, 0, 0.236, 0.048);
    m.ring(pedestal, led, 0, 0.213, 0, 0.236, 0.009);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.tube(pedestal, m.steel, sx * 0.308, 0.059, sz * 0.28, 0.016, 0.01);

    // Preserve the flange origin instead of centering the extended arm.
    ctx.loadGlbInto(pedestal, "robot_arm.glb", null, 0, (root) => {
      root.scale.setScalar(1.92);
      root.position.y = 0.236 - 0.014 * root.scale.y;
      root.rotation.y = 1.6;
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

      // Project the west-to-east station order onto the turret's limited arc.
      const processors = ctx.level.stations
        .filter((s) => s.kind === "processor")
        .map((s) => ({
          id: s.id,
          yaw: (ctx.level.lab!.positions[s.id]![0] / 5.29) * 0.4 - 0.04,
          ready: false,
        }));
      let lastDelivery = 0,
        target = 0,
        elapsed = 2;
      ctx.registerUpdate((world, dt, t) => {
        elapsed += dt;
        for (const station of processors) {
          const ready = !!world.stations[station.id]?.ready;
          if (ready && !station.ready) {
            target = station.yaw;
            elapsed = 0;
          }
          station.ready = ready;
        }
        if (world.robotDeliverUntil > lastDelivery) {
          target = 0.09;
          elapsed = 0;
        }
        lastDelivery = world.robotDeliverUntil;
        const responding = elapsed < 1.35;
        const sweep = -0.04 - 0.4 * Math.cos(t * 0.73);
        const close = smooth(elapsed, 0.36, 0.56) - smooth(elapsed, 0.92, 1.13);
        const lift = responding
          ? 1 - smooth(elapsed, 0.08, 0.34) + smooth(elapsed, 0.56, 0.86)
          : 0.72 + 0.26 * Math.cos(t * 1.46);
        // Counter-rotate the wrist to keep the tool vertical through each lift.
        setJointValue(turret, responding ? target : sweep, dt, responding ? 10 : 3);
        setJointValue(upper, -0.025 * lift, dt, 12);
        setJointValue(fore, lerp(0.088546, -0.220622, lift), dt, 12);
        setJointValue(roll, lerp(0.038159, 0.316064, lift), dt, 12);
        setJointValue(pitch, lerp(-0.065702, 0.032408, lift), dt, 12);
        setJointValue(tool, responding ? -target : -sweep, dt, 7);
        setJointValue(front, 0.037 * close, dt, 24);
        setJointValue(rear, 0.037 * close, dt, 24);
        led.emissiveIntensity = responding ? 1.4 + close : 0.52 + 0.18 * Math.sin(t * 2);
      });
    });
  },
};
