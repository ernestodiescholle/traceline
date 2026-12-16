// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachCanvasViewport(global) {
  "use strict";

  function clampZoom(value, minimum = .05, maximum = 2.5) {
    return Math.max(minimum, Math.min(maximum, Number(value) || 1));
  }

  function pointInViewport({ clientX, clientY, rectLeft, rectTop, clientLeft = 0, clientTop = 0, clientWidth, clientHeight, fallbackX = clientWidth / 2, fallbackY = clientHeight / 2 }) {
    const candidateX = Number.isFinite(clientX) ? clientX - rectLeft - clientLeft : NaN;
    const candidateY = Number.isFinite(clientY) ? clientY - rectTop - clientTop : NaN;
    return {
      x: Number.isFinite(candidateX) && candidateX >= 0 && candidateX <= clientWidth ? candidateX : fallbackX,
      y: Number.isFinite(candidateY) && candidateY >= 0 && candidateY <= clientHeight ? candidateY : fallbackY,
    };
  }

  function zoomAtPoint({ scrollLeft, scrollTop, zoom, nextZoom, pointX, pointY, minimum = .05, maximum = 2.5 }) {
    const currentZoom = clampZoom(zoom, minimum, maximum);
    const clampedZoom = clampZoom(nextZoom, minimum, maximum);
    const surfaceX = (scrollLeft + pointX) / currentZoom;
    const surfaceY = (scrollTop + pointY) / currentZoom;
    return {
      zoom: clampedZoom,
      scrollLeft: surfaceX * clampedZoom - pointX,
      scrollTop: surfaceY * clampedZoom - pointY,
      surfaceX,
      surfaceY,
    };
  }

  function captureView({ scrollLeft, scrollTop, clientWidth, clientHeight, zoom }) {
    const normalizedZoom = clampZoom(zoom);
    return {
      zoom: normalizedZoom,
      centerX: (scrollLeft + clientWidth / 2) / normalizedZoom,
      centerY: (scrollTop + clientHeight / 2) / normalizedZoom,
    };
  }

  function restoreView({ centerX, centerY, zoom, clientWidth, clientHeight }) {
    const normalizedZoom = clampZoom(zoom);
    return {
      zoom: normalizedZoom,
      scrollLeft: centerX * normalizedZoom - clientWidth / 2,
      scrollTop: centerY * normalizedZoom - clientHeight / 2,
    };
  }

  function scaledExtent({ width, height, zoom }) {
    const normalizedZoom = clampZoom(zoom);
    return { width: width * normalizedZoom, height: height * normalizedZoom };
  }

  function scaleMode(platform = "") {
    return /\b(?:win32|win64|windows)\b/iu.test(String(platform)) ? "layout" : "transform";
  }

  // Rebase the bounded browser scrollbar, not the document's logical coordinates.
  function rebaseAxis({ scroll, offset, extent, viewport }) {
    const maximum = Math.max(0, extent - viewport);
    const guard = Math.min(400, maximum / 4);
    if (scroll >= guard && scroll <= maximum - guard) return { scroll, offset };
    const centered = maximum / 2;
    return { scroll: centered, offset: offset + centered - scroll };
  }

  global.CanvasViewport = Object.freeze({ captureView, clampZoom, pointInViewport, restoreView, scaleMode, scaledExtent, zoomAtPoint, rebaseAxis });
})(globalThis);
