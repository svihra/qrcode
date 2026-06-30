import assert from 'node:assert/strict'

import { publicLinks, SHARE_TYPE_LINK } from '../src/qr.js'

assert.equal(SHARE_TYPE_LINK, 3)

// publicLinks returns ALL link shares, in order, tolerating string types.
const links = publicLinks([
    { share_type: 0, url: 'user' },
    { share_type: 3, url: 'http://nc/s/a' },
    { share_type: '3', url: 'http://nc/s/b' },
])
assert.equal(links.length, 2)
assert.equal(links[0].url, 'http://nc/s/a')
assert.equal(links[1].url, 'http://nc/s/b')

// No public link present.
assert.equal(publicLinks([{ share_type: 0 }]).length, 0)
assert.equal(publicLinks([]).length, 0)
assert.equal(publicLinks().length, 0)

console.log('share.js self-check OK')
