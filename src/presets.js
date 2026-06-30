import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'

const settingsUrl = generateUrl('/apps/qrcode/presets')

// The endpoint returns { presets: [...], defaultPreset: <int>, size: <int>, appearance: {...} }.
export async function fetchSettings() {
    const response = await axios.get(settingsUrl)
    return response.data
}

export async function persistSettings({ presets, defaultPreset, size, appearance }) {
    const response = await axios.put(settingsUrl, { presets, defaultPreset, size, appearance })
    return response.data
}
