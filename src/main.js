import { createApp } from 'vue'

import App from './App.vue'
import { registerDynamicStrings } from './l10n-strings.js'

registerDynamicStrings()

createApp(App).mount('#qrcode')
