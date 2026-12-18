import React from 'react';
import { useOS } from '../../context/OSContext';
import { configFromPreset, findActivePresetId } from '../../utils/apiPresetSwitch';
import { syncAmsgLlmCredentials } from '../../utils/amsgStateSync';
import ApiPresetPicker from './ApiPresetPicker';

export default function QuickChatPresetPicker({ onDismiss }: { onDismiss: () => void }) {
  const { apiConfig, apiPresets, updateApiConfig, addToast } = useOS();
  const current = findActivePresetId(apiPresets, apiConfig);
  return <ApiPresetPicker presets={apiPresets} activePresetId={current} onDismiss={onDismiss}
    helpText="点选后用于全局对话，角色和 App 的独立配置仍然优先。">
    {preset => <button type="button" className="api-preset-option" aria-pressed={preset.id === current} onClick={() => {
      const patch = configFromPreset(preset);
      updateApiConfig(patch);
      syncAmsgLlmCredentials({ ...apiConfig, ...patch });
      addToast(`已切换到「${preset.name}」`, 'success');
      onDismiss();
    }}><span className="api-preset-name">{preset.name}</span>
      {preset.id === current && <span className="api-preset-selected">✓<span className="sr-only">使用中</span></span>}
    </button>}
  </ApiPresetPicker>;
}
