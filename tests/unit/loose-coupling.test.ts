// These tests read the source code. They fail if somebody couples two services together.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../services/', import.meta.url);
// The dashboard is a viewer, not a business service, so it may ask services for their numbers.
const services = readdirSync(root).filter((name) => name !== 'shared' && name !== 'dashboard');

for (const service of services) {
  const files = readdirSync(new URL(`${service}/`, root)).filter((file) => file.endsWith('.ts'));
  const code = files.map((file) => readFileSync(new URL(`${service}/${file}`, root), 'utf8')).join('\n');

  test(`${service} imports only its own files, shared code and packages`, () => {
    const imports = [...code.matchAll(/from '(\.[^']+)'/g)].map((match) => match[1]!);
    assert.ok(imports.length > 0);
    for (const path of imports) assert.match(path, /^(\.\/|\.\.\/shared\/)/);
  });

  test(`${service} never calls another service over HTTP`, () => {
    assert.doesNotMatch(code, /\bfetch\(|https?:\/\/|node:https?/);
  });
}
