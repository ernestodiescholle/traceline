// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.

// Excel-like selection: drag a range, optionally highlight cells, see what
// lands in the report as chips. Typing ranges stays available for experts.
function spreadsheetEvidenceControls() {
  return `<div data-evidence-table hidden>
    <label class="field">Tabellenblatt<select data-evidence-table-sheet></select></label>
    <div class="sheet-select-mode" role="radiogroup" aria-label="Auswahl in der Tabelle" data-evidence-table-modes>
      <label><input type="radio" name="sheetSelectMode" value="range" checked> Bereich aufziehen</label>
      <label><input type="radio" name="sheetSelectMode" value="mark"> Zellen gelb hervorheben</label>
    </div>
    <p class="hint sheet-select-help" data-evidence-table-help></p>
    <div class="sheet-select-chips" data-evidence-table-chips aria-live="polite"></div>
    <p class="hint sheet-select-summary" data-evidence-table-summary></p>
    <details class="investigation-evidence-options">
      <summary>Bereich eintippen</summary>
      <form class="investigation-evidence-controls" data-evidence-table-typed>
        <label>Zellbereiche <input data-evidence-table-range placeholder="B4:F12, H4:H12" maxlength="1800"></label>
        <label>Hervorgehobene Zellen <input data-evidence-table-marks placeholder="B4, D5:D7" maxlength="20000"></label>
        <button type="submit" class="button secondary small">Eingabe übernehmen</button>
      </form>
    </details>
    <form class="investigation-evidence-controls" data-evidence-table-form>
      <button type="button" class="button secondary small" data-evidence-table-reset>Zurücksetzen</button>
      <button type="submit" class="button primary small">Zum Absatz hinzufügen</button>
    </form>
  </div>`;
}

function spreadsheetEvidencePreview() {
  return `<div class="investigation-evidence-pane" data-evidence-table-visual hidden>
    <div class="attachment-zoom" data-evidence-table-zoom role="group" aria-label="Tabellenzoom">${attachmentZoomButtons()}</div>
    <div class="investigation-evidence-viewport spreadsheet-evidence-viewport" data-evidence-table-grid role="region" aria-label="Tabellenvorschau" tabindex="0"></div>
    <div class="sheet-load-more" data-evidence-table-more hidden>
      <button type="button" class="button secondary small" data-evidence-table-more-rows>Weitere Zeilen laden</button>
      <button type="button" class="button secondary small" data-evidence-table-more-columns>Weitere Spalten laden</button>
    </div>
  </div>`;
}

async function readReportSpreadsheet(asset, caseId, sheet, range, expected = asset.sha256?.toLowerCase() || null) {
  if (!isDesktopApp) throw new Error("Tabellenanlagen sind nur in der Desktop-App verfügbar.");
  if (asset.storageRef?.kind !== "desktop-file") throw new Error("Die Originaltabelle ist nicht in der Vorgangsablage verfügbar.");
  const data = JSON.parse(await desktopInvoke("extract_case_sheet_range", {
    caseId, relativePath: asset.storageRef.path, fileName: asset.name, sheet, range, expectedSha256: expected,
  }));
  if (expected && data.sha256 !== expected) throw new Error("Die Originaldatei hat sich seit der Auswahl geändert.");
  return data;
}

function spreadsheetEvidenceTable(data, from, to, { print = false, marks = [] } = {}) {
  const address = (row, column) => `${InvestigationReport.spreadsheetColumn(column)}${row}`;
  const marked = new Set(marks);
  const columnHeaders = [];
  const rows = [];
  const cells = new Map(data.cells.map(cell => [address(cell.row, cell.column), cell]));
  const cellIndex = (row, column) => cells.get(address(row, column));
  const hidden = flag => flag ? '<span class="spreadsheet-hidden-axis">ausgebl.</span>' : "";
  for (let column = from.column; column <= to.column; column++) {
    columnHeaders.push(`<th scope="col"${print ? "" : ` data-sheet-column="${column}"`}>${InvestigationReport.spreadsheetColumn(column)}${hidden(data.hiddenColumns.includes(column))}</th>`);
  }
  for (let row = from.row; row <= to.row; row++) {
    const columns = [];
    for (let column = from.column; column <= to.column; column++) {
      const name = address(row, column);
      const cell = cellIndex(row, column);
      let text = cell?.text || "";
      let merged = "";
      let mergeClass = "";
      let isMarked = marked.has(name);
      let mergeLabel = "";
      if (cell?.merge) {
        const [top, left, bottom, right] = cell.merge;
        const startRow = Math.max(top, from.row), startCol = Math.max(left, from.column);
        const endCol = Math.min(right, to.column);
        const first = row === startRow && column === startCol;
        mergeLabel = `${address(top,left)}:${address(bottom,right)}`;
        if (print) {
          if (column !== startCol) continue;
          // Keep row anchors independent for pagination. Column spans stay
          // joined and the original rectangle is legible across page breaks.
          merged = ` colspan="${endCol - startCol + 1}"`;
          for (const mark of marked) {
            const point = InvestigationReport.spreadsheetAddress(mark);
            if (point.row === row && point.column >= startCol && point.column <= endCol) isMarked = true;
          }
        }
        if (first) text = cellIndex(top, left)?.text || text;
        mergeClass = first ? " spreadsheet-merge-start" : " spreadsheet-merge";
      }
      const title = mergeLabel ? `${name} · Verbundene Zellen ${mergeLabel}` : name;
      columns.push(`<td${merged} data-sheet-cell="${name}" title="${title}"
        class="${isMarked ? "spreadsheet-marked" : ""}${mergeClass}">${escapeHtml(text)}${print && mergeLabel && mergeClass.endsWith("-start") ? `<span class="spreadsheet-merge-label">${mergeLabel}</span>` : ""}</td>`);
    }
    rows.push(`<tr><th scope="row"${print ? "" : ` data-sheet-row="${row}"`}>${row}${hidden(data.hiddenRows.includes(row))}</th>${columns.join("")}</tr>`);
  }
  return `<table class="spreadsheet-evidence-table"><thead><tr><th scope="col">Zeile</th>${columnHeaders.join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

async function reportSpreadsheetFigures(entries, caseId) {
  const sections = [];
  for (const item of entries) {
    try {
      const data = await readReportSpreadsheet(item.asset, caseId, item.sheet, item.range, item.sha256);
      const { from, to } = InvestigationReport.spreadsheetRange(item.range);
      // A range that cuts into merged cells still prints the merged value:
      // the value lives in the top-left cell, which may lie outside the range.
      const anchors = new Map();
      for (const cell of data.cells) {
        if (!cell.merge) continue;
        const [top, left] = cell.merge;
        const inside = top >= from.row && top <= to.row && left >= from.column && left <= to.column;
        if (!inside) anchors.set(`${InvestigationReport.spreadsheetColumn(left)}${top}`, cell.merge);
      }
      for (const [address, merge] of anchors) {
        const anchor = await readReportSpreadsheet(item.asset, caseId, item.sheet, address, item.sha256);
        const value = anchor.cells.find(cell => cell.row === merge[0] && cell.column === merge[1]);
        if (value) data.cells.push({ ...value, merge });
      }
      const blocks = [];
      for (let column = from.column; column <= to.column; column += 8) {
        const end = Math.min(column + 7, to.column);
        blocks.push(spreadsheetEvidenceTable(data, { ...from, column }, { ...to, column: end },
          { print: true, marks: item.marks }));
      }
      sections.push(`<section class="investigation-export-spreadsheet"><h3>${escapeHtml(InvestigationReport.evidenceLine(item))}</h3>
        ${blocks.join("")}</section>`);
    } catch (error) {
      throw new Error(`Anlage „${item.asset.name || "Datei"}“ konnte nicht übernommen werden. ${errorText(error)}`);
    }
  }
  return sections.join("");
}

const SHEET_BLOCK = Object.freeze({ rows: 100, columns: 20 }); // 2.000 cells per request
const SHEET_VIEW_LIMIT = Object.freeze({ rows: 1000, columns: 60 });
const SHEET_RANGE_LIMIT = 2000;

function sheetBox(expression) {
  if (!/^[A-Z]{1,3}[1-9][0-9]{0,6}(?::[A-Z]{1,3}[1-9][0-9]{0,6})?$/u.test(String(expression))) return null;
  const [first, last = first] = String(expression).split(":");
  const from = InvestigationReport.spreadsheetAddress(first), to = InvestigationReport.spreadsheetAddress(last);
  if (!from || !to) return null;
  const box = { top: Math.min(from.row, to.row), left: Math.min(from.column, to.column), bottom: Math.max(from.row, to.row), right: Math.max(from.column, to.column) };
  return { ...box, cells: (box.bottom - box.top + 1) * (box.right - box.left + 1) };
}

function sheetBoxText({ top, left, bottom, right }) {
  const first = `${InvestigationReport.spreadsheetColumn(left)}${top}`, last = `${InvestigationReport.spreadsheetColumn(right)}${bottom}`;
  return first === last ? first : `${first}:${last}`;
}

const sheetBoxContains = (box, row, column) => row >= box.top && row <= box.bottom && column >= box.left && column <= box.right;

// Marked cells as few rectangles (A1, A2, B1, B2 → A1:B2) for chips and the typed field.
function compressSheetMarks(marks) {
  const points = [...marks].map(InvestigationReport.spreadsheetAddress).filter(Boolean)
    .sort((a, b) => a.row - b.row || a.column - b.column);
  const key = (row, column) => `${row}:${column}`;
  const open = new Set(points.map(point => key(point.row, point.column)));
  const boxes = [];
  for (const { row, column } of points) {
    if (!open.has(key(row, column))) continue;
    let right = column;
    while (open.has(key(row, right + 1))) right++;
    let bottom = row;
    while ([...Array(right - column + 1).keys()].every(offset => open.has(key(bottom + 1, column + offset)))) bottom++;
    for (let r = row; r <= bottom; r++) for (let c = column; c <= right; c++) open.delete(key(r, c));
    boxes.push({ top: row, left: column, bottom, right });
  }
  return boxes;
}

function expandSheetMarks(input) {
  const marks = new Set();
  for (const token of String(input).toUpperCase().split(",").map(item => item.trim().replace(/\s*:\s*/gu, ":")).filter(Boolean)) {
    const box = sheetBox(token);
    if (!box) throw new Error(`„${token}“ ist keine Zelle und kein Bereich.`);
    if (box.cells > SHEET_RANGE_LIMIT) throw new Error("Höchstens 2.000 hervorgehobene Zellen möglich.");
    for (let row = box.top; row <= box.bottom; row++) for (let column = box.left; column <= box.right; column++) {
      marks.add(`${InvestigationReport.spreadsheetColumn(column)}${row}`);
    }
    // Overlapping entries count once.
    if (marks.size > SHEET_RANGE_LIMIT) throw new Error("Höchstens 2.000 hervorgehobene Zellen möglich.");
  }
  return marks;
}

function bindSpreadsheetEvidence(get, say, save) {
  const panel = get("table"), visual = get("table-visual"), sheet = get("table-sheet");
  const rangeInput = get("table-range"), markInput = get("table-marks"), viewport = get("table-grid");
  const chips = get("table-chips"), summary = get("table-summary"), help = get("table-help"), more = get("table-more");
  const modes = [...get("table-modes").querySelectorAll("input")];
  let source = null, store = null, inFlight = 0, loading = false, drag = null;
  let ranges = [], marks = new Set();
  const resetZoom = bindAttachmentZoom(get("table-zoom"), scale =>
    zoomEvidenceViewport(viewport, viewport.querySelector("table"), scale));
  const mode = () => modes.find(input => input.checked)?.value || "range";
  const address = (row, column) => `${InvestigationReport.spreadsheetColumn(column)}${row}`;

  function usedExtent() {
    let rows = 1, columns = 1;
    for (const cell of store?.cells.values() || []) {
      if (!cell.text && !cell.merge) continue;
      rows = Math.max(rows, cell.merge ? cell.merge[2] : cell.row);
      columns = Math.max(columns, cell.merge ? cell.merge[3] : cell.column);
    }
    return { rows: Math.min(rows, store?.rows || 1), columns: Math.min(columns, store?.columns || 1) };
  }

  // A range that touches merged cells takes the whole merged block, so the
  // report shows the merged value instead of an empty cut.
  function growToMerges(box) {
    let grown = { ...box }, changed = true;
    for (let pass = 0; changed && pass < 20; pass++) {
      changed = false;
      for (const [top, left, bottom, right] of store?.merges?.values() || []) {
        const touches = top <= grown.bottom && bottom >= grown.top && left <= grown.right && right >= grown.left;
        const inside = top >= grown.top && bottom <= grown.bottom && left >= grown.left && right <= grown.right;
        if (touches && !inside) {
          grown = { top: Math.min(grown.top, top), left: Math.min(grown.left, left), bottom: Math.max(grown.bottom, bottom), right: Math.max(grown.right, right) };
          changed = true;
        }
      }
    }
    return { ...grown, cells: (grown.bottom - grown.top + 1) * (grown.right - grown.left + 1) };
  }

  // What will be added: the user's ranges, grown to cover highlighted cells
  // outside of them (one range: extended; several: one more range).
  function effective() {
    const merged = effectiveWithoutMerges();
    const boxes = merged.boxes.map(growToMerges);
    const mergeGrown = boxes.some((box, index) => box.cells !== merged.boxes[index].cells);
    return { boxes, extended: merged.extended, mergeGrown };
  }
  function effectiveWithoutMerges() {
    const boxes = ranges.map(sheetBox).filter(Boolean);
    const outside = [...marks].map(InvestigationReport.spreadsheetAddress).filter(point => point && !boxes.some(box => sheetBoxContains(box, point.row, point.column)));
    if (!outside.length) return { boxes, extended: false };
    const around = { top: Math.min(...outside.map(p => p.row)), left: Math.min(...outside.map(p => p.column)), bottom: Math.max(...outside.map(p => p.row)), right: Math.max(...outside.map(p => p.column)) };
    const grow = box => ({ top: Math.min(box.top, around.top), left: Math.min(box.left, around.left), bottom: Math.max(box.bottom, around.bottom), right: Math.max(box.right, around.right) });
    const result = boxes.length === 1 ? [grow(boxes[0])] : [...boxes, around];
    return { boxes: result.map(box => ({ ...box, cells: (box.bottom - box.top + 1) * (box.right - box.left + 1) })), extended: true };
  }

  function update() {
    const { boxes, extended, mergeGrown } = effective();
    for (const cell of viewport.querySelectorAll("[data-sheet-cell]")) {
      const point = InvestigationReport.spreadsheetAddress(cell.dataset.sheetCell);
      const inside = boxes.filter(box => sheetBoxContains(box, point.row, point.column));
      cell.classList.toggle("spreadsheet-selected", inside.length > 0);
      // Frame only the outer edge of each range, as in a spreadsheet program.
      cell.classList.toggle("sel-t", inside.some(box => point.row === box.top));
      cell.classList.toggle("sel-b", inside.some(box => point.row === box.bottom));
      cell.classList.toggle("sel-l", inside.some(box => point.column === box.left));
      cell.classList.toggle("sel-r", inside.some(box => point.column === box.right));
      cell.classList.toggle("spreadsheet-marked", marks.has(cell.dataset.sheetCell));
    }
    const rangeChips = ranges.map((range, index) => `<span class="sheet-chip"><span>${escapeHtml(range)}</span><button type="button" aria-label="Bereich ${escapeHtml(range)} entfernen" data-sheet-remove-range="${index}">×</button></span>`).join("");
    const markBoxes = compressSheetMarks(marks);
    const markChips = markBoxes.map((box, index) => `<span class="sheet-chip is-marked"><span>${escapeHtml(sheetBoxText(box))}</span><button type="button" aria-label="Hervorhebung ${escapeHtml(sheetBoxText(box))} entfernen" data-sheet-remove-mark="${index}">×</button></span>`).join("");
    chips.innerHTML = `${ranges.length ? `<div><small>Bereiche</small>${rangeChips}</div>` : ""}${marks.size ? `<div><small>Hervorgehoben</small>${markChips}</div>` : ""}`;
    chips.querySelectorAll("[data-sheet-remove-range]").forEach(button => button.onclick = () => { ranges.splice(Number(button.dataset.sheetRemoveRange), 1); update(); });
    chips.querySelectorAll("[data-sheet-remove-mark]").forEach(button => button.onclick = () => {
      const box = markBoxes[Number(button.dataset.sheetRemoveMark)];
      for (const mark of [...marks]) { const p = InvestigationReport.spreadsheetAddress(mark); if (sheetBoxContains(box, p.row, p.column)) marks.delete(mark); }
      update();
    });
    const tooLarge = boxes.filter(box => box.cells > SHEET_RANGE_LIMIT);
    const lines = [];
    if (!boxes.length) lines.push(mode() === "range" ? "Noch kein Bereich gewählt." : "Noch keine Zelle hervorgehoben.");
    else lines.push(`Im Bericht: ${boxes.map(box => `${sheetBoxText(box)} (${box.cells.toLocaleString("de-DE")} ${box.cells === 1 ? "Zelle" : "Zellen"})`).join(", ")}${marks.size ? ` · ${marks.size.toLocaleString("de-DE")} hervorgehoben` : ""}.`);
    if (extended) lines.push(ranges.length ? "Der Bereich wird um die hervorgehobenen Zellen erweitert." : "Der Bereich ergibt sich aus den hervorgehobenen Zellen.");
    if (mergeGrown) lines.push("Verbundene Zellen werden vollständig übernommen.");
    if (tooLarge.length) lines.push(`Zu groß: ${tooLarge.map(sheetBoxText).join(", ")} – pro Bereich sind höchstens 2.000 Zellen möglich.`);
    summary.textContent = lines.join(" ");
    summary.classList.toggle("is-error", tooLarge.length > 0);
    rangeInput.value = ranges.join(", ");
    markInput.value = markBoxes.map(sheetBoxText).join(", ");
    help.textContent = mode() === "range"
      ? "Mit gedrückter Maus über die Zellen ziehen. Mit ⇧ ziehst du einen weiteren Bereich auf. Ein Klick auf einen Spalten- oder Zeilenkopf wählt die ganze Spalte bzw. Zeile."
      : "Zellen anklicken oder darüberziehen, um sie gelb hervorzuheben; nochmals anklicken entfernt die Hervorhebung. Ohne Bereich nimmt TraceLine das kleinste Rechteck um die hervorgehobenen Zellen.";
  }

  function render() {
    const scroll = { left: viewport.scrollLeft, top: viewport.scrollTop };
    const data = { cells: [...store.cells.values()], hiddenRows: [...store.hiddenRows], hiddenColumns: [...store.hiddenColumns] };
    viewport.innerHTML = spreadsheetEvidenceTable(data, { row: 1, column: 1 }, { row: store.rows, column: store.columns });
    viewport.scrollTo(scroll.left, scroll.top);
    more.hidden = false;
    get("table-more-rows").disabled = store.rows >= SHEET_VIEW_LIMIT.rows;
    get("table-more-columns").disabled = store.columns >= SHEET_VIEW_LIMIT.columns;
    update();
  }

  async function loadBlocks(top, left, bottom, right) {
    const token = inFlight;
    const rowsPerRequest = Math.max(1, Math.floor(SHEET_RANGE_LIMIT / (right - left + 1)));
    let found = false;
    for (let row = top; row <= bottom; row += rowsPerRequest) {
      for (let column = left; column <= right; column += SHEET_BLOCK.columns) {
        const box = { top: row, left: column, bottom: Math.min(bottom, row + rowsPerRequest - 1), right: Math.min(right, column + SHEET_BLOCK.columns - 1) };
        const response = await readReportSpreadsheet(source.asset, source.caseId, store?.sheet ?? null, sheetBoxText(box), source.sha256);
        if (token !== inFlight) return null;
        source.sha256 = response.sha256;
        if (!store) store = { sheet: response.sheet, sheets: response.sheets, cells: new Map(), hiddenRows: new Set(), hiddenColumns: new Set(), rows: 0, columns: 0 };
        store.merges ||= new Map();
        // The desktop reports where the data of the whole sheet ends.
        if (Number.isInteger(response.usedRows)) store.dataRows = response.usedRows;
        if (Number.isInteger(response.usedColumns)) store.dataColumns = response.usedColumns;
        for (const cell of response.cells) {
          store.cells.set(address(cell.row, cell.column), cell);
          if (cell.text || cell.merge) found = true;
          if (cell.merge) store.merges.set(cell.merge.join(":"), cell.merge);
        }
        response.hiddenRows.forEach(value => store.hiddenRows.add(value));
        response.hiddenColumns.forEach(value => store.hiddenColumns.add(value));
      }
    }
    store.rows = Math.max(store.rows, bottom);
    store.columns = Math.max(store.columns, right);
    return found;
  }

  async function open(name) {
    const token = ++inFlight;
    store = null;
    loading = true;
    say("Tabelle wird geladen …");
    viewport.setAttribute("aria-busy", "true");
    try {
      if (name) store = { sheet: name, sheets: [...sheet.options].map(option => option.value), cells: new Map(), merges: new Map(), hiddenRows: new Set(), hiddenColumns: new Set(), rows: 0, columns: 0 };
      await loadBlocks(1, 1, SHEET_BLOCK.rows, SHEET_BLOCK.columns);
      if (token !== inFlight) return;
      sheet.replaceChildren(...store.sheets.map(item => new Option(item, item, false, item === store.sheet)));
      viewport.scrollTo(0, 0);
      render();
      say("");
    } catch (error) {
      if (token === inFlight) say(errorText(error));
    } finally {
      if (token === inFlight) { loading = false; viewport.removeAttribute("aria-busy"); }
    }
  }

  // Loads the next block; returns whether it contained any value.
  async function extend(direction) {
    if (!store || loading) return false;
    const token = inFlight;
    loading = true;
    let found = false;
    try {
      if (direction === "rows" && store.rows < SHEET_VIEW_LIMIT.rows) {
        const top = store.rows + 1;
        found = await loadBlocks(top, 1, Math.min(SHEET_VIEW_LIMIT.rows, top + SHEET_BLOCK.rows - 1), store.columns);
      } else if (direction === "columns" && store.columns < SHEET_VIEW_LIMIT.columns) {
        const left = store.columns + 1;
        found = await loadBlocks(1, left, store.rows, Math.min(SHEET_VIEW_LIMIT.columns, left + SHEET_BLOCK.columns - 1));
      } else return false;
      if (token === inFlight) render();
    } catch (error) {
      if (token === inFlight) say(errorText(error));
      found = false;
    } finally {
      if (token === inFlight) loading = false;
    }
    return Boolean(found);
  }

  // A whole column or row reaches the end of the data, not only what is loaded.
  async function loadToDataEnd(direction) {
    const axis = direction === "rows" ? "rows" : "columns";
    for (let step = 0; step < 20 && store && usedExtent()[axis] === store[axis] && store[axis] < SHEET_VIEW_LIMIT[axis]; step++) {
      if (!await extend(direction)) break;
    }
  }

  async function select(asset, caseId) {
    stop();
    if (!isDesktopApp) { say("Tabellenanlagen sind nur in der Desktop-App verfügbar."); return; }
    source = { asset, caseId, sha256: asset.sha256?.toLowerCase() || null };
    panel.hidden = visual.hidden = false;
    await open(null);
  }

  function clearSelection() { ranges = []; marks = new Set(); drag = null; }

  function stop() {
    inFlight++;
    source = store = drag = null;
    loading = false;
    clearSelection();
    panel.hidden = visual.hidden = more.hidden = true;
    sheet.replaceChildren();
    rangeInput.value = markInput.value = "";
    summary.textContent = chips.textContent = "";
    viewport.removeAttribute("aria-busy");
    viewport.replaceChildren();
    resetZoom();
  }

  sheet.onchange = () => { clearSelection(); void open(sheet.value); };
  modes.forEach(input => input.onchange = update);
  get("table-reset").onclick = () => {
    clearSelection();
    viewport.scrollTo(0, 0);
    update();
    say("Auswahl zurückgesetzt.");
  };
  get("table-more-rows").onclick = () => void extend("rows");
  get("table-more-columns").onclick = () => void extend("columns");
  viewport.addEventListener("scroll", () => {
    if (viewport.scrollTop + viewport.clientHeight > viewport.scrollHeight - 160) void extend("rows");
  }, { passive: true });

  get("table-typed").onsubmit = event => {
    event.preventDefault();
    try {
      const typed = rangeInput.value.trim() ? InvestigationReport.spreadsheetSelections(rangeInput.value) : [];
      const typedMarks = expandSheetMarks(markInput.value);
      ranges = typed;
      marks = typedMarks;
      update();
      say("");
    } catch (error) { say(errorText(error)); }
  };

  get("table-form").onsubmit = async event => {
    event.preventDefault();
    if (!source || !store || loading) return;
    const form = event.currentTarget, token = ++inFlight;
    const submit = form.querySelector("[type='submit']");
    const original = source, name = store.sheet;
    submit.disabled = true;
    try {
      const { boxes } = effective();
      if (!boxes.length) throw new Error("Bitte zuerst einen Bereich aufziehen oder Zellen hervorheben.");
      const tooLarge = boxes.find(box => box.cells > SHEET_RANGE_LIMIT);
      if (tooLarge) throw new Error(`Der Bereich ${sheetBoxText(tooLarge)} hat ${tooLarge.cells.toLocaleString("de-DE")} Zellen. Pro Bereich sind höchstens 2.000 Zellen möglich – bitte kleiner wählen oder aufteilen.`);
      const selectionsText = InvestigationReport.spreadsheetSelections(boxes.map(sheetBoxText).join(", "));
      const allMarks = [...marks];
      const selections = [];
      for (const range of selectionsText) {
        await readReportSpreadsheet(original.asset, original.caseId, name, range, original.sha256);
        if (token !== inFlight) return;
        const region = InvestigationReport.spreadsheetRange(range);
        const selectedMarks = allMarks.filter(mark => InvestigationReport.spreadsheetContains(region, mark));
        selections.push({ page: null, sheet: name, range, ...(selectedMarks.length && { marks: selectedMarks }) });
      }
      save(original.sha256, selections);
      clearSelection();
      update();
    } catch (error) { if (token === inFlight) say(errorText(error)); }
    finally { submit.disabled = false; }
  };

  function boxFrom(start, cell) {
    const point = InvestigationReport.spreadsheetAddress(cell.dataset.sheetCell);
    return { top: Math.min(start.row, point.row), left: Math.min(start.column, point.column), bottom: Math.max(start.row, point.row), right: Math.max(start.column, point.column) };
  }
  function applyDrag(cell) {
    const box = boxFrom(drag.start, cell);
    if (drag.kind === "range") {
      ranges = [...drag.baseRanges, sheetBoxText(box)];
    } else {
      marks = new Set(drag.baseMarks);
      for (let row = box.top; row <= box.bottom; row++) for (let column = box.left; column <= box.right; column++) {
        const name = address(row, column);
        if (drag.add) marks.add(name); else marks.delete(name);
      }
    }
    update();
  }
  viewport.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || !store) return;
    const header = event.target.closest("[data-sheet-column], [data-sheet-row]");
    if (header && mode() === "range") {
      event.preventDefault();
      const column = Number(header.dataset.sheetColumn) || 0, row = Number(header.dataset.sheetRow) || 0, append = event.shiftKey;
      void (async () => {
        // The desktop knows the end of the data; the browser preview only
        // knows what it has loaded so far.
        if (!(column ? store.dataRows : store.dataColumns)) await loadToDataEnd(column ? "rows" : "columns");
        if (!store) return;
        const loaded = usedExtent();
        const used = { rows: Math.max(1, store.dataRows || loaded.rows), columns: Math.max(1, store.dataColumns || loaded.columns) };
        const box = column ? { top: 1, left: column, bottom: used.rows, right: column } : { top: row, left: 1, bottom: row, right: used.columns };
        ranges = append ? [...ranges, sheetBoxText(box)] : [sheetBoxText(box)];
        update();
      })();
      return;
    }
    const cell = event.target.closest("[data-sheet-cell]");
    if (!cell) return;
    event.preventDefault();
    const start = InvestigationReport.spreadsheetAddress(cell.dataset.sheetCell);
    drag = mode() === "range"
      ? { kind: "range", start, pointer: event.pointerId, baseRanges: event.shiftKey ? [...ranges] : [] }
      : { kind: "mark", start, pointer: event.pointerId, baseMarks: new Set(marks), add: !marks.has(cell.dataset.sheetCell) };
    viewport.setPointerCapture(event.pointerId);
    applyDrag(cell);
  };
  viewport.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return;
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-sheet-cell]");
    if (cell && viewport.contains(cell)) applyDrag(cell);
  };
  viewport.onpointerup = viewport.onlostpointercapture = viewport.onpointercancel = () => { drag = null; };
  return { select, stop };
}
