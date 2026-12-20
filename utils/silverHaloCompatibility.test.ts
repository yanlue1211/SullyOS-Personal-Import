import {it,expect} from 'vitest';
import original from '../presets/chat/silver-halo.css.txt?raw';
import silverHalo from '../presets/chat/silver-halo';
import {adaptHaloTextSpacing} from './silverHaloCompatibility';

it('银晕只补一次正文行间距，保留末尾个人样式',()=>{
    const override='.sully-chat-root .sully-bubble-ai { line-height: 1.8 !important; }';
    for(const source of [original,silverHalo.parts.css!]){
        const css=adaptHaloTextSpacing(source+'\n'+override);
        expect(css.match(/--halo-time-height:/g)).toHaveLength(1);
        expect(css).toContain(':not(.sully-chat-message-module,[data-selecting]):has(:is(.sully-bubble-ai,.sully-bubble-user) > .select-text)');
        expect(css.endsWith(override)).toBe(true);
        expect(adaptHaloTextSpacing(css)).toBe(css);
    }
});
it('不覆盖改过分组高度、间距的历史白框或其他装扮',()=>{
    for(const css of [original.replace('7.01cqw + 10px','7.01cqw + 22px'),
        original.replace('margin-bottom: calc(40 * var(--halo-v))','margin-bottom: 9px'),'.sully-chat-root{}']){
        expect(adaptHaloTextSpacing(css)).toBe(css);
    }
});
