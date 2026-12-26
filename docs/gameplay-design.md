# Overlab（胡闹实验室）— Gameplay & 3D Architecture Design

## Vision

**Overlab** is an immediately playable, public-facing 3D cooperative laboratory game showcasing real architectural scientific instruments (powered by **LabReplica / ScienceOL**) in an Overcooked-style high-energy workflow.

- **Direct-Entry 3D Showcase**: Opens directly into a live, native-Retina 3D modern daylight laboratory with 360° drag-to-orbit inspection, live bay switching, campaign star tracking, and instant launch (`Space`).
- **Four Signature Laboratory Bays (All 4 Live)**:
  - **Bay 01 (`organic-01`) — 有机合成舱**: Liquid-liquid extraction, heated magnetic esterification, vacuum rotary evaporation, photoredox catalysis, 6-axis robotic delivery arm, and full chemical safety loop.
  - **Bay 02 (`inorganic-02`) — 无机极温室**: Benchtop muffle furnace sintering, liquid-nitrogen cryo-dewar quenching, dual-port inert glovebox synthesis, and RF plasma annealing.
  - **Bay 03 (`bio-03`) — 生物荧光间**: Refrigerated 24-place microcentrifuge, 3-deck automated pipetting robot, motorized drawer qPCR thermal cycler, and gel-doc fluorescence imaging.
  - **Bay 04 (`robot-04`) — 智控机械臂舱**: Modular HPLC stack, benchtop NMR spectrometer, ATR-FTIR spectrometer, overhead-gantry gas chromatograph, and dual collaborative 6-axis robotic arms.

## Core Loop & Controls

- **Modes**: Solo (`solo`), Solo-Dual (`solo-dual`, `Tab`/`Q` switch), Local 2P Co-op (`coop-local`, P1 `WASD + Space + F`, P2 `Arrows + Enter + .`) + Gamepad support.
- **Cameras**: Seamless `V` toggle between **Third-Person Follow Cam** (default for solo / solo-dual) and **Free-3D Orbit Cam** (default for 2P co-op), with drag-to-orbit, scroll-to-zoom, camera-relative movement, and 3D raycast click/right-click.
- **Precision Throwing**: Press `F` / right-click to toss glassware across benches — precision load into processors (`+10`), robot-belt slam-dunk delivery (`+15`), teammate catch, or floor shatter.
- **Campaign & Save Portability**: Tracks best score, 3-star rating, best streak, play count, and discovered scientific accidents across all 4 bays with Base64 export/import in the Campaign Archive modal.

## Bay 01: Organic Synthesis (`organic-01`)

| Item                     | Role                                       | Chemical Color              |
| ------------------------ | ------------------------------------------ | --------------------------- |
| 粗合成液 (`crude`)       | Source — crude acid/organic mixture        | Deep Ocean Teal (`#247a8c`) |
| 光敏催化剂 (`catalyst`)  | Source — organometallic photocatalyst      | Vivid Violet (`#7b46c4`)    |
| 无水醇液 (`amber`)       | Source — volatile anhydrous alcohol        | Honey Amber (`#d98218`)     |
| 高纯萃取液 (`extract`)   | `crude → extractor` (+75)                  | Emerald Teal (`#19a88e`)    |
| 琥珀酯 (`ester`)         | `crude + amber → stirrer` (+115, volatile) | Liquid Gold (`#e59a1a`)     |
| 旋蒸结晶 (`crystal`)     | `extract → rotavap` (+135, volatile)       | Icy Quartz (`#dff4ff`)      |
| 光催化产物 (`photoglow`) | `extract + catalyst → photoreactor` (+150) | Luminous Indigo (`#7e4ce8`) |

## Bay 02: Inorganic Extreme Temperature (`inorganic-02`)

| Item                           | Role                                          | Color                     |
| ------------------------------ | --------------------------------------------- | ------------------------- |
| 陶瓷前驱粉 (`precursor`)       | Source — ceramic precursor powder             | Terracotta (`#c27d52`)    |
| 稀土掺杂剂 (`dopant`)          | Source — moisture-sensitive rare-earth dopant | Emerald Mint (`#34d399`)  |
| 液氮冷媒 (`ln2`)               | Source — -196°C liquid nitrogen coolant       | Cryo Sky (`#38bdf8`)      |
| 烧结陶瓷坯 (`ceramic`)         | `precursor → furnace` (+80, volatile)         | Kiln Orange (`#e85d2a`)   |
| 稀土掺杂锭 (`doped_ingot`)     | `precursor + dopant → glovebox` (+115)        | Inert Jade (`#10b981`)    |
| 超导晶体 (`superconductor`)    | `ceramic + ln2 → cryo_dewar` (+145)           | Cryo Cyan (`#38bdf8`)     |
| 量子闪烁晶 (`quantum_crystal`) | `doped_ingot + ln2 → plasma` (+165, volatile) | Plasma Violet (`#a855f7`) |

## Bay 03: Bio Fluorescence Cleanroom (`bio-03`)

| Item                         | Role                                       | Color                      |
| ---------------------------- | ------------------------------------------ | -------------------------- |
| 活体菌液 (`cell_stock`)      | Source — live bacterial culture            | Bio Emerald (`#10b981`)    |
| 荧光引物 (`primer`)          | Source — fluorescent probe/primer          | Luminous Cyan (`#06b6d4`)  |
| 裂解缓冲液 (`buffer`)        | Source — cell lysis buffer                 | Reagent Violet (`#a855f7`) |
| 高纯菌体沉淀 (`pellet`)      | `cell_stock → centrifuge` (+80)            | Emerald (`#10b981`)        |
| 裂解微孔板 (`aliquot`)       | `cell_stock + buffer → pipettor` (+110)    | Bio Teal (`#2dd4bf`)       |
| 定量扩增产物 (`amplicon`)    | `aliquot + primer → qpcr` (+150, volatile) | Electric Cyan (`#22d3ee`)  |
| 荧光检定图谱 (`fluor_assay`) | `pellet + primer → imager` (+145)          | Mint Glow (`#34d399`)      |

## Bay 04: Smart Robot Arm & Analytical Hub (`robot-04`)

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

- Every bay models authentic domain-specific hazards (flammable alcohol flash ignition, LN₂-in-furnace thermal shock explosion, unlysed aerosol foaming in qPCR, unpurified sample NMR quench / GC carbonization, thermal/RF runaway, and dry-burnout fires).
- **Correct Emergency Protocol**: Put out fires strictly with the **CO₂ Fire Extinguisher** (`灭火器柜`); blot liquid floor spills **empty-handed with absorbent pads**.

## Characters (Industrial Cleanroom Specialists)

Four cleanroom specialist trim groups (`cat` 琥珀组, `calico` 翡翠组, `berry` 钴蓝组, `plum` 紫晶组) featuring matte ceramic cleanroom helmets, smoked curved panoramic visors, tailored architectural lab coats, and articulated nitrile gloves.

## Verification

- `vp check` (Oxfmt + Oxlint + TypeScript)
- `vp test` (Vitest headless engine, hazard, multi-bay discipline, save, and 4-bay level-validation bot suite)
- `vp build` (Rolldown production bundle)
