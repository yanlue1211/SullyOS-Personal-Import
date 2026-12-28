import ReasoningEffortField from './ReasoningEffortField';
import { ApiInput, ApiSecretInput } from './ApiInput';
import React, { useState } from 'react';
import type { DialogueApiConfig } from '../../types';
import { llmApiType } from '../../utils/llmEndpoint';
import { getAnthropicCacheTtl, setAnthropicCacheTtl, type AnthropicCacheTtl } from '../../utils/anthropicCacheTtl';

export default function DialogueApiFields({ value, onChange, fetchModels, isLoadingModels, openModelPicker }: {
 value: DialogueApiConfig; onChange: (patch: Partial<DialogueApiConfig>) => void;
 fetchModels: () => void; isLoadingModels: boolean; openModelPicker: () => void;
}) {
 const { baseUrl: localUrl, apiKey: localKey, model: localModel, stream: localStream = false, temperature: localTemperature = 0.85 } = value;
 const [showApiAdvanced, setShowApiAdvanced] = useState(false);
 const [cacheTtl, setCacheTtl] = useState<AnthropicCacheTtl>(getAnthropicCacheTtl);
 const setLocalUrl = (baseUrl: string) => onChange({ baseUrl });
 const setLocalKey = (apiKey: string) => onChange({ apiKey });
 const setLocalTemperature = (temperature: number) => onChange({ temperature });
 return <div className="space-y-4">
                <label className="block text-xs text-slate-500">接口类型
                    <select aria-label="接口类型" value={llmApiType(value)} onChange={e => onChange({apiType:e.target.value as 'openai'|'anthropic'|'gemini'})} className="mt-1 w-full rounded-xl border border-slate-200 px-4 py-2.5 bg-white/50">
                        <option value="openai">OpenAI 兼容</option><option value="anthropic">Anthropic 原生 Messages</option><option value="gemini">Gemini 原生（自动缓存）</option>
                    </select>
                </label>
                {llmApiType(value) === 'anthropic' && <div className="rounded-xl border border-slate-200/60 bg-white/40 px-3 py-3 space-y-2">
                    <label className="flex items-center justify-between gap-3 text-xs text-slate-500">
                        <span>缓存写入方式</span>
                        <select aria-label="Anthropic 缓存写入方式" value={value.anthropicCacheMode === 'full-write' ? 'full-write' : 'optimized'}
                            onChange={e => onChange({anthropicCacheMode: e.target.value as 'optimized' | 'full-write'})}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700">
                            <option value="optimized">默认 · 稳定前缀优化</option>
                            <option value="full-write">全量写入 · 尽量不读（实验）</option>
                        </select>
                    </label>
                    {value.anthropicCacheMode === 'full-write' && <p className="text-[10px] text-slate-400 leading-relaxed">特殊计费渠道实验：在最早的工具/系统技术文本加入随新对话轮次变化的标记，尽量让旧缓存失效；最后仍只放一个 5 分钟写入断点。工具续答保留同一标记以保护思考签名；如果存在较早的签名思考，则为避免 400 不强制改前缀。仅影响浏览器本地调用；中转站实际是否读取及如何计费不能保证。</p>}
                </div>}
                {llmApiType(value) === 'anthropic' && value.anthropicCacheMode !== 'full-write' && <div className="rounded-xl border border-slate-200/60 bg-white/40 px-3 py-3 space-y-2">
                    <label className="flex items-center justify-between gap-3 text-xs text-slate-500">
                        <span>Prompt 缓存时效</span>
                        <select aria-label="Anthropic 缓存时效" value={cacheTtl}
                            onChange={e => { const ttl = e.target.value as AnthropicCacheTtl; setCacheTtl(ttl); setAnthropicCacheTtl(ttl); }}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700">
                            <option value="5m">5 分钟（经济）</option>
                            <option value="1h">1 小时（长效）</option>
                        </select>
                    </label>
                    <p className="text-[10px] text-slate-400 leading-relaxed">这是本设备所有 Anthropic 原生请求共用的时效设置；不影响 OpenAI 兼容接口。5 分钟写入约为正常输入费的 1.25 倍，1 小时写入约为 2 倍，缓存命中读取通常为 0.1 倍。时效从请求开始计算，生成时间也计入。中转站须支持 ttl=1h，否则请切回 5 分钟。修改后从下一次请求生效。</p>
                </div>}
                {llmApiType(value) === 'gemini' && <p className="text-[10px] text-slate-400 leading-relaxed">使用 Gemini 原生接口。填写服务商根地址或 /v1beta 地址，保存时自动处理。缓存由服务端自动决定，无需设置断点或时效；中转须支持原生端点和浏览器跨域。</p>}
                <div className="group">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 block pl-1">URL</label>
                    <ApiInput type="text" value={localUrl} onChange={(e) => setLocalUrl(e.target.value)} placeholder="https://..." className="w-full bg-white/50 border border-slate-200/60 rounded-xl px-4 py-2.5 text-sm font-mono focus:bg-white transition-all" />
                </div>

                <div className="group">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 block pl-1">Key</label>
                    <ApiSecretInput value={localKey} onApply={next => setLocalKey(next)} placeholder="sk-..." className="w-full bg-white/50 border border-slate-200/60 rounded-xl px-4 py-2.5 text-sm font-mono focus:bg-white transition-all" />
                </div>

                {/* 高级（流式 / 温度）— 默认折叠，灰色低调，明确写"不建议修改" */}
                <div className="pt-1">
                    <button
                        type="button"
                        onClick={() => setShowApiAdvanced(v => !v)}
                        className="text-[10px] text-slate-300 hover:text-slate-400 transition-colors flex items-center gap-1 pl-1 active:scale-95"
                    >
                        <span>高级（不建议修改）</span>
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={`w-2.5 h-2.5 transition-transform ${showApiAdvanced ? 'rotate-180' : ''}`}>
                            <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
                        </svg>
                    </button>
                    {showApiAdvanced && (
                        <div className="mt-2 pl-2 border-l-2 border-slate-100 space-y-3 py-2">
                            <p className="text-[10px] text-slate-300 leading-relaxed">
                                通常保持默认即可；如接口有输出额度或流式要求，可按服务商说明调整。
                            </p>
                            <label className="block text-xs text-slate-600"><input type="checkbox" className="mr-2 accent-primary" checked={value.currentTurnCompat===true} onChange={e=>onChange({currentTurnCompat:e.target.checked})}/>当前轮次兼容模式<span className="block mt-1 text-[10px] text-slate-400">经常重复回答上一轮时可开启。将本轮输入放到背景资料之后，剧情预填充转为说明。默认关闭。</span></label>
                            <ReasoningEffortField value={value.reasoningEffort} onChange={reasoningEffort => onChange({reasoningEffort})} />
                            <label className="block text-[10px] text-slate-400">
                                私聊最大生成 Token（max_tokens）
                                <input type="number" min={1} step={1} value={value.maxTokens ?? ''} placeholder="跟随全局，默认 8000"
                                    onChange={e => { const n = Number(e.target.value); if (!e.target.value || (Number.isSafeInteger(n) && n > 0)) onChange({ maxTokens: e.target.value ? n : undefined }); }}
                                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                                <span className="block mt-1 text-[9px] leading-relaxed">限制一次回复的输出量，不是历史消息条数。较小值可减少预留额度，过小可能截断回复；历史输入超限仍需调整上下文或归档。需在模型支持范围内填写。</span>
                            </label>
                            <div className="flex items-center justify-between">
                                <div>
                                    <span className="text-[10px] text-slate-400">流式输出 (Stream)</span>
                                    <p className="text-[9px] text-slate-300 mt-0.5">仅在你的 API 强制要求时打开</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => onChange({ stream: !localStream })}
                                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${localStream ? 'bg-slate-400' : 'bg-slate-200'}`}
                                >
                                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${localStream ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                </button>
                            </div>
                            <div>
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] text-slate-400">温度 (Temperature)</span>
                                    <span className="text-[10px] font-mono text-slate-400">{localTemperature.toFixed(2)}</span>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max={llmApiType(value) === 'anthropic' ? '1' : '2'}
                                    step="0.05"
                                    value={localTemperature}
                                    onChange={(e) => setLocalTemperature(parseFloat(e.target.value))}
                                    className="w-full accent-slate-400 mt-1"
                                />
                                <p className="text-[9px] text-slate-300 mt-0.5">默认 0.85；用于支持此配置的角色回复</p>
                            </div>
                        </div>
                    )}
                </div>

                <div className="pt-2">
                     <div className="flex justify-between items-center mb-1.5 pl-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Model</label>
                        <button onClick={fetchModels} disabled={isLoadingModels} className="text-[10px] text-primary font-bold">{isLoadingModels ? '正在拉取…' : '刷新模型列表'}</button>
                    </div>

                    <button
                        onClick={openModelPicker}
                        title={localModel || '选择模型…'}
                        className="w-full bg-white/50 border border-slate-200/60 rounded-xl px-4 py-3 text-sm text-slate-700 flex justify-between items-center gap-2 active:bg-white transition-all shadow-sm"
                    >
                        <span
                            className="font-mono overflow-hidden whitespace-nowrap min-w-0 flex-1 text-left"
                            style={{ direction: 'rtl', textOverflow: 'ellipsis' }}
                        >
                            <bdi style={{ direction: 'ltr' }}>{localModel || '选择模型…'}</bdi>
                        </span>
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-slate-400 flex-shrink-0"><path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" /></svg>
                    </button>
                </div>


 </div>;
}
