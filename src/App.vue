<template>
    <main class="qrcode-app">
        <form class="qrcode-controls" @submit.prevent>
            <section class="qrcode-section">
                <h3>{{ t('qrcode', 'QR code content') }}</h3>
                <div class="qrcode-stack">
                    <label class="qrcode-field">
                        <span>{{ t('qrcode', 'Type') }}</span>
                        <select v-model="contentType" class="qrcode-input">
                            <option v-for="type in contentTypes" :key="type.id" :value="type.id">{{ t('qrcode', type.label) }}</option>
                        </select>
                    </label>

                    <div class="qrcode-fields">
                        <template v-for="field in currentType.fields" :key="field.key">
                            <label v-if="field.type === 'checkbox'" class="qrcode-checkbox qrcode-span">
                                <input v-model="fields[field.key]" type="checkbox">
                                {{ t('qrcode', field.label) }}
                            </label>
                            <label v-else :class="['qrcode-field', { 'qrcode-span': field.type === 'textarea' }]">
                                <span>{{ t('qrcode', field.label) }}</span>
                                <textarea v-if="field.type === 'textarea'" v-model="fields[field.key]" class="qrcode-input" rows="3" />
                                <select v-else-if="field.type === 'select'" v-model="fields[field.key]" class="qrcode-input">
                                    <option v-for="opt in field.options" :key="opt" :value="opt">{{ opt }}</option>
                                </select>
                                <input v-else v-model="fields[field.key]" :type="field.type" class="qrcode-input" :placeholder="field.placeholder || ''">
                            </label>
                        </template>
                    </div>
                </div>
            </section>

            <details class="qrcode-section">
                <summary>{{ t('qrcode', 'Appearance') }}</summary>
                <div class="qrcode-stack">
                    <div class="qrcode-row">
                        <label class="qrcode-field">
                            <span>{{ t('qrcode', 'Foreground') }}</span>
                            <input v-model="dark" type="color" class="qrcode-color" :aria-label="t('qrcode', 'Foreground colour')">
                        </label>
                        <label v-if="!transparent" class="qrcode-field">
                            <span>{{ t('qrcode', 'Background') }}</span>
                            <input v-model="light" type="color" class="qrcode-color" :aria-label="t('qrcode', 'Background colour')">
                        </label>
                    </div>

                    <div v-if="presets.length" class="qrcode-presets" role="group" :aria-label="t('qrcode', 'Colour presets')">
                        <button v-for="(preset, index) in presets"
                            :key="index"
                            type="button"
                            :class="['qrcode-preset', { 'qrcode-preset--selected': dark === preset.foreground && light === preset.background }]"
                            :aria-label="t('qrcode', 'Apply preset {name}', { name: preset.name })"
                            @click="applyPreset(preset)">
                            <span class="qrcode-preset__swatch"
                                :style="{ backgroundColor: preset.foreground, borderColor: preset.background }" />
                            <span class="qrcode-preset__name">{{ preset.name }}</span>
                        </button>
                    </div>

                    <label class="qrcode-checkbox">
                        <input v-model="transparent" type="checkbox">
                        {{ t('qrcode', 'Transparent background') }}
                    </label>
                </div>
            </details>

            <section class="qrcode-section">
                <h3>{{ t('qrcode', 'Output') }}</h3>
                <div class="qrcode-stack">
                    <div class="qrcode-row">
                        <label class="qrcode-field">
                            <span>{{ t('qrcode', 'Error correction') }}</span>
                            <select v-model="errorLevel" class="qrcode-input">
                                <option v-for="o in errorLevelOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
                            </select>
                        </label>
                        <label class="qrcode-field">
                            <span>{{ t('qrcode', 'Size') }}</span>
                            <select v-model.number="size" class="qrcode-input">
                                <option v-for="px in sizes" :key="px" :value="px">{{ px }} px</option>
                            </select>
                        </label>
                    </div>
                </div>
            </section>
        </form>

        <aside class="qrcode-preview">
            <div class="qrcode-stage" :class="{ 'qrcode-stage--checkered': transparent && payload && !error, 'qrcode-stage--empty': !payload || error }">
                <canvas v-show="payload && !error" ref="canvas" class="qrcode-canvas" :aria-label="t('qrcode', 'QR code preview')" />
                <p v-if="!payload" class="qrcode-hint" aria-live="polite">{{ t('qrcode', 'Enter content to generate a QR code.') }}</p>
                <p v-else-if="error" class="qrcode-hint" aria-live="polite">{{ error }}</p>
            </div>
            <div class="qrcode-actions">
                <div class="qrcode-actions-row">
                    <button type="button" class="primary" :disabled="!canExport" @click="downloadPng">
                        {{ t('qrcode', 'Download PNG') }}
                    </button>
                    <button type="button" :disabled="!canExport" @click="downloadSvg">
                        {{ t('qrcode', 'Download SVG') }}
                    </button>
                </div>
                <button type="button"
                    class="qrcode-save"
                    :disabled="!canExport"
                    :aria-label="t('qrcode', 'Save the QR code to your Files')"
                    @click="openSaveDialog">
                    {{ t('qrcode', 'Save to Files…') }}
                </button>
            </div>
        </aside>

        <div v-if="saveDialogOpen"
            v-show="!picking"
            class="qrcode-modal-overlay"
            @click.self="onOverlayClick">
            <div ref="saveDialog"
                class="qrcode-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="qrcode-save-title"
                tabindex="-1"
                @keydown.esc="closeSaveDialog">
                <div class="qrcode-modal-header">
                    <h2 id="qrcode-save-title" class="qrcode-modal-title">{{ t('qrcode', 'Save to Files') }}</h2>
                    <button type="button"
                        class="qrcode-modal-close"
                        :aria-label="t('qrcode', 'Close')"
                        @click="closeSaveDialog">×</button>
                </div>
                <form class="qrcode-modal-body" @submit.prevent="save">
                    <label class="qrcode-field">
                        <span>{{ t('qrcode', 'Filename') }}</span>
                        <input ref="filenameInput"
                            v-model="saveName"
                            type="text"
                            class="qrcode-input"
                            :placeholder="t('qrcode', 'qrcode')">
                    </label>

                    <label class="qrcode-field">
                        <span>{{ t('qrcode', 'Format') }}</span>
                        <select v-model="saveFormat" class="qrcode-input">
                            <option value="png">{{ t('qrcode', 'PNG') }}</option>
                            <option value="svg">{{ t('qrcode', 'SVG') }}</option>
                        </select>
                    </label>

                    <label class="qrcode-field">
                        <span>{{ t('qrcode', 'Destination') }}</span>
                        <div class="qrcode-row">
                            <input v-model="saveDirectory"
                                type="text"
                                class="qrcode-input"
                                readonly
                                :aria-label="t('qrcode', 'Destination folder')">
                            <button type="button"
                                class="qrcode-choose"
                                :disabled="saving"
                                @click="chooseDestination">
                                {{ t('qrcode', 'Choose…') }}
                            </button>
                        </div>
                    </label>

                    <div class="qrcode-modal-footer">
                        <button type="button" :disabled="saving" @click="closeSaveDialog">
                            {{ t('qrcode', 'Cancel') }}
                        </button>
                        <button type="submit" class="primary" :disabled="saving || !canExport">
                            {{ t('qrcode', 'Save') }}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    </main>
</template>

<script>
import QRCode from 'qrcode'
import { loadState } from '@nextcloud/initial-state'
import { translate as t } from '@nextcloud/l10n'

import { CONTENT_TYPES, DEFAULT_APPEARANCE, DEFAULT_PRESET, DEFAULT_SIZE, SIZES, encodePayload, errorLevelOptions, qrOptions } from './qr.js'
import { notifyError, notifySuccess, pickDirectory, sanitizeFilename, uploadToFiles } from './upload.js'

export default {
    name: 'App',

    data() {
        // Honour the configured default, but only if it is one of the offered
        // sizes; otherwise fall back to the standard default.
        const configuredSize = loadState('qrcode', 'size', DEFAULT_SIZE)
        const defaultSize = SIZES.includes(configuredSize) ? configuredSize : DEFAULT_SIZE
        // Starting colours come from the default preset; transparency and error
        // correction from appearance. All overridable per session.
        const appearance = { ...DEFAULT_APPEARANCE, ...loadState('qrcode', 'appearance', {}) }
        const presets = loadState('qrcode', 'presets', [DEFAULT_PRESET])
        const defaultPreset = presets[loadState('qrcode', 'defaultPreset', 0)] ?? presets[0] ?? DEFAULT_PRESET
        return {
            contentTypes: CONTENT_TYPES,
            sizes: SIZES,
            contentType: 'url',
            fields: {},
            dark: defaultPreset.foreground,
            light: defaultPreset.background,
            transparent: appearance.transparent,
            errorLevel: appearance.errorLevel,
            size: defaultSize,
            error: '',
            // True only once the canvas holds the QR for the current payload
            // and options; render() clears it first, so a failed or pending
            // render never leaves the previous QR exportable.
            rendered: false,
            renderSeq: 0,
            presets,
            saveDialogOpen: false,
            picking: false,
            saving: false,
            saveName: 'qrcode',
            saveFormat: 'png',
            saveDirectory: '/',
        }
    },

    computed: {
        currentType() {
            return this.contentTypes.find((type) => type.id === this.contentType)
        },
        payload() {
            return encodePayload(this.contentType, this.fields)
        },
        canExport() {
            return Boolean(this.payload) && this.rendered && !this.error
        },
        errorLevelOptions() {
            return errorLevelOptions(t)
        },
        options() {
            return qrOptions({
                dark: this.dark,
                light: this.light,
                transparent: this.transparent,
                errorLevel: this.errorLevel,
                size: this.size,
            })
        },
    },

    watch: {
        contentType: {
            immediate: true,
            handler(type) {
                const current = this.contentTypes.find((entry) => entry.id === type)
                current.fields.forEach((field) => {
                    if (this.fields[field.key] != null) {
                        return
                    }
                    if (field.type === 'select') {
                        this.fields[field.key] = field.options[0]
                    } else if (field.type === 'checkbox') {
                        this.fields[field.key] = false
                    }
                })
            },
        },
        payload: 'render',
        options: { handler: 'render', deep: true },
    },

    methods: {
        t,

        applyPreset(preset) {
            // Session-only override; never changes the saved default preset.
            this.dark = preset.foreground
            this.light = preset.background
        },

        async render() {
            // Only the latest render may set the outcome.
            const seq = (this.renderSeq += 1)
            this.error = ''
            this.rendered = false
            if (!this.payload) {
                return
            }
            try {
                await QRCode.toCanvas(this.$refs.canvas, this.payload, this.options)
                if (seq === this.renderSeq) {
                    this.rendered = true
                }
            } catch (e) {
                if (seq === this.renderSeq) {
                    this.error = t('qrcode', 'Could not generate a QR code: {message}', { message: e.message })
                }
            }
        },

        triggerDownload(blob, filename) {
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = filename
            link.click()
            URL.revokeObjectURL(url)
        },

        pngBlob() {
            return new Promise((resolve) => this.$refs.canvas.toBlob(resolve, 'image/png'))
        },

        async svgBlob() {
            const svg = await QRCode.toString(this.payload, { ...this.options, type: 'svg' })
            return new Blob([svg], { type: 'image/svg+xml' })
        },

        async downloadPng() {
            if (this.canExport) {
                this.triggerDownload(await this.pngBlob(), 'qrcode.png')
            }
        },

        async downloadSvg() {
            if (this.canExport) {
                this.triggerDownload(await this.svgBlob(), 'qrcode.svg')
            }
        },

        openSaveDialog() {
            if (!this.canExport) {
                return
            }
            this.saveDialogOpen = true
            this.$nextTick(() => this.$refs.filenameInput?.focus())
        },

        closeSaveDialog() {
            this.saveDialogOpen = false
        },

        // Ignore backdrop clicks while the file picker is open in front of us.
        onOverlayClick() {
            if (!this.picking) {
                this.closeSaveDialog()
            }
        },

        async chooseDestination() {
            // Hide our overlay so NC's file picker is not blocked by it, and
            // suppress backdrop-close, then restore once the picker resolves.
            this.picking = true
            try {
                const directory = await pickDirectory()
                if (directory !== null) {
                    this.saveDirectory = directory
                }
            } finally {
                this.picking = false
            }
        },

        async save() {
            if (!this.canExport) {
                return
            }
            const name = sanitizeFilename(this.saveName)
            if (name === '') {
                notifyError(t('qrcode', 'Please enter a filename.'))
                this.$refs.filenameInput?.focus()
                return
            }
            this.saving = true
            try {
                const blob = this.saveFormat === 'png' ? await this.pngBlob() : await this.svgBlob()
                const filename = await uploadToFiles({
                    name,
                    directory: this.saveDirectory,
                    format: this.saveFormat,
                    blob,
                })
                notifySuccess(t('qrcode', 'Saved {filename} to your Files.', { filename }))
                this.closeSaveDialog()
            } catch (e) {
                notifyError(t('qrcode', 'Could not save the QR code: {message}', { message: e.message }))
            } finally {
                this.saving = false
            }
        },
    },
}
</script>

<style scoped>
.qrcode-app {
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(260px, 32%, 420px);
    gap: 24px;
    padding: 24px;
    max-width: 1100px;
    margin: 0 auto;
}

.qrcode-controls {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
}

/* Sections (bordered cards) */
.qrcode-section {
    margin: 0;
    padding: 16px;
    border: 1px solid var(--color-border);
    border-radius: var(--border-radius-large);
    background-color: var(--color-background-hover);
}

.qrcode-section > h3,
.qrcode-section > summary {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: .04em;
    color: var(--color-text-maxcontrast);
    margin: 0;
}

.qrcode-section > summary {
    cursor: pointer;
}

details.qrcode-section[open] > summary {
    margin-bottom: 12px;
}

.qrcode-section > h3 {
    margin-bottom: 12px;
}

.qrcode-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.qrcode-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
}

.qrcode-span {
    grid-column: 1 / -1;
}

.qrcode-row {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
}

.qrcode-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1 1 0;
    min-width: 0;
}

.qrcode-field > span {
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-maxcontrast);
}

/* Controls */
.qrcode-input {
    width: 100%;
    box-sizing: border-box;
    min-height: var(--default-clickable-area, 36px);
    padding: 7px 12px;
    border: 2px solid var(--color-border-maxcontrast, var(--color-border-dark));
    border-radius: var(--border-radius-element, var(--border-radius));
    background-color: var(--color-main-background);
    color: var(--color-main-text);
    font-size: 14px;
}

.qrcode-input:hover {
    border-color: var(--color-primary-element);
}

textarea.qrcode-input {
    min-height: 70px;
    resize: vertical;
}

.qrcode-color {
    width: 100%;
    height: var(--default-clickable-area, 36px);
    padding: 4px;
    border: 2px solid var(--color-border-maxcontrast, var(--color-border-dark));
    border-radius: var(--border-radius-element, var(--border-radius));
    background-color: var(--color-main-background);
    cursor: pointer;
}

.qrcode-color:hover {
    border-color: var(--color-primary-element);
}

.qrcode-color::-webkit-color-swatch-wrapper { padding: 0; }
.qrcode-color::-webkit-color-swatch { border: none; border-radius: 4px; }
.qrcode-color::-moz-color-swatch { border: none; border-radius: 4px; }

.qrcode-checkbox {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-size: 14px;
    color: var(--color-main-text);
}

.qrcode-checkbox input {
    accent-color: var(--color-primary-element);
    width: 16px;
    height: 16px;
    cursor: pointer;
}

/* Colour preset chips (name + swatch) */
.qrcode-presets {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.qrcode-preset {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px 4px 6px;
    border-radius: var(--border-radius-pill, 16px);
    border: 2px solid var(--color-border);
    background-color: var(--color-main-background);
    color: var(--color-main-text);
    font-size: 13px;
    cursor: pointer;
}

.qrcode-preset:hover {
    border-color: var(--color-border-maxcontrast, var(--color-border-dark));
}

.qrcode-preset--selected {
    border-color: var(--color-primary-element);
}

.qrcode-preset__swatch {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid var(--color-border);
}

.qrcode-preset__name {
    white-space: nowrap;
}

/* Actions */
.qrcode-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.qrcode-actions-row {
    display: flex;
    flex-wrap: nowrap;
    gap: 8px;
}

.qrcode-actions-row button {
    flex: 1;
    min-width: 0;
}

.qrcode-save {
    width: 100%;
}

.qrcode-actions button,
.qrcode-modal-body button {
    min-height: var(--default-clickable-area, 36px);
    padding: 7px 18px;
    font-weight: 600;
    border-radius: var(--border-radius-element, var(--border-radius-pill));
    border: 2px solid transparent;
    background-color: var(--color-background-dark);
    color: var(--color-main-text);
    cursor: pointer;
}

.qrcode-actions button:not(.primary):hover:not(:disabled),
.qrcode-modal-body button:not(.primary):hover:not(:disabled) {
    background-color: var(--color-background-hover);
    border-color: var(--color-border-maxcontrast, var(--color-border-dark));
}

.qrcode-actions button.primary,
.qrcode-modal-body button.primary {
    background-color: var(--color-primary-element);
    color: var(--color-primary-element-text);
}

.qrcode-actions button.primary:hover:not(:disabled),
.qrcode-modal-body button.primary:hover:not(:disabled) {
    background-color: var(--color-primary-element-hover);
}

.qrcode-actions button:disabled,
.qrcode-modal-body button:disabled {
    opacity: .5;
    cursor: default;
}

/* Save-to-Files format modal */
.qrcode-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background-color: rgba(0, 0, 0, .4);
}

.qrcode-modal {
    box-sizing: border-box;
    width: 100%;
    max-width: 360px;
    padding: 16px;
    border-radius: var(--border-radius-large);
    background-color: var(--color-main-background);
    color: var(--color-main-text);
    box-shadow: 0 0 30px var(--color-box-shadow, rgba(0, 0, 0, .3));
}

.qrcode-modal:focus-visible {
    outline: 2px solid var(--color-primary-element);
    outline-offset: 2px;
}

.qrcode-modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
}

.qrcode-modal-title {
    font-size: 16px;
    font-weight: 600;
    margin: 0;
}

.qrcode-modal-close {
    min-width: var(--default-clickable-area, 36px);
    min-height: var(--default-clickable-area, 36px);
    padding: 0;
    font-size: 20px;
    line-height: 1;
    border: none;
    border-radius: var(--border-radius-element, var(--border-radius));
    background-color: transparent;
    color: var(--color-main-text);
    cursor: pointer;
}

.qrcode-modal-close:hover {
    background-color: var(--color-background-hover);
}

.qrcode-modal-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.qrcode-modal-body .qrcode-row {
    align-items: flex-end;
}

.qrcode-modal-body .qrcode-row .qrcode-input {
    flex: 1;
}

.qrcode-choose {
    flex: 0 0 auto;
}

.qrcode-modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
}

/* Preview — bordered panel on the right, sticky, fluid */
.qrcode-preview {
    position: sticky;
    top: 16px;
    align-self: start;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 16px;
    border: 1px solid var(--color-border);
    border-radius: var(--border-radius-large);
    background-color: var(--color-main-background);
}

.qrcode-stage {
    width: 100%;
    max-width: 380px;
    aspect-ratio: 1 / 1;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--border-radius-large);
}

.qrcode-stage--empty {
    border: 2px dashed var(--color-border);
}

.qrcode-stage--checkered {
    background-color: #fff;
    background-image:
        linear-gradient(45deg, #ccc 25%, transparent 25%),
        linear-gradient(-45deg, #ccc 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #ccc 75%),
        linear-gradient(-45deg, transparent 75%, #ccc 75%);
    background-size: 20px 20px;
    background-position: 0 0, 0 10px, 10px -10px, -10px 0;
}

.qrcode-canvas {
    display: block;
    width: 100% !important;
    height: 100% !important;
    object-fit: contain;
    image-rendering: pixelated;
}

.qrcode-hint {
    color: var(--color-text-maxcontrast);
    font-size: 14px;
    padding: 24px;
    text-align: center;
    line-height: 1.4;
}

/* Focus rings */
.qrcode-input:focus-visible,
.qrcode-color:focus-visible,
.qrcode-actions button:focus-visible,
.qrcode-modal button:focus-visible,
.qrcode-preset:focus-visible,
.qrcode-checkbox input:focus-visible,
.qrcode-section > summary:focus-visible {
    outline: 2px solid var(--color-primary-element);
    outline-offset: 2px;
}

/* Responsive: stack, preview on top */
@media (max-width: 640px) {
    .qrcode-app {
        grid-template-columns: 1fr;
    }
    .qrcode-preview {
        position: static;
        order: -1;
    }
}
</style>
