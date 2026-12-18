// A small JSON Schema checker (the parts client.schema.json uses), so the kit needs no packages.
// Supports: type, enum, const, pattern, format (email, uri, date), minLength, maxLength, minimum,
// maximum, minItems, maxItems, items, properties, required, additionalProperties, oneOf and local $ref.
// Returns a list of { path, message } in plain words; an empty list means valid.

const FORMATS = {
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
  uri: (v) => { try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; } },
  date: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)),
};

// Plain words for the shapes the schema asks for, so a failed check says what to type.
const SHAPES = [
  [/^\^\\\(\\d\{3\}\\\)/, 'should look like (813) 555-0142'],
  [/^\^\\\+1/, 'should look like +18135550142 (plus sign, 1, then the ten digits)'],
  [/^\^\[A-Z\]\{2\}\$/, 'should be the two-letter state, in capitals (FL)'],
  [/^\^\\d\{5\}\$/, 'should be the five-digit ZIP code'],
  [/^\^G-/, 'should look like G-AB12CD34EF (the tag from the client’s own GA4 property)'],
  [/^\^\(\[a-z0-9-\]\+\\\.\)/, 'should be the bare domain in lowercase, like smithheating.com (no https://)'],
  [/^\^\(\[01\]/, 'should be a 24-hour time like 07:30 or 18:00'],
  [/^\^#/, 'should be a six-digit hex colour like #1D7F71'],
  [/^\^\(photos\//, 'should be photos/<file>, approved:<file> or standin:<file>, ending in .jpg, .png or .webp'],
  [/^\^photos\//, 'should be photos/<file name>'],
  [/^\^\[a-z0-9\]\+\(-/, 'should be lowercase letters, numbers and dashes, like smith-heating'],
];
const shape = (pattern) => (SHAPES.find(([re]) => re.test(pattern)) || [null, `is not in the expected form (${pattern})`])[1];

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeOk = (v, t) => { const a = typeOf(v); return a === t || (t === 'number' && a === 'integer'); };

export function validate(value, schema, root = schema, path = '') {
  const out = [];
  const at = path || '(top level)';
  const fail = (message) => out.push({ path: at, message });
  if (schema.$ref) {
    const target = schema.$ref.replace(/^#\//, '').split('/').reduce((o, k) => (o ? o[k] : undefined), root);
    if (!target) { fail(`schema error: ${schema.$ref} not found`); return out; }
    return validate(value, target, root, path);
  }
  if (schema.oneOf) {
    const hits = schema.oneOf.filter((s) => validate(value, s, root, path).length === 0).length;
    if (hits !== 1) fail(schema['x-say'] || 'is not one of the allowed forms');
    return out;
  }
  if ('const' in schema && value !== schema.const) { fail(`must be ${JSON.stringify(schema.const)}`); return out; }
  if (schema.enum && !schema.enum.includes(value)) { fail(`must be one of: ${schema.enum.join(', ')}`); return out; }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeOk(value, t))) { fail(`must be ${types.join(' or ')}, found ${typeOf(value)}`); return out; }
  }
  if (typeof value === 'string') {
    if (schema.minLength != null && value.trim().length < schema.minLength) fail(value.trim() ? `is too short (at least ${schema.minLength} characters)` : 'is empty');
    if (schema.maxLength != null && value.length > schema.maxLength) fail(`is too long (at most ${schema.maxLength} characters)`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail(shape(schema.pattern));
    if (schema.format && FORMATS[schema.format] && !FORMATS[schema.format](value)) fail(schema.format === 'uri' ? 'should be a full web address starting with https://' : schema.format === 'date' ? 'should be a date like 2027-01-15' : 'is not a valid email address');
  }
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) fail(`must be at least ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) fail(`must be at most ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) fail(`needs at least ${schema.minItems}`);
    if (schema.maxItems != null && value.length > schema.maxItems) fail(`has more than ${schema.maxItems}`);
    if (schema.items) value.forEach((v, i) => out.push(...validate(v, schema.items, root, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const props = schema.properties || {};
    for (const key of schema.required || []) if (!(key in value)) out.push({ path: path ? `${path}.${key}` : key, message: 'is missing' });
    for (const [key, v] of Object.entries(value)) {
      const sub = path ? `${path}.${key}` : key;
      if (props[key]) out.push(...validate(v, props[key], root, sub));
      else if (schema.additionalProperties === false) out.push({ path: sub, message: 'is not a field the kit knows' });
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') out.push(...validate(v, schema.additionalProperties, root, sub));
    }
  }
  return out;
}
