import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'

const presetsUrl = generateUrl('/apps/qrcode/presets')

export async function fetchPresets() {
    const response = await axios.get(presetsUrl)
    return response.data
}

export async function persistPresets(presets) {
    const response = await axios.put(presetsUrl, { presets })
    return response.data
}
