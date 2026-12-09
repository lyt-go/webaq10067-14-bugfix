import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import { buildChecklist, saveChecklistOnConfirm, applyProfileWithdrawal } from '@/domain/retest'
import { listAtlasRounds, resolveAtlasRound, type AtlasObservationRound } from '@/atlas/rounds'

const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

function nowText(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`
}

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) throw new Error(`没有登记名为 ${key} 的业务模块`)
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (!pairs.length) return rows
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const domain = domainFor(key)
  const missing = domain.validate(values)
  if (missing.length) {
    return { ok: false, message: `校验失败：${missing.join('、')}` }
  }
  const crossIssues = domain.validateCrossModule ? domain.validateCrossModule(values) : []
  if (crossIssues.length) {
    const warnings = crossIssues.join('; ')
    if (!warnings.includes('未找到')) {
      return { ok: false, message: `跨模块校验警告：${warnings}` }
    }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  const extraMsg = crossIssues.length ? ` (跨模块提示：${crossIssues.join(', ')})` : ''
  return { ok: true, message: `${meta.entity}已登记${extraMsg}` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const domain = domainFor(key)
  const target = domain.actionTarget(action)
  if (!target) return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  // 重新确认（含“撤回并重开”）时清掉上一轮撤回标记，避免已确认行仍显示已撤回。
  if (target === '已确认') {
    updated['撤回标记'] = ''
    updated['撤回时间'] = ''
  }
  // 剖面撤回要在原发布结果上留下清楚、可检索的“本次已撤回”标记与轮次。
  if (key === 'profile' && action === '撤回记录') {
    updated['撤回标记'] = '本次已撤回'
    updated['撤回时间'] = nowText()
    if (updated['观察轮次']) updated['撤回轮次'] = String(updated['观察轮次'])
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)

  // 跨模块联动：确认剖面后，按生产图册观察轮次生成/更新性能基线与复测清单；
  // 撤回剖面时按复测是否已开始决定清单作废还是保留。
  let linkageMessage = ''
  if (key === 'profile' && action === '确认剖面') {
    linkageMessage = confirmProfileLinkage(updated)
  }
  if (key === 'profile' && action === '撤回记录') {
    linkageMessage = withdrawProfileLinkage(updated)
  }
  if (key === 'bundle' && action === '确认捆包') {
    syncChunksOnBundleConfirm(updated)
  }

  return {
    ok: true,
    message: `${meta.entity}已${action}，当前状态「${target}」${linkageMessage ? `；${linkageMessage}` : ''}`,
  }
}

// 从剖面登记内容解析它实际使用的生产图册观察轮次：
// 1) 显式「观察轮次」字段（轮次号/指纹/段名均可回配）；
// 2) 任意字段里出现的 OBS-YYYYMMDD-NNN 轮次号；
// 3) 页面URL指向图册或文本中命中某轮的观察段名（取命中最多的一轮）。
function resolveProfileRound(profile: EntryRow): { ref: string; round: AtlasObservationRound | null } {
  const explicit = String(profile['观察轮次'] ?? '').trim()
  if (explicit) {
    return { ref: explicit, round: resolveAtlasRound(explicit) }
  }
  const haystack = Object.values(profile).map((value) => String(value ?? '')).join(' ')
  const token = haystack.match(/OBS-\d{8}-\d{3}/)?.[0]
  if (token) {
    const round = resolveAtlasRound(token)
    if (round) return { ref: round.roundId, round }
  }
  // 页面 URL 指向生产图册本身，说明该剖面的观测来自图册加载。
  const pageUrl = String(profile['页面URL'] ?? '')
  if (pageUrl.includes('desk.html')) {
    const roundsFromAtlas = listAtlasRounds()
    const latest = roundsFromAtlas[roundsFromAtlas.length - 1]
    if (latest) return { ref: latest.roundId, round: latest }
  }
  const rounds = listAtlasRounds()
  let best: AtlasObservationRound | null = null
  let bestScore = 0
  for (const round of rounds) {
    const score = round.segments.filter((segment) => haystack.includes(segment.name)).length
    if (score > bestScore) {
      bestScore = score
      best = round
    }
  }
  if (best && bestScore > 0) return { ref: best.roundId, round: best }
  return { ref: '', round: null }
}

// 把规范轮次号回写到剖面记录（独立落盘，走最新快照合并）。
function persistProfileRound(profileId: number, roundId: string): void {
  const profiles = listRows('profile')
  const index = profiles.findIndex((row) => Number(row.id) === profileId)
  if (index < 0) return
  const next = [...profiles]
  next[index] = { ...next[index], 观察轮次: roundId }
  saveRows('profile', next)
}

// 剖面确认的联动办理：同一观察轮次只能有一份有效基线和一份复测清单。
function confirmProfileLinkage(profile: EntryRow): string {
  const resolution = resolveProfileRound(profile)
  const roundRef = resolution.ref
  if (!roundRef) {
    // 兼容没有观察轮次的既有登记：仍按生效版本自动补一份关联基线。
    return syncBaselineOnProfileConfirm(profile)
  }

  const atlasRound = resolution.round ?? resolveAtlasRound(roundRef)
  const roundId = atlasRound?.roundId ?? roundRef

  // 若剖面里填写的是自由文本/段名，回配到图册真实轮次后，把剖面列表上的
  // 轮次号规范成同一主键，保证剖面列表、基线清单、图册三处轮次完全对得上。
  if (atlasRound && String(profile['观察轮次'] ?? '').trim() !== roundId) {
    persistProfileRound(Number(profile.id), roundId)
    profile['观察轮次'] = roundId
  }

  const profileCode = String(profile['登记编号'] || `PROF-${String(profile.id).padStart(4, '0')}`)
  const version = String(profile['生效版本'] ?? '').trim()

  const baselines = listRows('baseline')
  const existingIndex = baselines.findIndex((row) => String(row['观察轮次'] ?? '') === roundId)
  let baseline: EntryRow
  if (existingIndex >= 0) {
    // 轮次已办过：复用同一条基线（同一轮只生成一份有效基线）。重新确认会把
    // 随撤回作废的同轮基线恢复为有效；其它情况下只刷新关联快照。
    const previous = baselines[existingIndex]
    baseline = {
      ...previous,
      基线版本: version || String(previous['基线版本'] ?? ''),
      观察轮次: roundId,
      负责人: String(profile['负责人'] || previous['负责人'] || 'system'),
      生效版本: version || String(previous['生效版本'] ?? ''),
      附注: `由剖面${profileCode}确认时按观察轮次${roundId}同步复测清单`,
      status: '已确认',
      pending: false,
      abnormal: false,
      撤回标记: '',
      撤回时间: '',
    }
    const nextBaselines = [...baselines]
    nextBaselines[existingIndex] = baseline
    saveRows('baseline', nextBaselines)
  } else {
    const newId = Math.max(0, ...baselines.map((row) => Number(row.id) || 0)) + 1
    baseline = {
      id: newId,
      基线版本: version || '0.0.0',
      观察轮次: roundId,
      测量指标: '复测清单',
      基线数值: String(atlasRound?.segments.length ?? 0),
      登记编号: `BASE-${String(newId).padStart(4, '0')}`,
      负责人: String(profile['负责人'] || 'system'),
      生效版本: version,
      附注: `由剖面${profileCode}确认时按观察轮次${roundId}自动生成复测清单`,
      status: '已确认',
      pending: false,
      abnormal: false,
    }
    saveRows('baseline', [...baselines, baseline])
  }

  const checklist = buildChecklist(profile, baseline)
  saveChecklistOnConfirm(checklist)
  return `观察轮次 ${roundId} 的复测清单已反映到性能基线 ${String(baseline['登记编号'])}`
}

// 剖面撤回联动：已开始的复测保留可核实的有效快照；未开始的清单与基线明确作废。
function withdrawProfileLinkage(profile: EntryRow): string {
  const roundRef = String(profile['观察轮次'] ?? '').trim()
  if (!roundRef) return ''

  const withdrawal = applyProfileWithdrawal(
    roundRef,
    `剖析剖面「${String(profile['剖面名称'] ?? profile.id)}」本次已撤回，观察轮次 ${roundRef}`,
  )

  const baselines = listRows('baseline')
  const index = baselines.findIndex((row) => String(row['观察轮次'] ?? '') === roundRef)
  if (index >= 0) {
    const nextBaseline: EntryRow = { ...baselines[index] }
    if (withdrawal.mode === 'retained') {
      // 复测已经开始：基线记录继续作为可核实的有效记录，只加来源撤回标记。
      nextBaseline.status = '已确认'
      nextBaseline.pending = false
      nextBaseline.abnormal = false
      nextBaseline['撤回标记'] = '来源剖面本次已撤回；已开始的复测快照保留'
      nextBaseline['撤回时间'] = nowText()
    } else {
      nextBaseline.status = '已撤回'
      nextBaseline.pending = true
      nextBaseline.abnormal = false
      nextBaseline['撤回标记'] = '本次已撤回'
      nextBaseline['撤回时间'] = nowText()
    }
    const nextBaselines = [...baselines]
    nextBaselines[index] = nextBaseline
    saveRows('baseline', nextBaselines)
  }

  return withdrawal.message
}

function syncBaselineOnProfileConfirm(profile: EntryRow): string {
  const version = String(profile['生效版本'] || '').trim()
  if (!version) return ''
  const baselines = listRows('baseline')
  const hasBaseline = baselines.some(row => String(row['基线版本'] || '') === version)
  if (!hasBaseline) {
    const newId = Math.max(0, ...baselines.map(r => Number(r.id) || 0)) + 1
    const baselineEntry: EntryRow = {
      id: newId,
      基线版本: version,
      测量指标: 'profile_confirm_auto',
      基线数值: '0',
      登记编号: `BASE-${String(newId).padStart(4, '0')}`,
      负责人: String(profile['负责人'] || 'system'),
      生效版本: version,
      附注: `由${profile['剖面名称']}确认时自动生成`,
      status: '草稿',
      pending: true,
      abnormal: false,
    }
    saveRows('baseline', [...baselines, baselineEntry])
    return `已按版本 ${version} 自动生成关联基线 ${String(baselineEntry['登记编号'])}`
  }
  return ''
}

function syncChunksOnBundleConfirm(bundle: EntryRow): void {
  const bundleName = String(bundle['捆包名称'] || '').trim()
  if (!bundleName) return
  const chunks = listRows('chunk')
  const affectedChunks = chunks.filter(row => String(row['所属捆包'] || '').includes(bundleName))
  if (!affectedChunks.length) return
  const updatedChunks = chunks.map(row => {
    if (String(row['所属捆包'] || '').includes(bundleName) && row.status === '草稿') {
      return { ...row, status: '待确认', pending: true }
    }
    return row
  })
  saveRows('chunk', updatedChunks)
}

export function batchCreate(key: string, entries: Record<string, string>[]): { results: ActionResult[]; successCount: number } {
  const results: ActionResult[] = []
  let successCount = 0
  for (const entry of entries) {
    const result = createEntry(key, entry)
    results.push(result)
    if (result.ok) successCount++
  }
  return { results, successCount }
}

export function batchAction(key: string, action: string): { results: ActionResult[]; successCount: number } {
  const rows = listRows(key)
  const results: ActionResult[] = []
  let successCount = 0
  for (const row of rows) {
    if (row.status === '草稿') {
      const result = runAction(key, Number(row.id), action)
      results.push(result)
      if (result.ok) successCount++
    }
  }
  return { results, successCount }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(key: string, filters: Record<string, string> = {}): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => String(row[field] ?? '')), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function exportAllModules(): { filename: string; content: string } {
  const allModuleRows = allRows()
  const lines: string[] = ['module,id,status,']
  for (const [key, rows] of Object.entries(allModuleRows)) {
    let meta: ModuleMeta
    try {
      meta = moduleMeta(key)
    } catch {
      // \u5B58\u50A8\u4E2D\u53EF\u80FD\u5B58\u5728\u975E\u4E1A\u52A1\u6A21\u5757\u7684\u952E\uFF0C\u5BFC\u51FA\u65F6\u8DF3\u8FC7\u3002
      continue
    }
    if (!lines.length) lines.push(`module,id,${meta.fields.join(',')},status`)
    for (const row of rows) {
      lines.push([key, row.id, ...meta.fields.map(f => String(row[f] ?? '')), row.status].map(csvCell).join(','))
    }
  }
  return { filename: 'all-modules-export.csv', content: `\uFEFF${lines.join('\n')}` }
}

export function exportJSON(key: string, filters: Record<string, string> = {}): string {
  const rows = filterRows(listRows(key), filters)
  return JSON.stringify({ module: key, exportedAt: new Date().toISOString(), count: rows.length, rows }, null, 2)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}

export function crossModuleAnalysis(): { key: string; name: string; crossCheckCount: number }[] {
  const modules = [...MODULE_BY_KEY.values()]
  return modules.map(meta => {
    const rows = listRows(meta.key)
    let crossCheckCount = 0
    const domain = domainFor(meta.key)
    if (domain.validateCrossModule) {
      for (const row of rows) {
        const values: Record<string, string> = {}
        for (const field of meta.fields) {
          values[field] = String(row[field] ?? '')
        }
        const issues = domain.validateCrossModule(values)
        crossCheckCount += issues.length
      }
    }
    return { key: meta.key, name: meta.name, crossCheckCount }
  })
}

export function detectAnomalies(key: string): { rowId: number; message: string }[] {
  const domain = domainFor(key)
  if (domain.detectAnomalies) {
    return domain.detectAnomalies(listRows(key))
  }
  return []
}

export function getAggregations(key: string): Record<string, unknown> | null {
  const domain = domainFor(key)
  if (domain.aggregations) {
    return domain.aggregations(listRows(key))
  }
  return null
}