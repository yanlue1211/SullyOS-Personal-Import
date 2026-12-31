import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, renameSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { decideScope, pathDomain, changedFilesForPullRequest, resolveScope } from './ci-pr-scope.mjs';

const all = [
  'interweave-verify', 'personal-stable-floating-settings', 'personal-stable-library-worldbook',
  'personal-upstream-batch2', 'personal-upstream-batch3', 'personal-upstream-batch4',
  'personal-upstream-stickers', 'worldbook-deletion-verify', 'personal-taobao-verify',
];
const log = 'personal-maintenance/更新日志.md';
const full = (suite, paths) => decideScope(suite, paths).runFull;
const selected = paths => all.filter(suite => full(suite, paths));

test('specific isolated hair/studio changes retain relevant wardrobe/startup and skip unrelated checks', () => {
  for (const path of ['components/desktopPet/PetStudio.tsx', 'public/like520/vector-studio/geometry.js', 'components/desktopPet/studioTide.css']) {
    assert.deepEqual(selected([path, log]), ['personal-upstream-batch2', 'personal-upstream-batch3']);
    assert.equal(full('worldbook-deletion-verify', [path, log]), false);
  }
});
test('independently covered app UI changes retain related suites; maintenance log is not its own trigger', () => {
  assert.deepEqual(selected(['apps/InterweaveApp.tsx', log]), [
    'interweave-verify', 'personal-stable-library-worldbook', 'personal-upstream-batch4', 'worldbook-deletion-verify',
  ]);
  assert.deepEqual(selected(['apps/TaobaoStorefront.tsx', log]), ['personal-taobao-verify']);
  assert.deepEqual(selected(['apps/YueqiApp.tsx', 'apps/YueqiApp.css', log]), [
    'personal-stable-floating-settings', 'personal-upstream-batch2',
  ]);
  assert.deepEqual(selected(['apps/YiyuApp.tsx', log]), []);
  assert.deepEqual(selected([log]), []);
});
test('core and ambiguous changes retain every check, regardless of additional isolated changes', () => {
  for (const path of [
    'utils/db.ts', 'utils/worldbookDeletion.ts', 'utils/context.ts', 'types.ts', 'context/OSContext.tsx',
    'hooks/useChatAI.ts', 'worker/amsg/src/index.ts', 'package.json', 'pnpm-lock.yaml', 'vite.config.ts',
    'features/personal/appearance.tsx', 'features/yiyu/protocol.ts', 'components/chat/ChatInputArea.tsx',
    'components/desktopPet/DesktopPetStage.tsx', 'utils/desktopPet/runtime.ts', 'utils/backupRoundtrip.test.ts',
    'scripts/prepare-pr-browser.sh', 'scripts/ci-pr-scope.mjs', 'scripts/ci-pr-scope.test.mjs',
    '.github/workflows/interweave-verify.yml', 'apps/NewThing.tsx', 'apps/YiyuApp.tsx.extra',
    'components/novel/../Chat.tsx', '.',
  ]) assert.deepEqual(selected([path, 'apps/YiyuApp.css', log]), all, path);
  assert.deepEqual(selected(['apps/YiyuApp.css', 'apps/YueqiApp.css', log]), all, 'cross-surface');
  assert.deepEqual(selected([]), all);
  assert.deepEqual(selected(null), all);
  assert.equal(full('personal-upstream-integration-ci', ['apps/YiyuApp.css', log]), true);
});
test('manual and invalid event/checkout are full fallback', () => {
  for (const suite of all) {
    assert.equal(resolveScope({ suite, eventName: 'workflow_dispatch' }).runFull, true);
    assert.equal(resolveScope({ suite, eventName: 'pull_request', eventPath: '/nonexistent-event' }).runFull, true);
  }
  assert.equal(pathDomain('apps//YiyuApp.css'), null);
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'sully-ci-scope-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (path, content) => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), content); };
  git('init', '-b', 'base');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'CI fixture');
  git('config', 'commit.gpgsign', 'false');
  for (const path of ['apps/YiyuApp.css', 'apps/YueqiApp.css', 'utils/db.ts', log]) write(path, 'base\n');
  git('add', '.'); git('commit', '-m', 'base');
  const base = git('rev-parse','HEAD');
  git('checkout','-b','candidate');
  const commit = message => { git('add', '-A'); git('commit', '-m', message); };
  const merge = () => {
    const head = git('rev-parse','HEAD');
    git('checkout','base'); git('merge','--no-ff','--no-edit','candidate');
    return { pull_request: { base: { sha: base }, head: { sha: head } } };
  };
  return { cwd, git, write, commit, merge, base };
}

test('real synthetic merge uses all commits, exact parent SHAs and actual changed paths', t => {
  const f = fixture(t);
  f.write('apps/YiyuApp.css','color: green'); f.commit('UI');
  f.write('utils/db.ts','shared'); f.commit('older shared change');
  f.write(log,'record'); f.commit('only log in latest commit');
  const event = f.merge();
  const args = { eventName: 'pull_request', event, cwd: f.cwd };
  const paths = changedFilesForPullRequest(args);
  assert.deepEqual(new Set(paths), new Set(['apps/YiyuApp.css','utils/db.ts',log]));
  assert.deepEqual(selected(paths), all);
  const stale = { pull_request: { ...event.pull_request, base: { sha: 'a'.repeat(40) } } };
  assert.equal(changedFilesForPullRequest({ ...args, event: stale }), null);
  assert.equal(changedFilesForPullRequest({ ...args, eventName: 'push' }), null);
});
test('exact two-parent shallow merge and CLI emit NOT APPLICABLE for an isolated existing file', t => {
  const f = fixture(t);
  f.write('apps/YiyuApp.css','color: pink'); f.commit('UI'); f.write(log,'record'); f.commit('log');
  const event = f.merge();
  const shallow = mkdtempSync(join(tmpdir(), 'sully-ci-shallow-'));
  t.after(() => rmSync(shallow, { recursive: true, force: true }));
  execFileSync('git', ['clone','--quiet','--depth=2','--branch','base','file://' + f.cwd,shallow]);
  assert.deepEqual(selected(changedFilesForPullRequest({ eventName:'pull_request',event,cwd:shallow })), []);
  const eventPath = join(shallow, 'event.json'), output = join(shallow, 'output.txt');
  writeFileSync(eventPath, JSON.stringify(event));
  const result = execFileSync(process.execPath, [resolve('scripts/ci-pr-scope.mjs'),'worldbook-deletion-verify'], {
    encoding:'utf8', cwd:shallow, env:{...process.env,GITHUB_EVENT_NAME:'pull_request',GITHUB_EVENT_PATH:eventPath,GITHUB_OUTPUT:output},
  });
  assert.match(result, /NOT APPLICABLE/u);
  assert.equal(readFileSync(output,'utf8'),'run_full=false\n');
});
for (const kind of ['addition','deletion','rename']) test('new, removed and renamed files always run full: ' + kind, t => {
  const f = fixture(t);
  if (kind === 'addition') f.write('components/novel/NewView.tsx','new');
  if (kind === 'deletion') rmSync(join(f.cwd,'apps/YiyuApp.css'));
  if (kind === 'rename') renameSync(join(f.cwd,'utils/db.ts'),join(f.cwd,'apps/NewView.tsx'));
  f.commit(kind);
  const event = f.merge();
  const paths = changedFilesForPullRequest({eventName:'pull_request',event,cwd:f.cwd});
  assert.equal(paths,null);
  assert.deepEqual(selected(paths),all);
});

test('workflows preserve original job checks and guard all heavy steps; broad verification stays unconditional', () => {
  const read = name => readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url),'utf8');
  for (const suite of all) {
    const yaml = read(suite);
    assert.ok(yaml.includes('pull_request:'),suite);
    assert.match(yaml, /fetch-depth: 2/u, suite);
    assert.ok(yaml.includes('run: node scripts/ci-pr-scope.mjs '+suite),suite);
    // Each original execution step follows the scope step and has an explicit
    // fail-open condition. Artifact upload keeps its original always() check.
    const afterScope = yaml.split('run: node scripts/ci-pr-scope.mjs '+suite+'\n')[1];
    const blocks = afterScope.split(/^      - /mu).filter(Boolean);
    assert.ok(blocks.length >= 3,suite);
    for (const block of blocks) {
      assert.match(block, /^        if: (?:always\(\) && )?steps\.scope\.outputs\.run_full != 'false'$/mu,suite+' '+block.split('\n')[0]);
    }
  }
  for (const name of [
    'personal-upstream-integration-ci','personal-upstream-batch1','personal-final-release-verify',
    'personal-maintenance-log-check','deploy-pages','audio-port-build','deploy-cloudflare-worker',
  ]) assert.doesNotMatch(read(name), /steps\.scope\.outputs/u,name);
  assert.ok(read('personal-upstream-integration-ci').includes('node --test scripts/ci-pr-scope.test.mjs'));
  assert.match(read('song-archive-verify'), /apps\/SongArchive\.css/u);
  assert.match(read('workroom-format-verify'), /apps\/WorkroomApp\.css/u);
  const pet = read('personal-pet-studio-verify');
  for (const source of ['face-import','layering','artwork','drag','mount']) {
    assert.ok(pet.includes('scripts/test-pet-' + source + '.mjs'), source);
  }
  assert.ok(pet.includes('public/like520/vector-studio/**'));
});
