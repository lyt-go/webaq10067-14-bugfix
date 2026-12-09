// 生产图册“现场路线图册”的沿线剖面观测数据与渲染。
// 该模块由 desk.js 在点击“查看沿线剖面”时动态 import（一次真实的加载观测），
// 三段路线数据同时作为观察轮次登记的内容来源。
export const segments = [
  ['北坡', 116, 238],
  ['山脊', 238, 351],
  ['东谷', 351, 127],
]

export function renderProfile(container) {
  const list = document.createElement('ol')
  list.className = 'atlas-segment-list'
  list.setAttribute('data-testid', 'atlas-segment-list')
  for (const [name, start, finish] of segments) {
    const row = document.createElement('li')
    row.textContent = `${name}：${start} 至 ${finish} 米`
    row.setAttribute('data-testid', 'atlas-segment')
    row.dataset.segmentName = name
    row.dataset.start = String(start)
    row.dataset.finish = String(finish)
    list.append(row)
  }
  container.replaceChildren(list)
  return list
}
