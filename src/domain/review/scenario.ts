import { seedRecords } from '../records'
import { createReviewCase } from './engine'
import type { EventDraft, ReviewState } from './types'

/**
 * 本案例的固定数据（与 `src/domain/records.ts` 的箱格记录、`src/domain/controls.ts`
 * 的「星团广域」门槛、`src/domain/analysis.ts` 的视场公式完全同源）。
 *
 * 时间线（站区 +08:00）：
 *   2026-12-03 21:10  丙图凭证 PZ-C 观测（换件前两夜，口径无争议）
 *   2026-12-05 20:35  甲图 PZ-A 观测（目标门槛 1.60°）
 *   2026-12-05 23:52/23:58  两张同晚凭证由复核员林砚原签收录
 *   2026-12-05 22:50  乙图 PZ-B 观测（目标门槛 1.78°，只旧圈够宽）
 *   2026-12-06 00:20  星野24 光阑圈更换完成（值班手记有钟点；维修单只记 12/5 夜）
 *   2026-12-06 06:40  晚到的换件维修单 MR-NEW 签收，携带新旧口径
 *   2026-12-06 08:30  交接页复核建案（老师此刻要先收稳妥图，明早查手记）
 */

const o241 = seedRecords.find(item => item.id === 'O241')!

export const CASE_NOW = '2026-12-06T08:30:00+08:00'
export const SWAP_NIGHT = '2026-12-05'
/** 值班手记中唯一关键的钟点（明早可查的那一份手记） */
export const NOTEBOOK_REPLACED_AT = '2026-12-06T00:20:00+08:00'
export const NOTEBOOK_SOURCE = '值班手记 NB-20261206（12月6日 00:20 条）'
/** 若手记给出的是另一个钟点，引擎仍可正确判定（测试覆盖 21:40 不利分支）。 */
export const ADVERSE_REPLACED_AT = '2026-12-05T21:40:00+08:00'

export const STATION_MIRROR = { aperture: 120, focal: 900, barlow: 1 } as const

/** 星团广域门槛（与 scenarios[0] 一致；眼距 12 为含边观察的现场要求） */
export const CLUSTER_CRITERIA = {
  pupilMin: 1.5,
  pupilMax: 5,
  minPower: 20,
  maxPower: 85,
  relief: 12,
  preferred: 40,
} as const

export const reviewEyepieces = [
  {
    id: o241.id,
    name: o241.name,
    focal: Number(o241.values.focal),
    apparent: Number(o241.values.apparent),
    relief: Number(o241.values.relief),
    stop: Number(o241.values.stop),
  },
]

export const reviewVouchers = [
  {
    id: 'V-PZ-20261203-C',
    code: 'PZ-20261203-C',
    title: '昴团普查·前一夜样片（丙）',
    kind: 'cluster-panorama-sketch' as const,
    eyepieceId: 'O241',
    observedAt: '2026-12-03T21:10:00+08:00',
    mirror: { ...STATION_MIRROR },
    targetDeg: 1.45,
    criteria: { ...CLUSTER_CRITERIA },
    signature: {
      voucherNo: 'PZ-20261203-C',
      signer: '复核员 林砚',
      at: '2026-12-03T23:20:00+08:00',
      conclusion: '目标居中、视场有余，倍率出瞳眼距均达标，同意归档为星团普查样片。',
    },
    sketchNote: '换件前两夜绘制，与本次光阑更换无关，用作增量重算的 unaffected 对照。',
  },
  {
    id: 'V-PZ-20261205-A',
    code: 'PZ-20261205-A',
    title: '昴星团外缘·全景草图（甲）',
    kind: 'cluster-panorama-sketch' as const,
    eyepieceId: 'O241',
    observedAt: '2026-12-05T20:35:00+08:00',
    mirror: { ...STATION_MIRROR },
    targetDeg: 1.6,
    criteria: { ...CLUSTER_CRITERIA },
    signature: {
      voucherNo: 'PZ-20261205-A',
      signer: '复核员 林砚',
      at: '2026-12-05T23:52:00+08:00',
      conclusion: '甲图完整包住昴团外缘并预留边缘，全部条件达标，同意收作星团全景样张。',
    },
    sketchNote: '同晚两张图之一；目标门槛 1.60°，旧圈 1.821°、新圈 1.719° 都装得下。',
  },
  {
    id: 'V-PZ-20261205-B',
    code: 'PZ-20261205-B',
    title: '双团同框·全景草图（乙）',
    kind: 'cluster-panorama-sketch' as const,
    eyepieceId: 'O241',
    observedAt: '2026-12-05T22:50:00+08:00',
    mirror: { ...STATION_MIRROR },
    targetDeg: 1.78,
    criteria: { ...CLUSTER_CRITERIA },
    signature: {
      voucherNo: 'PZ-20261205-B',
      signer: '复核员 林砚',
      at: '2026-12-05T23:58:00+08:00',
      conclusion: '乙图双团同框、构图完整，现场目检无切边，同意收作星团全景样张。',
    },
    sketchNote: '同晚两张图之一；目标门槛 1.78°，仅旧圈 φ28.6（真视场 1.821°）够宽，新圈 φ27.0 仅 1.719° 会出画。',
  },
]

export const maintenanceRecords = [
  {
    id: 'MR-OLD-20261120',
    arrivedAt: '2026-11-20T18:05:00+08:00',
    title: '星野 24 旧光阑圈实测登记（旧口径）',
    eyepieceId: 'O241',
    caliber: 'old' as const,
    stopMm: 28.6,
    text: '箱格核对：星野 24（O241）原配视场光阑圈内径实测 φ28.6 mm，圈缘轻微磨损，已报备件。此为换件前旧口径。',
  },
  {
    id: 'MR-NEW-20261206',
    arrivedAt: '2026-12-06T06:40:00+08:00',
    title: '星野 24 光阑圈更换维修单（晚到·含新旧口径）',
    eyepieceId: 'O241',
    stopMm: 27.0,
    text: '12 月 5 日观测夜更换星野 24 视场光阑圈：旧圈 φ28.6 mm 拆下留存，新圈 φ27.0 mm 装妥，与目镜箱现行登记（实测 27 mm）一致。换件时刻栏只登记到“12/5 夜”，具体钟点见当夜值班手记。本单于次日清晨签收，属晚到记录。',
  },
]

/** 从晚到维修单登记的换件事件草稿：只有夜粒度，没有 precise 时刻。 */
export const STOP_EVENT_DRAFT: EventDraft = {
  eventKey: 'O241:2026-12-05:field-stop-ring',
  eyepieceId: 'O241',
  part: 'field-stop-ring',
  night: SWAP_NIGHT,
  source: '晚到维修单 MR-NEW-20261206（2026-12-06 06:40 签收）',
  nightRecord: '换件时刻仅登记“12月5日夜”，未写钟点；钟点见值班手记。',
  oldCaliber: {
    id: 'old',
    label: '旧光阑圈 φ28.6 mm',
    stopMm: 28.6,
    source: '维修记录 MR-OLD-20261120 旧圈实测',
  },
  newCaliber: {
    id: 'new',
    label: '新光阑圈 φ27.0 mm',
    stopMm: 27.0,
    source: '维修单 MR-NEW-20261206 与目镜箱 O241 现行实测',
  },
}

export const notebookHint = {
  title: '值班手记（明早只来得及查这一份）',
  targetEntry: '2026-12-06 00:20 条：「星野 24 光阑圈更换完毕，新圈 φ27.0，旧圈 φ28.6 入备件袋」',
  decisionRule:
    '拿手记里的换件完成钟点，与乙图凭证 PZ-20261205-B 的观测时刻 2026-12-05 22:50 比较：' +
    '换件时刻晚于 22:50（夹具手记为 12-06 00:20）→ 乙图绘制时旧圈 φ28.6 在任，真视场 1.821° ≥ 目标 1.78°，乙图可救下；' +
    '换件时刻早于 22:50（如 21:40）→ 乙图用新圈 φ27.0，真视场 1.719° < 1.78°，目标出画，不能收；' +
    '若手记仍无钟点，乙图维持待查，不得用维修单口径推定。',
}

/** 首次打开交接页时装载的复核案例状态（夜粒度，尚未查手记）。 */
export function buildSeedReviewState(now: string = CASE_NOW): ReviewState {
  const event = { ...STOP_EVENT_DRAFT, id: STOP_EVENT_DRAFT.eventKey, registeredAt: '2026-12-06T06:40:00+08:00' }
  return createReviewCase(
    {
      caseId: 'XZ-56-PANO-STOP-20261205',
      title: '星团全景样张·同一目镜换光阑复核',
      subtitle: '松顶学校观测组 · 北桌 120 mm 折射镜（F=900 mm）· 星野 24（O241）',
      stationTimeZone: 'Asia/Shanghai',
      eyepieces: reviewEyepieces,
      vouchers: reviewVouchers.map(voucher => ({ ...voucher, mirror: { ...voucher.mirror }, criteria: { ...voucher.criteria }, signature: { ...voucher.signature } })),
      events: [event],
      maintenanceRecords: maintenanceRecords.map(record => ({ ...record })),
      notebookHint,
    },
    now,
  )
}
