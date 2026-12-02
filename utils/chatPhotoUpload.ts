import { processChatImage, processImage } from './file';
import { migrateDataUrlToRef, putImageBlobDeduped } from './blobRef';

/** Private photos preserve bytes up to 5MB; no selectable compression bypass. */
export async function prepareChatPhoto(file: File, _original = false, group = false): Promise<string> {
    if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
    if (group) return migrateDataUrlToRef(await processImage(file, { maxWidth: 600, quality: 0.7, forceJpeg: true }));
    return (await putImageBlobDeduped(await processChatImage(file))).token;
}
