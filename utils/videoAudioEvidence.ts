/** Explicit attachment refusals are not descriptions of a quiet soundtrack.
 * Keep this narrow: "没有人声", "没有配乐" and actual silent passages are valid. */
export function missingSoundtrackEvidence(text:string):boolean {
 return /<音频不可用\s*\/>|(?:未|没有|没能|无法)(?:在[^。！？\n]{0,30})?(?:附加|提供|收到|接收(?:到)?|获取(?:到)?|读取|解码|访问|听取)[^。！？\n]{0,45}(?:音[频轨]|视频或音频|声音文件)|(?:请|需要您|需要你)[^。！？\n]{0,16}(?:上传|提供|附加)[^。！？\n]{0,35}(?:音[频轨]|音视频|视频或音频)|无法(?:听到|读取|解码|听取)[^。！？\n]{0,20}(?:实际音频|原音轨|音频文件)|(?:no|not provided with|did not receive|cannot access)\s+(?:an?\s+|any\s+|the\s+)?(?:audio (?:file|attachment|input)|soundtrack)/i.test(text);
}
