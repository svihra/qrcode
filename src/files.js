// Files-app entry: registers a "Show QR code" file action that opens a modal
// rendering the QR of the file's public share link.

import { FileAction, Permission, registerFileAction } from '@nextcloud/files'
import { translate as t } from '@nextcloud/l10n'

import { openQrModal } from './modal.js'
import { createPublicLink, fetchPublicLink } from './share.js'

import './modal.css'

const APP_ID = 'qrcode'

// mdi "qrcode" icon path, inlined to avoid an @mdi dependency.
const QR_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
    + '<path fill="currentColor" d="M3 11H5V13H3V11M11 5H13V9H11V5M9 11H13V15H11V13H9V11M15 11H17V13H19V11H21V13H19V15H21V19H19V21H17V19H13V21H11V17H15V15H17V13H15V11M19 19V15H17V19H19M15 3H21V9H15V3M17 5V7H19V5H17M3 3H9V9H3V3M5 5V7H7V5H5M3 15H9V21H3V15M5 17V19H7V17H5Z" />'
    + '</svg>'

// A link is considered password-protected when the OCS share carries a password
// hash. We never read that field into the QR; only share.url is ever encoded.
function isPasswordProtected(share) {
    return Boolean(share?.password)
}

async function showQrForNode(node) {
    const modal = openQrModal(node.basename)

    async function renderShare(share) {
        try {
            await modal.setQr(share.url, { passwordProtected: isPasswordProtected(share) })
        } catch (error) {
            modal.setError(t(APP_ID, 'Could not render the QR code: {message}', { message: error.message }))
        }
    }

    async function createAndRender() {
        modal.setMessage(t(APP_ID, 'Creating public link…'))
        try {
            const created = await createPublicLink(node.path)
            if (created?.url) {
                await renderShare(created)
            } else {
                modal.setError(t(APP_ID, 'The public link was created but returned no URL.'))
            }
        } catch (error) {
            modal.setError(describeError(error))
        }
    }

    try {
        const existing = await fetchPublicLink(node.path)
        if (existing?.url) {
            await renderShare(existing)
        } else if (node.permissions & Permission.SHARE) {
            modal.setNoLink(createAndRender)
        } else {
            modal.setError(t(APP_ID, 'You do not have permission to create a share link for this file.'))
        }
    } catch (error) {
        modal.setError(describeError(error))
    }
    // The modal owns all user feedback, so the action is always "handled".
    return true
}

function describeError(error) {
    const status = error?.response?.status
    if (status === 403 || status === 404) {
        return t(APP_ID, 'You do not have permission to share this file.')
    }
    return t(APP_ID, 'Could not load the share link: {message}', { message: error?.message ?? 'unknown' })
}

registerFileAction(new FileAction({
    id: 'qrcode-share-link',
    displayName: () => t(APP_ID, 'Show QR code'),
    iconSvgInline: () => QR_ICON,
    // Sharing must be allowed for the node, and single-selection only.
    enabled: (nodes) => nodes.length === 1 && Boolean(nodes[0].permissions & Permission.SHARE),
    exec: (node) => showQrForNode(node),
    order: 25,
}))
