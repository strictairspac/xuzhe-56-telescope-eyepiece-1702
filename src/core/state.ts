import { fields } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { buildSeedReviewState } from '../domain/review/scenario'
import { buildSeedWorkspace } from '../domain/review/seed'
import { correctEventTime, recomputeAll, registerStopEvent } from '../domain/review/engine'
import type { EventDraft, ActionResult, ReviewState } from '../domain/review/types'
import type { Item, Parameters, Role, Snapshot, State } from './types'

export function createWorkspace() {
  const stored = readState()
  let current: State = stored ?? buildSeedWorkspace()
  // 旧版浏览器存储没有复核切片时，装载本次「换光阑·星团样张」交接案例；
  // 已有 review（例如评测脚本预置）则原样保留，绝不覆盖。
  if (!current.review) current = { ...current, review: buildSeedReviewState() }
  if (!stored) writeState(current)
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function reviewResult(result: ActionResult): { error: string; outcome: ActionResult['outcome']; affectedIds: string[] } {
    if (result.error) return { error: result.error, outcome: result.outcome, affectedIds: [] }
    const error = commit({ ...current, review: result.state })
    return error
      ? { error, outcome: result.outcome, affectedIds: result.affectedIds }
      : { error: '', outcome: result.outcome, affectedIds: result.affectedIds }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    // —— 星团样张换光阑复核 ——
    review(): ReviewState | undefined { return current.review },
    reviewRegisterEvent(draft: EventDraft) {
      if (current.role === 'reader') return { error: '访客仅可查看复核资料。', outcome: 'denied' as const, affectedIds: [] }
      return reviewResult(registerStopEvent(current.review!, draft, new Date().toISOString()))
    },
    reviewCorrectTime(eventKey: string, replacedAt: string, source: string) {
      if (current.role === 'reader') return { error: '访客仅可查看复核资料。', outcome: 'denied' as const, affectedIds: [] }
      if (!replacedAt) return { error: '请填写手记中的换件完成时刻。', outcome: 'error' as const, affectedIds: [] }
      return reviewResult(correctEventTime(current.review!, eventKey, replacedAt, source, new Date().toISOString()))
    },
    reviewRecomputeAll() {
      if (current.role === 'reader') return '访客仅可查看复核资料。'
      const error = commit({ ...current, review: recomputeAll(current.review!, new Date().toISOString()) })
      return error
    },
  }
}

export const workspace = createWorkspace()
