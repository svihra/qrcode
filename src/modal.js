// Plain-DOM modal for the Files action. No @nextcloud/vue (version-locked).
// Renders the QR of a public share URL onto a canvas via the shared qrOptions.

import QRCode from 'qrcode'
import { translate as t } from '@nextcloud/l10n'

import { qrOptions } from './qr.js'

const APP_ID = 'qrcode'

function element(tag, className, text) {
    const node = document.createElement(tag)
    if (className) {
        node.className = className
    }
    if (text != null) {
        node.textContent = text
    }
    return node
}

function buildOverlay() {
    const overlay = element('div', 'qrcode-modal-overlay')
    const dialog = element('div', 'qrcode-modal')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    overlay.appendChild(dialog)
    return { overlay, dialog }
}

// A small controller so callers can swap the dialog body between
// loading / error / qr states without rebuilding the overlay.
export function openQrModal(fileName) {
    const { overlay, dialog } = buildOverlay()

    const heading = element('h2', 'qrcode-modal-title', t(APP_ID, 'Share link QR code'))
    heading.id = 'qrcode-modal-title'
    dialog.setAttribute('aria-labelledby', heading.id)

    const closeButton = element('button', 'qrcode-modal-close', '×')
    closeButton.type = 'button'
    closeButton.setAttribute('aria-label', t(APP_ID, 'Close'))

    const body = element('div', 'qrcode-modal-body')

    const header = element('div', 'qrcode-modal-header')
    header.appendChild(heading)
    header.appendChild(closeButton)
    dialog.appendChild(header)
    dialog.appendChild(body)

    function close() {
        document.removeEventListener('keydown', onKeydown)
        overlay.remove()
    }

    function onKeydown(event) {
        if (event.key === 'Escape') {
            close()
        }
    }

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
            close()
        }
    })
    closeButton.addEventListener('click', close)
    document.addEventListener('keydown', onKeydown)

    document.body.appendChild(overlay)
    closeButton.focus()

    function setMessage(message) {
        body.replaceChildren(element('p', 'qrcode-modal-message', message))
    }

    function setError(message) {
        const wrapper = element('div', 'qrcode-modal-error')
        wrapper.setAttribute('role', 'alert')
        wrapper.appendChild(element('p', null, message))
        body.replaceChildren(wrapper)
    }

    function setNoLink(onCreate) {
        const wrapper = element('div', 'qrcode-modal-message')
        wrapper.appendChild(element('p', null, t(APP_ID, 'This file has no public share link yet.')))
        const button = element('button', 'primary', t(APP_ID, 'Create public link'))
        button.type = 'button'
        button.addEventListener('click', () => {
            button.disabled = true
            onCreate()
        })
        wrapper.appendChild(button)
        body.replaceChildren(wrapper)
    }

    async function setQr(shareUrl, { passwordProtected = false } = {}) {
        const wrapper = element('div', 'qrcode-modal-qr')

        const canvas = element('canvas', 'qrcode-modal-canvas')
        canvas.setAttribute('aria-label', t(APP_ID, 'QR code for the share link'))
        wrapper.appendChild(canvas)

        const link = element('a', 'qrcode-modal-link', shareUrl)
        link.href = shareUrl
        link.target = '_blank'
        link.rel = 'noreferrer noopener'
        wrapper.appendChild(link)

        if (passwordProtected) {
            wrapper.appendChild(element('p', 'qrcode-modal-note',
                t(APP_ID, 'This link is password-protected. The QR code encodes only the URL; the recipient enters the password separately.')))
        }

        const download = element('button', 'primary', t(APP_ID, 'Download PNG'))
        download.type = 'button'
        download.addEventListener('click', () => {
            canvas.toBlob((blob) => {
                const objectUrl = URL.createObjectURL(blob)
                const anchor = element('a')
                anchor.href = objectUrl
                anchor.download = `${fileName || 'share'}-qr.png`
                anchor.click()
                URL.revokeObjectURL(objectUrl)
            }, 'image/png')
        })
        wrapper.appendChild(download)

        body.replaceChildren(wrapper)

        await QRCode.toCanvas(canvas, shareUrl, qrOptions({ size: 320, transparent: false }))
    }

    setMessage(t(APP_ID, 'Loading share link…'))

    return { setMessage, setError, setNoLink, setQr, close }
}
