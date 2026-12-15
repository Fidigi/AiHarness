import { describe, expect, it, vi } from 'vitest';
import { stripVTControlCharacters } from 'node:util';
import { SessionManager } from '@ai-harness/core';
import chalk from 'chalk';
import { createTerminalStatus } from './status.js';
import { plainTerminalText, terminalWidth } from './terminal-text.js';
import { TerminalUI } from './terminal-ui.js';
import { FullscreenUI } from './fullscreen-ui';

function createScreen(columns = 40, rows = 12) {
  const chunks: string[] = [];
  return {
    screen: {
      columns,
      rows,
      isTTY: true,
      write: (chunk: string) => chunks.push(chunk),
    },
    chunks,
  };
}

describe('FullscreenUI', () => {
  it('owns display caches, redraws raw text after revision retirement and exports only original transcript',()=>{
    const {screen,chunks}=createScreen(80,20),ui=new FullscreenUI({output:screen});let revision=7;ui.setDisplayRevisionSource(()=>revision);ui.enter();
    const display={text:'DISPLAY_ONLY',revision};ui.addTranscriptEntry({type:'assistant',content:'ORIGINAL_MODEL_TEXT',display});display.text='MUTATED';ui.render();expect(chunks.at(-1)).toContain('DISPLAY_ONLY');expect(chunks.at(-1)).not.toContain('ORIGINAL_MODEL_TEXT');expect(ui.getTranscriptMarkdown()).toContain('ORIGINAL_MODEL_TEXT');expect(ui.getTranscriptMarkdown()).not.toContain('DISPLAY_ONLY');
    revision++;ui.render();expect(chunks.at(-1)).toContain('ORIGINAL_MODEL_TEXT');expect(chunks.at(-1)).not.toContain('DISPLAY_ONLY');ui.leave();
  });
  it('reflows only tool results when an admitted output preference changes', () => {
    const { screen, chunks } = createScreen(100, 20), ui = new FullscreenUI({ output: screen });
    ui.enter();
    let expanded: boolean | undefined = false;
    ui.setToolOutputView(() => expanded);
    ui.displayCommand('tool-name', 'RAW_TOOL_RESULT', undefined, true);
    ui.displayCommand('other', 'Visible command output');
    expect(chunks.at(-1)).toContain('[tool-name] [Tool output collapsed]');
    expect(chunks.at(-1)).not.toContain('RAW_TOOL_RESULT');
    expect(chunks.at(-1)).toContain('Visible command output');
    expanded = undefined;
    ui.render();
    expect(chunks.at(-1)).toContain('RAW_TOOL_RESULT');
    expect(chunks.at(-1)).not.toContain('[Tool output collapsed]');
    ui.leave();
  });
  it('falls back to raw content when a display cache cannot fit the existing entry budget',()=>{
    const {screen,chunks}=createScreen(80,20),ui=new FullscreenUI({output:screen});ui.setDisplayRevisionSource(()=>1);ui.enter();ui.addTranscriptEntry({type:'assistant',content:'RAW_BUDGET_FALLBACK',display:{revision:1,text:'x'.repeat(1024*1024)}});expect(chunks.at(-1)).toContain('RAW_BUDGET_FALLBACK');ui.leave();
  });
  it('uses the inert cache for regular transcript view but never for export',()=>{
    const ui=new TerminalUI();let revision=2;ui.setDisplayRevisionSource(()=>revision);ui.addTranscriptEntry({type:'assistant',content:'RAW_TRANSCRIPT',display:{text:'DISPLAY_TRANSCRIPT',revision}});
    const log=vi.spyOn(console,'log').mockImplementation(()=>{});try{ui.displayTranscript();expect(log.mock.calls.flat().join(' ')).toContain('DISPLAY_TRANSCRIPT');expect(ui.getTranscriptMarkdown()).toContain('RAW_TRANSCRIPT');log.mockClear();revision++;ui.displayTranscript();expect(log.mock.calls.flat().join(' ')).toContain('RAW_TRANSCRIPT');}finally{log.mockRestore();}
  });
  it('enters and leaves the ANSI alternate screen', () => {
    const { screen, chunks } = createScreen();
    const ui = new FullscreenUI({ output: screen });

    ui.enter();
    ui.leave();

    expect(chunks.join('')).toContain('\u001b[?1049h');
    expect(chunks.join('')).toContain('\u001b[?1049l');
    expect(ui.isActive()).toBe(false);
  });

  it.each(['transcript', 'resume-hint'] as const)('owns %s output only on final exit', mode => {
    const { screen, chunks } = createScreen(), ui = new FullscreenUI({ output: screen });
    ui.enter();
    ui.addTranscriptEntry({ type: 'assistant', content: 'SAFE_REPLY\x1b]52;c;PRIVATE_OSC\x07' });
    ui.setInput('UNSENT_DRAFT');
    ui.setViewProvider(() => ['ACTIVE_OVERLAY']);
    ui.leave();
    expect(chunks.at(-1)).toBe('\x1b[?25h\x1b[?1049l');
    ui.enter(); chunks.length = 0;
    ui.exitMessage('Goodbye', mode, 'resume fixture');
    ui.exitMessage('Duplicate', mode);
    expect(chunks.join('')).toBe(`\x1b[?25h\x1b[?1049l${mode === 'transcript' ? 'Assistant: SAFE_REPLY\n' : ''}Goodbye\nPour reprendre cette session :\nresume fixture\n`);
  });

  it('renders always, hidden and transient scrollbars without widening the frame', () => {
    vi.useFakeTimers();
    const { screen, chunks } = createScreen(), settings = { fullscreenScrollbar: 'always' as 'always' | 'hidden' | 'auto' };
    const ui = new FullscreenUI({ output: screen, viewportSettings: () => settings });
    try {
      ui.enter(); expect(chunks.at(-1)).toContain('┃');
      ui.writeOutput(Array.from({ length: 30 }, (_, index) => `line ${index}`).join('\n'));
      settings.fullscreenScrollbar = 'hidden'; ui.render();
      ui.scrollUp(); expect(chunks.at(-1)).not.toMatch(/[┃│]/u);
      settings.fullscreenScrollbar = 'auto'; ui.scrollUp();
      expect(chunks.at(-1)).toMatch(/[┃│]/u);
      expect(Math.max(...stripVTControlCharacters(chunks.at(-1)!).split('\n').map(terminalWidth))).toBe(screen.columns);
      vi.advanceTimersByTime(1_000);
      expect(chunks.at(-1)).not.toMatch(/[┃│]/u);
    } finally { ui.leave(); vi.useRealTimers(); }
  });

  it.each(['kitty', 'iterm2'] as const)('paints one owned %s preview, preserves it across repaints and retires it before exit', protocol => {
    const { screen, chunks } = createScreen(80, 24);
    const ui = new FullscreenUI({ output: screen, terminalImage: () => ({ protocol, cells: 8 }) });
    const image = { data: Buffer.alloc(5_000, 11).toString('base64'), width: 80, height: 48 };
    let current = true;
    ui.enter(); ui.displayToolImage(image, () => current);
    const packet = protocol === 'kitty' ? '\x1b_Ga=T' : '\x1b]1337;File=';
    expect(chunks.join('').split(packet)).toHaveLength(2);
    ui.setInput('not copied'); ui.render();
    expect(chunks.join('').split(packet)).toHaveLength(2);
    current = false; chunks.length = 0; ui.render();
    expect(chunks.join('')).not.toContain(packet);
    if (protocol === 'kitty') expect(chunks.join('')).toContain('\x1b_Ga=d,d=I');
    ui.exitMessage('Goodbye');
    expect(chunks.join('').split('\x1b[?1049l')[1]).toContain('[Image d’outil]');
    expect(chunks.join('').split('\x1b[?1049l')[1]).not.toContain(packet);
  });

  it('applies live layout preferences without modifying drafts or underlying transcript', () => {
    const { screen, chunks } = createScreen(60, 24);
    const settings = { editorPaddingX: 2, outputPad: 1 as 0 | 1, autocompleteMaxVisible: 3, showHardwareCursor: false,
      hideThinkingBlock: true, markdown: { codeBlockIndent: '    ' } };
    const ui = new FullscreenUI({ output: screen, layoutSettings: () => settings });
    const thinking = vi.fn(() => 'THINKING_PROJECTION');
    ui.enter(); ui.setInput('a🙂z', 1);
    expect(chunks.join('')).toContain('\x1b[?25l');
    expect(chunks.at(-1)).toContain('\x1b[7m🙂\x1b[27m');
    expect(stripVTControlCharacters(chunks.at(-1)!).split('\n').at(-1)).toBe('  > a🙂z');
    const original = '```ts\nRAW_CODE\n```';
    ui.addTranscriptEntry({ type: 'assistant', content: original, hiddenThinking: thinking });
    expect(thinking).not.toHaveBeenCalled();
    expect(stripVTControlCharacters(chunks.at(-1)!)).toContain('\n     RAW_CODE');
    expect(ui.getTranscriptMarkdown()).toContain(original);
    ui.showCompletions(['/aaa', '/bbb', '/ccc', '/ddd']);
    expect(chunks.at(-1)).toContain('/ccc'); expect(chunks.at(-1)).not.toContain('/ddd');
    ui.setInput('a🙂z', 1);
    settings.showHardwareCursor = true; settings.hideThinkingBlock = false; settings.outputPad = 0;
    ui.render();
    expect(chunks.at(-2)).toBe('\x1b[?25h');
    expect(chunks.at(-1)).toContain('THINKING_PROJECTION');
    expect(chunks.at(-1)).not.toContain('/ccc');
    expect(stripVTControlCharacters(chunks.at(-1)!)).toContain('\n    RAW_CODE');
    ui.leave();
  });

  it('renders transcript and input in separate regions', () => {
    const { screen, chunks } = createScreen();
    const ui = new FullscreenUI({ output: screen });
    ui.enter();
    chunks.length = 0;

    ui.addTranscriptEntry({ type: 'user', content: 'Bonjour' });
    ui.setPrompt('Session: ');
    ui.setInput('question');

    const frame = chunks.at(-1)!;
    expect(frame).toContain('Vous: Bonjour');
    expect(frame).toContain('Session: question');
    expect(frame).toContain('─'.repeat(40));
  });

  it('updates one ephemeral streaming region', () => {
    const { screen, chunks } = createScreen();
    const ui = new FullscreenUI({ output: screen });
    ui.enter();

    const stream = ui.startStreaming();
    stream.write('Bon');
    stream.write('jour');
    expect(chunks.at(-1)).toContain('Assistant: Bonjour');

    stream.finish();
    expect(ui.isCurrentlyStreaming()).toBe(false);
    expect(chunks.at(-1)).not.toContain('Assistant: Bonjour');
  });

  it('hides only the working line and restores the default after withdrawal', () => {
    const { screen, chunks } = createScreen(100, 20);
    const ui = new FullscreenUI({ output: screen });
    ui.enter();
    let current = true;
    const stream = ui.startStreaming(() => current ? '' : undefined);
    stream.write('Visible assistant text');
    expect(chunks.at(-1)).not.toContain('Réponse en cours');
    expect(chunks.at(-1)).toContain('Assistant: Visible assistant text');
    expect(ui.isCurrentlyStreaming()).toBe(true);
    current = false;
    ui.render();
    expect(chunks.at(-1)).toContain('Réponse en cours');
    stream.cancel();
    expect(chunks.at(-1)).toContain('Réponse interrompue');
    expect(ui.isCurrentlyStreaming()).toBe(false);
    ui.leave();
  });

  it('animates owned working frames during a quiet stream and stops after withdrawal or cancellation', () => {
    vi.useFakeTimers();
    const { screen, chunks } = createScreen(100, 20);
    const ui = new FullscreenUI({ output: screen });
    try {
      ui.enter();
      let current = true;
      const frame = (step = 0) => current ? ['First status', 'Second status'][step % 2] : undefined;
      ui.startStreaming(frame, true);
      expect(chunks.at(-1)).toContain('First status');
      vi.advanceTimersByTime(120);
      expect(chunks.at(-1)).toContain('Second status');
      current = false;
      vi.advanceTimersByTime(120);
      expect(chunks.at(-1)).toContain('Réponse en cours');
      expect(vi.getTimerCount()).toBe(0);
      current = true;
      const stream = ui.startStreaming(frame, true);
      stream.cancel();
      expect(vi.getTimerCount()).toBe(0);
    } finally { ui.leave(); vi.useRealTimers(); }
  });

  it('shows an admitted hidden-thinking label only on the live frame', () => {
    const { screen, chunks } = createScreen(100, 20);
    const ui = new FullscreenUI({ output: screen });
    ui.enter();
    const stream = ui.startStreaming();
    expect(chunks.at(-1)).not.toContain('Reasoning hidden');
    let current = true;
    stream.showHiddenThinking(() => current ? 'Reasoning hidden' : undefined);
    stream.write('Visible answer');
    expect(chunks.at(-1)).toContain('Reasoning hidden');
    expect(chunks.at(-1)).toContain('Visible answer');
    expect(ui.getTranscriptMarkdown()).not.toContain('Reasoning hidden');
    current = false;
    ui.render();
    expect(chunks.at(-1)).not.toContain('Reasoning hidden');
    stream.finish();
    expect(chunks.at(-1)).not.toContain('Reasoning hidden');
    current = true;
    ui.addTranscriptEntry({ type: 'assistant', content: 'Committed answer', hiddenThinking: () => current ? 'Reasoning hidden' : undefined });
    expect(chunks.at(-1)).toContain('Reasoning hidden');
    expect(chunks.at(-1)).toContain('Committed answer');
    expect(ui.getTranscriptMarkdown()).toContain('Committed answer');
    expect(ui.getTranscriptMarkdown()).not.toContain('Reasoning hidden');
    current = false;
    ui.render();
    expect(chunks.at(-1)).not.toContain('Reasoning hidden');
    ui.leave();
  });

  it('renders native MCP defaults and retained authorization in help', () => {
    const { screen, chunks } = createScreen(200, 40);
    const ui = new FullscreenUI({ output: screen });
    ui.enter(); ui.showHelp();
    const help = stripVTControlCharacters(chunks.at(-1)!);
    expect(help).toContain('exposition absente = direct');
    expect(help).toContain('listes autorisées, exclusions et lecture seule restent prioritaires');
    ui.leave();
  });

  it('routes command output into the viewport', () => {
    const { screen, chunks } = createScreen();
    const ui = new FullscreenUI({ output: screen });
    ui.enter();

    ui.writeOutput('\u001b[31mCommande terminée\u001b[39m');

    expect(chunks.at(-1)).toContain('Commande: Commande terminée');
    expect(chunks.at(-1)).not.toContain('\u001b[31m');
  });

  it('updates one shell command entry while output streams', () => {
    const { screen, chunks } = createScreen(80, 16);
    const ui = new FullscreenUI({ output: screen });
    ui.enter();

    const command = ui.startShellCommand('printf test', false);
    command.write('te');
    command.write('st');
    expect(chunks.at(-1)).toContain('Commande: $ printf test');
    expect(chunks.at(-1)).toContain('test');

    command.finish({ status: 'completed', exitCode: 0, truncated: false });
    expect(chunks.at(-1)).toContain('[code 0]');
  });

  it('renders actual status, keeps narrow/short resize frames bounded, and preserves panels/scroll/cleanup', async () => {
    const { screen, chunks } = createScreen(180, 30);
    const manager = new SessionManager();
    const session = await manager.create({ title: 'status session', cwd: '/actual' });
    await manager.addMessage(session.id, { role: 'assistant', content: 'reply', usage: { inputTokens: 5 } });
    const ui = new FullscreenUI({ output: screen });
    ui.setStatus(await createTerminalStatus({ sessionManager: manager, sessionId: session.id,
      cwd: '/actual', provider: 'mock', model: 'mock', resources: { skills: 1, prompts: 2, extensions: 3, instructions: 4, diagnostics: 0 } }));
    ui.enter();
    screen.columns = 80;
    screen.rows = 24;
    ui.render();
    const standard = chunks.at(-1)!;
    expect(standard).toContain('cwd /actual');
    expect(standard).toContain('session status session');
    expect(standard).toContain('model mock/mock');
    expect(standard).toContain('resources 1 skills');
    expect(standard).toContain('context ~');
    expect(standard).toContain('active path');
    expect(standard).toContain('full history (all branches)');
    expect(standard).toContain('editor ready');
    ui.setInputBusy(true);
    ui.writeOutput('Foreground command output before settlement');
    expect(chunks.at(-1)).toContain('editor busy');
    expect(chunks.at(-1)).not.toContain('editor ready · Enter send');
    const stream = ui.startStreaming();
    expect(chunks.at(-1)).toContain('editor ready · Enter steer · Alt+Enter follow-up');
    stream.finish();
    expect(chunks.at(-1)).toContain('editor busy');
    ui.setInputBusy(false);
    expect(chunks.at(-1)).toContain('editor ready · Enter send');
    screen.columns = 180;
    screen.rows = 30;
    let chrome=true;
    ui.setPanelProvider(() => ({lines:['extension panel'],...(chrome?{header:'Owned header',footer:'Owned footer\n'.repeat(100)}:{})}));
    const replaced=plainTerminalText(chunks.at(-1)!);
    expect(replaced.split('\n')[0]).toContain('Owned header');
    expect(replaced).toContain('Owned footer');expect(replaced).not.toContain('cwd /actual');
    screen.rows=6;ui.render();expect(plainTerminalText(chunks.at(-1)!).split('\n').length).toBeLessThanOrEqual(6);
    chrome=false;screen.rows=30;ui.render();expect(chunks.at(-1)).not.toContain('Owned header');
    expect(chunks.at(-1)).toContain('cwd /actual');
    for (let i = 0; i < 20; i++) ui.addTranscriptEntry({ type: 'user', content: `line ${i}` });
    ui.setInput('界🙂 editor text', 4);
    let frame = chunks.at(-1)!;
    expect(frame).toContain('cwd /actual');
    expect(frame).toContain('status session');
    expect(frame).toContain('1 skills');
    expect(frame).toContain('full history (all branches)');
    expect(frame).toContain('cost unknown');
    expect(frame).toContain('extension panel');
    ui.scrollUp(8);
    expect(chunks.at(-1)).not.toContain('Vous: line 19');
    ui.scrollDown(8);
    expect(chunks.at(-1)).toContain('Vous: line 19');
    for (const [width, height] of [[20, 12], [8, 6], [1, 2], [40, 14], [180, 30]]) {
      screen.columns = width;
      screen.rows = height;
      ui.render();
      frame = chunks.at(-1)!;
      const plain = plainTerminalText(frame.replace(/^\x1b\[2J\x1b\[H/, '').replace(/\x1b\[\d+D$/, ''));
      expect(plain.split('\n').length).toBeLessThanOrEqual(height);
      expect(plain.split('\n').every(line => terminalWidth(line) <= width)).toBe(true);
    }
    ui.leave();
    const count = chunks.length;
    ui.render();
    expect(chunks).toHaveLength(count);
    expect(chunks.at(-1)).toBe('\x1b[?25h\x1b[?1049l');
  });

  it('sanitizes panels/prompts/editor/transcript and split model/shell control strings while retaining theme SGR', () => {
    const { screen, chunks } = createScreen(80, 20);
    const previous = chalk.level;
    chalk.level = 3;
    try {
      const ui = new FullscreenUI({ output: screen });
      ui.enter();
      ui.setPanelProvider(() => ({lines:['panel\x1b]52;c;FORGED\x07']}));
      ui.setPrompt('prompt\x1b[2J: ');
      ui.setInput('editor\u009d0;FORGED\u009c');
      ui.addTranscriptEntry({ type: 'user', content: 'user\x1b[?1049l\x1b]0;FORGED\x1b\\' });
      const stream = ui.startStreaming();
      stream.write('model\x1b]52;c;');
      stream.write('FORGED\x1b');
      stream.write('\\ safe');
      expect(chunks.at(-1)).toContain('model safe');
      stream.finish();
      const shell = ui.startShellCommand('echo safe', false);
      shell.write('shell\x1b[');
      shell.write('2J safe');
      shell.finish({ status: 'completed', exitCode: 0, truncated: false });
      const frame = chunks.at(-1)!;
      expect(frame).not.toContain('FORGED');
      expect(frame.match(/\x1b\[2J/g)).toHaveLength(1); // renderer clear only
      expect(frame).not.toContain('\x1b[?1049l');
      expect(frame).toContain('\x1b[38;2;');
      expect(frame).toContain('shell safe');
    } finally { chalk.level = previous; }
  });

  it('renders bounded real multiline editor rows around the caret and keeps them after shrink', () => {
    const { screen, chunks } = createScreen(40, 12);
    const ui = new FullscreenUI({ output: screen }); ui.enter();
    ui.setInput('first\n界 e\u0301👩🏽‍💻\nthird', 2);
    expect(chunks.at(-1)).toContain('… 界 e\u0301👩🏽‍💻');
    expect(chunks.at(-1)).toContain('\x1b[2A');
    for (const [columns, rows] of [[8, 6], [1, 2], [40, 12]]) {
      screen.columns = columns; screen.rows = rows; ui.render();
      const lines = stripVTControlCharacters(chunks.at(-1)!).split('\n');
      expect(lines.length).toBeLessThanOrEqual(rows);
      expect(lines.every(line => terminalWidth(line) <= columns)).toBe(true);
    }
    ui.leave();
  });
  it('detects terminal support from both streams', () => {
    const input = { isTTY: true, setRawMode: vi.fn() };
    expect(FullscreenUI.isSupported(input as never, { isTTY: true })).toBe(true);
    expect(FullscreenUI.isSupported(input as never, { isTTY: false })).toBe(false);
  });
});
