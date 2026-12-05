// Third-party (user-added) providers, stored in otherapi.json next to catalog.json.
// The dashboard writes here; catalog.js merges this file into the model index on
// every (re)build, so changes apply live — no restart needed.
import fs from 'node:fs';
import path from 'node:path';
import { PATHS, backupFile } from './config.js';

/** Same character set as chain names. */
export const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/i;

const customFile = () => path.join(path.dirname(PATHS.catalog), 'otherapi.json');

export function customList() {
  try {
    const list = JSON.parse(fs.readFileSync(customFile(), 'utf8'));
    return Array.isArray(list) ? list.filter((p) => p && typeof p === 'object' && p.slug) : [];
  } catch { return []; }
}

function writeCustom(list) {
  const file = customFile();
  if (fs.existsSync(file)) backupFile(file);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

/** "1m" / "128k" / "1000000" → context tokens, or null. */
function ctxTokens(s) {
  const m = String(s || '').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*([km])?$/);
  if (!m) return null;
  const n = parseFloat(m[1]) * (m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1);
  return n > 0 ? Math.round(n) : null;
}

/** A model from the dashboard form: "id", "id | Name", "id | Name | 1M", or an object. */
function normModel(m) {
  if (typeof m === 'string') {
    const [id, name, ctx] = m.split('|').map((s) => s.trim());
    if (!id) return null;
    const out = { id, name: name || id, kind: 'chat' };
    const tokens = ctxTokens(ctx);
    if (tokens) out.context_tokens = tokens;
    return out;
  }
  if (m && typeof m === 'object' && String(m.id || '').trim()) {
    return { kind: 'chat', ...m, id: String(m.id).trim(), name: String(m.name || m.id).trim() };
  }
  return null;
}

function normModels(models) {
  const out = [];
  const seen = new Set();
  for (const m of Array.isArray(models) ? models : String(models || '').split(/[\n,]+/)) {
    const model = normModel(m);
    if (!model) continue;
    const k = model.id.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(model);
  }
  return out;
}

function normUrl(v) {
  const base = String(v || '').trim().replace(/\/+$/, '');
  let u;
  try { u = new URL(base); } catch { throw new Error('The API base URL is not a valid URL'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('The API base URL must start with http:// or https://');
  return { base, origin: `${u.protocol}//${u.host}` };
}

/**
 * Validate + add or update a custom provider (upsert by slug). The name is the code:
 * `body.name` must be usable as a provider slug, and `body.slug` defaults to it.
 * `takenSlugs` are the built-in catalog slugs: a custom entry must not shadow one of
 * those. When renaming, pass the old slug as body.previous_slug. Returns the entry.
 */
export function upsertCustom(body, takenSlugs = new Set()) {
  const name = String(body.name || body.slug || '').trim();
  const slug = String(body.slug || name).trim();
  if (!name) throw new Error('Enter a name');
  if (/\s/.test(name)) throw new Error('The name cannot contain spaces');
  if (!SLUG_RE.test(slug)) throw new Error('Name: 1-48 characters — letters, digits, dot, dash or underscore, starting with a letter or digit');
  if (takenSlugs.has(slug)) throw new Error(`'${slug}' is already used by a built-in provider — pick another name`);
  const { base, origin } = normUrl(body.base_url);
  const models = normModels(body.models);
  if (!models.length) throw new Error('Add at least one model (fetch them, or type one per line)');
  const website = String(body.website || '').trim() || origin;

  const list = customList();
  const prevSlug = String(body.previous_slug || '').trim();
  if (prevSlug && prevSlug !== slug && list.some((p) => p.slug === slug)) {
    throw new Error(`A custom provider named '${slug}' already exists`);
  }
  const prev = list.find((p) => p.slug === (prevSlug && prevSlug !== slug ? prevSlug : slug)) || null;
  const entry = { ...(prev || {}), slug, name, models, website, key_help_url: website };
  // Keep any extra fields the user added by hand, then pin the fields the router relies on.
  Object.assign(entry, {
    added_at: prev?.added_at || new Date().toISOString(),
    type: prev?.type || 'Custom',
    url: website,
    base_url: base,
    openai_compatible: true,
    openai_base_url: base,
    free_tier: prev?.free_tier || 'truly_free',
    category: prev?.category || 'custom',
    signup_requirement: 'no',
    verified: prev?.verified ?? false,
    rate_limit: prev?.rate_limit ?? null,
    daily_limit: prev?.daily_limit ?? null,
    credits: prev?.credits ?? null,
    credits_duration: prev?.credits_duration ?? null,
    needs: prev?.needs || [],
    anonymous_key: null,
  });
  const next = list.filter((p) => p.slug !== slug && p.slug !== prevSlug);
  next.push(entry);
  writeCustom(next);
  return entry;
}

/** Remove a custom provider by slug. Returns true if it existed. */
export function deleteCustom(slug) {
  const list = customList();
  const next = list.filter((p) => p.slug !== slug);
  if (next.length === list.length) return false;
  writeCustom(next);
  return true;
}
