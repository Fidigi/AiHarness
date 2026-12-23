const fs=require('node:fs');
const {PNG}=require('/app/node_modules/playwright-core/lib/utilsBundle');
const load=name=>PNG.sync.read(fs.readFileSync('/tmp/'+name+'.png'));
for(const theme of ['light','dark']){
 const images=Object.fromEntries(['expected','actual','previous-margin','current','restored'].map(key=>[key,load(theme+'-'+key)]));
 for(const [a,b,dy] of [['expected','previous-margin',0],['previous-margin','actual',20],['actual','current',0],['actual','restored',0]]){
  const left=images[a],right=images[b];const {width,height}=left;
  if(width!==right.width||height!==right.height)throw Error('different dimensions');
  let count=0,minX=width,maxX=0;const bands=[];
  for(let y=0;y<height-dy;y++)for(let x=0;x<width;x++){
   if(left.data.readUInt32LE((y*width+x)*4)===right.data.readUInt32LE(((y+dy)*width+x)*4))continue;
   count++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);
   if(!bands.length||y>bands.at(-1)[1]+1)bands.push([y,y]);else bands.at(-1)[1]=y;
  }
  console.log(JSON.stringify({theme,a,b,dy,width,height,overlapRows:height-dy,unequalRGBA:count,x:count?[minX,maxX]:[],bands}));
 }
}
