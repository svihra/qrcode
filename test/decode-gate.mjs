import { writeFileSync } from 'node:fs'

import QRCode from 'qrcode'

import { encodePayload, qrOptions } from '../src/qr.js'

const cases = [
    ['url', { url: 'https://capads.fjfi.cvut.cz/assets/posters/2026/iworid/broulim_colorpix3-testing.pdf' }, { ec: 'M', transparent: true, dark: '#000000' }],
    ['wifi', { ssid: 'CVUT-Net', password: 'secret;1', encryption: 'WPA' }, { ec: 'H', transparent: false, dark: '#0A79BF', light: '#ffffff' }],
    ['email', { email: 'peter@example.com', subject: 'Hi there' }, { ec: 'M', transparent: true, dark: '#D88E11' }],
    ['vcard', { firstName: 'Alice', lastName: 'Doe', phone: '123' }, { ec: 'Q', transparent: true, dark: '#000000' }],
]

const expected = {}
for (const [index, [type, fields, style]] of cases.entries()) {
    const payload = encodePayload(type, fields)
    expected[index] = payload
    const options = qrOptions({ errorLevel: style.ec, transparent: style.transparent, dark: style.dark, light: style.light, size: 512 })
    await QRCode.toFile(`/tmp/gate_${index}.png`, payload, options)
    writeFileSync(`/tmp/gate_${index}.svg`, await QRCode.toString(payload, { ...options, type: 'svg' }))
    console.log(`case ${index} ${type}: ${JSON.stringify(payload)}`)
}
writeFileSync('/tmp/gate_expected.json', JSON.stringify(expected))
