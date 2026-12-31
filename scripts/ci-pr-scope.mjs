// Scope only independent, explicitly audited surfaces. The default is full coverage.
// This is a step gate, not an event/job gate: existing workflow and check names remain.
import { execFileSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const bookkeeping = new Set([
  'personal-maintenance/更新日志.md',
  'personal-maintenance/当前开发状态.md',
  'personal-maintenance/作者更新同步台账.md',
]);

// These are local screen/fixture paths with an existing feature-specific check;
// feature implementations, shared styles/components, context, DB, Worker etc.
// remain deliberately unclassified. Adding an owner requires a coverage review.
const owners = [
  ['pet-studio', /^(?:public\/like520\/vector-studio\/.+|components\/desktopPet\/(?:PetStudio\.tsx|studioTide\.css|studioShell\.css)|scripts\/test-pet-(?:artwork|face-import|layering|drag|mount)\.mjs|utils\/desktopPet\/(?:studioExport|faceContours|rigMeasurement|hideFace)\.test\.ts)$/u],
  ['interweave', /^(?:apps\/InterweaveApp\.(?:tsx|css)|scripts\/test-interweave(?:-entities)?\.mjs|test\/fixtures\/interweave[^/]*\.(?:html|tsx?))$/u],
  ['moments', /^(?:apps\/MomentsApp\.tsx|apps\/moments\.css)$/u],
  ['novel', /^(?:apps\/NovelApp\.tsx|components\/novel\/.+|scripts\/novel-(?:upgrade|redesign)-browser-check\.mjs|test\/fixtures\/novel-(?:upgrade|redesign)[^/]*\.(?:html|tsx?))$/u],
  ['starwish', /^(?:apps\/StarwishApp\.(?:tsx|css)|scripts\/test-starwish(?:-invitation|-scene)?\.mjs|test\/fixtures\/starwish[^/]*\.(?:html|tsx?))$/u],
  ['yiyu', /^(?:apps\/YiyuApp\.(?:tsx|css)|scripts\/test-yiyu(?:-doodle|-isolation)?\.mjs|test\/fixtures\/yiyu[^/]*\.(?:html|tsx?))$/u],
  ['yueqi', /^(?:apps\/YueqiApp\.(?:tsx|css)|scripts\/yueqi-browser-check\.mjs|test\/fixtures\/yueqi-browser[^/]*\.(?:html|tsx?))$/u],
  ['tapnest', /^(?:apps\/TapNestApp\.(?:tsx|css)|components\/tapnest\/.+|scripts\/test-tapnest-(?:ui|player)\.mjs|test\/fixtures\/tapnest[^/]*\.(?:html|tsx?))$/u],
  ['song', /^(?:apps\/SongwritingApp\.tsx|apps\/SongArchiveApp\.tsx|apps\/SongArchive\.css)$/u],
  ['workroom', /^apps\/WorkroomApp\.(?:tsx|css)$/u],
  ['commerce', /^apps\/(?:TaobaoStorefront\.tsx|MeituanStorefront\.tsx|meituan\.css|taobao\.css|CommerceApp\.tsx)$/u],
];

// Keep related cross-surface acceptance even when a screen is independently scoped.
// No mapping is provided for the broad upstream/integration, release, or deployment
// gates: those continue to execute exactly as before.
const suites = new Map([
  ['interweave-verify', ['interweave', 'novel', 'workroom']],
  ['personal-stable-floating-settings', ['yueqi', 'tapnest']],
  ['personal-stable-library-worldbook', ['interweave', 'novel', 'workroom']],
  ['personal-upstream-batch2', ['pet-studio', 'tapnest', 'yueqi']],
  ['personal-upstream-batch3', ['pet-studio']],
  ['personal-upstream-batch4', ['interweave', 'novel', 'workroom']],
  ['personal-upstream-stickers', []],
  ['worldbook-deletion-verify', ['interweave', 'novel', 'workroom']],
  ['personal-taobao-verify', ['commerce']],
]);

export function pathDomain(path) {
  if (typeof path !== 'string' || !path || path.split('/').some(p => !p || p === '.' || p === '..')) return null;
  if (bookkeeping.has(path)) return 'bookkeeping';
  const matched = owners.filter(([, pattern]) => pattern.test(path));
  return matched.length === 1 ? matched[0][0] : null;
}

export function decideScope(suite, paths) {
  if (!suites.has(suite)) return { runFull: true, reason: 'Ungated suite', domains: [] };
  if (!Array.isArray(paths) || paths.length === 0) return { runFull: true, reason: 'Missing/empty change set', domains: [] };
  const mapped = paths.map(pathDomain);
  if (mapped.includes(null)) return { runFull: true, reason: 'Shared, unknown, or scope configuration change', domains: [] };
  const domains = [...new Set(mapped.filter(owner => owner !== 'bookkeeping'))].sort();
  // More than one isolated surface might have cross-surface effects. Keep all
  // original verification instead of guessing about their interaction.
  if (domains.length > 1) return { runFull: true, reason: 'Multiple surfaces changed', domains };
  const runFull = domains.some(domain => suites.get(suite).includes(domain));
  return { runFull, reason: runFull ? 'Related isolated surface' : 'No related surface; normal broad and feature checks remain', domains };
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
}

export function changedFilesForPullRequest({ eventName, event, cwd = process.cwd() }) {
  if (eventName !== 'pull_request') return null;
  const base = event?.pull_request?.base?.sha;
  const head = event?.pull_request?.head?.sha;
  if (![base, head].every(sha => typeof sha === 'string' && /^[0-9a-f]{40}$/u.test(sha))) return null;
  // Checkout must be the exact GitHub merge candidate, with both parents present.
  // Compare the actual merged tree with its base tree, not the last commit or
  // GitHub's limited 300-file path-filter window. A stale/mismatched checkout
  // never suppresses tests.
  const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD'], cwd).toString('ascii').trim().split(/\s+/u);
  if (parents.length !== 3 || parents[1] !== base || parents[2] !== head) return null;
  const diff = git(['diff', '--name-status', '--no-renames', '-z', base, 'HEAD', '--'], cwd);
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(diff);
  if (!decoded || !decoded.endsWith('\0')) return null;
  // Only modifications to existing paths are eligible for optimization. Added,
  // deleted, renamed, or type-changed files can change the dependency graph,
  // so run all. --no-renames exposes moves as deletion+addition.
  const entries = decoded.slice(0, -1).split('\0');
  if (entries.length % 2 !== 0) return null;
  const paths = [];
  for (let i = 0; i < entries.length; i += 2) {
    if (entries[i] !== 'M') return null;
    paths.push(entries[i + 1]);
  }
  return paths;
}

export function resolveScope({ suite, eventName, eventPath, cwd }) {
  if (eventName !== 'pull_request') return { runFull: true, reason: 'Manual/non-PR run', domains: [] };
  try {
    const event = JSON.parse(readFileSync(eventPath, 'utf8'));
    return decideScope(suite, changedFilesForPullRequest({ eventName, event, cwd }));
  } catch {
    return { runFull: true, reason: 'Unable to verify exact PR changes; full fallback', domains: [] };
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = resolveScope({
    suite: process.argv[2],
    eventName: process.env.GITHUB_EVENT_NAME,
    eventPath: process.env.GITHUB_EVENT_PATH,
  });
  console.log(`CI scope: ${result.runFull ? 'FULL' : 'NOT APPLICABLE'} — ${result.reason}${result.domains.length ? ` (${result.domains.join(', ')})` : ''}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run_full=${result.runFull}\n`);
}
