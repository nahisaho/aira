import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { initializeDatabase, getDatabase, closeDatabase } from '../db/index.js';
import { getBaseDir, setBaseDir } from '../config/paths.js';
import { startRun } from './container-runner.js';
import { executeChat, skillUsageRulesPrefix, citationRulesSuffix, type SyncedSkillSummary } from './exec-context.js';

vi.mock('./container-runner.js', () => ({
  startRun: vi.fn(),
  stopRun: vi.fn(),
  clearSession: vi.fn(),
}));

function summary(skills: Array<{ name: string; subSkills?: string[] }>): SyncedSkillSummary {
  return {
    skills: skills.map(s => ({ name: s.name, skillPath: `/x/${s.name}`, subSkills: s.subSkills ?? [] })),
    hasCopilotInstructions: true,
    hasAgentsMd: true,
  };
}

describe('skillUsageRulesPrefix (v3.11.0 — prompt-level skill-usage rules)', () => {
  afterEach(() => { delete process.env.AIRA_SKILL_USAGE_PROMPT; });

  it('injects the rules block when the Co-Scientist suite is assigned', () => {
    const out = skillUsageRulesPrefix(summary([{ name: 'co-scientist', subSkills: ['co-scientist-data-analysis'] }]));
    expect(out).toContain('スキル使用ルール（必須）');
    expect(out).toContain('`co-scientist-literature-review` を invoke');
    expect(out.endsWith('\n')).toBe(true); // separated from the user message
  });

  it('also detects via co-scientist-* sub-skills even if the suite name differs', () => {
    const out = skillUsageRulesPrefix(summary([{ name: 'something', subSkills: ['co-scientist-academic-writing'] }]));
    expect(out).toContain('スキル使用ルール（必須）');
  });

  it('is a no-op when no Co-Scientist skill is assigned', () => {
    expect(skillUsageRulesPrefix(summary([{ name: 'spread1000-assistant', subSkills: ['spread1000-foo'] }]))).toBe('');
    expect(skillUsageRulesPrefix(summary([]))).toBe('');
  });

  it('is disabled by AIRA_SKILL_USAGE_PROMPT=off', () => {
    process.env.AIRA_SKILL_USAGE_PROMPT = 'off';
    expect(skillUsageRulesPrefix(summary([{ name: 'co-scientist', subSkills: ['co-scientist-data-analysis'] }]))).toBe('');
  });
});

describe('citationRulesSuffix (v3.15.0 — prompt-tail citation golden rule)', () => {
  afterEach(() => { delete process.env.AIRA_CITATION_SUFFIX; });

  it('appends the citation rule (English) when Co-Scientist is assigned', () => {
    const out = citationRulesSuffix(summary([{ name: 'co-scientist', subSkills: ['co-scientist-data-analysis'] }]));
    expect(out).toContain('CITATION RULE');
    expect(out).toContain('[cell:<id>]');
    expect(out).toContain('Uncited claims = 0');
    expect(out).toContain('Citation Ledger');
    // Leads with blank lines so it is separated from the user message and sits last.
    expect(out.startsWith('\n')).toBe(true);
  });

  it('also detects via co-scientist-* sub-skills', () => {
    expect(citationRulesSuffix(summary([{ name: 'x', subSkills: ['co-scientist-academic-writing'] }]))).toContain('CITATION RULE');
  });

  it('is a no-op when no Co-Scientist skill is assigned', () => {
    expect(citationRulesSuffix(summary([{ name: 'spread1000-assistant', subSkills: ['spread1000-foo'] }]))).toBe('');
    expect(citationRulesSuffix(summary([]))).toBe('');
  });

  it('is disabled by AIRA_CITATION_SUFFIX=off', () => {
    process.env.AIRA_CITATION_SUFFIX = 'off';
    expect(citationRulesSuffix(summary([{ name: 'co-scientist', subSkills: ['co-scientist-data-analysis'] }]))).toBe('');
  });
});

describe('chat prompt formatting instructions', () => {
  let tmpDir: string;
  let originalBaseDir: string;
  let projectId: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-prompt-test-'));
    originalBaseDir = getBaseDir();
    setBaseDir(tmpDir);
    vi.stubEnv('GITHUB_TOKEN', 'test-token');
    vi.mocked(startRun).mockClear();
    closeDatabase();
    await initializeDatabase();
    projectId = crypto.randomUUID();
    getDatabase().prepare('INSERT INTO projects (id, name) VALUES (?, ?)').run(projectId, 'Prompt Test');
  });

  afterEach(() => {
    closeDatabase();
    setBaseDir(originalBaseDir);
    vi.unstubAllEnvs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function runChat() {
    executeChat(projectId, '現在の質問', {
      onChunk: vi.fn(),
      onStatus: vi.fn(),
      onComplete: vi.fn(),
    });
    return vi.mocked(startRun).mock.calls.at(-1)![0];
  }

  function expectFormattingRules(prompt: string) {
    expect(prompt).toContain('Markdownの太字');
    expect(prompt).toContain('これは **重要。** です。');
    expect(prompt).toContain('結果は **29.764%** でした。');
    expect(prompt).not.toContain('**29.764%**でした。');
    expect(prompt).toContain('行頭・行末');
    expect(prompt).toContain('コード');
    expect(prompt).toContain('数式');
    expect(prompt).toContain('引用');
  }

  it('adds formatting instructions to a new session without changing the saved user message', () => {
    const options = runChat();
    expect(options.forceNewSession).toBe(true);
    expect(options.coldStartPrompt).toBeUndefined();
    expectFormattingRules(options.prompt);
    expect(getDatabase().prepare("SELECT content FROM messages WHERE role = 'user'").get()).toEqual({ content: '現在の質問' });
  });

  it('adds formatting instructions to resume and cold-start prompts before citation rules', () => {
    const db = getDatabase();
    const skillId = crypto.randomUUID();
    db.prepare("INSERT INTO skills (id, name, source_type, skill_path, status) VALUES (?, ?, 'local', ?, 'available')")
      .run(skillId, 'co-scientist', tmpDir);
    db.prepare('INSERT INTO project_skills (project_id, skill_id) VALUES (?, ?)').run(projectId, skillId);
    db.prepare("INSERT INTO messages (id, project_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)")
      .run(crypto.randomUUID(), projectId, '以前の回答', '2020-01-01 00:00:00');
    db.prepare("INSERT INTO messages (id, project_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)")
      .run(crypto.randomUUID(), projectId, '現在の質問', '2020-01-02 00:00:00');

    const options = runChat();
    expect(options.forceNewSession).toBe(false);
    expect(options.prompt).not.toContain('以前の回答');
    expect(options.coldStartPrompt).toContain('以前の回答');
    for (const prompt of [options.prompt, options.coldStartPrompt!]) {
      expectFormattingRules(prompt);
      expect(prompt.indexOf('Markdownの太字')).toBeLessThan(prompt.indexOf('CITATION RULE'));
      expect(prompt).toContain('スキル使用ルール（必須）');
    }
  });
});
