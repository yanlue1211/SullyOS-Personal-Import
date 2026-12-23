import {readChatTranslationConfig} from '../chatOutputStylePrompt';
export function groupTranslationConfig(
    group: { translationEnabled?: boolean } | null | undefined,
    memberId: string,
): { enabled: boolean; sourceLang: string; targetLang: string } | undefined {
    if (group?.translationEnabled !== true) return undefined;
    const config = readChatTranslationConfig(memberId);
    return config?.enabled ? config : undefined;
}

/** 这位成员在本群可以发语音：群开了「语音」，且成员在私聊里开着语音消息。 */
export function isGroupVoiceActive(
    group: { voiceEnabled?: boolean } | null | undefined,
    member: { chatVoiceEnabled?: boolean },
): boolean {
    return group?.voiceEnabled === true && member.chatVoiceEnabled === true;
}
