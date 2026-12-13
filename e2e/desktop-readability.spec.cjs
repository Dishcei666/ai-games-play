'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const catalog=require('../assets/catalog.js');

test.skip(({isMobile})=>isMobile,'本轮优先桌面阅读层级');
for(const protocol of ['http','file'])for(const viewport of [{width:1366,height:768},{width:1440,height:960}]){
  test(`桌面层级：${protocol} ${viewport.width}×${viewport.height} 全部游戏`,async({page},info)=>{
    await page.setViewportSize(viewport);
    const errors=[],metrics=[];page.on('pageerror',error=>errors.push(error.message));
    for(const game of catalog.filter(game=>game.ready)){
      const relative=`games/${game.id}/index.html`;
      await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'..',relative)).href:'/'+relative);
      await expect(page.locator('.play-sidebar')).toBeVisible();
      await expect(page.locator('h1')).toBeVisible();
      const data=await page.evaluate(()=>{
        const visible=el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
        const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};};
        const auxiliary=[...document.querySelectorAll('.play-sidebar .settings-note,.play-sidebar .storage-note,.play-sidebar .summary-note,.play-sidebar small,.play-sidebar .search-stats,.play-sidebar .search-candidate')].filter(visible).map(el=>({text:el.textContent.trim().slice(0,50),size:parseFloat(getComputedStyle(el).fontSize)}));
        const sidebar=document.querySelector('.play-sidebar');
        const firstAction=sidebar.querySelector('.button.primary,button.primary');
        const intro=sidebar.querySelector('.intro-copy');
        const rgb=text=>text.match(/[\d.]+/g).map(Number);
        const luminance=values=>values.slice(0,3).map(value=>{const c=value/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
        let introContrast=null;
        if(intro&&visible(intro)){
          let background=[255,255,255];
          for(let node=intro;node;node=node.parentElement){const color=rgb(getComputedStyle(node).backgroundColor);if(color.length===3||color[3]===1){background=color;break;}}
          const a=luminance(rgb(getComputedStyle(intro).color)),b=luminance(background);introContrast=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        }
        return {page:document.body.dataset.page,viewport:[innerWidth,innerHeight],bodyWidth:document.documentElement.scrollWidth,sidebar:rect(sidebar),firstAction:firstAction?rect(firstAction):null,auxiliary,closed:[...sidebar.querySelectorAll('details')].filter(el=>!el.open).length,numericStyle:getComputedStyle(sidebar).fontVariantNumeric,introContrast};
      });
      expect(data.bodyWidth,`${game.id}: 页面不应出现横向溢出`).toBeLessThanOrEqual(viewport.width+1);
      expect(data.sidebar.x+data.sidebar.width).toBeLessThanOrEqual(viewport.width+1);
      expect(data.numericStyle).toContain('tabular-nums');
      for(const text of data.auxiliary)expect(text.size,`${game.id}: ${text.text}`).toBeGreaterThanOrEqual(12);
      if(data.introContrast!==null)expect(data.introContrast,`${game.id}: 侧栏说明的文字对比度`).toBeGreaterThanOrEqual(4.5);
      if(data.firstAction){expect(data.firstAction.y).toBeGreaterThanOrEqual(64);expect(data.firstAction.bottom,`${game.id}: 主操作在首屏`).toBeLessThanOrEqual(viewport.height);}
      expect(data.closed,`${game.id}: 辅助信息默认折叠`).toBeGreaterThan(0);
      metrics.push(data);
      await page.screenshot({path:info.outputPath(`${game.id}-${protocol}-${viewport.width}.png`)});
    }
    await info.attach('layout-metrics',{body:JSON.stringify(metrics,null,2),contentType:'application/json'});
    expect(errors).toEqual([]);
  });
}

test('辅助折叠与游戏键盘输入独立，2048换位有选中角标，华容道给出移动方向',async({page})=>{
  await page.goto('/games/2048/index.html');
  const summary=page.locator('#controlsDetails > summary');
  await summary.focus();await page.keyboard.press('Enter');
  await expect(page.locator('#controlsDetails')).toHaveAttribute('open','');
  const before=await page.locator('#movesValue').textContent();
  await summary.press('ArrowLeft');await expect(page.locator('#movesValue')).toHaveText(before);
  await page.locator('#mergeBoard').focus();
  for(const key of ['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'])await page.keyboard.press(key);
  await expect(page.locator('#movesValue')).not.toHaveText(before);
  await page.locator('#swapButton').click();
  await page.locator('#mergeBoard > .merge-cell.filled').first().click();
  const selected=page.locator('.motion-tile.tool-selected');
  await expect(selected).toHaveCount(1);
  expect(await selected.evaluate(el=>getComputedStyle(el,'::after').content)).toContain('✓');
  await page.goto('/games/sliding-puzzle/index.html');
  const movable=page.locator('#puzzleBoard .can-slide').first();
  await movable.focus();
  expect(await movable.locator('span').getAttribute('data-slide-arrow')).toMatch(/[←→↑↓]/);
  const old=await page.locator('#movesValue').textContent();await movable.press('Enter');
  await expect(page.locator('#movesValue')).not.toHaveText(old);
});

test('俄罗斯方块和蜘蛛纸牌：折叠标题的空格与回车不落块或选牌',async({page})=>{
  await page.goto('/games/tetris/index.html');
  const keyboard=page.locator('#keyboardDetails > summary');
  await keyboard.focus();await page.keyboard.press('Space');
  await expect(page.locator('#keyboardDetails')).toHaveAttribute('open','');
  await expect(page.locator('#readyCover')).toBeVisible();await expect(page.locator('#score1')).toHaveText('0');
  await page.keyboard.press('Enter');await expect(page.locator('#keyboardDetails')).not.toHaveAttribute('open');
  await expect(page.locator('#readyCover')).toBeVisible();
  await page.goto('/games/spider/index.html');
  const preferences=page.locator('#tablePreferences > summary');
  await preferences.focus();await page.keyboard.press('Enter');
  await expect(page.locator('#tablePreferences')).toHaveAttribute('open','');
  await page.keyboard.press('Space');await expect(page.locator('#tablePreferences')).not.toHaveAttribute('open');
  await expect(page.locator('#tableau .selected')).toHaveCount(0);await expect(page.locator('#movesValue')).toHaveText('0');
});
