import type { Key } from 'node:readline';
import type { AgentSettings, SessionManager } from '@ai-harness/core';
import { terminalText } from './terminal-text.js';

type Filter = NonNullable<AgentSettings['treeFilterMode']>;
const filters: Filter[] = ['default', 'no-tools', 'user-only', 'labeled-only', 'all'];
type Row = Awaited<ReturnType<SessionManager['getNavigationEntries']>>[number];

/** Read-only projection. Selection returns an exact entry ID, never rendered text. */
export class SessionSelector {
  readonly title: string;
  private filter: Filter;
  private query = '';
  private readonly rows: { id: string; depth: number; label: string; mode: { user: boolean; tool: boolean; hidden: boolean; labeled: boolean } }[] = [];
  private visible: SessionSelector['rows'] = [];
  private selected = 0;

  constructor(private readonly kind: 'tree' | 'fork', entries: Row[], private readonly leaf: string | undefined,
    filter: Filter, redact: (text: string) => string) {
    this.title = kind === 'tree' ? 'Session tree' : 'Fork before user message';
    this.filter = filter;
    const children = new Map<string | undefined, Row[]>();
    const byId = new Map(entries.map(row => [row.entry.id, row]));
    for (const row of byId.values()) {
      const group = children.get(row.parentId) ?? [];
      group.push(row);
      children.set(row.parentId, group);
    }
    const active = new Set<string>();
    for (let id = leaf; id && !active.has(id); id = byId.get(id)?.parentId) active.add(id);
    const stack = (children.get(undefined) ?? []).map(row => ({ row, depth: 0 })).reverse();
    const visited = new Set<string>();
    while (stack.length) {
      const { row: { entry, label }, depth } = stack.pop()!;
      if (visited.has(entry.id)) continue;
      visited.add(entry.id);
      const user = entry.type === 'message' && entry.role === 'user';
      if (kind === 'tree' || user && active.has(entry.id)) {
        const tool = entry.type === 'message' && entry.role === 'tool';
        const hidden = ['loadout', 'context_edit', 'custom'].includes(entry.type)
          || entry.type === 'custom_message' && !entry.display
          || entry.type === 'message' && entry.role === 'assistant' && !entry.content.trim() && !entry.isError;
        // Do not expose private loadout, custom data/details or display:false content.
        const text = entry.type === 'message' || entry.type === 'custom_message' && entry.display ? entry.content
          : entry.type === 'command' ? entry.command : entry.type === 'branch_summary' || entry.type === 'compaction' ? entry.summary : '';
        const clean = (value: string, limit: number) => terminalText(redact(value)).replace(/\s+/g, ' ').trim().slice(0, limit);
        const name = entry.type === 'message' ? entry.role : entry.type;
        this.rows.push({ id: entry.id, depth, label: `[${name}]${label ? ` ${clean(label, 80)} —` : ''} ${clean(text, 160)}`,
          mode: { user, tool, hidden, labeled: label !== undefined } });
      }
      const group = children.get(entry.id) ?? [];
      for (let i = group.length - 1; i >= 0; i--) stack.push({ row: group[i]!, depth: depth + 1 });
    }
    this.refilter(kind === 'fork' ? this.rows.at(-1)?.id : leaf);
  }

  private refilter(id = this.visible[this.selected]?.id): void {
    const tokens = this.query.toLowerCase().trim().split(/\s+/);
    this.visible = this.rows.filter(row => {
      const { user, tool, hidden, labeled } = row.mode;
      return (this.kind === 'fork' || this.filter === 'all' || (this.filter === 'user-only' ? user
        : this.filter === 'labeled-only' ? labeled : (!hidden || row.id === this.leaf) && (this.filter !== 'no-tools' || !tool)))
        && tokens.every(token => row.label.toLowerCase().includes(token));
    });
    const match = this.visible.findIndex(row => row.id === id);
    this.selected = match < 0 ? Math.max(0, this.visible.length - 1) : match;
  }

  insert(text: string): void {
    this.query = (this.query + terminalText(text).replace(/\s+/g, ' ')).slice(0, 256);
    this.refilter();
  }

  key(key: Key, text: string, page: number): string | undefined {
    if (!key.meta && (key.name === 'tab' || key.ctrl && key.name === 'o') && this.kind === 'tree') {
      this.filter = filters[(filters.indexOf(this.filter) + (key.shift ? filters.length - 1 : 1)) % filters.length]!;
      this.refilter();
    } else if (!key.ctrl && !key.meta) {
      switch (key.name) {
        case 'up': this.selected--; break;
        case 'down': this.selected++; break;
        case 'pageup': this.selected -= page; break;
        case 'pagedown': this.selected += page; break;
        case 'backspace': this.query = [...this.query].slice(0, -1).join(''); this.refilter(); break;
        case 'return': case 'enter': return this.visible[this.selected]?.id;
        default: if (text) this.insert(text);
      }
      this.selected = Math.max(0, Math.min(this.visible.length - 1, this.selected));
    }
    return undefined;
  }

  render(page: number): string[] {
    const start = Math.max(0, Math.min(this.selected - Math.floor(page / 2), this.visible.length - page));
    return [this.title + (this.kind === 'tree' ? ` [${this.filter}]` : ''), `Search: ${this.query}`,
      ...(this.visible.length ? this.visible.slice(start, start + page).map((row, index) =>
        `${start + index === this.selected ? '>' : ' '} ${row.id === this.leaf ? '●' : '○'} ${'  '.repeat(Math.min(10, row.depth))}${row.label}`)
        : ['No matching entries.']),
      `↑/↓ choose · ${this.kind === 'tree' ? 'Tab/Shift+Tab filter · ' : ''}Enter accept · Escape cancel`];
  }
}
