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
            // The existing group/message margin already provides room for the footer.
            // Reserve only the part that actually extends beyond that room, not its full height again.
            const padding = parseFloat(getComputedStyle(root).paddingBottom) || 0;
            const normalBottom = root.getBoundingClientRect().bottom - padding;
            const value = `${Math.max(0, Math.ceil(footer.getBoundingClientRect().bottom - normalBottom))}px`;
            if (root.style.getPropertyValue('--sully-chat-meta-clearance') !== value) {
                root.style.setProperty('--sully-chat-meta-clearance', value);
            }
        };
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(footer);
        observer?.observe(content);
        observer?.observe(root);
        window.addEventListener('resize', measure);
        return () => { observer?.disconnect(); window.removeEventListener('resize', measure); root.style.removeProperty('--sully-chat-meta-clearance'); };
    }, [children, hasFooter]);
    return <div ref={rootRef} className="sully-chat-message-layout min-w-0" style={{
        display: 'flow-root',
        paddingBottom: hasFooter ? 'var(--sully-chat-meta-clearance, 0px)' : undefined,
    }}>{children}</div>;
}
