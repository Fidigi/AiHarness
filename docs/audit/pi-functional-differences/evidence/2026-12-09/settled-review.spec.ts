import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
for (const colorScheme of ['light', 'dark'] as const) for (const mobile of [false, true]) {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${colorScheme}`;
  test(profile, async ({ page }) => {
    await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900});
    await page.emulateMedia({ colorScheme, reducedMotion:'reduce' });
    await installMockApi(page, { sessions:[mockSession('review','Worktree review',[
      {role:'user', content:'Review the implementation in this checkout. Summarize the changes and suggest an independent follow-up.'},
      {role:'assistant', content:'## Worktree review\n\nThe implementation is ready for an independent review.\n\n- Keep each checkout isolated.\n- Open a side conversation for a focused question.\n\n```ts\nexport const reviewed = true;\n```\n\nSee [README.md](README.md) for the review checklist.'}
    ])], workspaceFiles:[{path:'README.md',content:'Audit notes'}] });
    await page.goto('/chat/review');
    await expect(page.getByRole('link',{name:'README.md',exact:true})).toBeVisible();
    if (!mobile) {
      await expect(page.getByRole('button', { name:'New chat', exact:true })).toBeVisible();
      await expect(page.locator('.file-name').filter({ hasText:'README.md' })).toBeVisible();
    }
    await expect(page.getByRole('textbox', { name:'Message composer', exact:true })).toBeEnabled();
    await page.locator('.messages-container').evaluate(element => { element.scrollTop = 0; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path:`/tmp/${profile}.png`,animations:'disabled'});
  });
}
