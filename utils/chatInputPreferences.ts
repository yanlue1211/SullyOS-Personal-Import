import { CHAT_ACTIONS } from './chatActions';

export type ActionPanel = 'private' | 'group' | 'home';
type ActionOrders = Partial<Record<ActionPanel, string[]>>;

function readActionOrders(value: unknown): ActionOrders | undefined {
    if (!value || typeof value !== 'object') return;
    const orders: ActionOrders = {};
    for (const key of ['private', 'group', 'home'] as const) {
        const ids = (value as ActionOrders)[key];
        if (!Array.isArray(ids)) continue;
        const valid = [...new Set(ids.filter(id => typeof id === 'string' && Object.hasOwn(CHAT_ACTIONS, id)))];
        if (valid.length) orders[key] = valid;
    }
    return Object.keys(orders).length ? orders : undefined;
}

/** 当前设备上的私聊与群聊共用的输入习惯。 */
export interface ChatInputPreferences {
    actionOrders?: ActionOrders;
    fuzzyHistorySearch?: boolean;
    sendButtonGenerates: boolean;
    enterToSend: boolean;
    autoReply: boolean;
    emojiSuggestions: boolean;
    linkCards?: boolean;
    xhsCards?: boolean;
    linkCardNoticeSeen?: boolean;
    xhsCardNoticeSeen?: boolean;
}

export const CHAT_INPUT_PREFERENCES_KEY = 'sully-chat-input-preferences-v1';

export const DEFAULT_CHAT_INPUT_PREFERENCES: ChatInputPreferences = {
    sendButtonGenerates: false,
    enterToSend: true,
    autoReply: false,
    emojiSuggestions: false,
    linkCards: true,
    xhsCards: true,
    linkCardNoticeSeen: false,
    xhsCardNoticeSeen: false,
};

/** 导入与读取共用：只接收已知布尔字段；链接解析沿用旧行为，其余新功能对旧存档默认关闭。 */
export const normalizeChatInputPreferences = (value: unknown): ChatInputPreferences => {
    const saved = value && typeof value === 'object' ? value as Partial<ChatInputPreferences> : {};
    const actionOrders = readActionOrders(saved.actionOrders);
    return {
        ...(actionOrders ? { actionOrders } : {}),
        ...(saved.fuzzyHistorySearch===true ? {fuzzyHistorySearch:true} : {}),
        sendButtonGenerates: saved.sendButtonGenerates === true,
        enterToSend: saved.enterToSend !== false,
        autoReply: saved.autoReply === true,
        emojiSuggestions: saved.emojiSuggestions === true,
        // Existing automatic link conversion stays enabled until explicitly disabled.
        linkCards: saved.linkCards !== false,
        xhsCards: saved.xhsCards !== false,
        linkCardNoticeSeen: saved.linkCardNoticeSeen === true,
        xhsCardNoticeSeen: saved.xhsCardNoticeSeen === true,
    };
};

export const loadChatInputPreferences = (): ChatInputPreferences => {
    try {
        const saved = JSON.parse(localStorage.getItem(CHAT_INPUT_PREFERENCES_KEY) || 'null');
        return normalizeChatInputPreferences(saved);
    } catch {
        return { ...DEFAULT_CHAT_INPUT_PREFERENCES };
    }
};

export function saveChatInputPreferences(preferences: ChatInputPreferences) {
    try {
        const actionOrders = loadChatInputPreferences().actionOrders;
        localStorage.setItem(CHAT_INPUT_PREFERENCES_KEY, JSON.stringify(normalizeChatInputPreferences({ ...preferences, actionOrders })));
        return true;
    } catch {
        return false;
    }
};

/** Keep unavailable slots (e.g. voice) intact. New actions appear at the end. */
export function panelOrder(available: string[], saved: string[] = []) {
    const remaining = new Set(available);
    return [...saved.filter(id => remaining.delete(id)), ...remaining];
}

export function savePanelOrder(panel: ActionPanel, order: string[]) {
    const prefs = loadChatInputPreferences();
    const saved = prefs.actionOrders?.[panel] ?? [];
    let cursor = 0;
    const merged = saved.map(id => order.includes(id) ? order[cursor++] : id);
    const actionOrders = { ...prefs.actionOrders, [panel]: [...merged, ...order.slice(cursor)] };
    try {
        localStorage.setItem(CHAT_INPUT_PREFERENCES_KEY, JSON.stringify(normalizeChatInputPreferences({ ...prefs, actionOrders })));
        return true;
    } catch { return false; }
}

