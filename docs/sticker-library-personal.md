# 表情库个人适配

作者正式 master d7ebf8fa（表情库来源6ab9afdd及40b42371界面统一），沿现有单空间 IndexedDB 与 blob_assets 增量适配。聊天表情面板的加号进入作者原版三栏管理：表情库、角色分配、本机空间；支持搜索分页、手动改名、分组/移动、显式选择后确认删除、本地多图/旧ZIP/作者清单ZIP/链接导入、原文件导出和只读刷新排查。

保留原文件，不默认压缩，不提供破图一键删除。新建分组默认仅自己，既有分组与名称不自动修改。personalOnly 必须在私聊、主动消息及群聊提示词和逐成员派发中排除；用户仍能发送自己的收藏。原完整名称解析、发送失败状态和GIF静态识图沿旧路径。管理改动完成后重新读取数据库，并使用既有markAmsgStateDirtyForAll触发云端清单重传；Worker仍需独立核实，不随网页声称更新。

导入写入在既有withAssetReferenceLock共享锁内进行，持锁后putImageBlobDeduped不重复获取锁；删除条目不直接删Blob，沿原全引用GC保护旧消息/相册等共享引用。改名和批量删除带旧url校验，移动还核原分组，事务完成后才报成功。同名同图跳过，不同图增加后缀；旧手动链接导入仍显示同名覆盖说明。失败保留未完成列表，可停止与继续。

本机图床缓存使用单空间sully-personal-emoji-originals-v1，属可重建缓存。图库和消息保存原链接；下载可读取缓存的原图；完整/文字/媒体备份继续原有表和ZIP路径，不用作者多空间备份或将链接自动替换为文件。只有真正保存的Blob才属于原完整备份。缓存占用与备份不同。

看图起名的新提示词单独待用户审核，本子批不接入请求与入口；联系人备注新提示词也继续待审。后续补审核通过的命名等作者余项，不能将本基础子批视为A11或整轮完成。无记忆核心、schema、Worker/APK、付费模型调用变更。

验证：emojiLibrary.personal、emojiHealth、emojiExport、chatPrompts.emojiVisibility、groupChat/dispatch、stickerVisionImage、backupRoundtrip及scripts/test-sticker-library.mjs（320/390真实Chromium，合成存档，非手机实机）。

## 分组包补充（候选）

导出默认仍下载原文件；用户显式选择“分组包ZIP”时使用作者sully-stickers v1/v2清单，完整名称与分组写入manifest，本地图保留原字节，图床只带链接。即便单张图也输出ZIP保留分组。不携带角色ID/分配，导入新分组默认仅自己，显式选现有目标分组则按用户选择归入。原单图/旧图片ZIP与完整备份保持兼容。切换格式或选择时不允许分享旧准备结果，配额/缺图/下载失败不删除已有素材。

专项浏览器实际下载后校验ZIP清单，单测实际混合包导出再回读并核对原图字节。HEIC/HEIF按原MIME保留，不转码。发布状态以更新日志最终记录为准。
