import { processChatImage, processImage } from './file';
import { migrateDataUrlToRef, putImageBlobDeduped } from './blobRef';

/** Explicit original bypasses encoding; ordinary private/group policies remain distinct. */
export async function prepareChatPhoto(file: File, original = false, group = false): Promise<string> {
    if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
    if (original) return (await putImageBlobDeduped(file)).token;
    if (group) return migrateDataUrlToRef(await processImage(file, { maxWidth: 600, quality: 0.7, forceJpeg: true }));
    return (await putImageBlobDeduped(await processChatImage(file))).token;
}
