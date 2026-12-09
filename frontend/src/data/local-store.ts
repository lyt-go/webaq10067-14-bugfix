import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
//
// 多窗口（同一浏览器的多个标签页/窗口）共享同一份 localStorage，但每个 JS 上下文
// 都有自己的模块级 cache。早期实现直接用内存里的整份 cache 覆盖写盘，后完成的
// 捆包确认会把另一个窗口刚确认的剖面（以及联动基线）整体回滚。这里改为：
// 每次落盘前都重新读取最新持久化快照，只替换本次办理的模块键，再整体写回；
// 同时监听其它窗口的 storage 事件刷新 cache，保证并发办理互不覆盖。
const STORAGE_KEY = 'perf-profile-desk:entries'

type EntryBlob = Record<string, EntryRow[]>

type StoreListener = () => void

const listeners = new Set<StoreListener>()

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function seedBlob(): EntryBlob {
  return clone(SEED_ROWS)
}

function parseBlob(raw: string | null): EntryBlob | null {
  if (raw === null || raw === '') return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as EntryBlob
    }
    return null
  } catch {
    return null
  }
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

// 读取磁盘上最新的整份数据，并与示例种子合并（旧版本缺少的模块回落到种子）。
export function readStoredBlob(): EntryBlob {
  const fallback = seedBlob()
  if (!hasLocalStorage()) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  const parsed = parseBlob(raw)
  if (!parsed) {
    // 首次打开或数据损坏：播种示例数据。
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  return { ...fallback, ...parsed }
}

let cache: EntryBlob | null = null

export function allRows(): EntryBlob {
  if (cache === null) {
    cache = readStoredBlob()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

// 以磁盘最新快照为底，只替换当前模块，避免用过期 cache 覆盖其它窗口的办理结果。
export function saveRows(key: string, rows: EntryRow[]): void {
  const latest = readStoredBlob()
  const next: EntryBlob = { ...latest, [key]: rows }
  cache = next
  if (hasLocalStorage()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
  emitStoreChange()
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

// 订阅本上下文内的落盘变更（同一窗口的动作后，面板可即时刷新）。
export function subscribeEntries(listener: StoreListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emitStoreChange(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      /* 订阅方异常不影响落盘 */
    }
  }
}

// 其它窗口写入同一 localStorage 键时，浏览器只在“别的”上下文触发 storage 事件。
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    cache = readStoredBlob()
    emitStoreChange()
  })
}
