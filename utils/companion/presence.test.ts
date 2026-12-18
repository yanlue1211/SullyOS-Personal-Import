import { expect, it, vi } from 'vitest';
import { holdCompanionPresence, isCompanionPresent, subscribeCompanionPresence } from './presence';

it('holds only the selected character and releases once after the last owner leaves', () => {
  const changed = vi.fn(), unsubscribe = subscribeCompanionPresence(changed);
  const first = holdCompanionPresence('one'), second = holdCompanionPresence('one');
  try {
    expect(isCompanionPresent('one')).toBe(true); expect(isCompanionPresent('two')).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
    first(); first(); expect(isCompanionPresent('one')).toBe(true);
    second(); expect(isCompanionPresent('one')).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  } finally { first(); second(); unsubscribe(); }
});

it('keeps real phone and Companion ownership independent and records exit without a persisted live lock',async()=>{
 const guard=await import('../amsgInteractionGuard');
 const id='companion-real-phone';localStorage.clear();
 guard.setAmsgActiveCall(id,true);const first=holdCompanionPresence(id);
 first();guard.noteAmsgCompanionSceneEnded(id,2000);expect(guard.isAmsgActiveCall(id)).toBe(true);
 const second=holdCompanionPresence(id);guard.setAmsgActiveCall(id,false,3000);expect(guard.isAmsgActiveCall(id)).toBe(true);
 second();guard.noteAmsgCompanionSceneEnded(id,4000);expect(guard.isAmsgActiveCall(id)).toBe(false);expect(guard.getAmsgLastSceneEndedAt(id)).toBe(4000);
 localStorage.clear();
});
