import * as T from "three";
import type { StationState } from "../../engine/types.ts";
import { borosilicate, group } from "../labModels.ts";
import { counterHeight } from "../labRoom.ts";
import type { BayRenderPlugin } from "./types.ts";

const { damp, lerp, smoothstep } = T.MathUtils;

export const BIO_BAY_PLUGIN: BayRenderPlugin = {
  id: "bio",
  cameraClearance: { centrifuge: 2.26, pipettor: 2.08, imager: 2.09 },
  roomTheme: {
    sunColor: "#f2fffc",
    sunIntensity: 2.06,
    fillColor: "#cfeefa",
    fillIntensity: 0.62,
    hemiColor: "#ebfffb",
    groundColor: "#aec6c1",
    hemiIntensity: 0.53,
    bounceColor: "#d7fff5",
    bounceIntensity: 5.9,
    fogColor: "#d5e8e7",
    windowTint: "#ebfffa",
    wallColor: "#d9e9e6",
    floorTint: "#f3fffd",
    counterTint: "#e1fbfa",
    cabinetColor: "#c9dbd8",
    trimColor: "#10b981",
    guideColor: "#10b981",
  },

  mountRoomProps(ctx) {
    const { scene, loadGlbInto, captureJoint, setJointValue } = ctx;
    const bench = (x: number, z: number) => group(scene, x, counterHeight, z);
    for (const side of [-1, 1]) {
      loadGlbInto(group(scene, side * 5.45, 1, 3.94), "tap.glb", 0.58, Math.PI);
      const facing = (-side * Math.PI) / 2;
      loadGlbInto(bench(side * 4.91, -1.74), "rack.glb", 0.31, facing);
      loadGlbInto(bench(side * 4.91, -2.23), "pcr_plate.glb", 0.054, facing);
    }
    loadGlbInto(bench(-5.49, 1.92), "plant.glb", 0.84);
    loadGlbInto(group(ctx.southWall, 4.84, 0, 4.8), "stool.glb", 0.61, -0.36);

    loadGlbInto(bench(-5.39, -3.52), "biosafety_cabinet.glb", 1.62, 0.32, (root) => {
      const sash = captureJoint(root, "sash_lift_link", [0, 0.987688, -0.156434], "prismatic");
      if (!sash) return;
      const uv = new T.PointLight("#80eaff", 0, 0.72);
      sash.node.add(uv);
      uv.position.set(0, 0.23, -0.24);
      ctx.registerUpdate((_world, _dt, t) => {
        const breath = Math.sin(t * 1.24);
        setJointValue(sash, 0.135 + 0.009 * breath);
        uv.intensity = 0.095 + 0.014 * breath;
      });
    });
    loadGlbInto(bench(5.31, -3.7), "co2_incubator.glb", 1.08, -0.32, (root) => {
      // The outer insulated door stands open, leaving the sealed glass inner door visible.
      setJointValue(captureJoint(root, "outer_door_link", [0, 1, 0], "revolute"), 1.42);
      setJointValue(captureJoint(root, "glass_door_link", [0, 1, 0], "revolute"), 0);
      const status = new T.MeshStandardMaterial({ color: "#bef78f", emissive: "#65ef96" });
      ctx.registerDisposableMat(status);
      root.traverse((node) => {
        if (node instanceof T.Mesh && node.material.name === "Running indicator")
          node.material = status;
      });
      ctx.registerUpdate((_world, _dt, t) => {
        status.emissiveIntensity = 0.76 + 0.15 * Math.sin(t * 2.1);
      });
    });
  },

  buildProcessorStation(ctx, spec, base, anchor, pos, updateCommon) {
    const { models: m, captureJoint, setJointValue, vfx } = ctx;
    const id = spec.id;
    const { x, y, z } = anchor;
    type Animate = (
      st: StationState,
      dt: number,
      t: number,
      charge: number,
      preview: boolean,
    ) => void;
    const instrument = (
      file: string,
      height: number,
      rotation: number,
      setup: (root: T.Group) => Animate,
      mount = base,
    ) => {
      let animate: Animate | undefined;
      ctx.loadGlbInto(
        mount,
        file + ".glb",
        height,
        rotation,
        (root) => {
          animate = setup(root);
        },
        0.037,
      );
      ctx.registerUpdate((world, dt, t) => {
        const st = world.stations[id];
        if (!st) return;
        updateCommon(st, dt, t);
        animate?.(st, dt, t, ctx.computeCharge(world, st, spec), world.mode === "ready");
      });
    };
    const glow = (color: string) => {
      const finish = new T.MeshStandardMaterial({ color, emissive: color, roughness: 0.23 });
      ctx.registerDisposableMat(finish);
      return finish;
    };
    // Preserve the exported SLAS footprint. Scale the shared 96-well array to
    // 9 mm pitch, with the liquid meniscus just below the plate's sealing rim.
    const plate = (seat: T.Group, dye: T.Material) => {
      ctx.loadGlbInto(seat, "pcr_plate.glb", null);
      const wells = group(seat, 0, -0.007, 0);
      wells.scale.setScalar(0.009 / 0.031);
      m.wells(wells, dye);
    };

    if (spec.stationType === "centrifuge") {
      instrument("microcentrifuge", 0.6, Math.PI / 2, (root) => {
        const hood = captureJoint(root, "hood_link", [-1, 0, 0], "revolute");
        const rotor = captureJoint(root, "rotor_link", [0, 1, 0], "continuous")!;
        const cover = captureJoint(root, "cover_link", [0, 1, 0], "prismatic")!;
        const lock = captureJoint(root, "lock_link", [0, 1, 0], "revolute");
        const speed = captureJoint(root, "speed_link", [0, 0.390731, 0.920505], "continuous")!;
        const power = captureJoint(root, "power_link", [1, 0, 0], "revolute");
        ctx.registerHandTarget(id, group(speed.node, 0, 0.007, 0.017));
        ctx.registerInlet(id, group(rotor.node, 0, 0.116, 0));

        // Leave the red lock and gasket opaque, with a clear aerosol shield
        // so the paired tubes can be seen even from directly overhead.
        const shield = borosilicate("#8dcfd1", 0.18);
        ctx.registerDisposableMat(shield);
        cover.node.getObjectByName("mesh_cover_link")?.traverse((node) => {
          if (node instanceof T.Mesh && node.material.name === "Black hard anodizing") {
            node.material = shield;
            node.castShadow = false;
            node.renderOrder = 2;
          }
        });
        const sample = glow("#10b981");
        const tubes = group(rotor.node);
        for (let i = 0; i < 24; i++) {
          const socket = group(tubes);
          socket.rotation.y = (i * Math.PI) / 12;
          const tube = group(socket, 0, 0.048, 0.058);
          tube.rotation.x = -0.47;
          m.tube(tube, sample, 0, -0.009, 0, 0.003, 0.02, 0.006);
          m.ring(tube, m.steel, 0, 0, 0, 0.0061, 0.00055);
        }
        m.bake(tubes);
        let rpm = 0;
        return (st, dt, t, charge, preview) => {
          const running = st.left > 0 || (preview && t % 8 > 4);
          rpm = damp(rpm, running ? 1750 : 0, running ? 4.2 : 12, dt);
          const sealed = running || rpm > 90;
          setJointValue(hood, sealed ? 0 : 1.15, dt, 13);
          setJointValue(cover, sealed ? 0 : 0.036, dt, 18);
          setJointValue(lock, sealed ? 1.570796 : 0, dt, 15);
          setJointValue(rotor, rotor.current + (rpm * Math.PI * dt) / 30);
          setJointValue(speed, rpm * 0.0014);
          setJointValue(power, running ? 0.244 : 0, dt, 18);
          sample.emissiveIntensity = 0.4 + charge;
          if (running) vfx.emitCryoMist(id, x, y + 0.57, z, dt, 0.25);
        };
      });
    } else if (spec.stationType === "pipettor") {
      // Offset the two panels and the wide chassis in opposite directions
      // to keep the right-hand keys clear of the waste bin.
      ctx.buildAuxiliaryPanels(group(base, 0.11), spec, pos, "keys");
      instrument(
        "pipetting_robot",
        0.86,
        0,
        (root) => {
          const tower = captureJoint(root, "tower_link", [1, 0, 0], "prismatic");
          const arm = captureJoint(root, "arm_link", [0, 1, 0], "prismatic");
          const holder = captureJoint(root, "holder_link", [0, 0, -1], "prismatic")!;
          const gripper = captureJoint(root, "gripper_link", [0, 0, -1], "revolute");
          const power = captureJoint(root, "switch_link", [0, 1, 0], "revolute");
          const deck = root.getObjectByName("deck_link")!;
          ctx.registerHandTarget(id, group(root, 0, 0.058, 0.174));
          ctx.registerInlet(id, group(deck, 0, 0.03, 0));
          const dye = glow("#2dd4bf");
          for (const slot of [-1, 0, 1]) {
            const seat = group(deck, slot * 0.119, 0.008, 0);
            seat.rotation.y = Math.PI / 2;
            plate(seat, dye);
          }

          // The GLB supplies a bare clamp. Fit a four-channel head between
          // its adapters, with the tips 185 mm below the holder origin.
          const head = group(holder.node, 0.0527, 0, 0);
          m.box(head, "#e3eeec", 0, -0.058, 0, 0.026, 0.115, 0.041, 0.004);
          m.box(head, "#126964", 0, -0.112, 0, 0.027, 0.012, 0.042, 0.002);
          for (const lane of [-1.5, -0.5, 0.5, 1.5]) {
            m.tube(head, m.steel, 0, -0.132, lane * 0.009, 0.003, 0.028);
            m.tube(head, dye, 0, -0.1655, lane * 0.009, 0.0007, 0.039, 0.0036);
          }
          m.bake(head);
          // Ping-pong over the three deck centres and six adjacent well rows.
          const slot = (n: number) => 1 - Math.abs((n % 4) - 2);
          const row = (n: number) => 2 - Math.abs((n % 10) - 5);
          let cycle = 0;
          return (st, dt, _t, charge, preview) => {
            const running = st.left > 0 || preview;
            if (running) cycle += dt * (preview ? 0.78 : 1.35 + 0.35 * st.taps);
            const step = Math.floor(cycle);
            const phase = cycle - step;
            // Traverse only at full clearance, then descend, dispense and retract.
            const move = smoothstep(phase, 0, 0.4);
            const stroke = running
              ? smoothstep(phase, 0.4, 0.6) - smoothstep(phase, 0.76, 0.98)
              : 0;
            const travel = lerp(slot(step), slot(step + 1), move);
            const offset = lerp(row(step), row(step + 1), move);
            setJointValue(tower, 0.1655 + travel * 0.119);
            setJointValue(holder, 0.004 + offset * 0.009);
            setJointValue(arm, running ? 0.012 - stroke * 0.102 : 0, dt, 44);
            setJointValue(gripper, -0.16 * stroke, dt, 24);
            setJointValue(power, running ? -0.244 : 0, dt, 15);
            dye.emissiveIntensity = 0.2 + charge * 0.62 + stroke * 0.6;
            if (stroke > 0.7) vfx.emitBioFluorescence(id, x, y + 0.46, z, dt, "#2dd4bf", 0.55);
          };
        },
        group(base, -0.06),
      );
    } else if (spec.stationType === "qpcr") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "dial");
      instrument("qpcr_drawer", 0.88, 0, (root) => {
        const tray = captureJoint(root, "tray_link", [0, 0, 1], "prismatic")!;
        const dye = glow("#22d3ee");
        const seat = group(tray.node, 0, 0.0146, 0);
        seat.scale.y = 0.65;
        plate(seat, dye);
        ctx.registerInlet(id, group(tray.node, 0, 0.026, 0));
        ctx.registerHandTarget(id, group(root, 0.087, 0.322, 0.144));
        const optics = new T.PointLight("#06b6d4", 0, 0.66);
        tray.node.add(optics);
        optics.position.set(0, 0.055, 0.098);
        return (st, dt, t, charge, preview) => {
          const running = st.left > 0 || (preview && t % 9 < 3.5);
          setJointValue(tray, running ? 0 : 0.135, dt, 9);
          const cycle = 0.5 + 0.5 * Math.sin(t * 5.2);
          const signal = running
            ? 0.55 + cycle * 0.44 + st.heat * 0.32
            : st.ready || preview
              ? 0.86
              : 0;
          optics.color.set(st.heat > 0.82 ? "#ff6128" : "#06b6d4");
          optics.intensity = 0.018 + 0.11 * signal;
          dye.emissiveIntensity = 0.12 + charge * 0.55 + signal;
          if (signal) vfx.emitBioFluorescence(id, x, y + 0.5, z, dt, "#22d3ee", signal);
          if (st.heat > 0.65) vfx.emitSteam(id, x, y + 0.9, z, dt, st.heat);
        };
      });
    } else if (spec.stationType === "imager") {
      instrument("gel_doc", 0.94, -Math.PI / 2, (root) => {
        const door = captureJoint(root, "door_link", [0, -1, 0], "revolute")!;
        const drawer = captureJoint(root, "drawer_link", [0, 0, 1], "prismatic")!;
        const filter = captureJoint(root, "filter_link", [0, 1, 0], "revolute");
        const zoom = captureJoint(root, "zoom_link", [0, 1, 0], "revolute");
        ctx.registerHandTarget(id, group(root, 0.229, 0.453, 0.249));
        const gel = group(drawer.node, -0.015, 0.0632, -0.028);
        ctx.registerInlet(id, group(gel, 0, 0.009, 0));
        m.box(gel, m.solution("#0d9488"), 0, 0.003, 0, 0.15, 0.006, 0.185, 0.002);
        const stain = glow("#6effdc");
        const bands = group(gel);
        for (let lane = 0; lane < 8; lane++) {
          for (let i = 0; i < 9; i++) {
            if (lane && (lane * 5 + i * 3) % 7 > 2) continue;
            m.box(
              bands,
              stain,
              (lane - 3.5) * 0.018,
              0.0062,
              (i - 4) * 0.019,
              0.013,
              0.0004,
              0.003,
            );
          }
        }
        m.bake(bands);
        const excitation = new T.PointLight("#34d399", 0, 0.46);
        gel.add(excitation);
        excitation.position.y = 0.105;
        return (st, dt, t, charge, preview) => {
          const scanning = st.left > 0 || (preview && t % 9 > 5.5);
          // Retract before closing the door, and reverse the sequence for collection.
          setJointValue(door, scanning && drawer.current < 0.03 ? 0 : 1.35, dt, 10);
          setJointValue(drawer, !scanning && door.current > 1.1 ? 0.26 : 0, dt, 10);
          const sweep = Math.sin((t * Math.PI * 2) / 2.8);
          setJointValue(filter, scanning ? 0.7 * sweep : 0, dt, 9);
          setJointValue(zoom, scanning ? 0.84 + 0.64 * Math.cos(t * 4.4) : 0, dt, 8);
          const signal = scanning ? 0.77 + 0.22 * sweep : st.ready || preview ? 0.76 : 0;
          excitation.intensity = 0.009 + signal * 0.046;
          bands.visible = charge > 0;
          stain.emissiveIntensity = charge * (0.5 + signal);
          if (signal) vfx.emitBioFluorescence(id, x, y + 0.52, z, dt, "#34d399", signal);
        };
      });
    } else return false;
    return true;
  },
};
