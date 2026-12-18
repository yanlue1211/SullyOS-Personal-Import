import { CHAT_IMAGE_MAX_BYTES, processChatImage, processImage } from './file';
import { migrateDataUrlToRef, putImageBlobDeduped } from './blobRef';

/** Private photos preserve bytes up to 5MB; no selectable compression bypass. */
export async function prepareChatPhoto(file: File, _original = false, group = false): Promise<string> {
    if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
    if (group) {
        if (file.type === 'image/gif' && file.size > CHAT_IMAGE_MAX_BYTES) throw new Error('动图超过5MB，请手动压缩后发送');
        const data = await processImage(file, { maxWidth: 600, quality: 0.7, forceJpeg: true });
        const bytes = Math.floor((data.length - data.indexOf(',') - 1) * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
        if (bytes > CHAT_IMAGE_MAX_BYTES) throw new Error('图片压缩后仍超过5MB，请手动压缩后发送');
        return migrateDataUrlToRef(data);
    }
    return (await putImageBlobDeduped(await processChatImage(file))).token;
}
