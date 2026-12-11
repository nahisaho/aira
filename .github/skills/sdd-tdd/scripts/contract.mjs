import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inside, isObject, nonempty, snapshot, validId } from './evidence.mjs';

const digest = (data) => createHash('sha256').update(data).digest('hex');
export const requireThat = (condition, message) => { if (!condition) throw new Error(message); };
const uniqueList = (list) => Array.isArray(list) && list.length > 0 &&
  list.every(nonempty) && new Set(list).size === list.length;
const decision = (value) => isObject(value) &&
  ['updated', 'unaffected'].includes(value.status) && nonempty(value.reason);

export function bindContract(root, contract) {
  const { binding, ...declaration } = contract;
  return { declaration: digest(JSON.stringify(declaration)), inputs: snapshot(root, contract.inputs) };
}

export function checkBinding(root, contract, read = readFileSync) {
  const { binding, ...declaration } = contract;
  requireThat(isObject(binding) && binding.declaration === digest(JSON.stringify(declaration)),
    'stale/missing declaration binding');
  const inputs = snapshot(root, contract.inputs, read);
  requireThat(isObject(binding.inputs) && Object.keys(binding.inputs).length === Object.keys(inputs).length &&
    Object.keys(inputs).every((p) => binding.inputs[p] === inputs[p]), 'stale/missing input binding');
}

export function checkContract(root, contract) {
  const io = { files: 0, bytes: 0 };
  const read = (file) => {
    const data = readFileSync(file);
    io.files++;
    io.bytes += data.length;
    return data;
  };
  try {
    requireThat(isObject(contract) && uniqueList(contract.specs) && uniqueList(contract.tests),
      'specs/tests must be nonempty unique paths');
    const definitions = (paths, regex, label) => {
      const ids = new Set();
      for (const path of paths) {
        const text = read(inside(root, path)).toString('utf8');
        for (const match of text.matchAll(regex)) {
          requireThat(!ids.has(match[1]), `duplicate ${label}: ${match[1]}`);
          ids.add(match[1]);
        }
      }
      requireThat(ids.size > 0, `missing ${label} definitions`);
      return ids;
    };
    const reqs = definitions(contract.specs, /^\|\s*(REQ-[A-Za-z0-9_-]+)\s*\|/gm, 'REQ');
    const tests = definitions(contract.tests, /^\s*(?:\/\/|#|<!--|\/\*|\*)?\s*SDD-TEST:\s*(TEST-[A-Za-z0-9_-]+)\s*(?:-->|\*\/)?\s*$/gm, 'TEST');
    requireThat(Array.isArray(contract.links) && contract.links.length > 0, 'missing links');
    const pairs = new Set();
    for (const link of contract.links) {
      requireThat(isObject(link) && reqs.has(link.req) && tests.has(link.test), 'unknown REQ/TEST');
      const pair = `${link.req}:${link.test}`;
      requireThat(!pairs.has(pair), `duplicate link: ${pair}`);
      pairs.add(pair);
    }
    requireThat([...reqs].every((req) => contract.links.some((l) => l.req === req)) &&
      [...tests].every((test) => contract.links.some((l) => l.test === test)), 'unmapped REQ/TEST');
    const required = new Set([...contract.specs, ...contract.tests]);
    if (contract.change !== undefined) {
      const c = contract.change;
      requireThat(isObject(c) && validId(c.id) && ['feature', 'bugfix', 'refactor'].includes(c.kind) &&
        Array.isArray(c.previousDone) && c.previousDone.every(validId) &&
        new Set(c.previousDone).size === c.previousDone.length && !c.previousDone.includes(c.id),
      'invalid/new change id, kind or previousDone');
      requireThat(contract.specs.includes(c.owner), 'unknown owner spec');
      requireThat(Array.isArray(c.refs) && c.refs.length > 0 &&
        c.refs.every((r) => decision(r) && nonempty(r.path)) &&
        new Set(c.refs.map((r) => r.path)).size === c.refs.length &&
        c.refs.some((r) => r.path === c.owner), 'missing/duplicate references or reasons');
      for (const ref of c.refs) required.add(ref.path);
      requireThat(isObject(c.impacts) &&
        ['requirements', 'specification', 'design', 'plan', 'tests', 'api', 'data', 'config']
          .every((area) => decision(c.impacts[area])), 'missing impact decision/reason');
    }
    requireThat(uniqueList(contract.inputs) && [...required].every((p) => contract.inputs.includes(p)),
      'missing required inputs');
    checkBinding(root, contract, read);
    return { ok: true, issues: [], io };
  } catch (error) {
    return { ok: false, issues: [error.message], io };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [action, file, ...extra] = process.argv.slice(2);
    requireThat(['bind', 'check'].includes(action) && file && extra.length === 0,
      'usage: contract.mjs bind|check <contract.json>');
    const contract = JSON.parse(readFileSync(inside(process.cwd(), file)));
    const result = action === 'bind' ? bindContract(process.cwd(), contract) : checkContract(process.cwd(), contract);
    console.log(JSON.stringify(result));
    if (result.ok === false) process.exitCode = 1;
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
