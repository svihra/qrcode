import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'

const settingsUrl = generateUrl('/apps/qrcode/presets')

// The endpoint returns { presets: [...], size: <int>, appearance: {...} }.
export async function fetchSettings() {
    const response = await axios.get(settingsUrl)
    return response.data
}

// Returns just the preset list; used where only colours are needed (sidebar).
export async function fetchPresets() {
    const { presets } = await fetchSettings()
    return presets ?? []
}

export async function persistSettings({ presets, size, appearance }) {
    const response = await axios.put(settingsUrl, { presets, size, appearance })
    return response.data
}
