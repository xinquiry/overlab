import * as T from "three";
import type { StationState } from "../../engine/types.ts";
import { group } from "../labModels.ts";
import { counterHeight } from "../labRoom.ts";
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
  open: boolean,
  progress: number,
) => void;

export const INORGANIC_BAY_PLUGIN: BayRenderPlugin = {
  id: "inorganic",
  cameraClearance: { glovebox: 1.45 },
  roomTheme: {
    sunColor: "#f4f9ff",
    sunIntensity: 2.12,
    fillColor: "#c2dafe",
    fillIntensity: 0.64,
    hemiColor: "#e4efff",
    groundColor: "#9eaebe",
    hemiIntensity: 0.54,
    bounceColor: "#d9edff",
    bounceIntensity: 5.9,
    fogColor: "#cedbe9",
    windowTint: "#ebf5ff",
    wallColor: "#b8c9db",
    floorTint: "#e6effb",
    counterTint: "#dbe7fa",
    cabinetColor: "#acbdcd",
    trimColor: "#e85d2a",
    guideColor: "#e85d2a",
  },

  mountRoomProps(ctx) {
    const { scene, southWall, loadGlbInto, captureJoint, setJointValue } = ctx;
    for (const s of [-1, 1]) {
      loadGlbInto(group(scene, s * 5.45, 1, 3.78), "tap.glb", 0.58, Math.PI);
      loadGlbInto(
        group(scene, s * 4.91, counterHeight, -1.74),
        "rack.glb",
        0.31,
        (-s * Math.PI) / 2,
      );
      loadGlbInto(group(scene, s * 1.85, counterHeight, -3.71), "balance.glb", 0.57, -s * 0.2);
    }

    // The service aisle runs from the rear cabinet pulls (4.394) to the
    // inside wall (5.275). Keep the freezer full height with a shallow case.
    const freezer = group(southWall, -5.48, 0, 4.83);
    freezer.scale.z = 0.72;
    loadGlbInto(freezer, "ult_freezer.glb", 2.18, Math.PI, (root) => {
      const led = illuminatedFinish(ctx, root, "StatusGreenLed");
      if (!led) return;
      // Repeat the low compressor indicator on the eye-level display.
      ctx.models.oval(root, led, -0.06, 1.585, 0.504, 0.011, 0.011, 0.003);
      ctx.registerUpdate((_w, _dt, t) => {
        led.emissiveIntensity = 1.5 + 0.9 * Math.sin(2.2 * t);
      });
    });
    loadGlbInto(group(southWall, 5.42, 0, 4.82), "stool.glb", 0.61, -0.36);
    loadGlbInto(group(southWall, 4.61, counterHeight, 3.36), "fire_sand_bucket.glb", 0.56, Math.PI);

    const rack = group(scene, 5.48, counterHeight, -2.43);
    loadGlbInto(rack, "gas_cylinder.glb", 1.52, -0.68, (root) => {
      const upper = captureJoint(root, "upper_link", [0, 0, 1], "revolute");
      const outer = captureJoint(root, "outer_link", [0, 0, 1], "revolute");
      ctx.registerUpdate((_w, _dt, t) => {
        setJointValue(upper, 0.84 + 0.025 * Math.sin(1.7 * t));
        setJointValue(outer, 1.32 + 0.04 * Math.sin(2.1 * t + 0.6));
      });
    });
  },

  buildProcessorStation(ctx, spec, base, anchor, pos, updateCommon) {
    const { models: m, captureJoint, setJointValue, vfx } = ctx;
    const id = spec.id;
    const mount = (
      file: string,
      height: number,
      rotation: number,
      setup: (root: T.Group) => Animate,
      parent = base,
    ) => {
      let animate: Animate | undefined;
      ctx.loadGlbInto(
        parent,
        file,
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
        if (!animate) return;
        const preview = world.mode === "ready";
        // The timer starts before the last pour reaches the inlet.
        const active = st.left > 0 && ctx.computeCharge(world, st, spec) >= 0.99;
        const open = !st.onFire && !active && (st.ready || st.input.length > 0 || st.left > 0);
        const progress = active ? 1 - st.left / st.duration : st.ready ? 1 : 0;
        animate(st, dt, t, preview, active, open, progress);
      });
    };

    if (spec.stationType === "furnace") {
      mount("muffle_furnace.glb", 0.85, Math.PI / 2, (root) => {
        const door = captureJoint(root, "door_link", [1, 0, 0], "revolute");
        const rocker = captureJoint(root, "rocker_link", [1, 0, 0], "revolute");
        if (rocker) ctx.registerHandTarget(id, group(rocker.node, 0, 0, 0.005));
        ctx.registerInlet(id, group(root, 0, 0.285, 0.112));

        const lining = illuminatedFinish(ctx, root, "Hot lining");
        const elements = illuminatedFinish(ctx, root, "Element");
        const light = new T.PointLight("#ff6a1a", 0, 0.94);
        root.add(light);
        light.position.set(0, 0.33, 0.105);
        const hearth = new T.MeshStandardMaterial({
          color: "#724537",
          emissive: "#ff6a1a",
          emissiveIntensity: 0,
        });
        const slab = new T.BoxGeometry(0.292, 0.006, 0.29);
        ctx.registerDisposableMat(hearth);
        ctx.registerDisposableGeo(slab);
        m.mesh(root, slab, hearth, 0, 0.238, -0.031);
        const pellet = m.tube(root, "#eedac2", 0, 0.253, 0.045, 0.067, 0.024);
        return (st, dt, t, preview, active, open, progress) => {
          setJointValue(door, open || preview ? 1.48 : 0, dt, 14);
          setJointValue(rocker, active ? 0.314 : 0, dt, 16);
          pellet.visible = preview || st.ready || active;
          const heat = active
            ? 0.42 + 0.48 * progress + 1.65 * st.heat ** 2
            : st.ready
              ? 0.92
              : preview
                ? 0.62
                : 0;
          const glow = heat * (1 + 0.035 * Math.sin(t * 8));
          hearth.emissiveIntensity = glow * 1.8;
          if (lining) lining.emissiveIntensity = glow * 3.2;
          if (elements) elements.emissiveIntensity = glow * 6;
          light.intensity = glow * 0.46;
          if (heat > 0) vfx.emitFurnaceHeat(id, anchor.x, anchor.y + 0.42, anchor.z, dt, heat);
        };
      });
    } else if (spec.stationType === "cryo_dewar") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "keys");
      mount("cryo_dewar.glb", 0.95, 0, (root) => {
        const cap = captureJoint(root, "cap_link", [-1, 0, 0], "revolute");
        if (cap) ctx.registerHandTarget(id, group(cap.node, 0, 0.008, 0.09));
        ctx.registerInlet(id, group(root, 0, 0.624, 0));
        const frost = new T.MeshStandardMaterial({
          color: "#a8e8ff",
          emissive: "#38bdf8",
          roughness: 0.23,
        });
        ctx.registerDisposableMat(frost);
        m.ring(root, frost, 0, 0.606, 0, 0.042, 0.004);
        const crystal = new T.OctahedronGeometry(0.028, 1);
        const facets = new T.MeshPhysicalMaterial({
          color: "#75dfff",
          emissive: "#075f9c",
          roughness: 0.12,
          metalness: 0.68,
          clearcoat: 1,
          flatShading: true,
        });
        ctx.registerDisposableMat(facets);
        ctx.registerDisposableGeo(crystal);
        const sample = m.mesh(root, crystal, facets, 0, 0.61, 0);
        sample.scale.y = 1.85;
        return (st, dt, t, preview, active, open) => {
          const vent = 0.2 + 0.1 * Math.sin(t * 6);
          setJointValue(cap, open || preview ? 1.64 : active ? vent : 0, dt, 13);
          const intensity = active ? 1.5 + vent : st.ready ? 0.84 : preview ? 0.52 : 0;
          frost.emissiveIntensity = 0.12 + intensity * (1.3 + 0.42 * Math.sin(5 * t));
          // Raise the sample only once the insulating plug clears the neck.
          const lift = T.MathUtils.smoothstep(cap?.current ?? 0, 1, 1.6);
          sample.visible = (preview || st.ready) && lift > 0;
          sample.position.y = 0.556 + lift * (0.112 + 0.005 * Math.sin(3 * t));
          sample.rotation.y = t * 1.4;
          facets.emissiveIntensity = 0.72 + 0.4 * Math.sin(6 * t);
          if (intensity > 0)
            vfx.emitCryoMist(id, anchor.x, anchor.y + 0.62, anchor.z, dt, intensity);
        };
      });
    } else if (spec.stationType === "glovebox") {
      ctx.buildAuxiliaryPanels(base, spec, pos, "keys");
      mount("glovebox.glb", 1, 0, (root) => {
        const upper = captureJoint(root, "maincap_link", [0, 0, 1], "revolute");
        const lower = captureJoint(root, "smallcap_link", [0, 0, 1], "revolute");
        const grip = captureJoint(root, "spinner_link", [1, 0, 0], "continuous");
        const screen = captureJoint(root, "console_link", [0, 1, 0], "revolute");
        const knob = captureJoint(root, "trim_link", [0, 1, 0], "revolute");
        setJointValue(screen, 0.32);
        if (screen) ctx.registerHandTarget(id, group(screen.node, 0.15, 0, 0.039));
        ctx.registerInlet(id, group(root, 1.067, 1.242, -0.215));

        const strip = illuminatedFinish(ctx, root, "Violet work strip");
        strip?.emissive.set("#10b981");
        const light = new T.PointLight("#10b981", 0, 0.64);
        root.add(light);
        light.position.set(-0.15, 1.56, 0.014);
        let angle = 0,
          speed = 0,
          lastTaps = 0;
        return (st, dt, t, preview, active, open) => {
          setJointValue(upper, open ? 1.3 : preview ? 0.72 : 0, dt, 12);
          setJointValue(lower, open ? 1.1 : 0, dt, 14);
          if (st.taps > lastTaps) speed += 7 * (st.taps - lastTaps);
          lastTaps = st.taps;
          speed = T.MathUtils.damp(speed, active ? 2.2 : 0, 6, dt);
          angle += speed * dt;
          setJointValue(grip, angle);
          setJointValue(knob, active ? 0.35 + 0.32 * st.taps : 0, dt, 7);
          const power = st.ready
            ? 1
            : active
              ? 0.76 + 0.17 * Math.sin(t * 5)
              : preview
                ? 0.52
                : 0.07;
          if (strip) strip.emissiveIntensity = power * 3;
          light.intensity = power * 0.24;
        };
      });
    } else if (spec.stationType === "plasma") {
      // The RF cleaner is wider than the side tray. Keep its rubber feet
      // inside the lip and leave room for the status LED at the rear corner.
      const slot = group(base, -0.06);
      slot.scale.set(0.88, 1, 0.8);
      mount(
        "plasma_cleaner.glb",
        0.58,
        -Math.PI / 2,
        (root) => {
          const door = captureJoint(root, "chamber_door", [0, -1, 0], "revolute");
          const rf = captureJoint(root, "rf_selector", [0, 0, -1], "revolute");
          const line = captureJoint(root, "line_handle", [0, 0, -1], "revolute");
          const pump = captureJoint(root, "pump_rocker", [-1, 0, 0], "revolute");
          const power = captureJoint(root, "power_rocker", [-1, 0, 0], "revolute");
          if (rf) ctx.registerHandTarget(id, group(rf.node, 0, 0, 0.024));
          ctx.registerInlet(id, group(root, -0.044, 0.125, 0.143));

          // The violet viewing port sits 35 mm below the chamber axis.
          const core = new T.SphereGeometry(0.061, 32, 20);
          // A hot pink axis fades to violet against the quartz tube. Bake
          // the radial profile once so only its power changes per frame.
          const vertices = core.getAttribute("position");
          const colors = new T.BufferAttribute(new Float32Array(vertices.count * 3), 3);
          const edge = new T.Color("#6814cb");
          const center = new T.Color("#ff93fc");
          const tint = new T.Color();
          for (let i = 0; i < vertices.count; i++) {
            const radius = Math.hypot(vertices.getX(i), vertices.getY(i));
            tint.lerpColors(center, edge, T.MathUtils.smoothstep(radius, 0, 0.061));
            colors.setXYZ(i, tint.r, tint.g, tint.b);
          }
          core.setAttribute("color", colors);
          const plasma = new T.MeshBasicMaterial({ vertexColors: true });
          ctx.registerDisposableGeo(core);
          ctx.registerDisposableMat(plasma);
          const discharge = m.mesh(root, core, plasma, -0.044, 0.118, 0.078);
          discharge.castShadow = false;
          const light = new T.PointLight("#a855f7", 0, 0.72);
          root.add(light);
          light.position.set(-0.044, 0.09, 0.142);
          return (st, dt, t, preview, active, open, progress) => {
            setJointValue(door, open ? 1.48 : 0, dt, 15);
            const level = active ? 0.3 + 0.2 * st.taps + 0.65 * progress : preview ? 0.84 : 0;
            setJointValue(rf, level, dt, 11);
            setJointValue(line, active || preview ? 1.55 : 0, dt, 9);
            setJointValue(pump, active || preview ? 0.4 : 0, dt, 15);
            setJointValue(power, active || preview || st.ready ? 0.4 : 0, dt, 15);
            const intensity = st.ready ? 0.62 : level * (1 + 0.07 * Math.sin(24 * t));
            discharge.visible = intensity > 0;
            plasma.color.setScalar(2.3 * intensity);
            light.intensity = 0.26 * intensity;
            if (active)
              vfx.emitElectricArc(
                id,
                anchor.x,
                anchor.y + 0.35,
                anchor.z,
                dt,
                "#c084fc",
                intensity,
              );
          };
        },
        slot,
      );
    } else return false;
    return true;
  },
};
