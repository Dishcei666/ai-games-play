'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const Mines=require('../games/minesweeper/js/engine.js');
const mineKey='ai-collection.minesweeper.game.v1';
test.skip(({isMobile})=>isMobile,'本轮验证桌面尺寸与按住数字预览');
const address=(game,protocol)=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/'+game+'/index.html')).href:'/games/'+game+'/index.html';
for(const protocol of ['http','file']){
  test(`俄罗斯方块：${protocol} 桌面自适应尺寸、预览主次与危险文字`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(address('tetris',protocol));
    const measurements=[];
    for(const viewport of [{width:1366,height:768},{width:1440,height:960}]){
      await page.setViewportSize(viewport);
      await page.waitForFunction(()=>{const c=document.querySelector('#board1');return c.width>=Math.floor(c.getBoundingClientRect().width);});
      const layout=await page.evaluate(()=>{
        const c=document.querySelector('#board1'),r=c.getBoundingClientRect(),workspace=document.querySelector('.tetris-workspace').getBoundingClientRect();
        return{width:r.width,height:r.height,nativeWidth:c.width,top:workspace.top,bottom:workspace.bottom,first:Number.parseFloat(getComputedStyle(document.querySelector('#next1>div:first-child .mini-piece')).getPropertyValue('--mini-cell')),second:Number.parseFloat(getComputedStyle(document.querySelector('#next1>div:nth-child(2) .mini-piece')).getPropertyValue('--mini-cell'))};
      });
      expect(layout.width).toBeGreaterThan(viewport.height===768?275:370);
      expect(layout.height/layout.width).toBeCloseTo(2,2);
      expect(layout.nativeWidth).toBeGreaterThanOrEqual(Math.floor(layout.width));
      expect(layout.top).toBeGreaterThanOrEqual(64);expect(layout.bottom).toBeLessThanOrEqual(viewport.height);
      expect(layout.first).toBeGreaterThan(layout.second);
      await expect(page.locator('#keyboardDetails')).not.toHaveAttribute('open','');
      await expect(page.locator('#newGameButton')).toBeInViewport();
      measurements.push({viewport,...layout});
      await page.screenshot({path:info.outputPath('tetris-'+protocol+'-'+viewport.width+'.png')});
    }
    await page.locator('#startButton').click();await page.locator('#board1').press('Space');await expect(page.locator('#score1')).not.toHaveText('0');
    await page.locator('#pauseButton').click();await page.locator('#keyboardDetails>summary').click();await expect(page.locator('#controlPad')).toBeVisible();
    const risk=await page.evaluate(()=>{
      const S=window.TetrisSession,s=S.start(S.create({mode:'versus',opponent:'local'}));s.games[0].board[8][0]=8;s.pending[0]=[3,4,5];
      return{version:1,id:'visual-risk',paused:true,settings:{ghost:true,sound:false},session:S.serializeState(s)};
    });
    await page.addInitScript(save=>localStorage.setItem('ai-collection.tetris.game.v1',JSON.stringify(save)),risk);
    await page.reload();await expect(page.locator('#incoming1')).toHaveText('3');await expect(page.locator('#incoming1').locator('..')).toHaveClass(/danger/);
    await expect(page.locator('#playerPanel1')).toHaveClass(/high-stack/);
    await page.locator('#resumeButton').click();await expect(page.locator('#playerState1')).toContainText('⚠ 高位危险');
    const boxes=await page.locator('.board-frame').evaluateAll(nodes=>nodes.map(el=>({x:el.getBoundingClientRect().x,right:el.getBoundingClientRect().right})));
    expect(boxes[0].x).toBeGreaterThanOrEqual(0);expect(boxes[0].right).toBeLessThan(boxes[1].x);
    await page.locator('#pauseButton').click();
    await info.attach('tetris-desktop-sizes',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});expect(errors).toEqual([]);
  });

  test(`扫雷：${protocol} 48px初级、按压预览、取消与释放单次和弦`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const state=Mines.reveal(Mines.createGame({rows:9,cols:9,mines:10,seed:123}),40);
    const index=state.revealed.findIndex((open,i)=>open&&state.counts[i]>0&&Mines.neighbors(9,9,i).some(j=>!state.revealed[j]&&!state.board[j]));
    for(const i of Mines.neighbors(9,9,index))if(state.board[i])state.flags[i]=true;
    const saved={version:1,state,meta:{id:'desktop-chord',difficulty:'easy',elapsed:0,paused:false,assisted:false},settings:{difficulty:'easy',custom:{rows:16,cols:16,mines:40},clickMode:'reveal',cellSize:0,generationMode:'normal'}};
    await page.addInitScript(({key,save})=>{if(!sessionStorage.getItem('desktop-chord-seeded')){localStorage.setItem(key,JSON.stringify(save));sessionStorage.setItem('desktop-chord-seeded','1');}},{key:mineKey,save:saved});
    await page.goto(address('minesweeper',protocol));
    for(const viewport of [{width:1366,height:768},{width:1440,height:960}]){
      await page.setViewportSize(viewport);const cell=await page.locator('.mine-cell').first().boundingBox();expect(cell.width).toBe(48);expect(cell.height).toBe(48);
      await expect(page.locator('#newGameButton')).toBeInViewport();await expect(page.locator('#bestRecordPanel')).toBeInViewport();
      await page.screenshot({path:info.outputPath('mines-'+protocol+'-'+viewport.width+'.png')});
    }
    const button=page.locator('.mine-cell').nth(index),r=await button.boundingBox(),center={x:r.x+r.width/2,y:r.y+r.height/2};
    const before=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).state.moves,mineKey);
    await page.mouse.move(center.x,center.y);await page.mouse.down();
    const expected=Mines.neighbors(9,9,index).filter(i=>!state.revealed[i]&&!state.flags[i]);
    await expect(page.locator('.chord-preview')).toHaveCount(expected.length);
    expect(await page.locator('.chord-preview').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.index)))).toEqual(expected);
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).state.moves,mineKey)).toBe(before);
    await page.mouse.move(center.x+60,center.y);await page.mouse.up();await expect(page.locator('.chord-preview')).toHaveCount(0);
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).state.moves,mineKey)).toBe(before);
    await page.mouse.move(center.x,center.y);await page.mouse.down();await expect(page.locator('.chord-preview')).toHaveCount(expected.length);await page.mouse.up();
    await expect(page.locator('.chord-preview')).toHaveCount(0);
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).state.moves,mineKey)).toBe(before+1);
    const icon=await page.locator('.flagged').first().evaluate(el=>getComputedStyle(el).backgroundImage);expect(icon).toContain('data:image/svg+xml');
    await page.reload();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).state.moves,mineKey)).toBe(before+1);
    expect(errors).toEqual([]);
  });
}
