// Sharing-sidebar entry: adds a rich "QR code" section to the Files sharing
// tab that core lacks — QR for the internal link (and optionally the public
// link), with colour presets, transparency, PNG/SVG download and Save to Files.
//
// Mount contract differs by Nextcloud version (verified against nextcloud/server
// stable30-stable35 files_sharing sources). The sharing tab is a Vue 2.7 app on
// every supported version (NC33-35 build it in build/frontend-legacy), but the
// component returned here must also work under a Vue 3 host.
//
//   NC30 (SharingTab.vue):
//     <component :is="section($refs['section-'+i], fileInfo)" :file-info="fileInfo"/>
//   registerSection(cb) calls cb(el, fileInfo) on every render with the wrapper
//   element (a v-for ref array; undefined on the very first render). We inject
//   plain DOM into el and return an empty component.
//
//   NC31-35 (SidebarTabExternalSectionLegacy.vue):
//     component = computed(() => sectionCallback(undefined, fileInfo))
//     <component :is="component" :file-info="fileInfo"/>
//   cb is called with el === undefined whenever fileInfo changes (another file
//   selected); the host then tears down the previous component and mounts the
//   new one into the same wrapper. We return a component whose mounted() injects
//   the same plain DOM next to its placeholder.
//
// The first argument tells the two apart: a truthy el means the NC30 host, an
// undefined el means the component path.

import QRCode from 'qrcode'
import { generateUrl } from '@nextcloud/router'
import { subscribe } from '@nextcloud/event-bus'
import { translate as t } from '@nextcloud/l10n'

import { DEFAULT_APPEARANCE, DEFAULT_PRESET, qrOptions } from './qr.js'
import { fetchSettings } from './presets.js'
import { fetchPublicLinks, unifiedSharingAvailable } from './share.js'
import { BELOW_PICKER_Z_INDEX, notifyError, notifySuccess, pickDirectory, sanitizeFilename, uploadToFiles } from './upload.js'

import './sharing.css'

const APP_ID = 'qrcode'
const DEFAULT_FOREGROUND = DEFAULT_PRESET.foreground
const DEFAULT_BACKGROUND = DEFAULT_PRESET.background
const DEFAULT_SIZE = 512

function element(tag, className, text) {
    const node = document.createElement(tag)
    if (className) {
        node.className = className
    }
    if (text != null) {
        node.textContent = text
    }
    return node
}

function internalLink(fileInfo) {
    return window.location.origin + generateUrl('/f/{id}', { id: fileInfo.id })
}

// fileInfo.path is the containing directory ('/' for root); join with the name
// to get the real file path the OCS shares API expects.
function filePath(fileInfo) {
    const dir = (fileInfo.path || '').replace(/\/+$/, '')
    return fileInfo.name ? `${dir}/${fileInfo.name}` : (fileInfo.path || '/')
}

// One section instance per file. Holds the chosen link, colour and presets and
// re-renders the canvas on change. All UI is plain DOM styled with NC variables.
function buildSection(el, fileInfo) {
    const state = {
        linkType: 'internal',
        url: internalLink(fileInfo),
        publicLinks: [],
        publicIndex: 0,
        fetchSeq: 0,
        foreground: DEFAULT_FOREGROUND,
        background: DEFAULT_BACKGROUND,
        transparent: DEFAULT_APPEARANCE.transparent,
        size: DEFAULT_SIZE,
        options() {
            // Render at the user's configured size; the preview is scaled down by
            // CSS, so the on-screen canvas stays compact while the exported file
            // keeps the full resolution.
            return qrOptions({ dark: this.foreground, light: this.background, transparent: this.transparent, size: this.size })
        },
    }

    const root = element('div', 'qrcode-sidebar')
    root.setAttribute('role', 'group')
    root.setAttribute('aria-label', t(APP_ID, 'QR code'))

    root.appendChild(element('h5', 'qrcode-sidebar-title', t(APP_ID, 'QR code')))

    // Link-type toggle
    const toggle = element('div', 'qrcode-sidebar-toggle')
    toggle.setAttribute('role', 'radiogroup')
    toggle.setAttribute('aria-label', t(APP_ID, 'Link type'))
    const internalButton = element('button', 'qrcode-sidebar-tab', t(APP_ID, 'Internal link'))
    const publicButton = element('button', 'qrcode-sidebar-tab', t(APP_ID, 'Public link'))
    for (const button of [internalButton, publicButton]) {
        button.type = 'button'
        button.setAttribute('role', 'radio')
        toggle.appendChild(button)
    }

    // Selector shown when the file has more than one public link.
    const linkSelect = element('select', 'qrcode-sidebar-input')
    linkSelect.setAttribute('aria-label', t(APP_ID, 'Choose which public link'))
    linkSelect.style.display = 'none'

    // Neutral checkered backing so any foreground colour stays visible on both
    // light and dark themes. Only the preview is backed; the exported file keeps
    // the real colours on a transparent background.
    const stage = element('div', 'qrcode-sidebar-stage')
    const canvas = element('canvas', 'qrcode-sidebar-canvas')
    canvas.setAttribute('aria-label', t(APP_ID, 'QR code preview'))
    stage.appendChild(canvas)

    const note = element('p', 'qrcode-sidebar-note',
        t(APP_ID, 'The checkered backing is preview only. The saved file keeps your colours on a transparent background.'))

    const status = element('p', 'qrcode-sidebar-status')
    status.setAttribute('aria-live', 'polite')

    // Foreground colour + preset swatches
    const colourRow = element('div', 'qrcode-sidebar-colour')
    const colourLabel = element('label', null, t(APP_ID, 'Colour'))
    colourLabel.htmlFor = 'qrcode-sidebar-fg'
    const colourInput = element('input', 'qrcode-sidebar-fg')
    colourInput.id = 'qrcode-sidebar-fg'
    colourInput.type = 'color'
    colourInput.value = state.foreground
    colourRow.appendChild(colourLabel)
    colourRow.appendChild(colourInput)

    const swatches = element('div', 'qrcode-sidebar-swatches')
    swatches.setAttribute('role', 'group')
    swatches.setAttribute('aria-label', t(APP_ID, 'Colour presets'))

    // Action buttons
    const actions = element('div', 'qrcode-sidebar-actions')
    const downloadPng = element('button', 'primary', t(APP_ID, 'PNG'))
    const downloadSvg = element('button', null, t(APP_ID, 'SVG'))
    const saveButton = element('button', 'qrcode-sidebar-save', t(APP_ID, 'Save to Files…'))
    for (const button of [downloadPng, downloadSvg, saveButton]) {
        button.type = 'button'
    }
    downloadPng.setAttribute('aria-label', t(APP_ID, 'Download PNG'))
    downloadSvg.setAttribute('aria-label', t(APP_ID, 'Download SVG'))
    const downloadRow = element('div', 'qrcode-sidebar-row')
    downloadRow.appendChild(downloadPng)
    downloadRow.appendChild(downloadSvg)
    actions.appendChild(downloadRow)
    actions.appendChild(saveButton)

    root.appendChild(toggle)
    root.appendChild(linkSelect)
    root.appendChild(stage)
    root.appendChild(note)
    root.appendChild(status)
    root.appendChild(colourRow)
    root.appendChild(swatches)
    root.appendChild(actions)
    el.appendChild(root)

    function setStatus(message) {
        status.textContent = message ?? ''
    }

    function reflectToggle() {
        const internalActive = state.linkType === 'internal'
        internalButton.classList.toggle('qrcode-sidebar-tab--active', internalActive)
        publicButton.classList.toggle('qrcode-sidebar-tab--active', !internalActive)
        internalButton.setAttribute('aria-checked', String(internalActive))
        publicButton.setAttribute('aria-checked', String(!internalActive))
    }

    // Without a URL there is nothing valid to show or export, so the preview
    // and the export controls hide together.
    async function renderCanvas() {
        const hasUrl = Boolean(state.url)
        stage.style.display = hasUrl ? '' : 'none'
        actions.style.display = hasUrl ? '' : 'none'
        if (!hasUrl) {
            return
        }
        try {
            await QRCode.toCanvas(canvas, state.url, state.options())
        } catch (e) {
            setStatus(t(APP_ID, 'Could not generate a QR code: {message}', { message: e.message }))
        }
    }

    function populateLinkSelect() {
        linkSelect.innerHTML = ''
        state.publicLinks.forEach((share, index) => {
            const option = element('option', null, share.label || t(APP_ID, 'Link {n}', { n: index + 1 }))
            option.value = String(index)
            linkSelect.appendChild(option)
        })
        if (state.publicIndex >= state.publicLinks.length) {
            state.publicIndex = 0
        }
        linkSelect.value = String(state.publicIndex)
        // Only worth showing a chooser when there is more than one link.
        linkSelect.style.display = state.publicLinks.length > 1 ? '' : 'none'
    }

    // Read-only: never creates a share (that would expose the file publicly
    // without it appearing in the share list). Lists existing links to choose from.
    async function selectPublic() {
        state.linkType = 'public'
        reflectToggle()
        // Until this lookup succeeds, the previous QR (internal link or an old
        // public link) must not stay visible or exportable.
        state.url = ''
        linkSelect.style.display = 'none'
        renderCanvas()
        setStatus(t(APP_ID, 'Looking for public links…'))
        // Guard against overlapping fetches (rapid toggles / refresh events):
        // only the most recent call may write state and render.
        const seq = (state.fetchSeq += 1)
        const path = filePath(fileInfo)
        let links
        let hiddenCount = 0
        let failure = null
        try {
            ({ links, hiddenCount } = await fetchPublicLinks(path, fileInfo.id))
        } catch (e) {
            failure = e
        }
        if (seq !== state.fetchSeq || state.linkType !== 'public') {
            return
        }
        // The host may update fileInfo in place on a rename or move; a result
        // for the old path is stale, so look up again under the new one.
        if (filePath(fileInfo) !== path) {
            selectPublic()
            return
        }
        if (failure) {
            setStatus(t(APP_ID, 'Could not load public links: {message}', { message: failure.message }))
            return
        }
        state.publicLinks = links
        if (!state.publicLinks.length && hiddenCount > 0) {
            setStatus(t(APP_ID, 'This file has a public link, but only its owner can see the address.'))
            return
        }
        if (!state.publicLinks.length) {
            // With Unified Sharing on, the Share button replaces the Share link section.
            setStatus(unifiedSharingAvailable()
                ? t(APP_ID, 'This file has no public link. Create one with the Share button above and choose “Anyone”, then reopen this panel.')
                : t(APP_ID, 'This file has no public link. Create one in the Share link section above, then reopen this panel.'))
            return
        }
        populateLinkSelect()
        state.url = state.publicLinks[state.publicIndex].url
        setStatus('')
        renderCanvas()
    }

    function selectInternal() {
        state.linkType = 'internal'
        state.url = internalLink(fileInfo)
        reflectToggle()
        setStatus('')
        linkSelect.style.display = 'none'
        renderCanvas()
    }

    linkSelect.addEventListener('change', () => {
        state.publicIndex = Number(linkSelect.value) || 0
        const chosen = state.publicLinks[state.publicIndex]
        if (chosen) {
            state.url = chosen.url
            renderCanvas()
        }
    })

    internalButton.addEventListener('click', selectInternal)
    publicButton.addEventListener('click', selectPublic)

    function highlightSelectedPreset() {
        swatches.querySelectorAll('.qrcode-sidebar-preset').forEach((chip) => {
            const matches = chip.dataset.foreground === state.foreground && chip.dataset.background === state.background
            chip.classList.toggle('qrcode-sidebar-preset--selected', matches)
        })
    }

    // Editing the colour is a session-only foreground override.
    colourInput.addEventListener('input', () => {
        state.foreground = colourInput.value
        highlightSelectedPreset()
        renderCanvas()
    })

    function applyPreset(preset) {
        // Session-only; never changes the saved default preset.
        state.foreground = preset.foreground
        state.background = preset.background
        colourInput.value = preset.foreground
        highlightSelectedPreset()
        renderCanvas()
    }

    fetchSettings().then(({ presets, defaultPreset, size, appearance }) => {
        if (Number.isFinite(size) && size > 0) {
            state.size = size
        }
        if (appearance) {
            state.transparent = appearance.transparent
        }
        const list = presets ?? []
        const start = list[defaultPreset] ?? list[0]
        if (start) {
            state.foreground = start.foreground
            state.background = start.background
            colourInput.value = start.foreground
        }
        renderCanvas()
        for (const preset of list) {
            const chip = element('button', 'qrcode-sidebar-preset')
            chip.type = 'button'
            chip.dataset.foreground = preset.foreground
            chip.dataset.background = preset.background
            chip.setAttribute('aria-label', t(APP_ID, 'Apply preset {name}', { name: preset.name }))
            const dot = element('span', 'qrcode-sidebar-preset-dot')
            dot.style.backgroundColor = preset.foreground
            dot.style.borderColor = preset.background
            chip.appendChild(dot)
            chip.appendChild(element('span', 'qrcode-sidebar-preset-name', preset.name))
            chip.addEventListener('click', () => applyPreset(preset))
            swatches.appendChild(chip)
        }
        highlightSelectedPreset()
    }).catch(() => {})

    function pngBlob() {
        return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    }

    async function svgBlob() {
        const svg = await QRCode.toString(state.url, { ...state.options(), type: 'svg' })
        return new Blob([svg], { type: 'image/svg+xml' })
    }

    function triggerDownload(blob, filename) {
        const objectUrl = URL.createObjectURL(blob)
        const anchor = element('a')
        anchor.href = objectUrl
        anchor.download = filename
        anchor.click()
        URL.revokeObjectURL(objectUrl)
    }

    downloadPng.addEventListener('click', async () => {
        if (state.url) {
            triggerDownload(await pngBlob(), 'qrcode.png')
        }
    })

    downloadSvg.addEventListener('click', async () => {
        if (state.url) {
            triggerDownload(await svgBlob(), 'qrcode.svg')
        }
    })

    saveButton.addEventListener('click', () => {
        if (state.url) {
            openSaveDialog()
        }
    })

    // Consolidated plain-DOM save dialog: filename, format, destination and
    // Cancel/Save in one modal (mirrors the generator's dialog in App.vue).
    function openSaveDialog() {
        const overlay = element('div', 'qrcode-sidebar-overlay')
        const dialog = element('div', 'qrcode-sidebar-modal')
        dialog.setAttribute('role', 'dialog')
        dialog.setAttribute('aria-modal', 'true')
        dialog.setAttribute('aria-label', t(APP_ID, 'Save to Files'))

        dialog.appendChild(element('h3', 'qrcode-sidebar-modal-title', t(APP_ID, 'Save to Files')))

        const nameField = element('label', 'qrcode-sidebar-field')
        nameField.appendChild(element('span', null, t(APP_ID, 'Filename')))
        const nameInput = element('input', 'qrcode-sidebar-input')
        nameInput.type = 'text'
        nameInput.value = 'qrcode'
        nameField.appendChild(nameInput)

        const formatField = element('label', 'qrcode-sidebar-field')
        formatField.appendChild(element('span', null, t(APP_ID, 'Format')))
        const formatSelect = element('select', 'qrcode-sidebar-input')
        for (const value of ['png', 'svg']) {
            const option = element('option', null, value.toUpperCase())
            option.value = value
            formatSelect.appendChild(option)
        }
        formatField.appendChild(formatSelect)

        const destField = element('label', 'qrcode-sidebar-field')
        destField.appendChild(element('span', null, t(APP_ID, 'Destination')))
        const destRow = element('div', 'qrcode-sidebar-row')
        const destInput = element('input', 'qrcode-sidebar-input')
        destInput.type = 'text'
        destInput.readOnly = true
        destInput.value = '/'
        destInput.setAttribute('aria-label', t(APP_ID, 'Destination folder'))
        const chooseButton = element('button', null, t(APP_ID, 'Choose…'))
        chooseButton.type = 'button'
        destRow.appendChild(destInput)
        destRow.appendChild(chooseButton)
        destField.appendChild(destRow)

        const footer = element('div', 'qrcode-sidebar-modal-footer')
        const cancelButton = element('button', null, t(APP_ID, 'Cancel'))
        cancelButton.type = 'button'
        const confirmButton = element('button', 'primary', t(APP_ID, 'Save'))
        confirmButton.type = 'button'
        footer.appendChild(cancelButton)
        footer.appendChild(confirmButton)

        dialog.appendChild(nameField)
        dialog.appendChild(formatField)
        dialog.appendChild(destField)
        dialog.appendChild(footer)
        overlay.appendChild(dialog)

        // Focusable, so a click inside the dialog keeps Escape on it.
        dialog.tabIndex = -1

        function close() {
            overlay.remove()
        }

        chooseButton.addEventListener('click', async () => {
            // Sit under NC's picker instead of hiding: the picker never reports
            // a close without a choice, so a hidden dialog would not come back.
            // Its mask takes backdrop clicks and its focus trap takes Escape.
            overlay.style.zIndex = String(BELOW_PICKER_Z_INDEX)
            const directory = await pickDirectory()
            if (directory !== null) {
                destInput.value = directory
            }
        })

        cancelButton.addEventListener('click', close)
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) {
                close()
            }
        })
        // On the overlay, not the document: Escape typed in the picker then
        // closes only the picker, and nothing outlives the dialog.
        overlay.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                close()
            }
        })

        confirmButton.addEventListener('click', async () => {
            const name = sanitizeFilename(nameInput.value)
            if (name === '') {
                nameInput.focus()
                return
            }
            const format = formatSelect.value
            confirmButton.disabled = true
            try {
                const blob = format === 'svg' ? await svgBlob() : await pngBlob()
                const filename = await uploadToFiles({ name, directory: destInput.value, format, blob })
                notifySuccess(t(APP_ID, 'Saved {filename} to your Files.', { filename }))
                close()
            } catch (e) {
                confirmButton.disabled = false
                notifyError(t(APP_ID, 'Could not save the QR code: {message}', { message: e.message }))
            }
        })

        document.body.appendChild(overlay)
        nameInput.focus()
        nameInput.select()
    }

    // Re-pull links and re-render when shares change (create/delete/update in
    // core's share UI). Only the public view depends on share state.
    root.qrcodeRefresh = () => {
        if (state.linkType === 'public') {
            selectPublic()
        }
    }

    reflectToggle()
    renderCanvas()
    return root
}

// Refresh the currently-open sidebar section when shares change. A single
// module-level subscription avoids leaking a handler per sidebar open.
function refreshActiveSection() {
    const node = document.querySelector('.qrcode-sidebar')
    if (node?.isConnected && typeof node.qrcodeRefresh === 'function') {
        node.qrcodeRefresh()
    }
}
for (const event of ['files_sharing:share:created', 'files_sharing:share:deleted', 'files_sharing:share:updated']) {
    subscribe(event, refreshActiveSection)
}

function sectionIn(wrapper) {
    return wrapper.querySelector(':scope > .qrcode-sidebar')
}

// What a section shows: the file id and its current path. A rename or move keeps
// the id but changes the path the public-link lookup uses, so it counts as
// another file. A replaced section keeps its own state, so a lookup still in
// flight for the old path writes only into the detached old section.
function sectionKey(fileInfo) {
    return `${fileInfo.id}:${filePath(fileInfo)}`
}

// Keep exactly one section per host wrapper, showing the file the host passed.
// Hosts call back on every render (NC30) or on every fileInfo change (NC31-35):
// a repeat for the same file at the same path keeps the live section and its
// state, another file or a new path replaces it. The owner marks which caller
// last claimed the section, so a torn-down component never removes a section
// that a newer caller kept.
function mountInto(wrapper, fileInfo, owner) {
    if (typeof wrapper?.querySelector !== 'function') {
        return
    }
    const key = sectionKey(fileInfo)
    let section = sectionIn(wrapper)
    if (section && section.dataset.qrcodeKey !== key) {
        section.remove()
        section = null
    }
    if (!section) {
        section = buildSection(wrapper, fileInfo)
        section.dataset.qrcodeKey = key
    }
    section.qrcodeOwner = owner
}

// Teardown of a component that owned the section. Hosts tear the old component
// down before they mount its replacement (Vue 2 within the same patch, Vue 3 in
// the same flush), so removal waits one task: a replacement for the same file
// claims the section meanwhile and it stays; otherwise it goes.
function releaseSection(wrapper, owner) {
    const section = wrapper ? sectionIn(wrapper) : null
    if (!section) {
        return
    }
    setTimeout(() => {
        if (section.qrcodeOwner === owner) {
            section.remove()
        }
    }, 0)
}

// Returned on the component path. The host mounts this with its OWN renderer, so
// we must not hand it vnodes built by our bundled Vue (cross-instance vnodes are
// ignored). Instead render nothing (a comment placeholder) and, on mount, inject
// our plain DOM next to that placeholder inside the host's wrapper element.
function sectionComponent(fileInfo) {
    const owner = Symbol('qrcode-section')
    let wrapper = null
    function teardown() {
        releaseSection(wrapper, owner)
        wrapper = null
    }
    return {
        mounted() {
            // $el is the comment placeholder; its parent is the host's
            // <div class="sharing-tab-external-section-legacy"> wrapper.
            wrapper = this.$el?.parentElement ?? null
            mountInto(wrapper, fileInfo, owner)
        },
        // Vue 2 (the sharing tab on NC30-35) calls beforeDestroy; Vue 3 calls
        // beforeUnmount. Each ignores the other's hook.
        beforeDestroy: teardown,
        beforeUnmount: teardown,
        render() {
            return null
        },
    }
}

function registerQrSection() {
    const sections = window.OCA?.Sharing?.ShareTabSections
    if (typeof sections?.registerSection !== 'function') {
        return
    }
    sections.registerSection((el, fileInfo) => {
        try {
            // NC30 host: el is the wrapper (a v-for ref array). Inject now and
            // return an empty component. Each render is a new owner, so the
            // first render's component (el was undefined) cannot remove it.
            if (el) {
                mountInto(Array.isArray(el) ? el[0] : el, fileInfo, Symbol('qrcode-section'))
                return { render: (h) => (typeof h === 'function' ? h() : null) }
            }
            // NC31+ host (and NC30's first render): el is undefined. Return a
            // component that injects into its wrapper once mounted.
            return sectionComponent(fileInfo)
        } catch (e) {
            // Fail safe: a future contract change must not crash the sidebar.
            console.error('[qrcode] could not mount sharing section', e)
            return { render: () => null }
        }
    })
}

registerQrSection()
