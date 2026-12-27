import React, { useState } from 'react';
import { useOS } from '../../context/OSContext';
import { inboxScope, inboxHint } from '../../utils/inbox';
import { validateScopedCss } from '../../utils/scopedCss';

export default function InboxStyleEditor({ onSaved }: { onSaved?: () => void }) {
  const { theme, updateTheme, addToast } = useOS();
  const [css, edit] = useState(theme.inboxCss || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const result = validateScopedCss(css, inboxScope, inboxHint);
    if (css.trim() && !result.isValid) return addToast(result.errors[0], 'error');
    setBusy(true);
    try {
      await updateTheme({ inboxCss: css });
      addToast('消息列表美化已保存', 'success');
      onSaved?.();
    } catch {
      addToast('消息列表美化保存失败', 'error');
    } finally { setBusy(false); }
  };
  return <div className="text-slate-700">
    <textarea className="w-full h-44 border rounded-xl p-3 my-2 text-sm" aria-label="消息列表 CSS"
      placeholder={inboxHint} value={css} onChange={e => edit(e.target.value)} />
    <button className="w-full bg-slate-100 rounded-xl py-3" disabled={busy} onClick={save}>保存列表样式</button>
  </div>;
}
