# 性能剖析分析台

登记性能剖析剖面，核对操作前后的资源传输时间序列及脚本加载差异。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── desk.html / desk.js   生产图册「现场路线图册」独立入口（构建时与 index.html 同为输入）
│   ├── profile.js            图册沿线剖面观测模块，由 desk.js 点击按钮时动态 import
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/components/RetestChecklistPanel.vue  性能基线页的轮次复测清单面板
│   ├── src/domain/           每个模块独立数据计算与状态逻辑（含 retest.ts 复测清单生命周期）
│   ├── src/atlas/rounds.ts   生产图册观察轮次登记（图册页与工作台共用的唯一实现）
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出、跨模块联动
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理；含 /profile 路由回退）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 剖析剖面 | `profile` | 剖析剖面 | 剖面名称、采集时刻、页面URL |
| 资源捆包 | `bundle` | 资源捆包 | 捆包名称、文件数量、总体积 |
| 拆包分片 | `chunk` | 拆包分片 | 分片编号、所属捆包、分片尺寸 |
| 加载时序 | `waterfall` | 加载时序 | 请求编号、资源路径、耗时毫秒 |
| 脚本开销 | `scriptcost` | 脚本开销 | 脚本路径、解析耗时、执行耗时 |
| 布局偏移 | `layout` | 布局偏移 | 偏移分数、触发元素、记录时刻 |
| 绘制事件 | `paint` | 绘制事件 | 事件类型、涉及元素、发生时刻 |
| 缓存策略 | `cache` | 缓存策略 | 资源路径、缓存命中、过期策略 |
| 预加载项 | `prefetch` | 预加载项 | 目标路径、预载策略、触发时机 |
| 字体加载 | `font` | 字体加载 | 字体名称、文件格式、加载耗时 |
| 图片加载 | `image` | 图片加载 | 图片路径、原始尺寸、压缩比 |
| 三方脚本 | `thirdparty` | 三方脚本 | 脚本来源、注入方式、加载后果 |
| DOM节点 | `dom` | DOM节点 | 节点标签、子节点数、渲染时刻 |
| 懒加载项 | `lazy` | 懒加载项 | 组件路径、可见阈值、触发滚动 |
| 摇树结果 | `tree` | 摇树结果 | 入口模块、移除导出、回收体积 |
| 性能报告 | `report` | 性能报告 | 报告标题、覆盖版本、生成时刻 |
| 性能基线 | `baseline` | 性能基线 | 基线版本、测量指标、基线数值 |
| 对比分析 | `compare` | 对比分析 | 基准剖面、目标剖面、差异比率 |

## 生产图册、观察轮次与复测清单

- 生产图册是独立页面 `/desk.html`（「现场路线图册 · 北岭步道 · 三段观察路线」）。点击
  「查看沿线剖面」会真正动态加载根目录 `profile.js`，渲染北坡 / 山脊 / 东谷三段观测，
  并在 `src/atlas/rounds.ts` 中登记一个带编号的**观察轮次**（如 `OBS-20261209-001`），
  轮次号与分段内容保存在 `perf-profile-desk:atlas-rounds`。
- 剖析剖面模块新增「观察轮次」字段。登记剖面时可在弹窗里点「从生产图册载入最新观察观测」
  自动带入轮次与观测内容；也可以手工填写轮次号 / 段名，确认时会回配并规范成图册真实轮次。
- 执行「确认剖面」后，`local-service.ts` 按轮次幂等生成**同一份**已确认性能基线
  （`baseline` 行带相同「观察轮次」）和一份**复测清单**（`perf-profile-desk:retest-checklists`，
  清单条目按 `<轮次号>::<分片名>` 标识）。性能基线页的「复测清单」面板展示轮次号、
  来源剖面编号、关联基线编号、三段观察分片与复测状态，和剖面列表、图册使用的轮次完全一致。
- 「撤回记录」按复测进度分流：复测尚未开始时，剖面、基线、清单全部标记「本次已撤回」，
  且不能凭另一轮的同名分片重启；复测已经开始（点过「开始复测」）后撤回，清单转为
  「撤回保留」，基线仍为有效记录并带来源撤回标记，复测人可凭轮次号 / 剖面编号 / 基线编号
  核实自己看到的有效快照，并可继续完成复测。
- 同一轮次无论确认动作重复多少次、来自哪个窗口，都只有一份有效基线与一份清单；
  不同轮次即使分段同名也严格隔离。

## 多窗口并发与持久化约定

- 业务数据仍统一存放在浏览器 `localStorage` 的 `perf-profile-desk:entries`
  （各模块数组的整份快照）。`local-store.ts` 每次落盘前都重新读取磁盘最新快照、
  只替换本次办理的模块键再写回，避免某个窗口用自己加载时的过期整份缓存覆盖另一窗口
  刚完成的确认（剖面确认与捆包确认并发时互不回滚对方的办理与联动）。
- 监听其它窗口的 `storage` 事件并发布变更订阅，工作台列表与基线复测清单面板会实时刷新。
- Vite dev 下根目录的 `profile.js` 曾会让硬导航 `/profile` 被解析成该 JS 模块；
  `vite.config.ts` 中的 `spaRouteFallback` 中间件把对已知工作台路由的 HTML 导航
  改写回 `/index.html`，刷新 / 重开剖面列表始终进入工作台。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `perf-profile-desk:entries`（业务记录）、
  `perf-profile-desk:atlas-rounds`（图册轮次）、`perf-profile-desk:retest-checklists`
  （复测清单）这几项，或调用 `resetModule(模块)` 重置单个业务模块。
