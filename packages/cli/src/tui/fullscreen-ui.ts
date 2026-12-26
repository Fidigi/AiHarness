import chalk from 'chalk';
import type { RasterPreview } from '@ai-harness/core';
import { graphicsSequence, removeKittyImage, sizePreview, type TerminalImageOptions, type TerminalImagePlacement } from './terminal-graphics.js';
import {
  TerminalUI,
  type ShellCommandWriter,
  type TerminalOptions,
  type TranscriptEntry,
} from './terminal-ui.js';
import { statusLines } from './status.js';
import { FullscreenViewport } from './fullscreen-viewport.js';
import type { TerminalMouseEvent } from '../utils/keypress-gate.js';
import { clipTerminalText, plainTerminalText, tailTerminalText, terminalWidth, wrapTerminalText } from './terminal-text.js';

interface ScreenWriter {
  write(chunk: string): unknown;
  columns?: number;
  rows?: number;
  isTTY?: boolean;
}

export interface FullscreenOptions extends TerminalOptions {
  output?: ScreenWriter;
  columns?: number;
  rows?: number;
  mouse?: boolean;
  viewportSettings?: ConstructorParameters<typeof FullscreenViewport>[0];
  copySelection?: (text: string, current: () => boolean) => void | Promise<unknown>;
}

const caretGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
type ScreenEntry=Omit<TranscriptEntry,'timestamp'>;
interface InlinePreview { image: RasterPreview; id: number; start: number; placement: TerminalImagePlacement; protocol: TerminalImageOptions['protocol'] }
interface PaintedPreview { key: string; row: number; preview: InlinePreview }

const MAX_SCREEN_BYTES = 16 * 1024 * 1024;
const MAX_SCREEN_ENTRY_BYTES = 1024 * 1024;

/**
 * Fullscreen terminal backend based on the ANSI alternate screen.
 *
 * It deliberately uses Node terminal primitives instead of a native ncurses
 * addon, which keeps the CLI portable on supported Node versions and in the
 * project's slim Docker image.
 */
export class FullscreenUI extends TerminalUI {
  private readonly output: ScreenWriter;
  private readonly configuredColumns?: number;
  private readonly configuredRows?: number;
  private readonly screenEntries: ScreenEntry[] = [];
  private screenBytes = 0;
  private toolImage?: { entry: ScreenEntry; image: RasterPreview; id: number; current: () => boolean };
  private paintedImage?: PaintedPreview;
  private active = false;
  private screenEpoch = 0;
  private promptLabel = '> ';
  private inputValue = '';
  private inputCursor = 0;
  private completions: string[] = [];
  private hardwareCursor = true;
  private editorFrame?:{value:string;cursor:number};
  onDraftChange?: (text:string,cursor:number)=>void;

  setEditorFrame(frame?:{value:string;cursor:number}):void {
    if(!frame&&!this.editorFrame)return;
    this.editorFrame=frame;
    this.render();
  }
  private inputBusy = false;
  private status = 'Prêt';
  private streamingContent = '';
  private streamingDiagram?: { text: string; width: number };
  private streamEpoch?: object;
  private readonly diagramFrames = new Map<string, { text: string; width: number }>();
  private workingFrame?: (step?: number) => string | undefined;
  private workingStep = 0;
  private workingTimer?: NodeJS.Timeout;
  private hiddenThinkingFrame?: () => string | undefined;
  private readonly viewport: FullscreenViewport;
  private readonly mouseMode?: 1002 | 1003;
  private panelProvider?: () => {lines:string[];header?:string;footer?:string} | undefined;
  private viewProvider?: () => string[] | undefined;

  constructor(options: FullscreenOptions = {}) {
    super({ ...options, title: options.title ?? 'AiHarness CLI' });
    this.output = options.output ?? process.stdout;
    this.configuredColumns = options.columns;
    this.configuredRows = options.rows;
    this.viewport = new FullscreenViewport(options.viewportSettings ?? (() => ({})), () => this.render(), text => {
      const safe = this.safeText(text), epoch = this.screenEpoch;
      if (safe && Buffer.byteLength(safe) <= 65_536) {
        void Promise.resolve(options.copySelection?.(safe, () => this.active && epoch === this.screenEpoch)).catch(() => undefined);
      }
    });
    if (options.mouse) {
      const term = process.env.TERM ?? '';
      if (term && term !== 'dumb') this.mouseMode = /^(?:screen|tmux)/u.test(term) || ['TMUX', 'STY', 'ZELLIJ'].some(key => process.env[key] !== undefined) ? 1002 : 1003;
    }
  }

  mouse(event: TerminalMouseEvent): void { if (this.active && this.mouseMode) this.viewport.mouse(event); }
  copyManualSelection(): boolean { return this.active && this.viewport.copyManualSelection(); }

  static isSupported(
    input: Pick<NodeJS.ReadStream, 'isTTY' | 'setRawMode'> = process.stdin,
    output: Pick<NodeJS.WriteStream, 'isTTY'> = process.stdout,
  ): boolean {
    return Boolean(input.isTTY && output.isTTY && typeof input.setRawMode === 'function');
  }

  isActive(): boolean {
    return this.active;
  }

  enter(): void {
    if (this.active) return;
    this.active = true;
    this.hardwareCursor = true;
    this.output.write(`\x1b[?1049h\x1b[?25h${this.mouseMode ? `\x1b[?${this.mouseMode}h\x1b[?1006h` : ''}`);
    this.render();
  }

  leave(): void {
    if (!this.active) return;
    this.active = false;
    this.screenEpoch++;
    this.stopWorkingAnimation();
    this.viewport.stop();
    this.clearPaintedImage();
    this.output.write(`${this.mouseMode ? `\x1b[?${this.mouseMode}l\x1b[?1006l` : ''}\x1b[?25h\x1b[?1049l`);
  }

  welcome(): void {
    this.enter();
    this.status = 'Tapez /help pour afficher les commandes';
    this.render();
  }

  protected override onThemeChanged(): void {
    this.render();
  }

  protected override onStatusChanged(): void { this.render(); }

  override displayStatus(): void { this.render(); }

  /** Command output can repaint before the host releases foreground input ownership. */
  setInputBusy(busy: boolean): void {
    if (this.inputBusy === busy) return;
    this.inputBusy = busy;
    this.render();
  }

  protected override editorStatus(): string {
    return this.inputBusy && !this.isStreaming ? 'busy' : super.editorStatus();
  }

  setPanelProvider(provider: NonNullable<FullscreenUI['panelProvider']>): void {
    this.panelProvider = provider;
    this.render();
  }

  /** Optional host-owned view; transcript, stream and scroll position are retained underneath. */
  setViewProvider(provider: () => string[] | undefined): void {
    this.viewProvider = provider;
    this.render();
  }

  setPrompt(label: string): void {
    this.promptLabel = this.safeText(label).replace(/[\n\t]/g, ' ') || '> ';
    this.render();
  }

  setInput(value: string, cursor: number = value.length): void {
    this.completions = [];
    this.inputValue = this.safeText(value);
    this.inputCursor = Math.min(this.inputValue.length,
      this.safeText(value.slice(0, Math.max(0, Math.min(value.length, cursor)))).length);
    this.editorFrame=undefined;
    this.onDraftChange?.(value,cursor);
    this.render();
  }

  showCompletions(candidates: string[]): void {
    this.completions = candidates.slice(0, this.layoutSettings?.().autocompleteMaxVisible ?? 5);
    this.render();
  }

  clearCompletions(): void { if (this.completions.length) { this.completions = []; this.render(); } }

  displayUserMessage(_content: string): void {
    this.status = 'Message envoyé';
    this.render();
  }

  displayAssistantMessage(content: string): void {
    this.addTranscriptEntry({ type: 'assistant', content });
  }

  addTranscriptEntry(entry: Omit<TranscriptEntry, 'timestamp'>): void {
    const safeEntry = this.ownTranscriptEntry(entry);
    super.addTranscriptEntry(safeEntry);
    this.addScreenEntry(safeEntry);
    this.render();
  }

  override displayToolImage(image?: RasterPreview, current = () => true): void {
    if (!current()) return;
    const entry: ScreenEntry = { type: 'command', content: '[Image d’outil]' };
    this.addScreenEntry(entry);
    this.toolImage = image ? { entry, image, id: this.nextImageId(), current } : undefined;
    this.render();
  }

  writeOutput(output: string): void {
    if (!output) return;
    this.addScreenEntry({ type: 'command', content: this.stripAnsi(this.safeText(output)) });
    this.render();
  }

  override writeExplicitCredentialReveal(output: string): void {
    const wasActive = this.active;
    if (wasActive) this.leave();
    process.stdout.write(`${output}\n\n`);
    if (wasActive) this.enter();
  }

  displayCommand(name: string, output: string, display?:TranscriptEntry['display'], toolResult = false): void {
    if (display || toolResult) this.addTranscriptEntry({type:'command',content:`[${name}]\n${output}`,
      ...(toolResult ? {toolResult:name} : {}), ...(display ? {display:{text:`[${name}]\n${display.text}`,revision:display.revision}} : {})});
    else this.writeOutput(`[${name}]\n${output}`);
  }

  showError(message: string): void {
    this.addScreenEntry({ type: 'system', content: `[Erreur] ${this.safeText(message)}` });
    this.status = 'Erreur';
    this.render();
  }

  showHelp(): void {
    this.writeOutput([
      'Commandes principales',
      '/help · /new [titre] · /list [filtre] · /switch <id>',
      '/provider · /model · /compact · /search <texte> · /tree',
      '/edit · /export · /import · /settings · /extensions · /tools · /trust · /reload · /exit',
      '/mcp [status|tools|exposure|test] : inspecter/gérer MCP (status est passif)',
      'MCP : exposition absente = direct ; codemode par script ; deferred après tool_search.',
      'Hidden non appelable par le modèle ; listes autorisées, exclusions et lecture seule restent prioritaires.',
      '/share [heures] · /bug [description] : vérifier les données privées avant publication',
      'Confidentialité : relire exports, partages et diagnostics ; le masquage ne reconnaît pas tous les secrets.',
      '!commande (contexte) · !!commande (hors contexte)',
      '',
      'Entrée : envoyer/steer · Alt+Entrée ou Ctrl+Q : follow-up · Alt+↑ : rappeler la file',
      'Escape/Ctrl+C : interrompre · double Escape à vide : voir doubleEscapeAction',
      '↑/↓ historique · Alt+↓ transcript · Ctrl+L rafraîchir',
      'F1 / Alt+K : actions et raccourcis · filtre + Entrée · Escape pour revenir',
      'Alt+J : nouvelle ligne · Ctrl+←/→ ou Alt+B/F : mots · Alt+Backspace/D : supprimer un mot',
      this.wsl ? 'Ctrl+Z / Alt+Z : annuler · Alt+Q : restaurer la file · Alt+V / Ctrl+V : coller le presse-papiers'
        : 'Ctrl+Z / Alt+Z : annuler/rétablir le brouillon (historique borné, pas les messages envoyés)',
      'Collage bracketed paste : inerte avant Entrée, maximum 64 Kio ; sinon saisie ordinaire.',
      'Molette et barre : défiler · glisser : sélectionner · Ctrl+X : copier si la copie automatique est désactivée.',
      'Clavier enrichi, liens et images d’outil : disponibles selon le terminal, sinon repli natif ou texte.',
      '/settings distingue les préférences stockées non prises en charge du comportement actif.',
    ].join('\n'));
  }

  displaySearchResults(query: string): void {
    const result = this.searchTranscript(query);
    if (result.matches.length === 0) {
      this.writeOutput(`Aucun résultat pour « ${query} »`);
      return;
    }

    const lines = result.matches.map(entry => {
      const label = entry.type === 'user' ? 'Vous' : 'Assistant';
      return `${label}: ${entry.content}`;
    });
    this.writeOutput(`Résultats pour « ${query} » (${result.totalMatches})\n${lines.join('\n\n')}`);
  }

  override exitMessage(message: string, mode: 'transcript' | 'resume-hint' = 'transcript', resumeCommand?: string): void {
    if (!this.active) return;
    this.leave();
    if (mode === 'transcript') {
      // Replay committed presentation only: no editor, overlays, animation or partial reply.
      for (const entry of this.screenEntries) {
        const text = this.safeText(this.displayText({ ...entry, hiddenThinking: undefined }));
        this.output.write(`${this.padOutput(this.transcriptLabel(entry.type) + this.indentCodeFences(text))}\n`);
      }
    }
    this.output.write(`${this.safeText(message)}\n`);
    if (resumeCommand) this.output.write(`Pour reprendre cette session :\n${this.safeText(resumeCommand)}\n`);
  }

  clear(): void {
    this.render();
  }

  startMultiLineEditor(): void {
    this.isMultiLineMode = true;
    this.multiLineBuffer = [];
    this.status = 'Mode multi-lignes · /send pour envoyer · /cancel pour annuler';
    this.render();
  }

  cancelMultiLineEditor(): void {
    this.exitMultiLineEditor();
    this.status = 'Édition multi-lignes annulée';
    this.render();
  }

  addMultiLineBuffer(line: string): void {
    super.addMultiLineBuffer(line);
    this.status = `Mode multi-lignes · ${this.multiLineBuffer.length} ligne(s)`;
    this.render();
  }

  startShellCommand(command: string, excludedFromContext: boolean): ShellCommandWriter {
    const policy = excludedFromContext ? 'hors contexte modèle' : 'inclus dans le contexte modèle';
    const safeCommand = this.safeText(command);
    const entry: ScreenEntry = { type: 'command', content: `$ ${safeCommand}\n(${policy})` };
    this.addScreenEntry(entry);
    super.addTranscriptEntry({ type: 'command', content: `$ ${safeCommand} (${policy})` });
    const redactor = this.createSafeTextRedactor();
    let output = '';
    let outputBounded = false;
    this.status = 'Commande en cours… · Ctrl+C pour annuler';
    this.render();
    const append = (chunk: string): void => {
      output += chunk;
      if (output.length > 50_000) {
        output = output.slice(-50_000);
        outputBounded = true;
      }
      this.updateScreenEntry(entry, `$ ${safeCommand}\n(${policy})\n${outputBounded ? '[… sortie précédente masquée …]\n' : ''}${output}`);
    };
    return {
      write: chunk => {
        append(redactor.push(chunk));
        this.render();
      },
      finish: summary => {
        append(redactor.flush());
        const status = summary.status === 'cancelled'
          ? 'annulée'
          : `code ${summary.exitCode ?? 'inconnu'}`;
        const details = [status, summary.truncated ? 'tronquée' : undefined,
          summary.fullOutputError ? `sortie complète indisponible : ${this.safeText(summary.fullOutputError)}` : undefined].filter(Boolean).join(' · ');
        this.updateScreenEntry(
          entry,
          `$ ${safeCommand}\n(${policy})\n${outputBounded ? '[… sortie précédente masquée …]\n' : ''}${output || '(aucune sortie)'}\n[${details}]${summary.fullOutputPath ? `\n[sortie complète : ${this.safeText(summary.fullOutputPath)}]` : ''}`,
        );
        this.status = summary.status === 'cancelled' ? 'Commande interrompue' : 'Commande terminée';
        this.render();
      },
    };
  }

  private stopWorkingAnimation(): void {
    clearInterval(this.workingTimer);
    this.workingTimer = undefined;
  }

  startStreaming(workingFrame?: (step?: number) => string | undefined, animated = false, runSignal?: AbortSignal): ReturnType<TerminalUI['startStreaming']> {
    this.stopWorkingAnimation();
    const epoch = {};
    this.streamEpoch = epoch;
    this.streamingDiagram = undefined;
    this.workingFrame = workingFrame;
    this.workingStep = 0;
    if (animated && this.active) this.workingTimer = setInterval(() => {
      this.workingStep++;
      if (this.workingFrame?.(this.workingStep) === undefined) this.stopWorkingAnimation();
      this.render();
    }, 120).unref();
    this.hiddenThinkingFrame = undefined;
    this.isStreaming = true;
    this.streamingContent = '';
    this.status = 'Réponse en cours…';
    const redactor = this.createSafeTextRedactor();
    this.render();
    const append = (text: string): void => {
      if (!text) return;
      this.streamingContent += text;
      if (Buffer.byteLength(this.streamingContent) > MAX_SCREEN_ENTRY_BYTES) {
        this.streamingContent = '[… réponse précédente masquée …]\n'
          + this.streamingContent.slice(-Math.floor(MAX_SCREEN_ENTRY_BYTES / 2));
      }
    };
    const finish = (status: string): void => {
      append(redactor.flush());
      this.isStreaming = false;
      this.streamingContent = '';
      this.streamingDiagram = undefined;
      this.streamEpoch = undefined;
      this.stopWorkingAnimation();
      this.workingFrame = undefined;
      this.hiddenThinkingFrame = undefined;
      this.status = status;
      this.render();
    };
    return {
      write: async (text: string) => {
        if (!this.isStreaming || this.streamEpoch !== epoch || runSignal?.aborted) return;
        append(redactor.push(text));
        const raw = this.streamingContent, width = this.diagramWidth();
        if (this.mermaidMode() === 'streaming' && /mermaid/iu.test(raw)) {
          const projected = await this.mermaid.project(raw, width, runSignal);
          if (this.streamEpoch !== epoch || raw !== this.streamingContent || runSignal?.aborted) return;
          this.streamingDiagram = width === this.diagramWidth() && projected !== raw ? { text: projected, width } : undefined;
        }
        this.render();
      },
      showHiddenThinking: frame => {
        if (!this.isStreaming) return;
        this.hiddenThinkingFrame = frame;
        this.render();
      },
      finish: () => finish('Réponse terminée'),
      cancel: () => finish('Réponse interrompue'),
    };
  }

  private diagramWidth(): number { return Math.max(1, (this.configuredColumns ?? this.output.columns ?? 80) - 2); }

  async rememberMermaid(content: string, signal: AbortSignal, current: () => boolean): Promise<void> {
    if (this.mermaidMode() === 'off' || !current() || !/mermaid/iu.test(content)) return;
    const raw = this.safeText(content), width = this.diagramWidth();
    const text = await this.mermaid.project(raw, width, signal, true);
    if (text === raw || signal.aborted || !current()) return;
    this.diagramFrames.set(raw, { text, width });
    if (this.diagramFrames.size > 16) this.diagramFrames.delete(this.diagramFrames.keys().next().value!);
  }

  scrollUp(lines = 3): void { this.viewport.scroll(-lines); }

  scrollDown(lines = 3): void { this.viewport.scroll(lines); }

  render(): void {
    if (!this.active) return;

    const width = Math.max(1, this.configuredColumns ?? this.output.columns ?? 80);
    const height = Math.max(2, this.configuredRows ?? this.output.rows ?? 24);
    const layout = this.layoutSettings?.();
    const outputPad = layout ? layout.outputPad ?? 1 : 0;
    const innerWidth = Math.max(1, width - 2);
    const view = this.viewProvider?.();
    const hardwareCursor = Boolean(view || !layout || layout.showHardwareCursor);
    if (this.hardwareCursor !== hardwareCursor) {
      this.hardwareCursor = hardwareCursor;
      this.output.write(hardwareCursor ? '\x1b[?25h' : '\x1b[?25l');
    }
    const chrome=view?undefined:this.panelProvider?.();
    const panels = [...(chrome?.lines ?? []), ...(!view ? this.completions : [])]
      .slice(0, 32)
      .flatMap(panel => this.wrap(this.stripAnsi(this.safeText(panel)), width))
      .slice(0, Math.max(0, height - 7));
    const footerBudget = Math.max(0, height - 6 - panels.length);
    const footer = chrome?.footer
      ? this.wrap(this.stripAnsi(this.safeText(chrome.footer)),width).slice(0,footerBudget)
      : this.statusVisible && this.terminalStatus
      ? statusLines(this.terminalStatus, this.editorStatus(), width, footerBudget)
        .map(line => chalk.hex(this.theme.colors.muted)(this.safeText(line))) : [];
    const editorFrame=view?undefined:this.editorFrame;
    const inputValue=editorFrame?.value??this.inputValue,inputCursor=editorFrame?.cursor??this.inputCursor;
    const logicalLines = inputValue.split('\n');
    const activeLine = inputValue.slice(0, inputCursor).split('\n').length - 1;
    const editorHeight = Math.min(3, logicalLines.length, Math.max(1, height - 4 - panels.length - footer.length));
    const editorStart = Math.max(0, Math.min(activeLine - Math.floor(editorHeight / 2), logicalLines.length - editorHeight));
    const editorLines = logicalLines.slice(editorStart, editorStart + editorHeight);
    const viewportHeight = Math.max(0, height - 3 - editorHeight - panels.length - footer.length);
    const separator = chalk.hex(this.theme.colors.borderMuted)('─'.repeat(width));
    const working = !view && this.isStreaming ? this.workingFrame?.(this.workingStep) : undefined;
    const heading = chrome?.header ?? this.title;
    const status = working ?? (chrome?.header ? '' : this.status);
    const title = this.fit(` ${this.safeText(status ? `${heading} · ${status}` : heading).replace(/\s+/g, ' ')} `, width);
    const transcript = view
      ? { lines: view.map(line => this.safeText(line)) } : this.getRenderedTranscriptLines(viewportHeight, outputPad);
    const streamText = this.mermaidMode() === 'streaming' && this.streamingDiagram && this.streamingDiagram.width <= innerWidth
      ? this.streamingDiagram.text : this.streamingContent;
    const streaming = !view && streamText
      ? this.wrap(`Assistant: ${this.indentCodeFences(streamText)}`, innerWidth)
          .map(line => ' '.repeat(outputPad) + chalk.hex(this.theme.colors.text)(line))
      : [];
    const thinking = !view && this.isStreaming && !layout?.hideThinkingBlock ? this.hiddenThinkingFrame?.() : undefined;
    const allLines = [...transcript.lines, ...(thinking ? [' '.repeat(outputPad) + this.safeText(thinking)] : []), ...streaming];
    const start = this.viewport.layout(width, panels.length + 2, viewportHeight, allLines, Boolean(view));
    const visible = allLines.slice(view ? 0 : start, (view ? 0 : start) + viewportHeight);
    while (visible.length < viewportHeight) visible.unshift('');
    const bar = this.viewport.scrollbar();
    const gutter = (row: number): string => bar
      ? chalk.hex(this.theme.colors.muted)(row >= bar.head && row < bar.head + bar.size ? '┃' : '│') : ' ';

    const lineStart = inputValue.slice(0, inputCursor).lastIndexOf('\n') + 1;
    const caret = inputCursor - lineStart;
    const label = editorFrame?'':activeLine === 0 ? this.promptLabel : '… ';
    const editorPad = Math.min(layout?.editorPaddingX ?? 0, Math.floor((width - 1) / 2));
    const editorWidth = width - 2 * editorPad;
    const windowBefore = tailTerminalText((label + logicalLines[activeLine]!.slice(0, caret)).replace(/\t/g, ' '), editorWidth - 1);
    const input = editorLines.map((line, index) => {
      const absolute = editorStart + index;
      let text: string;
      if (absolute === activeLine) {
        const rest = clipTerminalText(line.slice(caret).replace(/\t/g, ' '), editorWidth - terminalWidth(windowBefore));
        const first = caretGraphemes.segment(rest)[Symbol.iterator]().next().value?.segment ?? '';
        text = windowBefore + (hardwareCursor ? rest : `\x1b[7m${first || ' '}\x1b[27m${rest.slice(first.length)}`);
      } else text = (editorFrame ? '' : absolute === 0 ? this.promptLabel : '… ') + line.replace(/\t/g, ' ');
      return ' '.repeat(editorPad) + chalk.hex(this.theme.colors.accent)(clipTerminalText(text, editorWidth));
    });
    const below = editorStart + editorHeight - 1 - activeLine;
    const cursorColumn = terminalWidth(windowBefore) + editorPad;
    const cursorFromEnd = Math.max(0, terminalWidth(input.at(-1)!) - cursorColumn);
    const cursorMove = below > 0 ? `\x1b[${below}A\x1b[${cursorColumn + 1}G`
      : cursorFromEnd > 0 ? `\x1b[${cursorFromEnd}D` : '';
    const rows = [
      chalk.bold.hex(this.theme.colors.accent)(title),
      ...panels.map(panel => this.fit(panel, width)),
      separator,
      ...visible.map((line, row) => {
        const content = this.viewport.highlight(line, row);
        const fitted = this.fit(content, bar ? width - 1 : width);
        return (view ? fitted : this.presentLinks(fitted)) + (bar ? gutter(row) : '');
      }),
      separator,
      ...footer.map(line => this.fit(line, width)),
      ...input,
    ].slice(-height);
    const preview = transcript.preview;
    let painted: PaintedPreview | undefined;
    if (preview && preview.start >= start && preview.start + preview.placement.rows <= start + viewportHeight && rows.length === height) {
      const row = panels.length + 2 + Math.max(0, viewportHeight - allLines.length) + preview.start - start;
      painted = { key: `${preview.id}:${preview.protocol}:${row}:${preview.placement.columns}:${preview.placement.rows}:${width}:${height}`, row, preview };
    }
    if (painted && this.paintedImage?.key === painted.key) {
      // Preserve the existing graphics placement instead of uploading pixels on every stream repaint.
      const last = painted.row + painted.preview.placement.rows;
      this.output.write(rows.map((line, index) => index >= painted!.row && index < last
        ? `\x1b[${index + 1};${width}H${gutter(index - panels.length - 2)}`
        : `\x1b[${index + 1};1H${line}`).join('') + cursorMove);
    } else {
      this.clearPaintedImage();
      this.output.write(`\x1b[2J\x1b[H${rows.join('\n')}${cursorMove}`);
      if (painted) {
        const { image, protocol, id, placement } = painted.preview;
        this.output.write(`\x1b7\x1b[${painted.row + 1};1H${graphicsSequence(protocol, image, placement, id, true)}\x1b8`);
      }
    }
    this.paintedImage = painted;
  }

  private clearPaintedImage(): void {
    if (this.paintedImage?.preview.protocol === 'kitty') this.output.write(removeKittyImage(this.paintedImage.preview.id));
    this.paintedImage = undefined;
  }

  private addScreenEntry(entry: ScreenEntry): void {
    if(this.entryBytes(entry)>MAX_SCREEN_ENTRY_BYTES)delete entry.display;
    if (this.entryBytes(entry) > MAX_SCREEN_ENTRY_BYTES) {
      entry.content = '[REDACTED: terminal output exceeded safe limit]';delete entry.display;
    }
    this.screenEntries.push(entry);
    this.screenBytes += this.entryBytes(entry);
    while (this.screenEntries.length > 500 || this.screenBytes > MAX_SCREEN_BYTES) {
      const removed = this.screenEntries.shift();
      if (removed) this.screenBytes -= this.entryBytes(removed);
    }
  }

  private updateScreenEntry(entry: ScreenEntry, content: string): void {
    if (!this.screenEntries.includes(entry)) return;
    this.screenBytes -= this.entryBytes(entry);delete entry.display;
    entry.content = Buffer.byteLength(content) <= MAX_SCREEN_ENTRY_BYTES
      ? content
      : '[REDACTED: terminal output exceeded safe limit]';
    this.screenBytes += this.entryBytes(entry);
    while (this.screenEntries.length > 1 && this.screenBytes > MAX_SCREEN_BYTES) {
      const removed = this.screenEntries.shift();
      if (removed) this.screenBytes -= this.entryBytes(removed);
    }
  }

  private transcriptLabel(type: ScreenEntry['type']): string {
    return type === 'user' ? 'Vous: ' : type === 'assistant' ? 'Assistant: ' : type === 'system' ? 'Système: ' : 'Commande: ';
  }

  private getRenderedTranscriptLines(height: number, pad: number): { lines: string[]; preview?: InlinePreview } {
    const width = Math.max(1, (this.configuredColumns ?? this.output.columns ?? 80) - 2);
    if (this.toolImage && (!this.toolImage.current() || !this.screenEntries.includes(this.toolImage.entry))) this.toolImage = undefined;
    const lines: string[] = [], options = this.toolOutputCollapsed() ? undefined : this.terminalImage?.(), tool = this.toolImage;
    let preview: InlinePreview | undefined;
    for (const entry of this.screenEntries) {
      const prefix = this.transcriptLabel(entry.type);
      const color = entry.type === 'user'
        ? this.theme.colors.userMessageText
        : entry.type === 'assistant'
          ? this.theme.colors.text
          : entry.type === 'command'
            ? this.theme.colors.toolOutput
            : this.theme.colors.muted;
      let body = this.stripAnsi(this.displayText(entry));
      if (this.mermaidMode() !== 'off' && this.diagramFrames.size && /mermaid/iu.test(body)) {
        const raw = this.stripAnsi(this.displayText({ ...entry, hiddenThinking: undefined }));
        const projected = this.diagramFrames.get(raw);
        if (projected && projected.width <= width && body.endsWith(raw)) body = body.slice(0, body.length - raw.length) + projected.text;
      }
      if (!body && entry.hiddenThinking && this.layoutSettings?.().hideThinkingBlock) continue;
      for (const line of this.wrap(`${prefix}${this.indentCodeFences(body)}`, width)) lines.push(' '.repeat(pad) + chalk.hex(color)(line));
      if (options && tool?.entry === entry) {
        const placement = sizePreview(tool.image, width, Math.min(12, height - 2), options.cells);
        if (placement) {
          preview = { image: tool.image, id: tool.id, protocol: options.protocol, placement, start: lines.length };
          for (let row = 0; row < placement.rows; row++) lines.push('');
        }
      }
    }
    return { lines, preview };
  }

  private wrap(value: string, width: number): string[] {
    return wrapTerminalText(value, width);
  }

  private fit(value: string, width: number): string {
    const clipped = clipTerminalText(value, width);
    return clipped + ' '.repeat(Math.max(0, width - terminalWidth(clipped)));
  }

  private stripAnsi(value: string): string {
    return plainTerminalText(value);
  }
}
