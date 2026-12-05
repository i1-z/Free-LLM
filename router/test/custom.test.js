// Unit tests for dashboard-managed custom (third-party) providers: otherapi.json
// storage, validation and the merge into the model catalog.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.FREE_LLM_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'free-llm-custom-'));
process.env.FREE_LLM_NO_ENV_IMPORT = '1';

const { customList, upsertCustom, deleteCustom } = await import('../src/otherapi.js');
const { buildIndex } = await import('../src/catalog.js');

const ok = { slug: 'my-relay', name: 'My Relay', base_url: 'https://relay.example.com/v1', models: 'gpt-4o-mini\nclaude-sonnet-4-5 | Claude Sonnet' };

test('custom: starts empty, writes after an upsert', () => {
  assert.deepEqual(customList(), []);
  const e = upsertCustom(ok);
  assert.equal(e.slug, 'my-relay');
  assert.equal(e.name, 'My Relay');
  assert.equal(e.base_url, 'https://relay.example.com/v1');
  assert.equal(e.openai_base_url, 'https://relay.example.com/v1');
  assert.equal(e.type, 'Custom');
  assert.equal(e.free_tier, 'truly_free');
  assert.equal(fs.existsSync(path.join(process.env.FREE_LLM_HOME, 'otherapi.json')), true);
  assert.equal(customList().length, 1);
});

test('custom: model lines are normalised (name, context, dedupe)', () => {
  const e = upsertCustom({ ...ok, slug: 'shapes', models: 'm1\nm2 | Fancy M2\nm2| other name\nm3 | M three | 1M' });
  assert.equal(e.models.length, 3, 'duplicate ids collapse to one');
  assert.deepEqual(e.models[0], { id: 'm1', name: 'm1', kind: 'chat' });
  assert.equal(e.models[1].name, 'Fancy M2');
  assert.equal(e.models[2].name, 'M three');
  assert.equal(e.models[2].context_tokens, 1e6);
});

test('custom: rejects bad input', () => {
  assert.throws(() => upsertCustom({ ...ok, slug: 'Bad Slug!' }), /Slug/);
  assert.throws(() => upsertCustom({ ...ok, base_url: 'not a url' }), /valid URL/);
  assert.throws(() => upsertCustom({ ...ok, base_url: 'ftp://x/v1' }), /http/);
  assert.throws(() => upsertCustom({ ...ok, models: '' }), /at least one model/);
  assert.throws(() => upsertCustom({ ...ok, slug: 'groq-cloud' }, new Set(['groq-cloud'])), /built-in/);
  // A plain upsert with an existing slug is an update, not an error.
  assert.equal(upsertCustom({ ...ok }).slug, 'my-relay');
  assert.equal(customList().filter((p) => p.slug === 'my-relay').length, 1);
});

test('custom: update keeps the entry single and preserves extra fields', () => {
  const list = customList();
  list.find((p) => p.slug === 'my-relay').rate_limit = '10 rpm';
  fs.writeFileSync(path.join(process.env.FREE_LLM_HOME, 'otherapi.json'), JSON.stringify(list, null, 2));
  upsertCustom({ ...ok, models: ['x-model'] });
  const entries = customList().filter((p) => p.slug === 'my-relay');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].rate_limit, '10 rpm', 'hand-added fields survive an update');
  assert.equal(entries[0].models.length, 1);
});

test('custom: rename via previous_slug moves the entry', () => {
  upsertCustom({ ...ok, slug: 'renamed', previous_slug: 'my-relay' });
  const slugs = customList().map((p) => p.slug);
  assert.ok(slugs.includes('renamed'));
  assert.ok(!slugs.includes('my-relay'));
  assert.throws(() => upsertCustom({ ...ok, slug: 'shapes', previous_slug: 'renamed' }), /already exists/);
});

test('custom: deleteCustom removes it', () => {
  assert.equal(deleteCustom('renamed'), true);
  assert.equal(deleteCustom('renamed'), false, 'second delete reports not-found');
  assert.ok(!customList().some((p) => p.slug === 'renamed'));
});

const BUILTIN = {
  updated_at: '2026-12-05T00:00:00Z',
  providers: [
    { slug: 'groq-cloud', name: 'Groq', openai_compatible: true, base_url: 'https://api.groq.com/openai/v1', openai_base_url: 'https://api.groq.com/openai/v1', models: [{ id: 'llama-4-maverick', name: 'Llama 4 Maverick' }] },
  ],
};

test('catalog: buildIndex merges custom providers with the live catalog', () => {
  upsertCustom(ok);
  const idx = buildIndex(BUILTIN, 'test', customList());
  assert.ok(idx.providers.has('groq-cloud'));
  const c = idx.providers.get('my-relay');
  assert.ok(c, 'custom provider present');
  assert.equal(c.usable, true);
  assert.equal(c.models.length, 2);
  const m = idx.models.find((x) => x.provider === 'my-relay' && x.id === 'claude-sonnet-4-5');
  assert.equal(m.name, 'Claude Sonnet');
  assert.ok(m.quality > 0);
});

test('catalog: a deleted custom provider disappears after a rebuild', () => {
  deleteCustom('my-relay');
  const idx = buildIndex(BUILTIN, 'test', customList());
  assert.ok(!idx.providers.has('my-relay'));
  assert.ok(idx.providers.has('groq-cloud'), 'builtin providers still there');
});
