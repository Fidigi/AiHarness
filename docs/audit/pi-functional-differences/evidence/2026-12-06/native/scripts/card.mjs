// Synthetic sandboxed Pi Web renderer; no imports, credentials or network use.
export default function(card) {
  const heading=document.createElement('h3');heading.textContent=card.tool?'Audit questionnaire':'Audit interactive panel';
  const value=document.createElement('p');
  const button=document.createElement('button');button.textContent=card.tool?'Approve audit review':'Increment audit counter';
  button.onclick=()=>card.tool?card.done({approved:true}):card.send({type:'increment'});
  const close=document.createElement('button');close.textContent='Complete audit UI';close.onclick=()=>card.done({completed:true});
  card.el.style.padding='16px';card.el.style.color='var(--text)';
  card.el.append(heading,value,button,close);
  const draw=next=>{value.textContent=next.tool?'Waiting: '+next.waiting:'Counter: '+(next.props?.count??0);};draw(card);
  return {update:draw,dispose(){card.el.replaceChildren();}};
}
