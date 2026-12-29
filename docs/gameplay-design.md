# Overlab（胡闹实验室）— Gameplay & 3D Architecture Design

## Vision

**Overlab** is a **Direction A Architectural Cinema** first-person interactive 3D laboratory sandbox built with Three.js, `cannon-es` rigid-body physics, and articulated **LabReplica / ScienceOL** scientific instruments.

- **Direct-Entry 3D Showcase**: Opens straight into a live, native-Retina architectural laboratory suite with 360° drag-to-orbit inspection, instant bay switching, completion and alert-severity archive tracking, and one-press entry (`Space`).
- **Four Differentiated Multi-Room Architectural Suites (2–3 Rooms Each)**:
  - **Bay 01 (`organic-01`) — 阳光有机合成套间 (`atrium`, 2-room L-shape)**:
    - _阳光备料与萃取间 (`prep`, daylight)_ + _排风合成与旋蒸间 (`synthesis`, warm-industrial, fume-zone)_ connected by a sliding glass door (`door_org_main`).
    - Features ethyl acetate liquid-liquid extraction, fume-hood exhaust interlock (`fume_hood`), heated reflux esterification, vacuum rotary evaporation with authentic bumping physics, and blue-violet photoredox catalysis.
  - **Bay 02 (`inorganic-02`) — 极温材料三区车间 (`split-kiln`, 3-room stepped workshop)**:
    - _惰气配料手套箱间 (`glove_room`)_ → _1200℃ 高温烧结车间 (`kiln_hall`, 4.8m high bay)_ → _深冷超导与等离子室 (`cryo_lab`)_ joined by refractory fire doors and a pass-through hatch.
    - Features argon valve interlock (`argon_valve`), reactive rare-earth Class D metal fires requiring dry fire sand (`fire_sand`, CO₂ ineffective), cooled YBCO Meissner levitation verification (`analysis` sign-off at `cryo_dewar`), and low-pressure RF plasma surface activation.
  - **Bay 03 (`bio-03`) — 单向 PCR 生物洁净套间 (`cleanroom-suite`, 3-room unidirectional suite)**:
    - _冷链试剂准备间 (`prep`)_ → _生物安全制备间 (`cleanroom`)_ → _扩增与暗箱成像间 (`pcr`, darkroom)_ with an air-shower airlock (`door_bio_airlock`) and pass-through window.
    - Enforces unidirectional PCR workflow (`reverseContamination` alert if `amplicon` is carried backwards into `prep`/`cleanroom`), mandatory empty-handed centrifuge counterbalancing (`requiresBalance`), biosafety cabinet airflow interlock (`bsc_switch`), non-combustible 4℃-hold qPCR, and amplified-product Gel Doc fluorescence sign-off (`analysis`).
  - **Bay 04 (`robot-04`) — 智控分析与核磁屏蔽中枢 (`radial-hub`, 3-room analytical & shielded NMR cluster)**:
    - _样品前处理间 (`prep`)_ → _智控色谱与光谱长廊 (`corridor`, night-hub)_ → _强磁屏蔽核磁室 (`nmr_room`, darkroom, magnetic shield door `door_rob_nmr`)_.
    - Features preparative HPLC, direct neat-sample ATR-FTIR sign-off (`analysis`, no liquid standard needed), collaborative central robot hub & power breaker overclock, 300℃ GC-FID quantitative sign-off (`analysis`), and a ferromagnetic projectile hazard (`magneticHazard`) if a steel CO₂ extinguisher is carried into the shielded NMR room.

## Dual-Path Sandbox Gameplay (Alert-Only Telemetry, Zero Monetary Invoices)

Overlab has no countdown timer pressure and no RMB monetary invoices — every bay supports two intertwined playstyles at any time:

1. **5 Curated Precision Experiments**: Follow the collapsible top-left Experiment Checklist to complete 5 scientifically grounded protocols (combining physical synthesis deliveries and on-instrument analytical report sign-offs), assisted by safety interlocks, counterbalance checks, station skill QTEs, and live guidance.
2. **Freeform Physics & Chaos Sandbox**: Intentionally bypass safety interlocks, misload incompatible reagents, test reverse PCR contamination, walk a steel CO₂ cylinder into the NMR room, drop glassware anywhere (`G`), hurl flasks or extinguishers (`F`), or sprint across chemical spills and LN₂ frost to trigger slip-and-fling wipeouts. Every incident drives a live **0–5★ Safety Alert Level** (`alertPoints` thresholds `[15, 45, 90, 150, 220]`), **Integrity / Cleanliness** telemetry, and an incident log on session finish — never a monetary fine.

## Physics, Rendering & Expressive Specialists

- **Rigid-Body Physics (`cannon-es`)**: `src/physics/labPhysics.ts` simulates multi-room outer hulls, exterior L-notch void colliders, interior partitions, physical dropped items, bench/floor placement (`G`), ballistic throws (`F`), shattering glassware shards, and explosion/magnetic impulses.
- **Architectural Cinema Rendering**: Native-resolution WebGL2 rendering with per-room heights, lighting presets (`daylight`, `warm-industrial`, `sterile-cool`, `darkroom`, `night-hub`), animated sliding/fire/airlock/magnetic doors, borosilicate glass/liquid shaders, and pooled fire/vapor/cryo-ice/CO₂/sand VFX.
- **Expressive Cleanroom Specialists**: Four cleanroom trim presets (`cat` 琥珀组, `calico` 翡翠组, `berry` 钴蓝组, `plum` 紫晶组) featuring ceramic cleanroom helmets, panoramic smoked visors, tailored lab coats, animated locomotion/slip reactions, and a dedicated first-person articulated hand/tool viewmodel.

## Cameras & Controls

- **First-Person Primary Camera (`first-person`)**: Default play camera for `solo` and `solo-dual`. Click the 3D viewport to engage pointer-lock mouse-look with center reticle targeting (left-click interact/hold-skill, right-click throw, `Esc` to unlock).
- **Overview Camera (`orbit`)**: Press **`V`** anytime to toggle cleanly between **First-Person** and **Overview (`orbit`)** (default for `coop-local`, with drag-to-orbit, scroll-to-zoom, and 3D raycast click-to-walk / right-click throw). URL parameters support `?bay=<id>&cam=first-person|orbit`.
- **Modes & Bindings**:
  - **Solo**: `WASD` move, `Space` jump & climb onto benches, `E` interact / toggle safety switch / counterbalance / sign off report / pour / return tool / pick up / blot spill, `Left-Click / Q` (alias `U`) use held tool (spray CO₂ or spread fire sand), `G` precision place, `R` rotate placement / restock empty reagent, `F` / `Right-Click` throw & slide across benches, `I` toggle Inspect Mode / Quick-Spec manual card, `Shift` sprint (slips on liquid spills or LN₂ frost!), `V` toggle First-Person / Overview, `H` Lab Manual, `Esc` pause.
  - **Solo-Dual**: Adds `Tab` to switch between two specialists.
  - **Local 2P Co-op**: P1 `WASD + Space jump + E interact + Q tool + G place + F throw + Left Shift`, P2 `Arrows + '/Numpad0 jump + Enter/Slash interact + ; tool + M/, place + . throw + Right Shift`, plus Gamepad support.
- **Archive & Save Portability**: Persists per-bay research completion, peak safety alert stars, and discovered scientific accidents with Base64 export/import.

## Scientifically Grounded Bay Recipes & Discipline Matrix

### Bay 01: Organic Synthesis Suite (`organic-01`, 2 Rooms)

| Item                     | Role & Mode                                                         | Chemical Color              |
| ------------------------ | ------------------------------------------------------------------- | --------------------------- |
| 粗合成液 (`crude`)       | Source (`prep`) — crude aqueous/organic mixture                     | Deep Ocean Teal (`#247a8c`) |
| 乙酸乙酯 (`solvent_org`) | Source (`prep`) — immiscible organic extraction solvent             | Clear Sky (`#60a5fa`)       |
| 无水乙醇 (`amber`)       | Source (`synthesis`) — anhydrous ethanol                            | Honey Amber (`#d98218`)     |
| 光敏催化剂 (`catalyst`)  | Source (`synthesis`) — photoredox catalyst                          | Vivid Violet (`#7b46c4`)    |
| 高纯萃取液 (`extract`)   | Synthesis: `crude + solvent_org → extractor` (+85)                  | Emerald Teal (`#19a88e`)    |
| 琥珀酯 (`ester`)         | Synthesis (`fume_hood`): `crude + amber → stirrer` (+115, volatile) | Liquid Gold (`#e59a1a`)     |
| 旋蒸结晶 (`crystal`)     | Synthesis (`fume_hood`): `extract → rotavap` (+145, volatile)       | Icy Quartz (`#dff4ff`)      |
| 光催化产物 (`photoglow`) | Synthesis: `extract + catalyst → photoreactor` (+160)               | Luminous Indigo (`#7e4ce8`) |

### Bay 02: Inorganic Extreme-Temperature Workshop (`inorganic-02`, 3 Rooms)

| Item                                | Role & Mode                                                                     | Color                     |
| ----------------------------------- | ------------------------------------------------------------------------------- | ------------------------- |
| YBCO 陶瓷前驱粉 (`precursor`)       | Source (`glove_room`) — ceramic precursor powder                                | Terracotta (`#c27d52`)    |
| 稀土掺杂剂 (`dopant`)               | Source (`glove_room`) — air/moisture-reactive rare-earth dopant                 | Emerald Mint (`#34d399`)  |
| 液氮冷媒 (`ln2`)                    | Source (`cryo_lab`) — -196℃ liquid nitrogen                                     | Cryo Sky (`#38bdf8`)      |
| 烧结陶瓷坯 (`ceramic`)              | Synthesis: `precursor → furnace` (+80, volatile)                                | Kiln Orange (`#e85d2a`)   |
| 稀土掺杂锭 (`doped_ingot`)          | Synthesis (`argon_valve`): `precursor + dopant → glovebox` (+120)               | Inert Jade (`#10b981`)    |
| 超导悬浮验证报告 (`superconductor`) | **Analysis**: `ceramic + ln2 → cryo_dewar` (+150, Meissner levitation sign-off) | Cryo Cyan (`#38bdf8`)     |
| 稀土闪烁陶瓷 (`quantum_crystal`)    | Synthesis: `doped_ingot → plasma` (+155, volatile, low-pressure RF activation)  | Plasma Violet (`#a855f7`) |

### Bay 03: Unidirectional PCR Cleanroom Suite (`bio-03`, 3 Rooms)

| Item                             | Role & Mode                                                                               | Color                      |
| -------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------- |
| 活体菌液 (`cell_stock`)          | Source (`prep`) — live bacterial culture                                                  | Bio Emerald (`#10b981`)    |
| 裂解纯化液 (`buffer`)            | Source (`prep`) — lysis & purification buffer                                             | Reagent Violet (`#a855f7`) |
| 荧光探针引物 (`primer`)          | Source (`prep`) — fluorescent probe/primer                                                | Luminous Cyan (`#06b6d4`)  |
| 高纯菌体沉淀 (`pellet`)          | Synthesis (`requiresBalance`): `cell_stock → centrifuge` (+85)                            | Emerald (`#10b981`)        |
| 核酸模板微孔板 (`aliquot`)       | Synthesis (`bsc_switch`): `pellet + buffer → pipettor` (+120)                             | Bio Teal (`#2dd4bf`)       |
| PCR 扩增产物 (`amplicon`)        | Synthesis: `aliquot + primer → qpcr` (+155, 4℃ hold, no reverse carry to prep/cleanroom!) | Electric Cyan (`#22d3ee`)  |
| 荧光条带检定报告 (`fluor_assay`) | **Analysis**: `amplicon → imager` (+165, 420 bp band sign-off)                            | Mint Glow (`#34d399`)      |

### Bay 04: Analytical Hub & Shielded NMR Suite (`robot-04`, 3 Rooms)

| Item                             | Role & Mode                                                          | Color                    |
| -------------------------------- | -------------------------------------------------------------------- | ------------------------ |
| 未知原样 (`raw_sample`)          | Source (`prep`) — unpurified analytical sample                       | Cobalt Blue (`#3b82f6`)  |
| 氘代溶剂 CDCl₃ (`solvent_d`)     | Source (`prep`) — deuterated NMR lock solvent                        | Amber Gold (`#f59e0b`)   |
| 内标校准液 (`standard`)          | Source (`prep`) — quantitative GC internal standard                  | Rose Magenta (`#ec4899`) |
| 色谱纯馏分 (`fraction`)          | Synthesis: `raw_sample → hplc` (+85)                                 | Sky Blue (`#60a5fa`)     |
| ATR-FTIR 红外报告 (`ir_profile`) | **Analysis**: `raw_sample → ftir` (+115, neat diamond-ATR sign-off)  | Pink (`#f472b6`)         |
| ¹H NMR 骨架报告 (`nmr_spectrum`) | **Analysis**: `fraction + solvent_d → nmr` (+160, shielded NMR room) | Gold (`#fbbf24`)         |
| GC-FID 定量报告 (`gc_report`)    | **Analysis**: `fraction + standard → gc_gantry` (+165, volatile)     | Cyan (`#38bdf8`)         |

## Scientifically Grounded Lab Safety & Hazards

- **Safety Interlocks (`safety_control`)**: Turning on `fume_hood`, `argon_valve`, and `bsc_switch` before running controlled reactions prevents exposure/oxidation alerts.
- **Centrifuge Counterbalancing (`requiresBalance`)**: Loading `cell_stock` into `centrifuge` pauses until the operator inserts a counterweight tube empty-handed (`E`).
- **Fire Media Matching (`extinguisher` vs `sand_bucket`)**: CO₂ extinguishes electrical and organic solvent fires without residue, whereas Class D reactive rare-earth metal fires (`fireKind: "metal"`) resist CO₂ and require dry fire sand (`fire_sand`).
- **Spatial Domain Rules**: Unidirectional PCR flow prevents carrying `amplicon` backwards into `prep`/`cleanroom` (`reverseContamination`); carrying ferromagnetic steel CO₂ cylinders into `nmr_room` triggers a violent magnetic projectile impact (`magneticHazard`).
- **Realistic Non-Combustible Faults**: Pure ethanol in a rotary evaporator causes evaporation waste rather than an explosion; over-vacuuming triggers authentic Bumping; idle qPCR holds safely at 4℃; unpurified samples in NMR cause paramagnetic shim-lock failure rather than spontaneous combustion.

## Verification

- `vp check` (Oxfmt + Oxlint + TypeScript)
- `vp test` (Vitest headless engine, hazard, multi-bay discipline, multi-room/science, physics, save, and 4-bay level-validation bot suite)
- `vp build` (Rolldown production bundle)
