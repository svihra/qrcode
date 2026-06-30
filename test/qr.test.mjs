import assert from 'node:assert/strict'

import { encodePayload, qrOptions, TRANSPARENT } from '../src/qr.js'

// options
assert.equal(qrOptions({ transparent: true }).color.light, TRANSPARENT)
assert.equal(qrOptions({ transparent: false, light: '#ffffff' }).color.light, '#ffffff')
assert.equal(qrOptions({ dark: '#D88E11' }).color.dark, '#D88E11')
assert.equal(qrOptions({ errorLevel: 'H' }).errorCorrectionLevel, 'H')
assert.equal(qrOptions({ errorLevel: 'bogus' }).errorCorrectionLevel, 'M')

// per-type payloads
assert.equal(encodePayload('url', { url: '  https://example.com  ' }), 'https://example.com')
assert.equal(encodePayload('text', { text: '  keep  spaces ' }), '  keep  spaces ')
assert.equal(encodePayload('email', { email: 'a@b.com', subject: 'Hi there', body: 'x&y' }),
    'mailto:a@b.com?subject=Hi%20there&body=x%26y')
assert.equal(encodePayload('email', { email: 'a@b.com' }), 'mailto:a@b.com')
assert.equal(encodePayload('sms', { phone: '+420600', message: 'yo' }), 'SMSTO:+420600:yo')
assert.equal(encodePayload('geo', { lat: '50.08', lng: '14.43' }), 'geo:50.08,14.43')
assert.equal(encodePayload('wifi', { ssid: 'My;Net', password: 'p:ss', encryption: 'WPA' }),
    'WIFI:T:WPA;S:My\\;Net;P:p\\:ss;;')
assert.equal(encodePayload('wifi', { ssid: 'Net', encryption: 'WPA', hidden: true }),
    'WIFI:T:WPA;S:Net;P:;H:true;;')
assert.equal(encodePayload('vcard', { firstName: 'Alice', lastName: 'Doe', org: 'CVUT', phone: '123', email: 'a@b.com' }),
    'BEGIN:VCARD\nVERSION:3.0\nN:Doe;Alice\nFN:Alice Doe\nORG:CVUT\nTEL:123\nEMAIL:a@b.com\nEND:VCARD')

// vCard fields are escaped: a newline or ; / , cannot inject properties or break structure.
assert.equal(
    encodePayload('vcard', { firstName: 'A', lastName: 'Doe\nEND:VCARD\nBEGIN:VCARD', org: 'x;y,z' }),
    'BEGIN:VCARD\nVERSION:3.0\nN:Doe\\nEND:VCARD\\nBEGIN:VCARD;A\nFN:A Doe\\nEND:VCARD\\nBEGIN:VCARD\nORG:x\\;y\\,z\nEND:VCARD',
)

// empty / incomplete inputs yield empty payload (no QR rendered)
assert.equal(encodePayload('url', {}), '')
assert.equal(encodePayload('geo', { lat: '50' }), '')
assert.equal(encodePayload('wifi', { password: 'x' }), '')
assert.equal(encodePayload('vcard', {}), '')

console.log('qr.js self-check OK')
