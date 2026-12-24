# 方言复刻试验台和 Seed TTS 3.0

手机网页地址：`dialect-lab.html`（个人 Pages 部署成功后）或 神经连接 → 角色 → 第二语言 → 方言复刻 / 三句试听测试台。这个页面不加载角色档案、不改任何角色数据；复刻 ID 按模型分开留在当前页面会话，建议立即复制。现有角色音色/方言/速度继续独立保存，普通话仍用既有语音引擎。

## 五种模型与实际渠道

| 模型 | 音色注册/查询 | 已开放的方言 |
|---|---|---|
| 千问 3.1 Flash | 阿里云百炼北京，`qwen-audio-3.1-tts-flash` | 重庆、四川、山东、青岛、河南 |
| 千问 3.1 Plus | 阿里云百炼北京，`qwen-audio-3.1-tts-plus` | 重庆、四川、山东、青岛、河南 |
| CosyVoice 3.5 Flash | 阿里云百炼北京，`cosyvoice-v3.5-flash` | 四川、山东、河南 |
| CosyVoice 3.5 Plus | 阿里云百炼北京，`cosyvoice-v3.5-plus` | 四川、山东、河南 |
| 豆包 Seed TTS 3.0 | 火山引擎豆包语音独立账号，`doubao-seed-tts-3.0` | 四川、山东、河南（当前应用已有的五项中与官方方言代码对应的三种） |

百炼四种模型均采用 `voice-enrollment` 下的 `create_voice` / `query_voice`，指定各自的 `target_model`；音色 ID 不可跨模型复用。方言样本可以直接上传，创建音色时 `language_hints: ["zh"]`，这是录音的中文语种提示，不是输出口音代码。合成仍按已验证的模型指令/断句方式。

百炼文档列出两款千问的复刻音色包含重庆、青岛等方言，也列出两款 CosyVoice 3.5 的参考音频支持范围中四川、山东、河南，未列重庆、青岛。因此应用保留原禁选项。选用目标方言录音有机会更贴近原说话习惯、韵律和口音，但不保证优于清晰普通话样本；样本音质、语速、模型能力和输出方言指令仍影响结果。推荐 10–20 秒连续自然说话、WAV 16-bit / MP3 / M4A、至少16kHz、10MB以内且不超60秒，无背景音乐或其他人声。用同一人的两种样本创建两个新音色，在同款模型、同方言、同三句和同速度下对比；不要覆盖原来满意的 ID。

官方参考：[百炼音色复刻指南](https://help.aliyun.com/zh/model-studio/voice-cloning-user-guide)、[百炼音色复刻接口](https://help.aliyun.com/zh/model-studio/voice-clone-design-http-api)、[百炼语音合成模型](https://help.aliyun.com/zh/model-studio/tts-model/)。

## 豆包 3.0：不同的渠道、鉴权与音色

官方 3.0 语种表明确适用复刻音色和系统预设音色，并允许复刻后跨语种/方言合成；3.0 总计支持多种方言，不是只有两种。在现有应用五种选择内仅开放三个有准确代码的口音：`zh-CN-x-sichuan`、`zh-CN-x-shandong`、`zh-CN-x-henan`；不将重庆/青岛伪装成四川/山东。复刻样本方言属于中文 `language:0`，可选录音文本必须准确。不能将 1.0/2.0 的音色直接视为可用的 3.0 音色，查询必须确认 model_type=5。

- 入口固定 `https://voice.cn-beijing.volces.com`，`X-Api-Key` 与请求 ID，`POST /api/v3/tts/voice_clone` 登记 `speaker_id`、base64 实际格式录音、中文 language；`POST /api/v3/tts/get_voice` 查询。返回服务商的 `speaker_id`，只有状态 2/4 且有 3.0（model_type=5）结果才判为就绪。
- 复刻支持已有账号槽位，或账号开通后付费时使用自定义名称。已有槽位训练可能覆盖其音色，页面需额外明确勾选。样本 10–60 秒且 10MB 内，WAV/MP3/M4A/AAC/OGG；不在页面支持需额外精确参数的裸 PCM。首次合成可能激活付费槽位；应用不代购买、不开通套餐、不自动发送训练或重试。
- 合成 `POST /api/v3/text-to-speech/{voice_id}/streaming`，指定 model_id、language_code、MP3 24k、语速、原位情绪/拟声标签、安全的语言指导。已知不同模型标签作兼容转换，不把标签原文送去朗读，未映射标签删除。普通中文语气词保留；显式停顿改成自然标点，不能同时承诺 SSML 毫秒控制和 Inline Tag。JSONL 接收必须有完整结束事件与音频片段，不播放失败的半截。
- 同音色可以跨多个被支持的方言，目标方言样本或可改善主口音的自然度，官方没有保证一段山东/四川样本总优于普通话，用同样三句话 A/B 判断。

官方参考：[3.0 接入概述](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-intro?lang=zh)、[3.0 语种表（含复刻 language 列）](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-language-support?lang=zh)、[音色注册](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-voice-cloning-register?lang=zh)、[音色查询](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-voice-query?lang=zh)、[HTTP 合成](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-http-streaming?lang=zh)、[Inline Tag](https://docs.volcengine.com/docs/doubao-voice/audio-emotion-tag-inline-best-practices?lang=zh)。

## 跨域、代理与使用边界

2026-12-24 仅用匿名 OPTIONS 核对火山 `get_voice`，其 Allow-Headers 包含旧式 X-Api-App-Key / X-Api-Access-Key 但未包含新版 X-Api-Key，因此网页鉴权请求必须经过用户自己的受控代理；不默认使用项目公共代理，不复用其他账号密钥。若已有自行部署且支持 X-MCP-Forward-Headers 的当前 MCP 代理，填本人的 HTTPS 地址及密钥即可复用协议（实际地址和配置未核实）。如果没有，可下载页面提供的 `seed-tts-relay.js`，部署到本人 Cloudflare Worker，并设置 Secret `PROXY_KEY`；专用脚本只转发三个明确的火山官方路径，要求代理密钥，无重定向、缓存或存储。可在手动确认部署后使用；本批仅提交脚本，实际 Worker 没有部署。

配置使用同源浏览器的本机 storage，和角色设置中同一份已有百炼配置共享，豆包独立保存自己的 key/代理。页面不保存录音，不向糯米机后端上传密钥，不记录真实语音/用户数据。复刻操作只在用户选择合法授权录音并勾选确认后执行；用户应自行确认服务商的音色费用和录音使用权。试听台不会自动替换角色音色，只返回可复制 ID。

## 验收边界

真实服务使用费、账号开通、授权音色和实际口音自然度未调用或实测；测试用模拟响应，不代表真实服务商成功。旧角色默认不开启新模型，切回原模型可退回之前的音色、方言和速度。网页正式上线以 Pages 对应 SHA 为准。
