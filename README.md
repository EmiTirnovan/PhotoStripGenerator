# Dancu, Please! — Photo Booth (20.12.2026)

Mobile-first birthday photo booth web app built with **React + Vite + JavaScript**, plain CSS, **HTML Canvas** composition, **Google Apps Script + Google Drive** private storage, and **GitHub Pages** hosting.

---

## Features

- **Guest Photo Booth (`/`)**:
  - Branded landing page (`Dancu, Please!`, `20.12.2026`, `/public/logo.png`).
  - Select exactly 3 photos from phone gallery, reorder frames, pan/zoom/crop per frame (touch drag, two-finger pinch, zoom slider).
  - Switch between 3 transparent PNG overlays in `/public/overlays/` with real-time canvas preview.
  - Exports a **5 × 15 cm, 300 DPI (`591 × 1772 px`)** PNG strip.
  - **Download to Device** works immediately and independently of Google Drive upload status (guests can re-download anytime).
  - Automatically uploads only the final composed PNG strip to Google Drive (original photos are never uploaded).
- **Host Admin Panel (`/admin`)**:
  - Passcode-protected login verified server-side against Apps Script `ScriptProperties` (never exposed in frontend code).
  - Gallery of all submitted strips from the private Google Drive folder (plus Local Demo Mode when no Apps Script URL is set).
  - Individual PNG downloads, batch **Download ZIP**, and **A4 Landscape Print PDF** generation + direct Drive upload.
- **Print Engine (`src/utils/printEngine.js`)**:
  - Exact **A4 Landscape (`297 × 210 mm`)** multi-page PDF.
  - Exact **50 × 150 mm** photostrips, **5 strips per page**, auto-paginated.
  - Precision corner crop marks, cutting guides, and a **50 mm physical scale ruler** for verifying 100% / Actual Size printing.

---

## 1. Local Setup

```bash
npm install
cp .env.example .env
npm run dev
```

For local production preview:

```bash
npm run build
npx vite preview
```

---

## 2. Google Drive & Google Apps Script Setup

Google Drive is the only persistent storage provider. Keep the root Drive folder **private** — the Apps Script Web App runs under your Google account (`Execute as: Me`) and never exposes Google credentials or makes the folder public.

### Step A — Verify Google Drive Root Folder
1. Open your private Drive folder (`Dancu, Please! - PhotoStrips`):
   `https://drive.google.com/drive/folders/1J0dlw8okak7Sa2JH9VK4SeXwlcLGLA2r`
2. Ensure the folder sharing stays **Restricted / Private** (only your account needs access).
3. The backend automatically creates and uses these subfolders inside it:
   - `Photostrips/` — final composed guest PNG strips
   - `Print - A4 PDF/` — multi-page A4 print-ready PDFs generated in `/admin`
   - `Originals/` — created automatically, unused by default

### Step B — Create & Configure the Apps Script Project
1. Go to [script.google.com](https://script.google.com/) → **New project** (name it `Dancu Please Photo Booth Backend`).
2. Replace the default `Code.gs` contents with [`apps-script/Code.gs`](apps-script/Code.gs).
3. *(Optional)* In **Project Settings** → check **Show "appsscript.json" manifest file in editor**, and match [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. In **Project Settings → Script Properties**, add these two properties:
   | Property | Value |
   | --- | --- |
   | `ROOT_FOLDER_ID` | `1J0dlw8okak7Sa2JH9VK4SeXwlcLGLA2r` |
   | `ADMIN_PASSCODE` | Your strong secret passcode for `/admin` |
5. In the Apps Script editor toolbar, select **`setupBoothBackend`** and click **Run** once to authorize Drive permissions and create the subfolders immediately.

### Step C — Deploy as Web App
1. Click **Deploy → New deployment**.
2. Select type: **Web app**.
3. Set:
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
4. Click **Deploy** and copy the resulting Web App URL ending in `/exec`:
   `https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec`

> **Important:** Whenever you edit `Code.gs`, create a **New version** under **Deploy → Manage deployments** so the live `/exec` URL picks up the changes.

### Step D — Cross-Origin (CORS) Design & Testing
Google Apps Script Web Apps do **not** respond to HTTP `OPTIONS` preflight requests. To guarantee reliable cross-origin uploads from GitHub Pages:
- The frontend sends `POST` requests with `Content-Type: text/plain;charset=utf-8`, no custom headers, and `redirect: 'follow'`.
- This qualifies as a CORS simple request (no preflight), follows Apps Script's `302` redirect to `script.googleusercontent.com`, and returns readable JSON.
- Backend validates both MIME type and binary magic bytes (`PNG` and `%PDF-`) plus file size limits.

Run the built-in CORS upload test against your deployed `/exec` URL:

```bash
npm run test:cors -- "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
```

You can also click **Test CORS** inside `/admin` after setting `VITE_APPS_SCRIPT_URL`.

---

## 3. Environment Configuration

Copy `.env.example` to `.env` for local development:

```env
VITE_APPS_SCRIPT_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
```

- Only the public `/exec` URL goes into `VITE_APPS_SCRIPT_URL`.
- Never place Google OAuth credentials, API keys, or `ADMIN_PASSCODE` in `.env` or frontend code.

---

## 4. GitHub Pages Deployment

The repository includes [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), `vite.config.js` (`base: '/PhotoStripGenerator/'`), and `public/404.html` + `index.html` SPA restore logic so direct loads of `/PhotoStripGenerator/admin` work cleanly on GitHub Pages.

1. Push the repo to `https://github.com/EmiTirnovan/PhotoStripGenerator.git` (`main` branch).
2. In GitHub → **Settings → Secrets and variables → Actions → Variables**, add:
   - Name: `VITE_APPS_SCRIPT_URL`
   - Value: `https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec`
3. In GitHub → **Settings → Pages → Build and deployment**:
   - Source: **GitHub Actions**
4. Trigger a push to `main` (or run the **Deploy to GitHub Pages** workflow manually).
5. Live URLs:
   - Guest Booth: `https://emitirnovan.github.io/PhotoStripGenerator/`
   - Admin Panel: `https://emitirnovan.github.io/PhotoStripGenerator/admin`

---

## 5. Printing Guide (100% / Actual Size)

1. Open `/admin`, sign in with your `ADMIN_PASSCODE`, and select the strips to print.
2. Click **Download Print PDF (A4)** or **Generate & Upload PDF to Drive**.
3. Open the PDF in Adobe Acrobat / Chrome / Preview and configure print settings:
   - Paper size: **A4**
   - Orientation: **Landscape** (`297 × 210 mm`)
   - Scale: **100% / Actual Size** (**Disable** "Fit to page" or "Shrink to printable area")
4. Measure the **50 mm scale check bar** at the bottom-left of the printed sheet with a ruler to verify exact 1:1 scale, then trim along the corner crop marks to produce exact **50 × 150 mm** strips.

---

## 6. Assets & Overlay Replacement

- Brand logo: `public/logo.png`
- Overlays: `public/overlays/overlay-1.png`, `overlay-2.png`, `overlay-3.png`
- Per-overlay cutout coordinates (mapped onto the `591 × 1772 px` 300 DPI canvas): configured in [`src/constants/stripSpec.js`](src/constants/stripSpec.js).
