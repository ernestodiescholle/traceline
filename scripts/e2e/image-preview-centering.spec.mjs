// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

for (const mode of ['osint', 'documentationReport']) {
  test(`${mode} – Bildzoom bleibt zentriert und lässt große Bilder verschieben`, async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    await page.evaluate(async mode => {
      const drawing = document.createElement('canvas');
      drawing.width = 450;
      drawing.height = 800;
      const ctx = drawing.getContext('2d');
      ctx.fillStyle = '#497d95';
      ctx.fillRect(0, 0, 450, 800);
      ctx.fillStyle = '#f3ba3a';
      ctx.fillRect(120, 200, 210, 100);
      project = normalizeProject({ id: 'qa-pictures', version: 6, mode,
        modules: [{ id: 'qa-card', type: mode === 'osint' ? 'person' : 'docCard', values: { title: 'QA', name: 'QA' },
          images: [{ id: 'qa-image', name: 'QA Hochformat.png', type: 'image/png', dataUrl: drawing.toDataURL() }] }] });
      await openAttachmentPreview('qa-card', 'qa-image');
    }, mode);
    const image = page.locator('.media-image-preview img');
    const content = page.locator('.media-preview-content');
    const geometry = () => image.evaluate(img => {
      const i = img.getBoundingClientRect(), p = document.querySelector('.media-preview-content');
      const v = p.getBoundingClientRect();
      return { x: i.x, y: i.y, width: i.width, height: i.height, centerX: i.x + i.width / 2,
        viewportX: v.x + p.clientWidth / 2, viewportY: v.y + p.clientHeight / 2, scrollX: p.scrollLeft, scrollY: p.scrollTop };
    });
    await expect(image).toBeVisible();
    const before = await geometry();
    await image.click();
    await expect.poll(async () => Math.abs((await geometry()).centerX - before.viewportX)).toBeLessThan(3);
    expect((await geometry()).width).toBeGreaterThan(before.width);

    const anchor = await geometry();
    const x = anchor.viewportX - 40, y = anchor.viewportY - 30;
    await image.dispatchEvent('wheel', { deltaY: -350, clientX: x, clientY: y });
    await expect.poll(async () => (await geometry()).width).toBeGreaterThan(anchor.width * 2);
    const enlarged = await geometry();
    expect(Math.abs(enlarged.x + (x - anchor.x) / anchor.width * enlarged.width - x)).toBeLessThan(4);
    expect(Math.abs(enlarged.y + (y - anchor.y) / anchor.height * enlarged.height - y)).toBeLessThan(4);
    await page.mouse.move(anchor.viewportX, anchor.viewportY);
    await page.mouse.down();
    await page.mouse.move(anchor.viewportX - 70, anchor.viewportY - 60, { steps: 4 });
    await page.mouse.up();
    expect(await content.evaluate(node => node.scrollLeft)).toBeGreaterThan(enlarged.scrollX);
    expect(await content.evaluate(node => node.scrollTop)).toBeGreaterThan(enlarged.scrollY);
  });
}
