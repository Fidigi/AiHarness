import { expect, it, vi } from 'vitest';
import { TerminalInteractions } from './terminal-interactions.js';

it('keeps exact values with duplicate labels, defaults confirm to No and renders inert bounded text', async () => {
  const ui = new TerminalInteractions(() => {}, value => value.replace('SECRET', '[redacted]'));
  const selected = ui.request({ kind: 'select', title: '\x1b]0;unsafe\x07SECRET', options: [{ label: 'Same', value: 'one' }, { label: 'Same', value: 'two' }] });
  expect(ui.render()?.join('\n')).not.toMatch(/unsafe|SECRET|\x1b/);
  ui.key({ name: 'down' }); ui.key({ name: 'enter' });
  expect(await selected).toEqual({ cancelled: false, value: 'two' });
  expect(selected.close()).toBe(false);
  const confirmed = ui.request({ kind: 'confirm', title: 'Confirm' }); ui.key({ name: 'enter' });
  expect(await confirmed).toEqual({ cancelled: false, value: false });
});

it('updates the head without reordering, cancels individually and retires old requester generations', async () => {
  const ui = new TerminalInteractions(() => {}, value => value), request = ui.bind();
  const first = request({ kind: 'confirm', title: 'First' }), second = request({ kind: 'confirm', title: 'Second' });
  first.update({ kind: 'select', title: 'Replacement', options: [{ label: 'New', value: 'new' }] });
  expect(ui.render()?.[0]).toBe('Extension: Replacement');
  ui.key({ name: 'enter' }); expect(await first).toEqual({ cancelled: false, value: 'new' });
  expect(ui.render()?.[0]).toBe('Extension: Second');
  ui.key({ name: 'escape' }); expect(await second).toEqual({ cancelled: true });
  ui.cancel(); expect(await request({ kind: 'confirm', title: 'Stale' })).toEqual({ cancelled: true });
  expect(ui.active).toBe(false);
  ui.close(); expect(await ui.request({ kind: 'confirm', title: 'Closed' })).toEqual({ cancelled: true });
});

it('retains deadlines on updates, respects caller/owner abort and refuses unsupported kinds without a dialog', async () => {
  vi.useFakeTimers();
  try {
    const ui = new TerminalInteractions(() => {}, value => value);
    const owner = new AbortController(), caller = new AbortController();
    const request = ui.bind(owner.signal);
    const pending = request({ kind: 'confirm', title: 'Deadline', timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(90); pending.update({ kind: 'confirm', title: 'Updated' });
    await vi.advanceTimersByTimeAsync(10); expect(await pending).toEqual({ cancelled: true });
    const aborted = request({ kind: 'confirm', title: 'Caller', signal: caller.signal }); caller.abort(); expect(await aborted).toEqual({ cancelled: true });
    const stopped = request({ kind: 'confirm', title: 'Owner' }); owner.abort(); expect(await stopped).toEqual({ cancelled: true });
    expect(await request({ kind: 'input', title: 'Not in this lot' })).toEqual({ cancelled: true });
    expect(ui.render()).toBeUndefined();
  } finally { vi.useRealTimers(); }
});

it('bounds queue and schema, consumes ordinary keys and leaves interrupts to the host', async () => {
  const ui = new TerminalInteractions(() => {}, value => value);
  expect(() => ui.request({ kind: 'select', title: 'Empty', options: [] })).toThrow();
  expect(() => ui.request({ kind: 'confirm', title: 'x'.repeat(16_385) })).toThrow();
  const handles = Array.from({ length: 16 }, () => ui.request({ kind: 'confirm', title: 'Bounded' }));
  expect(() => ui.request({ kind: 'confirm', title: 'Overflow' })).toThrow();
  expect(ui.key({ name: 'c', ctrl: true })).toBe(false);
  expect(ui.key({ name: 'd', ctrl: true })).toBe(false);
  expect(ui.key({ name: 'x' })).toBe(true);
  ui.cancel(); expect(await Promise.all(handles)).toEqual(handles.map(() => ({ cancelled: true })));
});
