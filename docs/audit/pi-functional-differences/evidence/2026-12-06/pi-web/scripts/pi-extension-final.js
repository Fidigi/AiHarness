// Synthetic audit fixture. Uses Pi's native extension API, not an AiHarness adapter.
export default function(pi) {
  pi.registerCommand('audit-select', { description: 'Audit native selection', handler: async (_args, ctx) => {
    const answer = await ctx.ui.select('Audit choice', ['Review A', 'Review B']);
    ctx.ui.notify('Audit selected: ' + String(answer));
  }});
  pi.registerCommand('audit-panel', { description: 'Audit custom interactive panel', handler: async (placement, ctx) => {
    let count = 0;
    await ctx.ui.custom((tui, _theme, _keys, done) => {
      pi.events.emit('pi-web/v1/claim-ui', { entry: './web/card.mjs', placement: placement === 'float' ? 'float' : 'panel',
        props: () => ({ count }), onMessage: () => { count++; tui.requestRender(); } });
      return { render: () => ['Audit counter ' + count, 'j increments; Enter completes'], invalidate() {},
        handleInput: key => { if(key === 'j') { count++; tui.requestRender(); } if(key === '\r') done(count); } };
    });
    ctx.ui.notify('Audit panel closed');
  }});
  pi.registerTool({ name: 'audit_question', label: 'Audit question', description: 'Ask the synthetic audit question',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    execute: async (toolCallId, _input, _signal, _update, ctx) => {
      const answer = await ctx.ui.custom((tui, _theme, _keys, done) => {
        pi.events.emit('pi-web/v1/claim-ui', { toolCallId });
        return { render: () => ['Audit questionnaire: approve review? (y/n)'], invalidate() {},
          handleInput: key => { if(key === 'y') done({approved:true}); if(key === 'n') done({approved:false}); } };
      });
      return { content: [{type:'text',text:'Audit answer: '+JSON.stringify(answer)}], details: { answer } };
    }
  });
  pi.events.emit('pi-web/v1/tool-card', {tool:'audit_question',entry:'./web/card.mjs'});
  pi.on('session_start',(_event,ctx)=>{ctx.ui.notify('Audit extension session ready');});
  pi.registerMessageRenderer('audit-note', message => ({render:()=>['Audit custom renderer: '+message.content],invalidate(){}}));
  pi.registerCommand('audit-note', {description:'Audit widget and custom message',handler:async(_args,ctx)=>{
    ctx.ui.setWidget('audit-widget',['Audit plugin widget ready']);
    ctx.ui.setStatus('audit-status','Audit plugin status ready');
    pi.sendMessage({customType:'audit-note',content:'Audit native custom message',display:true,details:{synthetic:true}});
  }});
}
