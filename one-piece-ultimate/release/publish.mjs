/** Publishing is opt-in. Git changes are committed only after explicit approval and a secret scan. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GitRepo } from '../github/git.mjs';
const exec = promisify(execFile);
const sensitivePath = /(^|\/)(\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|jks|keystore)|id_rsa|credentials?[^/]*|secrets?[^/]*)$/i;
const secretPattern = /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{12,}|\bAIza[0-9A-Za-z_-]{30,})/;

export async function publishProject({ cwd = process.cwd(), github = false, vercel = false, approved = false } = {}) {
  if ((github || vercel) && !approved) return { ok: false, blocked: true, reason: 'Explicit user approval is required before publishing.' };
  const result = { ok: true, github: null, vercel: null };
  if (github) {
    const repo = new GitRepo({ cwd });
    if (!repo.isRepo()) result.github = { ok: false, reason: 'This folder is not a Git repository.' };
    else if (!repo.remotes().some((r) => /origin\s/.test(r))) result.github = { ok: false, reason: 'No origin remote is configured.' };
    else {
      try {
        const branch = repo.branch();
        const unsafe = repo.status().map((x) => x.path).filter((p) => p !== ".env.example" && sensitivePath.test(p));
        if (unsafe.length) throw new Error(`Refusing to publish sensitive-looking paths: ${unsafe.join(', ')}`);
        if (repo.status().length) {
          await exec('git', ['add', '-A'], { cwd, timeout: 30000 });
          const staged = await exec('git', ['diff', '--cached', '--no-ext-diff'], { cwd, timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
          if (secretPattern.test(staged.stdout || '')) throw new Error('A credential-like value was detected in the staged diff. Remove it before publishing.');
          if (String(staged.stdout || '').trim()) repo.commit('chore: update project before publish');
        }
        const r = await exec('git', ['push', '-u', 'origin', branch], { cwd, timeout: 120000 });
        result.github = { ok: true, branch, commit: repo.head(), output: String(r.stdout || '').slice(-1000) };
      } catch (e) { result.github = { ok: false, reason: String(e.stderr || e.message).slice(-1200) }; }
    }
  }
  if (vercel) {
    try {
      const who = await exec('vercel', ['whoami'], { cwd, timeout: 20000 });
      if (!String(who.stdout || '').trim()) throw new Error('Vercel identity could not be verified.');
      const deploy = await exec('vercel', ['deploy', '--prod', '--yes'], { cwd, timeout: 180000 });
      result.vercel = { ok: true, identity: String(who.stdout).trim(), output: String(deploy.stdout || '').slice(-2000) };
    } catch (e) { result.vercel = { ok: false, reason: String(e.stderr || e.message).slice(-1200), hint: 'Install the Vercel CLI, link this project and authenticate first.' }; }
  }
  result.ok = [result.github, result.vercel].filter(Boolean).every((x) => x.ok);
  return result;
}
