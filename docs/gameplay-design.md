# Overlab（胡闹实验室）— Gameplay & 3D Architecture Design

## Vision

**Overlab** is a **Direction A Architectural Cinema** first-person interactive 3D laboratory sandbox built with Three.js, `cannon-es` rigid-body physics, and articulated **LabReplica / ScienceOL** scientific instruments.

- **Direct-Entry 3D Showcase**: Opens straight into a live, native-Retina daylight architectural laboratory with 360° drag-to-orbit inspection, instant bay switching, completion/damage archive tracking, and one-press entry (`Space`).
- **Four Flagship Architectural Bays (All 4 Live)**:
  - **Bay 01 (`organic-01`) — 阳光有机合成室**: Sunlit organic atrium with liquid-liquid extraction, heated magnetic esterification, vacuum rotary evaporation, photoredox catalysis, and 6-axis robotic delivery.
  - **Bay 02 (`inorganic-02`) — 极温材料实验车间**: Split refractory-baffle dual-wing kiln/cryo bay pairing a 1200°C muffle furnace and RF plasma oven with a -196°C liquid-nitrogen cryo-dewar and dual-port inert glovebox.
  - **Bay 03 (`bio-03`) — 无菌生物洁净套间**: ISO glass-partition dual-room cleanroom suite with air-shower vestibule, refrigerated microcentrifuge, 3-deck automated pipetting station, motorized-drawer qPCR cycler, and gel-doc fluorescence imager.
  - **Bay 04 (`robot-04`) — 千万级智控分析中枢**: Radial analytical hub with central power breaker, modular HPLC stack, benchtop NMR spectrometer, ATR-FTIR spectrometer, overhead-gantry gas chromatograph, and dual collaborative 6-axis robotic arms.

## Dual-Path Sandbox Gameplay

Overlab has no countdown timer pressure — every bay supports two intertwined playstyles at any time:

1. **5 Curated Precision Experiments**: Follow the collapsible top-left Experiment Checklist to complete 5 discipline-authentic protocols, assisted by station skill QTEs and live guidance, earning a Pristine Scholar completion report (or a Dual Verdict Chaos Scholar report if you finish while wrecking the lab).
2. **GTA-Style Freeform Destruction**: Intentionally misload volatile reagents, overheat chambers, drop glassware anywhere (`G`), hurl flasks or heavy CO₂ fire extinguishers (`F`), blast CO₂ foam across benches, or sprint across chemical spills and LN₂ ice to trigger slip-and-fling wipeouts. Every incident drives a live **RMB Damage Invoice**, **0–5★ Alert Level**, room **Integrity / Cleanliness** telemetry, and an insurance-claim verdict card on session finish.

## Physics, Rendering & Expressive Specialists

- **Rigid-Body Physics (`cannon-es`)**: `src/physics/labPhysics.ts` simulates physical dropped items, bench/floor placement (`G`), ballistic throws (`F`) including heavy CO₂ extinguishers, shattering glassware shards, and collision impulses.
- **Architectural Cinema Rendering**: Native-resolution WebGL2 rendering with courtyard daylight, bay-specific architectural interiors, borosilicate glass/liquid shaders, procedural surface maps, and pooled fire/vapor/cryo-ice/CO₂ VFX.
- **Expressive Cleanroom Specialists**: Four cleanroom trim presets (`cat` 琥珀组, `calico` 翡翠组, `berry` 钴蓝组, `plum` 紫晶组) featuring ceramic cleanroom helmets, panoramic smoked visors, tailored lab coats, animated locomotion/slip reactions, and a dedicated first-person articulated hand/tool viewmodel.

## Cameras & Controls

- **First-Person Primary Camera (`first-person`)**: Default play camera for `solo` and `solo-dual`. Click the 3D viewport to engage pointer-lock mouse-look with center reticle targeting (left-click interact/hold-skill, right-click throw, `Esc` to unlock).
- **Overview Camera (`orbit`)**: Press **`V`** anytime to toggle cleanly between **First-Person** and **Overview (`orbit`)** (default for `coop-local`, with drag-to-orbit, scroll-to-zoom, and 3D raycast click-to-walk / right-click throw). URL parameters support `?bay=<id>&cam=first-person|orbit`.
- **Modes & Bindings**:
  - **Solo**: `WASD` move, `Space` jump & climb onto benches, `E` interact / pour / return extinguisher / pick up / blot spill, `Left-Click / Q` (alias `U`) use held tool (spray CO₂ extinguisher), `G` precision place, `R` rotate placement / restock empty reagent, `F` / `Right-Click` throw & slide across benches, `I` toggle Inspect Mode / Quick-Spec manual card, `Shift` sprint (slips on liquid spills or LN₂ ice!), `V` toggle First-Person / Overview, `H` Lab Manual, `Esc` pause.
  - **Solo-Dual**: Adds `Tab` to switch between two specialists.
  - **Local 2P Co-op**: P1 `WASD + Space jump + E interact + Q tool + G place + F throw + Left Shift`, P2 `Arrows + '/Numpad0 jump + Enter/Slash interact + ; tool + M/, place + . throw + Right Shift`, plus Gamepad support.
- **Archive & Save Portability**: Persists per-bay research completion, max RMB damage, peak alert stars, and discovered scientific accidents with Base64 export/import.

## Bay Recipes & Discipline Matrix

### Bay 01: Organic Synthesis (`organic-01`)

| Item                     | Role                                       | Chemical Color              |
| ------------------------ | ------------------------------------------ | --------------------------- |
| 粗合成液 (`crude`)       | Source — crude acid/organic mixture        | Deep Ocean Teal (`#247a8c`) |
| 光敏催化剂 (`catalyst`)  | Source — organometallic photocatalyst      | Vivid Violet (`#7b46c4`)    |
| 无水醇液 (`amber`)       | Source — volatile anhydrous alcohol        | Honey Amber (`#d98218`)     |
| 高纯萃取液 (`extract`)   | `crude → extractor` (+75)                  | Emerald Teal (`#19a88e`)    |
| 琥珀酯 (`ester`)         | `crude + amber → stirrer` (+115, volatile) | Liquid Gold (`#e59a1a`)     |
| 旋蒸结晶 (`crystal`)     | `extract → rotavap` (+135, volatile)       | Icy Quartz (`#dff4ff`)      |
| 光催化产物 (`photoglow`) | `extract + catalyst → photoreactor` (+150) | Luminous Indigo (`#7e4ce8`) |

### Bay 02: Inorganic Extreme Temperature (`inorganic-02`)

| Item                           | Role                                          | Color                     |
| ------------------------------ | --------------------------------------------- | ------------------------- |
| 陶瓷前驱粉 (`precursor`)       | Source — ceramic precursor powder             | Terracotta (`#c27d52`)    |
| 稀土掺杂剂 (`dopant`)          | Source — moisture-sensitive rare-earth dopant | Emerald Mint (`#34d399`)  |
| 液氮冷媒 (`ln2`)               | Source — -196°C liquid nitrogen coolant       | Cryo Sky (`#38bdf8`)      |
| 烧结陶瓷坯 (`ceramic`)         | `precursor → furnace` (+80, volatile)         | Kiln Orange (`#e85d2a`)   |
| 稀土掺杂锭 (`doped_ingot`)     | `precursor + dopant → glovebox` (+115)        | Inert Jade (`#10b981`)    |
| 超导晶体 (`superconductor`)    | `ceramic + ln2 → cryo_dewar` (+145)           | Cryo Cyan (`#38bdf8`)     |
| 量子闪烁晶 (`quantum_crystal`) | `doped_ingot + ln2 → plasma` (+165, volatile) | Plasma Violet (`#a855f7`) |

### Bay 03: Bio Fluorescence Cleanroom (`bio-03`)

| Item                         | Role                                       | Color                      |
| ---------------------------- | ------------------------------------------ | -------------------------- |
| 活体菌液 (`cell_stock`)      | Source — live bacterial culture            | Bio Emerald (`#10b981`)    |
| 荧光引物 (`primer`)          | Source — fluorescent probe/primer          | Luminous Cyan (`#06b6d4`)  |
| 裂解缓冲液 (`buffer`)        | Source — cell lysis buffer                 | Reagent Violet (`#a855f7`) |
| 高纯菌体沉淀 (`pellet`)      | `cell_stock → centrifuge` (+80)            | Emerald (`#10b981`)        |
| 裂解微孔板 (`aliquot`)       | `cell_stock + buffer → pipettor` (+110)    | Bio Teal (`#2dd4bf`)       |
| 定量扩增产物 (`amplicon`)    | `aliquot + primer → qpcr` (+150, volatile) | Electric Cyan (`#22d3ee`)  |
| 荧光检定图谱 (`fluor_assay`) | `pellet + primer → imager` (+145)          | Mint Glow (`#34d399`)      |

### Bay 04: Smart Robot Arm & Analytical Hub (`robot-04`)

| Item                        | Role                                               | Color                    |
| --------------------------- | -------------------------------------------------- | ------------------------ |
| 未知原样 (`raw_sample`)     | Source — unpurified analytical sample              | Cobalt Blue (`#3b82f6`)  |
| 氘代溶剂 (`solvent_d`)      | Source — deuterated NMR solvent                    | Amber Gold (`#f59e0b`)   |
| 内标校准液 (`standard`)     | Source — quantitative internal standard            | Rose Magenta (`#ec4899`) |
| 色谱纯馏分 (`fraction`)     | `raw_sample → hplc` (+85)                          | Sky Blue (`#60a5fa`)     |
| 红外指纹谱 (`ir_profile`)   | `raw_sample + standard → ftir` (+120)              | Pink (`#f472b6`)         |
| 核磁解析谱 (`nmr_spectrum`) | `fraction + solvent_d → nmr` (+160, volatile)      | Gold (`#fbbf24`)         |
| 气相定量报告 (`gc_report`)  | `fraction + standard → gc_gantry` (+165, volatile) | Cyan (`#38bdf8`)         |

## Scientifically Grounded Lab Safety & Hazards

- Every bay models authentic domain-specific hazards (flammable alcohol flash ignition, LN₂-in-furnace thermal shock explosion, unlysed aerosol foaming in qPCR, unpurified sample NMR quench / GC carbonization, thermal/RF runaway, power overload, and dry-burnout fires).
- **Emergency Protocol**: Extinguish fires with the **CO₂ Fire Extinguisher** (`灭火器柜`); wipe liquid spills **empty-handed with absorbent pads** before sprinting through them.

## Verification

- `vp check` (Oxfmt + Oxlint + TypeScript)
- `vp test` (Vitest headless engine, hazard, multi-bay discipline, save, and 4-bay level-validation bot suite)
- `vp build` (Rolldown production bundle)
