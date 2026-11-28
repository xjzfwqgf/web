import { createRouter, createWebHistory } from 'vue-router'

// 站点只有一页：发现 / 搜索 / 曲库是页面内的视图，播放器常驻在页面根部，
// 切视图不会卸载 audio，也不会打断正在播放的歌。
const routes = [
  { path: '/', name: 'listen', component: () => import('../views/Listen.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior() {
    return { top: 0 }
  },
})

export default router
