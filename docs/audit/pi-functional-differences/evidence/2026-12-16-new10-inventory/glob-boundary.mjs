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
if (process.argv.includes('--compiled')) {
  const {compileFileGlob} = await import('/app/packages/core/dist/security/file-glob.js');
  const names = ['foo','!foo','#foo','bar.md','.dot','src/a.ts','src/.a.ts','src/a.js','src/one.md','src/nested/a.ts',
    'src/[x].ts','a/b','a/c','a/../b','tmp/data-01','tmp/data-02','tmp/data-05','tmp/data-10','x/y/z','x/.y/z','foo/bar','foo/x/bar'];
  const patterns = ['*','!foo','#foo','*.{ts,md}','**/*.ts','**/*.{js,ts}','src/?[.]ts','src/@(a|b).ts','src/[!b].ts',
    'src/.*','src/[[]x[]].ts','src\\*.ts','a/{b,c}','a/**/b','tmp/data-{01..10..2}','tmp/data-{10..01}','{src/{a,b},tmp/c}.ts',
    'x/*/z','foo/**/bar','{foo,bar}/**','**/../bar','foo/**','{a,b}{1,2}','[bad','{literal}'];
  let pairs=0;
  for(const pattern of patterns) {
    const test=compileFileGlob(pattern,'posix');
    for(const name of names){assert.equal(test(name),path.posix.matchesGlob(name,pattern),JSON.stringify({name,pattern}));pairs++;}
  }
  for(const pattern of ['item{1..100001}','item{100001..1}','item{1..100001}.{ts,js}','{a,b}/item{1..100001}']) {
    const test=compileFileGlob(pattern);
    for(const prefix of ['', 'a/','b/'])for(const suffix of ['','.ts','.js'])for(const n of [0,1,100000,100001,100002]) {
      const name=`${prefix}item${n}${suffix}`;
      assert.equal(test(name),minimatch(name,pattern),JSON.stringify({name,pattern}));pairs++;
    }
  }
  for(const pattern of ['{1..200001..2}', '{a,b}'.repeat(17),'{a,b}'.repeat(10)+'x'.repeat(4000)]) {
    assert.throws(()=>compileFileGlob(pattern),/glob/);
    assert.throws(()=>selectAgentResourcePaths(['safe','!'+pattern]),/glob/);
    assert.throws(()=>resolveBuiltinExtensionPolicy({global:[`!builtin:{${pattern},mcp}`]}),/glob/);
  }
  console.log({pairs});
}
