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
    expect(await request({ kind: 'custom', title: 'Not in this lot' })).toEqual({ cancelled: true });
    expect(ui.render()).toBeUndefined();
  } finally { vi.useRealTimers(); }
});

it('edits Unicode input and multiline prefills without submitting pasted commands', async () => {
  const ui = new TerminalInteractions(() => {}, value => value.replaceAll('SECRET', '[redacted]'));
  const input = ui.request({ kind: 'input', title: 'Input', placeholder: 'Hint' });
  ui.insert('界👩‍💻'); ui.key({ name: 'backspace' }); ui.insert('text\n/quit');
  ui.key({ name: 'enter' });
  expect(await input).toEqual({ cancelled: false, value: '界text /quit' });
  const editor = ui.request({ kind: 'editor', title: 'Editor', output: 'SECRET first' });
  expect(ui.render()?.join('\n')).not.toContain('SECRET');
  ui.key({ name: 'enter' }); ui.insert('second\n/quit');
  ui.key({ name: 'up' }); ui.key({ name: 'home' }); ui.insert('X'); ui.key({ name: 'z', ctrl: true });
  ui.key({ name: 'down' }); ui.key({ name: 'end' }); ui.key({ name: 'backspace' }); ui.insert('t');
  expect(ui.active).toBe(true);
  ui.key({ name: 's', ctrl: true });
  expect(await editor).toEqual({ cancelled: false, value: '[redacted] first\nsecond\n/quit' });
});

it('preserves same-kind drafts/undo on update, resets on kind change and refuses oversized edits atomically', async () => {
  const ui = new TerminalInteractions(() => {}, value => value);
  const handle = ui.request({ kind: 'editor', title: 'Editor', output: 'base' });
  ui.insert(' draft'); handle.update({ kind: 'editor', title: 'New title', output: 'Not a draft replacement' });
  ui.key({ name: 'z', ctrl: true }); ui.key({ name: 'z', meta: true });
  ui.insert('界'.repeat(6_000));
  expect(ui.render()?.join('\n')).toContain('edit discarded');
  ui.key({ name: 's', ctrl: true }); expect(await handle).toEqual({ cancelled: false, value: 'base draft' });
  const changed = ui.request({ kind: 'input', title: 'Input' }); ui.insert('old');
  changed.update({ kind: 'editor', title: 'Other kind', output: 'fresh' });
  ui.key({ name: 's', ctrl: true }); expect(await changed).toEqual({ cancelled: false, value: 'fresh' });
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
