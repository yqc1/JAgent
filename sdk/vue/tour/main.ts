import { createApp } from 'vue'
import DesktopHome from './DesktopHome.vue'
import './desktop.css'

async function boot() {
  const scenario = new URLSearchParams(location.search).get('case')
  if (scenario === 'stock' || scenario === 'travel') {
    const [{ default: Tour }] = await Promise.all([
      import('./Tour.vue'),
      import('@jagent/vue/style.css'),
      import('./tour.css'),
    ])
    createApp(Tour).mount('#app')
  } else createApp(DesktopHome).mount('#app')
}
void boot()
