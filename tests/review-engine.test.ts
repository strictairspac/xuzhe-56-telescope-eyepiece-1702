import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  correctEventTime,
  createReviewCase,
  immediateDecision,
  registerStopEvent,
  resolveBasis,
} from '../src/domain/review/engine'
import {
  ADVERSE_REPLACED_AT,
  buildSeedReviewState,
  NOTEBOOK_REPLACED_AT,
  STOP_EVENT_DRAFT,
} from '../src/domain/review/scenario'
import type { ReviewState } from '../src/domain/review/types'

const NOW = '2026-12-06T08:30:00+08:00'
const KEY = STOP_EVENT_DRAFT.eventKey

function seed(): ReviewState {
  return buildSeedReviewState(NOW)
}

function reviewOf(state: ReviewState, code: string) {
  const voucher = state.vouchers.find(v => v.code === code)!
  return state.reviews.find(r => r.voucherId === voucher.id)!
}

test('光学核算与应用公式一致：旧圈 1.821°、新圈 1.719°', () => {
  const state = seed()
  const a = reviewOf(state, 'PZ-20261205-A')
  const b = reviewOf(state, 'PZ-20261205-B')
  assert.ok(Math.abs(a.underOld.fieldDeg - 1.8206) < 1e-3)
  assert.ok(Math.abs(a.underNew.fieldDeg - 1.7187) < 1e-3)
  // 甲图目标 1.60：双口径都过
  assert.equal(a.classification, 'safe-both')
  assert.equal(a.decision, 'accept-now')
  assert.equal(a.underOld.fits, true)
  assert.equal(a.underNew.fits, true)
  // 乙图目标 1.78：只有旧圈够宽
  assert.equal(b.classification, 'old-only')
  assert.equal(b.underOld.fits, true)
  assert.equal(b.underNew.fits, false)
  assert.ok(b.underNew.reasons.includes('目标出画'))
  assert.equal(b.decision, 'hold-for-notebook')
  // 丙图在换件前两夜：日期即确定旧口径，且目标 1.45 双圈都过
  const c = reviewOf(state, 'PZ-20261203-C')
  assert.equal(c.classification, 'safe-both')
  assert.equal(c.decision, 'accept-now')
  assert.equal(c.basis.mode, 'before-night')
  assert.equal(c.basis.caliberId, 'old')
})

test('夜粒度下两张同晚凭证均为 night-ambiguous', () => {
  const state = seed()
  for (const code of ['PZ-20261205-A', 'PZ-20261205-B']) {
    const r = reviewOf(state, code)
    assert.equal(r.basis.mode, 'night-ambiguous')
    assert.equal(r.resolved, null)
  }
})

test('重复登记换件只命中同一幂等键，不新增事件', () => {
  let state = seed()
  assert.equal(state.events.length, 1)
  const first = registerStopEvent(state, STOP_EVENT_DRAFT, NOW)
  assert.equal(first.outcome, 'duplicate')
  assert.equal(first.state.events.length, 1)
  const second = registerStopEvent(first.state, STOP_EVENT_DRAFT, NOW)
  assert.equal(second.outcome, 'duplicate')
  assert.equal(second.state.events.length, 1)
  // 审计里记录了两次幂等命中，但事件本体始终一条
  assert.equal(second.state.log.filter(e => e.action === 'event-duplicate').length, 2)
})

test('手记补准 00:20（晚于乙图 22:50）：只重算甲乙，乙被旧圈救回，丙对象保持不变', () => {
  const before = seed()
  const cBefore = reviewOf(before, 'PZ-20261203-C')
  const cVoucherId = before.vouchers.find(v => v.code === 'PZ-20261203-C')!.id
  const cReviewObject = before.reviews.find(r => r.voucherId === cVoucherId)

  const result = correctEventTime(before, KEY, NOTEBOOK_REPLACED_AT, '值班手记', NOW)
  assert.equal(result.outcome, 'corrected')
  const codes = result.affectedIds.map(id => result.state.vouchers.find(v => v.id === id)!.code).sort()
  assert.deepEqual(codes, ['PZ-20261205-A', 'PZ-20261205-B'])

  const after = result.state
  assert.equal(after.events.length, 1, '补准是更新同一事件，不是新增换件')
  assert.equal(after.events[0].replacedAt, NOTEBOOK_REPLACED_AT)

  const a = reviewOf(after, 'PZ-20261205-A')
  const b = reviewOf(after, 'PZ-20261205-B')
  assert.equal(a.basis.caliberId, 'old')
  assert.equal(a.decision, 'accept-now')
  assert.equal(b.basis.mode, 'precise')
  assert.equal(b.basis.caliberId, 'old')
  assert.equal(b.decision, 'rescued-by-old-ring')
  assert.equal(b.resolved?.fits, true)

  // 未受影响的丙图：复核对象引用保持不变（没有被重算）
  const cAfter = after.reviews.find(r => r.voucherId === cVoucherId)
  assert.equal(cAfter, cReviewObject)
  assert.equal(cAfter?.recomputedAt, cBefore.recomputedAt)

  const decision = immediateDecision(after)
  assert.equal(decision.acceptNow.length, 2) // 甲 + 丙
  assert.equal(decision.resolvedRescued.length, 1) // 乙
  assert.equal(decision.holdForNotebook.length, 0)

  // 原签字结论始终保留
  for (const voucher of after.vouchers) {
    const r = after.reviews.find(row => row.voucherId === voucher.id)!
    assert.equal(r.signatureKept, true)
    assert.ok(voucher.signature.conclusion.length > 0)
  }
})

test('重复提交同一补准时刻为 noop：不产生重算、不增加受影响集', () => {
  let state = correctEventTime(seed(), KEY, NOTEBOOK_REPLACED_AT, '值班手记', NOW).state
  const reviewsAfterCorrect = state.reviews
  const retry = correctEventTime(state, KEY, NOTEBOOK_REPLACED_AT, '值班手记', NOW)
  assert.equal(retry.outcome, 'noop')
  assert.deepEqual(retry.affectedIds, [])
  assert.equal(retry.state.reviews, reviewsAfterCorrect)
})

test('不利分支：手记时刻 21:40（早于乙图 22:50），乙按新圈判定不通过，甲仍是双圈稳妥', () => {
  const result = correctEventTime(seed(), KEY, ADVERSE_REPLACED_AT, '值班手记', NOW)
  assert.equal(result.outcome, 'corrected')
  const after = result.state
  const a = reviewOf(after, 'PZ-20261205-A')
  const b = reviewOf(after, 'PZ-20261205-B')
  assert.equal(a.basis.caliberId, 'old', '甲 20:35 早于 21:40，旧圈')
  assert.equal(a.decision, 'accept-now')
  assert.equal(b.basis.caliberId, 'new', '乙 22:50 晚于 21:40，新圈')
  assert.equal(b.decision, 'reject')
  assert.equal(b.resolved?.fits, false)
  assert.ok(b.resolved?.reasons.includes('目标出画'))
})

test('resolveBasis 跨午夜比较正确（00:20 晚于前一日 22:50）', () => {
  const state = seed()
  const event = state.events[0]
  const corrected = { ...event, replacedAt: NOTEBOOK_REPLACED_AT }
  const bObserved = '2026-12-05T22:50:00+08:00'
  assert.equal(resolveBasis(corrected, bObserved).caliberId, 'old')
  const adverse = { ...event, replacedAt: ADVERSE_REPLACED_AT }
  assert.equal(resolveBasis(adverse, bObserved).caliberId, 'new')
})

test('登记全新事件只重算该目镜凭证且事件可按 key 去重', () => {
  const state = seed()
  // 模拟另一枚目镜的换件（当前夹具只有 O241 事件）
  const draft = {
    eventKey: 'O321:2026-12-05:field-stop-ring',
    eyepieceId: 'O321',
    part: 'field-stop-ring' as const,
    night: '2026-12-05',
    source: '测试维修单',
    nightRecord: '只记夜',
    oldCaliber: { id: 'old' as const, label: '旧 φ28', stopMm: 28, source: 'test' },
    newCaliber: { id: 'new' as const, label: '新 φ27', stopMm: 27, source: 'test' },
  }
  const result = registerStopEvent(state, draft, NOW)
  assert.equal(result.outcome, 'registered')
  assert.equal(result.state.events.length, 2)
  const retry = registerStopEvent(result.state, draft, NOW)
  assert.equal(retry.outcome, 'duplicate')
  assert.equal(retry.state.events.length, 2)
})
