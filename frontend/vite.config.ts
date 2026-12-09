import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { MODULES } from './src/data/modules'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。

// 生产图册在站点根目录放了 profile.js（动态加载的观测模块），而工作台路由里
// 恰好有 /profile（剖析剖面）。Vite dev 的静态解析会把对 /profile 的硬导航
// 解析成 profile.js，导致刷新/重开剖面列表时浏览器只显示模块源码。
// 这里在内部静态中间件之前把“对已知工作台路由的 HTML 导航”改写回 /index.html，
// 让 Vue Router 接管；带扩展名的 /profile.js、/desk.html 等资源不受影响。
const SPA_ROUTE_PATHS = new Set(['/', ...MODULES.map((item) => `/${item.key}`)])

function spaRouteFallback(): Plugin {
  return {
    name: 'perf-desk-spa-route-fallback',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        try {
          const method = (req.method || 'GET').toUpperCase()
          const accept = String(req.headers.accept || '')
          if ((method !== 'GET' && method !== 'HEAD') || !accept.includes('text/html')) {
            next()
            return
          }
          const rawUrl = req.url || '/'
          const [pathname, search = ''] = rawUrl.split('?')
          const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
          if (SPA_ROUTE_PATHS.has(normalized)) {
            req.url = `/index.html${search ? `?${search}` : ''}`
          }
        } catch {
          /* 改写失败时交给 Vite 默认处理 */
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), spaRouteFallback()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: { input: { app: 'index.html', desk: 'desk.html' } },
    sourcemap: false,
  },
})
