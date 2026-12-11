import { blobToBase64 } from '../utils/download';

// Public Google Apps Script Web App URL configured via environment variable.
// No Google credentials, API keys, or admin secrets ever live in frontend code.
const APPS_SCRIPT_URL = (import.meta.env.VITE_APPS_SCRIPT_URL || '').trim();

const REQUEST_TIMEOUT_MS = 45000;

export function getAppsScriptUrl() {
  return APPS_SCRIPT_URL;
}

export function isDriveConfigured() {
  return Boolean(APPS_SCRIPT_URL && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(APPS_SCRIPT_URL));
}

/**
 * Send a CORS-safe POST request to Google Apps Script Web App.
 *
 * CRITICAL APPS SCRIPT CORS RULES:
 * 1. Apps Script does NOT handle OPTIONS preflight requests.
 * 2. Sending `Content-Type: application/json` or custom headers triggers a preflight and FAILS.
 * 3. Using `Content-Type: text/plain;charset=utf-8` with a JSON-serialized string body is a
 *    CORS "simple request" (no preflight). Apps Script parses `e.postData.contents` via JSON.parse.
 * 4. `redirect: 'follow'` follows Apps Script's mandatory 302 redirect to script.googleusercontent.com,
 *    which serves `Access-Control-Allow-Origin: *` when deployed as Execute as: Me / Access: Anyone.
 */
async function postToAppsScript(payload, { timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  if (!APPS_SCRIPT_URL) {
    throw new Error('Google Drive upload endpoint (VITE_APPS_SCRIPT_URL) is not configured.');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      mode: 'cors',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      // Often indicates Apps Script deployment access is not set to "Anyone",
      // causing Google to return an HTML sign-in page instead of JSON.
      throw new Error(
        'Apps Script returned a non-JSON response. Verify the Web App is deployed with "Execute as: Me" and "Who has access: Anyone".'
      );
    }

    if (!response.ok || !data.ok) {
      throw new Error(data.error || `Upload failed with status ${response.status}`);
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Upload timed out. Check your connection and try again.');
    }
    if (err instanceof TypeError) {
      throw new Error(
        'Network or CORS error contacting Apps Script. Confirm the Web App URL ends in /exec and access is set to "Anyone".'
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Lightweight GET health check to verify Apps Script reachability and CORS headers.
 */
export async function checkBackendHealth() {
  if (!APPS_SCRIPT_URL) {
    return {
      ok: false,
      configured: false,
      error: 'VITE_APPS_SCRIPT_URL is not set.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);

  try {
    const url = `${APPS_SCRIPT_URL}${APPS_SCRIPT_URL.includes('?') ? '&' : '?'}action=health&t=${Date.now()}`;
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      redirect: 'follow',
      signal: controller.signal,
    });

    const rawText = await response.text();
    const data = JSON.parse(rawText);
    return { ...data, configured: true };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err.name === 'AbortError' ? 'Health check timed out.' : err.message || 'CORS or network failure.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Upload final composed 300 DPI photostrip PNG to Google Drive (Photostrips folder).
 * Never uploads original source photos.
 */
export async function uploadPhotostrip({ blob, filename, overlayId }) {
  if (!blob || blob.type !== 'image/png') {
    throw new Error('Only PNG photostrips can be uploaded.');
  }
  const base64Data = await blobToBase64(blob);
  return postToAppsScript({
    action: 'upload_strip',
    filename,
    mimeType: 'image/png',
    base64Data,
    overlayId: overlayId || 'overlay-1',
    clientTimestamp: new Date().toISOString(),
  });
}

/**
 * Verify admin passcode against Apps Script ScriptProperties (ADMIN_PASSCODE).
 */
export async function verifyAdminPasscode(passcode) {
  return postToAppsScript({
    action: 'admin_verify',
    passcode,
  });
}

/**
 * List all saved photostrips in the private Drive Photostrips folder.
 */
export async function listDriveStrips(passcode) {
  return postToAppsScript({
    action: 'list_strips',
    passcode,
  });
}

/**
 * Fetch base64 PNG data for a specific private Drive file so previews, ZIP, and PDF
 * work without ever making the Google Drive folder public.
 */
export async function fetchDriveStripData(passcode, fileId) {
  return postToAppsScript({
    action: 'get_strip_data',
    passcode,
    fileId,
  });
}

/**
 * Upload generated multi-page print-ready A4 landscape PDF to Drive (Print - A4 PDF folder).
 */
export async function uploadPrintPdf({ blob, filename, passcode, stripCount, pageCount }) {
  if (!blob || blob.type !== 'application/pdf') {
    throw new Error('Only PDF print sheets can be uploaded.');
  }
  const base64Data = await blobToBase64(blob);
  return postToAppsScript(
    {
      action: 'upload_pdf',
      passcode,
      filename,
      mimeType: 'application/pdf',
      base64Data,
      stripCount,
      pageCount,
      clientTimestamp: new Date().toISOString(),
    },
    { timeoutMs: 90000 }
  );
}
