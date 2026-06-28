// Public-link (share_type 3) resolution against the files_sharing OCS API.
// The session requesttoken rides along on @nextcloud/axios automatically.

import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'

import { firstPublicLink, SHARE_TYPE_LINK } from './qr.js'

const OCS_HEADERS = { 'OCS-APIRequest': 'true' }

function sharesUrl() {
    return generateOcsUrl('apps/files_sharing/api/v1/shares')
}

// Fetch existing public link for a path; null when none exists.
export async function fetchPublicLink(path) {
    const response = await axios.get(sharesUrl(), {
        headers: OCS_HEADERS,
        params: { path, reshares: true },
    })
    return firstPublicLink(response.data?.ocs?.data ?? [])
}

// Create a public link share for a path and return the created share.
export async function createPublicLink(path) {
    const response = await axios.post(sharesUrl(), {
        path,
        shareType: SHARE_TYPE_LINK,
    }, { headers: OCS_HEADERS })
    return response.data?.ocs?.data ?? null
}
