import {
  EXTINGUISHER_ITEM_ID,
  SAND_ITEM_ID,
  getItemName,
  getStationSpec,
} from "./playerActions.ts";
import type {
  DisciplineDefinition,
  GuidanceState,
  LevelDefinition,
  PlayerState,
  RecipeDefinition,
  SkillConfig,
  StationState,
  WorldState,
} from "./types.ts";

export function computeSkillValue(station: StationState, skill: SkillConfig): number {
  if (skill.kind === "window") {
    const phase = (station.duration - station.left) % skill.cycleSeconds;
    const half = skill.cycleSeconds / 2;
    return 1 - Math.abs(phase / half - 1);
  }
  if (skill.kind === "hold") {
    return station.heat;
  }
  return station.taps / Math.max(1, skill.taps);
}

export function isInSkillZone(value: number, skill: SkillConfig): boolean {
  if (skill.kind === "window" || skill.kind === "hold") {
    return value >= skill.low && value <= skill.high;
  }
  return false;
}

export function canAssistStation(
  world: WorldState,
  player: PlayerState,
  stationId: string,
): boolean {
  const st = world.stations[stationId];
  return (
    world.mode === "running" &&
    player.stun <= 0 &&
    player.slipTimer <= 0 &&
    !player.hand &&
    !!st &&
    !st.onFire &&
    st.left > 0 &&
    player.nearestStation === stationId
  );
}

export function getRecipesForStation(
  discipline: DisciplineDefinition,
  stationType: string | undefined,
): RecipeDefinition[] {
  if (!stationType) return [];
  return Object.values(discipline.recipes).filter((r) => r.stationType === stationType);
}

export function canAcceptInput(
  candidateRecipes: readonly RecipeDefinition[],
  existingInputs: readonly string[],
  nextItem: string,
): RecipeDefinition[] {
  const combined = [...existingInputs, nextItem];
  return candidateRecipes.filter((recipe) => {
    if (recipe.ordered) return combined.every((item, i) => recipe.inputs[i] === item);
    const remaining = [...recipe.inputs];
    for (const item of combined) {
      const idx = remaining.indexOf(item);
      if (idx < 0) return false;
      remaining.splice(idx, 1);
    }
    return true;
  });
}

function emergencyGuidance(
  world: WorldState,
  level: LevelDefinition,
  player: PlayerState,
): GuidanceState | undefined {
  const burningStation = Object.values(world.stations).find((s) => s.onFire);
  if (burningStation) {
    const burnSpec = getStationSpec(level, burningStation.id);
    if (burningStation.fireKind === "metal") {
      if (player.hand === SAND_ITEM_ID) {
        return {
          targetStationId: burningStation.id,
          text: `快用消防黄沙覆盖扑灭${burnSpec?.label ?? "起火点"}的金属火！`,
          iconKey: "",
        };
      }
      if (player.hand === EXTINGUISHER_ITEM_ID) {
        const extSpec = level.stations.find((s) => s.kind === "extinguisher");
        if (extSpec) {
          return {
            targetStationId: extSpec.id,
            text: "金属/高温火 CO₂ 无效！先放回灭火器再去取消防黄沙",
            iconKey: player.hand,
          };
        }
      }
      if (player.hand) {
        const freeTray = level.stations.find(
          (s) => s.kind === "tray" && !world.stations[s.id]?.stash,
        );
        const dropSpot = freeTray ?? level.stations.find((s) => s.kind === "bin");
        if (dropSpot) {
          return {
            targetStationId: dropSpot.id,
            text: `金属/高温火情！先去${dropSpot.label}腾出手取消防黄沙`,
            iconKey: player.hand,
          };
        }
      }
      const sandSpec = level.stations.find((s) => s.kind === "sand_bucket");
      const sandSt = sandSpec ? world.stations[sandSpec.id] : undefined;
      if (sandSt && sandSt.stock <= 0) {
        if (world.players.some((p) => p.id !== player.id && p.hand === SAND_ITEM_ID)) {
          return {
            targetStationId: burningStation.id,
            text: "金属/高温火情！消防黄沙在队友手中，快配合扑灭火势",
            iconKey: "",
          };
        }
        if (world.droppedItems.some((d) => d.item === SAND_ITEM_ID)) {
          return {
            targetStationId: "",
            text: "金属/高温火情！消防沙桶已空，快去捡回场内的消防黄沙",
            iconKey: "",
          };
        }
        return {
          targetStationId: "",
          text: "金属/高温火情！消防沙桶已空，请找回场内消防黄沙",
          iconKey: "",
        };
      }
      if (sandSpec) {
        return {
          targetStationId: sandSpec.id,
          text: "金属/高温火情！CO₂ 无效，先去取消防黄沙",
          iconKey: "",
        };
      }
    }

    if (player.hand === EXTINGUISHER_ITEM_ID || player.hand === SAND_ITEM_ID) {
      return {
        targetStationId: burningStation.id,
        text: `快去扑灭${burnSpec?.label ?? "起火点"}的火！`,
        iconKey: "",
      };
    }
    if (player.hand) {
      const freeTray = level.stations.find(
        (s) => s.kind === "tray" && !world.stations[s.id]?.stash,
      );
      const dropSpot = freeTray ?? level.stations.find((s) => s.kind === "bin");
      if (dropSpot) {
        return {
          targetStationId: dropSpot.id,
          text: `仪器着火了！先去${dropSpot.label}腾出手拿灭火器`,
          iconKey: player.hand,
        };
      }
    }
    const extSpec = level.stations.find((s) => s.kind === "extinguisher");
    const extSt = extSpec ? world.stations[extSpec.id] : undefined;
    if (extSt && extSt.stock <= 0) {
      if (world.players.some((p) => p.id !== player.id && p.hand === EXTINGUISHER_ITEM_ID)) {
        return {
          targetStationId: burningStation.id,
          text: "仪器着火了！CO₂ 灭火器在队友手中，快配合扑灭火势",
          iconKey: "",
        };
      }
      if (world.droppedItems.some((d) => d.isExtinguisher)) {
        return {
          targetStationId: "",
          text: "仪器着火了！灭火器柜已空，快去捡回场内的 CO₂ 灭火器",
          iconKey: "",
        };
      }
      return {
        targetStationId: "",
        text: "仪器着火了！灭火器柜已空，请找回 CO₂ 灭火器",
        iconKey: "",
      };
    }
    if (extSpec) {
      return {
        targetStationId: extSpec.id,
        text: "仪器着火了！先去拿灭火器",
        iconKey: "",
      };
    }
    const sandSpec = level.stations.find((s) => s.kind === "sand_bucket");
    if (sandSpec) {
      return {
        targetStationId: sandSpec.id,
        text: "仪器着火了！先去取消防黄沙",
        iconKey: "",
      };
    }
  }

  if (player.hand === EXTINGUISHER_ITEM_ID) {
    return {
      targetStationId: level.stations.find((s) => s.kind === "extinguisher")?.id ?? "",
      text: "靠近灭火器柜按 E 归位 · 按 G 放下",
      iconKey: player.hand,
    };
  }

  if (player.hand === SAND_ITEM_ID) {
    return {
      targetStationId: level.stations.find((s) => s.kind === "sand_bucket")?.id ?? "",
      text: "靠近消防沙桶按 E 归位 · 按 G 放下",
      iconKey: player.hand,
    };
  }

  if (world.powerOverload) {
    const breakerSpec = level.stations.find((s) => s.kind === "breaker");
    if (breakerSpec) {
      return {
        targetStationId: breakerSpec.id,
        text: `⚡ 电网过载降速！快按${breakerSpec.label}抢修并触发超频`,
        iconKey: "",
      };
    }
  }
}

function skillGuidance(
  world: WorldState,
  discipline: DisciplineDefinition,
  player: PlayerState,
): GuidanceState | undefined {
  const localId = player.nearestStation;
  if (localId && canAssistStation(world, player, localId)) {
    const st = world.stations[localId];
    const skill = st?.stationType ? discipline.stationSkills[st.stationType] : undefined;
    if (st && skill) {
      let text = skill.hint;
      if (skill.kind === "hold" && player.holdingHeatStation === localId) {
        text = isInSkillZone(st.heat, skill)
          ? "现在松开！"
          : st.heat > skill.high
            ? "真空拉升过急！即将暴沸"
            : "继续按住，进绿区松开";
      } else if (skill.kind === "mash") {
        text = `再点或按 E ${Math.max(1, skill.taps - st.taps)} 次，加速${skill.verb}`;
      }
      return { targetStationId: localId, text, iconKey: "" };
    }
  }
}

function resolveOrderTarget(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  player: PlayerState,
  product: string,
): string {
  const processorFor = (recipe: RecipeDefinition) =>
    level.stations.find((s) => s.kind === "processor" && s.stationType === recipe.stationType);
  const missingSafetyFor = (recipe: RecipeDefinition): string => {
    if (!recipe.requiresSafetyStation) return "";
    const safetySt = world.stations[recipe.requiresSafetyStation];
    return safetySt && !safetySt.safetyEnabled ? safetySt.id : "";
  };

  if (player.hand) {
    const delivery = level.stations.find((s) => s.kind === "deliver");
    if (delivery && world.orders.some((o) => o.product === player.hand)) {
      const next = Object.values(discipline.recipes).find(
        (r) => r.output === product && r.inputs.includes(player.hand),
      );
      if (next) {
        const safetyId = missingSafetyFor(next);
        if (safetyId) return safetyId;
      }
      const processor = next && processorFor(next);
      const state = processor && world.stations[processor.id];
      return state && !state.ready && !state.needsBalance && state.left <= 0 && !state.onFire
        ? state.id
        : delivery.id;
    }

    const acceptingProcessors = level.stations.filter((spec) => {
      if (spec.kind !== "processor") return false;
      const state = world.stations[spec.id];
      if (!state || state.onFire || state.ready || state.needsBalance || state.left > 0) {
        return false;
      }
      const recipes = getRecipesForStation(discipline, spec.stationType);
      return canAcceptInput(recipes, state.input, player.hand).length > 0;
    });
    const processor =
      acceptingProcessors.find((spec) => {
        const state = world.stations[spec.id]!;
        const recipes = getRecipesForStation(discipline, spec.stationType);
        return canAcceptInput(recipes, state.input, player.hand).some((r) => r.output === product);
      }) ?? acceptingProcessors[0];
    if (processor) {
      const state = world.stations[processor.id]!;
      const recipes = getRecipesForStation(discipline, processor.stationType);
      const matching = canAcceptInput(recipes, state.input, player.hand);
      const targetRecipe = matching.find((r) => r.output === product) ?? matching[0];
      if (targetRecipe) {
        const safetyId = missingSafetyFor(targetRecipe);
        if (safetyId) return safetyId;
      }
      return state.id;
    }
    const tray = level.stations.find((s) => s.kind === "tray" && !world.stations[s.id]?.stash);
    return tray?.id ?? level.stations.find((s) => s.kind === "bin")?.id ?? "";
  }

  // Work back from the requested product to the first missing ingredient or safety toggle.
  const sourceFor = (item: string) =>
    level.stations.find((s) => s.kind === "source" && s.providesItem === item)?.id ?? "";
  const resolveStep = (item: string, depth = 0): string => {
    if (depth > 4) return "";
    const tray = Object.values(world.stations).find((s) => s.kind === "tray" && s.stash === item);
    if (tray) return tray.id;
    const recipe = discipline.recipes[item];
    if (!recipe) return sourceFor(item);
    const safetyId = missingSafetyFor(recipe);
    if (safetyId) return safetyId;
    const processor = processorFor(recipe);
    const state = processor && world.stations[processor.id];
    if (state) {
      if ((state.ready || state.needsBalance || state.left > 0) && state.out === item) {
        return state.id;
      }
      const missing = recipe.inputs.find((input) => !state.input.includes(input));
      if (missing) return resolveStep(missing, depth + 1);
    }
    return sourceFor(recipe.inputs[0] ?? item);
  };
  return resolveStep(product);
}

export function computeGuidance(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
): GuidanceState {
  const player = world.players.find((p) => p.id === world.activePlayerId) ?? world.players[0];
  if (!player) return { targetStationId: "", text: "", iconKey: "" };

  const urgent =
    emergencyGuidance(world, level, player) ?? skillGuidance(world, discipline, player);
  if (urgent) return urgent;

  const activeOrder =
    world.orders.find((o) => o.id === world.focusOrderId) ??
    (!player.hand
      ? world.orders.find((o) =>
          Object.values(world.stations).some(
            (s) =>
              (s.kind === "tray" && s.stash === o.product) ||
              (s.kind === "processor" && (s.ready || s.needsBalance) && s.out === o.product),
          ),
        )
      : undefined) ??
    world.orders[0];

  if (!activeOrder) return { targetStationId: "", text: "", iconKey: "" };

  const targetId = resolveOrderTarget(world, level, discipline, player, activeOrder.product);
  const targetSpec = getStationSpec(level, targetId);
  const targetState = targetId ? world.stations[targetId] : undefined;
  let text = "";

  if (targetState?.kind === "safety_control") {
    text = `先去开启${targetSpec?.safetyLabel ?? targetSpec?.label ?? "安全防护开关"}`;
  } else if (targetState?.kind === "sand_bucket") {
    text = `去${targetSpec?.label ?? "消防沙桶"}舀取消防黄沙`;
  } else if (targetState?.kind === "tray") {
    text = player.hand
      ? `先把${getItemName(discipline, player.hand)}放到${targetSpec?.label}`
      : `去${targetSpec?.label}取走${getItemName(discipline, targetState.stash)}`;
  } else if (targetState?.kind === "bin") {
    text = "暂存台已满，可回收手中物品";
  } else if (targetState?.kind === "deliver") {
    text = `把${getItemName(discipline, player.hand)}送到${targetSpec?.label ?? "机械臂交付"}`;
  } else if (targetState?.kind === "processor") {
    if (targetState.ready) {
      const readyRecipe =
        (targetState.activeRecipeId ? discipline.recipes[targetState.activeRecipeId] : undefined) ??
        discipline.recipes[targetState.out];
      text =
        readyRecipe?.mode === "analysis"
          ? `去${targetSpec?.label ?? ""}按 E 签发${getItemName(discipline, targetState.out)}检测报告`
          : `去${targetSpec?.label ?? ""}取走${getItemName(discipline, targetState.out)}`;
    } else if (targetState.needsBalance) {
      text = `空手按 E 为${targetSpec?.label ?? "离心机"}放入配平管并启动`;
    } else if (targetState.left > 0) {
      text = `${targetSpec?.label ?? ""}还需 ${Math.ceil(targetState.left)} 秒，也可先做别单`;
    } else {
      text = `把${getItemName(discipline, player.hand)}送到${targetSpec?.label ?? ""}`;
    }
  } else if (targetSpec?.kind === "source") {
    if (targetState && targetState.stock <= 0) {
      text = `${targetSpec.label}已用完，靠近按 R 或点击补领试剂`;
    } else {
      text = `${world.completed === 0 && world.elapsed < 1 ? "点击或走到原料台，" : "去原料台"}拿${targetSpec.label}`;
    }
  }

  return {
    targetStationId: targetId,
    text,
    iconKey: player.hand || targetSpec?.providesItem || "",
  };
}
