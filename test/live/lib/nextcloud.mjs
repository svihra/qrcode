// Playwright helpers for Nextcloud pages: login, OCS and WebDAV calls in the page, toasts and the Files sidebar.
// Used against Nextcloud 30, 31, 34 and 35.

import { POLL_INTERVAL, beforeDeadline, pageFetch } from './browser.mjs'

// Nextcloud core's file picker drops its promise, so closing the picker without a choice
// raises this unhandled rejection. Pass it to capturePageErrors as an expected pattern.
export const CORE_PICKER_REJECTION = /^FilePicker: No nodes selected/

// Keeps the first four characters of each public share token, so logs carry no usable link.
export function maskShareLinks(text) {
    return String(text ?? '').replace(/\/s\/([A-Za-z0-9]{4})[A-Za-z0-9]+/g, '/s/$1…')
}

// Opens <base>/login in a new page of the context, submits the form and waits until the URL leaves /login.
// preparePage(page) runs before the first navigation, so listeners see every load.
export async function loginNextcloud(context, base, user, password, { preparePage = () => {}, timeout = 30000 } = {}) {
    const page = await context.newPage()
    preparePage(page)
    await page.goto(`${base}/login`)
    await page.locator('input[name="user"]').fill(user)
    await page.locator('input[name="password"]').fill(password)
    await page.locator('input[name="password"]').press('Enter')
    await page.waitForURL((current) => !current.pathname.includes('/login'), { timeout })
    return page
}

async function readNextcloudSession(page) {
    const session = await page.evaluate(() => ({
        requestToken: window.OC?.requestToken ?? null,
        currentUser: window.OC?.currentUser ?? null,
    }))
    if (!session?.requestToken || !session?.currentUser) {
        throw new Error('OC.requestToken or OC.currentUser is missing: open a Nextcloud page as a logged-in user first')
    }
    return session
}

// OCS call with the page's session; path is relative to /ocs/v2.php/, params go in the query (GET) or a form body.
export async function ocs(page, method, path, params = {}) {
    const { requestToken } = await readNextcloudSession(page)
    const formData = new URLSearchParams(params).toString()
    const url = `/ocs/v2.php/${path}${path.includes('?') ? '&' : '?'}format=json`
    const headers = { 'OCS-APIRequest': 'true', requesttoken: requestToken, Accept: 'application/json' }
    if (method.toUpperCase() === 'GET') {
        return pageFetch(page, formData ? `${url}&${formData}` : url, { method, headers })
    }
    return pageFetch(page, url, {
        method,
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: formData,
    })
}

// WebDAV call on the current user's files; path starts at the user's root folder, e.g. '/Sample folder/sample.txt'.
export async function dav(page, method, path, { headers = {}, body } = {}) {
    const { requestToken, currentUser } = await readNextcloudSession(page)
    const rootedPath = path.startsWith('/') ? path : `/${path}`
    const encodedPath = rootedPath.split('/').map(encodeURIComponent).join('/')
    const url = `/remote.php/dav/files/${encodeURIComponent(currentUser)}${encodedPath}`
    return pageFetch(page, url, { method, headers: { requesttoken: requestToken, ...headers }, body })
}

// The root element of one notification. Nextcloud 31: a `.toastify` element. Nextcloud 35: CSS-module classes
// with build-specific hash parts, such as `div._toast_iqed9_11 > span._toastMessage_iqed9_53 + button._toastClose_iqed9_59`
// inside `div._toastContainer_2666t_7 > div`. `[class*="_toast_"]` matches the 35 root only, not the container,
// the message or the close button, so marking roots never hides a newer root inside the same container.
const TOAST_SELECTOR = '.toastify, [class*="_toast_"]'

// One entry per notification root shown since the last clearToasts(), in page order. Each entry is the
// root's text without its buttons, so a close button `✖` adds nothing.
export async function toasts(page) {
    return page.evaluate((selector) => {
        const messageText = (root) => {
            const copy = root.cloneNode(true)
            copy.querySelectorAll('button, [role=button]').forEach((control) => control.remove())
            return copy.textContent.replace(/\s+/g, ' ').trim()
        }
        return [...document.querySelectorAll(selector)]
            .filter((root) => !root.hasAttribute('data-seen-toast'))
            .map(messageText)
    }, TOAST_SELECTOR)
}

// Marks every present notification root as seen, so toasts() returns only newer ones. Removes nothing from the page.
export async function clearToasts(page) {
    await page.evaluate((selector) => {
        document.querySelectorAll(selector).forEach((root) => root.setAttribute('data-seen-toast', ''))
    }, TOAST_SELECTOR)
}

// Loads the Files app with the details sidebar of one file or folder open.
export async function openFileDetails(page, base, fileId) {
    await page.goto(`${base}/apps/files/files/${encodeURIComponent(fileId)}?dir=/&opendetails=true`)
}

// The Files sidebar root and its file-name header on Nextcloud 31 and 35: every tab inside the root
// carries aria-controls, and the header holds the file name after a switch.
const SIDEBAR_SELECTOR = '#app-sidebar, .app-sidebar'
const SIDEBAR_NAME_SELECTOR = '.app-sidebar-header__mainname'

class UnsupportedMarkupError extends Error {}

function quoteForAttributeSelector(value) {
    return `"${String(value).replace(/["\\]/g, '\\$&')}"`
}

// True once the tab is selected and readySelector is visible in the panel its aria-controls names.
// Clicks the tab when it is not selected. A selected tab that names no panel is unsupported markup.
async function sidebarTabReady(page, tab, readySelector, deadline) {
    if (!await beforeDeadline(deadline, () => tab.count())) {
        return false
    }
    const selected = await beforeDeadline(deadline, (timeout) => tab.getAttribute('aria-selected', { timeout }))
    if (selected !== 'true') {
        await beforeDeadline(deadline, (timeout) => tab.click({ timeout }))
        return false
    }
    const panelId = await beforeDeadline(deadline, (timeout) => tab.getAttribute('aria-controls', { timeout }))
    if (!panelId) {
        throw new UnsupportedMarkupError('unsupported markup: tab has no aria-controls')
    }
    const panel = page.locator(`[id=${quoteForAttributeSelector(panelId)}]`)
    return beforeDeadline(deadline, (timeout) => panel.locator(readySelector).first().isVisible({ timeout }))
}

// Selects the tab inside the sidebar root whose text matches namePattern and waits until readySelector
// is visible in its panel. Throws within timeout, also when a click never resolves.
export async function selectSidebarTab(page, namePattern, readySelector, timeout = 20000) {
    const deadline = Date.now() + timeout
    const tab = page.locator(SIDEBAR_SELECTOR).locator('[role="tab"]', { hasText: namePattern }).first()
    let lastError = null
    for (;;) {
        try {
            if (await sidebarTabReady(page, tab, readySelector, deadline)) {
                return
            }
        } catch (error) {
            if (error instanceof UnsupportedMarkupError) {
                throw error
            }
            lastError = error
        }
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
            break
        }
        await page.waitForTimeout(Math.min(500, remaining))
    }
    const cause = lastError ? ` (last error: ${String(lastError.message ?? lastError).split('\n')[0]})` : ''
    throw new Error(`timed out after ${timeout} ms: ${readySelector} is not visible under the selected tab ${namePattern}${cause}`)
}

// Opens the sharing details from the file's row in the list. Every Playwright call gets the time left before
// deadline, so a missing row throws within the caller's timeout instead of Playwright's own 30 s.
async function openDetailsFromFileRow(page, fileName, deadline) {
    const row = page.locator(`tr[data-cy-files-list-row-name=${quoteForAttributeSelector(fileName)}]`)
    try {
        await beforeDeadline(deadline, (timeout) => row.scrollIntoViewIfNeeded({ timeout }))
    } catch (error) {
        throw new Error(`row click: no row named ${JSON.stringify(fileName)} (${String(error?.message ?? error).split('\n')[0]})`)
    }
    const inlineSharingButton = row.locator('[data-cy-files-list-row-action="sharing-status"] button')
    if (await beforeDeadline(deadline, () => inlineSharingButton.count())) {
        await beforeDeadline(deadline, (timeout) => inlineSharingButton.first().click({ force: true, timeout }))
        return
    }
    await beforeDeadline(deadline, (timeout) => row.locator('button[aria-label="Actions"]').click({ force: true, timeout }))
    await beforeDeadline(deadline, (timeout) => page.locator('[role="menuitem"]', { hasText: /sharing|Shared/i }).first().click({ timeout }))
}

function readSidebarName(page, deadline) {
    return beforeDeadline(deadline, () => page.evaluate(
        (selector) => document.querySelector(selector)?.textContent?.trim() ?? null, SIDEBAR_NAME_SELECTOR))
}

// Returns once the sidebar header names fileName; throws at the deadline with the route and the name seen.
async function waitForSidebarName(page, fileName, route, { deadline, timeout }) {
    let seen = '(no answer)'
    let answered = false
    for (;;) {
        try {
            seen = await readSidebarName(page, deadline)
            answered = true
        } catch (error) {
            seen = answered ? seen : `(no answer: ${String(error?.message ?? error).split('\n')[0]})`
        }
        if (answered && seen === fileName) {
            return
        }
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
            break
        }
        await page.waitForTimeout(Math.min(POLL_INTERVAL, remaining))
    }
    throw new Error(`route ${route} did not switch the sidebar to ${JSON.stringify(fileName)} within ${timeout} ms: ${SIDEBAR_NAME_SELECTOR} showed ${JSON.stringify(seen)}`)
}

// Moves the open details sidebar to another file in the root folder without a page load, and returns
// once the sidebar header names that file. Returns the route used: 'OCA.Files.Sidebar' (Nextcloud 30/31),
// 'OCP.Files.Router' (34/35) or 'row click'.
export async function switchFileDetails(page, fileName, fileId, { timeout = 10000 } = {}) {
    const deadline = Date.now() + timeout
    let route = await beforeDeadline(deadline, () => page.evaluate(async ({ name, id }) => {
        const sidebar = window.OCA?.Files?.Sidebar
        if (sidebar?.open) {
            await sidebar.open(`/${name}`)
            sidebar.setActiveTab?.('sharing')
            return 'OCA.Files.Sidebar'
        }
        const router = window.OCP?.Files?.Router
        if (router?.goToRoute) {
            await router.goToRoute(null, { view: 'files', fileid: String(id) }, { dir: '/', opendetails: 'true' })
            return 'OCP.Files.Router'
        }
        return null
    }, { name: fileName, id: fileId }))
    if (!route) {
        await openDetailsFromFileRow(page, fileName, deadline)
        route = 'row click'
    }
    await waitForSidebarName(page, fileName, route, { deadline, timeout })
    return route
}
