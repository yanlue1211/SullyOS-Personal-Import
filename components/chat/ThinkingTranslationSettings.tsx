import React from 'react';
import type {ApiPreset, DialogueApiConfig} from '../../types';
import {BackgroundApiEditor} from '../settings/BackgroundApiEditor';
export default function ThinkingTranslationSettings({value,dialogueApi,presets,onChange}:{value?:DialogueApiConfig;dialogueApi:DialogueApiConfig;presets?:ApiPreset[];onChange:(api?:DialogueApiConfig)=>void}) {
 return <BackgroundApiEditor translationLimit title="心象翻译 API" value={value} inheritedApi={dialogueApi} presets={presets} onSave={onChange}
 help="长按心象卡片翻译。全局共用，译文保存后不重复调用；未配置时跟随对话 API。独立配置的输出上限留空默认 8000，失败不会回退。"/>;
}
