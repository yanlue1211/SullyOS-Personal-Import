import React, { useEffect, useRef } from 'react';

/** Reserve the measured footer overhang without changing existing decoration hooks. */
export default function ChatMessageLayout({ children, hasFooter = false }: {
    children: React.ReactNode; hasFooter?: boolean;
}) {
    const rootRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const root = rootRef.current;
        const footer = root?.querySelector<HTMLElement>('.sully-chat-message-meta');
        const content = footer?.closest<HTMLElement>('.sully-chat-message-content');
        if (!root || !footer || !content || !hasFooter) return;
        const measure = () => {
            const overhang = Math.max(0, footer.getBoundingClientRect().bottom - content.getBoundingClientRect().bottom);
            const value = `${Math.ceil(overhang)}px`;
            if (root.style.getPropertyValue('--sully-chat-meta-clearance') !== value) {
                root.style.setProperty('--sully-chat-meta-clearance', value);
            }
        };
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(footer);
        observer?.observe(content);
        window.addEventListener('resize', measure);
        return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
    }, [children, hasFooter]);
    return <div ref={rootRef} className="sully-chat-message-layout min-w-0" style={{
        display: 'flow-root',
        paddingBottom: hasFooter ? 'var(--sully-chat-meta-clearance, 24px)' : undefined,
    }}>{children}</div>;
}
