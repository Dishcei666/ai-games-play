(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ZumaLevels=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const VERSION=1, WIDTH=960, HEIGHT=640, RADIUS=16;
  const COLORS=Object.freeze(['red','blue','gold','green']);
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  function freeze(value){if(value&&typeof value==='object'){Object.freeze(value);for(const item of Object.values(value))freeze(item);}return value;}
  const DEFINITIONS=freeze([
    {version:1,id:1,name:'林间初试',description:'三色缓行，练习插珠与三消。',colors:['red','blue','gold'],speed:9,entrySpeed:95,totalBalls:30,theme:'moss',goal:'clear-chain',controls:[[825,570],[830,180],[760,95],[510,75],[255,100],[140,190],[120,400],[185,535],[450,550],[675,490],[705,365],[650,280]],shooter:{x:470,y:335}},
    {version:1,id:2,name:'古庭回环',description:'四彩绕庭，等同色两端回吸连消。',colors:['red','blue','gold','green'],speed:12,entrySpeed:105,totalBalls:36,theme:'courtyard',goal:'clear-chain',controls:[[90,565],[75,300],[100,150],[235,80],[670,80],[825,145],[865,340],[830,500],[690,560],[370,550],[260,460],[250,320],[315,235],[400,220]],shooter:{x:500,y:365}},
    {version:1,id:3,name:'遗迹深处',description:'曲径更长，留意珠链与终点的距离。',colors:['red','blue','gold','green'],speed:15,entrySpeed:115,totalBalls:42,theme:'ruins',goal:'clear-chain',controls:[[875,555],[880,190],[790,90],[535,65],[205,80],[90,170],[75,415],[145,550],[415,575],[690,550],[765,450],[750,300],[665,225],[430,210],[285,260],[245,370],[300,460],[475,475],[585,410],[610,330]],shooter:{x:465,y:350}}
  ]);
  function samplePath(controls){
    const out=[];
    for(let i=0;i<controls.length-1;i++){
      const p0=controls[Math.max(0,i-1)],p1=controls[i],p2=controls[i+1],p3=controls[Math.min(controls.length-1,i+2)];
      const samples=Math.max(16,Math.ceil(distance({x:p1[0],y:p1[1]},{x:p2[0],y:p2[1]})/6));
      for(let j=0;j<samples;j++){
        const t=j/samples,t2=t*t,t3=t2*t;
        const axis=k=>.5*(2*p1[k]+(-p0[k]+p2[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t2+(-p0[k]+3*p1[k]-3*p2[k]+p3[k])*t3);
        out.push({x:axis(0),y:axis(1)});
      }
    }
    const last=controls[controls.length-1];out.push({x:last[0],y:last[1]});
    let s=0;out.forEach((point,i)=>{if(i)s+=distance(out[i-1],point);point.s=s;});
    out.forEach((point,i)=>{const a=out[Math.max(0,i-1)],b=out[Math.min(out.length-1,i+1)],d=distance(a,b)||1;point.tx=(b.x-a.x)/d;point.ty=(b.y-a.y)/d;});
    return out;
  }
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const inBounds=point=>point.x>RADIUS&&point.x<WIDTH-RADIUS&&point.y>RADIUS&&point.y<HEIGHT-RADIUS;
  function intersects(a,b,c,d){
    const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    const eps=1e-7,abC=cross(a,b,c),abD=cross(a,b,d),cdA=cross(c,d,a),cdB=cross(c,d,b);
    if(abC*abD< -eps&&cdA*cdB< -eps)return true;
    const on=(p,q,r)=>Math.abs(cross(p,q,r))<=eps&&r.x>=Math.min(p.x,q.x)-eps&&r.x<=Math.max(p.x,q.x)+eps&&r.y>=Math.min(p.y,q.y)-eps&&r.y<=Math.max(p.y,q.y)+eps;
    return on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
  }
  function inspect(definition){
    const errors=[];
    if(!object(definition))return{errors:['关卡必须是对象'],path:null};
    const d=definition;
    if(d.version!==VERSION)errors.push('不支持的关卡格式版本');
    if(!Number.isInteger(d.id)||d.id<1||d.id>1000)errors.push('关卡编号无效');
    if(typeof d.name!=='string'||!d.name.trim()||d.name.length>80||typeof d.description!=='string'||d.description.length>300)errors.push('关卡说明无效');
    if(!Array.isArray(d.colors)||d.colors.length<2||d.colors.length>4||new Set(d.colors).size!==d.colors.length||!d.colors.every(color=>COLORS.includes(color)))errors.push('颜色须为2至4种不同的已支持颜色');
    if(!Number.isFinite(d.speed)||d.speed<=0||d.speed>120||!Number.isFinite(d.entrySpeed)||d.entrySpeed<d.speed||d.entrySpeed>400)errors.push('巡航或入场速度无效');
    if(!Number.isInteger(d.totalBalls)||d.totalBalls<1||d.totalBalls>500)errors.push('珠子总数无效');
    if(!['moss','courtyard','ruins'].includes(d.theme)||d.goal!=='clear-chain')errors.push('主题或关卡目标尚未支持');
    if(!object(d.shooter)||!Number.isFinite(d.shooter.x)||!Number.isFinite(d.shooter.y)||!inBounds(d.shooter))errors.push('发射器越界');
    if(!Array.isArray(d.controls)||d.controls.length<3||d.controls.length>80||!d.controls.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&inBounds({x:p[0],y:p[1]})))errors.push('轨道控制点无效或越界');
    if(errors.length)return{errors,path:null};
    const path=samplePath(d.controls);
    if(path.some(p=>!inBounds(p)))errors.push('采样曲线越界');
    if(path.at(-1).s<200||path.some((p,i)=>i&&p.s<=path[i-1].s+1e-6))errors.push('轨道过短或包含重复/零长度区段');
    if(path.some(p=>distance(p,d.shooter)<=70))errors.push('发射器与轨道重叠或过近');
    let crossed=false;
    for(let i=0;i<path.length-1&&!crossed;i++)for(let j=i+2;j<path.length-1;j++)if(intersects(path[i],path[i+1],path[j],path[j+1])){crossed=true;break;}
    if(crossed)errors.push('轨道存在自交或重叠');
    return{errors,path};
  }
  function validateLevel(definition){const {errors}=inspect(definition);return{valid:!errors.length,errors};}
  function compileLevel(definition){
    const checked=inspect(definition);if(checked.errors.length)throw new RangeError(checked.errors.join('；'));
    const d=definition,path=checked.path;
    return freeze({id:d.id,name:d.name,description:d.description,definitionVersion:d.version,theme:d.theme,goal:d.goal,colors:d.colors.slice(),speed:d.speed,entrySpeed:d.entrySpeed,totalBalls:d.totalBalls,path,length:path.at(-1).s,shooter:{x:d.shooter.x,y:d.shooter.y},entry:path[0],exit:path.at(-1)});
  }
  function compileAll(definitions=DEFINITIONS){
    if(!Array.isArray(definitions)||!definitions.length||definitions.length>1000||definitions.some((d,i)=>!d||d.id!==i+1))throw new RangeError('关卡编号须从1连续排列');
    return Object.freeze(definitions.map(compileLevel));
  }
  return Object.freeze({VERSION,DEFINITIONS,validateLevel,compileLevel,compileAll});
});
