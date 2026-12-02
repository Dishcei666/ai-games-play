(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.SnakeRenderer=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const directions=Object.freeze({up:[0,-1],right:[1,0],down:[0,1],left:[-1,0]});
  const point=(index,size)=>({x:index%size+.5,y:Math.floor(index/size)+.5});
  const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
  const valid=(snake,size)=>Array.isArray(snake)&&snake.length>0&&snake.every(index=>Number.isSafeInteger(index)&&index>=0&&index<size*size);
  function sampleBody(previousSnake,currentSnake,size,progress=1){
    if(!Number.isSafeInteger(size)||size<1||!valid(currentSnake,size))return[];
    const current=currentSnake.map(index=>point(index,size));
    const t=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):1;
    if(t===1||!valid(previousSnake,size))return current;
    const growth=currentSnake.length===previousSnake.length+1;
    const follows=(growth||currentSnake.length===previousSnake.length)&&currentSnake.slice(1).every((index,i)=>index===previousSnake[i]);
    const previous=previousSnake.map(index=>point(index,size));
    const moved=Math.abs(current[0].x-previous[0].x)+Math.abs(current[0].y-previous[0].y)===1;
    // A restored/new board is not an animation frame of the preceding board.
    if(!follows||!moved)return current;
    if(t===0)return previous;
    const head=lerp(previous[0],current[0],t);
    // Keep each old corner fixed. Interpolating corresponding segment centres
    // would cut diagonally across a turn instead of following the snake's track.
    const route=growth?[head,...previous]:previous.length===1?[head]:[
      head,...previous.slice(0,-1),lerp(previous.at(-1),previous.at(-2),t)
    ];
    return route.filter((p,i)=>!i||p.x!==route[i-1].x||p.y!==route[i-1].y);
  }
  function drawSnake(ctx,{snake,previousSnake=null,size,progress=1,unit,direction='right',lost=false}){
    if(!ctx||!Number.isFinite(unit)||unit<=0)return;
    const points=sampleBody(previousSnake,snake,size,progress);
    if(!points.length)return;
    const [dx,dy]=directions[direction]||directions.right,angle=Math.atan2(dy,dx),head=points[0];
    const outline=lost?'#536b4d':'#315f38',body=lost?'#82936a':'#689c4f';
    function tube(width,color){
      ctx.beginPath();
      if(points.length===1){ctx.fillStyle=color;ctx.arc(points[0].x*unit,points[0].y*unit,width/2,0,Math.PI*2);ctx.fill();return;}
      ctx.moveTo(points[0].x*unit,points[0].y*unit);
      for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x*unit,points[i].y*unit);
      ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
    }
    ctx.save();
    ctx.lineCap='round';ctx.lineJoin='round';
    tube(unit*.80,outline);tube(unit*.69,body);tube(unit*.14,'rgba(226,243,177,.24)');
    const hx=head.x*unit,hy=head.y*unit;
    ctx.beginPath();ctx.ellipse(hx,hy,unit*.405,unit*.375,angle,0,Math.PI*2);ctx.fillStyle=outline;ctx.fill();
    ctx.beginPath();ctx.ellipse(hx,hy,unit*.35,unit*.32,angle,0,Math.PI*2);ctx.fillStyle=body;ctx.fill();
    ctx.beginPath();ctx.ellipse(hx-dx*unit*.06+dy*unit*.09,hy-dy*unit*.06-dx*unit*.09,unit*.20,unit*.09,angle,0,Math.PI*2);ctx.fillStyle='rgba(238,249,194,.23)';ctx.fill();
    for(const side of[-1,1]){
      const ex=hx+(dx*.16-dy*side*.18)*unit,ey=hy+(dy*.16+dx*side*.18)*unit;
      ctx.beginPath();ctx.arc(ex,ey,unit*.085,0,Math.PI*2);ctx.fillStyle='#fcf9e8';ctx.fill();
      ctx.fillStyle='#203f2a';
      if(lost){
        const r=unit*.032;ctx.beginPath();ctx.moveTo(ex-r,ey-r);ctx.lineTo(ex+r,ey+r);ctx.moveTo(ex+r,ey-r);ctx.lineTo(ex-r,ey+r);ctx.lineWidth=unit*.029;ctx.strokeStyle='#203f2a';ctx.stroke();
      }else{ctx.beginPath();ctx.arc(ex+dx*unit*.022,ey+dy*unit*.022,unit*.037,0,Math.PI*2);ctx.fill();}
    }
    ctx.restore();
  }
  return Object.freeze({sampleBody,drawSnake});
});
