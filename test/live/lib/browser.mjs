// Playwright helpers for pages with a strict Content Security Policy.
// No third-party imports: callers pass the Playwright page or context and the jsQR function.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const DETAIL_LIMIT = 300

function statusWord(ok) {
    if (ok === true) {
        return 'PASS'
    }
    return ok === false ? 'FAIL' : 'INFO'
}

function describeValue(value) {
    return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

// One line per check, `PASS|FAIL|INFO [label] name :: detail`; ok null records INFO, any ok but true, false or null a FAIL.
// finish() writes <resultsDir>/results-<label>.json and prints `SUMMARY <label>: P passed, F failed of T`.
export function createRecorder(label, resultsDir, { log = console.log } = {}) {
    const results = []

    function record(name, ok, detail = '') {
        if (ok !== true && ok !== false && ok !== null) {
            const malformed = `ok must be true, false or null, got ${describeValue(ok)}`
            record(name, false, detail ? `${malformed}; ${detail}` : malformed)
            return
        }
        results.push({ name, ok, detail })
        log(`${statusWord(ok)} [${label}] ${name}${detail ? ` :: ${detail}` : ''}`)
    }

    // The body returns true, false or { ok, detail }; any other result is a FAIL, never a PASS.
    async function check(name, body) {
        try {
            const outcome = await body()
            if (outcome === true || outcome === false) {
                record(name, outcome)
            } else if (outcome && typeof outcome === 'object' && 'ok' in outcome) {
                record(name, outcome.ok, outcome.detail)
            } else {
                record(name, false, `unsupported check result: ${outcome === null ? 'null' : typeof outcome}`)
            }
        } catch (error) {
            record(name, false, String(error?.message ?? error).split('\n')[0].slice(0, DETAIL_LIMIT))
        }
    }

    function expect(condition, detail) {
        return { ok: Boolean(condition), detail }
    }

    function finish() {
        const passed = results.filter((result) => result.ok === true).length
        const failed = results.filter((result) => result.ok === false).length
        const total = results.length
        mkdirSync(resultsDir, { recursive: true })
        const report = { label, passed, failed, total, results }
        writeFileSync(join(resultsDir, `results-${label}.json`), `${JSON.stringify(report, null, 4)}\n`)
        log(`SUMMARY ${label}: ${passed} passed, ${failed} failed of ${total}`)
        return { passed, failed, total }
    }

    return { record, check, expect, finish }
}

const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

// One persistent profile per user under <runDir>/profiles/<name>, never Playwright's temporary one.
// The --playwright-run flag puts the absolute run dir on the browser's command line, so run.sh can
// find and end the browsers of one label. Give executablePath, or channel 'chrome' for the installed Chrome.
export async function launchProfile(chromium, { runDir, name, headless = true, args = [], ...options }) {
    if (typeof name !== 'string' || !PROFILE_NAME.test(name)) {
        throw new Error(`profile name must match ${PROFILE_NAME}: ${JSON.stringify(name)}`)
    }
    const absoluteRunDir = resolve(runDir)
    return chromium.launchPersistentContext(join(absoluteRunDir, 'profiles', name), {
        headless,
        args: [`--playwright-run=${absoluteRunDir}`, ...args],
        ...options,
    })
}

// Runs one call with the time left as its argument, and rejects at the deadline even if the call never settles.
export async function beforeDeadline(deadline, action) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
        throw new Error('deadline passed')
    }
    let timer
    const expiry = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${remaining} ms`)), remaining)
    })
    try {
        return await Promise.race([action(remaining), expiry])
    } finally {
        clearTimeout(timer)
    }
}

export const POLL_INTERVAL = 250

// Polls page.evaluate. page.waitForFunction compiles its predicate with eval, which a CSP without
// unsafe-eval (Nextcloud's) refuses. Throws within timeout, also when an evaluation never settles.
export async function waitFor(page, predicate, arg, timeout = 15000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
        const value = await beforeDeadline(deadline, () => page.evaluate(predicate, arg)).catch(() => false)
        if (value) {
            return value
        }
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
            break
        }
        await page.waitForTimeout(Math.min(POLL_INTERVAL, remaining))
    }
    throw new Error(`timed out after ${timeout} ms waiting for ${predicate.toString().slice(0, 80)}`)
}

// Composites the canvas on white (a transparent background defeats the decoder) and decodes in node.
export async function decodeCanvas(page, selector, jsQR) {
    const size = 420
    const image = await page.evaluate(({ canvasSelector, side }) => {
        const canvas = document.querySelector(canvasSelector)
        if (!canvas || !canvas.width) {
            return null
        }
        const composite = document.createElement('canvas')
        composite.width = side
        composite.height = side
        const drawing = composite.getContext('2d')
        drawing.fillStyle = '#fff'
        drawing.fillRect(0, 0, side, side)
        drawing.imageSmoothingEnabled = false
        drawing.drawImage(canvas, 20, 20, side - 40, side - 40)
        return Array.from(drawing.getImageData(0, 0, side, side).data)
    }, { canvasSelector: selector, side: size })
    if (!image) {
        return null
    }
    const result = jsQR(Uint8ClampedArray.from(image), size, size)
    return result ? result.data : null
}

// Sorts page errors and console errors into errors the run expects and errors it does not.
export function capturePageErrors(page, expectedPatterns = []) {
    const appErrors = []
    const expectedErrors = []

    function sort(entry, message) {
        if (expectedPatterns.some((pattern) => pattern.test(message))) {
            expectedErrors.push(entry)
        } else {
            appErrors.push(entry)
        }
    }

    page.on('pageerror', (error) => {
        sort(`pageerror ${page.url()} ${error.message}`, error.message)
    })
    page.on('console', (message) => {
        if (message.type() === 'error') {
            sort(`console ${message.text().slice(0, 200)}`, message.text())
        }
    })
    return { appErrors, expectedErrors }
}

// Runs fetch inside the page, so the page's cookies and same-origin rules apply. Pass body as a string.
export async function pageFetch(page, url, { method = 'GET', headers = {}, body } = {}) {
    return page.evaluate(async ({ target, init }) => {
        const response = await fetch(target, init)
        const text = await response.text()
        let json = null
        try {
            json = JSON.parse(text)
        } catch {
            json = null
        }
        return { status: response.status, etag: response.headers.get('etag'), text, json }
    }, { target: url, init: { method, headers, body } })
}
