export type LauncherOrientation = 'portrait' | 'landscape';

/** 每个方向一页的列数和行数。 */
export const LAUNCHER_GRID: Record<LauncherOrientation, { cols: number; rows: number }> = {
    portrait: { cols: 4, rows: 6 },
    landscape: { cols: 8, rows: 4 },
};

export interface WidgetSize { w: number; h: number }
const MAX_WIDGET_W = LAUNCHER_GRID.portrait.cols;
const MAX_WIDGET_H = LAUNCHER_GRID.portrait.rows;

/** "2x2" → { w: 2, h: 2 }。只认正整数，宽不超过 4、高不超过 6，其余返回 null。 */
export function parseWidgetSize(text: unknown): WidgetSize | null {
    if (typeof text !== 'string') return null;
    const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(text);
    if (!match) return null;
    const w = Number(match[1]);
    const h = Number(match[2]);
    return w <= MAX_WIDGET_W && h <= MAX_WIDGET_H ? { w, h } : null;
}

export const formatWidgetSize = ({ w, h }: WidgetSize): string => `${w}x${h}`;
