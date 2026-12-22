// SPDX-License-Identifier: GPL-3.0-or-later
export async function sectionTool(page,id,name) {
  const block = page.locator('[data-live-id="'+id+'"]');
  await block.locator('[data-edit-label="Absatz bearbeiten"]').click();
  await block.locator('.section-handle').click();
  if (!['Details öffnen','Mit KI bearbeiten'].includes(name)) await block.getByText('Mehr ▾').click();
  await block.getByRole('button',{name,exact:true}).click();
}
export async function outline(page) {
  const nav = page.locator('#documentOutline');
  if (!await nav.isVisible()) await page.locator('#documentActions [aria-controls=documentOutline]').click();
  return nav;
}
export async function moveSection(page,id,direction) {
  const nav = await outline(page);
  await nav.locator('.live-nav-row').filter({has:page.locator('[data-target="'+id+'"]')})
    .getByRole('button',{name:direction === 'up' ? 'Nach oben' : 'Nach unten'}).click();
}
