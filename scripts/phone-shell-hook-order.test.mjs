import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = readFileSync(new URL('../components/PhoneShell.tsx', import.meta.url), 'utf8');
function verifyHookOrder(code) {
  const shell = code.slice(code.indexOf('const PhoneShell: React.FC = () => {'));
  const hook = shell.indexOf('restoreCloudGenerationState(characters)');
  assert.ok(hook >= 0, 'cloud generation recovery must be retained');
  assert.equal(shell.split('restoreCloudGenerationState(characters)').length, 2);
  for (const guard of ['if (!bootDone && bootAnimationEnabled) {', 'if (!isDataLoaded) {', 'if (deploymentNotice.blocked) {', 'if (isLocked) {']) {
    const index = shell.indexOf('\n  ' + guard);
    assert.ok(index >= 0 && hook < index, 'recovery hook must precede ' + guard);
  }
  assert.ok(shell.includes('if (isDataLoaded && (bootDone || !bootAnimationEnabled) && !deploymentNotice.blocked && !isLocked)'));
}
test('PhoneShell recovery effect is registered before all startup returns', () => verifyHookOrder(source));
test('regression guard rejects a recovery hook placed after the lock screen', () => {
  const broken = source.replace('restoreCloudGenerationState(characters);', '').replace('const activeCharacter = characters.find', 'restoreCloudGenerationState(characters);\n  const activeCharacter = characters.find');
  assert.throws(() => verifyHookOrder(broken));
});
