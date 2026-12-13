'use strict';
const {expect}=require('@playwright/test');

const startSelector='#confirmNewGameBtn, #confirmNewGameButton, #confirmActionButton, #confirmNewButton, #confirmButton';

function confirmation(page){
  return page.locator('dialog.new-game-confirm[open]');
}

async function confirmNewGame(page){
  const dialog=confirmation(page);
  await expect(dialog).toBeVisible();
  await dialog.locator(startSelector).click();
  await expect(dialog).toHaveCount(0);
}

async function confirmNewGameIfShown(page){
  if(await confirmation(page).count())await confirmNewGame(page);
}

module.exports={confirmation,confirmNewGame,confirmNewGameIfShown};
