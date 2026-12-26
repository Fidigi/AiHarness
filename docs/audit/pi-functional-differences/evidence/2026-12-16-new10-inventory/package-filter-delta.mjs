// Source snapshots under /reference/{old,new} with Pi 1.8 dependencies in /reference/node_modules.
// Adapt the pinned package-manager.test.ts vector. Intercept every package-manager command.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
const root=await mkdtemp('/tmp/delta-');
try {
  for(const [pin,file] of [['old','./old/src/core/package-manager.ts'],['new','./new/src/core/package-manager.ts'],
    ['distribution','./node_modules/@earendil-works/pi-coding-agent/dist/core/package-manager.js']]) {
    const {DefaultPackageManager}=await import(file);
    const cwd=`${root}/${pin}`,agentDir=`${root}/${pin}-agent`;
    await mkdir(cwd);await mkdir(agentDir);
    const target=async folder=>{
      const directory=`${folder}/npm/node_modules/pi-tools`;
      await mkdir(directory,{recursive:true});
      await writeFile(`${directory}/package.json`,JSON.stringify({name:'pi-tools',version:'1.0.0'}));
    };
    await target(agentDir);
    const manager=new DefaultPackageManager({cwd,agentDir,settingsManager:{
      getGlobalSettings:()=>({packages:['npm:pi-tools@1.0.0']}),getNpmCommand:()=>undefined,isProjectTrusted:()=>true,
      getProjectSettings:()=>({packages:[{source:'npm:pi-tools',autoload:false,extensions:['-extensions/foo.ts']}]}),
    }});
    const runs=[], checks=[];
    manager.runCommand=async(command,args)=>{runs.push({command,args});};
    manager.runCommandCapture=async(command,args)=>{checks.push({command,args});return '"1.2.3"';};
    await manager.update();await manager.update('npm:pi-tools');
    await target(`${cwd}/.pi`);
    const notices=await manager.checkForAvailableUpdates();
    console.log(pin,{runs:runs.length,checks:checks.length,notices:notices.length});
    assert.equal(runs.length,pin==='new'?0:2);
    for(const run of runs){assert.equal(run.command,'npm');assert(run.args.includes('pi-tools@latest'));assert(run.args.includes(`${cwd}/.pi/npm`));}
    assert.equal(notices.length,pin==='new'?0:1);
  }
} finally {await rm(root,{force:true,recursive:true});}
