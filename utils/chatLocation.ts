const MAX_PLACE_LENGTH = 120;

export const CHAT_LOCATION_GUIDE =
    '\n【位置消息】可以发送你所在的地点或要分享的地点，单独一行写 [位置] 地点名称。用户发送的位置按聊天中的地点理解。';

export function encodeChatLocation(value: string): string | null {
    const place = value.trim().replace(/\s+/g, ' ');
    return place && place.length <= MAX_PLACE_LENGTH ? `[位置] ${place}` : null;
}

export function parseChatLocation(content: string): string | null {
    const place = content.trim().match(/^\[位置\][ \t]*(.{1,120})$/)?.[1].trim();
    return place || null;
}
