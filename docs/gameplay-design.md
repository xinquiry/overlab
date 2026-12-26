# Overlab（胡闹实验室）— Gameplay & 3D Architecture Design

## Vision

**Overlab** is an immediately playable, public-facing 3D cooperative laboratory game showcasing real architectural scientific instruments (powered by **LabReplica / ScienceOL**) in an Overcooked-style high-energy workflow.

- **Direct-Entry 3D Showcase**: Opens directly into a live, native-Retina 3D modern daylight laboratory with 360° drag-to-orbit inspection and instant launch (`Space`).
- **Four Signature Laboratory Bays** (Stage 01 live as complete vertical slice; Bays 02–04 planned):
  - **Bay 01 (`organic-01`) — 有机合成舱** (_Live_): Liquid-liquid extraction, heated magnetic esterification, vacuum rotary evaporation, photoredox catalysis, 6-axis robotic delivery arm, and full chemical safety loop.
  - **Bay 02 (`inorganic-02`) — 无机极温室** (_Planned_): Sintering furnace, liquid-nitrogen dewar cooling, glovebox transfer.
  - **Bay 03 (`bio-03`) — 生物荧光间** (_Planned_): Automated pipetting deck, motorized qPCR drawer, cleanroom air-shower relay.
  - **Bay 04 (`robot-04`) — 智控机械臂舱** (_Planned_): Multi-arm collaboration, benchtop NMR, power-overload recovery.

## Core Loop & Controls

- **Modes**: Solo (`solo`), Solo-Dual (`solo-dual`, `Tab`/`Q` switch), Local 2P Co-op (`coop-local`, P1 `WASD + Space + F`, P2 `Arrows + Enter + .`) + Gamepad support.
- **Cameras**: Seamless `V` toggle between **Third-Person Follow Cam** (default for solo / solo-dual) and **Free-3D Orbit Cam** (default for 2P co-op), with drag-to-orbit, scroll-to-zoom, camera-relative movement, and 3D raycast click/right-click.
- **Precision Throwing**: Press `F` / right-click to toss glassware across benches — precision load into processors (`+10`), robot-belt slam-dunk delivery (`+15`), teammate catch, or floor glass shatter.

## Bay 01: Organic Synthesis (`organic-01`)

### Reagents & Products

| Item                     | Role                                                            | Chemical Color              |
| ------------------------ | --------------------------------------------------------------- | --------------------------- |
| 粗合成液 (`crude`)       | Source — crude acid/organic mixture                             | Deep Ocean Teal (`#247a8c`) |
| 光敏催化剂 (`catalyst`)  | Source — organometallic photocatalyst                           | Vivid Violet (`#7b46c4`)    |
| 无水醇液 (`amber`)       | Source — volatile anhydrous alcohol (flammable, water-miscible) | Honey Amber (`#d98218`)     |
| 高纯萃取液 (`extract`)   | `crude → extractor` (+75)                                       | Emerald Teal (`#19a88e`)    |
| 琥珀酯 (`ester`)         | `crude + amber → stirrer` (+115, volatile)                      | Liquid Gold (`#e59a1a`)     |
| 旋蒸结晶 (`crystal`)     | `extract → rotavap` (+135, volatile, solid)                     | Icy Quartz (`#dff4ff`)      |
| 光催化产物 (`photoglow`) | `extract + catalyst → photoreactor` (+150)                      | Luminous Indigo (`#7e4ce8`) |

### Scientifically Grounded Lab Safety & Hazards

- **Flammable Alcohol Ignition**: Loading volatile `无水醇液` into the heated `rotavap` or high-intensity `photoreactor` triggers flash explosion, fire, and an amber spill.
- **Catalytic Decomposition & Crude Bumping**: Incompatible `光敏催化剂`, unwashed `粗合成液`, or water-miscible alcohol in `extractor` causes color-matched exothermic foaming & floor spills.
- **Vacuum Rotary Evaporation Bumping**: Over-ramping vacuum/bath temperature in `rotavap`'s hold QTE causes realistic bumping (spilling the emerald feed liquid); leaving finished `旋蒸结晶` or heated `琥珀酯` unattended on heat causes dry-overheat ignition.
- **Benign Mismatches**: Already-loaded valid inputs or inert finished products are safely rejected with informative tips rather than exploding nonsensically.
- **Correct Emergency Protocol**: Put out fires strictly with the **CO₂ Fire Extinguisher** (`灭火器柜`); blot liquid floor spills **empty-handed with absorbent pads** (spraying solvent puddles with high-pressure CO₂ is rejected with a safety warning).

## Characters (Industrial Cleanroom Specialists)

Four cleanroom specialist trim groups (`cat` 琥珀组, `calico` 翡翠组, `berry` 钴蓝组, `plum` 紫晶组) featuring matte ceramic cleanroom helmets, smoked curved panoramic visors, tailored architectural lab coats, and articulated nitrile gloves.

## Verification

- `vp check` (Oxfmt + Oxlint + TypeScript)
- `vp test` (Vitest headless engine, hazard, save, and level-validation bot suite)
- `vp build` (Rolldown production bundle)
