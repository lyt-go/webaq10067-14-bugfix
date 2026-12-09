import { recordAtlasRound } from './src/atlas/rounds.ts'

const button = document.querySelector('#open')
const profileSection = document.querySelector('#profile')
const roundSlot = document.querySelector('#atlas-round-slot')

function renderRoundBadge(round) {
  const badge = document.createElement('div')
  badge.className = 'atlas-round-badge'
  badge.setAttribute('data-testid', 'atlas-round-badge')
  badge.dataset.roundId = round.roundId

  const label = document.createElement('span')
  label.textContent = '观察轮次：'
  const code = document.createElement('strong')
  code.setAttribute('data-testid', 'atlas-round-id')
  code.textContent = round.roundId

  const meta = document.createElement('span')
  meta.className = 'atlas-round-meta'
  meta.textContent = `（${round.routeName} · ${round.segments.length} 段观测 · 加载于 ${round.loadedAt}）`

  const link = document.createElement('a')
  link.setAttribute('data-testid', 'atlas-goto-profile')
  link.href = `/profile?round=${encodeURIComponent(round.roundId)}`
  link.textContent = '带本轮观测去确认剖析剖面'

  badge.append(label, code, meta, document.createElement('br'), link)
  roundSlot.replaceChildren(badge)
}

button.addEventListener('click', async () => {
  // 真正动态加载图册剖面模块，拿到本次加载观测的三段数据。
  const { renderProfile, segments } = await import('./profile.js')
  renderProfile(profileSection)
  const round = recordAtlasRound({ segments, sourceModule: './profile.js' })
  renderRoundBadge(round)
})
