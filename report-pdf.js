// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachReportPdf(root) {
  // Encode the shared, escaped report DOM as text/vectors. No second fact builder
  // and no whole-page rasterization; only evidence images use canvas encoding.
  let fontBytes;
  async function fonts() {
    if (!fontBytes) fontBytes = Promise.all(['Regular', 'Bold'].map(async style => {
      const response = await fetch(`vendor/LiberationSans-${style}.ttf`, { redirect: 'error' });
      if (!response.ok) throw new Error('Lokale PDF-Schrift fehlt');
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(binary);
    })).catch(error => { fontBytes = null; throw error; });
    return fontBytes;
  }
  async function preloadImages(container) {
    await Promise.all([...container.querySelectorAll('img')].map(image => new Promise((resolve, reject) => {
      let done = false;
      const finish = error => {
        if (done) return;
        done = true; clearTimeout(timer);
        image.removeEventListener('load', loaded); image.removeEventListener('error', failed);
        error ? reject(error) : resolve();
      };
      const failed = () => finish(new Error(`Bild nicht lesbar: ${image.alt || 'Beleg'}`));
      const loaded = async () => {
        if (!image.naturalWidth || !image.naturalHeight) return failed();
        try { if (image.decode) await image.decode(); finish(); } catch { failed(); }
      };
      const timer = setTimeout(() => finish(new Error(`Zeitüberschreitung beim Bildladen: ${image.alt || 'Beleg'}`)), 20000);
      image.addEventListener('load', loaded); image.addEventListener('error', failed);
      if (image.complete) loaded();
    })));
  }
  // Reserve room on A4 for captions. Constrain width to preserve the original aspect ratio.
  function limitImageHeight(img) {
    if (img.style.width && img.naturalHeight) img.style.maxWidth = 'min(100%, ' + (190 * img.naturalWidth / img.naturalHeight) + 'mm)';
  }
  const MM_PER_PX = 25.4 / 96;
  const number = value => Number.parseFloat(value) || 0;
  const rgb = value => {
    const parts = String(value).match(/[\d.]+/g)?.map(Number);
    return parts?.length >= 3 && (parts.length < 4 || parts[3] > 0) ? parts.slice(0, 3) : null;
  };

  // The browser lays out the very same report as the preview. Only pagination
  // and vector encoding happen here, not a second approximation of its design.
  async function create(source, layout) {
    if (!root.jspdf?.jsPDF) throw new Error('PDF-Komponente fehlt');
    const stage = document.createElement('div');
    stage.className = 'report-vector-stage';
    stage.setAttribute('aria-hidden', 'true');
    const paper = document.createElement('article');
    paper.className = 'preview-paper';
    paper.innerHTML = source.innerHTML;
    paper.querySelectorAll('.pending-source,.image-tools,.scale-grip,.document-block-tools,.live-block-actions,.live-review,.live-section-action,.section-strip,.section-handle').forEach(tool => tool.remove());
    paper.querySelectorAll('.live-draft-shell').forEach(block => {
      if (!block.querySelector('[data-format-key]')?.textContent.trim()) block.remove();
    });
    const closing = paper.querySelector('.report-conclusion');
    if (closing && !closing.querySelector('p')?.textContent.trim()) closing.remove();
    paper.querySelectorAll('.document-insert-marker').forEach(marker => marker.remove());
    paper.querySelectorAll('.document-current').forEach(node => node.classList.remove('document-current'));
    paper.querySelectorAll('.pdf-section-lead').forEach(lead => lead.replaceWith(...lead.childNodes));
    stage.append(paper); document.body.append(stage);
    try {
      await preloadImages(paper);
      for (const img of paper.querySelectorAll('.evidence-figure img')) limitImageHeight(img);
      const fontData = await fonts();
      await Promise.all([400, 700].map(weight => document.fonts.load(weight + ' 14px "Report Sans"')));
      const pdf = new root.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
      ['normal', 'bold'].forEach((style, index) => {
        const name = 'LiberationSans-' + style + '.ttf';
        pdf.addFileToVFS(name, fontData[index]); pdf.addFont(name, 'Report', style);
      });
      const paperBox = paper.getBoundingClientRect(), paperStyle = getComputedStyle(paper);
      const left = number(paperStyle.paddingLeft), top = number(paperStyle.paddingTop);
      const bottom = number(paperStyle.paddingBottom);
      const pageHeight = 297 / MM_PER_PX - top - bottom;
      const origin = { x: paperBox.left, y: paperBox.top + top };
      const rect = box => ({ x: box.left - origin.x, y: box.top - origin.y, w: box.width, h: box.height });
      const items = [], keep = [], forced = [], tables = [];
      const protect = box => { if (box.h > 0 && box.h <= pageHeight) keep.push({ start: box.y, end: box.y + box.h }); };
      const metrics = document.createElement('canvas').getContext('2d');
      if (!metrics) throw new Error('PDF-Schrift konnte nicht vermessen werden');
      const RTL_OR_BIDI_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
      const glyphSupportCache = new Map();
      function needsRasterText(value, bold) {
        if (RTL_OR_BIDI_RE.test(value)) return true;
        pdf.setFont('Report', bold ? 'bold' : 'normal');
        const font = pdf.internal.getFont().metadata;
        for (const char of value) {
          if (/\s/u.test(char)) continue;
          const key = (bold ? '1' : '0') + char;
          let ok = glyphSupportCache.get(key);
          if (ok === undefined) {
            const cp = char.codePointAt(0);
            ok = cp <= 0xFFFF && Boolean(font.characterToGlyph(cp));
            glyphSupportCache.set(key, ok);
          }
          if (!ok) return true;
        }
        return false;
      }
      function textNode(node, style) {
        const size = number(style.fontSize), bold = Number(style.fontWeight) >= 600;
        metrics.font = (bold ? '700 ' : '400 ') + size + 'px "Report Sans"';
        const m = metrics.measureText('Hg');
        const range = document.createRange();
        const runs = [];
        let current = null;
        const lineTolerance = Math.max(1.5, size * 0.25);
        for (let offset = 0; offset < node.length;) {
          const char = String.fromCodePoint(node.textContent.codePointAt(offset));
          range.setStart(node, offset); range.setEnd(node, offset + char.length); offset += char.length;
          const box = rect(range.getBoundingClientRect());
          // Collapsed whitespace has no painted width; preserve combining marks / ZWJ inside open runs.
          if (box.w < .01 || box.h < .01) {
            if (current && !/\s/u.test(char)) current.endOffset = offset;
            continue;
          }
          const value = /\s/u.test(char) ? ' ' : char;
          if (current && Math.abs(current.y - box.y) < lineTolerance && box.x <= current.x + current.w + 2 && box.x + box.w >= current.x - 2) {
            const right = Math.max(current.x + current.w, box.x + box.w);
            current.x = Math.min(current.x, box.x);
            current.w = right - current.x;
            current.value += value;
            current.endOffset = offset;
          } else {
            const ascent = Number.isFinite(m.fontBoundingBoxAscent)
              ? m.fontBoundingBoxAscent : box.h * .81;
            current = { kind: 'text', ...box, value, size, bold,
              fontFamily: style.fontFamily, direction: style.direction || 'ltr',
              italic: style.fontStyle === 'italic', decoration: style.textDecorationLine || '', color: rgb(style.color) || [0, 0, 0], baseline: box.y + ascent, startOffset: offset - char.length, endOffset: offset };
            items.push(current); runs.push(current); protect(box);
          }
        }
        // WebKit rounds single-character rectangles differently from a whole
        // line. Use characters only to discover wraps, then measure each run.
        for (const run of runs) {
          run.value = node.textContent.slice(run.startOffset, run.endOffset).replace(/\s+/gu, ' ');
          range.setStart(node, run.startOffset); range.setEnd(node, run.endOffset);
          const rects = [...range.getClientRects()].map(rect).filter(r => r.w > 0.01 && r.h > 0.01);
          const box = rects.length ? {
            x: Math.min(...rects.map(r => r.x)),
            y: Math.min(...rects.map(r => r.y)),
            w: Math.max(...rects.map(r => r.x + r.w)) - Math.min(...rects.map(r => r.x)),
            h: Math.max(...rects.map(r => r.y + r.h)) - Math.min(...rects.map(r => r.y)),
          } : rect(range.getBoundingClientRect());
          run.baseline += box.y - run.y;
          Object.assign(run, box);
          delete run.startOffset; delete run.endOffset;
        }
        range.detach();
      }
      function visit(element) {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        const box = rect(element.getBoundingClientRect());
        if (element !== paper) {
          const color = rgb(style.backgroundColor);
          if (color && element.hasAttribute('data-report-mark')) {
            for (const line of element.getClientRects()) items.push({ kind:'fill', ...rect(line), color });
          } else if (color) items.push({ kind: 'fill', ...box, color });
          for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
            const thickness = number(style['border' + side + 'Width']);
            const color = rgb(style['border' + side + 'Color']);
            if (thickness && color && style['border' + side + 'Style'] !== 'none') {
              const b = { ...box };
              if (side === 'Top' || side === 'Bottom') { b.h = thickness; if (side === 'Bottom') b.y += box.h - thickness; }
              else { b.w = thickness; if (side === 'Right') b.x += box.w - thickness; }
              items.push({ kind: 'fill', ...b, color });
            }
          }
        }
        if (element.matches('.evidence-appendix,.document-page-break')) forced.push(box.y);
        if (element.matches('.report-page-header,.report-meta,.facts,.report-intro,.confidence-score,.signature-block,.figure-row,.evidence-figure,.investigation-export-paragraph,tr,li')) protect(box);
        if (element.matches('p')) {
          if (box.h <= pageHeight / 3) protect(box);
          else {
            // Line boxes remain protected. Allow long paragraphs to flow
            // across pages while keeping their first and last lines together.
            protect({ y:box.y, h:36 });
            protect({ y:box.y + box.h - 36, h:36 });
          }
        }
        // A short finding and its source should move to the next page together.
        // Leave long sections and illustrated reports to the paragraph rules.
        if (element.matches('.module-report:not(.has-evidence)') && box.h <= pageHeight / 3 && element.querySelector('.source-line')) protect(box);
        if (element.tagName === 'TABLE') {
          const head = element.querySelector('thead');
          if (head) tables.push({ ...box, head: rect(head.getBoundingClientRect()) });
        }
        if (element.tagName === 'IMG') {
          // These report images use intrinsic sizing with max-width/height.
          const imageBox = { x: box.x + number(style.borderLeftWidth), y: box.y + number(style.borderTopWidth),
            w: box.w - number(style.borderLeftWidth) - number(style.borderRightWidth),
            h: box.h - number(style.borderTopWidth) - number(style.borderBottomWidth) };
          items.push({ kind: 'image', ...imageBox, image: element });
          protect(box); return;
        }
        const start = items.length;
        for (const child of element.childNodes) {
          if (child.nodeType === 3) textNode(child, style);
          else if (child.nodeType === 1) visit(child);
        }
        if (element.tagName === 'LI') {
          const first = items.slice(start).find(item => item.kind === 'text');
          if (first) items.push({ ...first, value: '•', x: box.x - 12, w: 6 });
        }
        if (element.matches('h1,h2,h3')) {
          // Keep a heading with at least two lines of the next content block.
          const following = element.parentElement.nextElementSibling;
          const next = element.nextElementSibling || (following?.matches('.module-report')
            ? following.querySelector('h3,p,figure') || following : following);
          const nextBox = next ? rect(next.getBoundingClientRect()) : box;
          if (!next?.closest('.document-page-break') || next.closest('.module-report') === element.closest('.module-report')) {
            protect({ y: box.y, h: Math.max(box.h, nextBox.y - box.y + Math.min(nextBox.h, 36)) });
          } else protect(box);
        }
      }
      visit(paper);
      // Keep short conclusions together; for long ones protect the final lines.
      const signature = paper.querySelector('.signature-block');
      // Without a conclusion, keep the signature with the last figure (and
      // its caption) or the last paragraph, never with the appendix.
      const lastSection = signature?.previousElementSibling;
      const conclusion = paper.querySelector('.report-conclusion')
        || lastSection?.querySelector('.module-report:last-child > .evidence-figure:last-child')
        || lastSection?.querySelector('.module-report:last-child')
        || lastSection?.lastElementChild;
      if (signature && conclusion) {
        const sign = rect(signature.getBoundingClientRect()), ending = rect(conclusion.getBoundingClientRect());
        const lines = items.filter(item => item.kind === 'text' && item.y >= ending.y && item.y < ending.y + ending.h);
        const start = sign.y + sign.h - ending.y <= pageHeight ? ending.y : (lines.at(-2)?.y ?? lines.at(-1)?.y ?? sign.y);
        protect({ y: start, h: sign.y + sign.h - start });
      }
      for (const item of items) if (item.kind === 'text') item.rasterText = needsRasterText(item.value, item.bold);
      // Text ink is slightly shorter than its CSS line box. Ending at the ink
      // would falsely cut a keep-group even on the final page and orphan its
      // last line/signature. Include protected layout extents as well.
      const endOfContent = Math.max(0, ...items.map(item => item.y + item.h), ...keep.map(group => group.end));
      const pages = [];
      let start = 0;
      while (start < endOfContent - .5) {
        const table = tables.find(table => start > table.head.y + table.head.h + .5 && start < table.y + table.h - .5);
        const headerSpace = table ? table.head.h + 3 : 0;
        let end = Math.min(endOfContent, start + pageHeight - headerSpace);
        const boundary = forced.find(y => y > start + .5 && y < end);
        if (boundary !== undefined) end = boundary;
        // Repeatedly move a break out of overlapping keep-groups and line boxes.
        for (let step = 0; step < keep.length + 1; step++) {
          const crossing = keep.filter(group => group.start < end - .1 && group.end > end + .1 && group.start > start + .5);
          if (!crossing.length) break;
          end = Math.min(...crossing.map(group => group.start));
        }
        if (end <= start + .5) throw new Error('PDF-Seitenumbruch konnte nicht sicher berechnet werden');
        // The next page starts at the break; no content is discarded or cropped.
        pages.push({ start, end, table, headerSpace });
        start = end;
        if (pages.length > 2000) throw new Error('Bericht ist für den PDF-Export zu umfangreich');
      }
      if (!pages.length) pages.push({ start: 0, end: 0, headerSpace: 0 });
      const imageCache = new Map();
      function imageData(image) {
        if (imageCache.has(image.src)) return imageCache.get(image.src);
        const scale = Math.min(1, 2800 / image.naturalWidth, 2800 / image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Bild konnte nicht für PDF vorbereitet werden');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const jpeg = /^data:image\/jpe?g[;,]/i.test(image.src) || /\.jpe?g$/i.test(image.src);
        const result = { data: canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', .94), format: jpeg ? 'JPEG' : 'PNG' };
        canvas.width = 0; canvas.height = 0;
        imageCache.set(image.src, result); return result;
      }
      const rasterTextCache = new Map();
      function rasterTextData(item) {
        const key = `${item.value}|${item.size}|${item.bold}|${item.italic}|${item.color.join(',')}|${item.direction}|${Math.round(item.w * 10)}|${Math.round(item.h * 10)}`;
        if (rasterTextCache.has(key)) return rasterTextCache.get(key);
        const scale = 4;
        const padX = Math.max(2, Math.ceil(item.size * 0.25));
        const padY = Math.max(2, Math.ceil(item.size * 0.35));
        const cssW = Math.max(1, item.w + padX * 2);
        const cssH = Math.max(1, item.h + padY * 2);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(cssW * scale));
        canvas.height = Math.max(1, Math.ceil(cssH * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Textabschnitt konnte nicht für PDF vorbereitet werden');
        ctx.scale(scale, scale);
        ctx.font = `${item.italic ? 'italic ' : ''}${item.bold ? '700 ' : '400 '}${item.size}px ${item.fontFamily || '"Report Sans", sans-serif'}`;
        ctx.fillStyle = `rgb(${item.color.join(',')})`;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        if ('direction' in ctx) ctx.direction = item.direction || 'ltr';
        const measured = ctx.measureText(item.value).width;
        const scaleX = measured > 0.5 && item.w > 0.5 ? Math.min(1.15, Math.max(0.75, item.w / measured)) : 1;
        const baselineY = (item.baseline - item.y) + padY;
        ctx.save();
        ctx.translate(padX, baselineY);
        if (Math.abs(scaleX - 1) > 0.01) ctx.scale(scaleX, 1);
        ctx.fillText(item.value, 0, 0);
        ctx.restore();
        const result = { data: canvas.toDataURL('image/png'), padX, padY, cssW, cssH };
        canvas.width = 0; canvas.height = 0;
        rasterTextCache.set(key, result);
        return result;
      }
      function paint(item, offset) {
        const x = item.x * MM_PER_PX, y = (item.y + offset) * MM_PER_PX;
        if (item.kind === 'text') {
          const baseline = (item.baseline + offset) * MM_PER_PX;
          if (item.rasterText) {
            const rendered = rasterTextData(item);
            pdf.addImage(
              rendered.data,
              'PNG',
              (item.x - rendered.padX) * MM_PER_PX,
              (item.y + offset - rendered.padY) * MM_PER_PX,
              rendered.cssW * MM_PER_PX,
              rendered.cssH * MM_PER_PX
            );
          } else {
            pdf.setFont('Report', item.bold ? 'bold' : 'normal'); pdf.setFontSize(item.size * .75); pdf.setTextColor(...item.color);
            const measuredWidth = pdf.getTextWidth(item.value);
            if (item.italic) {
              // Shear the embedded face about the measured baseline (PDF points).
              const origin = (pdf.internal.pageSize.getHeight() - baseline) * pdf.internal.scaleFactor;
              pdf.saveGraphicsState();
              pdf.setCurrentTransformationMatrix(new pdf.Matrix(1,0,.2,1,-.2 * origin,0));
            }
            pdf.text(item.value, x, baseline, { horizontalScale: measuredWidth ? item.w * MM_PER_PX / measuredWidth : 1 });
            if (item.italic) pdf.restoreGraphicsState();
          }
          if (item.decoration.includes('underline') || item.decoration.includes('line-through')) {
            pdf.setFillColor(...item.color);
            if (item.decoration.includes('underline')) pdf.rect(x,baseline + .4,item.w * MM_PER_PX,.2,'F');
            if (item.decoration.includes('line-through')) pdf.rect(x,baseline - .3 * item.size * MM_PER_PX,item.w * MM_PER_PX,.2,'F');
          }
        } else if (item.kind === 'fill') {
          pdf.setFillColor(...item.color); pdf.rect(x, y, item.w * MM_PER_PX, item.h * MM_PER_PX, 'F');
        } else {
          const image = imageData(item.image);
          pdf.addImage(image.data, image.format, x, y, item.w * MM_PER_PX, item.h * MM_PER_PX);
        }
      }
      pages.forEach((page, index) => {
        if (index) pdf.addPage();
        pdf.saveGraphicsState();
        pdf.rect(left * MM_PER_PX, top * MM_PER_PX, (paperBox.width - left - number(paperStyle.paddingRight)) * MM_PER_PX, pageHeight * MM_PER_PX, null);
        pdf.clip(); pdf.discardPath();
        if (page.table) {
          const head = page.table.head;
          for (const item of items) if (item.y >= head.y - .1 && item.y + item.h <= head.y + head.h + .1) paint(item, top - head.y);
        }
        for (const item of items) {
          if (item.y + item.h <= page.start + .1 || item.y >= page.end - .1) continue;
          if (item.kind === 'fill') {
            const y = Math.max(item.y, page.start), end = Math.min(item.y + item.h, page.end);
            paint({ ...item, y, h: end - y }, top + page.headerSpace - page.start);
          } else paint(item, top + page.headerSpace - page.start);
        }
        pdf.restoreGraphicsState();
        pdf.setFont('Report', 'normal'); pdf.setFontSize(8); pdf.setTextColor(90);
        pdf.text('Seite ' + (index + 1) + ' / ' + pages.length, 105, 287, { align: 'center', horizontalScale: 1 });
      });
      return pdf.output('blob');
    } finally {
      stage.remove();
    }
  }
  root.ReportPdf = Object.freeze({ preloadImages, limitImageHeight, create });
})(globalThis);
