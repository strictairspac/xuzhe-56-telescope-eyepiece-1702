import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {key: 'focal', label: '目镜焦距', type: 'number', unit: 'mm', min: 2, max: 80, step: 0.1},
  {key: 'apparent', label: '表观视场', type: 'number', unit: '°', min: 20, max: 120, step: 1},
  {key: 'stop', label: '实测视场光阑（未知填 0）', type: 'number', unit: 'mm', min: 0, max: 60, step: 0.1},
  {key: 'relief', label: '有效眼距', type: 'number', unit: 'mm', min: 1, max: 50, step: 0.1},
]

export const seedRecords: Item[] = [
  {id: 'O241', name: '星野 24', group: '广域镜盒', values: {focal: 24, apparent: 68, stop: 27, relief: 17}, note: '实测视场光阑 27 毫米，橡胶眼罩可折。'},
  {id: 'O321', name: '页边 32', group: '广域镜盒', values: {focal: 32, apparent: 50, stop: 27.4, relief: 22}, note: '眼距长，方便初次戴眼镜试观。'},
  {id: 'O201', name: '岬线 20', group: '广域镜盒', values: {focal: 20, apparent: 70, stop: 0, relief: 19}, note: '镜身标签记有表观视场，未拆内圈测光阑。'},
  {id: 'O141', name: '衡星 14', group: '中焦镜盒', values: {focal: 14, apparent: 72, stop: 17.3, relief: 18}, note: '边缘定位刻线校对完毕。'},
  {id: 'O121', name: '杉环 12', group: '中焦镜盒', values: {focal: 12, apparent: 60, stop: 12.3, relief: 20}, note: '调焦行程与衡星有差异。'},
  {id: 'O091', name: '北檐 9', group: '月面镜盒', values: {focal: 9, apparent: 58, stop: 0, relief: 15}, note: '仅用表观视场参与计算，保留足够月面边缘。'},
  {id: 'O061', name: '裂隙 6', group: '月面镜盒', values: {focal: 6, apparent: 50, stop: 5.2, relief: 8}, note: '短眼距，戴眼镜时通常无法看全。'},
]
