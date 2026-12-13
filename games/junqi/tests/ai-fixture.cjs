'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function createContext(){
  const scope={console,Date,JSON,Math};scope.window=scope;vm.createContext(scope);
  for(const name of ['config','board-spec','game-state','rules','ai'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',name+'.js'),'utf8'),scope,{filename:name+'.js'});
  return scope;
}
module.exports={createContext};
