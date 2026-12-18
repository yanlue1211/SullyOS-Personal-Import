import React, { useEffect, useState } from 'react';
import TokenImg from '../os/TokenImg';

/** Keep the layout complete for absent or unavailable local/remote avatars. */
export default function NovelAvatar({ value, className, ...props }: React.ComponentProps<typeof TokenImg>) {
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [value]);
    if (!value || failed) return <span aria-hidden="true" className={`novel-avatar-placeholder ${className || ''}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4"><circle cx="12" cy="8" r="3.5" /><path d="M5 21v-3a7 7 0 0 1 14 0v3" /></svg>
    </span>;
    return <TokenImg value={value} className={className} {...props} onError={() => setFailed(true)} />;
}
