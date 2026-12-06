// Live browser checks of the qrcode app against one seeded Nextcloud instance.
// Usage: node test/live/checks.mjs <label>       (run-label.sh sets the environment below)
//        node test/live/checks.mjs --self-check  (resolves every import, launches no browser)
// Environment:
//   QRCODE_LIVE_INSTANCE       instance JSON from seed.sh (base, version, ids, links)
//   QRCODE_LIVE_PASSWORD_FILE  admin password file; bob has the same password
//   QRCODE_LIVE_RUN_DIR        run directory: results-<label>.json and browser/<label>/
//   QRCODE_LIVE_MODE           full     all generator, settings, sidebar, save and user checks
//                              unified  Unified Sharing checks (NC 35 with sharing.unified_api_enable on)
//                              disabled app disabled: Files page must carry no QR section and no app errors
//   QRCODE_SKILLS_DIR          the deck's skills directory, default <repo root>/.claude/skills
//   QRCODE_LIVE_CHROME         Chrome executable, default the macOS system Chrome
// Prints one line per check and ends with the SUMMARY line of createRecorder.

import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import jsQR from 'jsqr'
import { chromium, request } from 'playwright-core'

import { CONTENT_TYPES, encodePayload } from '../../src/qr.js'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SKILLS_DIR = resolve(process.env.QRCODE_SKILLS_DIR || join(REPO_ROOT, '.claude/skills'))
const DECK_MODULES = {
    browser: {
        path: join(SKILLS_DIR, 'BrowserChecks/scripts/playwright-helpers.mjs'),
        exports: ['createRecorder', 'launchProfile', 'waitFor', 'decodeCanvas', 'capturePageErrors', 'pageFetch'],
    },
    nextcloud: {
        path: join(SKILLS_DIR, 'ContainerTests/scripts/nextcloud-page.mjs'),
        exports: ['CORE_PICKER_REJECTION', 'maskShareLinks', 'loginNextcloud', 'ocs', 'dav', 'toasts', 'clearToasts',
            'openFileDetails', 'selectSidebarTab', 'switchFileDetails'],
    },
}

async function importDeck() {
    const modules = {}
    for (const [key, { path, exports }] of Object.entries(DECK_MODULES)) {
        if (!existsSync(path)) {
            console.error(`qrcode live checks: deck helper missing: ${path}. Set QRCODE_SKILLS_DIR to the deployed deck skills directory (now ${SKILLS_DIR}).`)
            process.exit(2)
        }
        const loaded = await import(pathToFileURL(path).href)
        const missing = exports.filter((name) => loaded[name] === undefined)
        if (missing.length) {
            console.error(`qrcode live checks: ${path} lacks the export(s) ${missing.join(', ')}. Deploy a deck version that has them (QRCODE_SKILLS_DIR=${SKILLS_DIR}).`)
            process.exit(2)
        }
        modules[key] = loaded
    }
    return modules
}

const deck = await importDeck()
const { createRecorder, launchProfile, waitFor, decodeCanvas, capturePageErrors, pageFetch } = deck.browser
const {
    CORE_PICKER_REJECTION, maskShareLinks, loginNextcloud, ocs, dav, toasts, clearToasts,
    openFileDetails, selectSidebarTab, switchFileDetails,
} = deck.nextcloud

const deCatalog = JSON.parse(readFileSync(new URL('../../l10n/de.json', import.meta.url), 'utf8')).translations

if (process.argv[2] === '--self-check') {
    for (const [key, { path, exports }] of Object.entries(DECK_MODULES)) {
        console.log(`self-check: ${key} ${path}: ${exports.map((name) => `${name}:${typeof deck[key][name]}`).join(' ')}`)
    }
    console.log(`self-check: playwright-core chromium.launchPersistentContext:${typeof chromium.launchPersistentContext} request.newContext:${typeof request.newContext}, jsqr:${typeof jsQR}`)
    console.log(`self-check: src/qr.js ${CONTENT_TYPES.length} content types, l10n/de.json "Save to Files…" -> "${deCatalog['Save to Files…']}"`)
    process.exit(0)
}

const label = process.argv[2] ?? ''
if (!/^[a-z0-9][a-z0-9_.-]*$/.test(label) || process.argv.length !== 3) {
    console.error('usage: checks.mjs <label> (lowercase, as run-matrix.sh passes it) or checks.mjs --self-check')
    process.exit(2)
}
function requiredEnv(name) {
    if (!process.env[name]) {
        console.error(`checks.mjs: ${name} is not set; run the checks through test/live/run-label.sh`)
        process.exit(2)
    }
    return process.env[name]
}

const mode = process.env.QRCODE_LIVE_MODE ?? 'full'
const runDir = resolve(requiredEnv('QRCODE_LIVE_RUN_DIR'))
const instance = JSON.parse(readFileSync(requiredEnv('QRCODE_LIVE_INSTANCE'), 'utf8'))
const password = readFileSync(requiredEnv('QRCODE_LIVE_PASSWORD_FILE'), 'utf8').trim()
const base = instance.base
const version = instance.version
const CHROME = process.env.QRCODE_LIVE_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const SAVE_FOLDER = '/Ä & Co #1'
const RUN_TAG = Date.now().toString(36)
const UNIFIED_API = 'apps/sharing/api/v1'
const UNIFIED_SHARES_PATH = `/${UNIFIED_API}/shares`
// Class names as Nextcloud 35's own e2e helper tests/playwright/support/utils/unifiedSharing.ts hardcodes them.
const NODE_SOURCE_TYPE = 'OCA\\Files\\Sharing\\Source\\NodeShareSourceType'
const TOKEN_RECIPIENT_TYPE = 'OC\\Core\\Sharing\\Recipient\\TokenShareRecipientType'
const VIEW_PRESET = 'OC\\Core\\Sharing\\Permission\\ViewSharePermissionPreset'
const SHARING_TAB = /Sharing|Freigabe/
// Thrown once in every page after login, so "no app errors" can show that its listener ran.
// It must not contain "qrcode": a console echo of it would then count as an app error.
const LISTENER_PROBE = 'live checks: error listener probe'

const { record, check, expect, finish } = createRecorder(label, join(runDir, 'results'))
const pageErrorLists = []
let unifiedRequests = 0

function watchPage(page) {
    pageErrorLists.push(capturePageErrors(page, [CORE_PICKER_REJECTION, new RegExp(`^${LISTENER_PROBE}$`)]))
    page.on('request', (sent) => {
        if (sent.url().includes(UNIFIED_SHARES_PATH)) {
            unifiedRequests += 1
        }
    })
}

// Core logs console errors of its own on these pages; only page errors and console errors naming qrcode count.
function appErrors() {
    return pageErrorLists.flatMap((list) => list.appErrors)
        .filter((entry) => entry.startsWith('pageerror ') || /qrcode/i.test(entry))
}

function expectedErrors() {
    return pageErrorLists.flatMap((list) => list.expectedErrors)
}

async function login(context, user) {
    const page = await loginNextcloud(context, base, user, password, { preparePage: watchPage })
    const captured = pageErrorLists.at(-1)
    await page.evaluate((message) => {
        setTimeout(() => {
            throw new Error(message)
        }, 0)
    }, LISTENER_PROBE)
    const probeDeadline = Date.now() + 5000
    while (!captured.expectedErrors.some((entry) => entry.endsWith(LISTENER_PROBE)) && Date.now() < probeDeadline) {
        await page.waitForTimeout(100)
    }
    return page
}

async function presetsApi(page, method, body) {
    const { url, token } = await page.evaluate(() => ({ url: OC.generateUrl('/apps/qrcode/presets'), token: OC.requestToken }))
    return pageFetch(page, url, {
        method,
        headers: { requesttoken: token, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    })
}

async function davFile(page, method, path) {
    const response = await dav(page, method, path)
    return { ...response, head: (response.text ?? '').slice(0, 60) }
}

// ---------------------------------------------------------------- sidebar helpers

const section = '.qrcode-sidebar'

async function waitForSectionKey(page, fileId) {
    await waitFor(page, (id) => document.querySelector('.qrcode-sidebar')?.dataset.qrcodeKey?.startsWith(`${id}:`),
        String(fileId), 20000)
}

async function openSidebar(page, fileId) {
    await openFileDetails(page, base, fileId)
    await selectSidebarTab(page, SHARING_TAB, section)
    await waitForSectionKey(page, fileId)
}

async function sectionState(page) {
    return page.evaluate(() => {
        const sections = [...document.querySelectorAll('.qrcode-sidebar')]
        const root = sections[0]
        if (!root) {
            return { count: 0 }
        }
        const visible = (node) => Boolean(node && node.offsetParent !== null)
        const select = root.querySelector('select')
        return {
            count: sections.length,
            key: root.dataset.qrcodeKey,
            canvasVisible: visible(root.querySelector('canvas')),
            exportVisible: [...root.querySelectorAll('button')].filter((b) => /PNG|SVG|Save to Files/.test(b.textContent)).some(visible),
            chooser: visible(select) ? [...select.options].map((option) => option.text) : null,
            status: root.innerText.split('\n').filter((line) => /public link|Could|öffentlich/i.test(line) && line.length > 15),
            pressed: [...root.querySelectorAll('[aria-checked]')].map((b) => `${b.textContent.trim()}=${b.getAttribute('aria-checked')}`),
        }
    })
}

async function clickToggle(page, toggleLabel) {
    await page.locator(`${section} button`, { hasText: toggleLabel }).first().click()
}

async function publicMode(page) {
    await clickToggle(page, 'Public link')
    try {
        await waitFor(page, () => {
            const root = document.querySelector('.qrcode-sidebar')
            const status = root?.innerText ?? ''
            const canvas = root?.querySelector('canvas')
            return /no public link|Could not load|only its owner can see/i.test(status) || Boolean(canvas && canvas.offsetParent !== null && !/Looking for public links/.test(status))
        })
    } catch (error) {
        const stuck = await page.evaluate(() => document.querySelector('.qrcode-sidebar')?.innerText.replace(/\s+/g, ' ').slice(0, 300))
        throw new Error(`${error.message.split(' waiting')[0]}; section text: ${stuck}`)
    }
    await page.waitForTimeout(400)
    return sectionState(page)
}

// Move the open sidebar to another file without a page load, the way a user would.
async function switchSidebar(page, fileName, fileId) {
    const route = await switchFileDetails(page, fileName, fileId, { timeout: 20000 })
    await selectSidebarTab(page, SHARING_TAB, section)
    await waitForSectionKey(page, fileId)
    await page.waitForTimeout(600)
    return route
}

// ---------------------------------------------------------------- save dialog helpers

function dialogFor(page, where) {
    return where === 'sidebar' ? page.locator('.qrcode-sidebar-overlay') : page.locator('.qrcode-modal-overlay')
}

async function openSave(page, where) {
    if (where === 'sidebar') {
        await page.locator(`${section} button`, { hasText: 'Save to Files' }).first().click()
    } else {
        await page.locator('button.qrcode-save').click()
    }
    await dialogFor(page, where).waitFor({ state: 'visible', timeout: 5000 })
}

async function setDestination(page, where, folder) {
    await dialogFor(page, where).locator('input[readonly], input[aria-label="Destination folder"]').first()
        .evaluate((input, value) => {
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
        }, folder)
}

async function fillSave(page, where, { name, format = 'png', folder }) {
    const dialog = dialogFor(page, where)
    await dialog.locator('input:not([readonly])').first().fill(name)
    await dialog.locator('select').first().selectOption(format)
    if (folder) {
        await setDestination(page, where, folder)
    }
}

async function clickSave(page, where) {
    await clearToasts(page)
    await dialogFor(page, where).locator('button', { hasText: /^\s*Save\s*$/ }).click()
    await page.waitForTimeout(2500)
}

async function cancelSave(page, where) {
    const dialog = dialogFor(page, where)
    if (await dialog.count()) {
        await dialog.locator('button', { hasText: /^\s*Cancel\s*$/ }).click()
    }
}

function pickerDialog(page) {
    return page.getByRole('dialog', { name: /Choose a folder/ })
}

async function pickerCancelCheck(page, where) {
    await openSave(page, where)
    await fillSave(page, where, { name: `kept-${where}`, format: 'svg' })
    await dialogFor(page, where).locator('button', { hasText: 'Choose' }).click()
    await pickerDialog(page).waitFor({ state: 'visible', timeout: 10000 })
    await pickerDialog(page).getByRole('button', { name: 'Close' }).first().click()
    await pickerDialog(page).waitFor({ state: 'hidden', timeout: 10000 })
    const dialog = dialogFor(page, where)
    const visible = await dialog.isVisible()
    const name = visible ? await dialog.locator('input:not([readonly])').first().inputValue() : null
    const format = visible ? await dialog.locator('select').first().inputValue() : null
    let usable = false
    if (visible) {
        await cancelSave(page, where)
        await openSave(page, where)
        usable = await dialogFor(page, where).isVisible()
        await cancelSave(page, where)
    }
    const left = await page.locator('.qrcode-sidebar-overlay, .qrcode-modal-overlay').count()
    return expect(visible && name === `kept-${where}` && format === 'svg' && usable && left === 0,
        `dialog visible ${visible}, name ${name}, format ${format}, reopens ${usable}, overlays left ${left}`)
}

async function pickerChooseCheck(page, where) {
    await openSave(page, where)
    await dialogFor(page, where).locator('button', { hasText: 'Choose' }).click()
    const picker = pickerDialog(page)
    await picker.waitFor({ state: 'visible', timeout: 10000 })
    await picker.getByText('Documents', { exact: true }).first().click()
    await page.waitForTimeout(1200)
    await picker.getByRole('button', { name: /^Choose/ }).last().click()
    await picker.waitFor({ state: 'hidden', timeout: 10000 })
    const destination = await dialogFor(page, where).locator('input[readonly], input[aria-label="Destination folder"]').first().inputValue()
    await cancelSave(page, where)
    return expect(destination === '/Documents', `destination ${destination}`)
}

async function saveChecks(page, where, prefix) {
    const name = `${prefix} R&D <1>`
    const path = `${SAVE_FOLDER}/${name}.png`
    await check(`${where}: save PNG into "${SAVE_FOLDER}" with name "${name}"`, async () => {
        await openSave(page, where)
        await fillSave(page, where, { name, folder: SAVE_FOLDER })
        await clickSave(page, where)
        const file = await davFile(page, 'GET', path)
        const closed = !(await dialogFor(page, where).count())
        return expect(file.status === 200 && file.head.includes('PNG') && closed, `GET ${file.status}, PNG header ${file.head.includes('PNG')}, dialog closed ${closed}`)
    })
    await check(`${where}: second save under the same name is refused, file unchanged, name shown literally`, async () => {
        const before = await davFile(page, 'HEAD', path)
        await openSave(page, where)
        await fillSave(page, where, { name, folder: SAVE_FOLDER })
        await clickSave(page, where)
        const after = await davFile(page, 'HEAD', path)
        const messages = await toasts(page)
        const literal = messages.some((text) => text.includes(`A file named ${name}.png already exists`))
        const open = await dialogFor(page, where).isVisible()
        await cancelSave(page, where)
        return expect(before.etag === after.etag && literal && open, `etag same ${before.etag === after.etag}, literal toast ${literal}, dialog stays ${open}, toasts ${JSON.stringify(messages).slice(0, 160)}`)
    })
    await check(`${where}: empty name saves nothing`, async () => {
        await openSave(page, where)
        await fillSave(page, where, { name: '   ', folder: SAVE_FOLDER })
        await clickSave(page, where)
        const open = await dialogFor(page, where).isVisible()
        const blank = await davFile(page, 'HEAD', `${SAVE_FOLDER}/.png`)
        await cancelSave(page, where)
        return expect(open && blank.status === 404, `dialog stays ${open}, "/.png" status ${blank.status}, toasts ${JSON.stringify(await toasts(page)).slice(0, 120)}`)
    })
    await check(`${where}: name with slashes is flattened, never a path`, async () => {
        await openSave(page, where)
        await fillSave(page, where, { name: `${prefix}../etc/x`, folder: SAVE_FOLDER })
        await clickSave(page, where)
        const flat = await davFile(page, 'HEAD', `${SAVE_FOLDER}/${prefix}..etcx.png`)
        const escaped = await davFile(page, 'HEAD', '/etc/x.png')
        await cancelSave(page, where)
        return expect(flat.status === 200 && escaped.status === 404, `flattened file ${flat.status}, /etc/x.png ${escaped.status}`)
    })
    await check(`${where}: SVG save writes an SVG document`, async () => {
        await openSave(page, where)
        await fillSave(page, where, { name: `${prefix} vector`, format: 'svg', folder: SAVE_FOLDER })
        await clickSave(page, where)
        const file = await davFile(page, 'GET', `${SAVE_FOLDER}/${prefix} vector.svg`)
        return expect(file.status === 200 && /<svg|<\?xml/.test(file.head), `GET ${file.status}, head ${JSON.stringify(file.head.slice(0, 30))}`)
    })
    await check(`${where}: closing the folder picker without a choice keeps the dialog usable`, () => pickerCancelCheck(page, where))
    await check(`${where}: choosing Documents in the picker fills the destination`, () => pickerChooseCheck(page, where))
    await check(`${where}: Escape closes the save dialog`, async () => {
        await openSave(page, where)
        await dialogFor(page, where).locator('input:not([readonly])').first().press('Escape')
        await page.waitForTimeout(400)
        const left = await page.locator('.qrcode-sidebar-overlay, .qrcode-modal-overlay').count()
        return expect(left === 0, `overlays left ${left}`)
    })
}

// ---------------------------------------------------------------- generator

const SAMPLES = {
    url: { url: 'https://example.com/ä?x=1&y=2#frag' },
    text: { text: 'Hello\nŽluťoučký kůň & <b>tag</b>' },
    email: { email: 'jana@example.test', subject: 'Hi & bye?', body: 'Line 1\nLine 2' },
    sms: { phone: '+420123456789', message: 'Ahoj, jak se máš?' },
    geo: { lat: '50.0755', lng: '-14.4378' },
    wifi: { ssid: 'Net;work:"x"', password: 'p\\a,s;s', encryption: 'WPA', hidden: true },
    vcard: { firstName: 'Jana', lastName: 'Nováková', org: 'Example; Org', phone: '+420987654321', email: 'jana@example.test', url: 'https://example.test' },
}

async function fillGenerator(page, typeId, values) {
    await page.locator('select.qrcode-input').first().selectOption(typeId)
    const type = CONTENT_TYPES.find((entry) => entry.id === typeId)
    const controls = page.locator('.qrcode-fields').locator('input, textarea, select')
    for (const [index, field] of type.fields.entries()) {
        const control = controls.nth(index)
        const value = values[field.key]
        if (field.type === 'checkbox') {
            await control.setChecked(Boolean(value))
        } else if (field.type === 'select') {
            await control.selectOption(value)
        } else {
            await control.fill(value ?? '')
        }
    }
    await page.waitForTimeout(700)
}

async function exportState(page) {
    return page.evaluate(() => [...document.querySelectorAll('.qrcode-actions button')]
        .map((button) => `${button.textContent.trim()}:${button.disabled ? 'off' : 'on'}`).join(', '))
}

async function generatorChecks(page) {
    await page.goto(`${base}/apps/qrcode/`)
    await page.locator('select.qrcode-input').first().waitFor({ timeout: 20000 })
    for (const type of CONTENT_TYPES) {
        await check(`generator: ${type.id} QR decodes to the expected payload`, async () => {
            await fillGenerator(page, type.id, SAMPLES[type.id])
            const expected = encodePayload(type.id, SAMPLES[type.id])
            const decoded = await decodeCanvas(page, '.qrcode-canvas', jsQR)
            return expect(decoded === expected, decoded === expected ? `${JSON.stringify(expected).slice(0, 70)}` : `expected ${JSON.stringify(expected)} got ${JSON.stringify(decoded)}`)
        })
    }
    await check('generator: high error correction, 1024 px, opaque colours still decode', async () => {
        await fillGenerator(page, 'url', SAMPLES.url)
        const output = page.locator('.qrcode-section', { hasText: 'Output' }).locator('select')
        await output.nth(0).selectOption('H')
        await output.nth(1).selectOption('1024')
        await page.locator('details.qrcode-section summary').click()
        await page.locator('details.qrcode-section input[type="checkbox"]').setChecked(false)
        await page.locator('input.qrcode-color').nth(0).fill('#1a237e')
        await page.waitForTimeout(800)
        const decoded = await decodeCanvas(page, '.qrcode-canvas', jsQR)
        const width = await page.locator('.qrcode-canvas').evaluate((canvas) => canvas.width)
        await page.locator('details.qrcode-section input[type="checkbox"]').setChecked(true)
        return expect(decoded === encodePayload('url', SAMPLES.url) && width >= 1024, `decoded ok ${decoded === encodePayload('url', SAMPLES.url)}, canvas width ${width}`)
    })
    await check('generator: empty content disables every export', async () => {
        await fillGenerator(page, 'url', { url: '' })
        const state = await exportState(page)
        return expect(!state.includes(':on'), state)
    })
    await check('generator: content too long disables export and shows the error; valid content re-enables', async () => {
        await fillGenerator(page, 'text', { text: 'x'.repeat(8000) })
        const tooLong = await exportState(page)
        const hint = await page.locator('.qrcode-hint').innerText().catch(() => '')
        await fillGenerator(page, 'url', SAMPLES.url)
        const back = await exportState(page)
        return expect(!tooLong.includes(':on') && /Could not generate/.test(hint) && !back.includes(':off'), `too long [${tooLong}] hint "${hint.slice(0, 60)}" recovered [${back}]`)
    })
    await check('generator: rapid edits end on the last input', async () => {
        await page.locator('select.qrcode-input').first().selectOption('text')
        const box = page.locator('.qrcode-fields textarea').first()
        for (const value of ['one', 'two', 'x'.repeat(5000), 'final value']) {
            await box.fill(value)
        }
        await page.waitForTimeout(1200)
        const decoded = await decodeCanvas(page, '.qrcode-canvas', jsQR)
        return expect(decoded === 'final value', `decoded ${JSON.stringify(decoded)}, export [${await exportState(page)}]`)
    })
    await fillGenerator(page, 'url', SAMPLES.url)
    await saveChecks(page, 'generator', `gen${RUN_TAG}`)
}

// ---------------------------------------------------------------- settings and API

async function settingsChecks(page) {
    await page.goto(`${base}/apps/qrcode/`)
    await check('presets API: GET returns presets, size and appearance', async () => {
        const response = await presetsApi(page, 'GET')
        return expect(response.status === 200 && Array.isArray(response.json?.presets), `status ${response.status}, keys ${Object.keys(response.json ?? {})}`)
    })
    await check('presets API: valid PUT is stored and read back', async () => {
        const body = { presets: [{ name: 'Red', foreground: '#ff0000', background: '#ffffff' }, { name: 'Black', foreground: '#000000', background: '#ffffff' }], defaultPreset: 0, size: 256, appearance: { transparent: false, errorLevel: 'Q' } }
        const put = await presetsApi(page, 'PUT', body)
        const get = await presetsApi(page, 'GET')
        return expect(put.status === 200 && get.json?.presets?.[0]?.name === 'Red' && get.json?.defaultPreset === 0 && get.json?.size === 256,
            `PUT ${put.status}, GET ${JSON.stringify(get.json).slice(0, 160)}`)
    })
    const twoPresets = [{ name: 'Red', foreground: '#ff0000', background: '#ffffff' }, { name: 'Black', foreground: '#000000', background: '#ffffff' }]
    for (const [caseLabel, size] of [['size 99999', 99999], ['size -1', -1], ['size "abc"', 'abc']]) {
        await check(`presets API: ${caseLabel} is clamped into range or rejected, never stored raw`, async () => {
            const put = await presetsApi(page, 'PUT', { presets: twoPresets, defaultPreset: 0, size })
            const get = await presetsApi(page, 'GET')
            const stored = get.json?.size
            const sane = Number.isInteger(stored) && stored >= 64 && stored <= 4096
            return expect((put.status === 200 || put.status === 400) && sane, `PUT ${put.status}, stored size ${stored}`)
        })
    }
    await check('presets API: unknown error level falls back to a valid one', async () => {
        const put = await presetsApi(page, 'PUT', { presets: twoPresets, defaultPreset: 0, appearance: { transparent: true, errorLevel: 'Z' } })
        const level = (await presetsApi(page, 'GET')).json?.appearance?.errorLevel
        return expect(['L', 'M', 'Q', 'H'].includes(level), `PUT ${put.status}, stored errorLevel ${level}`)
    })
    const bad = [
        ['invalid colour', { presets: [{ name: 'Bad', foreground: '#zzzzzz', background: '#ffffff' }] }],
        ['colour as script', { presets: [{ name: 'Bad', foreground: 'red;background:url(x)', background: '#ffffff' }] }],
        ['presets not a list', { presets: 'oops' }],
        ['preset without name', { presets: [{ foreground: '#ff0000', background: '#ffffff' }] }],
        ['1000 presets', { presets: Array.from({ length: 1000 }, (_, i) => ({ name: `P${i}`, foreground: '#ff0000', background: '#ffffff' })) }],
        ['very long name', { presets: [{ name: 'N'.repeat(5000), foreground: '#ff0000', background: '#ffffff' }] }],
    ]
    for (const [caseLabel, body] of bad) {
        await check(`presets API: ${caseLabel} is rejected (4xx) and stored data is unchanged`, async () => {
            const before = await presetsApi(page, 'GET')
            const put = await presetsApi(page, 'PUT', body)
            const after = await presetsApi(page, 'GET')
            const unchanged = JSON.stringify(before.json) === JSON.stringify(after.json)
            return expect(put.status === 400 && unchanged, `PUT ${put.status} ${JSON.stringify(put.json).slice(0, 100)}, unchanged ${unchanged}`)
        })
    }
    await check('presets API: defaultPreset beyond the list is clamped', async () => {
        const put = await presetsApi(page, 'PUT', { presets: [{ name: 'Red', foreground: '#ff0000', background: '#ffffff' }, { name: 'Black', foreground: '#000000', background: '#ffffff' }], defaultPreset: 99 })
        return expect(put.status === 200 && put.json?.defaultPreset >= 0 && put.json?.defaultPreset <= 1, `PUT ${put.status}, defaultPreset ${put.json?.defaultPreset}`)
    })
    await check('presets API: PUT with only size keeps the presets', async () => {
        const before = await presetsApi(page, 'GET')
        const put = await presetsApi(page, 'PUT', { size: 512 })
        const after = await presetsApi(page, 'GET')
        const kept = JSON.stringify(before.json?.presets) === JSON.stringify(after.json?.presets)
        return expect(kept, `PUT ${put.status}, presets before ${before.json?.presets?.length} after ${after.json?.presets?.length}: ${JSON.stringify(after.json?.presets).slice(0, 100)}`)
    })
    const baseline = { presets: [{ name: 'A', foreground: '#112233', background: '#ffffff' }, { name: 'B', foreground: '#445566', background: '#ffffff' }], defaultPreset: 1, size: 1024, appearance: { transparent: false, errorLevel: 'H' } }
    const partial = [
        ['size only', { size: 256 }, 200, (s) => s.presets.length === 2 && s.size === 256 && s.defaultPreset === 1 && s.appearance.errorLevel === 'H'],
        ['appearance only', { appearance: { transparent: true } }, 200, (s) => s.presets.length === 2 && s.size === 1024 && s.appearance.transparent === true],
        ['defaultPreset only', { defaultPreset: 0 }, 200, (s) => s.presets.length === 2 && s.defaultPreset === 0 && s.size === 1024],
        ['empty body', {}, 200, (s) => s.presets.length === 2 && s.size === 1024 && s.defaultPreset === 1],
        ['size "abc"', { size: 'abc' }, 400, (s) => s.size === 1024],
        ['size true', { size: true }, 400, (s) => s.size === 1024],
        ['size 12.5', { size: 12.5 }, 400, (s) => s.size === 1024],
        ['defaultPreset "x"', { defaultPreset: 'x' }, 400, (s) => s.defaultPreset === 1],
        ['appearance "oops"', { appearance: 'oops' }, 400, (s) => s.appearance.errorLevel === 'H'],
        ['appearance [1]', { appearance: [1] }, 400, (s) => s.appearance.errorLevel === 'H'],
        ['presets "oops"', { presets: 'oops' }, 400, (s) => s.presets.length === 2],
        ['presets {} object', { presets: { name: 'X' } }, 400, (s) => s.presets.length === 2],
        ['valid presets with bad size', { presets: [{ name: 'C', foreground: '#000000', background: '#ffffff' }], size: 'abc' }, 400, (s) => s.presets.length === 2 && s.presets[0].name === 'A'],
        ['bad preset with valid size', { presets: [{ name: 'C', foreground: 'nope', background: '#ffffff' }], size: 128 }, 400, (s) => s.presets[0].name === 'A' && s.size === 1024],
        ['null fields', { presets: null, size: null, appearance: null, defaultPreset: null }, 200, (s) => s.presets.length === 2 && s.size === 1024],
    ]
    for (const [caseLabel, body, status, storedOk] of partial) {
        await check(`presets API matrix: ${caseLabel} answers ${status} and stores the right thing`, async () => {
            const reset = await presetsApi(page, 'PUT', baseline)
            const put = await presetsApi(page, 'PUT', body)
            const stored = (await presetsApi(page, 'GET')).json
            return expect(reset.status === 200 && put.status === status && storedOk(stored),
                `PUT ${put.status} ${put.status >= 400 ? JSON.stringify(put.json) : ''}, stored presets ${stored?.presets?.map((p) => p.name)} default ${stored?.defaultPreset} size ${stored?.size} appearance ${JSON.stringify(stored?.appearance)}`)
        })
    }
    await check('presets API: HTML in a preset name renders as text, never as markup', async () => {
        const name = '<img src=x onerror="window.__xss=1">Evil'
        const put = await presetsApi(page, 'PUT', { presets: [{ name, foreground: '#ff0000', background: '#ffffff' }, { name: 'Black', foreground: '#000000', background: '#ffffff' }], defaultPreset: 1 })
        const pages = {}
        for (const url of [`${base}/apps/qrcode/`, `${base}/settings/user/qrcode`, `${base}/apps/files/files/${instance.ids.alpha}?dir=/&opendetails=true`]) {
            await page.goto(url)
            await page.waitForTimeout(3500)
            pages[url.split('/').slice(3, 5).join('/')] = await page.evaluate(() => ({ injected: document.querySelectorAll('img[src="x"]').length, flag: window.__xss ?? 0, text: document.body.innerText.includes('<img src=x') }))
        }
        const clean = Object.values(pages).every((entry) => entry.injected === 0 && entry.flag === 0)
        return expect(put.status === 200 ? clean : put.status === 400, `PUT ${put.status}, ${JSON.stringify(pages)}`)
    })
    await check('settings page: shows the stored presets and saves without error', async () => {
        await presetsApi(page, 'PUT', { presets: [{ name: 'Red', foreground: '#ff0000', background: '#ffffff' }, { name: 'Black', foreground: '#000000', background: '#ffffff' }], defaultPreset: 0, size: 512, appearance: { transparent: true, errorLevel: 'M' } })
        await page.goto(`${base}/settings/user/qrcode`)
        await page.waitForTimeout(3000)
        const names = await page.evaluate(() => [...document.querySelectorAll('input')].map((input) => input.value).filter((value) => value === 'Red' || value === 'Black'))
        const saveResponse = page.waitForResponse((response) => response.url().includes('/apps/qrcode/presets') && response.request().method() === 'PUT', { timeout: 10000 })
        await page.locator('button', { hasText: /^\s*Save\s*$/ }).first().click()
        const response = await saveResponse
        return expect(names.includes('Red') && names.includes('Black') && response.status() === 200, `preset names ${names}, save ${response.status()}`)
    })
    await check('generator: starts from the default preset colours (Red)', async () => {
        await page.goto(`${base}/apps/qrcode/`)
        await page.locator('select.qrcode-input').first().waitFor()
        const dark = await page.locator('input.qrcode-color').nth(0).inputValue()
        return expect(dark.toLowerCase() === '#ff0000', `foreground ${dark}`)
    })
}

// ---------------------------------------------------------------- sidebar

async function sidebarChecks(page) {
    const { ids, links } = instance
    await check('sidebar: internal link QR for alpha.txt', async () => {
        await openSidebar(page, ids.alpha)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(decoded?.endsWith(`/f/${ids.alpha}`), `decoded ${decoded}`)
    })
    await check('sidebar: public link QR for alpha.txt', async () => {
        const state = await publicMode(page)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(decoded === links.alpha && state.chooser === null, `decoded ${maskShareLinks(decoded)}, chooser ${JSON.stringify(state.chooser)}`)
    })
    await check('sidebar: switching to beta.txt (no link) gives one section, internal mode, beta link', async () => {
        const how = await switchSidebar(page, 'beta.txt', ids.beta)
        const state = await sectionState(page)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(state.count === 1 && decoded?.endsWith(`/f/${ids.beta}`), `via ${how}, sections ${state.count}, key ${state.key}, decoded ${decoded}`)
    })
    await check('sidebar: beta.txt public mode hides QR and export, shows the no-link hint', async () => {
        const state = await publicMode(page)
        return expect(!state.canvasVisible && !state.exportVisible && state.status.some((line) => /no public link/.test(line)), JSON.stringify(state.status))
    })
    await check('sidebar: switching to gamma.txt offers both links with the label, each decodes', async () => {
        const how = await switchSidebar(page, 'gamma.txt', ids.gamma)
        const state = await publicMode(page)
        const first = await decodeCanvas(page, `${section} canvas`, jsQR)
        await page.locator(`${section} select`).selectOption({ index: 1 })
        await page.waitForTimeout(700)
        const second = await decodeCanvas(page, `${section} canvas`, jsQR)
        const got = new Set([first, second])
        return expect(state.chooser?.length === 2 && state.chooser.includes('Poster') && got.has(links.gammaOne) && got.has(links.gammaTwo),
            `via ${how}, chooser ${JSON.stringify(state.chooser)}, decoded ${maskShareLinks(first)} / ${maskShareLinks(second)}`)
    })
    await check('sidebar: back to alpha.txt shows alpha again (one section)', async () => {
        const how = await switchSidebar(page, 'alpha.txt', ids.alpha)
        const state = await sectionState(page)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(state.count === 1 && decoded?.endsWith(`/f/${ids.alpha}`), `via ${how}, sections ${state.count}, decoded ${decoded}`)
    })
    await check('sidebar: share-created event refreshes the public list; share-deleted removes it', async () => {
        await publicMode(page)
        const created = await ocs(page, 'POST', 'apps/files_sharing/api/v1/shares', { path: '/alpha.txt', shareType: '3' })
        const emitted = await page.evaluate(() => {
            const bus = window._nc_event_bus
            if (!bus?.emit) {
                return false
            }
            bus.emit('files_sharing:share:created', { share: {} })
            return true
        })
        await page.waitForTimeout(2500)
        const afterCreate = await sectionState(page)
        await ocs(page, 'DELETE', `apps/files_sharing/api/v1/shares/${created.json?.ocs?.data?.id}`)
        await page.evaluate(() => window._nc_event_bus?.emit('files_sharing:share:deleted', { share: {} }))
        await page.waitForTimeout(2500)
        const afterDelete = await sectionState(page)
        return expect(emitted && afterCreate.chooser?.length === 2 && afterDelete.chooser === null && afterDelete.canvasVisible,
            `bus ${emitted}, after create chooser ${JSON.stringify(afterCreate.chooser)}, after delete chooser ${JSON.stringify(afterDelete.chooser)}`)
    })
    await check('sidebar: Documents folder gets an internal QR; public mode shows the hint', async () => {
        await openSidebar(page, ids.documents)
        const internal = await decodeCanvas(page, `${section} canvas`, jsQR)
        const state = await publicMode(page)
        return expect(internal?.endsWith(`/f/${ids.documents}`) && !state.canvasVisible && state.status.length > 0, `internal ${internal}, status ${JSON.stringify(state.status)}`)
    })
    await check('sidebar: QR section present on 6 consecutive page loads (script order)', async () => {
        const seen = []
        for (let i = 0; i < 6; i++) {
            await openFileDetails(page, base, ids.alpha)
            // A load without the section counts as 0 in the detail instead of ending the check at the first miss.
            await selectSidebarTab(page, SHARING_TAB, section).catch(() => {})
            seen.push(await page.locator(section).count())
        }
        return expect(seen.every((count) => count === 1), `sections per load ${seen}`)
    })
    await check('sidebar: renaming the open file updates the section key (or fails safe)', async () => {
        await openSidebar(page, ids.beta)
        const davRoot = `${base}/remote.php/dav/files/admin`
        const moved = await dav(page, 'MOVE', '/beta.txt', { headers: { Destination: `${davRoot}/beta-renamed.txt` } })
        await openFileDetails(page, base, ids.beta)
        await selectSidebarTab(page, SHARING_TAB, section).catch(() => {})
        await page.waitForTimeout(1500)
        const state = await sectionState(page)
        await dav(page, 'MOVE', '/beta-renamed.txt', { headers: { Destination: `${davRoot}/beta.txt` } })
        return expect(moved.status === 201 && state.key === `${ids.beta}:/beta-renamed.txt`, `MOVE ${moved.status}, key after reopen ${state.key}`)
    })
    await openSidebar(page, ids.alpha)
    await saveChecks(page, 'sidebar', `side${RUN_TAG}`)
}

// ---------------------------------------------------------------- other user, language

async function bobChecks(openProfile) {
    const context = await openProfile('bob')
    const page = await login(context, 'bob')
    const { ids, links } = instance
    await check('bob: sidebar of a file shared with him shows its internal QR', async () => {
        await openSidebar(page, ids.bobShared)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(decoded?.endsWith(`/f/${ids.bobShared}`), `decoded ${decoded}`)
    })
    // Nextcloud 30 and 31 hand a recipient the owner's link; 34 and 35 withhold its address.
    await check('bob: public mode on a received file shows the owner link, or says it is hidden', async () => {
        const listed = await ocs(page, 'GET', 'apps/files_sharing/api/v1/shares', { path: '/shared.txt', reshares: 'true' })
        const hidden = listed.json.ocs.data.filter((share) => Number(share.share_type) === 3).every((share) => !share.url)
        const state = await publicMode(page)
        const decoded = state.canvasVisible ? await decodeCanvas(page, `${section} canvas`, jsQR) : null
        const said = state.status.some((line) => /only its owner can see/.test(line))
        const ok = hidden ? (!state.canvasVisible && !state.exportVisible && said) : decoded === links.shared
        return expect(ok, `server hides address ${hidden}, canvas ${state.canvasVisible}, decoded ${maskShareLinks(decoded)}, status ${JSON.stringify(state.status)}`)
    })
    await check('bob: presets are his own (not the admin Red preset)', async () => {
        await page.goto(`${base}/apps/qrcode/`)
        const response = await presetsApi(page, 'GET')
        const names = (response.json?.presets ?? []).map((preset) => preset.name)
        return expect(response.status === 200 && !names.includes('Red'), `names ${names}`)
    })
    await check('bob: generator renders and decodes', async () => {
        await page.locator('select.qrcode-input').first().waitFor()
        await fillGenerator(page, 'url', SAMPLES.url)
        const decoded = await decodeCanvas(page, '.qrcode-canvas', jsQR)
        return expect(decoded === encodePayload('url', SAMPLES.url), `decoded ${decoded}`)
    })
    await context.close()
    const anonymous = await request.newContext()
    try {
        await check('anonymous: presets API is not readable without login', async () => {
            const response = await anonymous.get(`${base}/index.php/apps/qrcode/presets`, { maxRedirects: 0, failOnStatusCode: false })
            const body = await response.text()
            return expect(response.status() !== 200 || !body.includes('presets'), `status ${response.status()}`)
        })
    } finally {
        await anonymous.dispose()
    }
}

async function languageCheck(page) {
    await check('l10n: German user sees German app strings (catalog shipped)', async () => {
        await ocs(page, 'PUT', 'cloud/users/admin', { key: 'language', value: 'de' })
        await page.goto(`${base}/apps/qrcode/`)
        await page.locator('select.qrcode-input').first().waitFor()
        const wanted = deCatalog['Save to Files…']
        const text = await page.locator('button.qrcode-save').innerText()
        await ocs(page, 'PUT', 'cloud/users/admin', { key: 'language', value: 'en' })
        return expect(wanted && text.trim() === wanted, `button "${text.trim()}", catalog "${wanted}"`)
    })
}

// ---------------------------------------------------------------- unified sharing

// One Unified Sharing call; OCS reports a failure in ocs.meta, and a refused step's hint comes back as ocs.data.
async function unifiedCall(page, method, path, params) {
    const response = await ocs(page, method, `${UNIFIED_API}${path}`, params)
    const envelope = response.json?.ocs
    const status = envelope?.meta?.statuscode
    if (status !== 200 && status !== 201) {
        const hint = typeof envelope?.data === 'string' ? `: ${envelope.data}` : ''
        throw new Error(`${method} ${path} failed: HTTP ${response.status}, OCS ${status ?? 'none'} ${envelope?.meta?.message ?? ''}${hint}`)
    }
    return envelope.data
}

// The class names this file hardcodes, checked against the capabilities the way
// expectUnifiedSharingRegistered does in Nextcloud 35's e2e helper.
async function unifiedRegistrationGaps(page) {
    const sharing = (await ocs(page, 'GET', 'cloud/capabilities')).json?.ocs?.data?.capabilities?.sharing
    const missing = []
    if (!sharing?.api_versions?.length) {
        missing.push('sharing.api_versions')
    }
    if (!sharing?.source_types?.some((type) => type.class === NODE_SOURCE_TYPE)) {
        missing.push(NODE_SOURCE_TYPE)
    }
    if (!sharing?.permission_presets?.some((type) => type.class === VIEW_PRESET)) {
        missing.push(VIEW_PRESET)
    }
    return missing
}

// The steps of createUnifiedShare in Nextcloud 35's e2e helper, with one public-link recipient.
// The recipient value is an id the client picks (32 to 255 characters); the server generates the link token.
async function createUnifiedLink(page, fileId) {
    const draft = await unifiedCall(page, 'POST', '/share')
    const sharePath = `/share/${encodeURIComponent(draft.id)}`
    const recipientValue = randomUUID()
    await unifiedCall(page, 'POST', `${sharePath}/source`, { class: NODE_SOURCE_TYPE, value: String(fileId) })
    await unifiedCall(page, 'POST', `${sharePath}/recipient`, { class: TOKEN_RECIPIENT_TYPE, value: recipientValue })
    await unifiedCall(page, 'PUT', `${sharePath}/permission/preset`, { permissionPresetClass: VIEW_PRESET })
    const activated = await unifiedCall(page, 'PUT', `${sharePath}/state`, { state: 'active' })
    return { shareId: String(draft.id), recipientValue, state: activated?.state }
}

async function unifiedLinkOf(page, fileId, { shareId, recipientValue }) {
    const listed = await unifiedCall(page, 'GET', '/shares', {
        filterSourceTypeClass: NODE_SOURCE_TYPE, filterSourceTypeValue: String(fileId), filterState: 'active', limit: '100',
    })
    const share = listed?.find((entry) => String(entry.id) === shareId)
    const recipient = share?.recipients?.find((entry) => entry.class === TOKEN_RECIPIENT_TYPE && entry.value === recipientValue)
    return { listedShares: listed?.length ?? 0, shareListed: Boolean(share), url: recipient?.secret?.url ?? null }
}

async function unifiedChecks(page) {
    const { ids, links } = instance
    await check('unified: capability advertised', async () => {
        await page.goto(`${base}/apps/files/`)
        const caps = await page.evaluate(() => window.OC?.getCapabilities?.()?.sharing?.source_types?.map((type) => type.class) ?? null)
        return expect(Array.isArray(caps) && caps.length > 0, JSON.stringify(caps))
    })
    await page.goto(`${base}/apps/files/`)
    let newLink = null
    await check('unified: create a public link for beta.txt through the Unified Sharing API', async () => {
        const missing = await unifiedRegistrationGaps(page)
        if (missing.length) {
            return expect(false, `Unified Sharing is not usable, missing: ${missing.join(', ')}`)
        }
        const created = await createUnifiedLink(page, ids.beta)
        const readBack = await unifiedLinkOf(page, ids.beta, created)
        newLink = readBack.url
        return expect(created.state === 'active' && Boolean(newLink),
            `share state ${created.state}, active shares listed ${readBack.listedShares}, new share listed ${readBack.shareListed}, link ${maskShareLinks(newLink)}`)
    })
    await check('unified: beta.txt public QR decodes to the link made through the Unified Sharing API', async () => {
        await openSidebar(page, ids.beta)
        const state = await publicMode(page)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(Boolean(newLink) && decoded === newLink && state.chooser === null, `decoded ${maskShareLinks(decoded)}, expected ${maskShareLinks(newLink)}, chooser ${JSON.stringify(state.chooser)}`)
    })
    await check('unified: alpha.txt old-style link still shows, no duplicate', async () => {
        await openSidebar(page, ids.alpha)
        const state = await publicMode(page)
        const decoded = await decodeCanvas(page, `${section} canvas`, jsQR)
        return expect(decoded === links.alpha && state.chooser === null, `decoded ${maskShareLinks(decoded)}, chooser ${JSON.stringify(state.chooser)}`)
    })
    await check('unified: gamma.txt keeps both old-style links', async () => {
        await openSidebar(page, ids.gamma)
        const state = await publicMode(page)
        return expect(state.chooser?.length === 2, `chooser ${JSON.stringify(state.chooser)}`)
    })
    await check('unified: Documents without a link shows the Share-button hint', async () => {
        await openSidebar(page, ids.documents)
        const state = await publicMode(page)
        return expect(state.status.some((line) => /Share button above and choose/.test(line)), JSON.stringify(state.status))
    })
}

async function disabledCheck(page) {
    await openFileDetails(page, base, instance.ids.alpha)
    await page.waitForTimeout(5000)
    const sections = await page.locator(section).count()
    const tabText = await page.locator('[role="tabpanel"]').first().innerText().catch(() => '')
    record('app disabled: Files sidebar loads without the QR section', sections === 0 && tabText.length > 0, `sections ${sections}, sharing panel text ${tabText.length} chars`)
}

// ---------------------------------------------------------------- main

const contexts = []
async function openProfile(name) {
    const context = await launchProfile(chromium, {
        executablePath: CHROME,
        runDir: join(runDir, 'browser', label),
        name,
        headless: true,
        viewport: { width: 1400, height: 950 },
    })
    contexts.push(context)
    return context
}

try {
    const page = await login(await openProfile('admin'), 'admin')
    record('login as admin', true, `Nextcloud ${version} at ${base}, mode ${mode}`)
    if (mode === 'full') {
        await generatorChecks(page)
        await settingsChecks(page)
        await sidebarChecks(page)
        await languageCheck(page)
        await bobChecks(openProfile)
        record('no request to the Unified Sharing API with the mode off', unifiedRequests === 0, `requests ${unifiedRequests}`)
    } else if (mode === 'unified') {
        await unifiedChecks(page)
        // No request-count check here: Nextcloud's own sharing panel sends the same Unified Sharing request for the open file.
        // The beta.txt decode check above is the guard that the app uses the Unified Sharing API.
    } else if (mode === 'disabled') {
        await disabledCheck(page)
    } else {
        record(`unknown mode ${JSON.stringify(mode)}`, false, 'QRCODE_LIVE_MODE must be full, unified or disabled')
    }
    const errors = appErrors()
    const probes = expectedErrors().filter((entry) => entry.endsWith(LISTENER_PROBE)).length
    record('no app errors in console or page', errors.length === 0 && probes === pageErrorLists.length,
        `listener probes seen ${probes} of ${pageErrorLists.length} pages; ${errors.slice(0, 5).join(' | ')}`)
    const coreErrors = expectedErrors().filter((entry) => !entry.endsWith(LISTENER_PROBE))
    record('Nextcloud core picker rejections (not app code)', null, `${coreErrors.length}: ${[...new Set(coreErrors)].join(' | ')}`)
} catch (error) {
    record('run ended early', false, String(error?.message ?? error).split('\n')[0].slice(0, 300))
} finally {
    for (const context of contexts) {
        await context.close().catch(() => {})
    }
    process.exitCode = finish().failed ? 1 : 0
}
