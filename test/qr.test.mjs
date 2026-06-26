import assert from 'node:assert/strict'

import { encodePayload, qrOptions, TRANSPARENT } from '../src/qr.js'

assert.equal(encodePayload('url', { content: '  https://example.com  ' }), 'https://example.com')
assert.equal(encodePayload('text', { content: '  keep  spaces ' }), '  keep  spaces ')

assert.equal(qrOptions({ transparent: true }).color.light, TRANSPARENT)
assert.equal(qrOptions({ transparent: false, light: '#ffffff' }).color.light, '#ffffff')
assert.equal(qrOptions({ dark: '#D88E11' }).color.dark, '#D88E11')
assert.equal(qrOptions({ errorLevel: 'H' }).errorCorrectionLevel, 'H')
assert.equal(qrOptions({ errorLevel: 'bogus' }).errorCorrectionLevel, 'M')

console.log('qr.js self-check OK')
