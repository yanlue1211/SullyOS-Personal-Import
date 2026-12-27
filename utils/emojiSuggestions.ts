import type { Emoji } from '../types';

const normalize = (text: string): string => text.normalize('NFKC').trim().toLowerCase();

// The picker replaces the array on edits. Prepare names once per library, never per keystroke.
export function prepareEmojiSuggestions(emojis: readonly Emoji[]) {
  const entries = emojis
    .filter((emoji) => emoji.url && emoji.name)
    .map((emoji) => ({ emoji, name: normalize(emoji.name) }));
  const longest = entries.reduce((n, item) => Math.max(n, item.name.length), 0);
  return (input: string, limit = 8): Emoji[] => {
    const query = normalize(input);
    if (!query || limit <= 0 || query.length > longest) return [];
    const seen = new Set<string>();
    const result: Emoji[] = [];
    // Keep at most limit unique URLs per rank; no sort, even for a very common prefix.
    const buckets = [new Map<string, Emoji>(), new Map<string, Emoji>(), new Map<string, Emoji>()];
    for (const { emoji, name } of entries) {
      const index = name.indexOf(query);
      if (index < 0) continue;
      const bucket = buckets[name === query ? 0 : index === 0 ? 1 : 2];
      if (bucket.size < limit && !bucket.has(emoji.url)) bucket.set(emoji.url, emoji);
      if (buckets[0].size >= limit) break;
    }
    for (const bucket of buckets)
      for (const [url, emoji] of bucket) {
        if (seen.has(url)) continue;
        seen.add(url);
        result.push(emoji);
        if (result.length >= limit) return result;
      }
    return result;
  };
}
export function findEmojiSuggestions(emojis: readonly Emoji[], input: string, limit = 8): Emoji[] {
  return prepareEmojiSuggestions(emojis)(input, limit);
}
