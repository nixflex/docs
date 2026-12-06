import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const route = JSON.parse(read('api-reference/public.openapi.json')).paths['/contact-suppressions'];
const schema = message => message.content['application/json'].schema;

test('STOP read keeps sender scope distinct from evidence and accepts opaque continuations', () => {
  const params = Object.fromEntries(route.get.parameters.map(p => [p.name, p.schema]));
  assert.deepEqual(params.scope.enum, ['effective']);
  assert.ok(params.source.enum.includes('attributed'));
  assert.equal(params.after.pattern, undefined);
  assert.match(params.after.description, /opaque/i);
  const row = schema(route.get.responses[200]).properties.entries.items;
  assert.ok(row.required.includes('business_number'));
  assert.ok(row.properties.opted_out_business_number);
  assert.ok(!row.required.includes('opted_out_business_number'));
  assert.ok(route.get.responses[404]);
});

test('STOP writes default to all, return the selected sender and preserve removal locks', () => {
  for (const operation of [route.post, route.delete]) {
    const input = schema(operation.requestBody);
    const sender = input.properties.business_number;
    assert.equal(sender.default, 'all');
    assert.ok(!input.required.includes('business_number'));
    assert.match('+12025550102', new RegExp(sender.pattern));
    assert.doesNotMatch('1554', new RegExp(sender.pattern));
    assert.ok(schema(operation.responses[200]).required.includes('business_number'));
    assert.ok(operation.responses[400] && operation.responses[404]);
  }
  assert.ok(route.delete.responses[409]);
  const page = read('api-reference/contact-controls/delete-contact-suppressions.mdx');
  assert.match(page, /Only a person/);
  assert.doesNotMatch(page, /remove_contact_suppressions|json MCP/);
});

test('STOP guidance stays consistent across the AI downloads, guides and error pages', () => {
  for (const path of ['ai-rules.md', 'AGENTS.md', 'CLAUDE.md', 'downloads/nixflex-ai-rules.txt', 'llms.txt']) {
    const text = read(path);
    for (const term of ['STOP to 1554', 'no block to 140', 'MCP cannot remove blocks', 'scope=effective', 'opted_out_business_number']) {
      assert.ok(text.includes(term), path + ' missing ' + term);
    }
  }
  for (const path of ['api-reference/errors', 'reference/errors', 'guides/developer/errors']) {
    const text = read(path + '.mdx');
    assert.match(text, /do_not_contact/);
    assert.match(text, /sender/);
  }
  const guide = read('guides/developer/contact-controls.mdx');
  for (const term of ['1554', '140', 'business_number=all', 'scope=effective', 'next_cursor']) assert.ok(guide.includes(term), term);
});
