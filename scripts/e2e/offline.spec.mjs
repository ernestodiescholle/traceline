// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { openSyntheticDocumentation } from './synthetic-documentation-fixture.mjs';

// TraceLine runs on computers without network access. Nothing it does may
// reach another host: every request outside the local test server is recorded
// (and aborted), and the Content-Security-Policy must block external loads
// before they become requests at all.
test.use({ serviceWorkers: 'block' });

async function guard(page) {
  const external = [];
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (['127.0.0.1', 'localhost'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    window.qaViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.qaViolations.push(`${event.effectiveDirective} ${event.blockedURI}`));
  });
  return external;
}

test('both modes, reports and exports stay local', async ({ page }) => {
  const external = await guard(page);
  page.on('dialog', dialog => dialog.accept());
  // Synthetic OSINT case with report preview and Word/PDF exports.
  await openSyntheticOsint(page);
  expect(await page.evaluate(() => window.eval('project.modules.length'))).toBeGreaterThan(20);
  await page.locator('#printButton').click();
  for (const button of ['wordExportButton', 'systemPrintButton']) {
    const download = page.waitForEvent('download');
    if (button === 'wordExportButton') await page.evaluate(() => window.eval('exportDocxReport()')); else await page.locator(`#${button}`).click();
    await download;
  }
  await page.evaluate(() => window.eval('closePreview()'));
  // Synthetic documentation case: report, copy text and text file.
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('.investigation-paragraph').first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.locator('[data-investigation-export]').click();
  await download;
  // Canvas work without accepting any report text.
  await page.evaluate(async () => { await window.createNewProject('documentationReport'); window.eval('finishCaseOnboarding()'); window.eval('addDocCard({ x: 0, y: 0 })'); });
  await expect(page.locator('#printButton')).toBeHidden();
  await expect(page.locator('#reportCanvas')).toBeHidden();
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
  expect(await page.evaluate(() => window.qaViolations)).toEqual([]);
});

test('the policy blocks fetch, scripts, styles, fonts, images and frames from other hosts', async ({ page }) => {
  const external = await guard(page);
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const results = await page.evaluate(async () => {
    const target = 'https://example.org/qa';
    const outcome = {};
    outcome.fetch = await fetch(target).then(() => 'loaded', () => 'blocked');
    outcome.beacon = (() => { try { return navigator.sendBeacon(target, 'x') ? 'queued' : 'blocked'; } catch { return 'blocked'; } })();
    const load = (element, attribute) => new Promise(resolve => {
      element.addEventListener('load', () => resolve('loaded')); element.addEventListener('error', () => resolve('blocked'));
      element[attribute] = target; document.head.append(element); setTimeout(() => resolve('blocked'), 1500);
    });
    outcome.script = await load(document.createElement('script'), 'src');
    const link = document.createElement('link'); link.rel = 'stylesheet';
    outcome.style = await load(link, 'href');
    outcome.image = await load(new Image(), 'src');
    const font = new FontFace('QaExternal', `url(${target}.woff2)`);
    outcome.font = await font.load().then(() => 'loaded', () => 'blocked');
    const frame = document.createElement('iframe'); frame.src = target; document.body.append(frame);
    await new Promise(resolve => setTimeout(resolve, 800));
    outcome.frame = 'checked';
    return outcome;
  });
  expect(results).toMatchObject({ fetch: 'blocked', script: 'blocked', style: 'blocked', image: 'blocked', font: 'blocked' });
  // Nothing got as far as a request.
  expect(external).toEqual([]);
  const directives = (await page.evaluate(() => window.qaViolations)).map(entry => entry.split(' ')[0]);
  for (const directive of ['connect-src', 'script-src-elem', 'style-src-elem', 'img-src', 'font-src', 'frame-src']) {
    expect(directives.some(item => item === directive || item === directive.replace('-elem', ''))).toBe(true);
  }
});

// Saved web pages ("SingleFile") carry their images, styles and fonts as
// data: URIs. They stay fully viewable; only attempts to reach the web fail.
test('a SingleFile HTML page shows its embedded content without any request', async ({ page }) => {
  const external = await guard(page);
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMBAEAzIPlWwAAAABJRU5ErkJggg==';
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Gesicherte Seite</title>
    <style>body { color: rgb(10, 20, 30); } .banner { background-image: url(data:image/png;base64,${png}); width: 40px; height: 40px; }</style>
    <link rel="stylesheet" href="https://example.org/extern.css"></head>
    <body><h1>Profil synthetisch.alt</h1><img id="embedded" src="data:image/png;base64,${png}" width="20" height="20">
    <img id="remote" src="https://example.org/tracking.gif"><div class="banner"></div><script>fetch('https://example.org/x')</script></body></html>`;
  const ids = await page.evaluate(async html => {
    await window.createNewProject('documentationReport'); window.eval('finishCaseOnboarding()');
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File([html], 'Profil_SingleFile.html', { type: 'text/html' })], rect.left + 300, rect.top + 200);
    const module = window.eval('project.modules[0]');
    return { module: module.id, file: [...module.images, ...module.attachments][0].id };
  }, html);
  await page.evaluate(ids => window.eval('openAttachmentPreview')(ids.module, ids.file), ids);
  const frame = page.frameLocator('#mediaPreviewContent iframe');
  await expect(frame.locator('h1')).toHaveText('Profil synthetisch.alt');
  await expect.poll(() => frame.locator('#embedded').evaluate(image => image.complete && image.naturalWidth)).toBe(4);
  expect(await frame.locator('body').evaluate(body => getComputedStyle(body).color)).toBe('rgb(10, 20, 30)');
  expect(await frame.locator('.banner').evaluate(element => getComputedStyle(element).backgroundImage)).toContain('data:image/png');
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
});
