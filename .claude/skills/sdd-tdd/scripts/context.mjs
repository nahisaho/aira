import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inside, isObject, nonempty, validId } from './evidence.mjs';
import { requireThat } from './contract.mjs';

const list = (value) => Array.isArray(value) && value.every(nonempty) &&
  new Set(value).size === value.length;

export function selectContext(root, index, selector, maxBytes) {
  const io = { files: 0, bytes: 0 };
  try {
    requireThat(Number.isSafeInteger(maxBytes) && maxBytes > 0, 'byte budget must be a positive safe integer');
    requireThat(isObject(index) && Array.isArray(index.nodes) && index.nodes.length > 0, 'missing context nodes');
    const nodes = new Map();
    for (const n of index.nodes) {
      requireThat(isObject(n) && validId(n.id) && !nodes.has(n.id) &&
        ['reqs', 'features', 'files', 'deps', 'paths'].every((key) => list(n[key])) &&
        n.paths.length > 0, 'invalid/duplicate context node');
      nodes.set(n.id, n);
    }
    requireThat(nonempty(selector), 'missing selector');
    const colon = selector.indexOf(':');
    const kind = selector.slice(0, colon);
    const value = selector.slice(colon + 1);
    const field = { req: 'reqs', feature: 'features', file: 'files' }[kind];
    requireThat(colon > 0 && field && nonempty(value), 'unknown selector; use req:/feature:/file:');
    const matches = index.nodes.filter((n) => n[field].includes(value));
    requireThat(matches.length === 1, matches.length ? 'ambiguous selector' : 'unknown selector');
    const visiting = new Set();
    const visited = new Set();
    const paths = new Set();
    const visit = (id) => {
      requireThat(nodes.has(id), `missing dependency: ${id}`);
      requireThat(!visiting.has(id), `cyclic dependency: ${id}`);
      if (visited.has(id)) return;
      visiting.add(id);
      const n = nodes.get(id);
      for (const dep of n.deps) visit(dep);
      for (const path of n.paths) paths.add(path);
      visiting.delete(id);
      visited.add(id);
    };
    visit(matches[0].id);
    let context = '';
    let bytes = 0;
    for (const path of paths) {
      const data = readFileSync(inside(root, path));
      io.files++;
      io.bytes += data.length;
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
      const chunk = `## ${path}\n${text}\n`;
      bytes += Buffer.byteLength(chunk, 'utf8');
      requireThat(bytes <= maxBytes, `context overflow: need at least ${bytes} bytes, budget ${maxBytes}`);
      context += chunk;
    }
    return { ok: true, complete: true, context, bytes, paths: [...paths], io };
  } catch (error) {
    return { ok: false, complete: false, issues: [error.message],
      guidance: 'Unknown impact or incomplete context: broaden native verification; do not infer dependencies.', io };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [file, selector, budget, ...extra] = process.argv.slice(2);
    requireThat(file && selector && budget && extra.length === 0,
      'usage: context.mjs <index.json> req:ID|feature:NAME|file:PATH <max-UTF8-bytes>');
    const result = selectContext(process.cwd(), JSON.parse(readFileSync(inside(process.cwd(), file))), selector, Number(budget));
    if (result.ok) process.stdout.write(result.context);
    else {
      console.error(JSON.stringify(result));
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
