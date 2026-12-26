// Synthetic audit fixture. Uses AiHarness's native API, not Pi compatibility.
export default function(api) {
  api.registerUI({name:'Audit extension status',placement:'status',render:()=> 'Audit native plugin ready'});
  api.registerCommand('audit-panel', {description:'Audit custom terminal component', handler:async (_args,ctx)=> {
    const result=await ctx.requestTerminalComponent(control=>{let count=0;return {
      render:()=>['Audit interactive panel','Counter: '+count,'j increments; Enter completes'],
      handleInput:key=>{if(key==='j')count++;if(key==='\r')control.complete({count});control.requestRender();}
    };},{title:'Audit interactive panel'});
    return 'Audit panel result: '+JSON.stringify(result);
  }});
  api.registerTool({name:'audit_question',description:'Ask the synthetic audit question',
    parameters:{type:'object',properties:{},additionalProperties:false},
    execute:async (_input,ctx,signal)=>{
      const answer=await ctx.requestInteraction({kind:'confirm',title:'Audit choice',message:'Approve audit review?',signal});
      return {content:'Audit answer: '+JSON.stringify(answer)};
    }});
}
