import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const plan = JSON.parse(read('spec-source/c15-pages.json'))
const pages = Object.keys(plan.metadata).map(p => [p, read(p + '.mdx')])
const spec = JSON.parse(read('api-reference/public.openapi.json'))
const outbound = read('api-reference/calls/create-outbound.mdx')
const batch = read('api-reference/calls/batch-create.mdx')
const section = (feature) => read('ai-rules.md').split('<a id="' + feature + '"></a>')[1].split('<a id="')[0]
const withoutRules = s => s.replace(/\{\/\* NIXFLEX_RULES_START \*\/\}[\s\S]*?\{\/\* NIXFLEX_RULES_END \*\/\}\n?/, '')

test('DOC8-01 strict prompt validation is documented on the single-call page and OpenAPI', () => {
  const body = spec.paths['/calls/outbound'].post.requestBody.content['application/json'].schema.properties
  assert.deepEqual(body.prompt_validation.enum, ['strict'])
  for (const code of ['prompt_too_short', 'invalid_prompt_validation', 'invalid_prompt'])
    assert.ok(outbound.includes('| 400 | [`' + code + '`](/api-reference/errors#' + code + ')'), code)
  assert.match(outbound, /\| `prompt_validation` \| string \| No \| Omitted \| Only `"strict"`/)
  assert.match(batch, /This route does not accept `prompt_validation`/)
  assert.equal(spec.paths['/calls/batch'].post.requestBody.content['application/json'].schema.properties.prompt_validation, undefined)
})

test('DOC8-02 the required-details check is described as Nixflex-managed and possibly off', () => {
  const sentence = 'Nixflex can refuse a call or recipient whose prompt placeholder has no value (409 missing_voice_details). This check is managed by Nixflex and may be off, so always validate rows yourself.'
  assert.ok(outbound.includes(sentence))
  assert.match(read('api-reference/errors.mdx'), /id="missing_voice_details"[^\n]*may be off/)
  assert.doesNotMatch(outbound + batch, /VOICE_REQUIRED_DETAILS/)
})

test('DOC8-03 call purposes have no separate maximum and the request limit is 100 KB with 413', () => {
  for (const page of [outbound, batch]) {
    assert.match(page, /no separate character limit/)
    assert.match(page, /100 KB \(102,400 bytes\)/)
    assert.match(page, /413 `payload_too_large`/)
    assert.doesNotMatch(page, /No fixed public maximum|no documented fixed per-prompt maximum/)
  }
  assert.ok(spec.paths['/calls/outbound'].post.responses['413'])
})

test('DOC8-04 both consent pages explain the rule, the revision and local law in plain words', () => {
  for (const slug of ['api-reference/voice-campaigns/post-calls-batch-id-consent', 'api-reference/sms-campaigns/post-sms-campaigns-id-consent']) {
    const page = read(slug + '.mdx')
    assert.match(page, /### The consent rule in plain words/, slug)
    assert.match(page, /managed by Nixflex and may be off/, slug)
    assert.match(page, /version of this campaign’s recipients and contact settings/, slug)
    assert.match(page, /Nixflex does not decide which (calls|texts) are legal in each country/, slug)
    assert.match(page, /This is not legal advice\./, slug)
    assert.doesNotMatch(page, /CAMPAIGN_CONSENT_REQUIRED/, slug)
  }
})

test('DOC8-05 no page pairs unescaped dollar signs, which Markdown copies read as math', () => {
  for (const [slug, text] of pages) {
    const prose = text.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
    for (const block of prose.split(/\n\s*\n/)) {
      const bare = [...block.matchAll(/(?<!\\)\$/g)].length
      assert.ok(bare < 2, slug + ': ' + block.slice(0, 80))
    }
  }
  assert.doesNotMatch(read('reference/pricing.mdx'), /<p><strong>/)
})

test('DOC8-06 sender eligibility and the Google Calendar booking rule are stated', () => {
  assert.match(section('outbound-calls'), /a disabled number is not eligible/)
  assert.match(section('outbound-calls'), /none gives 400 agent_missing_phone_number/)
  assert.match(outbound, /a disabled number is never eligible/)
  assert.match(section('bookings-calendars'), /Google Calendar skips this; its moves and cancels follow require_booking_confirmation\./)
})

test('DOC8-07 edited pages match their authored sources', () => {
  for (const slug of ['api-reference/calls/create-outbound', 'api-reference/calls/batch-create', 'api-reference/errors',
    'api-reference/voice-campaigns/post-calls-batch-id-consent', 'api-reference/sms-campaigns/post-sms-campaigns-id-consent'])
    assert.equal(withoutRules(read(slug + '.mdx')), read(plan.sources[slug]), slug)
})
