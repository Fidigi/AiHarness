// Offline policy boundary. No large input is passed to the native Node glob compiler here.
import assert from 'node:assert/strict';
import path from 'node:path';
import { braceExpand, minimatch, Minimatch } from './node_modules/minimatch/dist/esm/index.js';
import { resolveBuiltinExtensionPolicy, resolveModelScope, selectAgentResourcePaths } from '/app/packages/core/dist/index.js';
for(const n of [10,100000,100001]) {
  const pattern=`item{1..${n}}`;
  const names=braceExpand(pattern);
  console.log('pinned expansion',n,names.length,names.at(-1));
  assert.equal(names.length,Math.min(n,100000));
  assert.equal(names.at(-1),'item'+Math.min(n,100000));
}
const range = new Minimatch('item{1..100001}');
assert.equal(range.set.length,1);
assert(range.match('item1') && range.match('item100001') && !range.match('item100002'));
console.log('pinned numeric matcher uses one row and accepts both endpoints');
assert(minimatch('src/one.ts','src/*.{ts,js}'));
assert(path.posix.matchesGlob('src/one.ts','src/*.{ts,js}'));
assert.deepEqual(selectAgentResourcePaths(['src/one.ts','src/two.js','src/three.md','!src/*.{js,ts}']),['src/three.md']);
assert.deepEqual(resolveBuiltinExtensionPolicy({global:['!builtin:{codemode,mcp}']}),{codemode:false,mcp:false,'tool-search':true});
assert.equal(resolveModelScope(['demo/item{1..10}*'],[{provider:'demo',id:'item3',available:true}]).models.length,0);
for(const n of [10,100,1000]) {
  const start=performance.now();
  const match=path.posix.matchesGlob(`item${n}`,`item{1..${n}}`);
  console.log('native small range',n,match,Math.round(performance.now()-start),'ms');
  assert(match);
}
