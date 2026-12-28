import type {ApiPreset,DialogueApiConfig} from '../types';
import {normalizeApiPreset} from './apiConfigNormalize';
export function readStoredPresets():ApiPreset[]{try{return JSON.parse(localStorage.getItem('os_api_presets')||'[]').map(normalizeApiPreset);}catch{return [];}}
export function slotFromPreset(preset:ApiPreset):DialogueApiConfig{const p=normalizeApiPreset(preset).config;return {apiType:p.apiType??'openai',baseUrl:p.baseUrl,apiKey:p.apiKey,model:p.model,stream:p.stream,temperature:p.temperature,reasoningEffort:p.reasoningEffort,maxTokens:p.maxTokens,anthropicCacheMode:p.anthropicCacheMode,...(p.currentTurnCompat?{currentTurnCompat:true}:{})};}
