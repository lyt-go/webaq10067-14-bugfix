<template>
  <section class="retest-panel" data-testid="retest-checklist" aria-label="性能基线复测清单">
    <header class="retest-head" data-testid="retest-checklist-panel">
      <h3>复测清单（按生产图册观察轮次）</h3>
      <p class="retest-hint">
        剖面确认后按其「观察轮次」自动生成；轮次号与剖析剖面列表、生产图册完全一致，同一轮次只有一份有效基线与清单。
      </p>
    </header>

    <p v-if="notice" class="retest-notice" data-testid="retest-notice">{{ notice }}</p>
    <p v-if="error" class="retest-error" data-testid="retest-error">{{ error }}</p>

    <div v-if="!checklists.length" class="retest-empty" data-testid="retest-empty">
      暂无复测清单：在「剖析剖面」中使用生产图册的观察轮次完成确认后，会在此生成。
    </div>

    <article
      v-for="item in checklists"
      :key="item.roundId"
      class="retest-card"
      :data-testid="`retest-card-${item.roundId}`"
      :data-round-id="item.roundId"
      :data-status="item.status"
    >
      <div class="retest-card-head">
        <div class="retest-round">
          <span class="retest-round-label">观察轮次</span>
          <strong :data-testid="`retest-round-${item.roundId}`">{{ item.roundId }}</strong>
        </div>
        <span
          class="retest-status-badge"
          :class="`status-${item.status}`"
          :data-testid="`retest-status-${item.roundId}`"
        >{{ item.status }}</span>
      </div>

      <dl class="retest-meta">
        <div><dt>来源剖面</dt><dd>{{ item.profileCode }} · {{ item.profileName }}<template v-if="item.profileVersion">（版本 {{ item.profileVersion }}）</template></dd></div>
        <div><dt>关联基线</dt><dd>{{ item.baselineCode }}</dd></div>
        <div v-if="item.startedAt"><dt>开始时间</dt><dd>{{ item.startedAt }}</dd></div>
        <div v-if="item.completedAt"><dt>完成时间</dt><dd>{{ item.completedAt }}</dd></div>
      </dl>

      <div
        v-if="item.status === '已撤回'"
        class="retest-withdraw-banner cancelled"
        :data-testid="`retest-withdrawn-${item.roundId}`"
        role="alert"
      >
        本次已撤回：观察轮次 {{ item.roundId }} 的来源剖析剖面（{{ item.profileCode }}）已撤回，该轮次复测清单作废，不会凭其它轮次的同名分片重启本次复测。
        <span v-if="item.withdrawnAt">（撤回时间 {{ item.withdrawnAt }}）</span>
      </div>
      <div
        v-else-if="item.status === '撤回保留'"
        class="retest-withdraw-banner retained"
        :data-testid="`retest-retained-${item.roundId}`"
        role="status"
      >
        来源剖面本次已撤回；观察轮次 {{ item.roundId }} 的本轮复测在撤回前已经开始，以下为该轮次的有效快照，复测人可凭轮次号 {{ item.roundId }}、剖面编号 {{ item.profileCode }} 与基线编号 {{ item.baselineCode }} 核实当前有效记录。
        <span v-if="item.withdrawnAt">（撤回时间 {{ item.withdrawnAt }}）</span>
      </div>

      <ul class="retest-items" data-testid="retest-items">
        <li
          v-for="(entry, index) in item.items"
          :key="entry.itemId"
          class="retest-item"
          :data-testid="`retest-item-${item.roundId}-${index}`"
          :data-item-id="entry.itemId"
          :data-item-status="entry.status"
        >
          <span class="retest-item-name">{{ entry.name }}</span>
          <span class="retest-item-kind">{{ entry.kind }}</span>
          <span class="retest-item-detail">{{ entry.detail }}</span>
          <span class="retest-item-state">{{ entry.status }}</span>
        </li>
      </ul>

      <div class="retest-actions">
        <button
          v-if="item.status === '待复测'"
          type="button"
          class="btn primary"
          :data-testid="`retest-start-${item.roundId}`"
          @click="start(item.roundId)"
        >开始复测</button>
        <button
          v-if="item.status === '撤回保留'"
          type="button"
          class="btn primary"
          :data-testid="`retest-resume-${item.roundId}`"
          @click="start(item.roundId)"
        >继续已开始的复测</button>
        <button
          v-if="item.status === '复测中'"
          type="button"
          class="btn primary"
          :data-testid="`retest-complete-${item.roundId}`"
          @click="complete(item.roundId)"
        >完成复测</button>
        <span v-if="item.status === '已完成'" class="retest-done-text" data-testid="retest-completed-text">本轮复测已完成</span>
        <span v-if="item.status === '已撤回'" class="retest-done-text">清单已撤回</span>
        <span v-if="item.status === '撤回保留'" class="retest-done-text retained-text">复测进行中（撤回保留）</span>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

import {
  completeRetest,
  listChecklists,
  startRetest,
  subscribeChecklists,
  type RetestChecklist,
} from '@/domain/retest'

const checklists = ref<RetestChecklist[]>([])
const notice = ref('')
const error = ref('')
let unsubscribe: (() => void) | null = null

function refresh() {
  checklists.value = listChecklists()
}

function start(roundId: string) {
  error.value = ''
  notice.value = ''
  const result = startRetest(roundId)
  if (!result.ok) error.value = result.message
  else notice.value = result.message
  refresh()
}

function complete(roundId: string) {
  error.value = ''
  notice.value = ''
  const result = completeRetest(roundId)
  if (!result.ok) error.value = result.message
  else notice.value = result.message
  refresh()
}

onMounted(() => {
  refresh()
  unsubscribe = subscribeChecklists(refresh)
  window.addEventListener('storage', refresh)
})

onUnmounted(() => {
  unsubscribe?.()
  window.removeEventListener('storage', refresh)
})
</script>

<style scoped>
.retest-panel {
  background: #fff;
  border: 1px solid var(--border, #d8dee6);
  border-radius: 10px;
  padding: 16px;
  margin-bottom: 16px;
}
.retest-head h3 {
  margin: 0 0 6px;
  font-size: 15px;
  color: #163e32;
}
.retest-hint {
  margin: 0 0 12px;
  font-size: 12px;
  color: #50665e;
  line-height: 1.7;
}
.retest-empty {
  border: 1px dashed #9eafa4;
  border-radius: 8px;
  padding: 18px;
  text-align: center;
  color: #50665e;
  font-size: 13px;
}
.retest-notice {
  background: #e7f4ec;
  border: 1px solid #b9d6c2;
  color: #166534;
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 13px;
  margin: 0 0 10px;
}
.retest-error {
  background: #fdeceb;
  border: 1px solid #f3c2bd;
  color: #b42318;
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 13px;
  margin: 0 0 10px;
}
.retest-card {
  border: 1px solid #cfdbd5;
  border-radius: 8px;
  padding: 14px;
  margin-bottom: 12px;
  background: #fbfdfb;
}
.retest-card[data-status='已撤回'] {
  background: #fdf6f5;
  border-color: #e6c3bf;
}
.retest-card[data-status='撤回保留'] {
  background: #fffaf0;
  border-color: #e6d2a8;
}
.retest-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.retest-round {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.retest-round-label {
  font-size: 12px;
  color: #50665e;
}
.retest-round strong {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 15px;
  color: #163e32;
}
.retest-status-badge {
  font-size: 12px;
  border-radius: 999px;
  padding: 2px 10px;
  background: #e6ede7;
  color: #344e40;
  white-space: nowrap;
}
.retest-status-badge.status-复测中 {
  background: #e3edff;
  color: #1d4ed8;
}
.retest-status-badge.status-已完成 {
  background: #e7f4ec;
  color: #166534;
}
.retest-status-badge.status-已撤回 {
  background: #fdeceb;
  color: #b42318;
}
.retest-status-badge.status-撤回保留 {
  background: #fdf0d9;
  color: #9a6700;
}
.retest-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 6px 16px;
  margin: 10px 0;
}
.retest-meta dt {
  display: inline;
  font-size: 12px;
  color: #50665e;
  margin-right: 6px;
}
.retest-meta dd {
  display: inline;
  margin: 0;
  font-size: 13px;
  color: #192e27;
}
.retest-withdraw-banner {
  border-radius: 6px;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.7;
  margin: 8px 0 10px;
}
.retest-withdraw-banner.cancelled {
  background: #fdeceb;
  border: 1px solid #f3c2bd;
  color: #912018;
}
.retest-withdraw-banner.retained {
  background: #fdf0d9;
  border: 1px solid #e6d2a8;
  color: #7a5200;
}
.retest-items {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid #e2ebe5;
}
.retest-item {
  display: grid;
  grid-template-columns: 120px 96px 1fr auto;
  gap: 10px;
  align-items: center;
  padding: 8px 4px;
  border-bottom: 1px solid #e2ebe5;
  font-size: 13px;
}
.retest-item-name {
  font-weight: 700;
  color: #192e27;
}
.retest-item-kind {
  font-size: 12px;
  color: #50665e;
  background: #eef2ef;
  border-radius: 4px;
  padding: 1px 8px;
  text-align: center;
}
.retest-item-detail {
  color: #3f554c;
}
.retest-item-state {
  font-size: 12px;
  color: #50665e;
}
.retest-actions {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.retest-done-text {
  font-size: 13px;
  color: #166534;
}
.retest-done-text.retained-text {
  color: #9a6700;
}
@media (max-width: 720px) {
  .retest-item {
    grid-template-columns: 1fr;
    gap: 2px;
  }
}
</style>
