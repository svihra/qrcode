import { writeFileSync } from 'node:fs'

import QRCode from 'qrcode'

import { encodePayload, qrOptions } from '../src/qr.js'

const url = 'https://capads.fjfi.cvut.cz/assets/posters/2026/iworid/broulim_colorpix3-testing.pdf'
const cases = [
    { ec: 'L', transparent: true, dark: '#000000' },
    { ec: 'M', transparent: false, dark: '#D88E11', light: '#ffffff' },
    { ec: 'H', transparent: true, dark: '#0A79BF' },
]

for (const [index, c] of cases.entries()) {
    const options = qrOptions({ errorLevel: c.ec, transparent: c.transparent, dark: c.dark, light: c.light, size: 512 })
    const payload = encodePayload('url', { content: url })
    await QRCode.toFile(`/tmp/gate_${index}.png`, payload, options)
    writeFileSync(`/tmp/gate_${index}.svg`, await QRCode.toString(payload, { ...options, type: 'svg' }))
    console.log(`case ${index}: ec=${c.ec} transparent=${c.transparent} dark=${c.dark}`)
}
console.log(`EXPECT=${url}`)
