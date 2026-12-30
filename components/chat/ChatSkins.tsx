import React from 'react';
import { followedWhiteboxCss } from '../../utils/whiteboxParts';
import './ChatSkins.css';
import './FrameBubbles.css';

export function frameBubbles(themeId: string, custom: boolean, layers: (string | undefined)[]) {
  return themeId === 'default' && !custom &&
    !layers.some(css => css && followedWhiteboxCss(css, ['bubbles']));
}

export const skins = {
  gold: ['奶油黄', '#fff6d8', '#ffe9b3', '#704322', '#a06a08'],
  purple: ['浅紫色', '#f2ebff', '#f2ebff', '#6c59a4', '#7655ac'],
  green: ['浅草绿', '#f0f9ee', '#e2f5de', '#2c5e4d', '#35634d'],
  blue: ['海洋蓝', '#f7fdff', '#e1f5fa', '#154859', '#17647a'],
  silver: ['银白', '#ffffff', '#e8ecf1', '#455467', '#59718a'],
  red: ['莓果红', '#fff3ed', '#ffdcd9', '#872f41', '#b23345'],
  pink: ['樱花粉', '#fff6f9', '#ffe1ee', '#914e6d', '#b35985'],
};
export function skinVars(id?: string) {
  if (!id || !Object.hasOwn(skins, id)) return;
  const [, top, base, ink, accent] = skins[id as keyof typeof skins];
  return {
    '--skin-top': top,
    '--skin-base': base,
    '--skin-ink': ink,
    '--skin-accent': accent,
  } as React.CSSProperties;
}
// Apply only the independent layers of existing CSS without touching its stored source.
export const keepDecorations = (css?: string) =>
  css
    ? followedWhiteboxCss(css, ['avatar:user', 'avatar:ai', 'bubbles', 'background', 'psyche', 'layout']) || ''
    : '';
export function SkinPicker({ value, choose }: { value?: string; choose: (id: string) => void }) {
  return (
    <section className="bg-white/90 rounded-2xl p-3 text-slate-700">
      <strong className="text-xs">内置白框 · 当前角色</strong>
      <div className="grid grid-cols-4 gap-2 mt-2">
        {Object.entries({ original: ['原有白框', '#fff', '#eee', '#475569'], ...skins }).map(
          ([id, [name, top, base, ink]]) => (
            <button
              type="button"
              key={id}
              aria-pressed={(value || 'original') === id}
              onClick={() => choose(id)}
              className="text-xs py-3 rounded-xl border"
              style={{
                background: 'linear-gradient(' + top + ',' + base + ')',
                color: ink,
                outline: (value || 'original') === id ? '2px solid currentColor' : 'none',
              }}
            >
              {name}
            </button>
          ),
        )}
      </div>
    </section>
  );
}
