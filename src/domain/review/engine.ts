import { computeRow } from '../analysis'
import type { Item, Parameters } from '../../core/types'
import type {
  ActionResult,
  CaliberBasis,
  CheckSummary,
  EventDraft,
  ReviewState,
  ReviewVoucher,
  StopChangeEvent,
  VoucherReview,
} from './types'

export const STATION_TZ = 'Asia/Shanghai'

/** 把带偏移的 ISO 时刻格式化为站区（北京）墙钟，保证报告数字不随运行机器时区漂移。 */
export function formatStationTime(iso: string, withSeconds = false): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: STATION_TZ,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  }).format(date).replace(/\//g, '-')
}

/** 观测夜窗口：night 当日 12:00(+08:00) 至次日 12:00(+08:00)，覆盖跨午夜的夜巡。 */
export function nightWindow(night: string): { start: Date; end: Date } {
  const start = new Date(`${night}T12:00:00+08:00`)
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) }
}

/**
 * 判定某张凭证观测时刻实际使用的光阑口径。
 * 有补准时刻按钟点比较；只有夜粒度时，落在当夜窗口内一律视为先后未知。
 */
export function resolveBasis(event: StopChangeEvent | undefined, observedAt: string): CaliberBasis {
  const obs = new Date(observedAt).getTime()
  if (!event) {
    return { mode: 'no-event', detail: '该目镜没有登记换件事件，按目镜箱现行口径复核。' }
  }
  if (event.replacedAt) {
    const replaced = new Date(event.replacedAt).getTime()
    if (obs < replaced) {
      return {
        mode: 'precise', caliberId: 'old', stopMm: event.oldCaliber.stopMm,
        detail: `观测 ${formatStationTime(observedAt)} 早于手记补准的换件时刻 ${formatStationTime(event.replacedAt)}，旧圈在任。`,
      }
    }
    return {
      mode: 'precise', caliberId: 'new', stopMm: event.newCaliber.stopMm,
      detail: `观测 ${formatStationTime(observedAt)} 晚于换件时刻 ${formatStationTime(event.replacedAt)}，新圈在任。`,
    }
  }
  const window = nightWindow(event.night)
  if (obs < window.start.getTime()) {
    return {
      mode: 'before-night', caliberId: 'old', stopMm: event.oldCaliber.stopMm,
      detail: `观测在换件夜（${event.night}）窗口开始之前，日期上确定使用旧圈。`,
    }
  }
  if (obs >= window.end.getTime()) {
    return {
      mode: 'after-night', caliberId: 'new', stopMm: event.newCaliber.stopMm,
      detail: `观测在换件夜窗口结束之后，日期上确定使用新圈。`,
    }
  }
  return {
    mode: 'night-ambiguous',
    detail: `换件只登记到夜（${event.night}），观测 ${formatStationTime(observedAt)} 落在当夜窗口内，与换件钟点的先后未知。`,
  }
}

function checkWith(voucher: ReviewVoucher, eyepiece: ReviewState['eyepieces'][number], stopMm: number): CheckSummary {
  const item: Item = {
    id: eyepiece.id,
    name: eyepiece.name,
    group: '换光阑复核',
    values: { focal: eyepiece.focal, apparent: eyepiece.apparent, stop: stopMm, relief: eyepiece.relief },
    note: '',
  }
  const c = voucher.criteria
  const parameters: Parameters = {
    aperture: voucher.mirror.aperture,
    focal: voucher.mirror.focal,
    barlow: voucher.mirror.barlow,
    target: voucher.targetDeg,
    pupilMin: c.pupilMin,
    pupilMax: c.pupilMax,
    minPower: c.minPower,
    maxPower: c.maxPower,
    relief: c.relief,
    preferred: c.preferred,
  }
  const row = computeRow(item, parameters)
  return {
    fits: row.reasons.length === 0,
    fieldDeg: row.field,
    magnification: row.magnification,
    pupil: row.pupil,
    reliefOk: eyepiece.relief >= c.relief,
    reasons: row.reasons,
    stopMm,
    detail: `${row.magnification.toFixed(1)}× · 出瞳 ${row.pupil.toFixed(2)} mm · 真视场 ${row.field.toFixed(3)}°（光阑 φ${stopMm.toFixed(1)}）`,
  }
}

function classificationOf(oldCheck: CheckSummary, newCheck: CheckSummary): VoucherReview['classification'] {
  if (oldCheck.fits && newCheck.fits) return 'safe-both'
  if (oldCheck.fits && !newCheck.fits) return 'old-only'
  if (!oldCheck.fits && newCheck.fits) return 'new-only'
  return 'fails-both'
}

function decisionOf(classification: VoucherReview['classification'], basis: CaliberBasis): VoucherReview['decision'] {
  if (classification === 'safe-both') return 'accept-now'
  if (classification === 'fails-both') return 'reject'
  if (classification === 'new-only') {
    // 新圈才够宽而旧圈不够（本案例口径更宽的是旧圈，此分支为通用完备性）
    return basis.caliberId === 'new' ? 'rescued-by-old-ring' : 'hold-for-notebook'
  }
  // old-only：只有旧圈够宽
  if (basis.mode === 'night-ambiguous' || basis.mode === 'no-event') return 'hold-for-notebook'
  return basis.caliberId === 'old' ? 'rescued-by-old-ring' : 'reject'
}

/** 按凭证当时的主镜/目标与指定换件事件，重算单张凭证；原签字不参与改写。 */
export function reviewVoucher(
  voucher: ReviewVoucher,
  state: Pick<ReviewState, 'eyepieces' | 'events'>,
  now: string,
  reason: string,
): VoucherReview {
  const eyepiece = state.eyepieces.find(item => item.id === voucher.eyepieceId)
  const event = state.events.find(item => item.eyepieceId === voucher.eyepieceId)
  if (!eyepiece) throw new Error(`复核缺少目镜规格：${voucher.eyepieceId}`)
  const underOld = event
    ? checkWith(voucher, eyepiece, event.oldCaliber.stopMm)
    : checkWith(voucher, eyepiece, eyepiece.stop ?? 0)
  const underNew = event
    ? checkWith(voucher, eyepiece, event.newCaliber.stopMm)
    : checkWith(voucher, eyepiece, eyepiece.stop ?? 0)
  const basis = resolveBasis(event, voucher.observedAt)
  const resolved = basis.stopMm !== undefined ? checkWith(voucher, eyepiece, basis.stopMm) : null
  const classification = classificationOf(underOld, underNew)
  return {
    voucherId: voucher.id,
    code: voucher.code,
    eyepieceId: voucher.eyepieceId,
    observedAt: voucher.observedAt,
    targetDeg: voucher.targetDeg,
    underOld,
    underNew,
    basis,
    resolved,
    classification,
    decision: decisionOf(classification, basis),
    recomputedAt: now,
    recomputeReason: reason,
    signatureKept: true,
  }
}

function log(state: ReviewState, entry: ReviewState['log'][number]): ReviewState['log'] {
  return [...state.log, entry]
}

/** 建案：登记夹具中的事件并对全部凭证做首次全量复核。 */
export function createReviewCase(input: Omit<ReviewState, 'reviews' | 'log' | 'createdAt' | 'updatedAt'>, now: string): ReviewState {
  const state: ReviewState = { ...input, reviews: [], log: [], createdAt: now, updatedAt: now }
  const reviews = state.vouchers.map(voucher => reviewVoucher(voucher, state, now, '建案首次复核：按每张凭证当时的主镜与目标重算'))
  return {
    ...state,
    reviews,
    log: log(state, {
      at: now,
      action: 'case-created',
      detail: `建案 ${state.caseId}：${state.vouchers.length} 张凭证、${state.events.length} 条换件事件、${state.maintenanceRecords.length} 份维修记录。`,
    }),
  }
}

/**
 * 口径归属签名：补准前后比较“实际进入核算的光阑口径”。
 * 只有有效口径（旧/新/夜粒度未知）发生变化的凭证才算受影响；
 * 例如换件前两夜的凭证始终按旧圈核算，补准时刻不改变其结果，不纳入重算。
 */
function basisSignature(basis: CaliberBasis): string {
  return `${basis.caliberId ?? 'ambiguous'}:${basis.stopMm ?? 'none'}`
}

function recomputeForVouchers(
  state: ReviewState,
  ids: string[],
  now: string,
  reason: string,
): VoucherReview[] {
  const idSet = new Set(ids)
  return state.reviews.map(review =>
    idSet.has(review.voucherId)
      ? reviewVoucher(state.vouchers.find(v => v.id === review.voucherId)!, state, now, reason)
      : review,
  )
}

/**
 * 登记换件事件（幂等）。
 * - 同一 eventKey 重试：不新增事件；若携带的时刻与已登记不同则走补准路径；
 * - 新 eventKey：追加事件，仅重算该目镜名下凭证。
 */
export function registerStopEvent(state: ReviewState, draft: EventDraft, now: string): ActionResult {
  const existing = state.events.find(event => event.eventKey === draft.eventKey)
  if (existing) {
    if (draft.replacedAt && draft.replacedAt !== existing.replacedAt) {
      return correctEventTime(state, draft.eventKey, draft.replacedAt, draft.source, now)
    }
    return {
      outcome: 'duplicate',
      affectedIds: [],
      state: {
        ...state,
        log: log(state, { at: now, action: 'event-duplicate', eventKey: draft.eventKey, detail: '换件登记重试命中同一幂等键，未重复登记换件。' }),
      },
    }
  }
  const event: StopChangeEvent = { ...draft, id: draft.eventKey, registeredAt: now }
  const next: ReviewState = { ...state, events: [...state.events, event], updatedAt: now }
  const affectedIds = state.vouchers.filter(v => v.eyepieceId === draft.eyepieceId).map(v => v.id)
  next.reviews = recomputeForVouchers(next, affectedIds, now, `换件事件 ${draft.eventKey} 首次登记，重算该目镜凭证`)
  next.log = log(next, {
    at: now, action: 'event-registered', eventKey: draft.eventKey, affectedIds,
    detail: `登记换件事件 ${draft.eventKey}（${draft.night}，${draft.oldCaliber.label}→${draft.newCaliber.label}）；重算 ${affectedIds.length} 张相关凭证。`,
  })
  return { outcome: 'registered', affectedIds, state: next }
}

/**
 * 补准换件时刻：只更新同一条事件，只重算口径归属发生变化的凭证。
 * 重复提交同一时刻为 noop，不产生重算、不新增事件。
 */
export function correctEventTime(
  state: ReviewState,
  eventKey: string,
  replacedAt: string,
  source: string,
  now: string,
): ActionResult {
  const eventIndex = state.events.findIndex(event => event.eventKey === eventKey)
  if (eventIndex < 0) {
    return { outcome: 'error', error: `换件事件不存在：${eventKey}`, affectedIds: [], state }
  }
  const event = state.events[eventIndex]
  if (event.replacedAt === replacedAt) {
    return {
      outcome: 'noop',
      affectedIds: [],
      state: {
        ...state,
        log: log(state, { at: now, action: 'correction-noop', eventKey, detail: `补准时刻与已登记值一致（${formatStationTime(replacedAt)}），未重复重算。` }),
      },
    }
  }

  const linked = state.vouchers.filter(voucher => voucher.eyepieceId === event.eyepieceId)
  const beforeSignatures = new Map(linked.map(voucher => [voucher.id, basisSignature(resolveBasis(event, voucher.observedAt))]))
  const updatedEvent: StopChangeEvent = { ...event, replacedAt, correctedAt: now }
  const updatedEvents = state.events.map((item, index) => (index === eventIndex ? updatedEvent : item))
  const provisional: ReviewState = { ...state, events: updatedEvents }
  const affectedIds = linked
    .filter(voucher => beforeSignatures.get(voucher.id) !== basisSignature(resolveBasis(updatedEvent, voucher.observedAt)))
    .map(voucher => voucher.id)

  const next: ReviewState = { ...provisional, updatedAt: now }
  next.reviews = recomputeForVouchers(next, affectedIds, now, `手记补准换件时刻 ${formatStationTime(replacedAt)}（${source}），口径归属变化`)
  const codes = affectedIds
    .map(id => state.vouchers.find(v => v.id === id)?.code ?? id)
    .join('、')
  next.log = log(next, {
    at: now,
    action: 'time-corrected',
    eventKey,
    affectedIds,
    detail: `按${source}补准换件时刻为 ${formatStationTime(replacedAt)}；仅重算受影响凭证 ${affectedIds.length} 张${codes ? `（${codes}）` : ''}；其余凭证沿用原复核结果。`,
  })
  return { outcome: 'corrected', affectedIds, state: next }
}

/** 全量重算（手动按钮 / 排障用）；补准流程本身不走这里。 */
export function recomputeAll(state: ReviewState, now: string): ReviewState {
  const reviews = state.vouchers.map(voucher => reviewVoucher(voucher, state, now, '手动全量复核'))
  return {
    ...state,
    reviews,
    updatedAt: now,
    log: log(state, { at: now, action: 'recompute-all', detail: `全量重算 ${reviews.length} 张凭证。` }),
  }
}

/** 老师当下的收样建议：稳健图与待救图分组。 */
export function immediateDecision(state: ReviewState): {
  acceptNow: VoucherReview[]
  holdForNotebook: VoucherReview[]
  resolvedRescued: VoucherReview[]
  rejected: VoucherReview[]
} {
  return {
    acceptNow: state.reviews.filter(review => review.decision === 'accept-now'),
    holdForNotebook: state.reviews.filter(review => review.decision === 'hold-for-notebook'),
    resolvedRescued: state.reviews.filter(review => review.decision === 'rescued-by-old-ring'),
    rejected: state.reviews.filter(review => review.decision === 'reject'),
  }
}
