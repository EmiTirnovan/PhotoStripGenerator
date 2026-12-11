/**
 * Dancu, Please! – Photo Booth (20.12.2026)
 * Google Apps Script Web App Backend
 *
 * Stores ONLY final composed photostrips (PNG) and generated print sheets (A4 PDF)
 * inside a private Google Drive folder hierarchy:
 *   <Root Folder> (default ID: 1J0dlw8okak7Sa2JH9VK4SeXwlcLGLA2r)
 *     ├── Photostrips/
 *     ├── Print - A4 PDF/
 *     └── Originals/   (created automatically, unused by default)
 *
 * REQUIRED SCRIPT PROPERTIES (Project Settings -> Script Properties):
 *   ROOT_FOLDER_ID  : Google Drive Folder ID (e.g. 1J0dlw8okak7Sa2JH9VK4SeXwlcLGLA2r)
 *   ADMIN_PASSCODE  : Secret passcode required to access /admin and upload print PDFs
 *
 * DEPLOYMENT SETTINGS (Deploy -> New deployment -> Web app):
 *   Execute as      : Me
 *   Who has access  : Anyone
 *
 * CORS NOTE:
 *   Google Apps Script does NOT handle HTTP OPTIONS preflight requests.
 *   The frontend sends POST requests with `Content-Type: text/plain;charset=utf-8`
 *   containing a JSON string body (no custom headers) so browsers send a simple
 *   request with zero preflight and follow the 302 redirect cleanly.
 */

var CONFIG = {
  DEFAULT_ROOT_FOLDER_ID: '1J0dlw8okak7Sa2JH9VK4SeXwlcLGLA2r',
  DEFAULT_ROOT_FOLDER_NAME: 'Dancu, Please!',
  SUBFOLDER_STRIPS: 'Photostrips',
  SUBFOLDER_PRINT_PDF: 'Print - A4 PDF',
  SUBFOLDER_ORIGINALS: 'Originals',
  PNG_MIN_BYTES: 1024, // 1 KB
  PNG_MAX_BYTES: 10 * 1024 * 1024, // 10 MB
  PDF_MIN_BYTES: 500, // 500 B
  PDF_MAX_BYTES: 35 * 1024 * 1024, // 35 MB
  MAX_LIST_FILES: 300,
};

/**
 * One-time helper you can run from the Apps Script Editor to initialize Script Properties
 * and create the Drive subfolders immediately (keeps Drive folder private).
 */
function setupBoothBackend() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ROOT_FOLDER_ID')) {
    props.setProperty('ROOT_FOLDER_ID', CONFIG.DEFAULT_ROOT_FOLDER_ID);
  }
  if (!props.getProperty('ADMIN_PASSCODE')) {
    throw new Error(
      'Please add ADMIN_PASSCODE in Project Settings -> Script Properties before deploying.'
    );
  }
  var folders = ensureFolderStructure_();
  Logger.log('Root folder: ' + folders.root.getName() + ' (' + folders.root.getId() + ')');
  Logger.log('Photostrips folder: ' + folders.strips.getId());
  Logger.log('Print - A4 PDF folder: ' + folders.printPdf.getId());
  Logger.log('Originals folder: ' + folders.originals.getId());
}

/**
 * HTTP GET handler — lightweight health check for connectivity & CORS diagnostics.
 */
function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'health';
    if (action === 'health') {
      var props = PropertiesService.getScriptProperties();
      var hasAdminPasscode = Boolean(props.getProperty('ADMIN_PASSCODE'));
      var folders = ensureFolderStructure_();
      return jsonResponse_({
        ok: true,
        service: 'Dancu, Please! Photo Booth Backend',
        timestamp: new Date().toISOString(),
        rootFolderName: folders.root.getName(),
        adminConfigured: hasAdminPasscode,
        subfolders: {
          strips: folders.strips.getName(),
          printPdf: folders.printPdf.getName(),
          originals: folders.originals.getName(),
        },
      });
    }
    return jsonResponse_({ ok: false, error: 'Unsupported GET action.' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: sanitizeError_(err) });
  }
}

/**
 * HTTP POST handler — receives JSON payload sent as text/plain;charset=utf-8.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Empty request payload.' });
    }

    var payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'Malformed JSON body.' });
    }

    var action = String(payload.action || '');

    switch (action) {
      case 'health':
        return doGet({ parameter: { action: 'health' } });

      case 'upload_strip':
        return handleUploadStrip_(payload);

      case 'admin_verify':
        verifyAdminOrThrow_(payload.passcode);
        return jsonResponse_({ ok: true, authenticated: true });

      case 'list_strips':
        verifyAdminOrThrow_(payload.passcode);
        return handleListStrips_();

      case 'get_strip_data':
        verifyAdminOrThrow_(payload.passcode);
        return handleGetStripData_(payload.fileId);

      case 'upload_pdf':
        verifyAdminOrThrow_(payload.passcode);
        return handleUploadPdf_(payload);

      default:
        return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: sanitizeError_(err) });
  }
}

/* ============================================================================
 * ACTION HANDLERS
 * ========================================================================== */

function handleUploadStrip_(payload) {
  var mimeType = String(payload.mimeType || '');
  if (mimeType !== 'image/png') {
    return jsonResponse_({ ok: false, error: 'Invalid file type. Only PNG photostrips are allowed.' });
  }

  var base64Data = stripDataUrlPrefix_(payload.base64Data);
  if (!base64Data) {
    return jsonResponse_({ ok: false, error: 'Missing image data.' });
  }

  var bytes = Utilities.base64Decode(base64Data);
  if (bytes.length < CONFIG.PNG_MIN_BYTES || bytes.length > CONFIG.PNG_MAX_BYTES) {
    return jsonResponse_({
      ok: false,
      error:
        'Invalid PNG file size (' +
        bytes.length +
        ' bytes). Allowed: ' +
        CONFIG.PNG_MIN_BYTES +
        ' B to ' +
        CONFIG.PNG_MAX_BYTES +
        ' B.',
    });
  }

  if (!hasPngMagicBytes_(bytes)) {
    return jsonResponse_({ ok: false, error: 'File signature check failed. Payload is not a valid PNG.' });
  }

  var folders = ensureFolderStructure_();
  var fileName = buildUniqueFilename_('dancu-please_strip', 'png');
  var blob = Utilities.newBlob(bytes, 'image/png', fileName);
  var file = folders.strips.createFile(blob);

  var overlayTag = sanitizeTag_(payload.overlayId || 'unknown');
  file.setDescription(
    'Dancu, Please! Photo Booth (20.12.2026) | Overlay: ' +
      overlayTag +
      ' | Uploaded: ' +
      new Date().toISOString()
  );

  return jsonResponse_({
    ok: true,
    fileId: file.getId(),
    fileName: file.getName(),
    folder: CONFIG.SUBFOLDER_STRIPS,
    sizeBytes: file.getSize(),
    createdAt: file.getDateCreated().toISOString(),
  });
}

function handleListStrips_() {
  var folders = ensureFolderStructure_();
  var files = folders.strips.getFiles();
  var items = [];

  while (files.hasNext() && items.length < CONFIG.MAX_LIST_FILES) {
    var f = files.next();
    if (f.isTrashed()) continue;
    if (f.getMimeType() !== 'image/png') continue;
    items.push({
      fileId: f.getId(),
      fileName: f.getName(),
      sizeBytes: f.getSize(),
      createdAt: f.getDateCreated().toISOString(),
      description: f.getDescription() || '',
    });
  }

  // Sort newest first
  items.sort(function (a, b) {
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return jsonResponse_({
    ok: true,
    count: items.length,
    strips: items,
  });
}

function handleGetStripData_(fileId) {
  var cleanId = String(fileId || '').trim();
  if (!cleanId) {
    return jsonResponse_({ ok: false, error: 'Missing fileId.' });
  }

  var folders = ensureFolderStructure_();
  var file = DriveApp.getFileById(cleanId);

  // Security check: confirm requested file actually belongs to our Photostrips folder
  var parents = file.getParents();
  var insideStripsFolder = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folders.strips.getId()) {
      insideStripsFolder = true;
      break;
    }
  }
  if (!insideStripsFolder || file.isTrashed()) {
    return jsonResponse_({ ok: false, error: 'Requested file is not accessible.' });
  }

  var blob = file.getBlob();
  var base64Data = Utilities.base64Encode(blob.getBytes());

  return jsonResponse_({
    ok: true,
    fileId: file.getId(),
    fileName: file.getName(),
    mimeType: 'image/png',
    sizeBytes: file.getSize(),
    base64Data: base64Data,
  });
}

function handleUploadPdf_(payload) {
  var mimeType = String(payload.mimeType || '');
  if (mimeType !== 'application/pdf') {
    return jsonResponse_({ ok: false, error: 'Invalid file type. Only PDF files are allowed.' });
  }

  var base64Data = stripDataUrlPrefix_(payload.base64Data);
  if (!base64Data) {
    return jsonResponse_({ ok: false, error: 'Missing PDF data.' });
  }

  var bytes = Utilities.base64Decode(base64Data);
  if (bytes.length < CONFIG.PDF_MIN_BYTES || bytes.length > CONFIG.PDF_MAX_BYTES) {
    return jsonResponse_({
      ok: false,
      error: 'Invalid PDF file size (' + bytes.length + ' bytes).',
    });
  }

  if (!hasPdfMagicBytes_(bytes)) {
    return jsonResponse_({ ok: false, error: 'File signature check failed. Payload is not a valid PDF.' });
  }

  var folders = ensureFolderStructure_();
  var fileName = buildUniqueFilename_('dancu-please_print-a4', 'pdf');
  var blob = Utilities.newBlob(bytes, 'application/pdf', fileName);
  var file = folders.printPdf.createFile(blob);

  var stripCount = Number(payload.stripCount || 0);
  var pageCount = Number(payload.pageCount || 0);
  file.setDescription(
    'Dancu, Please! Print Sheet (A4 Landscape, 50x150 mm) | Strips: ' +
      stripCount +
      ' | Pages: ' +
      pageCount
  );

  return jsonResponse_({
    ok: true,
    fileId: file.getId(),
    fileName: file.getName(),
    folder: CONFIG.SUBFOLDER_PRINT_PDF,
    sizeBytes: file.getSize(),
    createdAt: file.getDateCreated().toISOString(),
  });
}

/* ============================================================================
 * HELPERS (FOLDER STRUCTURE, SECURITY & VALIDATION)
 * ========================================================================== */

function ensureFolderStructure_() {
  var props = PropertiesService.getScriptProperties();
  var rootId = (props.getProperty('ROOT_FOLDER_ID') || CONFIG.DEFAULT_ROOT_FOLDER_ID || '').trim();
  var root;

  if (rootId) {
    try {
      root = DriveApp.getFolderById(rootId);
    } catch (e) {
      throw new Error(
        'Cannot access ROOT_FOLDER_ID (' +
          rootId +
          '). Verify the Drive folder exists and belongs to the Apps Script owner.'
      );
    }
  } else {
    root = getOrCreateSubfolder_(DriveApp.getRootFolder(), CONFIG.DEFAULT_ROOT_FOLDER_NAME);
  }

  // Note: Folders remain strictly private — sharing settings are never widened.
  return {
    root: root,
    strips: getOrCreateSubfolder_(root, CONFIG.SUBFOLDER_STRIPS),
    printPdf: getOrCreateSubfolder_(root, CONFIG.SUBFOLDER_PRINT_PDF),
    originals: getOrCreateSubfolder_(root, CONFIG.SUBFOLDER_ORIGINALS),
  };
}

function getOrCreateSubfolder_(parent, name) {
  var iter = parent.getFoldersByName(name);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parent.createFolder(name);
}

function verifyAdminOrThrow_(submittedPasscode) {
  var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSCODE');
  if (!expected) {
    throw new Error(
      'Admin access is locked because ADMIN_PASSCODE is not configured in Apps Script Script Properties.'
    );
  }
  var candidate = String(submittedPasscode || '');
  if (!constantTimeEquals_(candidate, expected)) {
    throw new Error('Invalid admin passcode.');
  }
}

function constantTimeEquals_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function stripDataUrlPrefix_(value) {
  var s = String(value || '').trim();
  var idx = s.indexOf(',');
  return idx >= 0 ? s.slice(idx + 1) : s;
}

function hasPngMagicBytes_(bytes) {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A (0x89 is -119 as signed byte in Apps Script)
  var sig = [-119, 80, 78, 71, 13, 10, 26, 10];
  if (!bytes || bytes.length < sig.length) return false;
  for (var i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return false;
  }
  return true;
}

function hasPdfMagicBytes_(bytes) {
  // PDF signature: %PDF-
  var sig = [37, 80, 68, 70, 45];
  if (!bytes || bytes.length < sig.length) return false;
  for (var i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return false;
  }
  return true;
}

function buildUniqueFilename_(prefix, ext) {
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'UTC', 'yyyyMMdd-HHmmss');
  var shortId = Utilities.getUuid().slice(0, 8);
  return prefix + '_' + stamp + '_' + shortId + '.' + ext;
}

function sanitizeTag_(value) {
  return String(value || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
}

function sanitizeError_(err) {
  var msg = err && err.message ? String(err.message) : String(err || 'Unexpected server error.');
  return msg.slice(0, 240);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
