// Public-link resolution against the files_sharing OCS API (share_type 3) and,
// when Nextcloud 35's Unified Sharing mode is on, the unified sharing OCS API.
// Read-only by design: the QR panel never creates shares (that would expose a
// file publicly without it showing in the share list). The session requesttoken
// rides along on @nextcloud/axios automatically.

import axios from '@nextcloud/axios'
import { loadState } from '@nextcloud/initial-state'
import { generateOcsUrl, generateUrl } from '@nextcloud/router'

import { hasNodeShareSource, hiddenPublicLinks, mergePublicLinks, publicLinks, SOURCE_TYPE_NODE, unifiedPublicLinks } from './qr.js'

const OCS_HEADERS = { 'OCS-APIRequest': 'true' }
const UNIFIED_PAGE_SIZE = 100

// Read like @nextcloud/capabilities getCapabilities(), which is not a dependency.
function capabilities() {
    try {
        return loadState('core', 'capabilities')
    } catch (e) {
        return globalThis._oc_capabilities ?? {}
    }
}

// True when Nextcloud 35's Unified Sharing mode is on: shares made through the
// new Share dialog then appear only in the unified API.
export function unifiedSharingAvailable() {
    return hasNodeShareSource(capabilities())
}

async function fetchLegacyLinks(path) {
    const response = await axios.get(generateOcsUrl('apps/files_sharing/api/v1/shares'), {
        headers: OCS_HEADERS,
        params: { path, reshares: true },
    })
    const shares = response.data?.ocs?.data ?? []
    return { links: publicLinks(shares), hiddenCount: hiddenPublicLinks(shares).length }
}

function tokenLink(token) {
    return window.location.origin + generateUrl('/s/{token}', { token })
}

// Walks the pages the way stable35 apps/files_sharing/src/services/unifiedShares.ts does.
async function fetchUnifiedLinks(fileId) {
    const shares = []
    let lastShareID
    for (;;) {
        const response = await axios.get(generateOcsUrl('apps/sharing/api/v1/shares'), {
            headers: OCS_HEADERS,
            params: {
                filterSourceTypeClass: SOURCE_TYPE_NODE,
                filterSourceTypeValue: String(fileId),
                filterState: 'active',
                limit: UNIFIED_PAGE_SIZE,
                ...(lastShareID ? { lastShareID } : {}),
            },
        })
        const page = response.data?.ocs?.data
        if (!Array.isArray(page)) {
            throw new Error('Unexpected unified shares response')
        }
        shares.push(...page)
        const nextShareID = page[page.length - 1]?.id
        if (page.length < UNIFIED_PAGE_SIZE || !nextShareID || nextShareID === lastShareID) {
            break
        }
        lastShareID = nextShareID
    }
    return unifiedPublicLinks(shares, tokenLink)
}

// Fetch the existing public links of a file as { links, hiddenCount }: links
// holds the old API's usable links, plus the unified API's when the mode is
// on (empty when none exist); hiddenCount counts the old API's link shares
// whose address the server withholds. A unified API failure leaves only the
// old API's links; an old API failure rejects as before.
export async function fetchPublicLinks(path, fileId) {
    const unifiedRequest = fileId != null && unifiedSharingAvailable()
        ? fetchUnifiedLinks(fileId).catch((e) => {
            console.warn('[qrcode] could not load Unified Sharing links', e)
            return []
        })
        : Promise.resolve([])
    const [legacy, unifiedLinks] = await Promise.all([fetchLegacyLinks(path), unifiedRequest])
    return { links: mergePublicLinks(legacy.links, unifiedLinks), hiddenCount: legacy.hiddenCount }
}
