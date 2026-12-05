/**
 * 交接页「星团样张」换光阑复核领域模型。
 *
 * 业务故事：同一枚目镜（星野 24 / O241）在同一观测夜更换过视场光阑圈，
 * 晚到的维修记录同时给出旧、新两种口径，换件登记只精确到“哪一晚”。
 * 每张凭证保留原签字结论，复核层按凭证当时的主镜组合与目标门槛重算，
 * 换件时刻补准后只重算口径归属发生变化的凭证，换件登记按幂等键去重。
 */

export type CaliberId = 'old' | 'new'

export interface StopCaliber {
  id: CaliberId
  /** 展示名，例如「旧光阑圈 φ28.6 mm」 */
  label: string
  /** 光阑直径 mm */
  stopMm: number
  /** 口径出处（维修单 / 旧登记 / 箱格实测） */
  source: string
}

export interface EyepieceSpec {
  id: string
  name: string
  /** 目镜焦距 mm */
  focal: number
  /** 表观视场 °（未量光阑时的近似口径备用） */
  apparent: number
  /** 有效眼距 mm */
  relief: number
  /** 目镜箱现行登记的实测视场光阑 mm（换件后为新口径） */
  stop?: number
}

export interface MirrorConfig {
  /** 主镜有效口径 mm */
  aperture: number
  /** 主镜焦距 mm */
  focal: number
  /** 增倍系数 */
  barlow: number
}

/** 凭证当时采用的观察门槛（随凭证快照保存，不随当前页面参数变化） */
export interface ReviewCriteria {
  pupilMin: number
  pupilMax: number
  minPower: number
  maxPower: number
  relief: number
  preferred: number
}

/** 原签字结论：只被引用、永不被复核流程改写 */
export interface OriginalSignature {
  voucherNo: string
  signer: string
  at: string
  conclusion: string
}

export interface ReviewVoucher {
  id: string
  /** 凭证编号，例如 PZ-20261205-A */
  code: string
  title: string
  /** 样张类型：星团素描 / 全景样张 */
  kind: 'cluster-panorama-sketch'
  eyepieceId: string
  /** 素描（曝光/观测）时刻 ISO，带站区时区偏移 */
  observedAt: string
  /** 凭证当时的主镜与增倍组合 */
  mirror: MirrorConfig
  /** 目标视直径含边缘 ° */
  targetDeg: number
  criteria: ReviewCriteria
  signature: OriginalSignature
  sketchNote?: string
}

/** 换件事件。eventKey 是幂等登记键；replacedAt 缺省表示只登记到夜。 */
export interface StopChangeEvent {
  /** 幂等键：目镜 + 观测夜 + 部件 */
  eventKey: string
  id: string
  eyepieceId: string
  part: 'field-stop-ring'
  /** 观测夜日期 YYYY-MM-DD（站区 +08:00，夜窗口为当日 12:00 至次日 12:00） */
  night: string
  /** 补准后的换件完成时刻（值班手记钟点），未补准时为 undefined */
  replacedAt?: string
  registeredAt: string
  correctedAt?: string
  /** 登记来源（晚到维修单） */
  source: string
  /** 维修单上关于时刻粒度的原文说明 */
  nightRecord: string
  oldCaliber: StopCaliber
  newCaliber: StopCaliber
}

/** 晚到的维修记录（可能同时携带新旧口径） */
export interface MaintenanceRecord {
  id: string
  arrivedAt: string
  title: string
  eyepieceId: string
  /** 该记录给出的口径（若只描述换件则可能两个口径都在正文） */
  caliber?: CaliberId
  stopMm?: number
  text: string
}

export type BasisMode =
  | 'precise' // 已有补准时刻，按钟点比较
  | 'night-ambiguous' // 只有夜粒度，观测落在当夜窗口，先后未知
  | 'before-night' // 观测在换件夜窗口之前，按旧口径（日期即可确定）
  | 'after-night' // 观测在换件夜窗口之后，按新口径
  | 'no-event' // 该目镜没有换件事件

export interface CaliberBasis {
  mode: BasisMode
  caliberId?: CaliberId
  stopMm?: number
  detail: string
}

export interface CheckSummary {
  fits: boolean
  fieldDeg: number
  magnification: number
  pupil: number
  reliefOk: boolean
  reasons: string[]
  detail: string
  /** 使用的光阑直径 */
  stopMm: number
}

/** 单张凭证的复核结论（复核层，不替换原签字） */
export interface VoucherReview {
  voucherId: string
  code: string
  eyepieceId: string
  observedAt: string
  targetDeg: number
  /** 按旧圈口径重算 */
  underOld: CheckSummary
  /** 按新圈口径重算 */
  underNew: CheckSummary
  /** 按当前已知换件时刻确定的口径依据 */
  basis: CaliberBasis
  /** 依据口径下的核算；夜粒度未知时为 null（新旧两列即区间） */
  resolved: CheckSummary | null
  /** 双口径稳健性分类 */
  classification: 'safe-both' | 'old-only' | 'new-only' | 'fails-both'
  /** 老师可执行的处置决定 */
  decision:
    | 'accept-now' // 换前换后都装得下，立即收样
    | 'rescued-by-old-ring' // 补准时刻证明绘制时旧圈在任，复核通过
    | 'hold-for-notebook' // 仅旧圈够宽且时刻未定，待手记
    | 'reject' // 按已确定口径不达标
    | 'review-only'
  recomputedAt: string
  recomputeReason: string
  /** 恒为 true：原签字结论保留 */
  signatureKept: true
}

export type ReviewLogAction =
  | 'case-created'
  | 'event-registered'
  | 'event-duplicate'
  | 'time-corrected'
  | 'correction-noop'
  | 'recompute-all'

export interface ReviewLogEntry {
  at: string
  action: ReviewLogAction
  detail: string
  eventKey?: string
  affectedIds?: string[]
}

/** 交接页复核面板的完整持久化状态（随浏览器工作区存储） */
export interface ReviewState {
  caseId: string
  title: string
  subtitle: string
  stationTimeZone: string
  eyepieces: EyepieceSpec[]
  vouchers: ReviewVoucher[]
  events: StopChangeEvent[]
  maintenanceRecords: MaintenanceRecord[]
  notebookHint: NotebookHint
  reviews: VoucherReview[]
  log: ReviewLogEntry[]
  createdAt: string
  updatedAt: string
}

export interface NotebookHint {
  title: string
  /** 明早唯一来得及查的那一条手记 */
  targetEntry: string
  /** 判定规则（查到什么、怎么救图） */
  decisionRule: string
}

/** 登记换件事件的入参（不带登记时间，幂等键为 eventKey） */
export type EventDraft = Omit<StopChangeEvent, 'id' | 'registeredAt' | 'correctedAt'>

export interface ActionResult {
  outcome: 'registered' | 'duplicate' | 'corrected' | 'noop' | 'error' | 'denied'
  error?: string
  affectedIds: string[]
  state: ReviewState
}
