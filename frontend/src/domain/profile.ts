import type { EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'

export const MODULE = 'profile'
export const ENTITY = '剖析剖面'
export const NAME = '剖析剖面'
export const OPERATION_TERM = "确认剖面"
export const FIELDS = ["剖面名称", "采集时刻", "页面URL", "观察轮次", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["剖面名称", "采集时刻", "页面URL"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认剖面": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  const warnings: string[] = []
  const urlValue = (values['页面URL'] || '').trim()
  if (urlValue && !/^https?:\/\/.+/.test(urlValue)) {
    warnings.push('页面URL应以http://或https://开头')
  }
  const registeredId = (values['登记编号'] || '').trim()
  if (registeredId && !/^PROF-\d{4}$/.test(registeredId)) {
    warnings.push('登记编号格式应为PROF-XXXX')
  }
  const versionValue = (values['生效版本'] || '').trim()
  if (versionValue && !/^\d+\.\d+\.\d+$/.test(versionValue)) {
    warnings.push('生效版本格式应为x.y.z')
  }
  const profiles = listRows(MODULE)
  if (registeredId && profiles.some(row => row['登记编号'] === registeredId)) {
    warnings.push(`登记编号 ${registeredId} 已被使用`)
  }
  if (!missing.length && !values['采集时刻']?.trim()) {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ')
    missing.push('采集时刻不可为空')
  }
  return missing.length ? missing : warnings
}

export function validateCrossModule(values: Record<string, string>): string[] {
  const issues: string[] = []
  const url = (values['页面URL'] || '').trim()
  if (url) {
    const waterfalls = listRows('waterfall')
    const relatedWaterfalls = waterfalls.filter(row => String(row['资源路径'] || '').includes(url))
    if (!relatedWaterfalls.length && waterfalls.length > 0) {
      issues.push('未找到与该页面URL匹配的加载时序记录')
    }
    const baselines = listRows('baseline')
    const relatedBaselines = baselines.filter(row => String(row['基线版本'] || '').includes(values['生效版本'] || ''))
    if (!relatedBaselines.length && baselines.length > 0) {
      issues.push('未找到与当前版本匹配的性能基线')
    }
  }
  return issues
}

export function aggregations(rows: EntryRow[]) {
  const confirmed = rows.filter(row => row.status === '已确认').length
  const totalScriptCost = listRows('scriptcost').reduce((sum, row) => {
    const cost = parseFloat(String(row['执行耗时'] || '0'))
    return sum + (isNaN(cost) ? 0 : cost)
  }, 0)
  const totalLayoutShifts = listRows('layout').filter(row => row.status === '已确认').length
  const totalPaintEvents = listRows('paint').filter(row => row.status === '已确认').length
  return {
    confirmedProfiles: confirmed,
    relatedScriptCost: totalScriptCost,
    relatedLayoutShifts: totalLayoutShifts,
    relatedPaintEvents: totalPaintEvents,
    avgCostPerProfile: confirmed > 0 ? Math.round(totalScriptCost / confirmed) : 0,
    healthScore: calculateProfileHealth(rows),
  }
}

function calculateProfileHealth(rows: EntryRow[]): number {
  if (!rows.length) return 0
  const confirmed = rows.filter(row => row.status === '已确认').length
  const abnormal = rows.filter(row => row.abnormal).length
  const base = ((confirmed / rows.length) * 60) + ((rows.length - abnormal) / rows.length * 40)
  return Math.round(Math.min(100, Math.max(0, base)))
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}聚合快照`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
    aggregations: aggregations(rows),
  }
}

export function compareMetrics(a: EntryRow[], b: EntryRow[]) {
  return {
    before: aggregations(a),
    after: aggregations(b),
    delta: {
      profiles: b.length - a.length,
      confirmed: aggregations(b).confirmedProfiles - aggregations(a).confirmedProfiles,
      health: aggregations(b).healthScore - aggregations(a).healthScore,
    },
  }
}

export function exportProfileReport(rows: EntryRow[]): { headers: string[]; data: string[][] } {
  const headers = [...FIELDS, 'status', 'pending', 'abnormal', 'healthScore']
  const aggs = aggregations(rows)
  const data = rows.map(row => {
    const fieldValues = FIELDS.map(f => String(row[f] ?? ''))
    return [...fieldValues, String(row.status), String(row.pending), String(row.abnormal), String(aggs.healthScore)]
  })
  return { headers, data }
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function detectAnomalies(rows: EntryRow[]): { rowId: number; message: string }[] {
  const anomalies: { rowId: number; message: string }[] = []
  for (const row of rows) {
    const url = String(row['页面URL'] || '')
    const registeredId = String(row['登记编号'] || '')
    if (url && !url.startsWith('http')) {
      anomalies.push({ rowId: Number(row.id), message: `编号${registeredId}的页面URL格式异常` })
    }
    const duplicates = rows.filter(r => r['登记编号'] === registeredId)
    if (duplicates.length > 1) {
      anomalies.push({ rowId: Number(row.id), message: `登记编号${registeredId}存在重复` })
    }
  }
  return anomalies
}