import React from 'react';
import { createRoot } from 'react-dom/client';
import SongArchiveApp from '../../apps/SongArchiveApp';
import { OSPreviewProvider } from '../../context/OSContext';
import { DB } from '../../utils/db';
import { saveSongSoundRecord, listSongSoundRecords } from '../../features/personal/songArchive/storage';
async function main() {
  for (const [id, name] of [[-1, '第一首'], [-2, '第二首'], [-3, '保留歌曲']] as const) {
    await saveSongSoundRecord(id, JSON.stringify({songName: name, description: '轻快的人声和伴奏。'}));
  }
  await DB.saveAsset('test-protected-song', '歌曲文件保留');
  (window as any).archiveTest = { listSongSoundRecords, DB };
  createRoot(document.getElementById('root')!).render(<OSPreviewProvider value={{closeApp: () => {}} as any}><SongArchiveApp/></OSPreviewProvider>);
}
void main();
