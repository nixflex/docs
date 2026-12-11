// The unique-fields keyword also compares approved message bodies and conditions exactly.
// Register the SC7 checks that compare values or measure UTF-16 code units.
// Use on the same Ajv instance that compiles the published agent request schema.
export function addAgentSettingsKeywords(ajv) {
  ajv.addKeyword('x-nixflex-max-utf16', {
    type: 'string',
    validate: (limit, value) => value.length <= limit
  });
  ajv.addKeyword('x-nixflex-distinct-fields', {
    type: 'object',
    validate: ([left, right], value) => value[left] !== value[right]
  });
  ajv.addKeyword('x-nixflex-unique-fields', {
    type: 'array',
    validate: (fields, rows) => Object.entries(fields).every(([field, comparison]) => {
      const seen = new Set();
      for (const row of rows) {
        const value = row?.[field];
        if (typeof value !== 'string') continue; // The item schema checks field types.
        const key = comparison === 'trim-lowercase' ? value.trim().toLowerCase() : value;
        if (seen.has(key)) return false;
        seen.add(key);
      }
      return true;
    })
  });
  return ajv;
}
