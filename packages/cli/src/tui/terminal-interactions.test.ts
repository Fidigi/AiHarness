import { expect, it, vi } from 'vitest';
import { TerminalInteractions } from './terminal-interactions.js';
import type { TerminalComponentContext } from '@ai-harness/core';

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

it('never renders private input, including paste/edits, and cancels a stale credential requester',async()=>{
  const ui=new TerminalInteractions(()=>{},value=>value.replaceAll('CODE','[REDACTED]')),owner=new AbortController(),caller=new AbortController(),prompt=ui.bindPrivateInput(owner.signal);
  const response=prompt('Code',caller.signal),frame=ui.render();ui.insert('CODE');expect(ui.render()).toEqual(frame);ui.key({name:'backspace'});expect(ui.render()).toEqual(frame);ui.key({name:'e'},'E');ui.key({name:'enter'});expect(await response).toBe('CODE');
  const cancelled=prompt('Again',caller.signal);ui.insert('PRIVATE');caller.abort();expect(await cancelled).toBeUndefined();expect(ui.active).toBe(false);ui.cancel();expect(await prompt('Retired',new AbortController().signal)).toBeUndefined();expect(ui.active).toBe(false);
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

it('hosts executable components in the existing FIFO with inert framed paste, filtered styles and exact values', async () => {
  const ui = new TerminalInteractions(() => {}, value => value.replaceAll('SECRET', '[redacted]'));
  const first = ui.request({ kind: 'confirm', title: 'First' });
  let context!: TerminalComponentContext<string>; const received: string[] = [], dispose = vi.fn();
  const component = ui.bindComponents()((ctx: TerminalComponentContext<string>) => {
    context = ctx; return { render: () => ['\x1b[31mSECRET\x1b]52;c;clipboard\x07<script>'], dispose,
      handleInput: data => { received.push(data); if (data === '\r') ctx.complete('native'); } };
  }, { title: 'Component' });
  await Promise.resolve(); expect(ui.render()?.[0]).toBe('Extension: First');
  ui.key({ name: 'enter' }); await first;
  expect(ui.render()?.join('\n')).toContain('\x1b[31m[redacted]<script>\x1b[0m');
  expect(ui.render()?.join('\n')).not.toMatch(/clipboard|SECRET|\x1b\]/);
  ui.insert('text\n/quit\x1b]0;bad\x07'); expect(received).toEqual(['\x1b[200~text\n/quit\x1b[201~']);
  expect(ui.key({ name: 'c', ctrl: true, sequence: '\x03' })).toBe(false);
  ui.key({ name: 'enter', sequence: '\r' }); expect(await component).toEqual({ status: 'completed', value: 'native' });
  expect(dispose).toHaveBeenCalledTimes(1); expect(context.requestRender()).toBe(false); expect(ui.active).toBe(false);
});

it('resizes executable frames, cancels on Escape and retires a stale component requester on generation change', async () => {
  let columns = 80;
  const ui = new TerminalInteractions(() => {}, text => text, () => ({ columns, rows: 24 }));
  const request = ui.bindComponents();
  const pending = request(() => ({ render: size => ['WIDTH ' + size.columns] }), { title: 'Resize' });
  await Promise.resolve(); expect(ui.render()).toContain('WIDTH 80');
  columns = 100; ui.resize(); expect(ui.render()).toContain('WIDTH 100');
  ui.key({ name: 'escape' }); expect(await pending).toEqual({ status: 'cancelled' });
  ui.cancel(); const factory = vi.fn(() => ({ render: () => [] }));
  expect(await request(factory, { title: 'Stale' })).toEqual({ status: 'cancelled' }); expect(factory).not.toHaveBeenCalled();
});

it('bounds executable output and shared queue before running an excess factory', async () => {
  const ui = new TerminalInteractions(() => {}, text => text);
  const pending = ui.bindComponents()(() => ({ render: () => ['x'.repeat(16_385)] }), { title: 'Too large' });
  await Promise.resolve(); expect(ui.render()).toBeUndefined();
  expect(await pending).toEqual({ status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' });
  const dialogs = Array.from({ length: 16 }, () => ui.request({ kind: 'confirm', title: 'Reserved' }));
  const factory = vi.fn(() => ({ render: () => [] }));
  await expect(ui.bindComponents()(factory, { title: 'Overflow' })).rejects.toThrow('queue is full'); expect(factory).not.toHaveBeenCalled();
  ui.close(); await Promise.all(dialogs);
});

it('withdraws executable components on caller/operation abort and normalizes render failure', async () => {
  const ui = new TerminalInteractions(() => {}, text => text), owner = new AbortController(), caller = new AbortController();
  const one = ui.bindComponents(owner.signal)(() => ({ render: () => [] }), { title: 'Caller', signal: caller.signal });
  caller.abort(); expect(await one).toEqual({ status: 'cancelled' });
  const two = ui.bindComponents(owner.signal)(() => ({ render: () => [] }), { title: 'Owner' });
  owner.abort(); expect(await two).toEqual({ status: 'cancelled' });
  const failed = ui.bindComponents()(() => ({ render: () => { throw new Error('PRIVATE'); } }), { title: 'Failure' });
  await Promise.resolve(); ui.render(); expect(await failed).toEqual({ status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' });
  expect(ui.active).toBe(false);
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
