import { LEVELS } from "../content/levels/index.ts";
import type {
  DisciplineDefinition,
  IncidentEntry,
  LevelDefinition,
  WorldState,
} from "../engine/types.ts";
import {
  alertStarsHtml,
  escapeHtml,
  formatRmb,
  formatRmbCompact,
  formatTime,
  svgIcon,
} from "./markup.ts";

export interface IncidentSummaryRow {
  title: string;
  count: number;
  totalCost: number;
}

export function summarizeTopIncidents(
  incidents: readonly IncidentEntry[],
  limit = 5,
): IncidentSummaryRow[] {
  const grouped = new Map<string, IncidentSummaryRow>();
  for (const inc of incidents) {
    const prev = grouped.get(inc.title);
    if (prev) {
      prev.count++;
      prev.totalCost += inc.cost;
    } else {
      grouped.set(inc.title, { title: inc.title, count: 1, totalCost: inc.cost });
    }
  }
  return Array.from(grouped.values())
    .sort((a, b) => b.totalCost - a.totalCost)
    .slice(0, limit);
}

export function resolveDestroyerTitle(world: WorldState): string {
  const hasNmrIncident = world.incidents.some(
    (i) => i.stationId === "nmr" || i.title.includes("核磁") || i.title.includes("NMR"),
  );
  if (hasNmrIncident && world.damageCost >= 400_000) return "核磁终结者";
  if (world.damageCost >= 800_000) return "保险公司黑名单";
  if (world.shatteredCount >= 6) return "玻璃器皿粉碎机";
  if (world.hazardsTriggered >= 3 || world.firesActive > 0) return "高危爆燃艺术家";
  if (world.sprayedCount >= 4) return "CO₂ 暴风雪制造者";
  return "实验室拆迁专员";
}

export function renderEndReportHtml(
  world: WorldState,
  level: LevelDefinition,
  discipline: DisciplineDefinition,
  allLevels: readonly LevelDefinition[] = LEVELS,
): string {
  const doneCount = world.experiments.filter((e) => e.completed).length;
  const totalExp = world.experiments.length;
  const integrityName = level.disciplineId === "bio" ? "洁净度" : "完好度";
  const integrityVal = Math.round(world.integrity);
  const currentIdx = allLevels.findIndex((l) => l.id === level.id);
  const nextLevel = currentIdx >= 0 ? allLevels[(currentIdx + 1) % allLevels.length] : undefined;
  const nextBtn =
    nextLevel && nextLevel.id !== level.id
      ? `<button class="secondary" id="next-bay">切换下一实验舱（${nextLevel.code}）</button>`
      : "";

  const actionsHtml =
    `<div class="panel-actions">` +
    `<button class="primary" id="replay">${svgIcon("redo")}再来一次（恢复整洁）</button>` +
    `${nextBtn}` +
    `<button class="secondary" id="to-showcase">返回 3D 展厅</button>` +
    `</div>` +
    `<div class="sf-verdict-credit">OVERLAB SANDBOX · 3D Instruments by LabReplica</div>`;

  const topIncidents = summarizeTopIncidents(world.incidents, 5);
  const incidentsTableHtml =
    topIncidents.length > 0
      ? `<div class="invoice-lines">` +
        `<div class="invoice-lines-head"><span>事故明细项</span><span>定损估值</span></div>` +
        topIncidents
          .map(
            (item) =>
              `<div class="invoice-line"><span>${escapeHtml(item.title)}${
                item.count > 1 ? ` <em>×${item.count}</em>` : ""
              }</span><b>${formatRmb(item.totalCost)}</b></div>`,
          )
          .join("") +
        `</div>`
      : "";

  const slipSummary =
    (world.slipCount > 0 ? `　·　滑倒次数 ${world.slipCount} 次` : "") +
    (world.injuryCount > 0 ? `　·　送医抢救 ${world.injuryCount} 次` : "");

  // Case 1: Pristine Scholar
  if (world.researchCompleted && world.damageCost < 15_000) {
    const stampsHtml = world.experiments
      .map((exp) => {
        const shortName = exp.title.replace(/^\d+\s*·\s*/, "");
        return `<span class="scholar-stamp">${svgIcon("check")}${escapeHtml(shortName)}</span>`;
      })
      .join("");

    return (
      `<div class="report-card report-scholar">` +
      `<div class="sf-verdict-eyebrow">RESEARCH COMPLETION REPORT · BAY ${level.code}</div>` +
      `<div class="sf-verdict-badge badge-scholar">模范研究员 · 导师欣慰</div>` +
      `<h2>五项精密实验完美结题</h2>` +
      `<p class="report-lead">${escapeHtml(level.title)}全流程零重大事故交付，所有精密仪器完好如初。</p>` +
      `<div class="scholar-stamps">${stampsHtml}</div>` +
      `<div class="resultrow">` +
      `<div>结题用时<b>${formatTime(world.elapsed)}</b></div>` +
      `<div>实验达成<b>${doneCount}/${totalExp}</b></div>` +
      `<div>${integrityName}<b>${integrityVal}%</b></div>` +
      `</div>` +
      `<p class="summary">累计损耗仅 ${formatRmb(world.damageCost)}　·　精准仪控加速 ${world.boosts} 次　·　凌空抛投 ${world.throwsLanded} 次${slipSummary}</p>` +
      actionsHtml +
      `</div>`
    );
  }

  // Case 2: Chaos Scholar
  if (world.researchCompleted && world.damageCost >= 15_000) {
    return (
      `<div class="report-card report-chaos">` +
      `<div class="sf-verdict-eyebrow">DUAL VERDICT · RESEARCH + DAMAGE CLAIM · BAY ${level.code}</div>` +
      `<div class="sf-verdict-badge badge-chaos">边炸边发顶刊 · 混沌奇才</div>` +
      `<h2>课题完美结题，实验室也快没了</h2>` +
      `<div class="chaos-split">` +
      `<div class="chaos-col good"><small>科研成果</small><strong>${doneCount}/${totalExp} 结题</strong><span>用时 ${formatTime(world.elapsed)}</span></div>` +
      `<div class="chaos-col bad"><small>保险定损单</small><strong>${formatRmb(world.damageCost)}</strong><span class="report-alert-stars">${alertStarsHtml(world.alertLevel)}</span></div>` +
      `</div>` +
      incidentsTableHtml +
      `<p class="summary">${integrityName}跌至 ${integrityVal}%　·　触发科学事故 ${world.hazardsTriggered} 次　·　碎瓶 ${world.shatteredCount} 次${slipSummary}</p>` +
      actionsHtml +
      `</div>`
    );
  }

  // Case 3: Lab Destroyer (Authentic Insurance Claim)
  if (!world.researchCompleted && world.damageCost >= 40_000) {
    const stampText =
      world.alertLevel >= 5 || world.lockdownTriggered
        ? "全舱封锁"
        : world.damageCost >= 200_000
          ? "高危定损"
          : "理赔立案";
    const verdictTitle = resolveDestroyerTitle(world);

    return (
      `<div class="report-card report-invoice">` +
      `<div class="invoice-stamp">${stampText}</div>` +
      `<div class="sf-verdict-eyebrow">实验室事故定损账单 · INSURANCE CLAIM</div>` +
      `<div class="sf-verdict-badge badge-invoice">${verdictTitle}</div>` +
      `<div class="invoice-total-box">` +
      `<span class="invoice-total-label">BAY ${level.code} ${escapeHtml(level.title)} · 核定总损失</span>` +
      `<div class="invoice-total">${formatRmb(world.damageCost)}</div>` +
      `<div class="report-alert-stars">${alertStarsHtml(world.alertLevel)}</div>` +
      `</div>` +
      incidentsTableHtml +
      `<div class="resultrow">` +
      `<div>${integrityName}<b>${integrityVal}%</b></div>` +
      `<div>科学事故<b>${world.hazardsTriggered} 次</b></div>` +
      `<div>砸碎 / 乱喷<b>${world.shatteredCount} / ${world.sprayedCount}</b></div>` +
      `</div>` +
      `<p class="summary">顺手完成实验 ${doneCount}/${totalExp} 项　·　在场时长 ${formatTime(world.elapsed)}${slipSummary}</p>` +
      actionsHtml +
      `</div>`
    );
  }

  // Case 4: Free Explorer
  const totalBayHazards = discipline.hazards.length;
  const discoveredInBay = discipline.hazards.filter((h) =>
    world.discoveredAccidents.includes(h.id),
  ).length;

  return (
    `<div class="report-card report-explorer">` +
    `<div class="sf-verdict-eyebrow">SANDBOX EXPLORATION LOG · BAY ${level.code}</div>` +
    `<div class="sf-verdict-badge badge-explorer">自由探索研究员</div>` +
    `<h2>${escapeHtml(level.title)} · 漫游记录</h2>` +
    `<p class="report-lead">按自己的节奏体验 3D 精密仪器，下次可以冲刺全套 5 项结题或挑战五星封锁！</p>` +
    `<div class="resultrow">` +
    `<div>完成实验<b>${doneCount}/${totalExp}</b></div>` +
    `<div>累计定损<b>${formatRmbCompact(world.damageCost)}</b></div>` +
    `<div>发现事故<b>${discoveredInBay}/${totalBayHazards}</b></div>` +
    `</div>` +
    `<p class="summary">探索用时 ${formatTime(world.elapsed)}　·　${integrityName} ${integrityVal}%　·　碎瓶 ${world.shatteredCount} 次${slipSummary}</p>` +
    actionsHtml +
    `</div>`
  );
}
