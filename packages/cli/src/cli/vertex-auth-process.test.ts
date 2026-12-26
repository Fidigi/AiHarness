import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { EncryptedCredentialStore, ProviderCredentialService } from '../../../core/dist/index.js';
const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url)), secret = 'synthetic-vertex-process-key', signature = '--__-_8=';
it.each(['print', 'json', 'rpc', 'stored-json'] as const)('uses emitted Vertex Cloud API-key %s without project/discovery, then signed journal restart', async mode => {
  const stored = mode === 'stored-json', effectiveMode = stored ? 'json' : mode;
  const model = mode === 'rpc' ? 'gemini-4-argon' : 'gemini-2.5-flash';
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-vertex-key-cli-')), cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions'); await mkdir(cwd); await mkdir(agent); await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off' })); let calls = 0, failure: unknown, blocked = false;
  const diagnostic = 'disposable-cli-block-diagnostic';
  let terminal = false;
  if (stored) { const service = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(agent, 'credentials.enc'), 'synthetic-stored-vertex-cli-master') }); await service.load(); await service.setApiKey('vertex', secret, true, 'api-key'); }
  const wire = createServer(async (request, response) => { try { calls++; expect(request.method).toBe('POST'); expect(request.url).toBe(`/proxy%2Fowned/v1/publishers/google/models/${model}:streamGenerateContent?alt=sse`); expect(request.headers['x-goog-api-key']).toBe(secret); expect(request.headers.authorization).toBeUndefined(); let text = ''; for await (const chunk of request) { text += chunk; expect(Buffer.byteLength(text)).toBeLessThan(2000000); } const body = JSON.parse(text); if (mode === 'rpc') expect(body.generationConfig).toMatchObject({ maxOutputTokens: 65536, thinkingConfig: { thinkingLevel: 'LOW' } }); if (calls === 2) expect(JSON.stringify(body.contents)).toContain(signature); response.setHeader('content-type', 'text/event-stream'); response.end('data: ' + JSON.stringify(blocked
    ? { promptFeedback: { blockReason: 'SAFETY', blockReasonMessage: diagnostic,
      safetyRatings: [{ category: 'HARM_CATEGORY_HARASSMENT', probability: 'HIGH' }, { category: diagnostic }] } }
    : terminal ? { candidates: [{ finishReason: 'ESCALATION' }] }
    : { candidates: [{ content: { role: 'model', parts: [{ text: 'vertex-cloud-cli-ok', thoughtSignature: signature }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2, totalTokenCount: 10 } }) + '\n\n'); } catch (error) { failure = error; response.statusCode = 500; response.end('Invalid synthetic Vertex CLI fixture'); } }); await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve)); const endpoint = `http://127.0.0.1:${(wire.address() as { port: number }).port}/proxy%2Fowned`;
  const launch = (args: string[], input = '') => new Promise<{ code: number | null; signal: string | null; stdout: string; stderr: string }>((resolve, reject) => { const child = spawn(process.execPath, [...(stored ? ['--no-maglev'] : []), cli, ...args], { cwd, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent, ...(stored ? { AI_HARNESS_MASTER_KEY: 'synthetic-stored-vertex-cli-master' } : { GOOGLE_CLOUD_API_KEY: secret }), VERTEX_BASE_URL: endpoint, VERTEX_MODEL: model }, stdio: ['pipe', 'pipe', 'pipe'] }); let stdout = '', stderr = ''; child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; }); child.stdin.end(input); const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Synthetic Vertex CLI timeout')); }, 20000); child.once('error', error => { clearTimeout(timer); reject(error); }); child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); }); });
  try { const listing = await launch(['--list-models', 'vertex']); expect(listing, listing.stderr).toMatchObject({ code: 0, signal: null }); expect(listing.stdout).toContain(model); expect(calls).toBe(0); const args = ['--approve', '--no-extensions', '--no-context-files', '--session-dir', sessions, '--session-id', 'vertex-key', '--model', 'vertex/' + model, '--thinking', 'off', ...(mode === 'print' ? ['--print', 'probe'] : ['--mode', effectiveMode, ...(mode === 'rpc' ? [] : ['probe'])])], output: string[] = []; for (let i = 0; i < 2; i++) { const result = await launch(args, mode === 'rpc' ? JSON.stringify({ type: 'prompt', id: 'vertex', message: 'probe' }) + '\n' : ''); expect(result, result.stderr).toMatchObject({ code: 0, signal: null }); expect(result.stdout).toContain('vertex-cloud-cli-ok'); output.push(result.stdout + result.stderr); } expect(calls).toBe(2);
    if (mode === 'print') {
      blocked = true;
      const denied = await launch(args);
      expect(denied).toMatchObject({ code: 1, signal: null, stdout: '' });
      expect(denied.stderr).toContain('Google prompt blocked: SAFETY. Safety rating: HARM_CATEGORY_HARASSMENT (HIGH)');
      expect(denied.stderr).not.toContain(diagnostic);
      expect(calls).toBe(3);
      blocked = false; terminal = true;
      const stopped = await launch(args);
      expect(stopped).toMatchObject({ code: 1, signal: null, stdout: '' });
      expect(stopped.stderr).toContain('Provider stopped with: ESCALATION');
      expect(calls).toBe(4);
    }
    const journal = await readFile(path.join(sessions, 'vertex-key.jsonl'), 'utf8'), rows = journal.trim().split('\n').map(line => JSON.parse(line)).filter(row => row.role === 'assistant'); expect(rows).toHaveLength(2); for (const row of rows) expect(row).toMatchObject({ provider: 'vertex', model, api: 'google-vertex', usage: { totalTokens: 10, ...(mode === 'rpc' ? { costUsd: expect.closeTo(0.000072, 12) } : {}) } }); expect(output.join('') + journal).not.toContain(secret); expect(output.join('')).not.toContain(signature); expect(failure).toBeUndefined(); } finally { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
}, 30000);
