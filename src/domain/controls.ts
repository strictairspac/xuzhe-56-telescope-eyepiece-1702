import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {key: 'aperture', label: '主镜有效口径', type: 'number', unit: 'mm', min: 40, max: 500, step: 1},
  {key: 'focal', label: '主镜焦距', type: 'number', unit: 'mm', min: 200, max: 5000, step: 1},
  {key: 'barlow', label: '增倍系数', type: 'number', min: 1, max: 5, step: 0.1},
  {key: 'target', label: '目标视直径含边缘', type: 'number', unit: '°', min: 0.05, max: 12, step: 0.01},
  {key: 'pupilMin', label: '最低出瞳', type: 'number', unit: 'mm', min: 0.2, max: 7, step: 0.1},
  {key: 'pupilMax', label: '最高出瞳', type: 'number', unit: 'mm', min: 0.2, max: 10, step: 0.1},
  {key: 'preferred', label: '偏好倍率', type: 'number', unit: '×', min: 10, max: 700, step: 1},
  {key: 'minPower', label: '最低倍率', type: 'number', unit: '×', min: 5, max: 700, step: 1},
  {key: 'maxPower', label: '当前气流倍率上限', type: 'number', unit: '×', min: 10, max: 700, step: 1},
  {key: 'relief', label: '最低眼距', type: 'number', unit: 'mm', min: 0, max: 40, step: 1},
]

export const scenarios: Scenario[] = [
  {name: '星团广域', description: '优先看全稀疏外缘，倍率偏好设为 40 倍。', values: {aperture: 120, focal: 900, barlow: 1, target: 1.45, pupilMin: 1.5, pupilMax: 5, preferred: 40, minPower: 20, maxPower: 85, relief: 12}},
  {name: '月面细看', description: '装 2 倍增倍镜，观察局部环形山并保留周边。', values: {aperture: 120, focal: 900, barlow: 2, target: 0.38, pupilMin: 0.7, pupilMax: 1.15, preferred: 145, minPower: 120, maxPower: 175, relief: 14}},
  {name: '戴眼镜巡游', description: '不装增倍镜，眼距至少 19 毫米。', values: {aperture: 120, focal: 900, barlow: 1, target: 0.9, pupilMin: 1.2, pupilMax: 5, preferred: 55, minPower: 25, maxPower: 95, relief: 19}},
]
