import { createAppConfig } from '@nextcloud/vite-config'
import { join, resolve } from 'path'

export default createAppConfig({
    main: resolve(join('src', 'main.js')),
}, {
    inlineCSS: true,
})
