import assert from 'node:assert/strict';

export function assertProviderNames(spec, pattern) {
  const checked = structuredClone(spec);
  const patch = checked.paths['/phone-numbers/{phoneNumber}'].patch;
  const settings = patch.requestBody.content['application/json'].schema.oneOf[0];
  const signingKey = 'telnyx_public_key';
  const rules = settings.allOf.filter(rule => rule.not?.required?.includes(signingKey));
  assert.equal(rules.length, 1, 'Exactly one signing-key restriction on a number settings PATCH');
  assert.deepEqual(rules[0], {
    not: {
      required: [signingKey],
      anyOf: ['transfer_policy', 'call_screening', 'phone_menu_policy', 'incall_sms_policy']
        .map(policy => ({ required: [policy] }))
    }
  });
  rules[0].not.required[0] = 'carrier_field_public_signing_key';
  assert.doesNotMatch(JSON.stringify(checked), pattern);
}
