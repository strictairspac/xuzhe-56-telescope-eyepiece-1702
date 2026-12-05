/**
 * 星团样张换光阑复核 · 命令行编排（用 tsx 运行：`npx tsx scripts/reconcile.ts`）。
 *
 * 流程严格对应交接要求：
 *  1. 装载案例（维修单带来新旧口径，换件只到夜）→ 全量首次复核；
 *  2. 重试登记同一换件 → 幂等命中，不重复登记；
 *  3. 按值班手记补准钟点 00:20 → 只重算受影响凭证（甲、乙），丙图不动；
 *  4. 重试同一补准 → noop，不重复重算；
 *  5. 写出老师当下结论（基线）与补准后复核两份报告。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import {
  correctEventTime,
  immediateDecision,
  registerStopEvent,
} from '../src/domain/review/engine'
import { buildReviewReport, renderReviewMarkdown } from '../src/domain/review/report'
import {
  buildSeedReviewState,
  NOTEBOOK_REPLACED_AT,
  NOTEBOOK_SOURCE,
  STOP_EVENT_DRAFT,
} from '../src/domain/review/scenario'
import type { ReviewState } from '../src/domain/review/types'

const here = dirname(fileURLToPath(import.meta.url))
const reportsDir = join(here, '..', 'reports')
mkdirSync(reportsDir, { recursive: true })

function writeReport(state: ReviewState, jsonName: string, mdName: string) {
  const report = buildReviewReport(state)
  writeFileSync(join(reportsDir, jsonName), JSON.stringify(report, null, 2) + '\n', 'utf8')
  writeFileSync(join(reportsDir, mdName), renderReviewMarkdown(report), 'utf8')
  return report
}

function codes(state: ReviewState, ids: string[]) {
  return ids.map(id => state.vouchers.find(v => v.id === id)?.code ?? id)
}

// —— 1. 基线：换件只记到夜 ——
const baseline = buildSeedReviewState()
const baseDecision = immediateDecision(baseline)
console.log('== 基线复核（夜粒度，手记未查）==')
for (const review of baseline.reviews) {
  console.log(
    `${review.code}  ${review.classification.padEnd(11)} ` +
    `old=${review.underOld.fieldDeg.toFixed(3)}°(${review.underOld.fits ? '✓' : '✗'}) ` +
    `new=${review.underNew.fieldDeg.toFixed(3)}°(${review.underNew.fits ? '✓' : '✗'}) ` +
    `basis=${review.basis.mode} → ${review.decision}`,
  )
}
assert.equal(baseDecision.acceptNow.map(r => r.code).sort().join(','), 'PZ-20261203-C,PZ-20261205-A')
assert.equal(baseDecision.holdForNotebook.map(r => r.code).join(','), 'PZ-20261205-B')

// —— 2. 登记重试幂等 ——
let working = baseline
const retry1 = registerStopEvent(working, STOP_EVENT_DRAFT, '2026-12-06T08:31:00+08:00')
assert.equal(retry1.outcome, 'duplicate')
working = retry1.state
const retry2 = registerStopEvent(working, STOP_EVENT_DRAFT, '2026-12-06T08:32:00+08:00')
assert.equal(retry2.outcome, 'duplicate')
working = retry2.state
assert.equal(working.events.length, 1, '重试不得新增换件事件')
console.log('\n== 登记重试 ==')
console.log(`两次重试均命中幂等键 ${STOP_EVENT_DRAFT.eventKey}，事件数=${working.events.length}`)

// —— 3. 手记补准：00:20，晚于乙图 22:50 ——
const cId = working.vouchers.find(v => v.code === 'PZ-20261203-C')!.id
const cReviewBefore = working.reviews.find(r => r.voucherId === cId)
const correction = correctEventTime(
  working,
  STOP_EVENT_DRAFT.eventKey,
  NOTEBOOK_REPLACED_AT,
  NOTEBOOK_SOURCE,
  '2026-12-06T08:35:00+08:00',
)
assert.equal(correction.outcome, 'corrected')
const affectedCodes = codes(correction.state, correction.affectedIds).sort()
assert.deepEqual(affectedCodes, ['PZ-20261205-A', 'PZ-20261205-B'])
const after = correction.state
const cReviewAfter = after.reviews.find(r => r.voucherId === cId)
assert.equal(cReviewAfter, cReviewBefore, '未受影响的丙图复核对象必须保持不变')
const bAfter = after.reviews.find(r => r.code === 'PZ-20261205-B')!
assert.equal(bAfter.decision, 'rescued-by-old-ring')
assert.equal(after.events.length, 1)
console.log('\n== 手记补准 ' + NOTEBOOK_REPLACED_AT + ' ==')
console.log(`受影响重算：${affectedCodes.join('、')}`)
console.log(`未受影响保持原结果：PZ-20261203-C（对象引用不变，recomputedAt=${cReviewAfter?.recomputedAt}）`)
console.log(`乙图决定：${bAfter.decision}（${bAfter.basis.detail}）`)

// —— 4. 补准重试 noop ——
const retryCorrection = correctEventTime(after, STOP_EVENT_DRAFT.eventKey, NOTEBOOK_REPLACED_AT, NOTEBOOK_SOURCE, '2026-12-06T08:36:00+08:00')
assert.equal(retryCorrection.outcome, 'noop')
assert.deepEqual(retryCorrection.affectedIds, [])
assert.equal(retryCorrection.state.reviews, after.reviews)
console.log('补准重试：noop，未重复重算。')

// —— 5. 写出报告 ——
const baselineReport = writeReport(
  baseline,
  'review-report.json',
  '星团样张交接复核结论.md',
)
writeReport(after, 'review-report-after-notebook.json', '星团样张交接复核结论-补准后.md')

console.log('\n== 报告已写出 ==')
console.log(`- ${join(reportsDir, 'review-report.json')}（老师当下决策：甲先收、乙待手记）`)
console.log(`- ${join(reportsDir, '星团样张交接复核结论.md')}`)
console.log(`- ${join(reportsDir, 'review-report-after-notebook.json')}（补准 00:20 后：乙救回）`)
console.log(`- ${join(reportsDir, '星团样张交接复核结论-补准后.md')}`)
console.log(`\n即时结论：先收 ${baselineReport.immediateDecision.collectNow.map(i => i.code).join('、')}；`)
console.log(`查手记「换件完成钟点 vs 乙图 22:50」即可决定 ${baselineReport.immediateDecision.holdForNotebook.map(i => i.code).join('、')} 的去留。`)
