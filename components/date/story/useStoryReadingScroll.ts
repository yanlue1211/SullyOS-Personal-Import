import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

type ReadingPosition = { height: number; width: number; top: number };
const position = (node: HTMLElement): ReadingPosition => ({
    height: node.clientHeight, width: node.clientWidth, top: node.scrollTop,
});

/** The shell already resizes for the keyboard. Preserve the reader's top edge
 * rather than following the bottom when only the available height changes. */
export function useStoryReadingScroll(ref: RefObject<HTMLElement>, threadId: string) {
    const saved = useRef<ReadingPosition | null>(null);
    useLayoutEffect(() => {
        const node = ref.current;
        if (!node) return;
        saved.current = position(node);
        const onScroll = () => {
            const before = saved.current;
            // A browser can emit a scroll due to clamping before ResizeObserver.
            if (before && node.clientHeight === before.height && node.clientWidth === before.width) {
                before.top = node.scrollTop;
            }
        };
        const onResize = () => {
            const before = saved.current;
            const next = position(node);
            if (!before || next.height <= 0 || next.width <= 0) return;
            if (next.width !== before.width) {
                // Rotation / actual text reflow: accept the browser's new position.
                saved.current = next;
                return;
            }
            if (next.height === before.height) return;
            const top = Math.max(0, Math.min(before.top, node.scrollHeight - next.height));
            if (Math.abs(node.scrollTop - top) > 0.5) node.scrollTop = top;
            saved.current = position(node);
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
        observer?.observe(node);
        let frame = 0;
        const onViewportResize = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(onResize);
        };
        if (!observer) {
            window.addEventListener('resize', onViewportResize);
            window.visualViewport?.addEventListener('resize', onViewportResize);
        }
        node.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            observer?.disconnect();
            node.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onViewportResize);
            window.visualViewport?.removeEventListener('resize', onViewportResize);
            cancelAnimationFrame(frame);
            saved.current = null;
        };
    }, [ref, threadId]);

    // Explicit arrival of a new story turn still follows the newest text.
    // Never scrollIntoView: it can also scroll ancestors and the document.
    return useCallback(() => {
        const node = ref.current;
        if (!node) return;
        node.scrollTop = node.scrollHeight;
        saved.current = position(node);
    }, [ref]);
}
