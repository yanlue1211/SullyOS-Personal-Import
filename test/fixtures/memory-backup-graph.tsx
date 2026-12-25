// Isolated synthetic browser test with the actual OS Settings backup functions.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { OSProvider, useOS } from '../../context/OSContext';
import { DB, openDB } from '../../utils/db';
import { RestoreDamagedAssetsStartupNotice } from '../../components/BackupMissingAssetsNotice';
const boot=Date.now();
function Harness(){
 const os=useOS();
 Object.assign(window,{backupQA:{os,DB,openDB,boot}});
 return <><p>备份测试</p><input type="file" aria-label="备份文件" /><RestoreDamagedAssetsStartupNotice blocked={!os.isDataLoaded} /></>;
}
createRoot(document.getElementById('root')!).render(<OSProvider><Harness/></OSProvider>);
