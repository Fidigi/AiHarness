import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  CliArgumentError,
  cliVersion,
  formatCliHelp,
  parseCliArguments,
  parseStandaloneArguments,
  readPipedStdin,
  resolveCliApplicationMode,
} from './args.js';

describe('CLI arguments', () => {
  it('parses modes, aliases, repeatable resources, tools, and startup model options', () => {
    expect(parseCliArguments([
      '--mode=text', '--tui-mode', 'regular', '-e', './one.js', '--extension=./two.js',
      '--skill', './review', '--prompt-template=./prompts', '-ns', '-np',
      '--tools', 'read,GREP,read', '-xt', 'bash', '--provider', 'openai', '--model', 'gpt-test',
      '--models', 'openai/o*,anthropic/Claude*,openai/o*',
      '--thinking=max', '--system-prompt', './SYSTEM.md',
      '--append-system-prompt=first', '--append-system-prompt', './extra.md', '-nc', '--approve',
      '--session-dir', './sessions', '--session-id', 'run-1',
      '--name', 'Review run', '@notes.txt', 'review this',
    ])).toMatchObject({
      mode: 'text',
      tuiMode: 'regular',
      extensions: ['./one.js', './two.js'],
      skills: ['./review'],
      promptTemplates: ['./prompts'],
      noSkills: true,
      noPromptTemplates: true,
      tools: ['read', 'grep'],
      excludeTools: ['bash'],
      provider: 'openai',
      model: 'gpt-test',
      models: ['openai/o*', 'anthropic/Claude*'],
      thinking: 'max',
      systemPrompt: './SYSTEM.md',
      appendSystemPrompts: ['first', './extra.md'],
      noContextFiles: true,
      projectTrust: true,
      sessionDir: './sessions',
      sessionId: 'run-1',
      name: 'Review run',
      fileArgs: ['notes.txt'],
      messages: ['review this'],
    });
  });

  it('honours -- termination and rejects unknown, malformed, and incompatible options', () => {
    expect(parseCliArguments(['--', '-literal', '@file.txt']).messages).toEqual(['-literal']);
    expect(parseCliArguments(['--', '-literal', '@file.txt']).fileArgs).toEqual(['file.txt']);
    expect(parseCliArguments(['@file.txt', '--', '--literal'])).toMatchObject({
      fileArgs: ['file.txt'],
      messages: ['--literal'],
    });
    expect(() => parseCliArguments(['--unknown'])).toThrow(CliArgumentError);
    expect(() => parseCliArguments(['--tui-mode', 'wide'])).toThrow(/Invalid TUI mode/);
    expect(() => parseCliArguments(['--tools', ''])).toThrow(/non-empty|at least one/i);
    expect(() => parseCliArguments(['--models', ', ,'])).toThrow(/at least one model pattern/i);
    expect(() => parseCliArguments(['--system-prompt', ''])).toThrow(/non-empty/i);
    expect(() => parseCliArguments(['--append-system-prompt'])).toThrow(/requires a value/i);
    expect(parseCliArguments(['-na'])).toMatchObject({ projectTrust: false });
    expect(() => parseCliArguments(['--approve', '--no-approve'])).toThrow(/cannot be combined/i);
    expect(() => parseCliArguments(['--provider', 'openai'])).toThrow(/requires --model/i);
    expect(parseCliArguments(['--api-key', 'temporary', '--models', 'openai/gpt*']))
      .toMatchObject({ apiKey: 'temporary', models: ['openai/gpt*'] });
    expect(parseCliArguments(['--list-models', 'sonnet'])).toMatchObject({ listModels: 'sonnet' });
    expect(parseCliArguments(['--list-models'])).toMatchObject({ listModels: true });
    expect(() => parseCliArguments(['--list-models=', 'ignored'])).toThrow(/non-empty search/i);
    expect(() => parseCliArguments(['--list-models', 'sonnet', 'prompt'])).toThrow(/cannot be combined/i);
    expect(() => parseCliArguments(['--rpc', 'prompt'])).toThrow(/does not accept/i);
    expect(() => parseCliArguments(['--rpc', '--print'])).toThrow(/cannot be combined/i);
    expect(() => parseCliArguments(['--continue', '--session', 'one'])).toThrow(/cannot be combined/i);
    expect(() => parseCliArguments(['--fork', 'one', '--no-session'])).toThrow(/cannot be combined/i);
    expect(() => parseCliArguments(['--session-id', '../bad'])).toThrow(/Session ID/i);
    expect(() => parseCliArguments(['--rpc', '--resume'])).toThrow(/interactive terminal/i);
    expect(parseCliArguments(['--rpc', '--session', 'saved'])).toMatchObject({ mode: 'rpc', session: 'saved' });
    expect(parseCliArguments(['-c'])).toMatchObject({ continueSession: true });
    expect(parseCliArguments(['-r'])).toMatchObject({ resume: true });
  });

  it('extracts profile selectors only from standalone invocations and preserves literal tails', () => {
    for (const alias of ['install', 'remove', 'uninstall', 'update', 'list', 'config']) {
      expect(parseStandaloneArguments(['--agent-dir', 'first', alias, '--agent-dir=second', '--', '--agent-dir', 'literal']))
        .toEqual({ command: 'package', agentDir: 'second', args: [alias, '--', '--agent-dir', 'literal'] });
    }
    expect(parseStandaloneArguments(['packages', 'list', '--agent-dir', 'profile']))
      .toEqual({ command: 'package', agentDir: 'profile', args: ['list'] });
    for (const prefix of [['--'], ['--print'], ['prompt'], ['--agent-dir', 'profile', '--'], ['--extension', './one.js']]) {
      expect(parseStandaloneArguments([...prefix, 'auth', 'logout', '--agent-dir', 'literal'])).toBeUndefined();
    }
    expect(() => parseStandaloneArguments(['auth', 'logout', 'demo', '--agent-dir', '--help'])).toThrow(CliArgumentError);
    expect(() => parseStandaloneArguments(['--agent-dir=', 'list'])).toThrow(CliArgumentError);
    expect(() => parseStandaloneArguments(['mcp', '--agent-dir', 'x'.repeat(4097)])).toThrow(CliArgumentError);
  });

  it('does not reinterpret a slash-command payload as process options', () => {
    const modelCommand = parseCliArguments(['/model', '--provider', 'fake']);
    expect(modelCommand.messages).toEqual(['/model', '--provider', 'fake']);
    expect(modelCommand.provider).toBeUndefined();
    expect(parseCliArguments(['/export', '--help'])).toMatchObject({
      messages: ['/export', '--help'],
      help: false,
    });
  });

  it('resolves terminal, redirected print, JSON, and RPC lifecycles', () => {
    const base = parseCliArguments([]);
    expect(resolveCliApplicationMode(base, { stdinIsTTY: true, stdoutIsTTY: true })).toBe('interactive');
    expect(resolveCliApplicationMode(base, { stdinIsTTY: false, stdoutIsTTY: true })).toBe('print');
    expect(resolveCliApplicationMode(base, { stdinIsTTY: true, stdoutIsTTY: false })).toBe('print');
    expect(resolveCliApplicationMode(parseCliArguments(['--mode', 'text']), {
      stdinIsTTY: true, stdoutIsTTY: true,
    })).toBe('interactive');
    expect(resolveCliApplicationMode(parseCliArguments(['--mode', 'text']), {
      stdinIsTTY: true, stdoutIsTTY: false,
    })).toBe('print');
    expect(resolveCliApplicationMode(parseCliArguments(['--print']), {
      stdinIsTTY: true, stdoutIsTTY: true,
    })).toBe('print');
    expect(resolveCliApplicationMode(parseCliArguments(['--mode', 'json']), {})).toBe('json');
    expect(resolveCliApplicationMode(parseCliArguments(['--mode', 'rpc']), {})).toBe('rpc');
  });

  it('provides stable help/version metadata and bounded piped input', async () => {
    expect(cliVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(formatCliHelp()).toContain('ai-harness [options]');
    expect(formatCliHelp()).toContain('--append-system-prompt');
    expect(formatCliHelp()).toContain('--list-models [search]');
    expect(formatCliHelp()).toContain('--approve');
    expect(formatCliHelp()).toContain('--no-approve');
    expect(formatCliHelp()).toContain('AI_HARNESS_AGENT_DIR');
    expect(formatCliHelp()).toContain('AI_HARNESS_SESSIONS_DIR');
    expect(formatCliHelp()).toContain('.ai-harness/settings.json');
    await expect(readPipedStdin(Readable.from([' hello ', 'world\n']), 100)).resolves.toBe('hello world');
    await expect(readPipedStdin(Readable.from(['too large']), 3)).rejects.toThrow(/exceeds/i);
  });
});
