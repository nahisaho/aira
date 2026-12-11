import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inside, isObject, nonempty, snapshot, validId } from './evidence.mjs';
import { checkBinding, requireThat } from './contract.mjs';

export function checkTdd(root, record) {
  try {
    requireThat(isObject(record) && ['feature', 'bugfix', 'refactor'].includes(record.kind) &&
      Array.isArray(record.events) && record.events.length === 2, 'invalid TDD record');
    const [first, green] = record.events;
    for (const e of record.events) {
      requireThat(isObject(e) && validId(e.test) && nonempty(e.command) && e.executed === true &&
        e.skipped === 0 && e.otherFailures === 0 && Number.isSafeInteger(e.assertionFailures) &&
        e.assertionFailures >= 0 && Number.isSafeInteger(e.start) && Number.isSafeInteger(e.end) &&
        e.start >= 0 && e.end >= e.start && isObject(e.testInputs) &&
        Object.keys(e.testInputs).length > 0, 'invalid/unexecuted/skipped/error event');
    }
    const pass = (e) => e.status === 'pass' && e.exitCode === 0 && e.assertionFailures === 0;
    requireThat(first.end <= green.start && green.phase === 'green' && pass(green), 'invalid order/Green');
    if (record.kind === 'refactor') {
      requireThat(first.phase === 'baseline' && pass(first), 'refactor requires Green baseline');
    } else {
      requireThat(first.phase === 'red' && first.status === 'fail' &&
        Number.isSafeInteger(first.exitCode) && first.exitCode > 0 && first.assertionFailures > 0,
      'Red must be assertion failure, not setup/compile/skip');
    }
    requireThat(first.test === green.test && first.command === green.command, 'changed test/command');
    const paths = Object.keys(green.testInputs);
    const current = snapshot(root, paths);
    requireThat(Object.keys(first.testInputs).length === paths.length &&
      paths.every((p) => first.testInputs[p] === current[p] && green.testInputs[p] === current[p] &&
        record.inputs.includes(p)), 'changed/stale/missing test inputs');
    checkBinding(root, record);
    return { ok: true, issues: [] };
  } catch (error) {
    return { ok: false, issues: [error.message] };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [action, file, ...extra] = process.argv.slice(2);
    requireThat(action === 'check' && file && extra.length === 0, 'usage: tdd.mjs check <record.json>');
    const result = checkTdd(process.cwd(), JSON.parse(readFileSync(inside(process.cwd(), file))));
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
