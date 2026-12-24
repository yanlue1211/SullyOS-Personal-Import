/** Read-only projection of stored emotion narratives. The older evaluator
 * appended a diagnosis/next-turn action checklist; those sections are neither
 * facts nor part of the character's emotion. Do not rewrite saved buff data. */
export function emotionContextReference(injection?: string): string {
    if (!injection?.trim()) return '';
    const boundary = /^\s*(?:#{1,6}\s*)?(?:而你感受到的\s*(?:ta|TA|他|她)|这意味着你现在)\s*[:：]\s*/m.exec(injection);
    const narrative = (boundary ? injection.slice(0, boundary.index) : injection).trim();
    return narrative ? `【角色情绪参考｜不规定本轮怎么回应】\n${narrative}\n（以上是已有的情绪和念头，不是对方心理的定论或行动指令。结合眼下情况与你自己的性格自然回应，不必重提或修复旧话题。）\n\n` : '';
}
