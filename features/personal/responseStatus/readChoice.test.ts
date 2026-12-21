import { expect, it } from 'vitest';
import { RESPONSE_STATUS_SYSTEM, extractResponseStatus, readResponseStatus, proactiveResponseText } from './protocol';

it('offers separate parseable read and unread cards only for replies', () => {
  const samples = RESPONSE_STATUS_SYSTEM.match(/<回应状态>.*?<\/回应状态>/g) || [];
  expect(samples.map(sample => extractResponseStatus(sample)?.kind)).toEqual(['read', 'unread']);
  for (const sample of samples) {
    const card = extractResponseStatus(sample);
    expect(readResponseStatus(JSON.stringify(card))).toEqual(card);
    expect(proactiveResponseText(sample)).toBe('');
  }
});
