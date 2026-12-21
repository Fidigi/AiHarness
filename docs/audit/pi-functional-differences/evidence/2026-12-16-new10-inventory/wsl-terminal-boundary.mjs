// Disposable Linux container only. Synthetic kernel strings, repositories and clipboard helpers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const self = fileURLToPath(import.meta.url);
const dist = './node_modules/@earendil-works/pi-coding-agent/dist';
assert(self === '/reference/probe.mjs' && fs.existsSync('/.dockerenv'), 'Run only in a fresh disposable Docker container');
const scenario = process.env.KERNEL_FIXTURE;
const head = '/mnt/c/test/.git/HEAD';
const approved = process.argv.includes('--approved');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVR4nGNgYPgPRmAKABf2A/1+6zfzAAAAAElFTkSuQmCC';
if (scenario) {
  const { readFileSync, watchFile } = fs, polls = [];
  fs.readFileSync = (name, ...args) => {
    if (name !== '/proc/version') return readFileSync(name, ...args);
    if (scenario === 'absent') throw new Error('unreadable');
    return scenario === 'kernel' ? 'Linux version 6.6.87.2-microsoft-standard-WSL2' : 'Linux version 6.8.0-45-generic';
  };
  fs.watchFile = (name, options, ...args) => {
    if (String(name).endsWith('/.git/HEAD')) polls.push([name, options.interval]);
    return watchFile(name, options, ...args);
  };
  syncBuiltinESMExports();
  if (process.argv[1] !== self) {
    process.on('exit', () => fs.writeFileSync('/tmp/native-polls', JSON.stringify(polls)));
  } else {
    for (const [prefix, ext] of [['./old/src', 'ts'], [dist, 'js']]) {
      const { KEYBINDINGS, useWindowsKeybindings } = await import(`${prefix}/core/keybindings.${ext}`);
      const { FooterDataProvider } = await import(`${prefix}/core/footer-data-provider.${ext}`);
      const enabled = scenario === 'distro' || scenario === 'interop' || (ext === 'js' && ['kernel','wslenv'].includes(scenario));
      assert.equal(useWindowsKeybindings(), enabled);
      const keys = Object.fromEntries(['app.clipboard.pasteImage','app.message.followUp','app.message.dequeue','app.model.cycleBackward',
        'tui.editor.undo','tui.altScreen.previousPrompt','tui.altScreen.nextPrompt','tui.altScreen.search'].map(id => [id, KEYBINDINGS[id].defaultKeys]));
      assert.deepEqual(Object.values(keys), enabled ? [['alt+v','ctrl+v'],'ctrl+q','alt+q','alt+p','alt+z','ctrl+up','ctrl+down','ctrl+f']
        : ['ctrl+v','alt+enter','alt+up','shift+ctrl+p','ctrl+-',['ctrl+shift+up','ctrl+up'],['ctrl+shift+down','ctrl+down'],'ctrl+shift+f']);
      polls.length = 0;
      for (const dir of ['/mnt/c/test','/mnt/other/test','/tmp/test']) {
        const footer = new FooterDataProvider(dir);
        try { assert.equal(footer.getGitBranch(), 'fixture-branch'); } finally { footer.dispose(); }
      }
      assert.deepEqual(polls, enabled ? [[head, 1000]] : []);
      console.log(scenario, prefix, enabled, polls.length, keys['tui.editor.undo']);
    }
    if (approved) {
      const { isWsl, mountedBranch } = await import('/app/packages/cli/dist/utils/wsl-terminal.js');
      const { defaultTerminalBindings } = await import('/app/packages/cli/dist/utils/terminal-actions.js');
      const enabled = !['linux','absent'].includes(scenario);
      assert.equal(isWsl(), enabled);
      const chord = key => defaultTerminalBindings(isWsl()).find(row => row.keys.join('+') === key)?.action;
      assert.equal(chord('alt+z'), enabled ? 'editor.undo' : 'editor.redo');
      assert.equal(chord('ctrl+q'), 'input.followUp'); assert.equal(chord('alt+q'), enabled ? 'input.dequeue' : undefined);
      assert.equal(await mountedBranch('/mnt/c/test'), 'fixture-branch');
      for (const dir of ['/mnt/other/test','/tmp/test']) assert.equal(await mountedBranch(dir), undefined);
    }
    if (scenario === 'kernel') {
      const { InteractiveMode } = await import(`${dist}/modes/interactive/interactive-mode.js`);
      for (const source of ['wayland', 'windows']) {
        process.env.FAKE_SOURCE = source;
        let draft = '';
        await InteractiveMode.prototype.handleClipboardPaste.call({ editor: { insertTextAtCursor: text => { draft += text; } },
          showError: assert.fail, ui: { requestRender() {} } });
        assert.match(draft, /^\/tmp\/pi-clipboard-[a-f0-9-]+\.png$/u);
        assert.equal(fs.readFileSync(draft).toString('base64'), png);
        fs.unlinkSync(draft);
      }
    }
  }
} else {
  for (const dir of ['/mnt/c','/mnt/other','/tmp/helpers']) fs.mkdirSync(dir);
  for (const name of ['helper-log','native-polls','transfer']) assert(!fs.existsSync(`/tmp/${name}`));
  for (const dir of ['/mnt/c/test','/mnt/other/test','/tmp/test']) {
    fs.mkdirSync(dir); fs.mkdirSync(`${dir}/.git`);
    fs.writeFileSync(`${dir}/.git/HEAD`, 'ref: refs/heads/fixture-branch\n');
  }
  if (approved) {
    const { mountedBranch } = await import('/app/packages/cli/dist/utils/wsl-terminal.js');
    const repo = '/mnt/c/linked'; fs.mkdirSync(repo);
    fs.symlinkSync('/tmp/test/.git', `${repo}/.git`); assert.equal(await mountedBranch(repo), undefined);
    fs.unlinkSync(`${repo}/.git`); fs.writeFileSync(`${repo}/.git`, 'gitdir: /tmp/test/.git'); assert.equal(await mountedBranch(repo), undefined);
    fs.unlinkSync(`${repo}/.git`); fs.mkdirSync(`${repo}/.git`);
    fs.symlinkSync(head, `${repo}/.git/HEAD`); assert.equal(await mountedBranch(repo), undefined); fs.unlinkSync(`${repo}/.git/HEAD`);
    for (const invalid of ['x'.repeat(1025), 'ref: refs/heads/escape\x1b[2J','ref: refs/heads/a\nb']) {
      fs.writeFileSync(`${repo}/.git/HEAD`, invalid); assert.equal(await mountedBranch(repo), undefined);
    }
    fs.writeFileSync(`${repo}/.git/HEAD`, 'f'.repeat(40)); assert.equal(await mountedBranch(repo),'detached');
  }
  for (const command of ['wl-paste','xclip','powershell.exe','wslpath']) {
    fs.writeFileSync(`/tmp/helpers/${command}`, `#!/bin/sh
      echo ${command} >> /tmp/helper-log
      case ${command} in
        wl-paste) if [ "$FAKE_SOURCE" = windows ]; then echo text/plain;
          elif [ "$1" = --list-types ]; then echo image/png; else echo ${png} | /usr/bin/base64 -d; fi ;;
        wslpath) echo "$2"; echo "$2" > /tmp/transfer ;;
        powershell.exe) read -r transfer < /tmp/transfer; echo ${png} | /usr/bin/base64 -d > "$transfer"; echo ok ;;
        *) exit 1 ;;
      esac\n`, {mode:0o700});
  }
  const env = { PATH:'/tmp/helpers', HOME:'/tmp/home', TERM:'xterm-256color', PI_OFFLINE:'1', NO_COLOR:'1' };
  for (const [id, markers] of Object.entries({ linux:{}, absent:{}, distro:{WSL_DISTRO_NAME:'test'}, interop:{WSL_INTEROP:'test'}, wslenv:{WSLENV:'test'}, kernel:{} })) {
    const child = spawnSync(process.execPath, [self, ...process.argv.slice(2)], { env: { ...env, KERNEL_FIXTURE:id, ...markers }, stdio:'inherit', timeout:12000 });
    assert.equal(child.status, 0, String(child.error ?? child.signal));
  }
  assert.equal(fs.readFileSync('/tmp/helper-log', 'utf8'), 'wl-paste\nwl-paste\nwl-paste\nwslpath\npowershell.exe\n');
  fs.unlinkSync('/tmp/helper-log');
  const { spawn } = createRequire('/app/package.json')('node-pty');
  const { JsonlSessionStore } = await import('/app/packages/core/dist/index.js');
  for (const mode of ['regular','fullscreen']) {
    const cwd = '/mnt/c/test', sessions = `/tmp/sessions-${mode}`;
    fs.writeFileSync(head, 'ref: refs/heads/fixture-branch\n');
    const tty = spawn(process.execPath, ['--import',self,'/app/packages/cli/dist/index.js','--offline','--approve','--no-context-files','--no-extensions',
      '--no-tools','--theme','dark','--tui-mode',mode,'--session-id','wsl','--session-dir',sessions,'--model','mock/mock-model'],
      {cwd,cols:90,rows:24,env:{...env,KERNEL_FIXTURE:'kernel',AI_HARNESS_AGENT_DIR:`/tmp/agent-${mode}`}});
    let output = '', exit;
    tty.onData(text => { output += text; assert(output.length < 150000); }); tty.onExit(result => { exit = result; });
    const wait = async predicate => {
      for (let i=0;i<500;i++) { if (predicate()) return; await delay(10); }
      assert.fail(JSON.stringify({exit,output:output.slice(-800)}));
    };
    try {
      await wait(() => output.includes('editor ready'));
      if (approved) {
        await wait(() => output.includes('fixture-branch'));
        fs.writeFileSync(head, 'ref: refs/heads/changed-branch\n');
        if (mode === 'fullscreen') await wait(() => output.includes('changed-branch')); else await delay(1300);
        tty.write('\x1bv'); await wait(() => output.includes('.png'));
        const image = output.match(/\/tmp\/ai-harness-clipboard-[a-f0-9-]+\.png/u)[0];
        assert.equal(fs.readFileSync(image).toString('base64'), png);
        assert.equal(fs.readFileSync('/tmp/helper-log', 'utf8'), 'wl-paste\nwl-paste\n'); fs.unlinkSync('/tmp/helper-log');
        tty.write('\x1bz');
      } else { tty.write('\x1bv'); await delay(150); tty.write('\x15'); }
      tty.write('\x1b[200~REDO-PROOF\x1b[201~');
      await wait(() => output.includes('REDO-PROOF'));
      tty.write('\x1b[200~DROP\x1b[201~'); await wait(() => output.includes('DROP'));
      tty.write(approved ? '\x1bz\r' : '\x1a\x1a\x1bz\r'); await wait(() => output.includes('[Mock AI Response]'));
      if (approved) await wait(() => output.includes('changed-branch'));
      await delay(100); tty.write('/quit\r'); await wait(() => exit);
      assert.equal(exit.exitCode, 0); assert.equal(output.includes('fixture-branch'), approved);
      assert.equal(fs.readFileSync('/tmp/native-polls','utf8'),'[]'); assert(!fs.existsSync('/tmp/helper-log'));
      const saved = await new JsonlSessionStore(sessions).loadSession('wsl');
      assert.deepEqual(saved.messages.filter(row => row.role === 'user').map(row => row.content), ['REDO-PROOF']);
      console.log(mode, approved ? 'native Alt+Z undo, PNG draft and changed HEAD' : 'native Alt+Z redo, no clipboard helper or HEAD poll');
    } finally { if (!exit) tty.kill('SIGKILL'); }
  }
}
