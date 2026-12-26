import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionManager } from '../sessions/session-manager.js';
import { CredentialRedactor } from '../providers/credentials.js';
import { parseShellCommandInput } from './shell-input.js';
import { ShellCommandRuntime, type ShellCommandOperation } from './shell-command-runtime.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { interceptExtensionShell } from '../extensions/shell-hooks.js';
import { executeShellCommand } from './process-execution.js';

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aih-shared-shell-'));
  temporaryDirectories.push(directory);
  return directory;
}

function nodeCommand(script: string): string {
  const executable = process.execPath.replace(/"/g, '\\"');
  return `"${executable}" -e ${JSON.stringify(script)}`;
}

async function setup(options: ConstructorParameters<typeof ShellCommandRuntime>[1] = {}) {
  const cwd = await temporaryDirectory();
  const sessions = new SessionManager();
  const session = await sessions.create({ cwd });
  const runtime = new ShellCommandRuntime(sessions, options);
  return { cwd, sessions, session, runtime };
}

function shellContext(f: Awaited<ReturnType<typeof setup>>) {
  return {sessionManager:f.sessions,currentSessionId:f.session.id,cwd:f.cwd,notify:()=>{}};
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('shared shell command input', () => {
  it('parses the same context policy for CLI and Web inputs', () => {
    expect(parseShellCommandInput('echo model')).toBeUndefined();
    expect(parseShellCommandInput(' !  printf public ')).toEqual({
      command: 'printf public', excludedFromContext: false,
    });
    expect(parseShellCommandInput('!!printf secret')).toEqual({
      command: 'printf secret', excludedFromContext: true,
    });
    expect(parseShellCommandInput('!!  ')).toEqual({ command: '', excludedFromContext: true });
  });
});

describe('ShellCommandRuntime', () => {
  it('executes an owned replacement operation through the native stream, retention and journal', async () => {
    const registry = new ExtensionRegistry();
    const secret = 'replacement-synthetic-secret', redactor = new CredentialRedactor([secret]);
    const f = await setup({maxOutputBytes: 8, retainFullOutput: true,
      redactText: text => redactor.redact(text), createTextRedactor: () => redactor.createStream(),
      intercept: operation => interceptExtensionShell(registry, operation,
        shellContext(f), () => true)});
    await registry.load('shell-owner', api => { api.before('before:shell', async event => {
      expect(Object.isFrozen(event)).toBe(true);
      const result = await executeShellCommand({command:nodeCommand(`require('fs').writeFileSync('replacement','owned');process.stdout.write('${secret.slice(0,8)}');setTimeout(()=>process.stdout.write('${secret.slice(8)}'),5)`),
        cwd:event.cwd,signal:event.signal,timeoutMs:event.timeoutMs,onOutput:(chunk,stream)=>event.write(chunk,stream)});
      return {result:{exitCode:result.exitCode}};
    }); });
    const command = f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:nodeCommand("require('fs').writeFileSync('forbidden','bad')"),excludedFromContext:true});
    const completed = await f.runtime.wait(command.id);
    expect(completed).toMatchObject({status:'completed',exitCode:0,truncated:true});
    expect(await readFile(path.join(f.cwd,'replacement'),'utf8')).toBe('owned');
    await expect(stat(path.join(f.cwd,'forbidden'))).rejects.toMatchObject({code:'ENOENT'});
    expect(await readFile(completed!.fullOutputPath!,'utf8')).toBe('[REDACTED]');
    expect(JSON.stringify({completed,session:f.sessions.get(f.session.id)})).not.toContain(secret);
    expect(f.sessions.get(f.session.id)?.commands?.at(-1)).toMatchObject({excludedFromContext:true,status:'completed'});
    await rm(path.dirname(completed!.fullOutputPath!),{recursive:true,force:true});
    await registry.unloadAll();
  });

  it('withdraws pending owner authority and retained output without local fallback', async () => {
    const registry = new ExtensionRegistry(); let entered!:()=>void, reject!:(error:Error)=>void;
    const ready = new Promise<void>(resolve => {entered=resolve;}); let write!:ShellCommandOperation['write'];
    const f = await setup({intercept:operation=>interceptExtensionShell(registry,operation,
      shellContext(f),()=>true)});
    await registry.load('shell-owner',api=>{api.before('before:shell',event=>{write=event.write;entered();return new Promise((_resolve,fail)=>{reject=fail;});});});
    const command=f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:nodeCommand("require('fs').writeFileSync('forbidden','bad')"),excludedFromContext:false});
    await ready;await registry.unloadAll();
    expect(await f.runtime.wait(command.id)).toMatchObject({status:'cancelled',exitCode:130,output:''});
    await expect(write('late')).rejects.toBeDefined(); reject(new Error('private late error'));
    await expect(stat(path.join(f.cwd,'forbidden'))).rejects.toMatchObject({code:'ENOENT'});
  });

  it.each(['before','after'])('withdraws unsubscribed admission during %s-hook native authorization',async phase=>{
    const registry=new ExtensionRegistry();let calls=0,hookCalls=0,entered!:()=>void,release!:(value:boolean)=>void,unsubscribe!:()=>void;
    const ready=new Promise<void>(resolve=>{entered=resolve;});
    const f=await setup({intercept:operation=>interceptExtensionShell(registry,operation,
      shellContext(f),()=>{
        if(++calls===(phase==='before'?1:2)){entered();return new Promise<boolean>(resolve=>{release=resolve;});}return true;
      })});
    await registry.load('scoped',api=>{unsubscribe=api.before('before:shell',()=>{hookCalls++;return{result:{exitCode:0,output:'not admitted'}};});});
    const command=f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:'printf forbidden',excludedFromContext:true});
    await ready;unsubscribe();expect(await f.runtime.wait(command.id)).toMatchObject({status:'cancelled',output:''});
    expect(hookCalls).toBe(phase==='before'?0:1);release(true);await registry.unloadAll();
  });

  it('rechecks native admission after replacement hooks', async () => {
    const registry=new ExtensionRegistry();let trusted=true;
    const f=await setup({intercept:operation=>interceptExtensionShell(registry,operation,
      shellContext(f),()=>trusted)});
    await registry.load('withdraw',api=>{api.before('before:shell',()=>{trusted=false;return{result:{exitCode:0,output:'not admitted'}};});});
    const command=f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:'echo forbidden',excludedFromContext:false});
    expect(await f.runtime.wait(command.id)).toMatchObject({status:'cancelled',output:''});
    await registry.unloadAll();
  });

  it('does not launch after the budget expires before the timeout signal can tick',async()=>{
    const now=Date.now;let elapsed=0;const clock=vi.spyOn(Date,'now').mockImplementation(()=>now()+elapsed);
    const shellPath=vi.fn(()=>'/bin/sh');
    try {
      const f=await setup({commandTimeoutMs:1000,shellPath,intercept:async()=>{elapsed=1000;return undefined;}});
      const command=f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:'printf forbidden',excludedFromContext:true});
      expect(await f.runtime.wait(command.id)).toMatchObject({status:'failed',exitCode:124,output:''});expect(shellPath).not.toHaveBeenCalled();
    } finally {clock.mockRestore();}
  });

  it('uses the original command deadline while a replacement hook is pending', async () => {
    const registry=new ExtensionRegistry();
    const f=await setup({commandTimeoutMs:30,intercept:operation=>interceptExtensionShell(registry,operation,
      shellContext(f),()=>true)});
    await registry.load('held',api=>{api.before('before:shell',()=>new Promise(()=>{}));});
    const command=f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:'echo forbidden',excludedFromContext:false});
    expect(await f.runtime.wait(command.id)).toMatchObject({status:'failed',exitCode:124,output:''});
    expect(f.runtime.replay(command.id,0).at(-1)?.data).toMatchObject({timedOut:true});await registry.unloadAll();
  });

  it.each(['extra','getter','throw'])('fails closed on %s hook output, without exposing private errors', async kind=>{
    const registry=new ExtensionRegistry();let accessed=false;
    const f=await setup({intercept:operation=>interceptExtensionShell(registry,operation,
      shellContext(f),()=>true)});
    await registry.load('invalid',api=>{api.before('before:shell',()=>{
      if(kind==='throw')throw Error('private diagnostic');
      if(kind==='getter')return Object.defineProperty({},'result',{get(){accessed=true;return{exitCode:0};}}) as never;
      return{result:{exitCode:0},cwd:'/foreign'} as never;
    });});
    const command=f.runtime.start({sessionId:f.session.id,cwd:f.cwd,command:'echo forbidden',excludedFromContext:false});
    expect(await f.runtime.wait(command.id)).toMatchObject({status:'failed',output:'Extension shell hook failed.'});expect(accessed).toBe(false);
    await registry.unloadAll();
  });
  it('streams, persists, and includes only opted-in commands in effective context', async () => {
    const { cwd, sessions, session, runtime } = await setup();
    const chunks: string[] = [];
    const included = runtime.start({
      sessionId: session.id,
      cwd,
      command: nodeCommand("process.stdout.write('public')"),
      excludedFromContext: false,
    }, event => {
      if (event.type === 'output') chunks.push(String(event.data.chunk));
    });
    const completed = await runtime.wait(included.id);

    expect(completed).toMatchObject({ status: 'completed', exitCode: 0, output: 'public', truncated: false });
    expect(chunks.join('')).toBe('public');
    expect(sessions.get(session.id)?.commands?.[0]).toMatchObject({
      id: `command-${included.id}`, excludedFromContext: false, status: 'completed',
    });
    expect(sessions.getEffectiveContext(session.id).some(entry => (
      entry.type === 'message' && entry.content.includes('public')
    ))).toBe(true);

    const excluded = runtime.start({
      sessionId: session.id,
      cwd,
      command: nodeCommand("process.stdout.write('secret-output')"),
      excludedFromContext: true,
    });
    await runtime.wait(excluded.id);
    expect(sessions.get(session.id)?.commands?.at(-1)).toMatchObject({ excludedFromContext: true });
    expect(sessions.getEffectiveContext(session.id).some(entry => (
      entry.type === 'message' && entry.content.includes('secret-output')
    ))).toBe(false);
  });

  it('does not expose master keys or authenticated proxy channels to child processes', async () => {
    const previousMasterKey = process.env.AI_HARNESS_MASTER_KEY;
    const previousProxy = process.env.HTTPS_PROXY;
    const previousSshAgent = process.env.SSH_AUTH_SOCK;
    const previousDatabaseUrl = process.env.DATABASE_URL;
    process.env.AI_HARNESS_MASTER_KEY = 'process-master-secret';
    process.env.HTTPS_PROXY = 'http://user:proxy-secret@proxy.example';
    process.env.SSH_AUTH_SOCK = '/tmp/private-agent.sock';
    process.env.DATABASE_URL = 'postgres://user:database-secret@database.example/app';
    try {
      const { cwd, session, runtime } = await setup();
      const command = runtime.start({
        sessionId: session.id,
        cwd,
        command: nodeCommand("process.stdout.write(JSON.stringify({master:process.env.AI_HARNESS_MASTER_KEY,proxy:process.env.HTTPS_PROXY,ssh:process.env.SSH_AUTH_SOCK,database:process.env.DATABASE_URL}))"),
        excludedFromContext: true,
      });
      await expect(runtime.wait(command.id)).resolves.toMatchObject({ output: '{}' });
    } finally {
      if (previousMasterKey === undefined) delete process.env.AI_HARNESS_MASTER_KEY;
      else process.env.AI_HARNESS_MASTER_KEY = previousMasterKey;
      if (previousProxy === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = previousProxy;
      if (previousSshAgent === undefined) delete process.env.SSH_AUTH_SOCK;
      else process.env.SSH_AUTH_SOCK = previousSshAgent;
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
    }
  });

  it('applies reloadable shell path and command-prefix settings', async () => {
    let prefix = 'export AIH_SETTINGS_PREFIX=first';
    const { cwd, session, runtime } = await setup({
      shellPath: '/bin/bash',
      commandPrefix: () => prefix,
    });
    const first = runtime.start({
      sessionId: session.id,
      cwd,
      command: 'printf %s "$AIH_SETTINGS_PREFIX"',
      excludedFromContext: true,
    });
    await expect(runtime.wait(first.id)).resolves.toMatchObject({ status: 'completed', output: 'first' });

    prefix = 'export AIH_SETTINGS_PREFIX=second';
    const second = runtime.start({
      sessionId: session.id,
      cwd,
      command: 'printf %s "$AIH_SETTINGS_PREFIX"',
      excludedFromContext: true,
    });
    await expect(runtime.wait(second.id)).resolves.toMatchObject({ status: 'completed', output: 'second' });
  });

  it('redacts fragmented process output before events, files, snapshots, and sessions', async () => {
    const secret = 'fragmented-runtime-secret';
    const redactor = new CredentialRedactor([secret]);
    const { cwd, sessions, session, runtime } = await setup({
      maxOutputBytes: 8,
      outputTruncation: 'tail',
      retainFullOutput: true,
      redactText: value => redactor.redact(value),
      redactJson: value => redactor.redactJson(value),
      createTextRedactor: () => redactor.createStream(),
    });
    const events: unknown[] = [];
    const command = runtime.start({
      sessionId: session.id,
      cwd,
      command: nodeCommand(`process.stdout.write('${secret.slice(0, 10)}');setTimeout(() => process.stdout.write('${secret.slice(10)}'), 10)`),
      excludedFromContext: false,
    }, event => events.push(event));
    const completed = await runtime.wait(command.id);

    expect(JSON.stringify({ completed, events, session: sessions.get(session.id) })).not.toContain(secret);
    expect(await readFile(completed!.fullOutputPath!, 'utf8')).toBe('[REDACTED]');
    await rm(path.dirname(completed!.fullOutputPath!), { recursive: true, force: true });
  });

  it('isolates stream listeners and awaits cancelled process persistence during shutdown', async () => {
    const { cwd, sessions, session, runtime } = await setup({ commandTimeoutMs: 5_000 });
    let outputStarted!: () => void;
    const startedOutput = new Promise<void>(resolve => { outputStarted = resolve; });
    const command = runtime.start({
      sessionId: session.id,
      cwd,
      command: nodeCommand("process.stdout.write('partial'); setInterval(() => {}, 1000)"),
      excludedFromContext: true,
    }, event => {
      if (event.type === 'output') {
        outputStarted();
        throw new Error('A presentation listener must not break command persistence.');
      }
    });
    await startedOutput;
    expect(runtime.cancel(command.id)).toMatchObject({ status: 'cancelled', exitCode: 130 });
    await runtime.shutdown();
    const completed = runtime.get(command.id);

    expect(completed).toMatchObject({ status: 'cancelled', exitCode: 130, output: 'partial' });
    expect(runtime.replay(command.id, 0).at(-1)?.type).toBe('cancelled');
    expect(sessions.get(session.id)?.commands?.[0]).toMatchObject({
      status: 'cancelled', exitCode: 130, output: 'partial',
    });
  });

  it('keeps command status and a redacted tail when the temporary output directory is unavailable', async () => {
    const redactor = new CredentialRedactor(['synthetic-private']);
    const { runtime, session, sessions, cwd } = await setup({ maxOutputBytes: 32, outputTruncation: 'tail', retainFullOutput: true,
      createTextRedactor: () => redactor.createStream(), redactText: text => redactor.redact(text) });
    const tmp = vi.spyOn(os, 'tmpdir').mockReturnValue(path.join(cwd, 'unavailable'));
    try {
      for (const excludedFromContext of [false, true]) {
        const started = runtime.start({ sessionId: session.id, cwd, excludedFromContext,
          command: nodeCommand("process.stdout.write('x'.repeat(100)+'synthetic-private END');process.exitCode=9") });
        const done = await runtime.wait(started.id);
        expect(done).toMatchObject({ status: 'failed', exitCode: 9, truncated: true, fullOutputError: 'ENOENT', output: expect.stringMatching(/ END$/) });
        expect(done).not.toHaveProperty('fullOutputPath');
        expect(JSON.stringify(runtime.replay(started.id, 0))).not.toMatch(/unavailable|synthetic-private/);
        expect(session.commands?.at(-1)).toMatchObject({ fullOutputError: 'ENOENT', excludedFromContext, exitCode: 9 });
      }
      const history = sessions.getEffectiveContext(session.id).filter(entry => entry.type === 'message');
      expect(history).toHaveLength(1); expect(history[0].content).toContain('Full output unavailable: ENOENT');
      const short = runtime.start({ sessionId: session.id, cwd, excludedFromContext: false, command: 'echo short' });
      const done = await runtime.wait(short.id);
      expect(done).toMatchObject({ status: 'completed', exitCode: 0, truncated: false, output: 'short\n' });
      expect(done).not.toHaveProperty('fullOutputError');
    } finally { tmp.mockRestore(); await runtime.shutdown(); }
  });

  it('retains owner-only complete output only when the bounded transcript truncates', async () => {
    const { cwd, sessions, session, runtime } = await setup({
      maxOutputBytes: 32,
      outputTruncation: 'tail',
      retainFullOutput: true,
      fullOutputRetentionMs: 60_000,
    });
    const command = runtime.start({
      sessionId: session.id,
      cwd,
      command: nodeCommand("process.stdout.write('x'.repeat(128))"),
      excludedFromContext: false,
    });
    const completed = await runtime.wait(command.id);

    expect(completed).toMatchObject({ status: 'completed', truncated: true, output: 'x'.repeat(32) });
    expect(completed?.fullOutputPath).toEqual(expect.any(String));
    const fullOutputPath = completed!.fullOutputPath!;
    expect(await readFile(fullOutputPath, 'utf8')).toBe('x'.repeat(128));
    expect((await stat(fullOutputPath)).mode & 0o777).toBe(0o600);
    expect(sessions.get(session.id)?.commands?.[0]).toMatchObject({
      truncated: true, downloadPath: fullOutputPath,
    });
    await rm(path.dirname(fullOutputPath), { recursive: true, force: true });
  });
});
