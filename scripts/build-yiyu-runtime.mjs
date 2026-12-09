import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
export async function buildYiyuRuntime(write = true) {
  const result = await build({ entryPoints: ['features/yiyu/themeWorker.ts'], outfile: 'features/yiyu/themeWorker.bundle.js',
    bundle: true, minify: true, format: 'iife', platform: 'browser', target: 'chrome114', write: false,
    metafile: true, legalComments: 'inline' });
  // Preserve the licenses of every actual bundled dependency, including the
  // detached DOM's parser/selector dependencies. No unrelated dependency tree.
  const notices = new Map();
  for (const input of Object.keys(result.metafile.inputs)) {
    if (!input.includes('node_modules/')) continue;
    let dir = dirname(resolve(input));
    while (dir !== dirname(dir)) {
      if (existsSync(resolve(dir, 'package.json'))) {
        const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
        if (!notices.has(pkg.name)) {
          const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT', 'license', 'license.txt'].find(name => existsSync(resolve(dir, name)));
          if (!file) throw Error('Bundled dependency needs license notice: ' + pkg.name);
          notices.set(pkg.name, pkg.name + '@' + pkg.version + '\n' + readFileSync(resolve(dir, file), 'utf8'));
        }
        break;
      }
      dir = dirname(dir);
    }
  }
  const banner = '/*! Bundled dependency notices:\n' + [...notices.values()].sort().join('\n\n').replace(/\*\//g, '* /') + '\n*/\n';
  const text = banner + result.outputFiles[0].text;
  if (write) writeFileSync('features/yiyu/themeWorker.bundle.js', text);
  return text;
}
if (basename(process.argv[1] || '') === 'build-yiyu-runtime.mjs') await buildYiyuRuntime();
