import assert from 'node:assert/strict'

import { firstPublicLink, SHARE_TYPE_LINK } from '../src/qr.js'

assert.equal(SHARE_TYPE_LINK, 3)

// Picks the public link out of a mixed shares list.
assert.equal(
    firstPublicLink([
        { share_type: 0, url: 'user' },
        { share_type: 3, url: 'http://nc/s/abc' },
    ]).url,
    'http://nc/s/abc',
)

// Tolerates string share_type from JSON OCS payloads.
assert.equal(firstPublicLink([{ share_type: '3', url: 'http://nc/s/xyz' }]).url, 'http://nc/s/xyz')

// No public link present.
assert.equal(firstPublicLink([{ share_type: 0 }]), null)
assert.equal(firstPublicLink([]), null)
assert.equal(firstPublicLink(), null)

console.log('share.js self-check OK')
