import { createApp } from 'vue'
import { JAgentPlugin } from '@jagent/vue'
import '@jagent/vue/style.css'
import './theme.css'
import App from './App.vue'

// The gateway uses the host's session. Only server-side code knows the Java service token.
createApp(App).use(JAgentPlugin, { baseUrl: '/api/jagent' }).mount('#app')
