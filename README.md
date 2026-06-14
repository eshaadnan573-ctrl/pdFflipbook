# Real FlipBook Reader

Responsive PDF-to-flipbook web app.

## Features

- Upload PDF from mobile, tablet, or computer
- Realistic page flip animation
- Tap, click, swipe, and keyboard navigation
- Page flip sound with on/off toggle
- Last page auto-save
- Recent books library
- Local browser storage using IndexedDB
- Light/dark mode
- Zoom control
- Fullscreen reading
- PWA install support
- GitHub Pages ready

## Files

Upload all of these to the root of your GitHub repository:

```text
index.html
style.css
script.js
manifest.json
sw.js
.nojekyll
assets/icon-192.png
assets/icon-512.png
README.md
```

## GitHub Pages setup

1. Create a new public GitHub repository.
2. Upload all files and the `assets` folder.
3. Open repository `Settings`.
4. Open `Pages`.
5. Select:
   - Source: `Deploy from a branch`
   - Branch: `main`
   - Folder: `/root`
6. Click `Save`.
7. Wait a few minutes.
8. Open the GitHub Pages link.

Example:

```text
https://your-username.github.io/your-repository-name/
```

## APK / AAB with PWABuilder

1. First make sure your GitHub Pages link opens correctly.
2. Go to PWABuilder.
3. Paste the GitHub Pages link.
4. Click Start / Analyze.
5. Select Android.
6. Download the generated package.
7. Unzip it.
8. Install the `.apk` for testing. Use `.aab` for Play Store submission.

## Important

- PDF files are stored only in the user's own browser storage.
- No backend/server is used.
- First load needs internet because PDF.js and StPageFlip are loaded from CDN.
- Large PDF files may load slowly on low-end phones.
