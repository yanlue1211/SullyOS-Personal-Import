import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
it('all chat primary avatar upload paths keep the processed data URL',()=>{
    expect(readFileSync('apps/Character.tsx','utf8')).toContain("handleChange('avatar', processedBase64)");
    expect(readFileSync('apps/UserApp.tsx','utf8')).toContain('updateUserProfile({ avatar: base64 })');
    expect(readFileSync('components/user/PerCharAvatarPicker.tsx','utf8')).toContain('setOverride(editingId, base64)');
    const group=readFileSync('apps/GroupChat.tsx','utf8');
    expect(group).toContain('const avatar = base64;');
    expect(group).toContain("await handleSendMessage(await migrateDataUrlToRef(base64), 'image')");
});
