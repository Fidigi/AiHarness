import { describe, expect, it } from 'vitest';
import { EditorState, rememberPrompt } from './editor-state.js';

describe('shared native terminal draft', () => {
  it('keeps 100 distinct prompts and recalls the latest original whitespace', () => {
    const history: string[] = [];
    for (let i = 0; i <= 100; i++) rememberPrompt(history, String(i));
    rememberPrompt(history, ' 2\n'); rememberPrompt(history, '  ');
    expect(history).toHaveLength(100);
    expect(history.slice(0, 2)).toEqual(['1', '3']);
    expect(history.slice(-2)).toEqual(['100', ' 2\n']);
  });
  it('fences text/caret ABA, undo and modal restoration without changing revision on reads',()=>{
    const editor=new EditorState();editor.replace('draft');const original=editor.revision;
    editor.perform('editor.left');editor.perform('editor.right');expect(editor.snapshot()).toEqual({value:'draft',cursor:5});expect(editor.revision).toBeGreaterThan(original);
    const before=editor.revision;editor.insert('!');editor.perform('editor.undo');expect(editor.snapshot().value).toBe('draft');expect(editor.revision).toBeGreaterThan(before);
    const captured=editor.revision;editor.snapshot();expect(editor.revision).toBe(captured);const restore=editor.suspend();restore();expect(editor.revision).toBeGreaterThan(captured);
  });
  it('moves/deletes whole combining, astral, flag and ZWJ graphemes', () => {
    for (const cluster of ['e\u0301', '🙂', '🇫🇷', '👩🏽‍💻', '界']) {
      const editor = new EditorState(); editor.replace('a' + cluster + 'b', 1 + cluster.length);
      editor.perform('editor.left'); expect(editor.snapshot().cursor).toBe(1);
      editor.perform('editor.right'); expect(editor.snapshot().cursor).toBe(1 + cluster.length);
      editor.perform('editor.backspace'); expect(editor.snapshot()).toEqual({ value: 'ab', cursor: 1 });
      editor.perform('editor.undo'); editor.perform('editor.left'); editor.perform('editor.delete');
      expect(editor.snapshot()).toEqual({ value: 'ab', cursor: 1 });
    }
  });
  it('keeps multiline Home/End and word edits, undo/redo and exact carets', () => {
    const editor = new EditorState(); editor.insert('one two\n界 three');
    editor.perform('editor.home'); expect(editor.snapshot().cursor).toBe(8);
    editor.perform('editor.end'); expect(editor.snapshot().cursor).toBe(15);
    editor.perform('editor.deleteWordLeft'); expect(editor.snapshot().value).toBe('one two\n界 ');
    editor.perform('editor.undo'); expect(editor.snapshot()).toEqual({ value: 'one two\n界 three', cursor: 15 });
    editor.perform('editor.redo'); expect(editor.snapshot().value).toBe('one two\n界 ');
    editor.perform('input.newline'); editor.perform('editor.undo'); expect(editor.snapshot().value).toBe('one two\n界 ');
    editor.insert('new'); editor.perform('editor.redo'); expect(editor.snapshot().value).toBe('one two\n界 new');
  });
  it('bounds undo history and resets it at submission', () => {
    const editor = new EditorState(); for (let i = 0; i < 110; i++) editor.insert('x');
    for (let i = 0; i < 110; i++) editor.perform('editor.undo');
    expect(editor.snapshot().value).toBe('x'.repeat(10));
    editor.reset(); editor.insert('kept'); editor.insert('!');
    const restore = editor.suspend(); editor.insert('modal query'); editor.reset(); restore();
    editor.perform('editor.undo'); expect(editor.snapshot()).toEqual({ value: 'kept', cursor: 4 });
    editor.reset(); editor.perform('editor.undo'); expect(editor.snapshot()).toEqual({ value: '', cursor: 0 });
  });
  it('snaps supplied carets and never admits foreign actions', () => {
    const editor = new EditorState(); editor.replace('🙂', 1); expect(editor.snapshot().cursor).toBe(2);
    expect(editor.perform('app.help')).toBe(false);
  });
});
