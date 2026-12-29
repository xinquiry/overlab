import { LEVELS } from "../content/levels/index.ts";
import type {
  DisciplineDefinition,
  IncidentEntry,
  IncidentKind,
  LevelDefinition,
  WorldState,
} from "../engine/types.ts";
import {
  alertBadgeLabel,
  alertStarsHtml,
  escapeHtml,
  formatAlertSeverity,
  formatTime,
  svgIcon,
} from "./markup.ts";

export interface IncidentSummaryRow {
  title: string;
  count: number;
  totalSeverity: number;
  maxSeverity: number;
  kind: IncidentKind;
}

export function summarizeTopIncidents(
  incidents: readonly IncidentEntry[],
  limit = 5,
): IncidentSummaryRow[] {
  const grouped = new Map<string, IncidentSummaryRow>();
  for (const inc of incidents) {
    const sev = Math.max(0, Math.round(inc.severity));
    const prev = grouped.get(inc.title);
    if (prev) {
      prev.count++;
      prev.totalSeverity += sev;
      prev.maxSeverity = Math.max(prev.maxSeverity, sev);
    } else {
      grouped.set(inc.title, {
        title: inc.title,
        count: 1,
        totalSeverity: sev,
        maxSeverity: sev,
        kind: inc.kind,
      });
    }
  }
  return Array.from(grouped.values())
    .sort((a, b) => b.totalSeverity - a.totalSeverity || b.count - a.count)
    .slice(0, limit);
}

function severityTierLabel(maxSeverity: number, totalSeverity: number): string {
  if (maxSeverity >= 60 || totalSeverity >= 100) return "高危";
  if (maxSeverity >= 35 || totalSeverity >= 55) return "警报";
  if (maxSeverity >= 20 || totalSeverity >= 30) return "警告";
  return "注意";
}

export function resolveAlertTitle(world: WorldState): string {
  const hasMagneticIncident = world.incidents.some(
    (i) =>
      i.kind === "magnetic" ||
      i.stationId === "nmr" ||
      i.title.includes("强磁") ||
      i.title.includes("核磁") ||
      i.title.includes("NMR"),
  );
  if (hasMagneticIncident) return "强磁铁磁吸盘侠";
  if (world.alertLevel >= 5 || world.lockdownTriggered) return "五星封锁制造者";
  if (world.shatteredCount >= 6) return "玻璃器皿粉碎机";
  if (world.hazardsTriggered >= 3 || world.firesActive > 0) return "高危实验艺术家";
  if (world.sprayedCount >= 4) return "CO₂ 暴风雪制造者";
  return "实验室自由探索者";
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
      ? `<div class="incident-lines">` +
        `<div class="incident-lines-head"><span>异常事故记录</span><span>触发次数 / 警戒等级</span></div>` +
        topIncidents
          .map((item) => {
            const tier = severityTierLabel(item.maxSeverity, item.totalSeverity);
            return (
              `<div class="incident-line">` +
              `<span>${escapeHtml(item.title)}</span>` +
              `<b><em>×${item.count}</em><span class="sev-tag sev-${item.kind}">${tier} ${formatAlertSeverity(item.totalSeverity)}</span></b>` +
              `</div>`
            );
          })
          .join("") +
        `</div>`
      : "";

  const slipSummary =
    (world.slipCount > 0 ? `　·　滑倒次数 ${world.slipCount} 次` : "") +
    (world.injuryCount > 0 ? `　·　送医抢救 ${world.injuryCount} 次` : "");

  // Case 1: Pristine Scholar (completed with alertLevel <= 1)
  if (world.researchCompleted && world.alertLevel <= 1) {
    const stampsHtml = world.experiments
      .map((exp) => {
        const shortName = exp.title.replace(/^\d+\s*·\s*/, "");
        return `<span class="scholar-stamp">${svgIcon("check")}${escapeHtml(shortName)}</span>`;
      })
      .join("");

    return (
      `<div class="report-card report-scholar">` +
      `<div class="sf-verdict-eyebrow">RESEARCH COMPLETION REPORT · BAY ${level.code}</div>` +
      `<div class="sf-verdict-badge badge-scholar">模范研究员 · 零高危警报</div>` +
      `<h2>全部 ${totalExp} 项精密实验完美结题</h2>` +
      `<p class="report-lead">${escapeHtml(level.title)}全流程规范交付，安全警戒维持在绿区，精密仪器完好如初。</p>` +
      `<div class="scholar-stamps">${stampsHtml}</div>` +
      `<div class="resultrow resultrow-4">` +
      `<div>结题用时<b>${formatTime(world.elapsed)}</b></div>` +
      `<div>实验达成<b>${doneCount}/${totalExp}</b></div>` +
      `<div>${integrityName}<b>${integrityVal}%</b></div>` +
      `<div>最高警戒<b>${world.alertLevel}★</b></div>` +
      `</div>` +
      `<p class="summary">警戒积分 ${world.alertPoints}　·　精准仪控加速 ${world.boosts} 次　·　凌空抛投 ${world.throwsLanded} 次${slipSummary}</p>` +
      actionsHtml +
      `</div>`
    );
  }

  // Case 2: Chaos Scholar (completed with alertLevel >= 2)
  if (world.researchCompleted && world.alertLevel >= 2) {
    return (
      `<div class="report-card report-chaos">` +
      `<div class="sf-verdict-eyebrow">DUAL VERDICT · RESEARCH + SAFETY ALERT · BAY ${level.code}</div>` +
      `<div class="sf-verdict-badge badge-chaos">险象环生发顶刊 · 混沌奇才</div>` +
      `<h2>课题完美结题，警报响彻全舱</h2>` +
      `<div class="chaos-split">` +
      `<div class="chaos-col good"><small>科研成果</small><strong>${doneCount}/${totalExp} 结题</strong><span>用时 ${formatTime(world.elapsed)}</span></div>` +
      `<div class="chaos-col bad"><small>安全警戒</small><span class="report-alert-stars">${alertStarsHtml(world.alertLevel)}</span><span>警戒积分 ${world.alertPoints} · 异常事件 ${world.incidents.length} 起</span></div>` +
      `</div>` +
      incidentsTableHtml +
      `<p class="summary">${integrityName}跌至 ${integrityVal}%　·　触发科学事故 ${world.hazardsTriggered} 次　·　碎瓶 ${world.shatteredCount} 次${slipSummary}</p>` +
      actionsHtml +
      `</div>`
    );
  }

  // Case 3: Safety Alert Dossier / 5-Star Lockdown Log (!researchCompleted && alertLevel >= 2)
  if (!world.researchCompleted && world.alertLevel >= 2) {
    const isLockdown = world.alertLevel >= 5 || world.lockdownTriggered;
    const stampText = isLockdown ? "全舱封锁" : world.alertLevel >= 3 ? "高危警报" : "安全警告";
    const eyebrowText = isLockdown
      ? "五星封锁实录 · SAFETY LOCKDOWN LOG"
      : "安全警戒档案 · SAFETY INCIDENT LOG";
    const verdictTitle = resolveAlertTitle(world);

    return (
      `<div class="report-card report-alert-log">` +
      `<div class="alert-stamp">${stampText}</div>` +
      `<div class="sf-verdict-eyebrow">${eyebrowText}</div>` +
      `<div class="sf-verdict-badge badge-alert">${verdictTitle}</div>` +
      `<div class="alert-summary-box">` +
      `<span class="alert-summary-label">BAY ${level.code} ${escapeHtml(level.title)} · ${alertBadgeLabel(world.alertLevel)}</span>` +
      `<div class="report-alert-stars report-alert-stars-lg">${alertStarsHtml(world.alertLevel)}</div>` +
      `<div class="alert-summary-metrics">警戒积分 <b>${world.alertPoints}</b>　·　异常事件 <b>${world.incidents.length}</b> 起</div>` +
      `</div>` +
      incidentsTableHtml +
      `<div class="resultrow">` +
      `<div>${integrityName}<b>${integrityVal}%</b></div>` +
      `<div>科学事故<b>${world.hazardsTriggered} 次</b></div>` +
      `<div>砸碎 / 喷射<b>${world.shatteredCount} / ${world.sprayedCount}</b></div>` +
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
    `<p class="report-lead">按自己的节奏体验 3D 精密仪器，下次可以冲刺全套实验结题或挑战五星安全封锁！</p>` +
    `<div class="resultrow">` +
    `<div>完成实验<b>${doneCount}/${totalExp}</b></div>` +
    `<div>警戒等级<b>${world.alertLevel}★</b></div>` +
    `<div>发现科学事故<b>${discoveredInBay}/${totalBayHazards}</b></div>` +
    `</div>` +
    `<p class="summary">探索用时 ${formatTime(world.elapsed)}　·　${integrityName} ${integrityVal}%　·　碎瓶 ${world.shatteredCount} 次${slipSummary}</p>` +
    actionsHtml +
    `</div>`
  );
}
