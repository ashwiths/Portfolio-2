import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const GITHUB_USERNAME = process.env.GITHUB_USERNAME || 'ashwiths';
const BENTO_CATEGORIES_PATH = path.resolve(ROOT_DIR, 'src/data/bentoCategories.json');
const REPOS_JSON_PATH = path.resolve(ROOT_DIR, 'src/assets/repos.json');
const DRY_RUN = process.argv.includes('--dry-run');

/**
 * Non-project, profile, classroom, or self-referencing repositories
 * that should not be added as portfolio cards.
 */
const IGNORED_REPOS = new Set([
  'ashwiths',
  'Ashil',
  'Portfolio-2',
]);

/**
 * Canonical portfolio display names for repositories whose brand name
 * differs from the GitHub repository slug (or twin/companion repos).
 */
const REPO_ALIASES = {
  'Upload-Malware-Scanner': 'MalwareScan',
  Streamdrop: 'AshDrop',
  Typekey: 'TypeMaster',
  Goodthing: 'Heal & Play',
  donate: 'Heal & Play',
  'Custom-Switcher-AG': 'Custom Switcher',
  'Chrome-switch-exe': 'ChromeSwitch',
  'AAA-isolution': 'AAA isolutions',
  'AAA-isolution-landingpage': 'AAA isolutions',
  Passion_student_AI_Tutor: 'Passion AI Tutor',
  Passion_Student_AI_Tutor_Hackthon: 'Passion AI Tutor',
  'civic-main': 'Civic Platform',
  'marker-detection-app': 'Marker Detection',
  'GenAI-Malware-Detection': 'GenAI Malware Detection',
  'student-feedback-automation': 'Student Feedback Automation',
  'slooze-backend': 'Slooze Backend',
  'null-project': 'Null Project',
  'null-media': 'Null Media',
  'admit-dashboard': 'Admit Dashboard',
  'code-alpa-1': 'CodeAlpha Portfolio',
  'Trip-planing': 'Trip Planner',
  tracker: 'Expense Tracker',
  linkdownload: 'LinkDownload',
  'landing--custon-': 'Custon Landing',
  'Shortcut-landing': 'ChromeSwitch Landing',
  Portfolio: 'Portfolio v1',
  Devkit: 'DevKit',
  Projecthub: 'ProjectHub',
  sheethub: 'SheetHub',
  fontpair: 'FontPair',
  Terminalhub: 'TerminalHub',
  undergradsmedia: 'UnderGradsMedia',
  Taskapp: 'Taskapp',
  'USB-guard': 'USB Guard',
  'USB-LANDING-PAGE': 'USB Guard',
};

function normalizeKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

function buildGitHubHeaders() {
  const headers = {
    'User-Agent': 'portfolio-2-github-sync',
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: buildGitHubHeaders() });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub request failed (${res.status}) for ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchRawText(owner, repo, branch, filePath) {
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'portfolio-2-github-sync' },
  });
  if (!res.ok) return null;
  return res.text();
}

async function fetchAllPublicRepos(username) {
  const repos = [];
  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=updated&page=${page}`;
    const batch = await fetchJson(url);
    if (!Array.isArray(batch) || batch.length === 0) break;
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.filter((repo) => !repo.private);
}

function tryParseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function inspectRepoSignals(repo) {
  const branch = repo.default_branch || 'main';
  const owner = repo.owner?.login || GITHUB_USERNAME;

  let rootEntries = [];
  try {
    const contents = await fetchJson(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/contents`
    );
    if (Array.isArray(contents)) {
      rootEntries = contents;
    }
  } catch {
    // Continue with raw.githubusercontent.com probes if API contents rate-limits or repo is empty.
  }

  const rootDirs = rootEntries.filter((entry) => entry.type === 'dir').map((entry) => entry.name);
  const rootFiles = rootEntries.map((entry) => entry.name.toLowerCase());

  const pkgCandidates = new Set([
    'package.json',
    'frontend/package.json',
    'client/package.json',
    'Frontend/package.json',
    'my-app/package.json',
    'app/package.json',
    'web/package.json',
    'backend/package.json',
    'server/package.json',
    'Server/package.json',
    'extension/package.json',
    ...rootDirs.map((dir) => `${dir}/package.json`),
  ]);

  const manifestCandidates = new Set([
    'manifest.json',
    'extension/manifest.json',
    'chrome-account-switcher/extension/manifest.json',
    'public/manifest.json',
    ...rootDirs.map((dir) => `${dir}/manifest.json`),
  ]);

  const appJsonCandidates = new Set([
    'app.json',
    'Frontend/app.json',
    'mobile-expo/app.json',
    ...rootDirs.map((dir) => `${dir}/app.json`),
  ]);

  const [
    pkgTexts,
    manifestTexts,
    appJsonTexts,
    tauriConf,
    cargoToml,
    requirementsTxt,
    pyprojectToml,
    readmeUpper,
    readmeLower,
  ] = await Promise.all([
    Promise.all([...pkgCandidates].map((p) => fetchRawText(owner, repo.name, branch, p))),
    Promise.all([...manifestCandidates].map((p) => fetchRawText(owner, repo.name, branch, p))),
    Promise.all([...appJsonCandidates].map((p) => fetchRawText(owner, repo.name, branch, p))),
    fetchRawText(owner, repo.name, branch, 'src-tauri/tauri.conf.json'),
    fetchRawText(owner, repo.name, branch, 'src-tauri/Cargo.toml'),
    fetchRawText(owner, repo.name, branch, 'requirements.txt'),
    fetchRawText(owner, repo.name, branch, 'pyproject.toml'),
    fetchRawText(owner, repo.name, branch, 'README.md'),
    fetchRawText(owner, repo.name, branch, 'readme.md'),
  ]);

  const parsedPackages = pkgTexts.map(tryParseJson).filter(Boolean);
  const parsedManifests = manifestTexts.map(tryParseJson).filter(Boolean);
  const parsedAppJsons = appJsonTexts.map(tryParseJson).filter(Boolean);

  const deps = new Set();
  let hasVsCodeEngine = false;
  for (const pkg of parsedPackages) {
    if (pkg.engines?.vscode) hasVsCodeEngine = true;
    for (const key of Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) })) {
      deps.add(key.toLowerCase());
    }
  }

  return {
    language: (repo.language || '').toLowerCase(),
    topics: (repo.topics || []).map((t) => t.toLowerCase()),
    description: (repo.description || '').toLowerCase(),
    homepage: (repo.homepage || '').trim(),
    rootFiles,
    deps,
    hasVsCodeEngine,
    parsedManifests,
    parsedAppJsons,
    hasTauri: Boolean(tauriConf || cargoToml || rootFiles.includes('src-tauri')),
    pythonMeta: `${requirementsTxt || ''}\n${pyprojectToml || ''}`.toLowerCase(),
    readme: (readmeUpper || readmeLower || '').toLowerCase(),
  };
}

function classifyRepo(repo, signals) {
  const combinedText = [
    repo.name.toLowerCase(),
    signals.description,
    signals.readme.slice(0, 3000),
    signals.topics.join(' '),
  ].join('\n');

  const hasDep = (...names) => names.some((n) => signals.deps.has(n));

  // 1. IDE / Antigravity / VS Code Extensions
  if (
    signals.hasVsCodeEngine ||
    hasDep('@types/vscode', '@vscode/vsce', 'vscode') ||
    /\b(antigravity extension|vs code extension|vscode extension|open vsx)\b/.test(combinedText)
  ) {
    return 'ANTIGRAVITY EXTENSION';
  }

  // 2. Chrome / Browser Extensions
  const hasChromeExtensionManifest = signals.parsedManifests.some(
    (m) =>
      (m.manifest_version === 2 || m.manifest_version === 3) &&
      (m.permissions || m.action || m.browser_action || m.background)
  );
  if (
    hasChromeExtensionManifest ||
    /\b(chrome extension|manifest v3|browser extension)\b/.test(combinedText)
  ) {
    return 'CHROME EXTENSION';
  }

  // 3. Windows / Native Desktop Applications
  const hasCSharpDesktop =
    signals.language === 'c#' ||
    signals.rootFiles.some((f) => f.endsWith('.csproj') || f.endsWith('.sln') || f === 'build-installer.ps1');
  if (
    signals.hasTauri ||
    hasDep('@tauri-apps/api', '@tauri-apps/cli', 'electron', 'electron-builder') ||
    hasCSharpDesktop ||
    /\b(tauri|windows application|windows desktop|wpf|winforms|nsis)\b/.test(combinedText)
  ) {
    return 'WINDOWS APPLICATION';
  }

  // 4. React Native / Mobile Apps
  const hasExpoConfig = signals.parsedAppJsons.some((a) => Boolean(a.expo));
  if (
    hasExpoConfig ||
    hasDep('react-native', 'expo', 'expo-router', 'react-native-vision-camera') ||
    /\b(react native|react-native|expo|android apk)\b/.test(combinedText)
  ) {
    return 'REACT NATIVE';
  }

  // 5. React / Frontend Web Architecture (explicit frontend framework dependencies)
  if (hasDep('react', 'react-dom', 'next', '@vitejs/plugin-react', '@vitejs/plugin-react-swc')) {
    return 'REACT ARCHITECTURE';
  }

  // 6. AI, ML & Workflow Automation
  if (
    signals.language === 'python' ||
    signals.language === 'jupyter notebook' ||
    hasDep('@google/generative-ai', '@google/genai', 'openai', 'langchain') ||
    /(scikit-learn|sklearn|pandas|tensorflow|torch|joblib|isolationforest)/.test(signals.pythonMeta) ||
    /\b(machine learning|malware detection|no-code automation|automation|make \(integromat\)|airtable)\b/.test(
      combinedText
    )
  ) {
    return 'AI & AUTOMATION';
  }

  // 7. Backend & Systems
  if (
    hasDep('express', 'fastify', '@nestjs/core', 'mongoose', 'prisma', 'pg', 'mysql2', 'koa', 'hono') ||
    ['go', 'java', 'rust', 'php', 'ruby'].includes(signals.language) ||
    /\b(backend|rest api|express|graphql|microservice)\b/.test(combinedText)
  ) {
    return 'BACKEND & SYSTEMS';
  }

  // 8. React / Frontend Web Architecture (README/topic fallback when no package.json was found)
  if (/\b(react|next\.js|nextjs|vite|frontend)\b/.test(combinedText)) {
    return 'REACT ARCHITECTURE';
  }

  // 9. UI/UX Design
  if (/\b(figma|design system|ui\/ux|wireframe|prototype)\b/.test(combinedText)) {
    return 'UI/UX DESIGN';
  }

  // Sensible fallback based on language / deployment
  if (signals.homepage.startsWith('http') || ['javascript', 'typescript', 'html', 'css'].includes(signals.language)) {
    return 'REACT ARCHITECTURE';
  }
  if (signals.language === 'python') {
    return 'AI & AUTOMATION';
  }
  return 'BACKEND & SYSTEMS';
}

function isValidHttpUrl(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.hostname.includes('localhost');
  } catch {
    return false;
  }
}

function resolveProjectUrl(repo) {
  if (isValidHttpUrl(repo.homepage)) {
    return repo.homepage.trim();
  }
  return repo.html_url;
}

function formatDisplayName(repoName) {
  if (REPO_ALIASES[repoName]) {
    return REPO_ALIASES[repoName];
  }
  return repoName
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => {
      if (!word) return '';
      if (/[A-Z]/.test(word.slice(1)) || word === word.toUpperCase()) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function isRepoAlreadyInPortfolio(repo, categories) {
  const aliasName = REPO_ALIASES[repo.name];
  const candidateNames = new Set([normalizeKey(repo.name)]);
  if (aliasName) {
    candidateNames.add(normalizeKey(aliasName));
  }

  const candidateUrls = new Set([normalizeUrl(repo.html_url)]);
  if (isValidHttpUrl(repo.homepage)) {
    candidateUrls.add(normalizeUrl(repo.homepage));
  }

  for (const category of categories) {
    for (const item of category.items || []) {
      if (typeof item !== 'object' || !item) continue;
      if (candidateNames.has(normalizeKey(item.name))) {
        return true;
      }
      if (item.url && candidateUrls.has(normalizeUrl(item.url))) {
        return true;
      }
    }
  }
  return false;
}

function insertProjectItem(category, newItem) {
  const items = category.items || [];
  const exists = items.some(
    (entry) => typeof entry === 'object' && entry && normalizeKey(entry.name) === normalizeKey(newItem.name)
  );
  if (exists) return false;

  // Keep linked project objects grouped before trailing plain-string tech tags
  let insertIndex = items.length;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (typeof items[i] === 'object' && items[i] !== null) {
      insertIndex = i + 1;
      break;
    }
    if (i === 0) {
      insertIndex = 0;
    }
  }

  items.splice(insertIndex, 0, newItem);
  category.items = items;
  return true;
}

async function main() {
  const categories = JSON.parse(await fs.readFile(BENTO_CATEGORIES_PATH, 'utf8'));
  const existingReposRaw = await fs.readFile(REPOS_JSON_PATH, 'utf8');
  const repos = await fetchAllPublicRepos(GITHUB_USERNAME);

  const sortedRepos = [...repos].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
  );

  const added = [];
  for (const repo of sortedRepos) {
    if (repo.fork || repo.archived || repo.size === 0 || IGNORED_REPOS.has(repo.name)) {
      continue;
    }
    if (isRepoAlreadyInPortfolio(repo, categories)) {
      continue;
    }

    const signals = await inspectRepoSignals(repo);
    const targetCategoryTitle = classifyRepo(repo, signals);
    const targetCategory = categories.find((cat) => cat.title === targetCategoryTitle);

    if (!targetCategory) {
      console.warn(`Skipping ${repo.name}: target category "${targetCategoryTitle}" not found.`);
      continue;
    }

    const item = {
      name: formatDisplayName(repo.name),
      url: resolveProjectUrl(repo),
    };

    if (insertProjectItem(targetCategory, item)) {
      added.push({ repo: repo.name, category: targetCategoryTitle, item });
    }
  }

  const nextCategoriesJson = `${JSON.stringify(categories, null, 2)}\n`;
  const nextReposJson = `${JSON.stringify(sortedRepos, null, 2)}\n`;
  const existingCategoriesRaw = await fs.readFile(BENTO_CATEGORIES_PATH, 'utf8');

  const categoriesChanged = nextCategoriesJson !== existingCategoriesRaw;
  const reposChanged = nextReposJson !== existingReposRaw;

  if (!DRY_RUN) {
    if (categoriesChanged) {
      await fs.writeFile(BENTO_CATEGORIES_PATH, nextCategoriesJson, 'utf8');
    }
    if (reposChanged) {
      await fs.writeFile(REPOS_JSON_PATH, nextReposJson, 'utf8');
    }
  }

  console.log(`Fetched ${sortedRepos.length} public repositories for "${GITHUB_USERNAME}".`);
  if (added.length > 0) {
    console.log(`Added ${added.length} new project(s)${DRY_RUN ? ' (dry-run)' : ''}:`);
    for (const entry of added) {
      console.log(`  - ${entry.repo} -> [${entry.category}] ${entry.item.name} (${entry.item.url})`);
    }
  } else {
    console.log('No missing portfolio categories/projects to add.');
  }
  console.log(`repos.json ${reposChanged ? (DRY_RUN ? 'would update' : 'updated') : 'is already up to date'}.`);
}

export {
  classifyRepo,
  formatDisplayName,
  insertProjectItem,
  inspectRepoSignals,
  isRepoAlreadyInPortfolio,
  resolveProjectUrl,
};

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
