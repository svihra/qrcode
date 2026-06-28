<template>
    <main class="qrcode-app">
        <form class="qrcode-controls" @submit.prevent>
            <h2>{{ t('qrcode', 'QR Code') }}</h2>

            <label class="qrcode-field">
                <span>{{ t('qrcode', 'Type') }}</span>
                <select v-model="contentType" class="qrcode-input">
                    <option v-for="type in contentTypes" :key="type.id" :value="type.id">{{ t('qrcode', type.label) }}</option>
                </select>
            </label>

            <div v-for="field in currentType.fields" :key="field.key">
                <label v-if="field.type === 'checkbox'" class="qrcode-checkbox">
                    <input v-model="fields[field.key]" type="checkbox">
                    {{ t('qrcode', field.label) }}
                </label>
                <label v-else class="qrcode-field">
                    <span>{{ t('qrcode', field.label) }}</span>
                    <textarea v-if="field.type === 'textarea'" v-model="fields[field.key]" class="qrcode-input" rows="3" />
                    <select v-else-if="field.type === 'select'" v-model="fields[field.key]" class="qrcode-input">
                        <option v-for="opt in field.options" :key="opt" :value="opt">{{ opt }}</option>
                    </select>
                    <input v-else v-model="fields[field.key]" :type="field.type" class="qrcode-input" :placeholder="field.placeholder || ''">
                </label>
            </div>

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

            <div v-if="presets.length" class="qrcode-swatches" role="group" :aria-label="t('qrcode', 'Colour presets')">
                <button v-for="(preset, index) in presets"
                    :key="index"
                    type="button"
                    class="qrcode-swatch"
                    :style="{ backgroundColor: preset.color }"
                    :title="preset.name"
                    :aria-label="t('qrcode', 'Apply preset {name}', { name: preset.name })"
                    @click="applyPreset(preset)" />
            </div>

            <label class="qrcode-checkbox">
                <input v-model="transparent" type="checkbox">
                {{ t('qrcode', 'Transparent background') }}
            </label>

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

            <div class="qrcode-actions">
                <button type="button" class="primary" :disabled="!payload" @click="downloadPng">
                    {{ t('qrcode', 'Download PNG') }}
                </button>
                <button type="button" :disabled="!payload" @click="downloadSvg">
                    {{ t('qrcode', 'Download SVG') }}
                </button>
            </div>
        </form>

        <div class="qrcode-preview" :class="{ 'qrcode-preview--checkered': transparent }">
            <div class="qrcode-stage">
                <canvas v-show="payload && !error" ref="canvas" class="qrcode-canvas" :aria-label="t('qrcode', 'QR code preview')" />
                <p v-if="!payload" class="qrcode-hint" aria-live="polite">{{ t('qrcode', 'Enter content to generate a QR code.') }}</p>
                <p v-else-if="error" class="qrcode-hint" aria-live="polite">{{ error }}</p>
            </div>
        </div>
    </main>
</template>

<script>
import QRCode from 'qrcode'
import { loadState } from '@nextcloud/initial-state'
import { translate as t } from '@nextcloud/l10n'

import { CONTENT_TYPES, encodePayload, qrOptions } from './qr.js'

export default {
    name: 'App',

    data() {
        return {
            contentTypes: CONTENT_TYPES,
            sizes: [256, 512, 1024],
            contentType: 'url',
            fields: {},
            dark: '#000000',
            light: '#ffffff',
            transparent: true,
            errorLevel: 'M',
            size: 512,
            error: '',
            presets: loadState('qrcode', 'presets', []),
        }
    },

    computed: {
        currentType() {
            return this.contentTypes.find((type) => type.id === this.contentType)
        },
        payload() {
            return encodePayload(this.contentType, this.fields)
        },
        errorLevelOptions() {
            return [
                { value: 'L', label: t('qrcode', 'Low — 7% recovery') },
                { value: 'M', label: t('qrcode', 'Medium — 15% recovery') },
                { value: 'Q', label: t('qrcode', 'Quartile — 25% recovery') },
                { value: 'H', label: t('qrcode', 'High — 30% recovery') },
            ]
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
            this.dark = preset.color
        },

        async render() {
            this.error = ''
            if (!this.payload) {
                return
            }
            try {
                await QRCode.toCanvas(this.$refs.canvas, this.payload, this.options)
            } catch (e) {
                this.error = t('qrcode', 'Could not generate a QR code: {message}', { message: e.message })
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

        downloadPng() {
            this.$refs.canvas.toBlob((blob) => this.triggerDownload(blob, 'qrcode.png'), 'image/png')
        },

        async downloadSvg() {
            const svg = await QRCode.toString(this.payload, { ...this.options, type: 'svg' })
            this.triggerDownload(new Blob([svg], { type: 'image/svg+xml' }), 'qrcode.svg')
        },
    },
}
</script>

<style scoped>
.qrcode-app {
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
    padding: 24px;
    max-width: 900px;
    margin: 0 auto;
}

.qrcode-controls {
    flex: 1 1 320px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.qrcode-types {
    border: none;
    display: flex;
    gap: 16px;
    padding: 0;
}

.qrcode-types legend {
    font-weight: bold;
    margin-bottom: 4px;
}

.qrcode-radio,
.qrcode-checkbox {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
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
}

.qrcode-input {
    width: 100%;
    box-sizing: border-box;
    padding: 8px;
    border: 2px solid var(--color-border-dark);
    border-radius: var(--border-radius);
    background-color: var(--color-main-background);
    color: var(--color-main-text);
}

.qrcode-color {
    width: 100%;
    height: 36px;
    padding: 2px;
    border: 2px solid var(--color-border-dark);
    border-radius: var(--border-radius);
    background-color: var(--color-main-background);
    cursor: pointer;
}

.qrcode-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.qrcode-swatch {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 2px solid var(--color-border-dark);
    border-radius: var(--border-radius);
    cursor: pointer;
}

.qrcode-swatch:focus-visible {
    outline: 2px solid var(--color-primary-element);
    outline-offset: 2px;
}

.qrcode-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
}

.qrcode-actions button {
    padding: 8px 16px;
    border-radius: var(--border-radius-element, var(--border-radius-pill));
    border: 2px solid transparent;
    background-color: var(--color-background-dark);
    color: var(--color-main-text);
    cursor: pointer;
}

.qrcode-actions button.primary {
    background-color: var(--color-primary-element);
    color: var(--color-primary-element-text);
}

.qrcode-actions button:disabled {
    opacity: .5;
    cursor: default;
}

.qrcode-preview {
    flex: 0 0 320px;
    align-self: flex-start;
    box-sizing: border-box;
    padding: 16px;
    border-radius: var(--border-radius-large);
    background-color: var(--color-background-hover);
}

.qrcode-stage {
    width: 288px;
    height: 288px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
}

@media (max-width: 360px) {
    .qrcode-preview {
        flex-basis: 100%;
    }
    .qrcode-stage {
        width: 100%;
        height: auto;
        aspect-ratio: 1 / 1;
    }
}

.qrcode-preview--checkered {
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

.qrcode-input:focus-visible,
.qrcode-color:focus-visible,
.qrcode-actions button:focus-visible,
.qrcode-radio input:focus-visible,
.qrcode-checkbox input:focus-visible {
    outline: 2px solid var(--color-primary-element);
    outline-offset: 2px;
}

.qrcode-hint {
    color: var(--color-text-maxcontrast);
    padding: 16px;
    text-align: center;
}
</style>
