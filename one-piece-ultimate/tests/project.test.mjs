import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { analyzeProject } from '../project/intelligence.mjs';
import { publishProject } from '../release/publish.mjs';

test('project intelligence honors explicit framework and chooses web/mobile defaults', () => {
  assert.equal(analyzeProject('Build a website using Next.js').framework, 'nextjs');
  assert.equal(analyzeProject('Build a dashboard using Next.js', mkdtempSync(join(tmpdir(), 'op-empty-'))).framework, 'nextjs');
  assert.equal(analyzeProject('Build a simple product dashboard').framework, 'vite-react');
  assert.equal(analyzeProject('Build an Android and iOS app').framework, 'expo-react-native');
  assert.equal(analyzeProject('Build a desktop app for Windows').framework, 'tauri');
  assert.equal(analyzeProject('Create an app').project_type, 'mobile');
  assert.equal(analyzeProject('Build a web app using Next.js').project_type, 'web');
  assert.equal(analyzeProject('Build a React Native app').framework, 'expo-react-native');
});

test('project intelligence preserves an existing project framework', () => {
  const dir = mkdtempSync(join(tmpdir(), 'op-project-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { next: '15.0.0' } }));
  assert.equal(analyzeProject('Build a dashboard', dir).framework, 'nextjs');
});

test('publishing is blocked unless explicit approval is provided', async () => {
  const r = await publishProject({ github: true, approved: false });
  assert.equal(r.blocked, true);
  assert.match(r.reason, /approval/);
});


test('project test runner executes package scripts in sequence', async () => {
  const { TestRunner } = await import('../testing/runner.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'op-gates-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"', build: 'node -e "process.exit(0)"' } }));
  const result = await new TestRunner({ cwd: dir }).project();
  assert.equal(result.ok, true);
  assert.deepEqual(result.gates.map((x) => x.gate), ['test', 'build']);
});


test('offline planner routes mobile app work to the app developer', async () => {
  const { create } = await import('../core/providers/offline.mjs');
  const provider = create();
  const result = await provider.chat({ messages: [{ role: 'system', content: 'Plan and decompose this request into a task graph.' }, { role: 'user', content: 'Request: Plan this request: Create an app with login\n\nProject selection: {}' }] });
  const plan = JSON.parse(result.text);
  assert.ok(plan.tasks.some((task) => task.role === 'app_developer'));
});


test('approved GitHub publishing pushes a committed branch to origin', async () => {
  const local = mkdtempSync(join(tmpdir(), 'op-git-local-'));
  const remote = mkdtempSync(join(tmpdir(), 'op-git-remote-'));
  execFileSync('git', ['init', '-q', local]);
  execFileSync('git', ['init', '--bare', '-q', remote]);
  execFileSync('git', ['config', 'user.email', 'onepiece@example.test'], { cwd: local });
  execFileSync('git', ['config', 'user.name', 'One Piece Test'], { cwd: local });
  writeFileSync(join(local, 'README.md'), 'ready');
  execFileSync('git', ['add', 'README.md'], { cwd: local });
  execFileSync('git', ['commit', '-m', 'test publish'], { cwd: local, stdio: 'ignore' });
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: local });
  writeFileSync(join(local, 'app.txt'), 'new project content');
  const result = await publishProject({ cwd: local, github: true, approved: true });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.github.ok, true);
  assert.ok(result.github.commit);
});

test('orchestrator runs a bounded debugger repair cycle after failed project gates', async () => {
  const { Orchestrator } = await import('../core/orchestrator.mjs');
  const { ProviderRegistry } = await import('../core/providers/index.mjs');
  const { ROLES } = await import('../agents/registry.mjs');
  const { Sandbox } = await import('../engines/sandbox.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'op-repair-'));
  const sandbox = new Sandbox({ root: dir });
  const registry = new ProviderRegistry({ order: [] });
  const calls = [];
  const runner = { run: async (role) => { calls.push(role); return { ok: true, role, output: 'completed', steps: 1, verdict: 'ok' }; } };
  let verifies = 0;
  const testRunner = { project: async () => (++verifies === 1 ? { ok: false, exit_code: 1, command: 'npm run build', stderr: 'build failed' } : { ok: true, exit_code: 0, command: 'npm run build', stdout: 'build passed' }) };
  const orchestrator = new Orchestrator({ config: { limits: { max_tasks: 8, max_concurrency: 1, max_retries: 0, max_repair_cycles: 1 }, routing: { classify: { code: ['frontend'] } } }, registry, runner, sandbox, testRunner, roles: ROLES });
  const result = await orchestrator.run('Build a small code feature');
  assert.equal(result.report.verification.ok, true);
  assert.deepEqual(result.report.verification.repairs.length, 1);
  assert.ok(calls.includes('debugger'));
});


test('approved publishing refuses environment secret files', async () => {
  const local = mkdtempSync(join(tmpdir(), 'op-git-secret-'));
  const remote = mkdtempSync(join(tmpdir(), 'op-git-secret-remote-'));
  execFileSync('git', ['init', '-q', local]);
  execFileSync('git', ['init', '--bare', '-q', remote]);
  execFileSync('git', ['config', 'user.email', 'onepiece@example.test'], { cwd: local });
  execFileSync('git', ['config', 'user.name', 'One Piece Test'], { cwd: local });
  writeFileSync(join(local, 'README.md'), 'ready');
  execFileSync('git', ['add', 'README.md'], { cwd: local });
  execFileSync('git', ['commit', '-m', 'initial'], { cwd: local, stdio: 'ignore' });
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: local });
  writeFileSync(join(local, '.env'), 'API_TOKEN=should-not-publish');
  const result = await publishProject({ cwd: local, github: true, approved: true });
  assert.equal(result.ok, false);
  assert.match(result.github.reason, /sensitive-looking paths/);
});
