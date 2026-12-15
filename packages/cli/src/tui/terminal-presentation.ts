import type { AgentSettings } from '@ai-harness/core';

type Settings = NonNullable<AgentSettings['terminal']>;

export function terminalPresentation(env: NodeJS.ProcessEnv, settings: Settings = {}) {
  const term = env.TERM?.toLowerCase() ?? '', program = env.TERM_PROGRAM?.toLowerCase() ?? '';
  const multiplexer = Boolean(env.TMUX || env.STY || env.ZELLIJ || /^(?:screen|tmux)/u.test(term));
  const autoImages = env.ITERM_SESSION_ID || program === 'iterm.app' ? 'iterm2'
    : env.KITTY_WINDOW_ID || env.WEZTERM_PANE || env.GHOSTTY_RESOURCES_DIR || env.WARP_SESSION_ID
      || ['kitty', 'ghostty', 'wezterm', 'warpterminal'].includes(program) || term.includes('ghostty') || term === 'xterm-kitty' ? 'kitty' : false;
  const autoLinks = Boolean(autoImages || env.WT_SESSION || env.ALACRITTY_WINDOW_ID || term.startsWith('alacritty')
    || ['alacritty', 'vscode', 'zed'].includes(program));
  return {
    links: !multiplexer && term !== 'dumb' && (settings.hyperlinks === true || settings.hyperlinks !== false && autoLinks),
    images: !multiplexer && term !== 'dumb' && settings.showImages !== false
      ? settings.images === undefined || settings.images === 'auto' ? autoImages : settings.images : false,
  } as const;
}

function linkTarget(raw: string): string | undefined {
  if (raw.length > 2048 || /[\s\p{Cc}\p{Cf}]/u.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && url.href.length <= 2048 ? url.href : undefined;
  } catch { return undefined; }
}

/** Called only at the physical output sink with already-redacted, control-safe text. */
export function terminalLink(label: string, raw: string): string | undefined {
  const target = linkTarget(raw);
  return target ? `\x1b]8;;${target}\x1b\\${label}\x1b]8;;\x1b\\` : undefined;
}

export class TerminalProgress {
  private interval?: ReturnType<typeof setInterval>;
  constructor(private readonly write: (sequence: string) => unknown) {}

  set(active: boolean): void {
    if (active === Boolean(this.interval)) return;
    if (active) {
      const publish = () => this.write('\x1b]9;4;3\x07');
      publish();
      this.interval = setInterval(publish, 1_000).unref();
    } else {
      clearInterval(this.interval);
      this.interval = undefined;
      this.write('\x1b]9;4;0\x07');
    }
  }
}
