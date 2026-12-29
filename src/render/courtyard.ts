import * as T from "three";
import type { RoomArchitecturePreset, RoomZoneSpec, RoomLightingPreset } from "../engine/types.ts";
import { group, type LabModels } from "./labModels.ts";

// Annex coordinates start at the north glazing. Separate planes of glass,
// services and structure preserve parallax as the camera moves.
function thermalClerestory(g: T.Group, m: LabModels, width: number, height: number) {
  const steel = m.finish("clerestory steel", {
    color: "#475562",
    metalness: 0.48,
    roughness: 0.52,
  });
  const channel = width / 9;
  for (let i = -5; i <= 5; i++) {
    const x = i * channel;
    const warm = i < 0;
    const glass = m.light(warm ? "#ecc19a" : "#a4cde6");
    const rib = m.light(warm ? "#d2a07b" : "#8db2ce");
    m.box(g, glass, x, height / 2, -0.85, channel, height, 0.07);
    for (let j = -5; j <= 5; j++)
      m.box(g, rib, x + (j * channel) / 11, height / 2, -0.8, 0.024, height, 0.04);
    m.box(g, steel, x - channel / 2, height / 2, -0.61, 0.094, height, 0.41);
    if (i % 3 === 0) {
      const brace = m.box(g, steel, x, 2.5, -0.71, 0.078, Math.hypot(channel, 2.44), 0.11);
      brace.rotation.z = Math.atan2(channel, 2.44);
    }
    const strip = m.light(warm ? "#ff9a54" : "#5ee6ff");
    m.box(g, strip, x, 1.61, -0.36, channel - 0.16, 0.032, 0.032);
  }
  for (let i = 0; i < 7; i++)
    m.box(g, steel, 0, 1.68 + i * 0.31, -0.53, width + 2, 0.039, 0.33).rotation.x = -0.34;
  for (const y of [1.49, height - 0.38]) m.box(g, steel, 0, y, -0.44, width + 2, 0.15, 0.23);
}

function observationCorridor(g: T.Group, m: LabModels, width: number) {
  const shell = m.finish("aseptic cladding", {
    color: "#d4e3e8",
    roughness: 0.59,
    emissive: "#c3edf8",
    emissiveIntensity: 0.3,
  });
  const seal = m.finish("corridor seal", { color: "#597988", roughness: 0.46 });
  const pane = m.finish("observation glazing", {
    color: "#305966",
    metalness: 0.38,
    roughness: 0.21,
    emissive: "#20485d",
  });
  const panel = m.finish("corridor lighting", {
      color: "#83ccdc",
      emissive: "#b1f6ff",
      emissiveIntensity: 1.25,
      roughness: 0.75,
    }),
    status = m.light("#57e4cc");
  const span = width * 2;
  m.box(g, shell, 0, -0.05, -1.65, span, 0.1, 3.3);
  m.box(g, shell, 0, 3.26, -1.65, span, 0.12, 3.3);
  m.box(g, seal, 0, 1.6, -3.31, span, 3.2, 0.12);
  for (let i = -6; i <= 6; i++) {
    const x = i * 2.32;
    m.box(g, shell, x, 1.6, -3.22, 2.3, 3.18, 0.08);
    m.box(g, panel, x, 3.185, -1.72, 2.2, 0.037, 0.86);
    if (i % 3 === 0) {
      m.box(g, seal, x, 1.27, -3.1, 1.98, 2.54, 0.16);
      for (const s of [-1, 1]) {
        m.box(g, shell, x + s * 0.47, 1.22, -3.015, 0.92, 2.44, 0.05);
        m.box(g, pane, x + s * 0.47, 1.62, -2.98, 0.58, 0.88, 0.048, 0.022);
      }
      m.box(g, status, x, 2.49, -3, 0.51, 0.036, 0.05);
    } else {
      m.box(g, pane, x, 1.81, -3.16, 1.86, 1.32, 0.1, 0.048);
      m.box(g, panel, x, 2.34, -3.098, 1.72, 0.057, 0.04);
      for (const s of [-1, 1]) m.box(g, panel, x + s * 1.04, 1.8, -3.15, 0.086, 2.1, 0.1);
    }
    m.box(g, seal, x + 1.16, 2.92, -1.63, 0.031, 0.56, 3.19);
  }
  m.box(g, seal, 0, 2.68, -0.3, width + 1, 0.072, 0.089);
  m.box(g, status, 0, 2.68, -0.25, width + 1, 0.022, 0.035);
}

function duskAtrium(g: T.Group, m: LabModels) {
  const frame = m.light("#2b394f"),
    edge = m.light("#596983");
  const lights = ["#203753", "#7ea1ca", "#364c6f", "#cfad8a", "#2f4668"].map((c) => m.light(c));
  for (const [x, z, floors] of [
    [-11, -7, 4],
    [0, -13, 3],
    [11, -8, 4],
  ] as const) {
    const wing = group(g, x, -6.3, z);
    wing.rotation.y = x * -0.032;
    m.box(wing, frame, 0, 1.5 * floors, -2.1, 12, 3 * floors, 4.2);
    for (let floor = 0; floor < floors; floor++) {
      const y = 1.5 + 3 * floor;
      m.box(wing, edge, 0, y + 1.41, 0.13, 12.3, 0.15, 0.52);
      for (let i = 0; i < 10; i++) {
        const u = (i - 4.5) * 1.18;
        const index = (floor * 13 + Math.abs(x) + i * 7 + Math.floor(i / 3)) % lights.length;
        m.box(wing, lights[index]!, u, y, 0.05, 1.11, 2.18, 0.1);
        m.box(wing, frame, u, y + 0.66, 0.12, 1.16, 0.061, 0.044);
        // Projecting fins and transoms stagger against the recessed glass.
        if (i % 2 === 0) m.box(wing, edge, u - 0.59, y, 0.22, 0.087, 2.56, 0.46);
        if (index === 1 || index === 3) {
          m.box(wing, frame, u, y - 0.8, 0.13, 1.13, 0.103, 0.07);
          m.box(wing, frame, u - 0.25, y - 0.59, 0.14, 0.38, 0.28, 0.048);
          m.box(
            wing,
            m.light(index === 1 ? "#bbdaff" : "#ffe1ae"),
            u,
            y + 0.85,
            0.13,
            0.92,
            0.066,
            0.03,
          );
        }
      }
    }
  }
  for (const y of [0.62, 1.12]) m.box(g, edge, 0, y, -2.4, 26, 0.07, 0.11);
  for (let i = -8; i <= 8; i++) m.box(g, frame, i * 1.48, 0.52, -2.4, 0.05, 1.14, 0.06);
  m.box(g, frame, 0, -0.09, -1.35, 26, 0.18, 2.7);
}

// Keep all exterior geometry on the curtain-wall cutaway. A view from north
// of the stage must never put the camera inside a neighbour's facade.
export function courtyard(
  windows: T.Group,
  m: LabModels,
  north: number,
  width: number,
  lintel: number,
  sun: T.DirectionalLight,
  architecture: RoomArchitecturePreset,
  tintColor = "#ffffff",
) {
  if (architecture !== "atrium") {
    const annex = group(windows, 0, 0, north);
    if (architecture === "split-kiln") thermalClerestory(annex, m, width, lintel + 0.5);
    else if (architecture === "cleanroom-suite") observationCorridor(annex, m, width);
    else duskAtrium(annex, m);
    m.instanceRepeats(annex);
    annex.traverse((obj) => {
      obj.castShadow = obj.receiveShadow = false;
    });
    if (architecture !== "radial-hub") return;
  } else campus(windows, m, north, width, lintel, tintColor);
  skyDome(windows, sun, tintColor, architecture === "radial-hub");
}

function campus(
  windows: T.Group,
  m: LabModels,
  north: number,
  width: number,
  lintel: number,
  tintColor: string,
) {
  const daylight = new T.Color(tintColor);
  const outside = group(windows);
  const limestone = m.finish("limestone", {
    color: daylight.clone().multiply(new T.Color("#eadfcc")),
    roughness: 0.79,
    emissive: "#eedec4",
    emissiveIntensity: 0.48,
  });
  const anodized = m.finish("anodized", { color: "#d3dfea", metalness: 0.79, roughness: 0.26 });
  const glass = m.finish("campus glass", {
    color: "#54728a",
    metalness: 0.48,
    roughness: 0.11,
    clearcoat: 1,
    emissive: "#658fa5",
    emissiveIntensity: 0.64,
  });
  // Recessed ribbons pick up a cool sky at the head and dark landscape
  // near the sill. Keep the actual PMREM glints on top of the tint.
  glass.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec2 facadeUv;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfacadeUv=uv;",
      );
    shader.fragmentShader =
      "varying vec2 facadeUv;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `
      #include <emissivemap_fragment>
      float bay=floor(facadeUv.x*12.);
      float reflection=.18+.35*fract(bay*.613)+.68*facadeUv.y;
      totalEmissiveRadiance*=reflection*vec3(.53,.96,1.2);
    `,
      );
  };
  const fins = m.finish("brise soleil", {
    color: "#fbf5df",
    roughness: 0.64,
    emissive: "#f5f1dd",
    emissiveIntensity: 0.86,
  });
  m.box(outside, limestone, 0, 0.02, north - 6, 25, 0.24, 12);
  m.box(outside, limestone, 0, 0.59, north - 3.79, 25, 0.96, 0.29);
  m.box(outside, anodized, 0, 1.1, north - 3.79, 25, 0.07, 0.39);
  for (let i = 0; i < 3; i++) {
    const fin = m.box(
      outside,
      anodized,
      0,
      lintel + 0.16 - i * 0.13,
      north - 0.69 + i * 0.18,
      width,
      0.026,
      0.24,
    );
    fin.rotation.x = -0.16;
  }
  for (let i = 0; i <= 9; i++)
    m.box(
      outside,
      anodized,
      (i / 9 - 0.5) * width,
      lintel + 0.05,
      north - 0.46,
      0.036,
      0.047,
      0.89,
    );
  for (const [x, z, w, floors] of [
    [-12, -12, 10, 3],
    [9, -14, 9, 2],
    [-1, -23, 14, 2],
    [20, -26, 14, 4],
    [-22, -25, 11, 4],
  ] as const) {
    const facade = group(outside, x, -3, z);
    facade.rotation.y = x < 0 ? 0.16 : -0.18;
    const height = floors * 2.96;
    m.box(facade, limestone, 0, height / 2, -1.9, w, height, 3.8);
    m.box(facade, fins, 0, height, -1.9, w + 0.23, 0.17, 4.12);
    m.box(facade, anodized, w * 0.21, height + 0.46, -2, w * 0.28, 0.84, 1.38);
    for (let floor = 0; floor < floors; floor++) {
      const y = 1.38 + floor * 2.96;
      m.box(facade, glass, 0, y, 0.016, w - 0.33, 1.94, 0.04);
      m.box(facade, fins, 0, y + 1.03, 0.24, w, 0.17, 0.62);
      m.box(facade, limestone, 0, y - 0.98, 0.21, w, 0.18, 0.56);
      for (let i = 0; i <= 12; i++) {
        const u = (i / 12 - 0.5) * (w - 0.29);
        m.box(
          facade,
          i % 3 === 0 ? fins : anodized,
          u,
          y,
          0.13,
          i % 3 === 0 ? 0.16 : 0.047,
          1.94,
          i % 3 === 0 ? 0.42 : 0.18,
        );
        if ((floor * 7 + i) % 5 === 1)
          m.box(facade, limestone, u + w / 24, y + 0.55, 0.06, w / 13, 0.81, 0.02);
      }
    }
  }
  // Branch whorls and many differently oriented leaf clusters break up the
  // silhouette at both courtyard and street distances. One leaf draw call.
  const bark = m.finish("bark", { color: "#605344", roughness: 0.94 });
  let seed = 103;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const trees = [
    [-6.7, -7.8, 3.3],
    [-1.26, -8.1, 2.8],
    [4.6, -7.3, 3.5],
    [8.6, -9.6, 3],
    [-4.4, -13, 3.6],
    [2, -14, 3.1],
  ] as const;
  const leaves = new T.InstancedMesh(
    new T.OctahedronGeometry(),
    new T.MeshStandardMaterial({ roughness: 0.83, emissive: "#495d18", emissiveIntensity: 0.16 }),
    trees.length * 15 * 110,
  );
  const twig = new T.Object3D(),
    tint = new T.Color();
  let idx = 0;
  for (const [x, z, h] of trees) {
    m.box(outside, limestone, x, 0.4, z, 1.5, 0.74, 1.45, 0.05);
    m.box(outside, bark, x, 0.76, z, 1.37, 0.04, 1.3);
    m.tube(outside, bark, x, h * 0.42, z, 0.115, h * 0.84, 0.045);
    for (let branch = 0; branch < 15; branch++) {
      const a = branch * 2.4,
        r = 0.37 + random() * 0.73,
        y = h - 0.83 + random() * 0.82;
      const dx = r * Math.sin(a),
        dz = r * Math.cos(a);
      const limb = m.tube(
        outside,
        bark,
        x + dx * 0.5,
        y - 0.44,
        z + dz * 0.5,
        0.04,
        Math.hypot(r, 0.95),
        0.013,
      );
      limb.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        new T.Vector3(dx, 0.95, dz).normalize(),
      );
      for (let i = 0; i < 110; i++) {
        const u = random() * 2 * Math.PI,
          v = random() * 2 - 1,
          k = Math.sqrt(1 - v * v) * random() ** 0.33;
        twig.position.set(
          x + dx + k * 0.54 * Math.cos(u),
          y + v * 0.39,
          z + dz + k * 0.54 * Math.sin(u),
        );
        twig.rotation.set(random() * 2, random() * 6, random() - 0.5);
        twig.scale.set(0.04 + 0.098 * random(), 0.014 + 0.038 * random(), 0.045 + random() * 0.079);
        twig.updateMatrix();
        leaves.setMatrixAt(idx, twig.matrix);
        leaves.setColorAt(
          idx++,
          tint
            .setHSL(
              0.19 + random() * 0.107,
              0.41 + random() * 0.22,
              0.075 + 0.07 * v + 0.19 * random(),
            )
            .multiplyScalar(1.85),
        );
      }
    }
  }
  m.instanceRepeats(outside);
  outside.traverse((obj) => {
    obj.castShadow = false;
    obj.receiveShadow = false;
  });
  outside.add(leaves);
}

function skyDome(windows: T.Group, sun: T.DirectionalLight, tintColor: string, dusk: boolean) {
  const daylight = new T.Color(tintColor);
  const sky = new T.Mesh(
    new T.SphereGeometry(56, 48, 24),
    new T.ShaderMaterial({
      uniforms: {
        sunDir: { value: sun.position.clone().sub(sun.target.position).normalize() },
        spectrum: { value: sun.color },
        daylight: { value: daylight },
        dusk: { value: dusk },
      },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 direction;
      void main(){direction=position-cameraPosition;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 direction; uniform vec3 sunDir,spectrum,daylight; uniform bool dusk;
      void main(){
        vec3 r=normalize(direction);
        vec3 sky=mix(mix(daylight,spectrum,.82)*2.46,daylight*vec3(.18,.57,1.43),smoothstep(-.13,.16,r.y));
        sky+=3.*spectrum*pow(max(0.,dot(r,sunDir)),29.);
        if (dusk) sky=daylight*mix(vec3(.63,.32,.32),vec3(.027,.048,.12),smoothstep(-.12,.2,r.y));
        gl_FragColor=vec4(sky,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  );
  sky.renderOrder = -2;
  windows.add(sky);
}

// Integrate translucent slices of each opening along the directional light.
// Depth testing clips each slice separately at the first opaque obstruction.
export function sunbeams(
  room: T.Group,
  sun: T.DirectionalLight,
  north: number,
  width: number,
  sill: number,
  lintel: number,
) {
  const ray = new T.Vector3().subVectors(sun.target.position, sun.position).normalize();
  const points: number[] = [],
    coords: number[] = [],
    indices: number[] = [],
    motes: number[] = [];
  const at = new T.Vector3();
  const time = new T.Uniform(0),
    strength = new T.Uniform(1);
  const base = sun.intensity;
  const slices = 8;
  for (let i = 0; i < 9; i++) {
    const cx = ((i - 4) * width) / 9;
    const span = width / 9 - 0.1;
    for (let j = 0; j < slices; j++) {
      const h = T.MathUtils.lerp(sill + 0.08, lintel - 0.08, (j + 0.5) / slices);
      const start = points.length / 3;
      for (const u of [0, 1])
        for (const v of [0, 1]) {
          at.set(cx + (u - 0.5) * span, h, north + 0.04).addScaledVector(ray, v * (-h / ray.y));
          points.push(at.x, at.y, at.z);
          coords.push(u, v);
        }
      indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
    }
    for (let j = 0; j < 4; j++) {
      const k = i * 4 + j;
      const h = T.MathUtils.lerp(sill + 0.13, lintel - 0.15, (0.38 + k * 0.618) % 1);
      at.set(cx + span * 0.38 * Math.sin(k * 19.72), h, north + 0.04);
      const length = Math.min(
        (h - 0.25) / -ray.y,
        (width * 0.5 - 0.22 - at.x) / ray.x,
        (-north * 2 - 0.4) / ray.z,
      );
      at.addScaledVector(ray, length * ((0.26 + k * 0.736) % 1));
      motes.push(at.x, at.y, at.z);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(coords, 2));
  geo.setIndex(indices);
  const shared = {
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { time, strength, spectrum: { value: sun.color } },
  };
  const shafts = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      ...shared,
      side: T.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        ...shared.uniforms,
        ray: { value: ray },
        bounds: { value: new T.Vector2(width / 2, -north) },
      },
      vertexShader: `varying vec3 pos; varying vec2 st;
      void main(){pos=position;st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 pos; varying vec2 st;
      uniform vec3 spectrum;uniform float time,strength;uniform vec3 ray;uniform vec2 bounds;
      void main(){
        vec2 wall=bounds-abs(pos.xz);
        float edge=smoothstep(.0,.28,min(wall.x,wall.y))*smoothstep(0.,.24,min(st.x,1.-st.x));
        float falloff=1.-smoothstep(.24,1.,st.y);
        float fresnel=pow(abs(dot(normalize(cameraPosition-pos),ray)),3.);
        float dust=.83+.11*sin(41.*st.x+sin(6.*pos.z+time*.15))+.06*sin(95.*st.x-time*.4);
        gl_FragColor=vec4(.39*spectrum,.12*strength*edge*falloff*(.26+.74*fresnel)*dust);
      }`,
    }),
  );
  shafts.renderOrder = 3;
  room.add(shafts);
  const dustGeo = new T.BufferGeometry();
  dustGeo.setAttribute("position", new T.Float32BufferAttribute(motes, 3));
  const dust = new T.Points(
    dustGeo,
    new T.ShaderMaterial({
      ...shared,
      vertexShader: `uniform float time; varying float glint;
      void main(){
        float phase=position.x*42.+position.z*4.;
        vec3 pos=position+.092*vec3(cos(time*.39+phase),sin(time*.62+phase),sin(phase+time*.4));
        vec4 eye=modelViewMatrix*vec4(pos,1.);
        glint=smoothstep(.35,1.6,-eye.z)*(.12+.38*pow(.5+.5*sin(phase+time*1.29),3.));
        gl_PointSize=clamp(22./max(.5,-eye.z),2.8,7.);
        gl_Position=projectionMatrix*eye;
      }`,
      fragmentShader: `uniform vec3 spectrum;uniform float strength;varying float glint;
      void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(.43*spectrum,strength*glint*(1.-smoothstep(.0,.5,r)));}`,
    }),
  );
  dust.renderOrder = 4;
  room.add(dust);
  return (t: number) => {
    time.value = t;
    strength.value = sun.intensity / base;
  };
}

// Local +Z points into the room on every facade.
export function suiteFacade(
  m: LabModels,
  wall: T.Group,
  r: RoomZoneSpec,
  width: number,
  north: boolean,
  glass: T.Material,
) {
  const h = r.height ?? 4,
    { wallColor, accent } = roomPalette(r);
  const skin = m.finish("cladding/" + wallColor, { color: wallColor, roughness: 0.69 });
  const trim = m.finish("frame/" + accent, { color: accent, metalness: 0.36, roughness: 0.42 });
  const window =
    north &&
    width > 1 &&
    r.hasNorthWindow !== false &&
    !["kiln", "pcr", "nmr-shield"].includes(r.role) &&
    r.lighting !== "darkroom";
  const bays = Math.max(1, Math.round(width / 1.48));
  if (window) {
    const sill = 1.28,
      head = h - 0.43;
    m.box(wall, skin, 0, sill / 2, -0.095, width, sill, 0.19);
    m.box(wall, skin, 0, h - 0.215, -0.095, width, 0.43, 0.19);
    m.box(wall, glass, 0, (head + sill) / 2, -0.05, width, head - sill, 0.018);
    for (const y of [head, head - 0.52, sill]) m.box(wall, trim, 0, y, -0.035, width, 0.063, 0.14);
    m.box(wall, m.steel, 0, sill - 0.04, 0, width, 0.044, 0.32);
    for (let i = 0; i <= bays; i++)
      m.box(
        wall,
        trim,
        width * (i / bays - 0.5),
        (head + sill) / 2,
        -0.035,
        0.065,
        head - sill,
        0.14,
      );
  } else {
    m.box(wall, skin, 0, h / 2, -0.095, width, h, 0.19);
    for (let i = 1; i < bays; i++)
      m.box(wall, "#859098", width * (i / bays - 0.5), h / 2, 0, 0.009, h, 0.006);
    m.box(wall, trim, 0, 1.23, 0, width, 0.091, 0.029);
    m.box(wall, m.steel, 0, 1.16, 0, width, 0.013, 0.02);
    if (north && width > 1.8) {
      for (const y of [h - 0.36, h - 0.53])
        m.tube(wall, m.steel, 0, y, 0.082, 0.058, width).rotation.z = Math.PI / 2;
      for (let i = 0; i < bays; i++) {
        const x = width * ((i + 0.5) / bays - 0.5);
        m.box(wall, trim, x, h - 0.46, 0.088, 0.064, 0.41, 0.2);
        m.box(wall, "#29343c", x, h - 1.01, 0.045, 0.89, 0.44, 0.09);
        for (let j = -3; j <= 3; j++)
          m.box(wall, m.steel, x, h - 1.01 + j * 0.052, 0.1, 0.8, 0.021, 0.042).rotation.x = 0.46;
        m.box(wall, m.light(accent), x, h - 1.29, 0.04, 0.8, 0.028, 0.064);
      }
    }
  }
  m.box(wall, trim, 0, 0.082, 0, width, 0.164, 0.06);
  m.box(wall, m.steel, 0, 0.173, 0, width, 0.018, 0.055);
  m.box(wall, trim, 0, h - 0.084, 0, width, 0.168, 0.12);
  m.bake(wall);
  return window;
}

const palettes: Record<RoomZoneSpec["role"], [string, string, string, RoomLightingPreset]> = {
  prep: ["#fff3d8", "#efece2", "#357e88", "daylight"],
  synthesis: ["#b4b8b8", "#cdc9bd", "#ae6230", "warm-industrial"],
  kiln: ["#a09a92", "#ad9883", "#e66e2e", "warm-industrial"],
  cryo: ["#bbdef0", "#cfdfeb", "#2e86bf", "sterile-cool"],
  cleanroom: ["#dcfffa", "#e4f4f3", "#209f9b", "sterile-cool"],
  airlock: ["#cae2df", "#d9e9ec", "#0ba896", "sterile-cool"],
  pcr: ["#576b85", "#44556c", "#729fc8", "darkroom"],
  "nmr-shield": ["#545970", "#424b59", "#d28a46", "darkroom"],
  corridor: ["#8192a3", "#69798d", "#46bad6", "night-hub"],
};
export function roomPalette(r: RoomZoneSpec) {
  const [floor, wall, accent, lighting] = palettes[r.role];
  return {
    floorColor: r.floorColor ?? floor,
    wallColor: r.wallColor ?? wall,
    accent,
    lighting: r.lighting ?? lighting,
  };
}

export function suiteLighting(m: LabModels, roof: T.Group, room: T.Group, r: RoomZoneSpec) {
  const { lighting } = roomPalette(r),
    w = r.maxX - r.minX,
    d = r.maxZ - r.minZ;
  const dark = lighting === "darkroom",
    hub = lighting === "night-hub",
    hot = lighting === "warm-industrial",
    clean = lighting === "sterile-cool";
  const color = hot
    ? "#ffb368"
    : dark
      ? "#799ce5"
      : hub
        ? "#64ccff"
        : clean
          ? "#b4f3ff"
          : "#fff8e9";
  const lamp = m.finish("diffuser/" + lighting, {
    color,
    emissive: color,
    emissiveIntensity: dark ? 1.15 : 2.7,
  });
  const x = (r.maxX + r.minX) / 2,
    z = (r.maxZ + r.minZ) / 2,
    h = r.height ?? 4;
  const fill = new T.PointLight(
    color,
    dark ? 3 : hub ? 12 : hot ? 25 : clean ? 21 : 17,
    Math.min(w, d) * 0.88 + 1.6,
    1.65,
  );
  fill.position.set(x, h - 0.72, z);
  room.add(fill);
  const grid = group(roof, x, h - roof.position.y, z);
  m.box(grid, dark || hub ? "#283543" : hot ? "#988e7e" : "#e4e8e9", 0, 0.05, 0, w, 0.1, d);
  for (let i = 1; i < Math.round(w); i++)
    m.box(grid, "#788994", w * (i / Math.round(w) - 0.5), 0, 0, 0.014, 0.016, d);
  for (let i = 1; i < Math.round(d); i++)
    m.box(grid, "#788994", 0, 0, d * (i / Math.round(d) - 0.5), w, 0.016, 0.014);
  for (const side of [-1, 1]) {
    if (hub) {
      m.box(grid, "#293849", side * (w / 2 - 0.22), -0.08, 0, 0.43, 0.16, d);
      m.box(grid, lamp, side * (w / 2 - 0.47), -0.036, 0, 0.089, 0.07, d);
      m.box(grid, lamp, 0, -0.036, side * (d / 2 - 0.34), w - 0.96, 0.07, 0.089);
      continue;
    }
    if (hot) {
      m.tube(grid, m.steel, side * 0.41 * w, -0.21, 0, 0.154, d).rotation.x = Math.PI / 2;
      for (let i = -2; i <= 2; i++)
        m.tube(grid, "#464a4c", side * 0.41 * w, -0.21, d * i * 0.19, 0.173, 0.046).rotation.x =
          Math.PI / 2;
    }
    for (const row of [-1, 0, 1]) {
      const fixture = group(grid, side * w * 0.223, -0.027, row * d * 0.324);
      if (hot) {
        m.tube(fixture, m.steel, 0, -0.18, 0, 0.026, 0.4);
        m.tube(fixture, "#454548", 0, -0.47, 0, 0.155, 0.23, 0.356);
        m.tube(fixture, lamp, 0, -0.588, 0, 0.322, 0.018);
      } else if (dark) {
        m.tube(fixture, "#131c2a", 0, 0, 0, 0.194, 0.08);
        m.tube(fixture, lamp, 0, -0.042, 0, 0.118, 0.01);
      } else {
        m.box(fixture, m.steel, 0, 0, 0, 1.5, 0.064, clean ? 0.93 : 0.42);
        if (clean) {
          m.box(fixture, "#576577", 0, -0.034, 0, 1.38, 0.012, 0.72);
          for (let j = -7; j <= 7; j++)
            m.box(fixture, "#c5d9dc", 0, -0.046, j * 0.045, 1.36, 0.018, 0.021);
        }
        for (const s of [-1, 1])
          m.box(
            fixture,
            lamp,
            0,
            -0.045,
            s * (clean ? 0.4 : 0.092),
            1.41,
            0.027,
            clean ? 0.07 : 0.145,
          );
      }
    }
  }
  m.bake(grid);
  grid.traverse((o) => (o.castShadow = false));
}
