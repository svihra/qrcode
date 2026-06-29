// Public-link (share_type 3) resolution against the files_sharing OCS API.
// Read-only by design: the QR panel never creates shares (that would expose a
// file publicly without it showing in the share list). The session requesttoken
// rides along on @nextcloud/axios automatically.

import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'

import { publicLinks } from './qr.js'

const OCS_HEADERS = { 'OCS-APIRequest': 'true' }

// Fetch all existing public links for a path (empty array when none exist).
export async function fetchPublicLinks(path) {
    const response = await axios.get(generateOcsUrl('apps/files_sharing/api/v1/shares'), {
        headers: OCS_HEADERS,
        params: { path, reshares: true },
    })
    return publicLinks(response.data?.ocs?.data ?? [])
}
