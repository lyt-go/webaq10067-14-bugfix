// 性能基线“复测清单”的领域逻辑与持久化。
//
// 每份清单严格绑定一个“观察轮次”（roundId）：即使两个轮次的图册分段同名
// （例如两轮都有“北坡/山脊/东谷”），它们也是两份互不相干的清单，不会因为
// 名称相同而把已撤回轮次的复测重新启动。
//
// 撤回剖析剖面时：
// - 复测尚未开始（待复测）→ 清单随剖面一并作废（已撤回/cancelled）；
// - 复测已经开始（复测中/已完成）→ 已开始的复测快照保留（撤回保留/retained），
//   复测人仍可凭轮次号、剖面编号、基线编号核实自己看到的有效记录。

import { resolveAtlasRound } from '@/atlas/rounds'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const RETEST_CHECKLISTS_KEY = 'perf-profile-desk:retest-checklists'

export type RetestItemStatus = '待复测' | '复测中' | '已完成'

export type RetestItem = {
  /** 轮次内唯一：<roundId>::<分片名>，跨轮次同名也不会撞键 */
  itemId: string
  name: string
  kind: '图册观察段' | '拆包分片'
  detail: string
  refCode?: string
  status: RetestItemStatus
}

export type ChecklistStatus = '待复测' | '复测中' | '已完成' | '已撤回' | '撤回保留'
export type WithdrawalMode = 'cancelled' | 'retained'

export type RetestChecklist = {
  roundId: string
  fingerprint: string
  profileId: number
  profileCode: string
  profileName: string
  profileVersion: string
  baselineId: number
  baselineCode: string
  status: ChecklistStatus
  items: RetestItem[]
  createdAt: string
  updatedAt: string
  startedAt?: string
  completedAt?: string
  withdrawnAt?: string
  withdrawalMode?: WithdrawalMode
  withdrawalNote?: string
}

type ChecklistListener = () => void

const listeners = new Set<ChecklistListener>()
let cache: RetestChecklist[] | null = null

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function nowText(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`
}

function readStore(): RetestChecklist[] {
  if (!hasLocalStorage()) return []
  const raw = window.localStorage.getItem(RETEST_CHECKLISTS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as RetestChecklist[]) : []
  } catch {
    return []
  }
}

function writeStore(checklists: RetestChecklist[]): void {
  cache = checklists
  if (hasLocalStorage()) {
    window.localStorage.setItem(RETEST_CHECKLISTS_KEY, JSON.stringify(checklists))
  }
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      /* ignore */
    }
  }
}

export function listChecklists(): RetestChecklist[] {
  if (cache === null) cache = readStore()
  return cache
}

export function getChecklist(roundId: string): RetestChecklist | null {
  const ref = roundId.trim()
  if (!ref) return null
  return listChecklists().find((c) => c.roundId === ref) ?? null
}

export function subscribeChecklists(listener: ChecklistListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== RETEST_CHECKLISTS_KEY) return
    cache = readStore()
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        /* ignore */
      }
    }
  })
}

function extractSegmentsFromNote(profile: EntryRow): { name: string; start: number; finish: number }[] {
  const note = String(profile['附注'] ?? '')
  const result: { name: string; start: number; finish: number }[] = []
  const re = /([一-龥A-Za-z0-9]+)[：:]\s*(\d+)\s*(?:至|->|–|-)\s*(\d+)\s*米/g
  for (const match of note.matchAll(re)) {
    result.push({ name: match[1], start: Number(match[2]), finish: Number(match[3]) })
  }
  return result
}

// 依据已确认剖面与其观察轮次构造清单（不写盘）。
export function buildChecklist(profile: EntryRow, baseline: EntryRow): RetestChecklist {
  const roundRef = String(profile['观察轮次'] ?? '').trim()
  const round = resolveAtlasRound(roundRef)
  const roundId = round?.roundId ?? (roundRef || `PROF-${Number(profile.id) || 0}`)
  const segments = round?.segments?.length ? round.segments : extractSegmentsFromNote(profile)

  const items: RetestItem[] = segments.map((seg) => ({
    itemId: `${roundId}::${seg.name}`,
    name: seg.name,
    kind: '图册观察段',
    detail: `${seg.start} 至 ${seg.finish} 米`,
    status: '待复测' as RetestItemStatus,
  }))

  // 若拆包分片模块里有显式挂到本轮次的分片（字段或附注带轮次号），一并纳入，
  // 且 itemId 同样带 roundId，杜绝跨轮次同名串扰。
  for (const chunk of listRows('chunk')) {
    const haystack = Object.values(chunk).map((v) => String(v)).join(' ')
    if (roundRef && haystack.includes(roundRef)) {
      items.push({
        itemId: `${roundId}::CHUNK::${String(chunk['登记编号'] ?? chunk.id)}`,
        name: String(chunk['分片编号'] ?? `分片#${chunk.id}`),
        kind: '拆包分片',
        detail: `所属捆包 ${String(chunk['所属捆包'] ?? '-')}；尺寸 ${String(chunk['分片尺寸'] ?? '-')}`,
        refCode: String(chunk['登记编号'] ?? ''),
        status: '待复测',
      })
    }
  }

  const ts = nowText()
  return {
    roundId,
    fingerprint: round?.fingerprint ?? '',
    profileId: Number(profile.id) || 0,
    profileCode: String(profile['登记编号'] || `PROF-${String(profile.id).padStart(4, '0')}`),
    profileName: String(profile['剖面名称'] ?? ''),
    profileVersion: String(profile['生效版本'] ?? ''),
    baselineId: Number(baseline.id) || 0,
    baselineCode: String(baseline['登记编号'] || `BASE-${String(baseline.id).padStart(4, '0')}`),
    status: '待复测',
    items,
    createdAt: ts,
    updatedAt: ts,
  }
}

// 同一轮次只保留一份清单：已存在则更新关联基线/剖面快照，不新建第二份。
export function upsertChecklist(checklist: RetestChecklist): RetestChecklist {
  const all = readStore()
  const index = all.findIndex((c) => c.roundId === checklist.roundId)
  let saved: RetestChecklist
  if (index >= 0) {
    const previous = all[index]
    saved = {
      ...previous,
      ...checklist,
      // 生命周期状态只允许显式动作推进；重建时保留已开始/已撤回状态。
      status: previous.status,
      startedAt: previous.startedAt,
      completedAt: previous.completedAt,
      withdrawnAt: previous.withdrawnAt,
      withdrawalMode: previous.withdrawalMode,
      withdrawalNote: previous.withdrawalNote,
      createdAt: previous.createdAt,
      updatedAt: nowText(),
    }
    all[index] = saved
  } else {
    saved = { ...checklist, updatedAt: nowText() }
    all.push(saved)
  }
  writeStore(all)
  return saved
}

// 剖面确认时落盘清单：同一轮次只有一份清单。若该轮清单此前随撤回作废，
// 同轮剖面被重新确认（“撤回并重开”）时在原记录上开启新一轮复测周期；
// 已开始/已完成/撤回保留的生命周期则原样保留，避免重复点击冲掉复测进度。
export function saveChecklistOnConfirm(checklist: RetestChecklist): RetestChecklist {
  const all = readStore()
  const index = all.findIndex((c) => c.roundId === checklist.roundId)
  if (index < 0) {
    const saved: RetestChecklist = { ...checklist, updatedAt: nowText() }
    all.push(saved)
    writeStore(all)
    return saved
  }
  const previous = all[index]
  if (previous.status === '已撤回') {
    const revived: RetestChecklist = {
      ...checklist,
      createdAt: previous.createdAt,
      updatedAt: nowText(),
    }
    all[index] = revived
    writeStore(all)
    return revived
  }
  const merged: RetestChecklist = {
    ...previous,
    ...checklist,
    status: previous.status,
    startedAt: previous.startedAt,
    completedAt: previous.completedAt,
    withdrawnAt: previous.withdrawnAt,
    withdrawalMode: previous.withdrawalMode,
    withdrawalNote: previous.withdrawalNote,
    createdAt: previous.createdAt,
    updatedAt: nowText(),
  }
  all[index] = merged
  writeStore(all)
  return merged
}

export function startRetest(roundId: string): { ok: boolean; message: string; checklist?: RetestChecklist } {
  const all = readStore()
  const index = all.findIndex((c) => c.roundId === roundId.trim())
  if (index < 0) return { ok: false, message: `没有找到观察轮次 ${roundId} 的复测清单` }
  const current = all[index]
  if (current.status === '已撤回') {
    return { ok: false, message: `轮次 ${roundId} 的复测已随剖面撤回，不能重新开始` }
  }
  if (current.status === '撤回保留') {
    // 撤回后保留的在测清单仍可继续核实/推进。
    const next: RetestChecklist = { ...current, status: '复测中', startedAt: current.startedAt ?? nowText(), updatedAt: nowText() }
    all[index] = next
    writeStore(all)
    return { ok: true, message: `轮次 ${roundId} 的复测已开始（保留原观察记录）`, checklist: next }
  }
  if (current.status === '复测中') return { ok: true, message: `轮次 ${roundId} 的复测已在进行中`, checklist: current }
  if (current.status === '已完成') return { ok: true, message: `轮次 ${roundId} 的复测已完成`, checklist: current }
  const next: RetestChecklist = { ...current, status: '复测中', startedAt: nowText(), updatedAt: nowText() }
  all[index] = next
  writeStore(all)
  return { ok: true, message: `轮次 ${roundId} 的复测已开始`, checklist: next }
}

export function completeRetest(roundId: string): { ok: boolean; message: string; checklist?: RetestChecklist } {
  const all = readStore()
  const index = all.findIndex((c) => c.roundId === roundId.trim())
  if (index < 0) return { ok: false, message: `没有找到观察轮次 ${roundId} 的复测清单` }
  const current = all[index]
  if (current.status !== '复测中') {
    return { ok: false, message: `轮次 ${roundId} 的清单当前为「${current.status}」，不能标记完成` }
  }
  const next: RetestChecklist = { ...current, status: '已完成', completedAt: nowText(), updatedAt: nowText() }
  all[index] = next
  writeStore(all)
  return { ok: true, message: `轮次 ${roundId} 的复测已完成`, checklist: next }
}

// 剖面撤回时联动清单。返回分支模式，供基线记录展示不同的处置。
export function applyProfileWithdrawal(
  roundId: string,
  note = '来源剖析剖面已撤回',
): { ok: boolean; mode?: WithdrawalMode; checklist?: RetestChecklist; message: string } {
  const ref = roundId.trim()
  if (!ref) return { ok: false, message: '剖面未关联观察轮次，无需联动复测清单' }
  const all = readStore()
  const index = all.findIndex((c) => c.roundId === ref)
  if (index < 0) return { ok: false, message: `未找到轮次 ${ref} 的复测清单` }
  const current = all[index]
  if (current.status === '已撤回' || current.status === '撤回保留') {
    return { ok: true, mode: current.withdrawalMode ?? 'cancelled', checklist: current, message: `轮次 ${ref} 的清单已是撤回状态` }
  }
  const started = current.status === '复测中' || current.status === '已完成'
  const ts = nowText()
  const next: RetestChecklist = started
    ? {
        ...current,
        status: '撤回保留',
        withdrawalMode: 'retained',
        withdrawnAt: ts,
        withdrawalNote: note,
        updatedAt: ts,
      }
    : {
        ...current,
        status: '已撤回',
        withdrawalMode: 'cancelled',
        withdrawnAt: ts,
        withdrawalNote: note,
        updatedAt: ts,
      }
  all[index] = next
  writeStore(all)
  return {
    ok: true,
    mode: next.withdrawalMode,
    checklist: next,
    message: started
      ? `轮次 ${ref} 的复测已开始，原观察记录保留可供复测人核实`
      : `轮次 ${ref} 的复测尚未开始，清单已随剖面作废`,
  }
}
