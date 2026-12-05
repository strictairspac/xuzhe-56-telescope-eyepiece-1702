import { formatStationTime, immediateDecision } from './engine'
import type { ReviewState, VoucherReview } from './types'

const deg = (value: number) => `${value.toFixed(3)}°`
const mm = (value: number) => `${value.toFixed(2)} mm`

const basisLabel: Record<VoucherReview['basis']['mode'], string> = {
  precise: '按补准钟点确定',
  'night-ambiguous': '仅到夜·先后未知',
  'before-night': '换件前·旧圈',
  'after-night': '换件后·新圈',
  'no-event': '无换件事件',
}

export interface ReviewReport {
  caseId: string
  title: string
  generatedAt: string
  stationTimeZone: string
  scope: string
  method: string
  immediateDecision: {
    collectNow: Array<{ code: string; title: string; reason: string }>
    holdForNotebook: Array<{ code: string; title: string; rescueCheck: string }>
    rescuedAfterCorrection: Array<{ code: string; decision: string }>
    rejected: Array<{ code: string; reason: string }>
  }
  notebookCheck: ReviewState['notebookHint']
  calibers: Array<{ eventKey: string; night: string; replacedAt?: string; oldStopMm: number; newStopMm: number; oldFieldDeg: number; newFieldDeg: number }>
  vouchers: Array<{
    code: string
    title: string
    observedAt: string
    mirror: ReviewState['vouchers'][number]['mirror']
    targetDeg: number
    originalSignature: ReviewState['vouchers'][number]['signature']
    review: VoucherReview
  }>
  auditLog: ReviewState['log']
  guarantees: string[]
}

export function buildReviewReport(state: ReviewState, generatedAt = new Date().toISOString()): ReviewReport {
  const decision = immediateDecision(state)
  const voucherById = new Map(state.vouchers.map(voucher => [voucher.id, voucher]))
  return {
    caseId: state.caseId,
    title: state.title,
    generatedAt,
    stationTimeZone: state.stationTimeZone,
    scope: '按每张凭证当时的主镜组合与目标门槛复核星团全景样张；原签字结论原样保留，复核结论为追加层。',
    method: '有效焦距 = 主镜焦距 × 增倍系数；倍率 = 有效焦距 ÷ 目镜焦距；出瞳 = 口径 ÷ 倍率；已量光阑时真视场 = 2·atan(光阑直径 ÷ (2·有效焦距))。真视场、出瞳、倍率、眼距全部达标方为可用。',
    immediateDecision: {
      collectNow: decision.acceptNow.map(review => {
        const voucher = voucherById.get(review.voucherId)!
        return {
          code: review.code,
          title: voucher.title,
          reason: `旧圈 ${deg(review.underOld.fieldDeg)} 与新圈 ${deg(review.underNew.fieldDeg)} 均不小于目标 ${review.targetDeg.toFixed(2)}°，换前换后都装得下；${review.underOld.detail}`,
        }
      }),
      holdForNotebook: decision.holdForNotebook.map(review => {
        const voucher = voucherById.get(review.voucherId)!
        return {
          code: review.code,
          title: voucher.title,
          rescueCheck: state.notebookHint.decisionRule,
        }
      }),
      rescuedAfterCorrection: decision.resolvedRescued.map(review => ({
        code: review.code,
        decision: `${review.basis.detail.replace(/。$/, '')}；${review.resolved ? review.resolved.detail : ''}`,
      })),
      rejected: decision.rejected.map(review => ({
        code: review.code,
        reason: review.resolved ? `${review.resolved.detail}；${review.resolved.reasons.join('、') || '视场不足'}` : review.basis.detail,
      })),
    },
    notebookCheck: state.notebookHint,
    calibers: state.events.map(event => {
      const sample = state.reviews.find(review => review.eyepieceId === event.eyepieceId)
      return {
        eventKey: event.eventKey,
        night: event.night,
        replacedAt: event.replacedAt,
        oldStopMm: event.oldCaliber.stopMm,
        newStopMm: event.newCaliber.stopMm,
        oldFieldDeg: sample ? Number(sample.underOld.fieldDeg.toFixed(4)) : 0,
        newFieldDeg: sample ? Number(sample.underNew.fieldDeg.toFixed(4)) : 0,
      }
    }),
    vouchers: state.vouchers.map(voucher => ({
      code: voucher.code,
      title: voucher.title,
      observedAt: voucher.observedAt,
      mirror: voucher.mirror,
      targetDeg: voucher.targetDeg,
      originalSignature: voucher.signature,
      review: state.reviews.find(review => review.voucherId === voucher.id)!,
    })),
    auditLog: state.log,
    guarantees: [
      '原签字结论与签发时间不被复核流程改写（VoucherReview.signatureKept 恒为 true）。',
      '换件事件以 目镜+观测夜+部件 为幂等键，重试登记只命中同一事件，不重复登记换件。',
      '补准换件时刻只重算口径归属发生变化的受影响凭证，其余凭证保留原复核对象与时间戳。',
    ],
  }
}

function verdictLine(review: VoucherReview): string {
  const map: Record<VoucherReview['decision'], string> = {
    'accept-now': '✔ 双口径均达标——立即收作全景样张',
    'rescued-by-old-ring': '✔ 补准时刻证明旧圈在任——复核通过，可收',
    'hold-for-notebook': '⚠ 仅旧圈够宽且换件时刻未定——暂存，待值班手记',
    reject: '✘ 按已确定口径不达标——不予收录（原签字归档保留）',
    'review-only': '· 仅复核',
  }
  return map[review.decision]
}

export function renderReviewMarkdown(report: ReviewReport): string {
  const lines: string[] = []
  lines.push(`# ${report.title}`)
  lines.push('')
  lines.push(`- 案例编号：${report.caseId}`)
  lines.push(`- 报告生成：${formatStationTime(report.generatedAt, true)}（站区 ${report.stationTimeZone}）`)
  lines.push(`- 复核范围：${report.scope}`)
  lines.push('')
  lines.push('## 一、老师当下的收样决定')
  lines.push('')
  if (report.immediateDecision.collectNow.length) {
    lines.push('**先收稳妥图（不依赖换件时刻）：**')
    for (const item of report.immediateDecision.collectNow) {
      lines.push('- ' + `**${item.code}《${item.title}》**：${item.reason}`)
    }
    lines.push('')
  }
  if (report.immediateDecision.holdForNotebook.length) {
    lines.push('**另一张的处置（明早查一份手记即可定生死）：**')
    for (const item of report.immediateDecision.holdForNotebook) {
      lines.push('- ' + `**${item.code}《${item.title}》**：${item.rescueCheck}`)
    }
    lines.push('')
  }
  if (report.immediateDecision.rescuedAfterCorrection.length) {
    lines.push('**补准手记时刻后的复核结果：**')
    for (const item of report.immediateDecision.rescuedAfterCorrection) {
      lines.push(`- ${item.code}：${item.decision}`)
    }
    lines.push('')
  }
  if (report.immediateDecision.rejected.length) {
    lines.push('**复核不通过：**')
    for (const item of report.immediateDecision.rejected) {
      lines.push(`- ${item.code}：${item.reason}`)
    }
    lines.push('')
  }
  lines.push('## 二、要查的那一份手记')
  lines.push('')
  lines.push(`- 目标条目：${report.notebookCheck.targetEntry}`)
  lines.push(`- 判定规则：${report.notebookCheck.decisionRule}`)
  lines.push('')
  lines.push('## 三、口径与视场核算（同一枚星野 24，F_eff = 900 mm）')
  lines.push('')
  lines.push('| 口径 | 光阑直径 | 真视场 | 出处 |')
  lines.push('|---|---:|---:|---|')
  for (const caliber of report.calibers) {
    lines.push(`| 旧圈 | ${mm(caliber.oldStopMm)} | ${deg(caliber.oldFieldDeg)} | ${caliber.eventKey} 旧口径维修记录 |`)
    lines.push(`| 新圈 | ${mm(caliber.newStopMm)} | ${deg(caliber.newFieldDeg)} | ${caliber.eventKey} 晚到换件单/箱格登记 |`)
    lines.push(`| 换件时刻 | ${caliber.replacedAt ? formatStationTime(caliber.replacedAt, true) : '仅登记到夜 ' + caliber.night + '（钟点待手记补准）'} | | |`)
  }
  lines.push('')
  lines.push('## 四、逐张凭证复核（原签字结论保留）')
  lines.push('')
  lines.push('| 凭证 | 观测时刻 | 目标门槛 | 旧圈视场 | 新圈视场 | 当前依据 | 复核决定 | 原签字结论 |')
  lines.push('|---|---|---:|---:|---:|---|---|---|')
  for (const voucher of report.vouchers) {
    const r = voucher.review
    lines.push(
      `| ${voucher.code} | ${formatStationTime(voucher.observedAt)} | ${voucher.targetDeg.toFixed(2)}° | ${deg(r.underOld.fieldDeg)}${r.underOld.fits ? '✓' : '✗'} | ${deg(r.underNew.fieldDeg)}${r.underNew.fits ? '✓' : '✗'} | ${basisLabel[r.basis.mode]} | ${verdictLine(r).replace(/\|/g, '/')} | ${voucher.originalSignature.signer}@${formatStationTime(voucher.originalSignature.at)}：${voucher.originalSignature.conclusion.replace(/\|/g, '/')} |`,
    )
  }
  lines.push('')
  lines.push('## 五、处理保证')
  lines.push('')
  for (const guarantee of report.guarantees) lines.push('- ' + guarantee)
  lines.push('')
  lines.push('## 六、审计日志')
  lines.push('')
  for (const entry of report.auditLog) {
    lines.push(`- \`${formatStationTime(entry.at, true)}\` **${entry.action}**${entry.affectedIds?.length ? `（受影响：${entry.affectedIds.join(', ')}）` : ''}：${entry.detail}`)
  }
  lines.push('')
  lines.push(`> 算法口径：${report.method}`)
  lines.push('')
  return lines.join('\n')
}
