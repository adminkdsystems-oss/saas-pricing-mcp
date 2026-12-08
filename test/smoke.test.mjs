import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertSafePublicUrl,
  fetchSaasIntel,
  parseChangelogXml,
  parsePricingHtml
} from '../src/saas_client.js';
import { computeEffectiveMaxItems, sliceToChargedCount } from '../src/freemium.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ACTOR_ROOT = path.resolve(__dirname, '..');

// 1. Verify .actor/actor.json, dataset_schema.json, LICENSE, package-lock.json & ignore files
const lockRaw = fs.readFileSync(path.join(ACTOR_ROOT, 'package-lock.json'), 'utf8');
assert.ok(!lockRaw.startsWith('\uFEFF'), 'package-lock.json must not have BOM');
JSON.parse(lockRaw);
const actorJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'actor.json'), 'utf8'));
assert.equal(actorJson.permissions, 'LIMITED_PERMISSIONS');
assert.equal(actorJson.defaultMemoryMbytes, 256);
assert.ok(fs.existsSync(path.join(ACTOR_ROOT, '.actor', 'dataset_schema.json')));
assert.ok(fs.existsSync(path.join(ACTOR_ROOT, 'LICENSE')));
for (const f of ['.gitignore', '.dockerignore', '.actorignore']) {
  assert.ok(fs.existsSync(path.join(ACTOR_ROOT, f)), `${f} must exist`);
}

// 2. Verify input_schema.json has default + prefill on every field
const inputSchema = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'input_schema.json'), 'utf8'));
for (const [field, spec] of Object.entries(inputSchema.properties || {})) {
  assert.ok('default' in spec, `Missing default on ${field}`);
  assert.ok('prefill' in spec, `Missing prefill on ${field}`);
}

// 3. Verify strict SSRF protection (IPv4, IPv6 brackets, IPv4-mapped IPv6, trailing dot, creds, schemes)
for (const badUrl of [
  'http://127.0.0.1:7777/api/status',
  'http://169.254.169.254/latest/meta-data/',
  'http://localhost/admin',
  'http://localhost./admin',
  'http://[::1]/',
  'http://[::ffff:127.0.0.1]/',
  'http://[fe80::1]/',
  'http://100.64.0.1/',
  'https://user:pass@github.com/pricing',
  'file:///etc/passwd'
]) {
  assert.throws(() => assertSafePublicUrl(badUrl), `Should block SSRF URL: ${badUrl}`);
}
assert.equal(assertSafePublicUrl('https://github.com/pricing'), 'https://github.com/pricing');

// 4. Verify HTML pricing (4-digit price, no cross-tier bleed, billing cycle) & RSS/Atom changelog + PII redaction
const pricing = parsePricingHtml('<h1>Free forever. Pro Plan $1,200/yr contact@vendor.com</h1>', 'https://example.com/pricing', 5);
assert.equal(pricing.length, 1);
assert.equal(pricing[0].title, 'example.com — Pro Plan');
assert.equal(pricing[0].priceMention, '$1,200');
assert.equal(pricing[0].billingCycle, 'annual');
assert.ok(!pricing[0].summary.includes('contact@vendor.com'));

const xml = '<feed><entry><title>v2.0 Launch</title><link href="https://example.com/v2"/><updated>2026-12-07T12:00:00Z</updated><content>Fast updates</content></entry></feed>';
const changes = parseChangelogXml(xml, 'https://example.com/feed.xml', 5);
assert.equal(changes.length, 1);
assert.equal(changes[0].recordType, 'changelog');
assert.equal(changes[0].title, 'v2.0 Launch');
assert.equal(changes[0].summary, 'Fast updates');

// 5. Verify Freemium, null maxItems & partial-charge invariants
const nullMax = await computeEffectiveMaxItems({ requestedMax: null, isAtHome: true, userIsPaying: '0' });
assert.equal(nullMax.effectiveMax, 25);
const freeClamp = await computeEffectiveMaxItems({ requestedMax: 500, isAtHome: true, userIsPaying: '0' });
assert.equal(freeClamp.effectiveMax, 25);
const paidClamp = await computeEffectiveMaxItems({ requestedMax: 500, isAtHome: true, userIsPaying: '1' });
assert.equal(paidClamp.effectiveMax, 500);
assert.deepEqual(sliceToChargedCount([1, 2, 3], { chargedCount: 1 }, true), [1]);

console.log('Offline schema, strict SSRF, parser & freemium checks passed.');

// 6. Optional live test
if (process.argv.includes('--live')) {
  const { records } = await fetchSaasIntel({
    pricingUrls: ['https://github.com/pricing', 'https://linear.app/pricing'],
    changelogUrls: ['https://github.blog/changelog/feed/'],
    maxItems: 8
  });
  assert.ok(records.length > 0, 'Expected live SaaS pricing/changelog records');
  console.log(`Live SaaS check passed: pulled ${records.length} records.`);
  for (const r of records.slice(0, 3)) {
    console.log(`- [${r.recordType}] ${r.title} (${r.priceMention || r.publishedAt || 'ok'})`);
  }
}