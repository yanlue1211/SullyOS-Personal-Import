// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { ApiInput, ApiSecretInput } from '../components/settings/ApiInput';
import { editApiText, openApiSecret } from '../test/helpers/apiField';
import { handleLocalBack } from './localBackHandlers';
let host: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
it('rejects background autofill, accepts deliberate focused edits and rejects a focused autofill marker', () => {
  const changed = vi.fn();
  function Form() { const [value, set] = useState('saved'); return <ApiInput value={value} onChange={e => { set(e.target.value); changed(e.target.value); }} />; }
  act(() => root.render(<Form />)); const field = host.querySelector('input')!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'injected'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(field.value).toBe('saved'); expect(changed).not.toHaveBeenCalled();
  editApiText(field, 'manual'); expect(changed).toHaveBeenLastCalledWith('manual');
  const matches = vi.spyOn(field, 'matches').mockImplementation(selector => selector === ':autofill');
  editApiText(field, 'browser-filled'); expect(field.value).toBe('manual'); expect(changed).toHaveBeenCalledTimes(1); matches.mockRestore();
});
it('keeps a secret outside login fields; cancel/back never applies, explicit Apply changes only its caller', () => {
  const apply = vi.fn(); act(() => root.render(<ApiSecretInput value="saved-key" onApply={apply} />));
  expect(host.querySelector('input')).toBeNull(); expect(host.textContent).not.toContain('saved-key');
  let dialog = openApiSecret(host.querySelector('button')!); editApiText(dialog.querySelector('input')!, 'new-key');
  act(() => { handleLocalBack(); }); expect(document.querySelector('.api-secret-dialog')).toBeNull(); expect(apply).not.toHaveBeenCalled();
  dialog = openApiSecret(host.querySelector('button')!); editApiText(dialog.querySelector('input')!, 'new-key');
  act(() => [...dialog.querySelectorAll('button')].find(b => b.textContent === '应用')!.click());
  expect(apply).toHaveBeenCalledTimes(1); expect(apply).toHaveBeenCalledWith('new-key');
});
