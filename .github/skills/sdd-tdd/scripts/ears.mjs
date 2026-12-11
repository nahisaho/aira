import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const NOTE = 'Checked the sentence form only against the patterns in references/interview.md (Japanese mapping is ' +
  'non-standard guidance, heuristic, may give false positives/negatives). Passing does not mean complete, correct or ' +
  'fit for purpose, and does not replace spec review, acceptance criteria/counterexamples, REQ-to-test mapping or AI approval.';
const AMBIGUOUS = [/\bappropriate(?:ly)?\b/i, /\bfast(?:er)?\b/i, /\bquick(?:ly)?\b/i, /\buser-friendly\b/i,
  /\bas (?:needed|necessary)\b/i, /\betc\b\.?/i, /適切/, /高速/, /素早/, /迅速/, /使いやすい/, /必要に応じて/, /など/];
const FINISH = /(?:し)?なければならない$/;
const PATTERNS = { when: 'event', while: 'state', where: 'optional', if: 'unwanted' };
const ONE = 'more than one response in a row (one requirement per ID)';

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());

function english(text) {
  const clauses = [];
  let rest = text;
  for (let m; (m = /^(While|When|Where|If)\b([^,]*),\s*(then\b\s*)?/i.exec(rest));) {
    if (m[1].toLowerCase() === 'if' && !m[3]) return { error: 'no EARS pattern (If needs "then")' };
    clauses.push(m[1].toLowerCase());
    rest = rest.slice(m[0].length);
  }
  const parts = rest.split(/\bshall\b/i);
  if (parts.length === 1) return { error: 'no EARS pattern (missing "shall")' };
  if (parts.length > 2) return { error: ONE };
  const subject = parts[0].replace(/^(?:the|a|an)\b/i, '').trim();
  if (!subject || /^(?:While|When|Where|If)\b/i.test(subject)) return { error: 'missing subject' };
  if (!parts[1].trim()) return { error: 'missing response' };
  return { clauses };
}

function japanese(text) {
  const clauses = [];
  let rest = text.replace(/[。.]$/, '');
  for (let m; (m = /^(.+?)(とき|場合|間)は?、\s*/.exec(rest));) {
    clauses.push(m[2] === 'とき' ? 'when' : m[2] === '間' ? 'while' : /(?:備える|有する|有効な)場合/.test(m[0]) ? 'where' : 'if');
    rest = rest.slice(m[0].length);
  }
  if (!FINISH.test(rest)) return { error: 'no EARS pattern (expected ...なければならない)' };
  if ((rest.match(/ならない/g) ?? []).length > 1 || /かつ|そして/.test(rest)) return { error: ONE };
  const m = /^(.*?)(?:は|が|も)(.*)$/.exec(rest);
  if (!m || !m[1].trim()) return { error: 'missing subject' };
  const response = m[2].replace(FINISH, '').trim();
  if (!response) return { error: 'missing response' };
  return { clauses, warning: response.includes('、') ? 'response contains "、": confirm it is a single response' : undefined };
}

export function checkRequirement(text) {
  if (!text) return { errors: ['empty requirement'], warnings: [] };
  const r = /[\u3040-\u30ff\u4e00-\u9fff]/.test(text) ? japanese(text) : english(text);
  const warnings = AMBIGUOUS.filter((re) => re.test(text)).map((re) => `ambiguous word: ${re.exec(text)[0]}`);
  if (r.warning) warnings.push(r.warning);
  if (r.error) return { errors: [r.error], warnings };
  const n = r.clauses.length;
  return { pattern: n === 0 ? 'ubiquitous' : n === 1 ? PATTERNS[r.clauses[0]] : 'complex', errors: [], warnings };
}

export function checkEars(files, { strict = false, read = (file) => readFileSync(file, 'utf8') } = {}) {
  const requirements = [];
  const skipped = [];
  const ids = new Set();
  for (const file of files) {
    read(file).split(/\r?\n/).forEach((line, index) => {
      if (!/^\s*\|\s*REQ-[A-Za-z0-9_-]+\s*\|/.test(line)) return;
      const row = cells(line);
      const where = { file, line: index + 1, id: row[0] };
      if (row.length !== 4) {
        skipped.push({ ...where, reason: 'skipped: not an EARS-form table (expected 4 columns: REQ ID | EARS要件 | 受入条件と反例 | テスト)' });
        return;
      }
      const result = checkRequirement(row[1]);
      if (ids.has(row[0])) result.errors.push(`duplicate REQ ID: ${row[0]}`);
      ids.add(row[0]);
      requirements.push({ ...where, status: result.errors.length ? 'fail' : 'pass', ...result });
    });
  }
  const sum = (key) => requirements.reduce((n, r) => n + r[key].length, 0);
  const errors = sum('errors');
  const warnings = sum('warnings');
  const empty = requirements.length === 0;
  return { ok: !empty && errors === 0 && !(strict && warnings > 0), strict, errors, warnings,
    checked: requirements.length, skippedCount: skipped.length,
    ...(empty ? { problem: 'no EARS-form requirement rows were checked; nothing is validated' } : {}),
    requirements, skipped, note: NOTE };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [action, ...rest] = process.argv.slice(2);
    const flags = rest.filter((arg) => arg.startsWith('--'));
    const files = rest.filter((arg) => !arg.startsWith('--'));
    if (action !== 'check' || files.length === 0 || flags.some((flag) => flag !== '--strict')) {
      throw new Error('usage: ears.mjs check [--strict] <spec.md> [<spec.md> ...]');
    }
    const result = checkEars(files, { strict: flags.length > 0 });
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
