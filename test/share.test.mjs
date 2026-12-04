import assert from 'node:assert/strict'

import {
    hasNodeShareSource,
    hiddenPublicLinks,
    isWebUrl,
    LABEL_PROPERTY,
    mergePublicLinks,
    publicLinks,
    RECIPIENT_TYPE_TOKEN,
    SHARE_TYPE_LINK,
    SOURCE_TYPE_NODE,
    unifiedPublicLinks,
} from '../src/qr.js'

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
assert.deepEqual(hiddenPublicLinks([{ share_type: 0 }]), [])
assert.deepEqual(hiddenPublicLinks(), [])

// Only a link share with an absolute http(s) URL is offered. Nextcloud 35 sends
// a user who did not create the link url null and token ""; those, and URLs of
// another scheme or without a host, count as hidden instead.
const ownerOnly = { id: '1', share_type: 3, token: '', url: null }
const otherScheme = { id: '2', share_type: 3, token: 'Tok2', url: 'javascript:alert(1)' }
const relative = { id: '3', share_type: 3, token: 'Tok3', url: '/s/Tok3' }
const noHost = { id: '4', share_type: 3, token: 'Tok4', url: 'https://' }
const usableHttps = { id: '5', share_type: 3, token: 'Tok5', url: 'https://cloud.example.test/s/Tok5' }
const usableHttp = { id: '6', share_type: '3', token: 'Tok6', url: 'HTTP://cloud.example.test/s/Tok6' }
const mixed = [ownerOnly, otherScheme, relative, noHost, usableHttps, usableHttp, { share_type: 0, url: 'https://cloud.example.test/f/1' }]
assert.deepEqual(publicLinks(mixed).map((share) => share.id), ['5', '6'])
assert.deepEqual(hiddenPublicLinks(mixed).map((share) => share.id), ['1', '2', '3', '4'])
assert.deepEqual(publicLinks([ownerOnly]), [])
assert.deepEqual(hiddenPublicLinks([ownerOnly]), [ownerOnly])
assert.equal(isWebUrl('https://cloud.example.test/s/a'), true)
assert.equal(isWebUrl('http://localhost:8080/s/a'), true)
assert.equal(isWebUrl(null), false)
assert.equal(isWebUrl(''), false)
assert.equal(isWebUrl('ftp://cloud.example.test/s/a'), false)
assert.equal(isWebUrl(' https://cloud.example.test/s/a'), false)

// Unified Sharing (NC 35). Synthetic shares in the shape the server returns;
// a token recipient's value is an opaque id, the link token is secret.value.
assert.equal(SOURCE_TYPE_NODE, 'OCA\\Files\\Sharing\\Source\\NodeShareSourceType')
assert.equal(RECIPIENT_TYPE_TOKEN, 'OC\\Core\\Sharing\\Recipient\\TokenShareRecipientType')
assert.equal(LABEL_PROPERTY, 'OC\\Core\\Sharing\\Property\\LabelSharePropertyType')

function tokenRecipient(token, url) {
    return {
        class: RECIPIENT_TYPE_TOKEN,
        value: `opaque-id-${token}`,
        display_name: `opaque-id-${token}`,
        secret: url === undefined ? { updatable: false, value: token } : { updatable: false, value: token, url },
        permissions: [],
    }
}

function unifiedShare({ id, state = 'active', recipients, label = null }) {
    return {
        id,
        state,
        sources: [{ class: SOURCE_TYPE_NODE, value: '42', display_name: 'example.txt' }],
        recipients,
        properties: [
            { class: 'OC\\Core\\Sharing\\Property\\NoteSharePropertyType', value: 'a note, not a label' },
            { class: LABEL_PROPERTY, value: label },
            { class: 'OC\\Core\\Sharing\\Property\\PasswordSharePropertyType', value: null },
        ],
        permissions: [],
    }
}

const linkFor = (token) => `https://cloud.example.test/index.php/s/${token}`
const unified = unifiedPublicLinks([
    unifiedShare({ id: '1', recipients: [tokenRecipient('TokenWithServerUrl', 'https://cloud.example.test/s/TokenWithServerUrl')] }),
    unifiedShare({ id: '2', label: 'Poster', recipients: [tokenRecipient('TokenWithLabel')] }),
    unifiedShare({ id: '3', recipients: [{ class: 'OC\\Core\\Sharing\\Recipient\\UserShareRecipientType', value: 'alice', secret: { updatable: false } }] }),
    unifiedShare({ id: '4', state: 'deleted', recipients: [tokenRecipient('TokenOfDeletedShare')] }),
    unifiedShare({ id: '5', state: 'draft', recipients: [tokenRecipient('TokenOfDraftShare')] }),
    unifiedShare({ id: '6', recipients: [tokenRecipient('')] }),
], linkFor)
assert.deepEqual(unified, [
    { url: 'https://cloud.example.test/s/TokenWithServerUrl', label: '', token: 'TokenWithServerUrl' },
    { url: 'https://cloud.example.test/index.php/s/TokenWithLabel', label: 'Poster', token: 'TokenWithLabel' },
])

// A secret.url that is not an absolute http(s) URL is not trusted; the link is built from the token.
assert.deepEqual(
    unifiedPublicLinks([unifiedShare({ id: '7', recipients: [tokenRecipient('Tok7', 'javascript:alert(1)')] })], linkFor),
    [{ url: 'https://cloud.example.test/index.php/s/Tok7', label: '', token: 'Tok7' }],
)

// A unified link whose URL is still not http(s) after the token fallback is not offered.
assert.deepEqual(
    unifiedPublicLinks([unifiedShare({ id: '9', recipients: [tokenRecipient('Tok9', 'javascript:alert(1)')] })], (token) => `/s/${token}`),
    [],
)

// Empty and missing input.
assert.deepEqual(unifiedPublicLinks([], linkFor), [])
assert.deepEqual(unifiedPublicLinks(undefined, linkFor), [])
assert.deepEqual(unifiedPublicLinks(null, linkFor), [])
assert.deepEqual(unifiedPublicLinks([unifiedShare({ id: '8', recipients: undefined })], linkFor), [])

// Merge: old-API links first and unchanged; a unified link with the same token or URL is dropped.
const legacy = [
    { share_type: 3, token: 'TokenWithServerUrl', url: 'https://cloud.example.test/s/TokenWithServerUrl', label: 'Old label' },
    { share_type: 3, token: 'LegacyOnly', url: 'https://cloud.example.test/s/LegacyOnly', label: '' },
]
const merged = mergePublicLinks(legacy, [
    ...unified,
    { url: 'https://cloud.example.test/s/LegacyOnly', label: '', token: 'SameUrlOtherToken' },
    { url: 'https://cloud.example.test/index.php/s/TokenWithLabel', label: 'Poster', token: 'TokenWithLabel' },
])
assert.deepEqual(merged.map((link) => [link.url, link.label]), [
    ['https://cloud.example.test/s/TokenWithServerUrl', 'Old label'],
    ['https://cloud.example.test/s/LegacyOnly', ''],
    ['https://cloud.example.test/index.php/s/TokenWithLabel', 'Poster'],
])
assert.deepEqual(mergePublicLinks(legacy, []), legacy)
assert.deepEqual(mergePublicLinks([], unified), unified)
assert.deepEqual(mergePublicLinks(), [])

// Capability detection: present only when the node source type is advertised.
assert.equal(hasNodeShareSource({ sharing: { api_versions: ['v1'], source_types: [{ class: SOURCE_TYPE_NODE }] } }), true)
assert.equal(hasNodeShareSource({ sharing: { source_types: [{ class: 'OCA\\Other\\Source' }] } }), false)
assert.equal(hasNodeShareSource({ files_sharing: { public: { enabled: true } } }), false)
assert.equal(hasNodeShareSource({}), false)
assert.equal(hasNodeShareSource(undefined), false)

console.log('share.js self-check OK')
