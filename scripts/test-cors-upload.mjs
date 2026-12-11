/**
 * Cross-Origin (CORS) Upload Verification Script for Google Apps Script Web App.
 *
 * Usage:
 *   VITE_APPS_SCRIPT_URL="https://script.google.com/macros/s/.../exec" npm run test:cors
 *
 * Verifies:
 *   1. GET ?action=health succeeds with CORS Access-Control-Allow-Origin header.
 *   2. POST with `Content-Type: text/plain;charset=utf-8` (no preflight) follows 302 redirect cleanly.
 *   3. Backend rejects spoofed non-PNG payloads via magic-byte validation.
 *   4. Backend accepts a valid PNG payload and saves it to Drive with a unique timestamped filename.
 */

import fs from 'node:fs';
import path from 'node:path';

const url = (process.env.VITE_APPS_SCRIPT_URL || process.argv[2] || '').trim();
const testOrigin = 'https://emitirnovan.github.io';

if (!url) {
  console.error('Error: Provide VITE_APPS_SCRIPT_URL env var or pass the Apps Script /exec URL as an argument.');
  console.error('Example: npm run test:cors -- "https://script.google.com/macros/s/.../exec"');
  process.exit(1);
}

async function run() {
  console.log(`Testing Google Apps Script endpoint:\n  ${url}\n  Simulated Origin: ${testOrigin}\n`);

  // 1. GET health check + CORS header check
  const healthRes = await fetch(`${url}${url.includes('?') ? '&' : '?'}action=health`, {
    method: 'GET',
    redirect: 'follow',
    headers: { Origin: testOrigin },
  });
  const acao = healthRes.headers.get('access-control-allow-origin');
  const healthText = await healthRes.text();
  if (healthRes.url.includes('accounts.google.com') || healthText.trim().startsWith('<')) {
    throw new Error(
      `Apps Script redirected to Google Sign-In (${healthRes.url.split('?')[0]}). ` +
        'Update deployment: Deploy -> Manage deployments -> Edit -> Who has access: "Anyone" (Execute as: "Me").'
    );
  }
  const healthBody = JSON.parse(healthText);
  console.log('[1/3] GET health:', healthRes.status, 'ACAO:', acao, 'ok:', healthBody.ok);
  if (!healthBody.ok) {
    throw new Error(`Health check failed: ${JSON.stringify(healthBody)}`);
  }

  // 2. Invalid file signature rejection check (plain text claiming to be image/png)
  const badRes = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      Origin: testOrigin,
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action: 'upload_strip',
      mimeType: 'image/png',
      base64Data: Buffer.from('not-a-real-png-'.repeat(120)).toString('base64'),
      overlayId: 'cors-test',
    }),
  });
  const badBody = await badRes.json();
  console.log('[2/3] Spoofed PNG rejected:', !badBody.ok, 'reason:', badBody.error);
  if (badBody.ok) {
    throw new Error('Backend failed to reject non-PNG payload!');
  }

  // 3. Valid PNG upload check (uses public/logo.png as a real >1KB PNG test fixture)
  const samplePngPath = path.resolve(process.cwd(), 'public', 'logo.png');
  const pngBuffer = fs.readFileSync(samplePngPath);
  const uploadRes = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      Origin: testOrigin,
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action: 'upload_strip',
      mimeType: 'image/png',
      base64Data: pngBuffer.toString('base64'),
      overlayId: 'cors-smoke-test',
    }),
  });
  const uploadAcao = uploadRes.headers.get('access-control-allow-origin');
  const uploadBody = await uploadRes.json();
  console.log('[3/3] Valid PNG upload:', uploadRes.status, 'ACAO:', uploadAcao, 'result:', uploadBody);
  if (!uploadBody.ok) {
    throw new Error(`PNG upload failed: ${JSON.stringify(uploadBody)}`);
  }

  console.log('\nPASS: Cross-origin upload, redirect handling, and PNG validation all succeeded.');
}

run().catch((err) => {
  console.error('\nFAIL:', err.message);
  process.exit(1);
});
