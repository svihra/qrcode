<template>
    <div class="qrcode-settings section">
        <h2>{{ t('qrcode', 'QR Code') }}</h2>

        <label class="qrcode-settings__field">
            <span class="qrcode-settings__field-label">{{ t('qrcode', 'Default QR size (px)') }}</span>
            <input v-model.number="size"
                type="number"
                class="qrcode-input qrcode-settings__size"
                :min="minSize"
                :max="maxSize"
                step="1">
        </label>
        <p class="qrcode-settings__hint">
            {{ t('qrcode', 'Used for downloaded and saved QR codes across the app. Between {min} and {max}.', { min: minSize, max: maxSize }) }}
        </p>

        <h3 class="qrcode-settings__subtitle">{{ t('qrcode', 'Colour presets') }}</h3>
        <p class="qrcode-settings__hint">
            {{ t('qrcode', 'Save named colours to apply them quickly in the generator.') }}
        </p>

        <ul class="qrcode-settings__list">
            <li v-for="(preset, index) in presets" :key="index" class="qrcode-settings__item">
                <input type="color"
                    class="qrcode-settings__color"
                    :value="preset.color"
                    :aria-label="t('qrcode', 'Colour for {name}', { name: preset.name || t('qrcode', 'preset') })"
                    @input="updateColor(index, $event.target.value)">
                <label class="qrcode-settings__name">
                    <span class="hidden-visually">{{ t('qrcode', 'Preset name') }}</span>
                    <input type="text"
                        class="qrcode-input"
                        :value="preset.name"
                        :placeholder="t('qrcode', 'Preset name')"
                        @input="updateName(index, $event.target.value)">
                </label>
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

import { persistSettings } from './presets.js'

const MIN_SIZE = 64
const MAX_SIZE = 4096
const DEFAULT_SIZE = 512

export default {
    name: 'Settings',

    data() {
        return {
            presets: loadState('qrcode', 'presets', []).map((preset) => ({ ...preset })),
            size: loadState('qrcode', 'size', DEFAULT_SIZE),
            minSize: MIN_SIZE,
            maxSize: MAX_SIZE,
            saving: false,
            message: '',
            error: false,
        }
    },

    methods: {
        t,

        addPreset() {
            this.presets.push({ name: '', color: '#000000' })
        },

        removePreset(index) {
            this.presets.splice(index, 1)
        },

        updateName(index, name) {
            this.presets[index].name = name
        },

        updateColor(index, color) {
            this.presets[index].color = color
        },

        async save() {
            this.saving = true
            this.message = ''
            this.error = false
            try {
                const cleaned = this.presets
                    .map((preset) => ({ name: preset.name.trim(), color: preset.color.toLowerCase() }))
                    .filter((preset) => preset.name !== '')
                const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(Number(this.size) || DEFAULT_SIZE)))
                const saved = await persistSettings({ presets: cleaned, size })
                this.presets = saved.presets
                this.size = saved.size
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
.qrcode-settings__actions button:focus-visible,
.qrcode-settings__remove:focus-visible {
    outline: 2px solid var(--color-primary-element);
    outline-offset: 2px;
}
</style>
