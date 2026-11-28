import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const base = 'Raw HTTP base URL: `https://api.nixflex.com/v1`. Node and Python SDK base URL: `https://api.nixflex.com`. The SDK adds `/v1`.'

test('DOC6-01 raw requests and SDK configuration use the same definitions across entry points', () => {
  for (const page of ['quickstart.mdx', 'api-reference/introduction.mdx', 'sdks/node.mdx', 'sdks/python.mdx', 'ai-rules.md']) {
    assert.ok(read(page).includes(base), page)
  }
})

test('DOC6-02 the platform account, webhook verifier, prompt limits and website switch are explicit', () => {
  const rules = read('ai-rules.md')
  for (const phrase of ['one Nixflex account', 'Sub-accounts', 'KEY_SECRET', 'UTF-16 code units', 'phone_numbers.web_calls_enabled']) assert.ok(rules.includes(phrase), phrase)
  assert.match(read('sms/post-call-sms.mdx'), /agent.{0,30}name.{0,80}our business/i)
  for (const page of ['sdks/node.mdx','sdks/python.mdx']) assert.match(read(page), /webhook signing secret/i)
})

test('DOC6-03 every public Node example uses the package default client import', () => {
  const pages = Object.keys(JSON.parse(read('spec-source/c15-pages.json')).metadata)
  for (const page of pages) assert.doesNotMatch(read(page + '.mdx'), /import\s*\{[^}]*\bNixflex\b[^}]*\}\s*from\s*['"]nixflex['"]/, page)
})
