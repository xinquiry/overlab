import { digital, suiteProps } from "./details.ts";
import { wallDetails, thermalStation, cryoManifold } from "./inorganicDetails.ts";
import * as T from "three";
import type { StationState } from "../../engine/types.ts";
import { group } from "../labModels.ts";
import { counterHeight, dockYaw } from "../labRoom.ts";
import type { BayRenderContext, BayRenderPlugin } from "./types.ts";

// Imported finishes are shared across GLB instances. Only the illuminated
// parts need individual materials, and their original geometry stays shared.
function illuminatedFinish(ctx: BayRenderContext, root: T.Group, name: string) {
  let finish: T.MeshStandardMaterial | undefined;
  root.traverse((part) => {
    if (!(part instanceof T.Mesh) || !(part.material instanceof T.MeshStandardMaterial)) return;
    if (part.material.name !== name) return;
    finish ??= part.material.clone();
    part.material = finish;
  });
  if (finish) ctx.registerDisposableMat(finish);
  return finish;
}

type Animate = (
  st: StationState,
  dt: number,
  t: number,
  preview: boolean,
  active: boolean,
  loading: boolean,
  progress: number,
) => void;

export const INORGANIC_BAY_PLUGIN: BayRenderPlugin = {
  id: "inorganic",
  mountWall: wallDetails,
  roomTheme: {
    sunColor: "#f4f9ff",
    sunIntensity: 2.8,
    fillColor: "#89caff",
    fillIntensity: 0.31,
    hemiColor: "#e4efff",
    groundColor: "#9eaebe",
    hemiIntensity: 0.34,
    bounceColor: "#d9edff",
    bounceIntensity: 1.86,
    fogColor: "#cedbe9",
    windowTint: "#ebf5ff",
    wallColor: "#8f9cae",
    floorTint: "#e6effb",
    counterTint: "#d7e1ef",
    cabinetColor: "#cfd5de",
    trimColor: "#43484c",
    guideColor: "#e85d2a",
  },

  mountRoomProps(ctx) {
    if (suiteProps(ctx)) return;
    if (ctx.level.lab?.positions.ln2) cryoManifold(ctx);
    const { scene, southWall, loadGlbInto, captureJoint, setJointValue } = ctx;
    for (const [id, color] of [
      ["furnace", "#ff6728"],
      ["cryo_dewar", "#59ceff"],
    ] as const) {
      const pos = ctx.level.lab?.positions[id];
      if (!pos) continue;
      const pool = new T.PointLight(color, 3.6, 3.65);
      pool.position.set(pos[0], 2.58, pos[1] + 0.42);
      scene.add(pool);
    }

    loadGlbInto(group(scene, -5.16, counterHeight, -1.76), "rack.glb", 0.18, Math.PI / 2);
    const bx = -0.85,
      bz = -3.65;
    loadGlbInto(group(scene, bx, counterHeight, bz), "balance.glb", 0.35, 0.2);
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

    // The service aisle runs from the rear cabinet pulls (4.394) to the
    // inside wall (5.275). Keep the freezer full height with a shallow case.
    ctx.addPropPickBox(
      "ult_freezer",
      "ult_freezer",
      "-80℃ 超低温冰箱",
      5.48,
      0,
      4.83,
      0.98,
      2.18,
      0.78,
    );
    const freezer = group(southWall, 5.48, 0, 4.83);
    freezer.scale.z = 0.66;
    loadGlbInto(freezer, "ult_freezer.glb", 2.18, Math.PI, (root) => {
      const led = illuminatedFinish(ctx, root, "StatusGreenLed");
      if (!led) return;
      // Repeat the low compressor indicator on the eye-level display.
      ctx.models.oval(root, led, -0.06, 1.585, 0.504, 0.011, 0.011, 0.003);
      ctx.registerUpdate((_w, _dt, t) => {
        led.emissiveIntensity = 1.5 + 0.9 * Math.sin(2.2 * t);
      });
    });
    if (!ctx.level.stations.some((s) => s.kind === "sand_bucket")) {
      ctx.addPropPickBox(
        "fire_sand_bucket",
        "fire_sand_bucket",
        "消防砂桶",
        -4.77,
        counterHeight,
        3.36,
        0.51,
        0.56,
        0.38,
      );
      loadGlbInto(group(scene, -4.77, counterHeight, 3.36), "fire_sand_bucket.glb", 0.56, Math.PI);
    }
    if (ctx.level.stations.some((s) => s.kind === "safety_control" && /argon|gas/.test(s.id)))
      return;
    ctx.addPropPickBox(
      "gas_cylinder",
      "gas_cylinder",
      "惰性保护气瓶组",
      6.04,
      counterHeight,
      -2.22,
      0.6,
      1.52,
      0.6,
    );
    const rack = group(scene, 6.04, counterHeight, -2.22);
    loadGlbInto(rack, "gas_cylinder.glb", 1.52, -0.68, (root) => {
      const upper = captureJoint(root, "upper_link", [0, 0, 1], "revolute");
      const outer = captureJoint(root, "outer_link", [0, 0, 1], "revolute");
      ctx.registerUpdate((_w, _dt, t) => {
        setJointValue(upper, 0.84 + 0.025 * Math.sin(1.7 * t));
        setJointValue(outer, 1.32 + 0.04 * Math.sin(2.1 * t + 0.6));
      });
    });
  },

  buildProcessorStation(ctx, spec, base, _anchor, pos, updateCommon, statusLed) {
    const { models: m, captureJoint, setJointValue, vfx } = ctx;
    const id = spec.id;
    const imp = ctx.getStationImpulse(spec.id);
    const port = new T.Vector3();
    const mount = (
      file: string,
      height: number,
      rotation: number,
      setup: (root: T.Group) => Animate,
      parent = base,
    ) => {
      rotation = dockYaw(ctx.level, id, pos[0], pos[1], rotation);
      if (id !== "glovebox") thermalStation(ctx, base, id, rotation);
      let animate: Animate | undefined;
      let closeDelay = 0;
      ctx.loadGlbInto(
        parent,
        file,
        height,
        rotation,
        (root) => {
          animate = setup(root);
        },
        base.position.y === 0 ? 0 : 0.037,
        id !== "glovebox",
      );
      ctx.registerUpdate((world, dt, t) => {
        const st = world.stations[id];
        if (!st) return;
        updateCommon(st, dt, t);
        if (!animate) return;
        const preview = world.mode === "ready";
        // The timer starts before the last pour reaches the inlet.
        const charge = ctx.computeCharge(world, st, spec);
        const active = st.left > 0 && charge >= 0.99;
        // A single input in a two-reagent machine fills half the charge.
        // Close the hatch between transfers, even while awaiting the second item.
        const incoming = st.left > 0 ? !active : st.input.length > 0 && charge < 0.49;
        // The last drops can land just before the bottle retracts. Hold the
        // hatch until the impact pulse, with a timeout for cancelled pours.
        if (st.onFire || st.ready || preview) closeDelay = 0;
        else if (incoming) closeDelay = 0.15;
        else closeDelay = imp.insert === 1 ? 0 : Math.max(0, closeDelay - dt);
        const progress = active ? 1 - st.left / st.duration : st.ready ? 1 : 0;
        animate(st, dt, t, preview, active, closeDelay > 0, progress);
      });
    };

    if (spec.stationType === "furnace") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "dial");
      // Leave the rear dial clear and keep the drop-down door above the peninsula.
      const slot = group(base, 0, 0, -0.035);
      mount(
        "muffle_furnace.glb",
        0.64,
        0,
        (root) => {
          const door = captureJoint(root, "door_link", [1, 0, 0], "revolute");
          const rocker = captureJoint(root, "rocker_link", [1, 0, 0], "revolute");
          if (rocker) ctx.registerHandTarget(id, group(rocker.node, 0, 0, 0.005));
          const inlet = group(root, 0, 0.285, 0.112);
          ctx.registerInlet(id, inlet);

          const lining = illuminatedFinish(ctx, root, "Hot lining");
          const elements = illuminatedFinish(ctx, root, "Element");
          const light = new T.PointLight("#ff6a1a", 0, 1.25);
          root.add(light);
          // The enamel door is opaque. Let heat escape along the edges of the seal.
          const seam = group(root, 0, 0.323, 0.232);
          const hearth = m.finish("kiln hearth", { color: "#643023", emissive: "#ff4b10" });
          for (const side of [-1, 1]) m.box(seam, hearth, side * 0.231, 0, 0, 0.006, 0.298, 0.003);
          m.box(seam, hearth, 0, 0.151, 0, 0.467, 0.006, 0.003);
          m.box(root, hearth, 0, 0.238, -0.031, 0.292, 0.006, 0.29);

          const clay = m.finish("sintered ceramic", {
            color: "#ae4625",
            emissive: "#ff5916",
            roughness: 0.72,
            flatShading: true,
          });
          const billet = group(root, 0, 0.241, 0.034);
          m.lathe(
            billet,
            clay,
            [
              [0, 0],
              [0.078, 0],
              [0.086, 0.009],
              [0.086, 0.059],
              [0.077, 0.068],
              [0, 0.068],
            ],
            6,
          );
          m.lathe(
            billet,
            m.light("#ffcc79"),
            [
              [0.087, 0.011],
              [0.087, 0.017],
            ],
            6,
          );
          const finishes = [lining, elements];
          const cherry = new T.Color("#f31104");
          const whiteHot = new T.Color("#ffe3a1");
          return (st, dt, t, preview, active, loading, progress) => {
            const flash = imp.insert ** 2;
            const open = loading || st.ready || preview;
            setJointValue(door, open ? 1.56 : 0, dt, 18 + 22 * flash);
            setJointValue(rocker, active ? 0.314 : 0, dt, 16);
            const aperture = (door?.current ?? 0) / 1.56;
            seam.visible = aperture < 0.06 && (active || flash > 0);
            billet.visible = preview || st.ready || active;
            const urgency = st.ready
              ? T.MathUtils.smoothstep(st.burnTimer / ctx.level.burnoutSeconds, 0.15, 1)
              : 0;
            const pulse = 1 + 0.09 * Math.sin(t * 12) + urgency * 0.42 * Math.sin(t * 19);
            const heat = active
              ? 0.7 * progress + 0.8 * st.heat
              : st.ready
                ? 1
                : preview
                  ? 0.58
                  : 0;
            const glow =
              (billet.visible ? (0.35 + heat) * pulse : 0) + 1.8 * imp.assist + 1.4 * flash;
            hearth.emissive.lerpColors(cherry, whiteHot, Math.min(1, heat + imp.assist) ** 2);
            hearth.emissiveIntensity = 1.35 * glow;
            for (const finish of finishes) {
              if (!finish) continue;
              finish.emissive.copy(hearth.emissive);
              finish.emissiveIntensity = glow * (finish === elements ? 4 : 1.1);
            }
            clay.emissiveIntensity = 1.65 * glow;
            light.position.set(0, 0.32, 0.29 - 0.16 * aperture);
            light.intensity = 0.32 * glow + flash;
            if (glow > 0) {
              inlet.getWorldPosition(port);
              vfx.emitFurnaceHeat(
                id,
                port.x,
                port.y + 0.1,
                port.z + 0.25 - 0.12 * aperture,
                dt,
                glow + flash,
              );
            }
          };
        },
        slot,
      );
    } else if (spec.stationType === "cryo_dewar") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "keys");
      mount("cryo_dewar.glb", 0.95, 0, (root) => {
        const cap = captureJoint(root, "cap_link", [-1, 0, 0], "revolute");
        if (cap) ctx.registerHandTarget(id, group(cap.node, 0, 0.008, 0.09));
        const inlet = group(root, 0, 0.624, 0);
        ctx.registerInlet(id, inlet);
        const frost = m.finish("dewar frost", {
          envMapIntensity: 1.85,
          color: "#a8e8ff",
          emissive: "#38bdf8",
          roughness: 0.23,
        });
        m.ring(root, frost, 0, 0.606, 0, 0.042, 0.004);
        const light = new T.PointLight("#4beaff", 0, 1.6);
        light.position.y = 0.7;
        root.add(light);

        // The renderer bursts steam at the inlet on impact. Send a separate
        // pressure wave across the tray as the hot sample approaches.
        const ice = new T.MeshBasicMaterial({
          color: "#81efff",
          transparent: true,
          blending: T.AdditiveBlending,
          depthWrite: false,
        });
        ctx.registerDisposableMat(ice);
        const wave = m.ring(base, ice, 0, 0.068, 0, 1, 0.032);
        const puck = group(root, 0, 0.613, 0);
        m.tube(
          puck,
          m.finish("YBCO ceramic", { color: "#191e26", roughness: 0.81 }),
          0,
          0.009,
          0,
          0.064,
          0.018,
        );
        m.ring(puck, frost, 0, 0.015, 0, 0.062, 0.003);
        const magnet = group(puck);
        const nickel = m.finish("NdFeB nickel", {
          color: "#d1d6dc",
          roughness: 0.18,
          metalness: 0.94,
          envMapIntensity: 1.85,
        });
        m.tube(magnet, nickel, 0, 0, 0, 0.034, 0.039);
        m.ring(magnet, m.steel, 0, 0.018, 0, 0.033, 0.0016);
        m.box(magnet, "#ca3824", 0, 0.02, 0.016, 0.009, 0.001, 0.024);
        m.box(magnet, "#344880", 0, 0.02, -0.016, 0.009, 0.001, 0.024);
        return (st, dt, t, preview, active, loading) => {
          const { insert, assist, quench } = imp;
          const vent = 0.24 + 0.11 * Math.sin(t * 7);
          const open = preview || st.ready || loading;
          const pressure = quench * (0.34 + 0.3 * Math.sin(t * 57));
          const angle = open
            ? 1.65 - pressure * 0.38
            : (active ? vent : 0) + 1.18 * insert ** 3 + pressure;
          setJointValue(cap, Math.min(1.66, angle), dt, 16 + 34 * (assist + quench));
          wave.visible = quench > 0;
          wave.scale.setScalar(0.225 + 0.45 * (1 - quench ** 2));
          ice.opacity = Math.sqrt(quench);
          const mist =
            quench > 0
              ? 3.0
              : insert * 2.3 + (active ? 1.4 + vent : st.ready ? 0.63 : preview ? 0.42 : 0);
          const shimmer = assist * (1.6 + 0.7 * Math.sin(t * 35));
          frost.emissiveIntensity = 0.12 + mist * (1.3 + 0.42 * Math.sin(5 * t)) + shimmer * 3;
          light.intensity = 0.14 * mist + 2.4 * quench ** 2 + shimmer * 0.48;
          // The cap clears the ceramic before the field lifts the magnet.
          const lift = T.MathUtils.smoothstep(cap?.current ?? 1.6, 1, 1.6);
          puck.visible = (preview || st.ready) && lift > 0;
          puck.scale.setScalar(lift);
          magnet.position.y = 0.042 + lift * (0.082 + 0.009 * Math.sin(3.1 * t));
          magnet.rotation.set(0.035 * Math.sin(t * 2), t * 1.36, 0.024 * Math.cos(t * 2));
          if (mist > 0) {
            inlet.getWorldPosition(port);
            vfx.emitCryoMist(id, port.x, port.y, port.z, dt, mist);
          }
        };
      });
    } else if (spec.stationType === "glovebox") {
      mount("glovebox.glb", 1.9, Math.PI / 2, (root) => {
        const pickBox = ctx.registerModelPickBox(id, root);
        const cabinet = pickBox.clone();
        // The extended gauntlets and transfer lock are well outside the four feet.
        for (const x of [-0.73, 0.43])
          for (const z of [-0.54, 0.14]) m.contact(root, x, z, 0.27, 0.27);
        root.traverse((part) => {
          if (part instanceof T.Mesh && part.material.name === "Status LED")
            part.material = statusLed;
        });
        const upper = captureJoint(root, "maincap_link", [0, 0, 1], "revolute");
        const lower = captureJoint(root, "smallcap_link", [0, 0, 1], "revolute");
        const grip = captureJoint(root, "spinner_link", [1, 0, 0], "continuous");
        const screen = captureJoint(root, "console_link", [0, 1, 0], "revolute");
        const knob = captureJoint(root, "trim_link", [0, 1, 0], "revolute");
        setJointValue(screen, -0.32);
        // The pressure display follows the hinged console, including its touch target.
        if (screen) {
          const face = group(screen.node, 0.15, 0, 0.041);
          const set = digital(m, face, 0.214, 0.085);
          ctx.registerHandTarget(id, face);
          ctx.registerUpdate((world) => {
            const st = world.stations[id];
            const fault = st?.onFire || st?.charred;
            set(
              fault
                ? "OFFLINE"
                : world.stations.argon_valve?.safetyEnabled
                  ? "Ar 99.99%"
                  : "Ar OFF",
              !!fault,
            );
          });
        }
        ctx.registerInlet(id, group(root, 1.067, 1.242, -0.215));

        const strip = illuminatedFinish(ctx, root, "Violet work strip");
        strip?.emissive.set("#10b981");
        const led = m.finish("argon purge", { color: "#afffe5", emissive: "#28ffac" });
        const sweep = m.box(root, led, -0.15, 1.695, 0.145, 0.19, 0.021, 0.019, 0.008);
        const light = new T.PointLight("#10ffac", 0, 0.95);
        root.add(light);

        // Raise the mould above the lower window frame, between the glove ports.
        const mould = group(root, -0.15, 0.871, 0.025);
        m.tube(mould, m.steel, 0, 0.056, 0, 0.133, 0.112, 0.118);
        m.box(mould, "#263940", 0, 0.126, 0, 0.431, 0.04, 0.245, 0.013);
        const clay = new T.Color("#d65421");
        const emerald = new T.Color("#08d58b");
        const alloy = m.finish("doped ingot", { flatShading: true, clearcoat: 0.6 });
        const ingot = group(mould, 0, 0.146, 0);
        const bar = m.lathe(
          ingot,
          alloy,
          [
            [0, 0],
            [0.16, 0],
            [0.17, 0.016],
            [0.12, 0.138],
            [0.11, 0.15],
            [0, 0.15],
          ],
          4,
        );
        bar.rotation.y = Math.PI / 4;
        bar.scale.set(1.5, 1, 0.81);
        ingot.rotation.y = 0.15;
        for (const x of [-0.061, -0.041, 0.068])
          m.box(ingot, m.steel, x, 0.151, 0, 0.007, 0.002, 0.079);
        let angle = 0;
        return (st, dt, t, preview, active, loading, progress) => {
          const { insert, assist } = imp;
          const hatch = loading ? 1 : preview ? 0.55 : T.MathUtils.smoothstep(insert, 0.55, 1);
          setJointValue(upper, 1.32 * hatch, dt, 23);
          setJointValue(lower, 1.1 * hatch ** 2, dt, 28);
          if (upper) {
            upper.node.updateWorldMatrix(true, false);
            pickBox.copy(cabinet).expandByObject(upper.node);
          }
          angle += dt * ((active ? 2.2 : 0) + 35 * assist ** 3);
          setJointValue(grip, angle);
          setJointValue(
            knob,
            active || st.ready ? Math.min(1.4, 0.32 * st.taps + 0.42 * assist) : 0,
            dt,
            16,
          );

          const phase = Math.sin(5 * t);
          const power =
            (active ? 0.86 + 0.16 * phase : st.ready ? 0.68 : preview ? 0.5 : 0.04) +
            1.35 * assist +
            0.52 * insert;
          if (strip) strip.emissiveIntensity = power * 3;
          sweep.visible = active || assist > 0 || preview;
          sweep.position.x = -0.15 + 0.41 * phase;
          led.emissiveIntensity = power * 4;
          light.position.set(sweep.visible ? sweep.position.x : -0.15, 1.36, 0.115);
          light.intensity = power * 0.23;
          ingot.visible = preview || active || st.ready;
          const blend = preview ? 1 : T.MathUtils.smoothstep(Math.max(progress, st.taps / 3), 0, 1);
          alloy.color.lerpColors(clay, emerald, blend);
          alloy.emissive.copy(alloy.color);
          alloy.metalness = 0.12 + 0.74 * blend;
          alloy.roughness = 0.66 - 0.48 * blend;
          alloy.emissiveIntensity = 0.29 + 0.18 * Math.sin(9 * t) + assist;
          ingot.scale.y = 1.28 - 0.28 * blend - 0.16 * assist ** 4;
        };
      });
    } else if (spec.stationType === "plasma") {
      // Leave room for the folded readout and the chamber door at the front.
      const slot = group(base, 0.06);
      mount(
        "plasma_cleaner.glb",
        0.44,
        Math.PI / 2,
        (root) => {
          const door = captureJoint(root, "chamber_door", [0, -1, 0], "revolute");
          const rf = captureJoint(root, "rf_selector", [0, 0, -1], "revolute");
          const line = captureJoint(root, "line_handle", [0, 0, -1], "revolute");
          const pump = captureJoint(root, "pump_rocker", [-1, 0, 0], "revolute");
          const power = captureJoint(root, "power_rocker", [-1, 0, 0], "revolute");
          if (rf) ctx.registerHandTarget(id, group(rf.node, 0, 0, 0.024));
          const inlet = group(root, -0.044, 0.125, 0.143);
          ctx.registerInlet(id, inlet);

          // The violet viewing port sits 35 mm below the chamber axis.
          const core = new T.SphereGeometry(0.061, 32, 20);
          // A blue-white axis fades to violet against the quartz tube. Bake
          // the radial profile once so only its power changes per frame.
          const vertices = core.getAttribute("position");
          const colors = new T.BufferAttribute(new Float32Array(vertices.count * 3), 3);
          const edge = new T.Color("#6814cb");
          const center = new T.Color("#79dfff");
          const tint = new T.Color();
          for (let i = 0; i < vertices.count; i++) {
            const radius = Math.hypot(vertices.getX(i), vertices.getY(i));
            tint.lerpColors(center, edge, T.MathUtils.smoothstep(radius, 0, 0.061));
            colors.setXYZ(i, tint.r, tint.g, tint.b);
          }
          core.setAttribute("color", colors);
          const plasma = new T.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.48,
            blending: T.AdditiveBlending,
            depthWrite: false,
          });
          ctx.registerDisposableGeo(core);
          ctx.registerDisposableMat(plasma);
          const discharge = m.mesh(root, core, plasma, -0.044, 0.114, 0.078);
          discharge.castShadow = false;
          const light = new T.PointLight("#b053ff", 0, 0.92);
          root.add(light);
          light.position.set(-0.044, 0.09, 0.194);
          // Keep the concentric arcs on the small filter as the door swings.
          const viewport = door
            ? group(door.node, 0.094, -0.035, 0.009)
            : group(root, -0.044, 0.09, 0.162);
          const violet = m.finish("RF corona", { color: "#8d45ff", emissive: "#a547ff" });
          const filamentMat = m.finish("RF filament", { color: "#b4deff", emissive: "#488aff" });
          const rim = m.ring(viewport, violet, 0, 0, 0, 0.021, 0.002);
          const filament = m.ring(viewport, filamentMat, 0, 0, 0.001, 0.014, 0.0012);
          rim.rotation.x = filament.rotation.x = 0;
          const ceramic = m.finish("RF sample", {
            color: "#efe6cb",
            roughness: 0.79,
            emissive: "#6c7eff",
          });
          const disc = m.tube(root, ceramic, -0.044, 0.084, 0.083, 0.049, 0.012);
          m.tube(root, m.steel, -0.044, 0.073, 0.083, 0.052, 0.009);
          return (st, dt, t, preview, active, loading, progress) => {
            const { insert, assist } = imp;
            const flash = insert ** 2;
            setJointValue(door, loading || st.ready ? 1.55 : 1.52 * flash ** 3, dt, 17);
            const level = active ? 0.28 + 0.26 * st.taps + 0.52 * progress : preview ? 0.84 : 0;
            setJointValue(
              rf,
              Math.min(1.57, level + 0.55 * assist + (st.ready ? 1.02 : 0)),
              dt,
              20,
            );
            setJointValue(line, active || preview ? 1.55 : 0, dt, 9);
            setJointValue(pump, active || preview ? 0.4 : 0, dt, 15);
            setJointValue(power, active || preview || st.ready ? 0.4 : 0, dt, 15);
            const flicker = 0.13 * Math.sin(24 * t) + 0.09 * Math.cos(53 * t);
            const intensity = level * (1 + flicker) + 1.8 * assist ** 2 + 1.5 * flash;
            // Stop the discharge as soon as the chamber opens.
            discharge.visible = viewport.visible = !st.ready && intensity > 0;
            plasma.color.setScalar(2.6 * intensity);
            violet.emissiveIntensity = intensity * 3;
            filamentMat.emissiveIntensity = intensity * 4;
            filament.scale.setScalar(0.86 + flicker + 0.22 * assist);
            filament.rotation.z = t * 10;
            filament.scale.y *= 0.69;
            disc.visible = active || preview || st.ready || st.input.length > 0;
            ceramic.emissiveIntensity = intensity * 0.65;
            light.intensity = 0.22 * intensity + (st.ready ? 0.15 : 0);
            if (active || assist > 0 || insert > 0) {
              viewport.getWorldPosition(port);
              vfx.emitElectricArc(
                id,
                port.x,
                port.y,
                port.z,
                dt,
                "#c084fc",
                intensity + 2.6 * assist + 1.6 * flash,
              );
            }
          };
        },
        slot,
      );
    } else return false;
    return true;
  },
};
