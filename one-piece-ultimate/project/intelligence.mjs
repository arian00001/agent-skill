/** Project type and framework selection. Explicit user choices always win. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function analyzeProject(request = '', cwd = process.cwd()) {
  const text = String(request).toLowerCase();
  const pkgPath = join(cwd, 'package.json');
  let pkg = {};
  try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')); } catch {}
  const explicit = /\b(next\.js|nextjs|react\s*\+\s*vite|react native|jetpack compose|swiftui|android native|ios native|flutter|expo|electron|tauri|vite|react|vue|svelte|angular|nuxt|astro|remix|kotlin)\b/i.exec(request)?.[0] || null;
  const existing = [
    ['nextjs', existsSync(join(cwd, 'next.config.js')) || existsSync(join(cwd, 'next.config.mjs')) || pkg.dependencies?.next],
    ['vite', existsSync(join(cwd, 'vite.config.js')) || existsSync(join(cwd, 'vite.config.ts')) || pkg.devDependencies?.vite],
    ['expo', existsSync(join(cwd, 'app.json')) && /expo/i.test(readFileSync(join(cwd, 'app.json'), 'utf8')) || pkg.dependencies?.expo],
    ['flutter', existsSync(join(cwd, 'pubspec.yaml'))],
    ['tauri', existsSync(join(cwd, 'src-tauri'))],
    ['electron', pkg.dependencies?.electron || pkg.devDependencies?.electron],
  ].filter(([, yes]) => yes).map(([name]) => name);
  let projectType = 'web';
  if (/\b(desktop app|windows app|mac app|linux app|electron|tauri)\b/.test(text)) projectType = 'desktop';
  else if (/\b(android|ios|mobile app|phone app|react native|expo|flutter)\b/.test(text)) projectType = 'mobile';
  else if (/\b(api|backend|server|microservice)\b/.test(text) && !/website|web app/.test(text)) projectType = 'backend';
  else if (/\b(next\.js|nextjs|vite|react|vue|svelte|angular|nuxt|astro|remix|full.?stack|web app|dashboard|website|web site|landing page|portfolio)\b/.test(text)) projectType = 'web';
  else if (/\b(apps?|applications?)\b/.test(text)) projectType = 'mobile';

  let framework = null;
  let reason = '';
  if (explicit) {
    const e = explicit.toLowerCase();
    framework = e.includes('next') ? 'nextjs' : e.includes('jetpack') || e.includes('kotlin') || e.includes('android native') ? 'native-android' : e.includes('swiftui') || e.includes('ios native') ? 'native-ios' : e.includes('react native') || e.includes('expo') ? 'expo-react-native' : e.includes('vite') || e === 'react' || e.includes('react + vite') ? 'vite-react' : e.includes('flutter') ? 'flutter' : e.includes('tauri') ? 'tauri' : e.includes('electron') ? 'electron' : e;
    reason = `User explicitly requested ${explicit}; honor that choice.`;
  }
  if (!framework && existing.length) { framework = existing[0]; reason = `Preserve detected existing ${framework} project.`; }
  if (!framework) {
    if (projectType === 'mobile') { framework = 'expo-react-native'; reason = 'Cross-platform Android/iOS default for a new mobile app.'; }
    else if (projectType === 'desktop') { framework = 'tauri'; reason = 'Lightweight cross-platform desktop default; use Electron if Node-native desktop APIs are required.'; }
    else if (projectType === 'backend') { framework = 'node-typescript'; reason = 'TypeScript Node service default for a new backend.'; }
    else if (/\b(seo|server.?render|ssr|e.?commerce|content site|full.?stack|authentication|database)\b/.test(text)) { framework = 'nextjs'; reason = 'Server rendering, routing and full-stack needs favor Next.js.'; }
    else { framework = 'vite-react'; reason = 'A focused client-side experience favors React + Vite.'; }
  }
  return { project_type: projectType, framework, explicit_user_choice: Boolean(explicit), existing_frameworks: existing, reason,
    platform_targets: projectType === 'mobile' ? ['android', 'ios'] : projectType === 'desktop' ? ['windows', 'macos', 'linux'] : projectType === 'web' ? ['mobile-web', 'desktop-web'] : ['server'] };
}
