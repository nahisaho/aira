import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inside, isObject, nonempty } from './evidence.mjs';
import { requireThat } from './contract.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function tree(directory) {
  const files = {};
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir).sort()) {
      const file = join(dir, name);
      const path = prefix ? `${prefix}/${name}` : name;
      const stat = lstatSync(file);
      requireThat(!stat.isSymbolicLink(), `symlink inside Skill tree: ${path}`);
      if (stat.isDirectory()) walk(file, path);
      else {
        requireThat(stat.isFile(), `unsupported file: ${path}`);
        Object.defineProperty(files, path, { value: hash(readFileSync(file)), enumerable: true });
      }
    }
  };
  walk(directory, '');
  requireThat(Object.hasOwn(files, 'SKILL.md'), 'missing SKILL.md');
  return files;
}

function safePath(root, path) {
  const full = resolve(root, path);
  const rel = relative(root, full);
  requireThat(rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel),
    `invalid destination: ${path}`);
  let current = root;
  for (const segment of rel.split(sep)) {
    current = join(current, segment);
    if (lstatSync(current, { throwIfNoEntry: false })) inside(root, current);
  }
  return full;
}

function physicalPath(path) {
  return lstatSync(path, { throwIfNoEntry: false }) ? realpathSync(path) :
    join(physicalPath(dirname(path)), basename(path));
}

function contains(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function targetState(root, mode, locations) {
  return locations.map((path, index) => {
    const full = safePath(root, path);
    const stat = lstatSync(full, { throwIfNoEntry: false });
    if (!stat) return null;
    requireThat(stat.isDirectory() || stat.isSymbolicLink(), `not a Skill directory: ${path}`);
    const link = stat.isSymbolicLink() ? readlinkSync(full) : null;
    if (index === 1 && mode === 'link') {
      requireThat(link !== null && realpathSync(full) === realpathSync(safePath(root, locations[0])),
        'Claude link must point to this project Copilot Skill');
    }
    return { link, files: tree(full) };
  });
}

function prepareSkill(source, target, options, origins) {
  const { mode, identity, adopt = false, skill = 'sdd-tdd' } = options;
  requireThat(['sdd-tdd', 'existing-code-requirements', 'technical-writing'].includes(skill), 'unsupported Skill');
  requireThat(['copy', 'link'].includes(mode) && nonempty(identity), 'mode copy/link and source identity required');
  const locations = [`.github/skills/${skill}`, `.claude/skills/${skill}`];
  const root = realpathSync(target);
  const origin = realpathSync(source);
  const files = tree(origin);
  const metadataPath = skill === 'sdd-tdd' ? '.sdd/skill-install.json' : `.sdd/skill-install-${skill}.json`;
  const metadata = safePath(root, metadataPath);
  for (const path of [...locations, metadataPath]) {
    const destination = physicalPath(safePath(root, path));
    requireThat(origins.every((source) => !contains(source, destination) && !contains(destination, source)),
      `destination overlaps Skill source: ${path}`);
  }
  const storedText = lstatSync(metadata, { throwIfNoEntry: false }) ? readFileSync(metadata, 'utf8') : null;
  const stored = storedText === null ? null : JSON.parse(storedText);
  const before = targetState(root, mode, locations);
  const differences = locations.flatMap((location, index) =>
    [...new Set([...Object.keys(files), ...Object.keys(before[index]?.files ?? {})])].sort()
      .map((path) => ({
        path: `${location}/${path}`,
        status: !Object.hasOwn(files, path) ? 'remove' : !before[index]?.files[path] ? 'add' :
          before[index].files[path] === files[path] ? 'unchanged' : 'change',
      })));
  let baseline = 'unknown';
  const result = { ok: true, baseline, identity, mode, differences, changed: false };
  try {
    if (storedText !== null) {
      baseline = 'known';
      requireThat(isObject(stored) && stored.version === 1 && stored.mode === mode &&
        isObject(stored.files) && Array.isArray(stored.targets), 'invalid baseline or mode change; manual review required');
      requireThat(same(before, stored.targets), 'local edit/missing/extra files or changed link; protected');
      requireThat(Object.keys(stored.files).every((p) => Object.hasOwn(files, p)),
        'source removes files; manual review required (no deletion)');
    } else if (before.some(Boolean)) {
      requireThat(adopt === true, 'unknown baseline; explicit adopt of identical content required');
      requireThat(before.every((s) => !s || same(s.files, files)), 'unknown baseline differs; protected');
      baseline = 'adopt-identical';
    } else {
      baseline = 'new';
    }
    result.baseline = baseline;
  } catch (error) {
    Object.assign(result, { ok: false, baseline, issues: [error.message] });
  }
  const recheck = () => {
    requireThat(same(before, targetState(root, mode, locations)), 'destination changed after preview');
    requireThat(same(files, tree(origin)), 'source changed after preview');
    requireThat((lstatSync(metadata, { throwIfNoEntry: false }) ? readFileSync(metadata, 'utf8') : null) === storedText,
      'baseline changed after preview');
  };
  const apply = () => {
    // Recheck immediately before writing. This is not a transaction or a multi-writer lock.
    recheck();
    if (same(stored, { version: 1, identity, mode, files, targets: before }) &&
        before.every((s) => s && same(s.files, files))) return result;
    result.changed = true;
    for (let index = 0; index < locations.length; index++) {
      const destination = safePath(root, locations[index]);
      if (index === 1 && mode === 'link') {
        if (!before[index]) {
          mkdirSync(safePath(root, dirname(locations[index])), { recursive: true });
          symlinkSync(`../../.github/skills/${skill}`, destination, 'dir');
        }
        continue;
      }
      mkdirSync(destination, { recursive: true });
      for (const path of Object.keys(files)) {
        if (before[index]?.files[path] === files[path]) continue;
        const to = safePath(root, `${locations[index]}/${path}`);
        mkdirSync(dirname(to), { recursive: true });
        const data = readFileSync(join(origin, path));
        requireThat(hash(data) === files[path], `source changed: ${path}`);
        writeFileSync(to, data);
      }
    }
    const after = targetState(root, mode, locations);
    requireThat(after.every((s) => s && same(s.files, files)) && same(files, tree(origin)),
      'post-update identity mismatch; preserve files and inspect manually');
    mkdirSync(safePath(root, '.sdd'), { recursive: true });
    writeFileSync(metadata, JSON.stringify({ version: 1, identity, mode, files, targets: after }, null, 2) + '\n');
    return result;
  };
  return { result, recheck, apply };
}

export function installSkills(sources, target, options = {}) {
  const plans = [];
  try {
    requireThat(Array.isArray(sources) && sources.length > 0, 'Skill sources required');
    requireThat(new Set(sources.map((s) => s.skill)).size === sources.length, 'duplicate Skill');
    const origins = sources.map((s) => realpathSync(s.source));
    for (const { source, skill } of sources) {
      plans.push(prepareSkill(source, target, { ...options, skill }, origins));
    }
    if (plans.some((p) => !p.result.ok)) {
      return { ok: false, changed: false, incomplete: false, results: plans.map((p) => p.result),
        issues: plans.flatMap((p) => p.result.issues ?? []) };
    }
    if (options.apply) {
      for (const plan of plans) plan.recheck();
      for (const plan of plans) plan.apply();
    }
    return { ok: true, changed: plans.some((p) => p.result.changed), results: plans.map((p) => p.result) };
  } catch (error) {
    const changed = plans.some((p) => p.result.changed);
    return { ok: false, issues: [error.message], changed, incomplete: changed,
      results: plans.map((p) => p.result) };
  }
}

export function installSkill(source, target, options = {}) {
  const batch = installSkills([{ source, skill: options.skill ?? 'sdd-tdd' }], target, options);
  return batch.ok ? batch.results[0] : {
    ...batch.results[0], ok: false, baseline: batch.results[0]?.baseline ?? 'unknown',
    differences: batch.results[0]?.differences ?? [], issues: batch.issues,
    changed: batch.changed, incomplete: batch.incomplete,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [action, source, target, mode, identity, ...flags] = process.argv.slice(2);
  if (!['preview', 'apply'].includes(action) || !source || !target ||
      flags.some((f) => f !== '--adopt') || flags.length > 1) {
    console.error('usage: install.mjs preview|apply <source> <target-root> copy|link <identity> [--adopt]');
    process.exitCode = 1;
  } else {
    const result = installSkill(source, target, { mode, identity, adopt: flags.includes('--adopt'), apply: action === 'apply' });
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  }
}
