import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const pages = Object.keys(JSON.parse(read('spec-source/c15-pages.json')).metadata).map(p => [p, read(p + '.mdx')])
const raw = ['ai-rules.md', 'AGENTS.md', 'CLAUDE.md', 'llms.txt']
// Hidden anchors keep old deep links working; they are not visible text.
const visible = s => s.replace(/<span id="[^"]*"\s*\/?>(<\/span>)?/g, '')

test('DOC7-01 the AI rules name one public API, no staging and no engine commit', () => {
  for (const file of raw) {
    const text = read(file)
    assert.doesNotMatch(text, /staging/i, file)
    assert.doesNotMatch(text, /\b[0-9a-f]{40}\b/, file)
  }
  const rules = read('ai-rules.md')
  assert.match(rules.split('\n')[2], /^Last reviewed \d{1,2} [A-Z][a-z]+ \d{4}\. /)
  assert.ok(rules.includes('There is one public API: `https://api.nixflex.com/v1`. There is no sandbox. Test with your own number on production.'))
})

test('DOC7-02 every summary strip reads as label: value pairs in Markdown copies', () => {
  for (const [page, text] of pages) for (const m of text.matchAll(/<div className="nxf-facts">\n([\s\S]*?)\n<\/div>/g)) {
    const items = m[1].split('\n')
    items.forEach((line, i) => {
      assert.ok(line.includes('<span className="nxf-sep">: </span></small>'), page)
      assert.equal(line.includes('<span className="nxf-sep"> · </span>'), i < items.length - 1, page)
    })
  }
  assert.match(read('styles.css'), /\.nxf-sep\{position:absolute;width:1px;height:1px;[^}]*clip:rect\(0,0,0,0\)/)
})

test('DOC7-03 public pages drop internal labels and old review stamps', () => {
  for (const [page, text] of pages) {
    const t = visible(text)
    for (const pattern of [/browser-test/i, /\bC5\./, /\bKit examples\b/, /\bthe kit'?s?\b/i, /Reviewed \d+ November 2026/, /Internal (row|continuation)/, /\boperator\b/i, /signature-key candidate|PATCH candidate/])
      assert.doesNotMatch(t, pattern, page + ' ' + pattern)
  }
  const ecosystem = read('sdks/ecosystem.mdx')
  for (const v of ['nixflex@0.12.0', 'nixflex-mcp@0.6.0', 'nixflex==0.5.0']) assert.ok(ecosystem.includes(v), v)
  for (const [page, text] of pages) if (page !== 'sdks/ecosystem') assert.doesNotMatch(text, /0\.11\.1|0\.5\.1|0\.4\.1/, page)
})

test('DOC7-04 campaign reuse, Use again and post-call SMS on imported numbers match the engine', () => {
  const rules = read('ai-rules.md')
  const campaigns = rules.split('<a id="campaigns"></a>')[1].split('<a id="')[0]
  assert.ok(campaigns.split('Resume covers only unattempted work').length - 1 <= 2)
  assert.match(campaigns, /Use again button follows the same rule for voice/)
  assert.match(campaigns, /SMS campaigns have no Use again button/)
  assert.match(rules, /An API-imported Twilio or Telnyx number sends in-call texts like any other number/)
  assert.match(rules, /does not pause automatic replies/)
  const postCall = read('sms/post-call-sms.mdx')
  assert.match(postCall, /no per-call switch or template for post-call SMS/)
  assert.doesNotMatch(postCall, /per-call enable override can enable either origin/)
  assert.match(read('guides/glossary.mdx'), /## Saved, accepted and confirmed/)
})
