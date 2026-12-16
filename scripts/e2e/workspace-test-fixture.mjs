// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test as base, expect } from '@playwright/test';

// The older feature tests begin after the operator has selected the legacy
// area. Tests of the startup picker use Playwright's unmodified fixture.
const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
      const key = 'traceline.workspace-session.v1';
      if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, '{"id":"","operatorId":""}');
    });
    await use(context);
  },
});

export { test, expect };
