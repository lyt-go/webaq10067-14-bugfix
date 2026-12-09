import type { EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'

export const MODULE = 'baseline'
export const ENTITY = '性能基线'
export const NAME = '性能基线'
export const OPERATION_TERM = "登记基线"
export const FIELDS = ["基线版本", "观察轮次", "测量指标", "基线数值", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["基线版本", "测量指标", "基线数值"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记基线": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  const warnings: string[] = []
  const version = (values['基线版本'] || '').trim()
  if (version && !/^\d+\.\d+\.\d+$/.test(version)) {
    warnings.push('基线版本格式应为x.y.z')
  }
  const value = parseFloat((values['基线数值'] || '').trim())
  if (isNaN(value) || value < 0) {
    warnings.push('基线数值必须为非负数值')
  }
  const registeredId = (values['登记编号'] || '').trim()
  if (registeredId && !/^BASE-\d{4}$/.test(registeredId)) {
    warnings.push('登记编号格式应为BASE-XXXX')
  }
  const rows = listRows(MODULE)
  if (registeredId && rows.some(row => row['登记编号'] === registeredId)) {
    warnings.push(`登记编号 ${registeredId} 已被使用`)
  }
  return missing.length ? missing : warnings
}

export function validateCrossModule(values: Record<string, string>): string[] {
  const issues: string[] = []
  const indicator = (values['测量指标'] || '').trim()
  const reports = listRows('report')
  if (indicator && reports.length && !reports.some(row => String(row['报告标题'] || '').includes(indicator))) {
    issues.push(`测量指标"${indicator}"在性能报告模块中未找到`)
  }
  return issues
}

export function aggregations(rows: EntryRow[]) {
  const indicatorValues: Record<string, number[]> = {}
  for (const row of rows) {
    const indicator = String(row['测量指标'] || 'other')
    const value = parseFloat(String(row['基线数值'] || '0'))
    if (!indicatorValues[indicator]) indicatorValues[indicator] = []
    indicatorValues[indicator].push(isNaN(value) ? 0 : value)
  }
  const confirmed = rows.filter(row => row.status === '已确认').length
  const indicatorStats: Record<string, { avg: number; min: number; max: number; count: number }> = {}
  for (const [indicator, values] of Object.entries(indicatorValues)) {
    if (values.length) {
      indicatorStats[indicator] = {
        avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100,
        min: Math.min(...values),
        max: Math.max(...values),
        count: values.length,
      }
    }
  }
  return {
    confirmedBaselines: confirmed,
    uniqueIndicators: Object.keys(indicatorStats).length,
    indicatorStats,
    baselineStability: calcBaselineStability(indicatorStats),
  }
}

function calcBaselineStability(indicatorStats: Record<string, { avg: number; min: number; max: number }>): number {
  const variations = Object.values(indicatorStats).map(stats => stats.avg ? (stats.max - stats.min) / stats.avg : 0)
  if (!variations.length) return 100
  const avgVar = variations.reduce((a, b) => a + b, 0) / variations.length
  return Math.round(Math.max(0, 100 - avgVar * 100))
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

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function detectAnomalies(rows: EntryRow[]): { rowId: number; message: string }[] {
  const anomalies: { rowId: number; message: string }[] = []
  const indicatorValues: Record<string, number[]> = {}
  for (const row of rows) {
    const indicator = String(row['测量指标'] || '')
    const value = parseFloat(String(row['基线数值'] || '0'))
    if (!indicatorValues[indicator]) indicatorValues[indicator] = []
    indicatorValues[indicator].push(isNaN(value) ? 0 : value)
  }
  for (const [indicator, values] of Object.entries(indicatorValues)) {
    if (values.length > 1) {
      const avg = values.reduce((a, b) => a + b, 0) / values.length
      const maxDev = Math.max(...values.map(v => Math.abs(v - avg)))
      if (avg && maxDev / avg > 0.5) {
        anomalies.push({ rowId: 0, message: `指标"${indicator}"基线波动超过50%` })
      }
    }
  }
  return anomalies
}