<template>
    <div class="qrcode-settings section">
        <h2>{{ t('qrcode', 'QR Code') }}</h2>

        <label class="qrcode-settings__field">
            <span class="qrcode-settings__field-label">{{ t('qrcode', 'Default QR size (px)') }}</span>
            <select v-model.number="size" class="qrcode-input qrcode-settings__size">
                <option v-for="px in sizes" :key="px" :value="px">{{ px }} px</option>
            </select>
        </label>
        <p class="qrcode-settings__hint">
            {{ t('qrcode', 'Used for downloaded and saved QR codes across the app.') }}
        </p>

        <h3 class="qrcode-settings__subtitle">{{ t('qrcode', 'Appearance defaults') }}</h3>
        <p class="qrcode-settings__hint">
            {{ t('qrcode', 'Transparency and error correction for new QR codes. The starting colours come from the default preset. You can still change them per QR code.') }}
        </p>

        <label class="qrcode-settings__checkbox">
            <input v-model="transparent" type="checkbox">
            {{ t('qrcode', 'Transparent background') }}
        </label>

        <label class="qrcode-settings__field">
            <span class="qrcode-settings__field-label">{{ t('qrcode', 'Error correction') }}</span>
            <select v-model="errorLevel" class="qrcode-input qrcode-settings__ec">
                <option v-for="o in errorLevels" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
        </label>

        <h3 class="qrcode-settings__subtitle">{{ t('qrcode', 'Colour presets') }}</h3>
        <p class="qrcode-settings__hint">
            {{ t('qrcode', 'Named foreground and background colours. The default preset sets the starting colours for new QR codes.') }}
        </p>

        <ul class="qrcode-settings__list">
            <li v-for="(preset, index) in presets" :key="index" class="qrcode-settings__item">
                <label class="qrcode-settings__default" :title="t('qrcode', 'Use as default')">
                    <input type="radio"
                        name="qrcode-default-preset"
                        :checked="defaultPreset === index"
                        :aria-label="t('qrcode', 'Set {name} as default', { name: preset.name || t('qrcode', 'preset') })"
                        @change="defaultPreset = index">
                </label>
                <label class="qrcode-settings__name">
                    <span class="hidden-visually">{{ t('qrcode', 'Preset name') }}</span>
                    <input v-model="preset.name"
                        type="text"
                        class="qrcode-input"
                        :placeholder="t('qrcode', 'Preset name')">
                </label>
                <input v-model="preset.foreground"
                    type="color"
                    class="qrcode-settings__color"
                    :aria-label="t('qrcode', 'Foreground for {name}', { name: preset.name || t('qrcode', 'preset') })">
                <input v-model="preset.background"
                    type="color"
                    class="qrcode-settings__color"
                    :aria-label="t('qrcode', 'Background for {name}', { name: preset.name || t('qrcode', 'preset') })">
                <button type="button"
                    class="qrcode-settings__remove"
                    :aria-label="t('qrcode', 'Delete preset {name}', { name: preset.name || t('qrcode', 'preset') })"
                    @click="removePreset(index)">
                    {{ t('qrcode', 'Delete') }}
                </button>
            </li>
        </ul>

        <div class="qrcode-settings__actions">
            <button type="button" @click="addPreset">{{ t('qrcode', 'Add preset') }}</button>
            <button type="button" class="primary" :disabled="saving" @click="save">
                {{ saving ? t('qrcode', 'Saving…') : t('qrcode', 'Save') }}
            </button>
        </div>

        <p v-if="message" class="qrcode-settings__message" :class="{ 'qrcode-settings__message--error': error }" aria-live="polite">
            {{ message }}
        </p>
    </div>
</template>

<script>
import { loadState } from '@nextcloud/initial-state'
import { translate as t } from '@nextcloud/l10n'

import { DEFAULT_APPEARANCE, DEFAULT_PRESET, DEFAULT_SIZE, SIZES, errorLevelOptions } from './qr.js'
import { persistSettings } from './presets.js'

export default {
    name: 'Settings',

    data() {
        const configuredSize = loadState('qrcode', 'size', DEFAULT_SIZE)
        const appearance = { ...DEFAULT_APPEARANCE, ...loadState('qrcode', 'appearance', {}) }
        const presets = loadState('qrcode', 'presets', [DEFAULT_PRESET]).map((preset) => ({ ...preset }))
        const defaultPreset = loadState('qrcode', 'defaultPreset', 0)
        return {
            presets,
            defaultPreset: defaultPreset < presets.length ? defaultPreset : 0,
            sizes: SIZES,
            size: SIZES.includes(configuredSize) ? configuredSize : DEFAULT_SIZE,
            errorLevels: errorLevelOptions(t),
            transparent: appearance.transparent,
            errorLevel: appearance.errorLevel,
            saving: false,
            message: '',
            error: false,
        }
    },

    methods: {
        t,

        addPreset() {
            this.presets.push({ ...DEFAULT_PRESET, name: '' })
        },

        removePreset(index) {
            this.presets.splice(index, 1)
            // Keep the default marker pointing at a surviving preset.
            if (this.defaultPreset >= this.presets.length) {
                this.defaultPreset = Math.max(0, this.presets.length - 1)
            } else if (index < this.defaultPreset) {
                this.defaultPreset -= 1
            }
        },

        async save() {
            this.saving = true
            this.message = ''
            this.error = false
            try {
                const cleaned = this.presets
                    .map((preset) => ({
                        name: preset.name.trim(),
                        foreground: preset.foreground.toLowerCase(),
                        background: preset.background.toLowerCase(),
                    }))
                    .filter((preset) => preset.name !== '')
                const size = SIZES.includes(this.size) ? this.size : DEFAULT_SIZE
                const appearance = { transparent: this.transparent, errorLevel: this.errorLevel }
                const saved = await persistSettings({
                    presets: cleaned,
                    defaultPreset: this.defaultPreset,
                    size,
                    appearance,
                })
                this.presets = saved.presets
                this.defaultPreset = saved.defaultPreset
                this.size = saved.size
                this.transparent = saved.appearance.transparent
                this.errorLevel = saved.appearance.errorLevel
                this.message = t('qrcode', 'Settings saved.')
            } catch (e) {
                this.error = true
                this.message = e.response?.data?.message || t('qrcode', 'Could not save settings.')
            } finally {
                this.saving = false
            }
        },
    },
}
</script>

<style scoped>
.qrcode-settings {
    max-width: 540px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 30px;
}

.qrcode-settings h2 {
    font-size: 20px;
    font-weight: 600;
    margin: 0;
}

.qrcode-settings__subtitle {
    font-size: 16px;
    font-weight: 600;
    margin: 12px 0 0;
}

.qrcode-settings__field {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.qrcode-settings__field-label {
    font-weight: 500;
}

.qrcode-settings__size {
    width: 140px;
}

.qrcode-settings__ec {
    width: 100px;
}

.qrcode-settings__checkbox {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
}

.qrcode-settings__default {
    display: flex;
    align-items: center;
    flex: 0 0 auto;
    cursor: pointer;
}

.qrcode-settings__default input {
    width: 18px;
    height: 18px;
    accent-color: var(--color-primary-element);
    cursor: pointer;
}

.qrcode-settings__hint {
    color: var(--color-text-maxcontrast);
    margin: 0;
}

.qrcode-settings__list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0;
    margin: 0;
    list-style: none;
}

.qrcode-settings__item {
    display: flex;
    align-items: center;
    gap: 8px;
}

.qrcode-settings__name {
    flex: 1 1 auto;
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

.qrcode-settings__color {
    width: 44px;
    height: 36px;
    flex: 0 0 auto;
    padding: 2px;
    border: 2px solid var(--color-border-dark);
    border-radius: var(--border-radius);
    background-color: var(--color-main-background);
    cursor: pointer;
}

.qrcode-settings__actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
}

.qrcode-settings__actions button,
.qrcode-settings__remove {
    padding: 8px 16px;
    border-radius: var(--border-radius-element, var(--border-radius-pill));
    border: 2px solid transparent;
    background-color: var(--color-background-dark);
    color: var(--color-main-text);
    cursor: pointer;
}

.qrcode-settings__actions button.primary {
    background-color: var(--color-primary-element);
    color: var(--color-primary-element-text);
}

.qrcode-settings__actions button:disabled {
    opacity: .5;
    cursor: default;
}

.qrcode-settings__message--error {
    color: var(--color-error);
}

.hidden-visually {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
}

.qrcode-input:focus-visible,
.qrcode-settings__color:focus-visible,
.qrcode-settings__default input:focus-visible,
.qrcode-settings__actions button:focus-visible,
.qrcode-settings__remove:focus-visible {
    outline: 2px solid var(--color-primary-element);
    outline-offset: 2px;
}
</style>
