'use strict';
const {expect}=require('@playwright/test');
async function confirmNewGameIfShown(page){
  const dialog=page.locator('#newGameDialog');
  if(await dialog.isVisible()){await page.locator('#confirmNewGameBtn').click();await expect(dialog).toBeHidden();}
}
module.exports={confirmNewGameIfShown};
