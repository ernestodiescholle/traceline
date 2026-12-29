// SPDX-License-Identifier: GPL-3.0-or-later
// Opens the floating tools of a section, folded into "Aktionen" or beside the heading.
export async function openTools(block) {
  const handle = block.locator('.section-handle');
  if (await handle.isVisible()) await handle.click();
}
export async function sectionTool(page,id,name) {
  const block = page.locator('[data-live-id="'+id+'"]');
  await block.locator('[data-edit-label="Absatz bearbeiten"]').click();
  await openTools(block);
  if (!['Details öffnen','Mit KI bearbeiten','Bild hinzufügen'].includes(name)) await block.getByText('Mehr ▾').click();
  await block.getByRole('button',{name,exact:true}).click();
}
export async function outline(page) {
  const nav = page.locator('#documentOutline');
  if (!await nav.isVisible()) await page.locator('#documentActions [aria-controls=documentOutline]').click();
  return nav;
}
// The selected outline entry offers its actions.
export async function outlineEntry(page,id) {
  const row = (await outline(page)).locator('.live-nav-row').filter({has:page.locator('[data-target="'+id+'"]')});
  if (await row.evaluate(node => !node.matches('.now,.out'))) await row.locator('[data-target]').click();
  return row;
}
export async function moveSection(page,id,direction) {
  await (await outlineEntry(page,id)).getByRole('button',{name:direction === 'up' ? 'Nach oben' : 'Nach unten'}).click();
}
export async function openSettings(page,name) {
  await page.locator('#documentActions').getByRole('button',{name:'Einstellungen ▾'}).click();
  await page.locator('.editor-menu-list').getByText(name,{exact:true}).click();
}
// New proposals open in "Änderungen". The full list stays available under "KI-Redaktion".
export async function proposalList(page) {
  await page.locator('#liveReportTools [data-change-title]').waitFor();
  await page.locator('#documentActions').getByText('KI-Redaktion').click();
}
// Rarely used parts of the details panel are folded: "relation" options and "ai" tools.
export async function openPart(page,name) {
  const part = page.locator('#inspector [data-inspector-part="'+name+'"]');
  if (!await part.evaluate(node => node.open)) await part.locator(':scope > summary').click();
}
// The text a proposal would put into the report, without the marked differences.
export const proposedText = (page,id) => page.evaluate(id => project.report.graph.sections[id].proposal.text,id);
