import type { Item, Parameters, Result } from '../core/types'

function positive(value: string | number | undefined, fallback: number): number {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

export type EvalRow = {
  item: Item
  magnification: number
  pupil: number
  stop: number
  field: number
  reasons: string[]
  score: number
}

/** 已量视场光阑时的真视场估算：2·atan(光阑直径 ÷ 2·有效焦距)，单位度。 */
export function trueFieldDeg(stopMm: number, effectiveFocal: number): number {
  return 360 * Math.atan(stopMm / (2 * effectiveFocal)) / Math.PI
}

/** 单枚目镜在给定主镜/目标/门槛下的逐镜核算，演算页与凭证复核共用同一套公式。 */
export function computeRow(item: Item, parameters: Parameters): EvalRow {
  const aperture = positive(parameters.aperture, 120)
  const focal = positive(parameters.focal, 900) * positive(parameters.barlow, 1)
  const target = positive(parameters.target, 1.45)
  const pupilMin = positive(parameters.pupilMin, 1.5)
  const pupilMax = positive(parameters.pupilMax, 5)
  const minPower = positive(parameters.minPower, 20)
  const maxPower = positive(parameters.maxPower, 85)
  const preferred = positive(parameters.preferred, 40)
  const relief = positive(parameters.relief, 0)
  const magnification = focal / positive(item.values.focal, 24)
  const pupil = aperture / magnification
  const stop = positive(item.values.stop, 0)
  const field = stop ? trueFieldDeg(stop, focal) : positive(item.values.apparent, 50) / magnification
  const reasons: string[] = []
  if (magnification < minPower) reasons.push('倍率低于要求')
  if (magnification > maxPower) reasons.push('倍率超过气流上限')
  if (pupil < pupilMin) reasons.push('出瞳过小')
  if (pupil > pupilMax) reasons.push('出瞳超过上限')
  if (field < target) reasons.push('目标出画')
  if (positive(item.values.relief, 0) < relief) reasons.push('眼距不足')
  return { item, magnification, pupil, stop, field, reasons, score: Math.abs(Math.log(magnification / preferred)) }
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const target = positive(parameters.target, 1.45)
  const pupilMin = positive(parameters.pupilMin, 1.5)
  const pupilMax = positive(parameters.pupilMax, 5)
  const minPower = positive(parameters.minPower, 20)
  const maxPower = positive(parameters.maxPower, 85)
  const kind = target < 0.55 ? '月面细看' : target < 1.2 ? '中小目标' : '广域目标'
  const ordered = items
    .map(item => computeRow(item, parameters))
    .sort((a, b) => a.reasons.length - b.reasons.length || a.score - b.score || a.item.id.localeCompare(b.item.id))

  const usable = ordered.filter(row => !row.reasons.length)
  const recommendation = usable[0]
  const invalid = pupilMin > pupilMax || minPower > maxPower
  return {
    headline: !items.length ? '请先登记目镜' : invalid ? '请校对倍率和出瞳上下限' : `${kind}·${usable.length} 枚可用`,
    summary: recommendation ? `首选 ${recommendation.item.name}。它满足所有限制，且最接近 ${positive(parameters.preferred, 40)} 倍的观察偏好。` : '根据逐镜诊断调整门槛，或换另一支主镜试配。',
    metrics: [
      { label: '有效焦距', value: `${(positive(parameters.focal, 900) * positive(parameters.barlow, 1)).toFixed(0)} mm`, detail: '已计入增倍系数' },
      { label: '视场门槛', value: `${target.toFixed(2)}°`, detail: '应容纳目标与预留边缘' },
      { label: '首选出瞳', value: recommendation ? `${recommendation.pupil.toFixed(2)} mm` : '—', detail: `现场允许 ${pupilMin}–${pupilMax} 毫米` },
    ],
    findings: ordered.map(row => ({
      id: row.item.id, title: row.item.name,
      detail: `${row.magnification.toFixed(1)} 倍 · 出瞳 ${row.pupil.toFixed(2)} mm · 真视场 ${row.field.toFixed(2)}°（${row.stop ? '光阑法' : '表观视场近似'}）。${row.reasons.join('、')}`,
      value: row.reasons.length ? '条件不足' : row === recommendation ? '首选' : '备选',
      tone: row.reasons.length ? 'warn' : 'good',
    })),
    plot: { title: '逐镜真视场与目标门槛', unit: '°', variant: 'range', marks: ordered.map(row => ({label: row.item.name, value: Number(row.field.toFixed(3)), limit: target, group: row.reasons.length ? '不符合' : '可用'}))},
  }
}
