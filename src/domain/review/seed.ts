import { evaluate } from '../analysis'
import { seedRecords } from '../records'
import { buildSeedReviewState, reviewVouchers } from './scenario'
import type { Item, Snapshot, State } from '../../core/types'

/**
 * 首次打开交接页时的完整样例工作区：
 * - 7 枚箱格目镜保持种子数据（O241 现行登记为新圈 φ27）；
 * - 三张凭证各对应一份演算快照与一条已签发交接凭证，签名结论原样保留；
 * - 快照按签发当时的口径核算（三张图都在 2026-12-06 00:20 换件之前绘制/签发，
 *   当时 O241 装的是旧圈 φ28.6）；
 * - review 切片承载换件时序复核与补准重算流程。
 */
export function buildSeedWorkspace(): State {
  const items: Item[] = structuredClone(seedRecords)
  const review = buildSeedReviewState()
  const o241 = items.find(item => item.id === 'O241')!
  const oldStop = review.events[0]?.oldCaliber.stopMm ?? 28.6

  const runs: Snapshot[] = reviewVouchers.map(voucher => {
    // 当时的 O241 记录：焦距/表观/眼距同箱格，光阑为换件前旧圈口径。
    const atTimeItem: Item = {
      ...o241,
      values: { ...o241.values, stop: oldStop },
      note: `凭证 ${voucher.code} 签发当时口径：旧光阑圈 φ${oldStop} mm。`,
    }
    return {
      id: voucher.id,
      at: voucher.signature.at,
      scenario: `星团广域·${voucher.code}`,
      parameters: {
        aperture: voucher.mirror.aperture,
        focal: voucher.mirror.focal,
        barlow: voucher.mirror.barlow,
        target: voucher.targetDeg,
        pupilMin: voucher.criteria.pupilMin,
        pupilMax: voucher.criteria.pupilMax,
        minPower: voucher.criteria.minPower,
        maxPower: voucher.criteria.maxPower,
        relief: voucher.criteria.relief,
        preferred: voucher.criteria.preferred,
      },
      inputs: [`${o241.name} · ${o241.id}`],
      result: evaluate([atTimeItem], {
        aperture: voucher.mirror.aperture,
        focal: voucher.mirror.focal,
        barlow: voucher.mirror.barlow,
        target: voucher.targetDeg,
        pupilMin: voucher.criteria.pupilMin,
        pupilMax: voucher.criteria.pupilMax,
        minPower: voucher.criteria.minPower,
        maxPower: voucher.criteria.maxPower,
        relief: voucher.criteria.relief,
        preferred: voucher.criteria.preferred,
      }),
    }
  }).sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

  const handoffs = reviewVouchers
    .map(voucher => ({
      runId: voucher.id,
      at: voucher.signature.at,
      note: `${voucher.signature.signer} 签发（${voucher.signature.voucherNo}）：${voucher.signature.conclusion}`,
    }))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

  return { items, runs, handoffs, role: 'operator', review }
}
