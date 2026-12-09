<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button
          v-if="meta.key === 'profile'"
          class="btn"
          data-testid="load-atlas-observation-header"
          type="button"
          @click="loadAtlasObservation()"
        >
          载入生产图册观测
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
        <button class="btn" data-testid="export-json" type="button" @click="exportJson">
          导出JSON
        </button>
        <button class="btn" data-testid="batch-action" type="button" @click="batchAction">
          批量确认
        </button>
        <button class="btn ghost" data-testid="reset-module" type="button" @click="resetModule">
          重置数据
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <div v-if="crossModuleData" class="cross-module-panel">
      <h3>跨模块关联分析</h3>
      <div class="cross-grid">
        <article v-for="item in crossModuleData" :key="item.name" class="cross-card">
          <span class="cross-label">{{ item.name }}</span>
          <strong class="cross-value">{{ item.count }}</strong>
        </article>
      </div>
    </div>

    <div v-if="aggregationData" class="aggregation-panel">
      <h3>领域聚合摘要</h3>
      <div class="agg-grid">
        <article v-for="(value, key) in flatAggregations" :key="key" class="agg-card">
          <span class="agg-label">{{ key }}</span>
          <strong class="agg-value">{{ value }}</strong>
        </article>
      </div>
    </div>

    <RetestChecklistPanel v-if="meta.key === 'baseline'" />

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)" :data-round="String(row['观察轮次'] ?? '')">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '-' }}</td>
          <td class="status-cell">
            <span class="status-text" :data-testid="`row-status-${row.id}`">{{ row.status }}</span>
            <span
              v-if="row['撤回标记']"
              class="withdraw-flag"
              :data-testid="`withdraw-flag-${row.id}`"
            >{{ row['撤回标记'] }}</span>
          </td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="anomalies.length" class="anomaly-panel">
      <h3>异常检测</h3>
      <ul>
        <li v-for="a in anomalies" :key="a.rowId + a.message" class="anomaly-item">{{ a.message }}</li>
      </ul>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <div v-if="meta.key === 'profile'" class="atlas-loader" data-testid="atlas-loader">
          <button class="btn" data-testid="load-atlas-observation" type="button" @click="loadAtlasObservation()">
            从生产图册载入最新观察观测
          </button>
          <span v-if="atlasRoundHint" class="atlas-round-hint" data-testid="atlas-round-hint">{{ atlasRoundHint }}</span>
          <span v-else class="atlas-round-hint muted">观测来自 /desk.html 点击「查看沿线剖面」后的真实加载</span>
        </div>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span class="foot-messages">
        <span v-if="noticeMessage" class="notice-text" data-testid="action-notice" role="status">{{ noticeMessage }}</span>
        <span v-if="errorMessage" class="error-text" data-testid="action-error">{{ errorMessage }}</span>
      </span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  crossModuleAnalysis,
  detectAnomalies,
  downloadEntries,
  exportJSON,
  getAggregations,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  batchAction as batchActionService,
  resetModule as resetModuleService,
} from '@/api/local-service'
import { subscribeEntries } from '@/data/local-store'
import { getAtlasRound, latestAtlasRound } from '@/atlas/rounds'
import RetestChecklistPanel from '@/components/RetestChecklistPanel.vue'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const route = useRoute()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const noticeMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const atlasRoundHint = ref('')
const crossModuleData = ref<{ name: string; count: number }[]>([])
const aggregationData = ref<Record<string, unknown> | null>(null)
const anomalies = ref<{ rowId: number; message: string }[]>([])

let unsubscribeEntries: (() => void) | null = null

const flatAggregations = computed(() => {
  if (!aggregationData.value) return {}
  const flat: Record<string, string> = {}
  const walk = (obj: unknown, prefix: string) => {
    if (typeof obj !== 'object' || obj === null) {
      flat[prefix] = String(obj)
      return
    }
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      walk(value, prefix ? `${prefix}_${key}` : key)
    }
  }
  walk(aggregationData.value, '')
  return Object.fromEntries(Object.entries(flat).slice(0, 8))
})

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出CSV失败'
  }
}

async function exportJson() {
  errorMessage.value = ''
  try {
    const json = exportJSON(meta.key, filters.value)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${meta.key}.json`
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出JSON失败'
  }
}

async function batchAction() {
  errorMessage.value = ''
  try {
    const action = meta.actions[0]
    const result = batchActionService(meta.key, action)
    errorMessage.value = result.successCount > 0 ? `批量操作完成，成功${result.successCount}条` : '批量操作失败'
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '批量操作失败'
  }
}

async function resetModule() {
  errorMessage.value = ''
  if (!confirm(`确认重置${meta.name}所有数据？`)) return
  try {
    resetModuleService(meta.key)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '重置失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  noticeMessage.value = ''
  atlasRoundHint.value = ''
  showCreate.value = true
}

// 用一次真正从生产图册（/desk.html 动态加载 profile.js）登记的观察轮次填充剖面登记。
function loadAtlasObservation(roundId?: string) {
  errorMessage.value = ''
  const round = (roundId ? getAtlasRound(roundId) : latestAtlasRound()) ?? latestAtlasRound()
  if (!round) {
    errorMessage.value = '尚未读到生产图册观测：请先打开 /desk.html 点击「查看沿线剖面」完成一次加载观测'
    return
  }
  if (!showCreate.value) {
    createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
    showCreate.value = true
  }
  createValues.value['观察轮次'] = round.roundId
  if (!createValues.value['剖面名称']) createValues.value['剖面名称'] = `${round.routeName}三段观察剖面`
  if (!createValues.value['采集时刻']) createValues.value['采集时刻'] = round.loadedAt
  if (!createValues.value['页面URL']) {
    createValues.value['页面URL'] = `${window.location.origin}${round.sourcePage}`
  }
  if (!createValues.value['生效版本']) createValues.value['生效版本'] = `1.0.${round.sequence}`
  createValues.value['附注'] = `生产图册观察轮次 ${round.roundId}：${round.segments
    .map((segment) => `${segment.name}${segment.start}-${segment.finish}米`)
    .join('；')}`
  atlasRoundHint.value = `已载入观察轮次 ${round.roundId}（${round.segments.length} 段观测，指纹 ${round.fingerprint}）`
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  noticeMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    noticeMessage.value = result.message
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  noticeMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    noticeMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

async function loadCrossModuleData() {
  try {
    const analysis = crossModuleAnalysis()
    const item = analysis.find(a => a.key === meta.key)
    if (item && item.crossCheckCount > 0) {
      crossModuleData.value = analysis
        .filter(a => a.key !== meta.key && a.crossCheckCount > 0)
        .slice(0, 6)
        .map(a => ({ name: a.name, count: a.crossCheckCount }))
    }
  } catch { /* ignore */ }
}

async function loadAggregations() {
  try {
    aggregationData.value = getAggregations(meta.key)
  } catch { /* ignore */ }
}

async function loadAnomalies() {
  try {
    anomalies.value = detectAnomalies(meta.key)
  } catch { /* ignore */ }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    await Promise.all([loadCrossModuleData(), loadAggregations(), loadAnomalies()])
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(() => {
  void reload()
  // 跨窗口并发办理后（另一窗口的剖面/捆包动作、撤回联动）实时刷新本列表。
  unsubscribeEntries = subscribeEntries(() => {
    void reload()
  })
  // 从生产图册“带本轮观测去确认”跳转过来时，自动载入对应轮次。
  if (props.moduleKey === 'profile') {
    const roundRef = route.query.round
    if (typeof roundRef === 'string' && roundRef.trim()) {
      loadAtlasObservation(roundRef.trim())
    }
  }
})

onUnmounted(() => {
  unsubscribeEntries?.()
  unsubscribeEntries = null
})
</script>

<style scoped>
.cross-module-panel, .aggregation-panel, .anomaly-panel {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
}
.cross-module-panel h3, .aggregation-panel h3, .anomaly-panel h3 {
  margin: 0 0 12px;
  font-size: 14px;
  color: #475569;
}
.cross-grid, .agg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
}
.cross-card, .agg-card {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 10px 14px;
  text-align: center;
}
.cross-label, .agg-label {
  display: block;
  font-size: 12px;
  color: #64748b;
  margin-bottom: 4px;
}
.cross-value, .agg-value {
  display: block;
  font-size: 18px;
  font-weight: 700;
  color: #0f172a;
}
.anomaly-item {
  color: #dc2626;
  font-size: 13px;
  padding: 4px 0;
}
.page-actions button {
  margin-right: 6px;
}
.status-cell {
  white-space: normal;
}
.status-text {
  font-weight: 600;
}
.withdraw-flag {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #b42318;
  background: #fdeceb;
  border: 1px solid #f3c2bd;
  border-radius: 4px;
  padding: 2px 8px;
  width: fit-content;
  max-width: 100%;
}
.foot-messages {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.notice-text {
  color: #166534;
  font-size: 12px;
  max-width: 640px;
  text-align: right;
}
.atlas-loader {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  background: #eef6f0;
  border: 1px solid #b9d6c2;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.atlas-round-hint {
  font-size: 12px;
  color: #163e32;
  line-height: 1.6;
}
.atlas-round-hint.muted {
  color: #50665e;
}
</style>