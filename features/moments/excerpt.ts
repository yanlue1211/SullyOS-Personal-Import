// OCR often puts the source account below several screens of phone chrome.
export function mediaExcerpt(raw: string, limit = 250): string {
  if (raw.length <= limit) return raw;
  const lines = raw.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const cues = [
    /账号|帐号|发布者|作者|用户名|博主|昵称|[@＠]/,
    /文案|标题|配文|字幕|人物|出镜|姓名/,
    /视频画面|画面中|照片中|图中/,
  ];
  const selected = new Set<string>();
  for (const cue of cues) {
    for (const line of lines) {
      const at = line.search(cue);
      if (at < 0) continue;
      const start = Math.max(0, at - 10);
      selected.add(line.slice(start, start + 80));
      break;
    }
  }
  const head = '【媒体节选】' + [...selected].join(' · ');
  const rest = lines.filter(x => !cues.some(c => c.test(x))).join(' ') || raw;
  const room = limit - head.length - 4;
  return (head + '…' + (room > 0 ? rest.slice(0, Math.ceil(room / 2)) + '…' + rest.slice(-Math.floor(room / 2) || rest.length) : '')).slice(0, limit);
}
