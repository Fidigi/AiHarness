import {expect,it} from 'vitest';
import {readMarkdownSnapshot} from './markdown-snapshot.js';
const snapshot=()=>({cwd:'/workspace',revision:'native-instance:7',items:[{messageId:'__proto__',text:'**Display** <script>inert</script>'}]});
it('owns inert text by message identity without mutating model text or interpreting prototype keys',()=>{const input=snapshot(),value=readMarkdownSnapshot(input,'/workspace')!;input.items[0].text='changed';expect(value.items.get('__proto__')).toBe('**Display** <script>inert</script>');expect(value.items.size).toBe(1);});
it('keeps live-call and durable IDs distinct and charges both arrays to one byte limit',()=>{
 const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',row={presentationId:id,text:'call'};
 const input={...snapshot(),items:[{messageId:id,text:'durable'}],calls:[row]};const data=readMarkdownSnapshot(input,'/workspace');expect(data?.items.get(id)).toBe('durable');expect(data?.calls.get(id)).toEqual({text:'call'});expect(readMarkdownSnapshot({...input,calls:[{...row,sequence:0}]},'/workspace')).toBeUndefined();
 expect(readMarkdownSnapshot({...input,calls:[row,row]},'/workspace')).toBeUndefined();expect(readMarkdownSnapshot({...input,items:[{messageId:id,text:'x'.repeat(262144)}],calls:[{...row,text:'y'.repeat(262144)}]},'/workspace')).toBeUndefined();
});
it('refuses foreign/missing workspace, duplicate identities, controls and over-budget UTF-8 text',()=>{
 expect(readMarkdownSnapshot(snapshot(),'/foreign')).toBeUndefined();expect(readMarkdownSnapshot({...snapshot(),cwd:undefined} as never,undefined)).toBeUndefined();
 for(const items of [[{messageId:'id',text:'\x1b[31m'}],[{messageId:'id',text:'界'.repeat(200000)}],[{messageId:'id',text:'one'},{messageId:'id',text:'two'}]])expect(readMarkdownSnapshot({...snapshot(),items},'/workspace')).toBeUndefined();
});
