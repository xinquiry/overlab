import { wallDetails, hepaTrunk, bioScreen } from "./bioDetails.ts";
import { liveTrace, suiteProps } from "./details.ts";
import * as T from "three";
import type { StationState } from "../../engine/types.ts";
import { borosilicate, group } from "../labModels.ts";
import { counterHeight, dockYaw } from "../labRoom.ts";
import type { BayRenderPlugin } from "./types.ts";

const { damp, lerp, smoothstep } = T.MathUtils;

export const BIO_BAY_PLUGIN: BayRenderPlugin = {
  id: "bio",
  mountWall: wallDetails,
  roomTheme: {
    sunColor: "#f1f8ff",
    sunIntensity: 1.8,
    fillColor: "#cde5ff",
    fillIntensity: 0.48,
    hemiColor: "#e9f5ff",
    groundColor: "#cedce2",
    hemiIntensity: 0.62,
    bounceColor: "#ecf6ff",
    bounceIntensity: 2.1,
    fogColor: "#dce6ed",
    wallColor: "#d3dee3",
    windowTint: "#f0f9ff",
    floorTint: "#f4fbff",
    counterTint: "#daeaf3",
    cabinetColor: "#d9e3e6",
    trimColor: "#687984",
    guideColor: "#139478",
  },

  mountRoomProps(ctx) {
    if (suiteProps(ctx)) return;
    const { scene, models: m, loadGlbInto, captureJoint, setJointValue } = ctx;
    const bench = (x: number, z: number) => group(scene, x, counterHeight, z);
    loadGlbInto(bench(-3.65, 3.67), "rack.glb", 0.18, Math.PI);
    loadGlbInto(bench(-3.65, 3.38), "pcr_plate.glb", 0.024, Math.PI);

    if (!ctx.level.stations.some((s) => /bsc|biosafety/.test(s.id))) {
      // Both corner units sit on the north run, with room for the incubator door to swing.
      ctx.addPropPickBox(
        "biosafety_cabinet",
        "biosafety_cabinet",
        "二级生物安全柜",
        -5.39,
        counterHeight,
        -3.65,
        1.2,
        1.62,
        0.94,
      );
      const cabinet = bench(-5.39, -3.65);
      hepaTrunk(ctx, cabinet);
      loadGlbInto(cabinet, "biosafety_cabinet.glb", 1.62, 0.32, (root) => {
        const sash = captureJoint(root, "sash_lift_link", [0, 0.987688, -0.156434], "prismatic");
        root.traverse((node) => {
          if (node instanceof T.Mesh && node.material.name === "Opal tube")
            node.material = m.light("#9cdeff");
        });
        const uv = new T.PointLight("#80caff", 0, 0.78);
        root.add(uv);
        uv.position.set(0, 1.25, 0.06);
        ctx.registerUpdate((_world, _dt, t) => {
          const breath = Math.sin(t * 1.24);
          setJointValue(sash, 0.135 + 0.009 * breath);
          uv.intensity = 0.095 + 0.014 * breath;
        });
      });
    }
    ctx.addPropPickBox(
      "co2_incubator",
      "co2_incubator",
      "CO₂ 细胞培养箱",
      5.31,
      counterHeight,
      -3.7,
      1.06,
      1.08,
      1.12,
    );
    loadGlbInto(bench(5.31, -3.7), "co2_incubator.glb", 1.08, -0.32, (root) => {
      // The outer insulated door stands open, leaving the sealed glass inner door visible.
      setJointValue(captureJoint(root, "outer_door_link", [0, 1, 0], "revolute"), 1.42);
      setJointValue(captureJoint(root, "glass_door_link", [0, 1, 0], "revolute"), 0);
      const status = new T.MeshStandardMaterial({ color: "#0a593e", emissive: "#34ffab" });
      ctx.registerDisposableMat(status);
      root.traverse((node) => {
        if (
          node instanceof T.Mesh &&
          ["Running indicator", "Green LED segments"].includes(node.material.name)
        )
          node.material = status;
      });
      ctx.registerUpdate((_world, _dt, t) => {
        status.emissiveIntensity = 2.1 + 0.38 * Math.sin(t * 2.1);
      });
    });
  },

  buildProcessorStation(ctx, spec, base, anchor, pos, updateCommon) {
    const { models: m, captureJoint, setJointValue, vfx } = ctx;
    const id = spec.id;
    const imp = ctx.getStationImpulse(spec.id);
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
    ) => {
      rotation = dockYaw(ctx.level, id, x, z, rotation);
      bioScreen(ctx, base, id, rotation);
      let animate: Animate | undefined;
      ctx.loadGlbInto(
        base,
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
      return wells.children[0] as T.Mesh;
    };

    if (spec.stationType === "centrifuge") {
      instrument("microcentrifuge", 0.42, Math.PI / 2, (root) => {
        const hood = captureJoint(root, "hood_link", [-1, 0, 0], "revolute")!;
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
        const sample = glow("#10ed91");
        const tubes = group(rotor.node);
        // A balanced pair lifts above the sockets once the aerosol shield clears.
        const pair = group(rotor.node);
        const counter = group(pair);
        for (let i = 0; i < 24; i++) {
          const socket = group(i === 12 ? counter : i === 0 ? pair : tubes);
          socket.rotation.y = (i * Math.PI) / 12;
          const tube = group(socket, 0, 0.048, 0.058);
          tube.rotation.x = -0.47;
          if (i % 12 === 0) {
            m.tube(tube, m.glass, 0, -0.009, 0, 0.003, 0.033, 0.0066);
            m.tube(tube, sample, 0, -0.006, 0, 0.003, 0.025, 0.006);
            m.tube(tube, i === 12 ? "#75cfff" : "#79ffbd", 0, 0.009, 0, 0.0072, 0.004);
          } else m.ring(tube, m.steel, 0, 0, 0, 0.0061, 0.00055);
        }
        m.bake(tubes);

        const led = glow("#10ed91");
        const chase = group(hood.node, 0, 0.033, 0.123);
        m.ring(chase, led, 0, 0, 0, 0.079, 0.0024);
        const cursor = group(chase);
        for (let i = 0; i < 7; i++) {
          const a = -i * 0.105;
          m.oval(
            cursor,
            m.light("#d4ffff"),
            0.079 * Math.sin(a),
            0.002,
            0.079 * Math.cos(a),
            0.005 - i * 0.0006,
          );
        }
        m.bake(cursor);
        const frost = new T.Color("#b5edff");
        const rest = root.position.clone();
        let rpm = 0;
        return (st, dt, t, charge, preview) => {
          // The simulation can start while the transfer is still in flight.
          const running =
            !st.needsBalance && ((st.left > 0 && charge >= 1) || (preview && t % 8 > 4));
          const spinning = running && hood.current < 0.04;
          rpm = damp(rpm, spinning ? 2650 : 0, spinning ? 6 : 17 + 22 * imp.assist, dt);
          const sealed = running || rpm > 45;
          setJointValue(
            hood,
            sealed ? 0 : st.needsBalance ? 0.72 : 1.26,
            dt,
            14 + imp.insert * 16 + imp.assist * 8,
          );
          setJointValue(cover, sealed ? 0 : 0.036, dt, 24);
          setJointValue(lock, sealed ? Math.PI / 2 : 0, dt, 21);
          setJointValue(rotor, rotor.current + (rpm * Math.PI * dt) / 30);
          setJointValue(speed, rpm * 0.0014);
          setJointValue(power, running ? 0.244 : 0, dt, 18);
          const spin = rpm / 2650;
          root.position.copy(rest);
          root.position.x += 0.0024 * spin * Math.sin(139 * t);
          root.position.z += 0.0018 * spin * Math.cos(106 * t);
          cursor.visible = sealed;
          cursor.rotation.y += dt * (3 + 14 * spin);
          led.emissive.set(st.needsBalance ? "#ff970c" : "#10ed91").lerp(frost, imp.insert);
          led.color.copy(led.emissive);
          led.emissiveIntensity = st.needsBalance
            ? 2.4 + 1.8 * Math.sin(8 * t)
            : 0.15 + 1.5 * spin + 3 * (imp.insert + imp.assist);
          pair.visible = charge > 0 || running || st.needsBalance || st.ready;
          counter.visible = !st.needsBalance;
          pair.position.y = st.ready ? cover.current * 0.57 : 0;
          sample.emissiveIntensity = st.ready ? 3.2 + imp.assist * 2 : 0.6 + charge;
          if (spinning) vfx.emitCryoMist(id, x, y + 0.41, z, dt, 0.25);
        };
      });
    } else if (spec.stationType === "pipettor") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "keys");
      instrument("pipetting_robot", 0.68, Math.PI / 2, (root) => {
        const tower = captureJoint(root, "tower_link", [1, 0, 0], "prismatic");
        const arm = captureJoint(root, "arm_link", [0, 1, 0], "prismatic");
        const holder = captureJoint(root, "holder_link", [0, 0, -1], "prismatic")!;
        const gripper = captureJoint(root, "gripper_link", [0, 0, -1], "revolute");
        const power = captureJoint(root, "switch_link", [0, 1, 0], "revolute");
        const deck = root.getObjectByName("deck_link")!;
        ctx.registerHandTarget(id, group(root, 0, 0.058, 0.174));
        ctx.registerInlet(id, group(deck, 0, 0.03, 0));
        const dye = glow("#16cfba");
        const deckPlates = group(deck, 0, 0.008, 0);
        const plates = [-1, 0, 1].map((slot) => {
          const seat = group(deckPlates, slot * 0.119);
          seat.rotation.y = Math.PI / 2;
          const liquid = plate(seat, dye);
          // LabModels bakes the wells in eight contiguous rows. Keep draw ranges
          // local so filling this plate can't clip the qPCR or handheld plates.
          const geometry = liquid.geometry.clone();
          ctx.registerDisposableGeo(geometry);
          liquid.geometry = geometry;
          geometry.setDrawRange(0, 0);
          const rowSize = (geometry.index?.count ?? geometry.getAttribute("position").count) / 8;
          return (rows: number) => geometry.setDrawRange(0, rows * rowSize);
        });
        const latch = glow("#22d3ee");
        m.box(deck, latch, 0, 0.01, 0.097, 0.35, 0.006, 0.003);
        // The GLB supplies a bare clamp. Fit a four-channel head between
        // its adapters, with the tips 185 mm below the holder origin.
        const head = group(holder.node, 0.0527, 0, 0);
        m.box(head, "#e3eeec", 0, -0.058, 0, 0.026, 0.115, 0.041, 0.004);
        m.box(head, "#126964", 0, -0.112, 0, 0.027, 0.012, 0.042, 0.002);
        const drops = new T.Group();
        const droplet = glow("#59efff");
        for (const lane of [-1.5, -0.5, 0.5, 1.5]) {
          m.oval(drops, droplet, 0, 0, lane * 0.009, 0.0036, 0.006);
          m.tube(head, m.steel, 0, -0.132, lane * 0.009, 0.003, 0.028);
          m.tube(head, dye, 0, -0.1655, lane * 0.009, 0.0007, 0.039, 0.0036);
        }
        m.bake(head);
        head.add(drops);
        m.bake(drops);
        const tip = new T.Vector3();
        // Travel between the three slots at full height. Each plunge addresses
        // four wells along the long axis and advances across the short axis.
        // The centre plate receives twice as many passes as the outer pair.
        // Each waypoint specifies the slot, last filled row and channel offset.
        const passes = [
          [0, 2, -4],
          [1, 4, 4],
          [0, 4, 0],
          [-1, 4, -4],
          [0, 6, 4],
          [1, 8, 0],
          [0, 8, -4],
          [-1, 8, 4],
        ] as const;
        let cycle = 0;
        return (st, dt, _t, charge, preview) => {
          const running = (st.left > 0 && charge >= 1) || preview;
          if (running) cycle += dt * (preview ? 1.45 : 2.15 + 0.33 * st.taps + 2.4 * imp.assist);
          else cycle = 0;
          if (preview && cycle >= passes.length) {
            cycle %= passes.length;
            for (const fill of plates) fill(0);
          }
          const step = Math.floor(cycle);
          const phase = cycle - step;
          const move = smoothstep(phase, 0, 0.4);
          const stroke = smoothstep(phase, 0.4, 0.59) - smoothstep(phase, 0.77, 0.98);
          const [slot, rows, column] = passes[step % passes.length]!;
          const [lastSlot, lastRows, lastColumn] =
            passes[(step + passes.length - 1) % passes.length]!;
          const travel = lerp(lastSlot, slot, move);
          const offset = lerp(lastRows, rows, move) - 4.5;
          const reach = lerp(lastColumn, column, move);
          const park = st.ready ? 12 + 14 * imp.assist : 16;
          setJointValue(
            tower,
            running ? 0.161 + travel * 0.119 + offset * 0.009 : 0,
            dt,
            running ? 70 : park,
          );
          setJointValue(holder, running ? 0.004 + reach * 0.009 : 0, dt, running ? 70 : park);
          setJointValue(arm, 0.015 - stroke * 0.084, dt, 70);
          setJointValue(gripper, -0.16 * stroke, dt, 32);
          setJointValue(power, running ? -0.244 : 0, dt, 15);
          deckPlates.position.y = 0.008 + 0.016 * imp.insert ** 4;
          latch.emissiveIntensity = 0.12 + 3.5 * imp.insert + 2 * imp.assist;
          drops.visible = phase > 0.56 && phase < 0.79;
          drops.position.y = -0.185 - 0.018 * smoothstep(phase, 0.56, 0.77);
          droplet.emissiveIntensity = 2.5 + 3 * imp.assist;
          if (!running) {
            for (const fill of plates) fill(st.ready ? 8 : 0);
          } else if (phase >= 0.69 && step < passes.length) plates[slot + 1]!(rows);
          dye.emissiveIntensity = (st.ready ? 2.6 : 0.22 + charge + 0.8 * stroke) + 2 * imp.assist;
          if (drops.visible) {
            drops.getWorldPosition(tip);
            vfx.emitBioFluorescence(id, tip.x, tip.y, tip.z, dt, "#2dd4bf", 1 + imp.assist);
          }
        };
      });
    } else if (spec.stationType === "qpcr") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "dial");
      instrument("qpcr_drawer", 0.64, -Math.PI / 2, (root) => {
        const tray = captureJoint(root, "tray_link", [0, 0, 1], "prismatic")!;
        const dye = glow("#22d3ee");
        const seat = group(tray.node, 0, 0.0146, 0);
        seat.scale.y = 0.65;
        plate(seat, dye);
        ctx.registerInlet(id, group(tray.node, 0, 0.026, 0));
        ctx.registerHandTarget(id, group(root, 0.087, 0.322, 0.144));

        const opticalPanel = glow("#093344");
        root.traverse((node) => {
          if (node instanceof T.Mesh && node.material.name === "Optical blue")
            node.material = opticalPanel;
        });
        // Follow the slope of the optical fascia and leave the LCD legends visible.
        const fascia = group(root, 0, 0.331, 0.14);
        fascia.rotation.x = -0.129;
        const read = liveTrace(m, fascia, "qpcr", 0.24, 0.126);
        const line = glow("#22d3ee");
        const sweep = m.box(fascia, line, 0, 0, 0, 0.006, 0.122, 0.001);
        const optics = new T.PointLight("#06b6d4", 0, 0.82);
        fascia.add(optics);
        const thermal = [new T.Color("#ff4939"), new T.Color("#08d7ff"), new T.Color("#10ef92")];
        let cycle = 0;
        let seatedTime = 0;
        return (st, dt, t, charge, preview) => {
          read(st, preview, t);
          // A liquid pour reaches full charge just before its insertion impulse.
          // Give the plate time to settle without reversing the drawer on that pulse.
          seatedTime = st.left > 0 && charge >= 1 ? seatedTime + dt : 0;
          const running = seatedTime >= 0.12 || (preview && t % 9 < 3.5);
          seat.visible = charge > 0;
          seat.position.y =
            0.0146 + 0.032 * imp.insert ** 5 * (1 - smoothstep(seatedTime, 0.08, 0.17));
          setJointValue(tray, running ? 0 : 0.152, dt, running ? 13 : 10);
          // Integrate the clock so changing hold pressure never jumps between
          // denaturation (95°C), annealing (58°C) and extension (72°C).
          if (running) cycle = (cycle + dt * (1.9 + 3.6 * st.heat)) % 3;
          else cycle = 0;
          const stage = Math.floor(cycle);
          const phase = cycle - stage;
          const hot = running && st.heat > 0.82;
          if (!running) optics.color.set("#22d3ee");
          else if (hot) optics.color.set("#ff5015");
          else
            optics.color
              .copy(thermal[stage]!)
              .lerp(thermal[(stage + 1) % 3]!, smoothstep(phase, 0.64, 1));
          const pulse = hot ? 0.45 * Math.sin(25 * t) : 0.18 * Math.sin(Math.PI * phase);
          const signal = running ? 0.8 + st.heat + pulse : st.ready || preview ? 0.85 : 0;
          const flash = imp.insert + imp.assist + imp.quench;
          sweep.visible = running;
          sweep.position.x = 0.116 * (2 * phase - 1);
          line.emissive.copy(optics.color);
          line.emissiveIntensity = 2.5 + signal;
          opticalPanel.emissive.copy(optics.color);
          opticalPanel.emissiveIntensity = 0.08 + signal * 0.86 + flash;
          optics.position.set(
            running ? sweep.position.x : 0,
            running ? 0 : -0.065,
            running ? 0.058 : 0.13,
          );
          optics.intensity = 0.028 * signal + 0.065 * flash;
          dye.emissiveIntensity = 0.4 + charge + 1.4 * signal + 2 * flash;
          if (signal)
            vfx.emitBioFluorescence(
              id,
              x - 0.25,
              y + 0.44,
              z,
              dt,
              hot ? "#ff7022" : "#22d3ee",
              signal + imp.assist,
            );
          if (running && st.heat > 0.65) vfx.emitSteam(id, x, y + 0.68, z, dt, st.heat);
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
        const ladder = glow("#36bbff");
        const bands = group(gel);
        for (let lane = 0; lane < 8; lane++) {
          for (let i = 0; i < 9; i++) {
            if (lane && (lane * 5 + i * 3) % 7 > 2) continue;
            m.box(
              bands,
              lane % 3 === 0 ? ladder : stain,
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
        // The exported door is opaque. Mirror the cassette and its scan line
        // on a recessed monitor attached to the door's moving front face.
        const viewport = group(door.node, 0.193, -0.014, 0.045);
        m.box(viewport, "#19292e", 0, 0, -0.009, 0.211, 0.21, 0.02, 0.009);
        m.box(viewport, "#02121e", 0, 0, 0.002, 0.192, 0.191, 0.004, 0.002);
        const image = bands.clone();
        image.scale.set(1.15, 1, 1.06);
        viewport.add(image);
        image.rotation.x = Math.PI / 2;
        const beam = new T.MeshBasicMaterial({
          color: "#36ffc1",
          transparent: true,
          blending: T.AdditiveBlending,
          depthWrite: false,
        });
        ctx.registerDisposableMat(beam);
        const scan = group(gel);
        m.box(scan, beam, 0, 0.009, 0, 0.174, 0.001, 0.024);
        m.box(scan, m.light("#a0ffec"), 0, 0.01, 0, 0.174, 0.001, 0.004);
        const trace = scan.clone();
        trace.rotation.x = Math.PI / 2;
        viewport.add(trace);
        const excitation = new T.PointLight("#34d399", 0, 0.53);
        root.add(excitation);
        let sweep = 0;
        return (st, dt, t, charge, preview) => {
          const scanning = (st.left > 0 && charge >= 1) || (preview && t % 9 > 5.5);
          // Retract before closing the door, and reverse the sequence for collection.
          setJointValue(
            door,
            scanning && drawer.current < 0.025 ? 0 : 1.59,
            dt,
            13 + 7 * imp.assist,
          );
          setJointValue(
            drawer,
            !scanning && door.current > 1.3 ? 0.36 : 0,
            dt,
            12 + 5 * imp.insert,
          );
          // Cross the centre with the focus QTE and freeze the last exposure on lock.
          const elapsed = preview ? t : st.duration - st.left;
          if (scanning) sweep = -Math.cos((elapsed * Math.PI * 2) / 2.8);
          setJointValue(filter, scanning ? 0.8 * sweep : 0, dt, 9);
          setJointValue(zoom, scanning ? 0.84 + 0.64 * Math.cos(elapsed * 4.4) : 0, dt, 8);
          const signal = scanning ? 0.84 + 0.16 * sweep : st.ready || preview ? 1 : 0;
          gel.visible = charge > 0;
          bands.visible = image.visible = signal > 0 && !st.charred;
          scan.visible = trace.visible = scanning || imp.assist > 0;
          scan.position.z = 0.078 * sweep;
          trace.position.y = -scan.position.z;
          beam.opacity = 0.34 + 0.13 * sweep + 0.46 * imp.assist;
          const pulse = 2.6 * imp.assist + imp.insert;
          stain.emissiveIntensity = ladder.emissiveIntensity = 1.6 * signal + pulse;
          excitation.position.set(
            0,
            scanning ? 0.4 + trace.position.y : 0.32,
            scanning ? 0.38 : drawer.current,
          );
          excitation.intensity = 0.026 * signal + 0.024 * pulse;
          if (signal)
            vfx.emitBioFluorescence(id, x - 0.36, y + 0.45, z, dt, "#34d399", signal + pulse);
        };
      });
    } else return false;
    return true;
  },
};
