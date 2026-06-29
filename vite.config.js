import { createAppConfig } from '@nextcloud/vite-config'
import { join, resolve } from 'path'

export default createAppConfig({
    main: resolve(join('src', 'main.js')),
    settings: resolve(join('src', 'settings.js')),
    files: resolve(join('src', 'files.js')),
    sharing: resolve(join('src', 'sharing.js')),
}, {
    inlineCSS: { relativeCSSInjection: true },
})
