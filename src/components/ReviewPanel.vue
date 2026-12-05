<script setup lang="ts">
import { computed, ref } from 'vue'
import { useWorkspace, workspace } from '../store'
import { formatStationTime, immediateDecision } from '../domain/review/engine'
import { trueFieldDeg } from '../domain/analysis'
import { buildReviewReport, renderReviewMarkdown } from '../domain/review/report'
import { NOTEBOOK_REPLACED_AT, NOTEBOOK_SOURCE, STOP_EVENT_DRAFT } from '../domain/review/scenario'
import type { VoucherReview } from '../domain/review/types'

const app = useWorkspace()
const review = computed(() => app.state.review!)

const notebookTime = ref('')
const feedback = ref<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null)

const canAct = computed(() => app.state.role !== 'reader')
const event = computed(() => review.value.events[0])
const stationFocal = 900
const decision = computed(() => immediateDecision(review.value))
const counts = computed(() => ({
  accept: decision.value.acceptNow.length,
  hold: decision.value.holdForNotebook.length,
  rescued: decision.value.resolvedRescued.length,
  rejected: decision.value.rejected.length,
  events: review.value.events.length,
}))

const nightCards = computed(() =>
  review.value.vouchers
    .filter(voucher => voucher.observedAt.startsWith('2026-12-05'))
    .map(voucher => ({ voucher, review: review.value.reviews.find(row => row.voucherId === voucher.id)! })),
)
const otherCards = computed(() =>
  review.value.vouchers
    .filter(voucher => !voucher.observedAt.startsWith('2026-12-05'))
    .map(voucher => ({ voucher, review: review.value.reviews.find(row => row.voucherId === voucher.id)! })),
)
const logDesc = computed(() => [...review.value.log].reverse())

function fmt(iso: string, seconds = false) {
  return formatStationTime(iso, seconds)
}

function pillOf(row: VoucherReview): { label: string; tone: 'good' | 'warn' | 'neutral' } {
  switch (row.decision) {
    case 'accept-now': return { label: '稳妥·双圈皆容', tone: 'good' }
    case 'rescued-by-old-ring': return { label: '手记补准·旧圈救回', tone: 'good' }
    case 'hold-for-notebook': return { label: '仅旧圈够宽·待手记', tone: 'warn' }
    case 'reject': return { label: '口径不足·不予收录', tone: 'warn' }
    default: return { label: '仅复核', tone: 'neutral' }
  }
}

function decisionText(row: VoucherReview): string {
  const oldField = row.underOld.fieldDeg.toFixed(3)
  const newField = row.underNew.fieldDeg.toFixed(3)
  const target = row.targetDeg.toFixed(2)
  switch (row.decision) {
    case 'accept-now':
      return `旧圈 φ${row.underOld.stopMm.toFixed(1)}° 视场 ${oldField}°、新圈 φ${row.underNew.stopMm.toFixed(1)} 视场 ${newField}°，都不小于目标 ${target}°；倍率 ${row.underOld.magnification.toFixed(1)}×、出瞳 ${row.underOld.pupil.toFixed(2)} mm、眼距达标。换前换后都装得下，此刻即可收作全景样张。`
    case 'hold-for-notebook':
      return `旧圈视场 ${oldField}° 盖得住目标 ${target}°（余量 ${(row.underOld.fieldDeg - row.targetDeg).toFixed(3)}°），新圈视场 ${newField}° 已小于目标（差 ${(row.targetDeg - row.underNew.fieldDeg).toFixed(3)}°）。换件只登记到夜，乙图观测与换件钟点的先后未知，需查值班手记。`
    case 'rescued-by-old-ring':
      return `${row.basis.detail} 按旧圈重算真视场 ${row.resolved?.fieldDeg.toFixed(3)}° ≥ 目标 ${target}°，全部门槛通过；原签字结论保留，该图可收。`
    case 'reject':
      return `${row.basis.detail} 按新圈重算 ${row.resolved?.detail ?? ''}；${row.resolved?.reasons.join('、') || '真视场不足'}。原签字仍归档保留，但复核层判定不能收作全景样张。`
    default:
      return row.basis.detail
  }
}

function codesOf(ids: string[]): string {
  return ids.map(id => review.value.vouchers.find(voucher => voucher.id === id)?.code ?? id).join('、')
}

function showResult(result: { error: string; outcome: string; affectedIds: string[] }, okText: (codes: string) => string) {
  if (result.error) {
    feedback.value = { tone: 'err', text: result.error }
    return
  }
  if (result.outcome === 'corrected' || result.outcome === 'registered') {
    feedback.value = { tone: 'ok', text: okText(codesOf(result.affectedIds)) }
  } else if (result.outcome === 'duplicate') {
    feedback.value = { tone: 'warn', text: `幂等命中：换件事件「${STOP_EVENT_DRAFT.eventKey}」已登记，未重复登记；当前换件事件共 ${counts.value.events} 条。` }
  } else if (result.outcome === 'noop') {
    feedback.value = { tone: 'warn', text: '该补准时刻与已登记值相同，重试没有重复重算；受影响凭证集为空。' }
  } else {
    feedback.value = { tone: 'ok', text: '操作完成。' }
  }
}

function applyCanonicalNotebook() {
  showResult(
    workspace.reviewCorrectTime(STOP_EVENT_DRAFT.eventKey, NOTEBOOK_REPLACED_AT, NOTEBOOK_SOURCE),
    codes => `已按值班手记补准换件时刻为 ${fmt(NOTEBOOK_REPLACED_AT, true)}（+08:00）。只重算受影响凭证 ${codes || '（无）'}；未受影响的凭证沿用原复核结果，换件事件仍为同一条。`,
  )
}

function applyManualTime() {
  const raw = notebookTime.value.trim()
  if (!raw) {
    feedback.value = { tone: 'err', text: '请先选择手记里的换件完成时刻（站区时间），或直接使用上方手记记录值。' }
    return
  }
  const iso = raw.length === 16 ? `${raw}:00+08:00` : raw.length === 19 ? `${raw}+08:00` : raw
  showResult(
    workspace.reviewCorrectTime(STOP_EVENT_DRAFT.eventKey, iso, '交接页手工录入手记时刻'),
    codes => `已补准换件时刻为 ${fmt(iso, true)}。只重算口径归属变化的凭证 ${codes || '（无）'}。`,
  )
}

function retryRegister() {
  showResult(
    workspace.reviewRegisterEvent(STOP_EVENT_DRAFT),
    codes => `换件登记完成，重算相关凭证 ${codes || '（无）'}。`,
  )
}

function recomputeAll() {
  const error = workspace.reviewRecomputeAll()
  feedback.value = error
    ? { tone: 'err', text: error }
    : { tone: 'ok', text: '已对全部凭证执行全量复核，审计日志追加一条 recompute-all。' }
}

function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportJson() {
  download(`星团样张复核-${review.value.caseId}.json`, JSON.stringify(buildReviewReport(review.value), null, 2), 'application/json;charset=utf-8')
}

function exportMarkdown() {
  download(`星团样张交接复核结论.md`, renderReviewMarkdown(buildReviewReport(review.value)), 'text/markdown;charset=utf-8')
}
</script>

<template>
  <section class="review-case" aria-labelledby="review-case-title">
    <div class="review-head panel">
      <div class="review-head-copy">
        <p class="review-kicker">交接页面 · 星团全景样张复核</p>
        <h2 id="review-case-title">{{ review.title }}</h2>
        <p class="review-subtitle">{{ review.subtitle }}</p>
      </div>
      <div class="review-stats" aria-label="复核计数">
        <StatusPill tone="good">稳妥可收 {{ counts.accept }}</StatusPill>
        <StatusPill tone="warn">待手记 {{ counts.hold }}</StatusPill>
        <StatusPill tone="good">补准救回 {{ counts.rescued }}</StatusPill>
        <StatusPill :tone="counts.rejected ? 'warn' : 'neutral'">不通过 {{ counts.rejected }}</StatusPill>
      </div>
    </div>

    <div class="decision-grid">
      <article v-for="card in nightCards" :key="card.voucher.id" class="panel decision-card" :data-decision="card.review.decision">
        <header class="decision-head">
          <div>
            <h3>{{ card.voucher.code }} · {{ card.voucher.title }}</h3>
            <small>观测 {{ fmt(card.voucher.observedAt) }} · 目标门槛 {{ card.voucher.targetDeg.toFixed(2) }}° · {{ card.voucher.mirror.aperture }}mm/F{{ card.voucher.mirror.focal }}{{ card.voucher.mirror.barlow > 1 ? '×' + card.voucher.mirror.barlow : '' }}</small>
          </div>
          <StatusPill :tone="pillOf(card.review).tone">{{ pillOf(card.review).label }}</StatusPill>
        </header>
        <p class="decision-text">{{ decisionText(card.review) }}</p>
        <div class="field-pair">
          <div class="field-chip" :class="{ bad: !card.review.underOld.fits }">
            <span>旧圈 φ{{ card.review.underOld.stopMm.toFixed(1) }}</span>
            <strong>{{ card.review.underOld.fieldDeg.toFixed(3) }}°</strong>
            <small>{{ card.review.underOld.fits ? '装得下' : '出画' }}</small>
          </div>
          <div class="field-chip" :class="{ bad: !card.review.underNew.fits }">
            <span>新圈 φ{{ card.review.underNew.stopMm.toFixed(1) }}</span>
            <strong>{{ card.review.underNew.fieldDeg.toFixed(3) }}°</strong>
            <small>{{ card.review.underNew.fits ? '装得下' : '出画' }}</small>
          </div>
        </div>
        <p class="sig-quote">
          <span class="sig-tag">原签字结论保留</span>
          {{ card.voucher.signature.signer }} · {{ fmt(card.voucher.signature.at) }} 签：「{{ card.voucher.signature.conclusion }}」
        </p>
      </article>
    </div>

    <div v-for="card in otherCards" :key="card.voucher.id" class="panel other-card">
      <span class="other-code">{{ card.voucher.code }}</span>
      <div class="other-body">
        <h3>{{ card.voucher.title }}</h3>
        <p>{{ decisionText(card.review) }}</p>
        <p class="sig-quote"><span class="sig-tag">原签字结论保留</span>{{ card.voucher.signature.signer }} · {{ fmt(card.voucher.signature.at) }} 签：「{{ card.voucher.signature.conclusion }}」</p>
      </div>
      <StatusPill :tone="pillOf(card.review).tone">{{ pillOf(card.review).label }}</StatusPill>
    </div>

    <div class="review-grid">
      <section class="panel review-table-panel">
        <div class="actions review-table-head">
          <h2>凭证复核台账</h2>
          <div class="actions">
            <AppButton class="small-button" :disabled="!canAct" @click="recomputeAll">全量重算</AppButton>
            <AppButton class="small-button" :disabled="!canAct" @click="exportJson">导出复核 JSON</AppButton>
            <AppButton class="small-button" :disabled="!canAct" @click="exportMarkdown">导出结论 MD</AppButton>
          </div>
        </div>
        <div class="table-scroll">
          <table class="review-table">
            <thead>
              <tr>
                <th>凭证 / 原签字</th>
                <th>观测时刻</th>
                <th>目标</th>
                <th>旧圈真视场</th>
                <th>新圈真视场</th>
                <th>当时口径依据</th>
                <th>复核决定</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="voucher in review.vouchers" :key="voucher.id">
                <td class="sig-cell">
                  <strong>{{ voucher.code }}</strong> {{ voucher.title }}
                  <small class="sig-block">{{ voucher.signature.signer }} · {{ fmt(voucher.signature.at) }}：{{ voucher.signature.conclusion }}</small>
                </td>
                <td>{{ fmt(voucher.observedAt) }}</td>
                <td>{{ voucher.targetDeg.toFixed(2) }}°</td>
                <td :class="{ 'cell-bad': !review.reviews.find(r => r.voucherId === voucher.id)!.underOld.fits }">
                  {{ review.reviews.find(r => r.voucherId === voucher.id)!.underOld.fieldDeg.toFixed(3) }}°
                  {{ review.reviews.find(r => r.voucherId === voucher.id)!.underOld.fits ? '✓' : '✗' }}
                </td>
                <td :class="{ 'cell-bad': !review.reviews.find(r => r.voucherId === voucher.id)!.underNew.fits }">
                  {{ review.reviews.find(r => r.voucherId === voucher.id)!.underNew.fieldDeg.toFixed(3) }}°
                  {{ review.reviews.find(r => r.voucherId === voucher.id)!.underNew.fits ? '✓' : '✗' }}
                </td>
                <td class="basis-cell">{{ review.reviews.find(r => r.voucherId === voucher.id)!.basis.detail }}</td>
                <td><StatusPill :tone="pillOf(review.reviews.find(r => r.voucherId === voucher.id)!).tone">{{ pillOf(review.reviews.find(r => r.voucherId === voucher.id)!).label }}</StatusPill></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!canAct" class="feedback" role="note">访客身份只读；切换到录入员或复核员可执行补准与重算。</p>
      </section>

      <aside class="review-side">
        <section class="panel">
          <h2>换件事件与新旧口径</h2>
          <dl class="event-meta">
            <dt>幂等键</dt><dd><code>{{ event?.eventKey }}</code></dd>
            <dt>登记夜</dt><dd>{{ event?.night }}（观测夜窗口 12:00→次日 12:00，站区 +08:00）</dd>
            <dt>补准时刻</dt>
            <dd>
              <span v-if="event?.replacedAt" class="ok-text">{{ fmt(event.replacedAt, true) }}（已按手记补准）</span>
              <span v-else class="warn-text">仅记到夜，钟点待值班手记</span>
            </dd>
            <dt>旧口径</dt><dd>{{ event?.oldCaliber.label }} · 真视场 {{ event ? trueFieldDeg(event.oldCaliber.stopMm, stationFocal).toFixed(3) : '—' }}°（F={{ stationFocal }}）</dd>
            <dt>新口径</dt><dd>{{ event?.newCaliber.label }} · 真视场 {{ event ? trueFieldDeg(event.newCaliber.stopMm, stationFocal).toFixed(3) : '—' }}°（F={{ stationFocal }}）</dd>
          </dl>
          <ul class="maintenance-list">
            <li v-for="record in review.maintenanceRecords" :key="record.id">
              <strong>{{ record.id }} · {{ record.title }}</strong>
              <small>{{ fmt(record.arrivedAt, true) }} 签收</small>
              <p>{{ record.text }}</p>
            </li>
          </ul>
        </section>

        <section class="panel notebook-panel">
          <h2>{{ review.notebookHint.title }}</h2>
          <p class="notebook-entry">📓 {{ review.notebookHint.targetEntry }}</p>
          <p class="notebook-rule">{{ review.notebookHint.decisionRule }}</p>
          <div class="actions review-actions">
            <AppButton primary :disabled="!canAct" @click="applyCanonicalNotebook">查完手记：补准 12/6 00:20 并重算受影响凭证</AppButton>
          </div>
          <label class="field notebook-time">
            <span>或手工录入手记钟点（站区时间）</span>
            <input v-model="notebookTime" type="datetime-local" step="60" :disabled="!canAct" placeholder="2026-12-06T00:20" />
            <div class="actions">
              <AppButton :disabled="!canAct" @click="applyManualTime">补准并只重算受影响凭证</AppButton>
              <AppButton :disabled="!canAct" @click="retryRegister">重试登记换件（幂等）</AppButton>
            </div>
          </label>
          <p v-if="feedback" class="feedback" :data-tone="feedback.tone" role="status">{{ feedback.text }}</p>
        </section>

        <section class="panel">
          <h2>审计日志（不重复登记）</h2>
          <ol class="log-list">
            <li v-for="entry in logDesc" :key="entry.at + entry.action + entry.detail">
              <span class="log-time">{{ fmt(entry.at, true) }}</span>
              <span class="log-action">{{ entry.action }}</span>
              <p>{{ entry.detail }}</p>
            </li>
          </ol>
        </section>
      </aside>
    </div>
  </section>
</template>
