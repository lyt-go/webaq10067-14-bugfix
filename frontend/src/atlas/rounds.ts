// 生产图册（/desk.html，“现场路线图册”）的加载观测轮次登记。
//
// 图册页面点击“查看沿线剖面”后，会真正动态加载 ./profile.js 并渲染三段观察路线；
// 每次成功加载都在这里登记一个带编号的“观察轮次”。工作台的剖析剖面确认必须挂到
// 某个真实轮次上，性能基线的复测清单也按同一轮次编号组织——剖面列表、基线清单、
// 图册页面三处看到的轮次号必须完全一致。
//
// 该模块同时被根目录的 desk.js（纯 ESM，Vite 会一并打包）和 Vue 工作台引用，
// 存储键与数据格式保持唯一实现。

export const ATLAS_ROUNDS_KEY = 'perf-profile-desk:atlas-rounds'

export type AtlasSegment = {
  /** 观察段名称，如 北坡 / 山脊 / 东谷 */
  name: string
  /** 段起点（米） */
  start: number
  /** 段终点（米） */
  finish: number
}

export type AtlasObservationRound = {
  /** 观察轮次号，跨页面一致的主键，如 OBS-20261209-001 */
  roundId: string
  /** 图册标题 */
  atlasTitle: string
  /** 路线名称 */
  routeName: string
  /** 观测来源页面 */
  sourcePage: string
  /** 真正被动态加载的观测模块 */
  sourceModule: string
  /** 加载观测的时间（本地时间字符串） */
  loadedAt: string
  /** 单调递增的轮次序号 */
  sequence: number
  /** 观测内容指纹（同名段跨轮次也可区分） */
  fingerprint: string
  segments: AtlasSegment[]
}

type AtlasRoundStore = AtlasObservationRound[]

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function fingerprintSegments(segments: AtlasSegment[]): string {
  const text = normalizeSegments(segments)
    .map((s) => `${s.name}|${s.start}->${s.finish}`)
    .join(';')
  // FNV-1a 32bit，足够区分图册观测内容。
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6)
}

// 图册原始模块导出的是 [名称, 起点, 终点] 元组，登记时统一成对象结构；
// 同时兼容已经是对象的输入。
export function normalizeSegments(input: unknown): AtlasSegment[] {
  if (!Array.isArray(input)) return []
  return input.map((item) => {
    if (Array.isArray(item)) {
      const [name, start, finish] = item as [string, number, number]
      return { name: String(name ?? ''), start: Number(start) || 0, finish: Number(finish) || 0 }
    }
    const seg = item as Partial<AtlasSegment>
    return {
      name: String(seg?.name ?? ''),
      start: Number(seg?.start) || 0,
      finish: Number(seg?.finish) || 0,
    }
  })
}

function formatLocalTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function readRoundStore(): AtlasRoundStore {
  if (!hasLocalStorage()) return []
  const raw = window.localStorage.getItem(ATLAS_ROUNDS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as AtlasRoundStore) : []
  } catch {
    return []
  }
}

function writeRoundStore(rounds: AtlasRoundStore): void {
  if (!hasLocalStorage()) return
  window.localStorage.setItem(ATLAS_ROUNDS_KEY, JSON.stringify(rounds))
}

export function listAtlasRounds(): AtlasObservationRound[] {
  return readRoundStore()
}

export function latestAtlasRound(): AtlasObservationRound | null {
  const rounds = readRoundStore()
  return rounds.length ? rounds[rounds.length - 1] : null
}

export function getAtlasRound(roundId: string): AtlasObservationRound | null {
  const ref = roundId.trim()
  if (!ref) return null
  const rounds = readRoundStore()
  return (
    rounds.find((r) => r.roundId === ref) ??
    rounds.find((r) => r.fingerprint === ref) ??
    null
  )
}

export type RecordAtlasRoundInput = {
  segments: AtlasSegment[]
  sourceModule?: string
  atlasTitle?: string
  routeName?: string
  sourcePage?: string
}

// 登记一次“真正从图册模块加载得到”的观测。每次调用都产生新轮次，即使三段名称
// 与数值完全相同——同名分片在不同轮次里仍属于不同记录。
export function recordAtlasRound(input: RecordAtlasRoundInput): AtlasObservationRound {
  const rounds = readRoundStore()
  const sequence = rounds.reduce((max, r) => Math.max(max, Number(r.sequence) || 0), 0) + 1
  const now = new Date()
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate(),
  ).padStart(2, '0')}`
  const segments = normalizeSegments(input.segments)
  const round: AtlasObservationRound = {
    roundId: `OBS-${day}-${String(sequence).padStart(3, '0')}`,
    atlasTitle: input.atlasTitle ?? '现场路线图册',
    routeName: input.routeName ?? '北岭步道',
    sourcePage: input.sourcePage ?? '/desk.html',
    sourceModule: input.sourceModule ?? './profile.js',
    loadedAt: formatLocalTimestamp(now),
    sequence,
    fingerprint: fingerprintSegments(segments),
    segments: clone(segments),
  }
  rounds.push(round)
  writeRoundStore(rounds)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('perf-desk:atlas-rounds-changed', { detail: round }))
  }
  return round
}

// 供工作台在只拿到一段自由文本轮次号时，按轮次号 / 指纹 / 段名集合回配真实观测。
export function resolveAtlasRound(ref: string): AtlasObservationRound | null {
  const direct = getAtlasRound(ref)
  if (direct) return direct
  const text = ref.trim()
  if (!text) return null
  const rounds = readRoundStore()
  return (
    rounds.find((r) => r.segments.some((s) => s.name === text)) ??
    rounds.find((r) => r.roundId.toLowerCase().includes(text.toLowerCase())) ??
    null
  )
}
