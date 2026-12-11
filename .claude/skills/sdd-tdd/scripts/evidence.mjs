import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
export const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id);

export function inside(root, path) {
  const file = realpathSync(resolve(root, path));
  const rel = relative(realpathSync(root), file);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`path is outside the project: ${path}`);
  }
  return file;
}

export function snapshot(root, paths, read = readFileSync) {
  if (!Array.isArray(paths) || paths.length === 0 || paths.some((p) => !nonempty(p)) ||
      new Set(paths).size !== paths.length) {
    throw new Error('inputs must be a non-empty list of unique paths');
  }
  const hashes = {};
  for (const path of paths) {
    if (isAbsolute(path)) throw new Error(`absolute input: ${path}`);
    const file = inside(root, path);
    if (!statSync(file).isFile()) throw new Error(`input is not a file: ${path}`);
    Object.defineProperty(hashes, path, {
      value: createHash('sha256').update(read(file)).digest('hex'),
      enumerable: true,
    });
  }
  return hashes;
}

function manifestAt(root, path, read = readFileSync) {
  const file = inside(root, path);
  const manifest = JSON.parse(read(file));
  if (!isObject(manifest) || Object.hasOwn(manifest, 'results') ||
      !Array.isArray(manifest.checks) || manifest.checks.length === 0) {
    throw new Error('invalid manifest (legacy results are not supported)');
  }
  const ids = new Set();
  for (const check of manifest.checks) {
    if (!isObject(check) || !validId(check.id) || !nonempty(check.command) || ids.has(check.id)) {
      throw new Error('invalid or duplicate check');
    }
    ids.add(check.id);
  }
  return { file, checks: manifest.checks };
}

export function checkManifest(root, path) {
  const issues = [];
  const io = { files: 0, bytes: 0 };
  const read = (file) => {
    const data = readFileSync(file);
    io.files++;
    io.bytes += data.length;
    return data;
  };
  try {
    const { file, checks } = manifestAt(root, path, read);
    for (const check of checks) {
      try {
        const current = join(dirname(file), 'current', `${check.id}.json`);
        if (existsSync(join(dirname(file), 'current', `${check.id}.pending`))) {
          throw new Error('interrupted or active update');
        }
        const result = JSON.parse(read(inside(root, current)));
        if (!isObject(result) || result.id !== check.id || result.status !== 'pass' ||
            result.executed !== true || result.exitCode !== 0 || result.skipped !== 0 ||
            result.command !== check.command) {
          throw new Error('failed, skipped, unexecuted or changed command');
        }
        const inputs = snapshot(root, check.inputs, read);
        if (!isObject(result.inputs) || Object.keys(result.inputs).length !== Object.keys(inputs).length ||
            Object.keys(inputs).some((p) => result.inputs[p] !== inputs[p])) {
          throw new Error('stale or missing input hashes');
        }
        if (existsSync(join(dirname(file), 'current', `${check.id}.pending`))) {
          throw new Error('interrupted or active update');
        }
      } catch (error) {
        issues.push(`${check.id}: ${error.message}`);
      }
    }
  } catch (error) {
    issues.push(error.message);
  }
  return { ok: issues.length === 0, issues, io };
}

export function record(root, manifest, id, incoming) {
  const { file, checks } = manifestAt(root, manifest);
  if (!checks.some((c) => c.id === id)) throw new Error('unknown check');
  const dir = dirname(file);
  mkdirSync(join(dir, 'current'), { recursive: true });
  const currentDir = inside(root, join(dir, 'current'));
  const pending = join(currentDir, `${id}.pending`);
  writeFileSync(pending, 'update in progress\n', { flag: 'wx' });
  // Failures deliberately retain the marker; recovery requires explicit inspection.
  const data = readFileSync(inside(root, incoming));
  const result = JSON.parse(data);
  if (!isObject(result) || result.id !== id) throw new Error('invalid result id');
  mkdirSync(join(dir, 'history'), { recursive: true });
  const history = inside(root, join(dir, 'history'));
  const current = join(currentDir, `${id}.json`);
  if (existsSync(current)) {
    const old = readFileSync(inside(root, current));
    writeFileSync(join(history, `${id}-${randomUUID()}-previous.json`), old, { flag: 'wx' });
  }
  writeFileSync(join(history, `${id}-${randomUUID()}-incoming.json`), data, { flag: 'wx' });
  if (existsSync(current)) inside(root, current);
  writeFileSync(current, data);
  unlinkSync(pending);
}

function main(args) {
  const [action, ...rest] = args;
  if (action === 'snapshot') {
    console.log(JSON.stringify(snapshot(process.cwd(), rest), null, 2));
  } else if (action === 'check' && (rest.length === 1 || (rest.length === 2 && rest[1] === '--json'))) {
    const result = checkManifest(process.cwd(), rest[0]);
    console.log(rest[1] === '--json' ? JSON.stringify(result) :
      result.ok ? 'PASS' : `INCOMPLETE\n${result.issues.join('\n')}`);
    if (!result.ok) process.exitCode = 1;
  } else if (action === 'record' && rest.length === 3) {
    record(process.cwd(), ...rest);
    console.log('RECORDED');
  } else {
    throw new Error('usage: evidence.mjs snapshot <input>... | check <manifest.json> [--json] | record <manifest.json> <check-id> <incoming.json>');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
