import { readAssistantMessage, splitInlineThinking } from './assistantThinking';

/** Keep labelled reasoning out of study materials, including JSON and saved notes. */
export function studyBody(message: unknown, allowEmpty = false): string {
    const parts = readAssistantMessage(message);
    const visible = splitInlineThinking(parts.content).content.trim();
    if (visible) return visible;
    if (parts.reasoning.trim() || parts.content.trim()) {
        throw new Error('模型仅返回了思考过程，未返回正文。请重试，或更换模型。');
    }
    if (allowEmpty) return '';
    throw new Error('模型未返回正文，请重试。');
}

export function quizAnswerLabel(q: {type: string}, answer = ''): string {
    if (q.type !== 'true_false') return answer;
    const key = answer.trim().toLowerCase();
    return key === 'true' ? '正确' : key === 'false' ? '错误' : answer;
}
