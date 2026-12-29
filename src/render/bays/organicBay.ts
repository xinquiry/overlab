import { suiteProps } from "./details.ts";
import * as T from "three";
import { instrumentReadout, exhaust, wallDetails } from "./organicDetails.ts";
import { group, liquids } from "../labModels.ts";
import { counterHeight, dockYaw } from "../labRoom.ts";
import type { StationState } from "../../engine/types.ts";
import type { BayRenderContext, BayRenderPlugin } from "./types.ts";

const smooth = T.MathUtils.smoothstep;
const mix = T.MathUtils.lerp;
type Impulse = ReturnType<BayRenderContext["getStationImpulse"]>;

export const ORGANIC_BAY_PLUGIN: BayRenderPlugin = {
  id: "organic",
  mountWall: wallDetails,
  roomTheme: {
    sunColor: "#ffdbab",
    sunIntensity: 4.25,
    fillColor: "#d6e6f7",
    fillIntensity: 0.28,
    hemiColor: "#f2f6fb",
    groundColor: "#b6afa4",
    hemiIntensity: 0.32,
    bounceColor: "#f3faff",
    bounceIntensity: 1.8,
    fogColor: "#d4dde4",
    windowTint: "#ffffff",
    wallColor: "#d0d4d4",
    floorTint: "#ffffff",
    counterTint: "#ffffff",
    cabinetColor: "#adbcc0",
    trimColor: "#262b32",
    guideColor: "#1b8a7a",
  },
  mountRoomProps(ctx) {
    if (suiteProps(ctx)) return;
    const { scene: room, southWall: south, loadGlbInto } = ctx;
    loadGlbInto(group(room, 5.82, counterHeight, -2.21), "rack.glb", 0.18, -Math.PI / 2);
    const bx = -1.7,
      bz = -3.65;
    loadGlbInto(group(room, bx, counterHeight, bz), "balance.glb", 0.35, 0.2);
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
    loadGlbInto(group(south, 5.48, 0, 4.83), "refrigerator.glb", 2.05, Math.PI);
    ctx.addPropPickBox(
      "refrigerator",
      "refrigerator",
      "实验室冷藏柜",
      5.48,
      0,
      4.83,
      1.04,
      2.05,
      0.8,
    );

    if (!ctx.level.stations.some((s) => s.id.includes("fume_hood"))) {
      const hoodSlot = group(room, -5.42, counterHeight, -3.64);
      exhaust(ctx, hoodSlot);
      loadGlbInto(hoodSlot, "fume_hood.glb", 1.42, 0.18);
      ctx.addPropPickBox(
        "fume_hood",
        "fume_hood",
        "通风橱",
        -5.42,
        counterHeight,
        -3.64,
        1.4,
        1.42,
        1.25,
      );
    }
    // Architectural lab potted plant
    const plant = group(room, -5.89, counterHeight, 2.13);
    loadGlbInto(plant, "plant.glb", 0.87);
  },

  buildProcessorStation(ctx, spec, base, _anchor, [x, z], updateCommon) {
    if (!["rotavap", "photoreactor", "stirrer", "extractor"].includes(spec.stationType ?? ""))
      return false;
    const { models: m, captureJoint, setJointValue, tintMixtureFluid: react } = ctx;
    const station = spec.id;
    const worldPoint = new T.Vector3();
    // These fades are local to the instrument. Never animate a shared GLB finish.
    const glow = (color: string) => {
      const material = new T.MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      ctx.registerDisposableMat(material);
      return material;
    };
    const ripple = (parent: T.Object3D, color: string) => {
      const material = glow(color);
      const wave = m.ring(parent, material, 0, 0, 0, 1, 0.065);
      return (pulse: number, height: number, radius: number) => {
        wave.visible = pulse > 0 && radius > 0;
        wave.position.y = height;
        wave.scale.setScalar(radius * (0.95 - 0.74 * pulse ** 2));
        material.opacity = Math.min(1, pulse * 2);
      };
    };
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
      ) => (
        st: StationState,
        dt: number,
        t: number,
        amount: number,
        preview: boolean,
        impulse: Impulse,
      ) => void,
      y = 0.036,
    ) => {
      let animate: ReturnType<typeof setup> | undefined;
      rotation = dockYaw(ctx.level, station, x, z, rotation);
      const show = instrumentReadout(m, base, file, rotation);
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
        const amount = ctx.computeCharge(w, st, spec);
        show(st, t, w.mode === "ready", amount);
        animate?.(st, dt, t, amount, w.mode === "ready", ctx.getStationImpulse(station));
      });
    };
    if (spec.stationType === "rotavap") {
      instrument("rotavap", 0.94, 0, (root) => {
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
        const surge = ripple(film.mesh, "#bcfff6");
        // Nucleation starts on the wet wall, leaving the centre clear for the quartz.
        const frost = glow("#c5f6ff");
        const facet = new T.OctahedronGeometry(1);
        ctx.registerDisposableGeo(facet);
        const crust = Array.from({ length: 10 }, (_, i) => {
          const a = i * 2.4;
          const shard = m.mesh(
            bulb,
            facet,
            frost,
            0.035 * Math.cos(a),
            -0.031,
            0.035 * Math.sin(a),
          );
          shard.rotation.set(-0.32 * Math.sin(a), a, 0.32 * Math.cos(a));
          return shard;
        });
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
          rpm = 0,
          lifted = false;
        return (st, dt, t, amount, preview, { insert, assist }) => {
          const busy = st.left > 0;
          rpm = T.MathUtils.damp(
            rpm,
            busy ? 5 + st.heat * 16 + insert * 6 : preview ? 2.4 : 0,
            6,
            dt,
          );
          angle += rpm * dt;
          const pct = st.ready ? 1 : busy ? 1 - st.left / st.duration : preview ? 0.22 : 0;
          setJointValue(spindle, angle);
          // A successful vacuum release sets ready immediately. Keep the flask up
          // until collection, while an unattended batch stays in the bath.
          const release = st.ready && assist > 0 && !lifted;
          lifted = st.ready && (lifted || assist > 0);
          const immersion = busy ? smooth(amount, 0.4, 1) : st.ready && !st.onFire ? 1 : 0;
          setJointValue(
            lift,
            lifted ? 0.114 + 0.009 * assist : mix(0.067, 0.024, immersion),
            dt,
            lifted ? 19 : 5,
          );
          setJointValue(dial, busy ? 0.76 + st.heat * 1.75 : 0, dt, 9);
          film.mesh.rotation.set(
            (0.012 * rpm + insert * 0.38) * Math.cos(angle),
            0,
            0.023 * rpm + (0.085 * Math.min(1, rpm) + insert * 0.32) * Math.sin(angle),
          );
          const feedColor = liquids[st.input[0] ?? "extract"]!;
          const crystal = liquids[st.out || "crystal"]!;
          const growth = smooth(pct, 0.52, 1);
          const top = -0.054 + 0.077 * amount * (1 - 0.94 * pct);
          film.tint(feedColor, crystal, growth ** 2, preview ? 0.52 : 0.16);
          film.fill(-0.054, top, 0.011 * insert);
          surge(insert, top - 0.011 * insert ** 4, Math.sqrt(0.055 ** 2 - top ** 2));
          precipitate.visible = growth > 0;
          precipitate.scale.setScalar(0.2 * growth * (1 + 0.14 * Math.sin(assist * Math.PI)));
          frost.opacity = 0.68 + 0.32 * assist;
          crust.forEach((shard, i) => {
            const size = smooth(pct, 0.46 + 0.045 * i, 0.85 + 0.015 * i);
            shard.visible = size > 0;
            shard.scale
              .set(0.008, 0.013 + 0.004 * (i % 3) + 0.006 * assist, 0.007)
              .multiplyScalar(size);
          });
          // Condensed solvent in the receiving flask is clear colorless distillate,
          // while solute concentrates and crystallizes inside the evaporating bulb.
          distillate.tint("#dceaf0", "#eef6fa", 0.5, 0.04);
          distillate.fill(-0.068, -0.068 + 0.059 * pct);
          for (const [i, bead] of beads.entries()) {
            bead.visible = busy || preview;
            bead.position.y = 0.65 - 0.237 * ((t * (0.18 + 0.032 * (i % 4)) + i * 0.381) % 1) ** 2;
          }
          if (busy || preview || assist > 0) {
            const p = bath.getWorldPosition(worldPoint);
            ctx.vfx.emitSteam(
              station,
              p.x,
              p.y,
              p.z,
              dt,
              busy ? 1.1 + 1.7 * st.heat : preview ? 0.18 : 2.8 * assist,
            );
            if (release) ctx.vfx.emitSteam(station, p.x, p.y, p.z, 0.32, 2.4);
            if (lifted && assist > 0) {
              // Follow the rising quartz with cool glints from the arc pool.
              precipitate.getWorldPosition(p);
              ctx.vfx.emitElectricArc(station, p.x, p.y, p.z, dt, "#adf2ff", 1.5 * assist);
            }
          }
        };
      });
    } else if (spec.stationType === "photoreactor") {
      const light = new T.PointLight("#7360e8", 0, 0.78, 2);
      const lamp = new T.MeshStandardMaterial({
        color: "#212536",
        emissive: "#5858da",
        emissiveIntensity: 0,
      });
      ctx.registerDisposableMat(lamp);
      instrument("photoreactor", 0.64, 0, (root) => {
        const head = captureJoint(root, "crosshead_link", [0, 1, 0], "prismatic");
        const keys = ["left", "right", "outlet"].map((key) =>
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
        const wave = ripple(vial, "#e4dfff");
        const core = glow("#7651ff");
        const photoglow = m.oval(vial, core, 0, 0.038, 0, 0.024, 0.03, 0.024);
        // A single open shell carries twelve shafts of light. Fade both ends
        // and the spaces between emitters to keep the vial readable through it.
        const uv = glow("#7850ff");
        uv.color.multiplyScalar(3.7);
        uv.side = T.DoubleSide;
        uv.forceSinglePass = true;
        uv.vertexColors = true;
        const beams = new T.CylinderGeometry(0.048, 0.081, 1, 96, 8, true);
        const coords = beams.getAttribute("uv");
        const colors = [];
        for (let i = 0; i < coords.count; i++) {
          const beam = Math.cos(coords.getX(i) * Math.PI * 12) ** 8;
          const fade = Math.sin(coords.getY(i) * Math.PI);
          colors.push(1, 0.6 + beam, 1, fade * (0.22 + 0.78 * beam));
        }
        beams.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
        const curtain = m.surface(root, uv, beams);
        m.ring(root, lamp, 0, 0.355, 0, 0.081, 0.006);
        m.tube(root, lamp, 0, 0.299, 0, 0.087, 0.003);
        vial.add(light);
        light.position.set(0, 0.047, 0);
        return (st, dt, t, amount, preview, { insert, assist }) => {
          const busy = st.left > 0;
          const beat = 0.5 + 0.5 * Math.sin(t * (busy ? 8 : 3));
          const flash = assist ** 2;
          control(keys[T.MathUtils.clamp(st.taps - 1, 0, 2)]?.node);
          setJointValue(head, busy ? -0.009 : st.ready ? 0.039 : 0.014, dt, 6);
          react(solution, st, preview, "photoglow");
          const top = 0.004 + amount * 0.062;
          solution.fill(0.004, top, 0.007 * insert);
          wave(Math.max(insert, assist), top, 0.028);
          keys.forEach((key, i) =>
            setJointValue(
              key,
              ((busy || st.ready) && i < st.taps) || (preview && i === 0)
                ? 0.22 + (i === st.taps - 1 ? 0.21 * flash : 0)
                : -0.17 + (i === 0 ? 0.33 * insert : 0),
              dt,
              32,
            ),
          );
          const power =
            (busy ? 0.55 + 0.24 * beat : st.ready ? 0.24 + 0.12 * beat : preview ? 0.24 : 0) +
            0.4 * insert +
            flash;
          curtain.visible = power > 0;
          curtain.scale.y = 0.13 + head!.current;
          curtain.position.y = 0.3 + curtain.scale.y / 2;
          curtain.rotation.y = t * 0.31 + assist * 0.52;
          uv.opacity = Math.min(1, power);
          photoglow.visible = st.ready || assist > 0;
          core.opacity = Math.min(1, 0.35 + beat * 0.45 + flash);
          light.intensity = 0.85 * power;
          lamp.emissiveIntensity = 8 * power;
          if (assist > 0) {
            const p = light.getWorldPosition(worldPoint);
            ctx.vfx.emitElectricArc(station, p.x, p.y, p.z, dt, "#a78bfa", 2.4 * assist);
          }
        };
      });
    } else if (spec.stationType === "stirrer") {
      instrument("stirrer", 0.72, -Math.PI / 2, (root) => {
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
        liquid.mesh.material.opacity = 0.66;
        const stirBar = m.box(beaker, m.light("#fbfcff"), 0, 0.011, 0, 0.052, 0.011, 0.012, 0.005);
        const splash = ripple(beaker, "#ffefad");
        const heater = glow("#ffad42");
        const hot = new T.Color("#ff381b");
        const well = m.ring(beaker, heater, 0, 0, 0, 0.056, 0.004);
        const gold = glow("#ffd653");
        const spiral = new T.CatmullRomCurve3(
          Array.from({ length: 48 }, (_, i) => {
            const u = i / 47,
              a = 11 * u,
              r = 0.045 - u * 0.039;
            return new T.Vector3(r * Math.sin(a), -0.048 * u ** 2, r * Math.cos(a));
          }),
        );
        const vortex = m.surface(beaker, gold, new T.TubeGeometry(spiral, 64, 0.0018, 6));
        const orbit = group(beaker);
        const bubbles = Array.from({ length: 11 }, (_, i) =>
          m.oval(orbit, m.glass, 0.039 * Math.sin(i * 2.4), 0, 0.039 * Math.cos(i * 2.4), 0.0015),
        );
        let speed = 0;
        return (st, dt, t, amount, preview, { insert, assist }) => {
          const busy = st.left > 0;
          const kick = 29 * assist ** 2 + 12 * insert;
          speed = T.MathUtils.damp(speed, busy ? 11 + st.taps * 4 : preview ? 5 : 0, 5, dt);
          const spin = speed + kick;
          stirBar.rotation.y += dt * spin;
          orbit.rotation.y += dt * spin * 0.4;
          orbit.visible = spin > 0.5 && amount > 0;
          const h = amount * 0.078;
          const depth = Math.min(0.75, spin * 0.032) * h;
          react(liquid, st, preview, "ester");
          liquid.fill(0.005, 0.005 + h, depth);
          splash(insert, 0.005 + h + 0.006 * insert * Math.sin(13 * insert), 0.048);
          vortex.visible = orbit.visible;
          vortex.rotation.y += dt * spin * 0.61;
          vortex.position.y = 0.004 + h;
          vortex.scale.y = depth / 0.048;
          gold.opacity = Math.min(1, spin * 0.05);
          bubbles.forEach((b, i) => (b.position.y = 0.006 + h * ((t * 0.88 + i * 0.618) % 1)));
          const engaged = busy || assist > 0;
          setJointValue(dials[0], engaged ? 1.15 + 0.86 * assist : 0, dt, 18);
          setJointValue(dials[1], engaged ? 0.58 + st.taps * 0.38 + 1.35 * assist : 0, dt, 24);
          // Only volatile recipes accumulate burn time in the simulation.
          const warning =
            st.ready && ctx.level.burnoutSeconds > 0 ? st.burnTimer / ctx.level.burnoutSeconds : 0;
          const pulse = warning * (0.65 + 0.35 * Math.sin(t * 9));
          well.visible = amount > 0 && !preview;
          heater.color.set("#ffad42").lerp(hot, pulse);
          heater.opacity = Math.min(
            1,
            0.25 * amount + 0.18 * Number(busy) + 0.55 * insert + 0.37 * assist + 0.7 * pulse,
          );
          if (engaged) {
            const p = beaker.localToWorld(worldPoint.set(0, 0.098, 0));
            ctx.vfx.emitSteam(station, p.x, p.y, p.z, dt, 0.68 + 1.65 * assist);
          }
        };
      });
    } else if (spec.stationType === "extractor") {
      // Raise both rails above the collection beaker, leaving a clear drip gap.
      const height = 0.6;
      const scale = height / 0.3112; // Measured rail assembly, cup base at local y = -0.063.
      const riser = 0.063 * scale;
      const deck = group(base, 0, 0.037, 0);
      m.contact(deck, 0, 0, 0.41, 0.41);
      for (const rail of [-0.097, 0.079])
        m.box(deck, m.steel, 0, riser / 2, -rail * scale, 0.184, riser, 0.078, 0.008);
      instrument(
        "extractor",
        height,
        Math.PI / 2,
        (root) => {
          // The GLB batches the funnel glass with the static rail assembly.
          // Pivot only the glass and its fittings about the retaining collar.
          const pivot = group(root, 0, 0.205, 0);
          const funnel = group(pivot, 0, -0.205, 0);
          const glass = root
            .getObjectByName("mesh_base_link")
            ?.children.find((child) => child instanceof T.Mesh && child.material.transparent);
          if (glass) funnel.attach(glass);
          for (const name of ["stopcock_link", "retainer_link"]) {
            const link = root.getObjectByName(name);
            if (link) funnel.attach(link);
          }
          const valve = captureJoint(root, "stopcock_link", [1, 0, 0], "revolute");
          if (valve) control(group(valve.node, 0.028, 0, 0.013));
          inlet(group(funnel, 0, 0.297, 0.006));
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
          m.graduations(funnel, 0.135, 0.219, (y) => radius(y) + 0.0021, -0.52);
          m.ring(funnel, m.lip, 0, 0.298, 0, 0.014, 0.0013);
          // Upper waste aqueous phase separates pale & translucent while the denser
          // emerald organic phase settles below and drains cleanly through the stopcock.
          const upper = m.fluid(funnel, "#c4d0cc", radius);
          upper.mesh.material.opacity = 0.66;
          const lower = m.fluid(funnel, liquids.crude!, radius);
          const wave = ripple(funnel, "#cdfaff");
          const interfaceRing = m.ring(funnel, glow("#7affdf"), 0, 0, 0, 1, 0.045);
          const froth = glow("#dcfff9");
          const bubbles = Array.from({ length: 15 }, () => m.oval(funnel, froth, 0, 0, 0, 0.0016));
          const emerald = glow("#23efae");
          const stream = m.tube(funnel, emerald, 0, 0, 0, 0.003, 1, 0.0023);
          const cup = group(root, 0, -0.063, 0);
          const completion = ripple(cup, "#21ffae");
          m.lathe(cup, m.glass, [
            [0, 0],
            [0.031, 0],
            [0.033, 0.003],
            [0.033, 0.009],
            [0.014, 0.031],
            [0.014, 0.044],
            [0.012, 0.044],
            [0.012, 0.03],
            [0.031, 0.008],
            [0.031, 0.004],
            [0, 0.003],
          ]);
          const cupRadius = (y: number) => 0.031 - Math.max(0, y - 0.008) * 0.87;
          m.ring(cup, m.lip, 0, 0.044, 0, 0.014, 0.0015);
          m.graduations(cup, 0.007, 0.028, (y) => cupRadius(y) + 0.003);
          const collected = m.fluid(cup, liquids.extract!, cupRadius);
          let drained = 0,
            separation = 0;
          return (st, dt, t, amount, preview, { insert, assist }) => {
            const busy = st.left > 0;
            const pct = preview ? 0.55 : st.ready ? 1 : busy ? 1 - st.left / st.duration : 0;
            const slosh = insert * Math.sin((1 - insert) * 15);
            pivot.rotation.x = 0.043 * slosh;
            // The timed cycle drains during its final fifth. An early green
            // hit skips ahead and drains the remaining volume over the pulse.
            if (assist > 0 && st.ready) {
              drained = Math.max(drained, smooth(1 - assist, 0.04, 0.91));
            } else {
              separation = smooth(pct, 0, 0.8);
              drained = smooth(pct, 0.8, 1);
            }
            const open = (st.ready && assist > 0) || (busy && pct > 0.8);
            setJointValue(valve, open ? 1.54 + 0.24 * assist : 0, dt, assist > 0 ? 36 : 12);
            const boundary =
              0.072 + amount * (0.055 + 0.067 * separation + 0.009 * slosh) * (1 - drained);
            const top = 0.072 + amount * (0.158 - 0.033 * drained - 0.006 * slosh);
            const feed = liquids[st.input[0] ?? "crude"]!;
            const product = liquids[st.out || "extract"]!;
            const split = smooth(pct, 0, 0.48);
            lower.tint(feed, product, split);
            upper.tint(feed, "#c5e7f3", split);
            collected.tint(product, product, 0, 0.22 + assist);
            lower.fill(0.072, boundary);
            upper.fill(boundary, top, 0.012 * slosh);
            wave(insert, top - 0.006 * slosh, radius(top));
            interfaceRing.visible = lower.mesh.visible;
            interfaceRing.scale.setScalar(radius(boundary));
            interfaceRing.position.y = boundary;
            interfaceRing.material.opacity = split * 0.82;
            froth.opacity = 0.57 + 0.4 * insert;
            bubbles.forEach((bubble, i) => {
              bubble.visible = (busy || preview) && amount > 0.4;
              if (!bubble.visible) return;
              const u = (t * (0.56 + (i % 4) * 0.14) + i * 0.618) % 1;
              const y = mix(0.11, top - 0.005, u);
              const a = i * 2.4 + t * 1.2 - insert * 3;
              const r = radius(y) * (0.42 + 0.13 * (i % 4));
              bubble.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
              bubble.scale.setScalar((0.0016 + insert * 0.001) * Math.sin(Math.PI * u));
            });
            const level = 0.003 + drained * 0.026;
            collected.fill(0.003, level);
            stream.visible = open && drained < 1;
            stream.scale.y = 0.075 - level;
            stream.position.y = 0.012 - stream.scale.y / 2;
            stream.scale.x = stream.scale.z = 0.002 + assist * 0.002 + 0.0004 * Math.sin(41 * t);
            emerald.opacity = 0.72 + 0.28 * assist;
            completion(assist, 0.03 + 0.024 * (1 - assist), 0.068);
          };
        },
        0.037 + riser,
      );
    }
    return true;
  },
};
