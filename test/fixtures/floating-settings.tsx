import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OSProvider, useOS } from '../../context/OSContext';
import NavigationBall from '../../components/os/NavigationBall';
import { setNavigationBallEnabled, setNavigationBallSlot } from '../../utils/navigationBall';
import { AppID } from '../../types';
function Preview() {
  const os = useOS(); const [draft, setDraft] = useState('草稿保留');
  return <main className="relative h-full max-w-md mx-auto bg-slate-50 p-4">
    <h1>原页面</h1><textarea aria-label="原页面草稿" value={draft} onChange={e => setDraft(e.target.value)} />
    <p>当前模型：{os.apiConfig.model}</p>
    <button disabled={!os.isDataLoaded} onClick={() => {
      os.unlock();
      os.updateApiConfig({ baseUrl: 'https://default.example/v1', apiKey: 'demo-only', model: 'default-model' });
      os.apiPresets.filter(p => p.name === '悬浮测试预设').forEach(p => os.removeApiPreset(p.id));
      os.addApiPreset('悬浮测试预设', { baseUrl: 'https://alternate.example/v1', apiKey: 'demo-only', model: 'alternate-model' }, '测试');
      setNavigationBallEnabled(true); setNavigationBallSlot(0, { appId: AppID.Settings, entryId: 'chat-presets' });
      setNavigationBallSlot(1, { appId: AppID.Settings, entryId: 'audio' });
    }}>加载演示配置</button>
    <NavigationBall />
  </main>;
}
createRoot(document.getElementById('root')!).render(<OSProvider><Preview /></OSProvider>);
