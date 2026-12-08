import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 角色的见面背景（characters.dateBackground）存的是 `blobref:` 令牌（见 utils/blobRef.ts），
// 二进制在 IndexedDB 里。令牌直接塞进裸 <img src> / CSS url() 就是一张裂图，所以：
//   · 场景布置页的预览底图和缩略图分别走 useBlobRefUrl / TokenImg；
//   · 查手机/人格模拟保留自己的底色，不读取见面场景背景；
//   · 上传时用 processImageToBlob + putImageBlob 产出令牌，别再写回 base64
//     （写端漏改的话，用户新设的背景又变成几 MB 的 data URL 塞在角色行里）。
const settingsSource = readFileSync(path.resolve(__dirname, '../components/date/DateSettings.tsx'), 'utf8');
const checkPhoneSource = readFileSync(path.resolve(__dirname, '../apps/CheckPhone.tsx'), 'utf8');
const personaSimSource = readFileSync(path.resolve(__dirname, '../apps/PersonaSim.tsx'), 'utf8');

describe('见面背景的 blobref 读写路径', () => {
  it('上传后存的是令牌，不是 base64', () => {
    expect(settingsSource).toContain('const blob = await processImageToBlob(file, { skipCompression: true });');
    expect(settingsSource).toContain("updateCharacter(char.id, uploadTarget === 'entry-bg' ? { dateEntryBackground: ref } : { dateBackground: ref });");
    expect(settingsSource).not.toContain('updateCharacter(char.id, { dateBackground: base64 });');
  });

  it('场景布置页的预览底图先用 useBlobRefUrl 解析再拼进 CSS url()', () => {
    expect(settingsSource).toContain('const dateBackgroundUrl = useBlobRefUrl(char.dateBackground);');
    expect(settingsSource).toContain('backgroundImage: dateBackgroundUrl ?');
    expect(settingsSource).not.toContain('url(${char.dateBackground})');
  });

  it('场景布置页的背景缩略图走 TokenImg，不是裸 <img>', () => {
    expect(settingsSource).toContain('<TokenImg value={char.dateBackground}');
    expect(settingsSource).not.toContain('<img src={char.dateBackground}');
  });

  it('查手机和人格模拟不再读取见面背景，也不删除角色原背景', () => {
    for (const source of [checkPhoneSource, personaSimSource]) {
      expect(source).not.toContain('targetChar.dateBackground');
      expect(source).not.toContain('targetChar?.dateBackground');
      expect(source).not.toContain('dateBackgroundUrl');
    }
    expect(settingsSource).toContain('<TokenImg value={char.dateBackground}');
  });

});
