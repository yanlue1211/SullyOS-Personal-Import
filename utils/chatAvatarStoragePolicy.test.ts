import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
it('all chat primary avatar upload paths keep the processed data URL',()=>{
    expect(readFileSync('apps/Character.tsx','utf8')).toContain("handleChange('avatar', processedBase64)");
    expect(readFileSync('apps/UserApp.tsx','utf8')).toContain('updateUserProfile({ avatar: base64 })');
    expect(readFileSync('components/user/PerCharAvatarPicker.tsx','utf8')).toContain('setOverride(editingId, base64)');
    const group=readFileSync('apps/GroupChat.tsx','utf8');
    expect(group).toContain('const avatar = base64;');
    expect(group).toContain('const token = await prepareChatPhoto(file, original, true)');
    expect(group).toContain("await handleSendMessage(token, 'image')");
    const upload=readFileSync("utils/chatPhotoUpload.ts","utf8");
    expect(upload).toContain("if (group) {");
    expect(upload).toContain("await processImage(file, { maxWidth: 600, quality: 0.7, forceJpeg: true })");
    expect(upload).toContain("return migrateDataUrlToRef(data)");
});
