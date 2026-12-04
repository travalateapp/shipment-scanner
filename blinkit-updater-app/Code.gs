/* ══════════════════════════════════════════════════════════
   BLINKIT DAILY INVENTORY UPDATER
   ------------------------------------------------------------
   Automates the daily manual routine:
     0. Uses whichever sheet is ACTIVE (the tab you have open) when
        you launch the upload dialog as "the dated sheet" - NOT the
        first tab in the workbook, since tab order and month order
        don't necessarily match. Click your dated sheet (e.g. "Aug
        2026") before opening the upload dialog.
     1. Finds the current source column by looking at row 4 of that
        sheet and taking the rightmost non-empty cell (that's
        wherever the live formula currently sits - e.g. AN today).
        Copies that column's formula (rows 4-1000) one column to
        the right (e.g. today AN -> AO; tomorrow, since AO will
        then be the rightmost filled cell in row 4, it becomes
        AO -> AP; and so on - it rolls forward automatically with
        no stored state to get out of sync).
     2. Freezes the source column back to static VALUES (its
        formula is removed once it has been copied forward - only
        the newly-copied column keeps a live formula).
     3. Clears columns C:AC on "Formula Sheet".
     4. Reads the uploaded daily Excel export and writes its
        values into "Formula Sheet" starting at C1 (values only,
        same effect as Ctrl+Shift+V paste-values).

   Before making any of the above changes, a snapshot of the exact
   cells about to be touched is saved to a hidden sheet, so
   "Undo Last Upload" can put everything back exactly as it was.
   Only the most recent upload can be undone (one level, not a
   history) - running Undo twice in a row does nothing the second
   time.

   SETUP (one-time):
     1. Open your spreadsheet -> Extensions -> Apps Script.
     2. Replace/create a file named Code.gs with this content.
     3. Create an HTML file named exactly "UploadDialog" and
        paste in UploadDialog.html's content (separate file).
     4. In the Apps Script editor left sidebar, click "Services"
        (+ icon) -> add "Drive API" (this is the Advanced Drive
        Service, needed to convert the uploaded .xlsx into a
        readable Google Sheet). Leave it as version selected by
        default and click Add.
     5. Save (Ctrl+S / disk icon), then reload your spreadsheet
        tab. A new menu "Blinkit Inventory" will appear.
     6. First time you use it, Google will ask you to authorize
        the script - approve it (it only touches this workbook
        and the one temp file it creates during each upload).

   NOTE: this relies on row 4 always having *some* value (even a
   0) in every column that's already been used, with no used
   column left blank in row 4 - since detection works by scanning
   row 4 from the right for the first non-empty cell.
   ══════════════════════════════════════════════════════════ */

var CONFIG = {
  FORMULA_SHEET_NAME: 'Formula Sheet',
  FORMULA_COPY_START_ROW: 3,           // row 3 = the first block's total row (it was left out when this was 4)
  OLD_START_ROW: 4,                     // only used to undo an upload made before this change
  // No end row here any more: each run uses the dated sheet's last filled row (getCopyEndRow).
  OLD_FIXED_END_ROW: 513,               // only used to undo an upload made before this change
  DETECT_ROW: 4,                        // row scanned to find the current source column
  PASTE_START_ROW: 1,                   // Formula Sheet row where pasted data begins (row 1 = C1)
  PASTE_START_COL: 3,                   // column C
  PASTE_MAX_COLS: 27,                   // C through AC inclusive = 27 columns
  UNDO_BACKUP_SHEET_NAME: '_InventoryUndoBackup',
  UNDO_META_PROPERTY_KEY: 'BLINKIT_UNDO_META'
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📦 Blinkit Inventory')
    .addItem("📤 Upload Today's Inventory", 'showUploadDialog')
    .addItem('↩️ Undo Last Upload', 'performUndo')
    .addToUi();
}

function showUploadDialog() {
  var html = HtmlService.createHtmlOutputFromFile('UploadDialog')
    .setWidth(440)
    .setHeight(340);
  SpreadsheetApp.getUi().showModalDialog(html, "Upload Today's Inventory (Blinkit)");
}

/** Scans CONFIG.DETECT_ROW on the given sheet from the right and returns the
 *  column letter of the rightmost non-empty cell - that's today's source column. */
function detectSourceColumn(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) {
    throw new Error('Row ' + CONFIG.DETECT_ROW + ' on "' + sheet.getName() + '" appears to be completely empty.');
  }
  var rowValues = sheet.getRange(CONFIG.DETECT_ROW, 1, 1, lastCol).getValues()[0];
  for (var i = rowValues.length - 1; i >= 0; i--) {
    if (rowValues[i] !== '' && rowValues[i] !== null) {
      return columnToLetter(i + 1);
    }
  }
  throw new Error('Could not find any data in row ' + CONFIG.DETECT_ROW + ' of "' + sheet.getName() + '" to determine the current column.');
}

/** A1-style column letters -> 1-based column index. */
function letterToColumn(letter) {
  var col = 0;
  for (var i = 0; i < letter.length; i++) {
    col = col * 26 + (letter.charCodeAt(i) - 64);
  }
  return col;
}

/** 1-based column index -> A1-style column letters. */
function columnToLetter(col) {
  var letter = '';
  while (col > 0) {
    var rem = (col - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    col = Math.floor((col - 1) / 26);
  }
  return letter;
}

/** Reads a range as a "restorable" 2D array: each cell is its formula text
 *  if it has one, otherwise its plain value. Writing this array back with
 *  setValues() correctly recreates formulas (strings starting with "=")
 *  and plain values alike in a single call. */
function buildRestoreArray(range) {
  var formulas = range.getFormulas();
  var values = range.getValues();
  var merged = [];
  for (var r = 0; r < formulas.length; r++) {
    var rowOut = [];
    for (var c = 0; c < formulas[r].length; c++) {
      rowOut.push(formulas[r][c] !== '' ? formulas[r][c] : values[r][c]);
    }
    merged.push(rowOut);
  }
  return merged;
}

/** Like buildRestoreArray, but for writing INTO the hidden backup sheet: each formula is
 *  stored as plain text (leading apostrophe), so the backup sheet never runs it or
 *  changes it. Read back with buildRestoreArray, the text "=..." comes out and is
 *  written to the dated sheet as a formula again. */
function buildBackupArray(range) {
  return buildRestoreArray(range).map(function (row) {
    return row.map(function (v) {
      return (typeof v === 'string' && v.charAt(0) === '=') ? "'" + v : v;
    });
  });
}

/** True if any cell of the array (from buildRestoreArray) is a formula. */
function hasFormula(arr) {
  return arr.some(function (row) {
    return row.some(function (v) { return typeof v === 'string' && v.charAt(0) === '='; });
  });
}

function getOrCreateBackupSheet(ss) {
  var sheet = ss.getSheetByName(CONFIG.UNDO_BACKUP_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.UNDO_BACKUP_SHEET_NAME);
  }
  try { sheet.hideSheet(); } catch (e) { /* ignore if it can't be hidden (e.g. only sheet) */ }
  return sheet;
}

function ensureSheetSize(sheet, minRows, minCols) {
  var curRows = sheet.getMaxRows();
  var curCols = sheet.getMaxColumns();
  if (curRows < minRows) sheet.insertRowsAfter(curRows, minRows - curRows);
  if (curCols < minCols) sheet.insertColumnsAfter(curCols, minCols - curCols);
}

/** Last row to copy / freeze / undo: the dated sheet's last filled row, so new SKU rows are
 *  picked up automatically without editing this script. */
function getCopyEndRow(sheet) {
  return Math.max(CONFIG.FORMULA_COPY_START_ROW, sheet.getLastRow());
}

/** Saves a pre-change snapshot of everything the upload is about to touch,
 *  so performUndo() can restore it later. Overwrites any previous backup -
 *  only the most recent upload is undoable. */
function saveUndoBackup(ss, meta, sourceRange, targetRange, formulaSheetRange) {
  var backupSheet = getOrCreateBackupSheet(ss);
  backupSheet.clearContents();

  var sourceRows = sourceRange.getNumRows();
  var formulaRows = formulaSheetRange.getNumRows();
  var formulaCols = formulaSheetRange.getNumColumns();
  ensureSheetSize(backupSheet, Math.max(sourceRows, formulaRows), 4 + formulaCols);

  backupSheet.getRange(1, 1, sourceRows, 1).setValues(buildBackupArray(sourceRange));
  backupSheet.getRange(1, 2, sourceRows, 1).setValues(buildBackupArray(targetRange));
  backupSheet.getRange(1, 4, formulaRows, formulaCols).setValues(buildBackupArray(formulaSheetRange));

  meta.formulaSheetRows = formulaRows;
  meta.formulaSheetCols = formulaCols;
  PropertiesService.getDocumentProperties().setProperty(CONFIG.UNDO_META_PROPERTY_KEY, JSON.stringify(meta));
}

/** Called from the "Undo Last Upload" menu item. Reverts the most recent
 *  upload's changes on the dated sheet and on Formula Sheet. */
function performUndo() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getDocumentProperties();
  var metaJson = props.getProperty(CONFIG.UNDO_META_PROPERTY_KEY);
  if (!metaJson) {
    ui.alert('Nothing to undo - no recent upload found (or it has already been undone).');
    return;
  }
  var meta = JSON.parse(metaJson);

  var resp = ui.alert(
    'Undo last upload?',
    'This will revert:\n' +
    '- "' + meta.mainSheetName + '": column ' + meta.targetCol + ' cleared back, column ' +
    meta.sourceCol + '\'s formula restored\n' +
    '- "' + CONFIG.FORMULA_SHEET_NAME + '" columns C:AC restored to what they were before that upload\n\n' +
    'Rows ' + (meta.startRow || CONFIG.OLD_START_ROW) + ' to ' + (meta.endRow || CONFIG.OLD_FIXED_END_ROW) + '\n' +
    'That upload ran at: ' + meta.timestamp,
    ui.ButtonSet.YES_NO
  );
  if (resp !== ui.Button.YES) return;

  // Never at the same time as an upload (or a second Undo).
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(5000)) {
    ui.alert('An upload or undo is still running. Wait a few seconds and try again.');
    return;
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var backupSheet = ss.getSheetByName(CONFIG.UNDO_BACKUP_SHEET_NAME);
    if (!backupSheet) {
      ui.alert('Backup data is missing - cannot undo.');
      return;
    }
    var mainSheet = ss.getSheetByName(meta.mainSheetName);
    if (!mainSheet) {
      ui.alert('Could not find sheet "' + meta.mainSheetName + '" anymore - cannot undo.');
      return;
    }

    // Same rows the upload touched (saved with it); older backups used the fixed 513.
    var endRow = meta.endRow || CONFIG.OLD_FIXED_END_ROW;
    var startRow = meta.startRow || CONFIG.OLD_START_ROW;
    var n = endRow - startRow + 1;
    var sourceRange = mainSheet.getRange(
      meta.sourceCol + startRow + ':' + meta.sourceCol + endRow
    );
    var targetRange = mainSheet.getRange(
      meta.targetCol + startRow + ':' + meta.targetCol + endRow
    );

    var sourceRestore = buildRestoreArray(backupSheet.getRange(1, 1, n, 1));
    sourceRange.setValues(sourceRestore);
    targetRange.setValues(buildRestoreArray(backupSheet.getRange(1, 2, n, 1)));

    if (meta.formulaSheetRows > 0 && meta.formulaSheetCols > 0) {
      var formulaSheet = ss.getSheetByName(CONFIG.FORMULA_SHEET_NAME);
      if (formulaSheet) {
        var destRange = formulaSheet.getRange(
          CONFIG.PASTE_START_ROW, CONFIG.PASTE_START_COL, meta.formulaSheetRows, meta.formulaSheetCols
        );
        var backupRange = backupSheet.getRange(1, 4, meta.formulaSheetRows, meta.formulaSheetCols);
        destRange.setValues(buildRestoreArray(backupRange));
      }
    }

    props.deleteProperty(CONFIG.UNDO_META_PROPERTY_KEY);
    if (!hasFormula(sourceRestore)) {
      // The backup itself held numbers only: the column had already lost its formula before that upload.
      ui.alert('Undo done, but column ' + meta.sourceCol + ' had no formula even before that upload, so only ' +
        'its numbers came back. Put the daily formula back in column ' + meta.sourceCol + ' before the next upload.');
      return;
    }
    // A toast (not ui.alert) so this dismisses itself instead of waiting on a click.
    ss.toast('The last upload has been reverted.', '↩️ Undo complete', 5);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Called from UploadDialog.html with the uploaded file's base64 content.
 * Runs the full daily routine and returns a summary to show the user.
 */
function processInventoryUpload(base64Data, fileName, mimeType) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tempFileId = null;
  // One upload at a time: a second run started while the first is busy (e.g. Upload clicked twice) would
  // snapshot the column after the first had frozen it, and copy numbers forward instead of the formula.
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(5000)) {
    return { success: false, message: 'Another upload or undo is still running. Wait a few seconds and try again.' };
  }

  try {
    // ---- Step 1: roll the formula column forward on the currently open (dated) sheet ----
    // Deliberately the ACTIVE sheet, not ss.getSheets()[0] (position 0) - the workbook's
    // tab order does not necessarily put the current month's sheet first.
    var mainSheet = ss.getActiveSheet();
    if (mainSheet.getName() === CONFIG.FORMULA_SHEET_NAME) {
      throw new Error(
        'Formula Sheet is the active tab. Please click on your dated sheet (e.g. "Aug 2026") ' +
        'BEFORE opening "Upload Today\'s Inventory", then try again.'
      );
    }
    var sourceColLetter = detectSourceColumn(mainSheet);
    var targetColLetter = columnToLetter(letterToColumn(sourceColLetter) + 1);

    // Last filled row of the dated sheet, worked out fresh on every upload.
    var endRow = getCopyEndRow(mainSheet);
    var sourceRange = mainSheet.getRange(
      sourceColLetter + CONFIG.FORMULA_COPY_START_ROW + ':' +
      sourceColLetter + endRow
    );
    var targetRange = mainSheet.getRange(
      targetColLetter + CONFIG.FORMULA_COPY_START_ROW + ':' +
      targetColLetter + endRow
    );

    // The source column must still hold the live formula. If it holds numbers only, rolling it forward would
    // copy numbers into the new column and leave no formula anywhere, so stop before changing anything.
    if (!hasFormula(buildRestoreArray(sourceRange))) {
      throw new Error(
        'Column ' + sourceColLetter + ' on "' + mainSheet.getName() + '" has no formula (only numbers), so there is ' +
        'nothing to copy forward. Nothing was changed. Put the daily formula back in column ' + sourceColLetter +
        ', then upload again.'
      );
    }

    var formulaSheet = ss.getSheetByName(CONFIG.FORMULA_SHEET_NAME);
    if (!formulaSheet) {
      throw new Error('Could not find a sheet named "' + CONFIG.FORMULA_SHEET_NAME + '".');
    }
    var maxRows = formulaSheet.getMaxRows();
    var formulaSheetRange = formulaSheet.getRange(CONFIG.PASTE_START_ROW, CONFIG.PASTE_START_COL, maxRows, CONFIG.PASTE_MAX_COLS);

    // ---- Snapshot everything about to change, BEFORE changing any of it ----
    saveUndoBackup(
      ss,
      {
        mainSheetName: mainSheet.getName(),
        sourceCol: sourceColLetter,
        targetCol: targetColLetter,
        endRow: endRow,
        startRow: CONFIG.FORMULA_COPY_START_ROW,
        timestamp: new Date().toString()
      },
      sourceRange,
      targetRange,
      formulaSheetRange
    );

    // Copy the live formula forward into the new column...
    sourceRange.copyTo(targetRange);

    // ...then freeze the old source column to static values - its formula
    // must not remain there once it's been carried forward.
    var frozenValues = sourceRange.getValues();
    sourceRange.setValues(frozenValues);

    // No stored state to update - next run will detect the target column itself,
    // since it will then be the rightmost filled cell in the detection row.

    // ---- Step 2: convert the uploaded Excel file into a temp Google Sheet ----
    var bytes = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(bytes, mimeType, fileName);

    var fileMetadata = {
      name: 'TEMP_INVENTORY_IMPORT_' + new Date().getTime(),
      mimeType: MimeType.GOOGLE_SHEETS
    };
    var tempFile = Drive.Files.create(fileMetadata, blob);
    tempFileId = tempFile.id;

    var tempSs = SpreadsheetApp.openById(tempFileId);
    var tempSheet = tempSs.getSheets()[0];
    var data = tempSheet.getDataRange().getValues();

    if (!data.length || !data[0].length) {
      throw new Error('The uploaded file appears to be empty. (Note: the formula-column step above already ran - use "Undo Last Upload" to revert it if needed.)');
    }
    var numRows = data.length;
    var numCols = data[0].length;
    if (numCols > CONFIG.PASTE_MAX_COLS) {
      throw new Error(
        'Uploaded file has ' + numCols + ' columns, which is more than the ' +
        CONFIG.PASTE_MAX_COLS + ' columns (C:AC) this routine expects. ' +
        'The formula-column step above already ran, but Formula Sheet was left untouched - ' +
        'use "Undo Last Upload" if you want to revert the formula-column step too.'
      );
    }

    // ---- Step 3: clear Formula Sheet C:AC, then write the new data ----
    formulaSheetRange.clearContent();
    formulaSheet.getRange(CONFIG.PASTE_START_ROW, CONFIG.PASTE_START_COL, numRows, numCols).setValues(data);

    // Non-blocking confirmation on the sheet itself - the dialog closes immediately
    // without waiting for this to be dismissed.
    ss.toast(
      'Copied ' + sourceColLetter + ' -> ' + targetColLetter + ' (rows ' + CONFIG.FORMULA_COPY_START_ROW + '-' + endRow + ') on "' + mainSheet.getName() + '", and wrote ' +
      numRows + ' x ' + numCols + ' to "' + CONFIG.FORMULA_SHEET_NAME + '". Wrong file? Use Undo Last Upload.',
      '✅ Inventory updated',
      5
    );

    return { success: true };
  } catch (err) {
    return { success: false, message: err.message || String(err) };
  } finally {
    if (tempFileId) {
      try { DriveApp.getFileById(tempFileId).setTrashed(true); } catch (e) { /* best effort cleanup */ }
    }
    lock.releaseLock();
  }
}
