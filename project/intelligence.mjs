/** Project type and framework selection. Explicit user choices always win. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function analyzeProject(request = '', cwd = process.cwd()) {
  const text = String(request).toLowerCase();
  const pkgPath = join(cwd, 'package.json');
  let pkg = {};
  try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')); } catch {}
  const has = (name) => existsSync(join(cwd, name));
  const projectFiles = [];
  const scan = (dir, depth = 0) => {
    if (depth > 4) return;
    let entries = []; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if ([".git", "node_modules", "vendor", "target", "build", "dist", ".venv", "examples"].includes(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) scan(path, depth + 1);
      else projectFiles.push(entry.name);
    }
  };
  scan(cwd);
  const detectedLanguages = [];
  if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts') || has('gradlew') || has('mvnw') || has('src/main/java') || projectFiles.some((f) => /\.java$/.test(f))) detectedLanguages.push('java');
  if (has('pyproject.toml') || has('requirements.txt') || has('setup.py') || has('manage.py') || has('pytest.ini') || projectFiles.some((f) => /\.py$/.test(f))) detectedLanguages.push('python');
  if (has('tsconfig.json') || projectFiles.some((f) => /\.tsx?$/.test(f))) detectedLanguages.push('typescript');
  if (has('package.json') || projectFiles.some((f) => /\.(?:js|mjs|cjs|jsx)$/.test(f))) detectedLanguages.push('javascript');
  if (has('Makefile') || projectFiles.some((f) => /\.(?:sh|bash)$/.test(f))) detectedLanguages.push('shell');
  if (projectFiles.some((f) => /\.(?:bat|cmd)$/i.test(f))) detectedLanguages.push('batch');
  const languagePatterns = [
    ['java', /\bjava\b|spring boot|maven|gradle/], ['typescript', /\btypescript\b|\bts\b/],
    ['javascript', /\bjavascript\b|\bjs\b|node(?:\.js)?/], ['python', /\bpython\b|\bpy\b|django|fastapi|flask/],
    ['shell', /\bshell\b|\bbash\b|\bsh script\b|shell script/], ['batch', /\bbatch(?:file)?\b|\.bat\b|\.cmd\b/],
  ];
  const requestedLanguages = languagePatterns.filter(([, re]) => re.test(text)).map(([name]) => name);
  const explicit = /\b(next\.js|nextjs|react\s*\+\s*vite|react native|jetpack compose|swiftui|android native|ios native|flutter|expo|electron|tauri|vite|react|vue|svelte|angular|nuxt|astro|remix|kotlin|java|python|typescript|javascript|shell|bash|batch(?:file)?)\b/i.exec(request)?.[0] || null;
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
  else if (/\b(api|backend|server|microservice|cli|command.?line|script|automation)\b/.test(text) && !/website|web app/.test(text)) projectType = 'backend';
  else if (/\b(next\.js|nextjs|vite|react|vue|svelte|angular|nuxt|astro|remix|full.?stack|web app|dashboard|website|web site|landing page|portfolio)\b/.test(text)) projectType = 'web';
  else if (/\b(apps?|applications?)\b/.test(text)) projectType = 'mobile';

  let framework = null;
  let reason = '';
  if (explicit) {
    const e = explicit.toLowerCase();
    framework = e.includes('next') ? 'nextjs' : e.includes('jetpack') || e.includes('kotlin') || e.includes('android native') ? 'native-android' : e.includes('swiftui') || e.includes('ios native') ? 'native-ios' : e.includes('react native') || e.includes('expo') ? 'expo-react-native' : e.includes('vite') || e === 'react' || e.includes('react + vite') ? 'vite-react' : e.includes('flutter') ? 'flutter' : e.includes('tauri') ? 'tauri' : e.includes('electron') ? 'electron' : ['java','python','typescript','javascript','shell','bash','batch','batchfile'].includes(e) ? e.replace('batchfile','batch') : e;
    reason = `User explicitly requested ${explicit}; honor that choice.`;
  }
  if (!framework && existing.length) { framework = existing[0]; reason = `Preserve detected existing ${framework} project.`; }
  if (!framework && detectedLanguages.length === 1) { framework = detectedLanguages[0]; reason = `Use the detected ${framework} toolchain already present in the project.`; }
  if (!framework) {
    if (projectType === 'mobile') { framework = 'expo-react-native'; reason = 'Cross-platform Android/iOS default for a new mobile app.'; }
    else if (projectType === 'desktop') { framework = 'tauri'; reason = 'Lightweight cross-platform desktop default; use Electron if Node-native desktop APIs are required.'; }
    else if (projectType === 'backend') { framework = 'node-typescript'; reason = 'TypeScript Node service default for a new backend.'; }
    else if (/\b(seo|server.?render|ssr|e.?commerce|content site|full.?stack|authentication|database)\b/.test(text)) { framework = 'nextjs'; reason = 'Server rendering, routing and full-stack needs favor Next.js.'; }
    else { framework = 'vite-react'; reason = 'A focused client-side experience favors React + Vite.'; }
  }
  const verification = {
    java: ['Use ./mvnw test or ./gradlew test when a wrapper exists; otherwise use mvn test or gradle test only when installed.'],
    python: ['Prefer the project environment: python -m pytest; fall back to python -m unittest discover when pytest is not configured.'],
    typescript: ['Use the package manager indicated by the lockfile; run declared typecheck, lint, test and build scripts.'],
    javascript: ['Use the package manager indicated by the lockfile; run declared test, lint and build scripts.'],
    shell: ['Run bash -n on Bash scripts and shellcheck when installed; do not execute unknown scripts just to validate syntax.'],
    batch: ['Batch files require Windows cmd.exe; report execution unavailable on non-Windows hosts and inspect syntax without claiming a run.'],
  };
  return { project_type: projectType, framework, explicit_user_choice: Boolean(explicit), existing_frameworks: existing, detected_languages: detectedLanguages, requested_languages: requestedLanguages, verification_guidance: [...new Set([...detectedLanguages, ...requestedLanguages])].flatMap((language) => verification[language] || []), reason,
    platform_targets: projectType === 'mobile' ? ['android', 'ios'] : projectType === 'desktop' ? ['windows', 'macos', 'linux'] : projectType === 'web' ? ['mobile-web', 'desktop-web'] : ['server'] };
}
