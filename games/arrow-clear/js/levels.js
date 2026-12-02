(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArrowLevels=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const rows=[
    ['初见方向',6,7,7,5,90],['折线小径',7,8,10,6,105],['先后有序',8,9,14,7,120],
    ['绕个弯路',9,10,18,8,150],['交错之间',10,12,24,9,180],['向外寻找',12,14,32,10,210],
    ['层层解开',14,16,40,11,240],['密线回廊',16,18,50,12,270],['留出通路',18,20,62,13,300],
    ['错落迷径',20,22,75,14,330],['曲折星图',22,24,88,15,360],['解开全局',24,26,104,16,420]
  ];
  return Object.freeze({VERSION:'arrows-levels-v1',levels:Object.freeze(rows.map(([name,cols,height,count,maxLength,seconds],i)=>Object.freeze({id:i+1,name,cols,rows:height,count,maxLength,seconds,seed:0x6a09e667+i*104729})))});
});
