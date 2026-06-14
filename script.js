/* Real FlipBook Reader - GitHub Pages upload-ready app.
   Libraries: PDF.js + StPageFlip.
   Storage: IndexedDB for PDF files and reading progress.
*/

(() => {
  "use strict";

  const PDFJS_VERSION = "3.11.174";
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
  }

  const DB_NAME = "real_flipbook_reader_db_v1";
  const DB_VERSION = 1;
  const STORE_BOOKS = "books";
  const META_KEY = "realFlipBookReader.meta.v1";
  const SETTINGS_KEY = "realFlipBookReader.settings.v1";

  const $ = (id) => document.getElementById(id);

  const els = {
    loader: $("loader"),
    loaderTitle: $("loaderTitle"),
    loaderText: $("loaderText"),
    loaderProgress: $("loaderProgress"),
    pdfInput: $("pdfInput"),

    homeScreen: $("homeScreen"),
    continueBtn: $("continueBtn"),
    uploadHomeBtn: $("uploadHomeBtn"),
    clearLibraryBtn: $("clearLibraryBtn"),
    recentList: $("recentList"),

    readerScreen: $("readerScreen"),
    homeBtn: $("homeBtn"),
    uploadReaderBtn: $("uploadReaderBtn"),
    bookTitle: $("bookTitle"),
    pageCounter: $("pageCounter"),
    flipbook: $("flipbook"),
    tapPrev: $("tapPrev"),
    tapNext: $("tapNext"),

    firstBtn: $("firstBtn"),
    prevBtn: $("prevBtn"),
    nextBtn: $("nextBtn"),
    lastBtn: $("lastBtn"),
    zoomRange: $("zoomRange"),
    zoomInBtn: $("zoomInBtn"),
    zoomOutBtn: $("zoomOutBtn"),
    soundBtn: $("soundBtn"),
    themeBtn: $("themeBtn"),
    fullscreenBtn: $("fullscreenBtn")
  };

  const state = {
    db: null,
    pageFlip: null,
    pdfDoc: null,
    currentBook: null,
    totalPages: 0,
    currentPageIndex: 0,
    audioCtx: null,
    settings: loadSettings(),
    meta: loadMeta(),
    resizeTimer: null,
    saveTimer: null
  };

  function loadSettings() {
    try {
      return {
        sound: true,
        dark: false,
        zoom: 100,
        ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
      };
    } catch {
      return { sound: true, dark: false, zoom: 100 };
    }
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  }

  function loadMeta() {
    try {
      return {
        lastBookId: null,
        books: [],
        ...JSON.parse(localStorage.getItem(META_KEY) || "{}")
      };
    } catch {
      return { lastBookId: null, books: [] };
    }
  }

  function saveMeta() {
    localStorage.setItem(META_KEY, JSON.stringify(state.meta));
  }

  function showLoader(title, text, progress = 0) {
    els.loaderTitle.textContent = title;
    els.loaderText.textContent = text;
    els.loaderProgress.value = progress;
    els.loader.classList.remove("hidden");
  }

  function updateLoader(text, progress) {
    els.loaderText.textContent = text;
    els.loaderProgress.value = progress;
  }

  function hideLoader() {
    els.loader.classList.add("hidden");
  }

  function showHome() {
    els.readerScreen.classList.add("hidden");
    els.homeScreen.classList.remove("hidden");
    renderLibrary();
  }

  function showReader() {
    els.homeScreen.classList.add("hidden");
    els.readerScreen.classList.remove("hidden");
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_BOOKS)) {
          db.createObjectStore(STORE_BOOKS, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbGet(id) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(STORE_BOOKS, "readonly");
      const req = tx.objectStore(STORE_BOOKS).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function idbPut(book) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(STORE_BOOKS, "readwrite");
      tx.objectStore(STORE_BOOKS).put(book);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function idbDelete(id) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(STORE_BOOKS, "readwrite");
      tx.objectStore(STORE_BOOKS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function idbClear() {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(STORE_BOOKS, "readwrite");
      tx.objectStore(STORE_BOOKS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function makeBookId(file) {
    const raw = `${file.name}|${file.size}|${file.lastModified}`;
    const data = new TextEncoder().encode(raw);

    if (crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest))
        .slice(0, 16)
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
    }

    return raw.replace(/[^a-z0-9]/gi, "_").slice(0, 60);
  }

  function addOrUpdateMeta(book) {
    const existing = state.meta.books.filter(b => b.id !== book.id);
    existing.unshift({
      id: book.id,
      name: book.name,
      size: book.size,
      totalPages: book.totalPages || 0,
      lastPageIndex: book.lastPageIndex || 0,
      updatedAt: Date.now()
    });
    state.meta.books = existing.slice(0, 12);
    state.meta.lastBookId = book.id;
    saveMeta();
  }

  function formatSize(bytes) {
    if (!bytes) return "";
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  }

  function renderLibrary() {
    applySettings();

    els.continueBtn.classList.toggle("hidden", !state.meta.lastBookId);

    if (!state.meta.books.length) {
      els.recentList.innerHTML = '<p class="empty-text">No book uploaded yet.</p>';
      return;
    }

    els.recentList.innerHTML = "";

    for (const book of state.meta.books) {
      const lastPage = Math.min((book.lastPageIndex || 0) + 1, book.totalPages || 1);
      const pageText = book.totalPages
        ? `Last page: ${lastPage} / ${book.totalPages}`
        : "Saved book";

      const card = document.createElement("article");
      card.className = "book-card";
      card.innerHTML = `
        <div>
          <strong></strong>
          <small>${pageText} • ${formatSize(book.size)}</small>
        </div>
        <div class="card-actions">
          <button class="small open">Open</button>
          <button class="small danger delete">Delete</button>
        </div>
      `;

      card.querySelector("strong").textContent = book.name;

      card.querySelector(".open").addEventListener("click", () => openSavedBook(book.id));

      card.querySelector(".delete").addEventListener("click", async () => {
        await idbDelete(book.id);
        state.meta.books = state.meta.books.filter(b => b.id !== book.id);
        if (state.meta.lastBookId === book.id) {
          state.meta.lastBookId = state.meta.books[0]?.id || null;
        }
        saveMeta();
        renderLibrary();
      });

      els.recentList.appendChild(card);
    }
  }

  async function handlePDFFile(file) {
    const isPDF = file && (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
    if (!isPDF) {
      alert("Please select a valid PDF file.");
      return;
    }

    try {
      showLoader("Saving PDF...", "Reading file from your device", 8);

      const id = await makeBookId(file);
      const arrayBuffer = await file.arrayBuffer();

      const book = {
        id,
        name: file.name,
        size: file.size,
        type: file.type || "application/pdf",
        lastModified: file.lastModified,
        arrayBuffer,
        lastPageIndex: 0,
        totalPages: 0,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      await idbPut(book);
      addOrUpdateMeta(book);
      await openSavedBook(id, true);
    } catch (err) {
      console.error(err);
      hideLoader();
      alert("Could not load this PDF. Try a smaller or different PDF file.");
    } finally {
      els.pdfInput.value = "";
    }
  }

  async function openSavedBook(id, isNew = false) {
    try {
      showLoader("Opening book...", "Loading saved PDF", 12);

      const book = await idbGet(id);
      if (!book) {
        hideLoader();
        alert("This saved book was not found. Please upload it again.");
        return;
      }

      state.currentBook = book;
      state.currentPageIndex = isNew ? 0 : (book.lastPageIndex || 0);

      showReader();
      await loadPDFBook(book);
    } catch (err) {
      console.error(err);
      hideLoader();
      alert("Could not open this book.");
    }
  }

  function clearFlipbook() {
    if (state.pageFlip) {
      try { state.pageFlip.destroy(); } catch {}
      state.pageFlip = null;
    }
    els.flipbook.innerHTML = "";
    state.pdfDoc = null;
    state.totalPages = 0;
    state.currentPageIndex = 0;
  }

  function getBookSize() {
    const isSmall = window.innerWidth <= 840;
    const maxWidth = Math.min(window.innerWidth - 24, 1020);
    const maxHeight = Math.min(window.innerHeight * (isSmall ? 0.64 : 0.72), 760);

    if (isSmall) {
      const pageW = Math.min(maxWidth, Math.floor(maxHeight * 0.68));
      const pageH = Math.min(maxHeight, Math.floor(pageW * 1.48));
      return { width: Math.floor(pageW), height: Math.floor(pageH), isMobile: true };
    }

    const pageH = Math.floor(maxHeight);
    const pageW = Math.floor(Math.min(maxWidth / 2, pageH * 0.68));
    return { width: pageW, height: Math.floor(Math.min(maxHeight, pageW * 1.48)), isMobile: false };
  }

  async function loadPDFBook(book) {
    clearFlipbook();
    els.bookTitle.textContent = book.name;
    updatePageCounter(0, 0);

    const pdfData = book.arrayBuffer.slice(0);
    const loadingTask = pdfjsLib.getDocument({ data: pdfData });
    state.pdfDoc = await loadingTask.promise;
    state.totalPages = state.pdfDoc.numPages;

    book.totalPages = state.totalPages;
    addOrUpdateMeta(book);
    await idbPut(book);

    updateLoader("Rendering pages...", 18);

    const { width, height, isMobile } = getBookSize();

    const cover = document.createElement("div");
    cover.className = "page cover-page";
    cover.innerHTML = `<div><h2></h2><p>Tap or swipe to start reading</p></div>`;
    cover.querySelector("h2").textContent = book.name.replace(/\.pdf$/i, "");
    els.flipbook.appendChild(cover);

    for (let i = 1; i <= state.totalPages; i++) {
      const pageEl = document.createElement("div");
      pageEl.className = "page";
      pageEl.dataset.page = String(i);

      const canvas = document.createElement("canvas");
      const pageNumber = document.createElement("span");
      pageNumber.className = "page-number";
      pageNumber.textContent = String(i);

      pageEl.appendChild(canvas);
      pageEl.appendChild(pageNumber);
      els.flipbook.appendChild(pageEl);

      await renderPDFPageToCanvas(i, canvas, width, height);
      updateLoader(`Rendering page ${i} of ${state.totalPages}`, 18 + Math.round((i / state.totalPages) * 72));
      await idle();
    }

    updateLoader("Building flipbook...", 94);

    state.pageFlip = new St.PageFlip(els.flipbook, {
      width,
      height,
      size: "stretch",
      minWidth: Math.max(240, Math.floor(width * 0.70)),
      maxWidth: width,
      minHeight: Math.max(350, Math.floor(height * 0.70)),
      maxHeight: height,
      maxShadowOpacity: 0.55,
      showCover: true,
      mobileScrollSupport: false,
      usePortrait: isMobile,
      flippingTime: 820,
      drawShadow: true
    });

    state.pageFlip.loadFromHTML(document.querySelectorAll(".page"));

    state.pageFlip.on("flip", (e) => {
      const pdfPageIndex = Math.max(0, e.data - 1);
      state.currentPageIndex = Math.min(pdfPageIndex, state.totalPages - 1);
      updatePageCounter(state.currentPageIndex + 1, state.totalPages);
      saveProgressDebounced();
      playPageSound();
    });

    const target = Math.min((book.lastPageIndex || 0) + 1, state.totalPages);
    setTimeout(() => {
      try { state.pageFlip.turnToPage(target); } catch {}
    }, 50);

    updatePageCounter((book.lastPageIndex || 0) + 1, state.totalPages);
    hideLoader();
  }

  async function renderPDFPageToCanvas(pageNum, canvas, targetWidth, targetHeight) {
    const page = await state.pdfDoc.getPage(pageNum);
    const viewport1 = page.getViewport({ scale: 1 });
    const scale = Math.min(targetWidth / viewport1.width, targetHeight / viewport1.height) * 1.8;
    const viewport = page.getViewport({ scale });

    const ctx = canvas.getContext("2d", { alpha: false });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
  }

  function updatePageCounter(page, total) {
    els.pageCounter.textContent = total ? `${page} / ${total}` : "0 / 0";
  }

  function idle() {
    return new Promise(resolve => {
      if ("requestIdleCallback" in window) requestIdleCallback(resolve, { timeout: 50 });
      else setTimeout(resolve, 0);
    });
  }

  function saveProgressDebounced() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveProgressNow, 250);
  }

  async function saveProgressNow() {
    if (!state.currentBook) return;

    state.currentBook.lastPageIndex = state.currentPageIndex;
    state.currentBook.totalPages = state.totalPages;
    state.currentBook.updatedAt = Date.now();

    addOrUpdateMeta(state.currentBook);
    try { await idbPut(state.currentBook); } catch {}
  }

  function nextPage() {
    if (state.pageFlip) state.pageFlip.flipNext();
  }

  function prevPage() {
    if (state.pageFlip) state.pageFlip.flipPrev();
  }

  function firstPage() {
    if (state.pageFlip) state.pageFlip.turnToPage(1);
  }

  function lastPage() {
    if (state.pageFlip) state.pageFlip.turnToPage(state.totalPages);
  }

  function playPageSound() {
    if (!state.settings.sound) return;

    try {
      if (!state.audioCtx) {
        state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }

      const ctx = state.audioCtx;
      const now = ctx.currentTime;
      const duration = 0.16;
      const bufferSize = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      for (let i = 0; i < bufferSize; i++) {
        const t = i / bufferSize;
        const decay = Math.pow(1 - t, 2.2);
        data[i] = (Math.random() * 2 - 1) * decay * 0.18;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(700, now + duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.28, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start(now);
      source.stop(now + duration);
    } catch {
      // Browser may block audio until a user gesture. Ignore silently.
    }
  }

  function applySettings() {
    document.body.classList.toggle("dark", !!state.settings.dark);
    els.themeBtn.textContent = state.settings.dark ? "☀" : "☾";
    els.soundBtn.textContent = state.settings.sound ? "🔊" : "🔇";
    els.zoomRange.value = state.settings.zoom;
    document.documentElement.style.setProperty("--scale", String(state.settings.zoom / 100));
  }

  function setZoom(value) {
    state.settings.zoom = Math.max(75, Math.min(135, Number(value)));
    applySettings();
    saveSettings();
  }

  async function rebuildOnResize() {
    if (!state.currentBook || !state.pdfDoc || els.readerScreen.classList.contains("hidden")) return;
    const savedIndex = state.currentPageIndex;
    state.currentBook.lastPageIndex = savedIndex;
    await loadPDFBook(state.currentBook);
  }

  window.addEventListener("resize", () => {
    clearTimeout(state.resizeTimer);
    state.resizeTimer = setTimeout(rebuildOnResize, 500);
  });

  els.uploadHomeBtn.addEventListener("click", () => els.pdfInput.click());
  els.uploadReaderBtn.addEventListener("click", () => els.pdfInput.click());
  els.pdfInput.addEventListener("change", (e) => handlePDFFile(e.target.files?.[0]));

  els.continueBtn.addEventListener("click", () => {
    if (state.meta.lastBookId) openSavedBook(state.meta.lastBookId);
  });

  els.homeBtn.addEventListener("click", async () => {
    await saveProgressNow();
    showHome();
  });

  els.clearLibraryBtn.addEventListener("click", async () => {
    if (!confirm("Delete all locally saved books from this browser?")) return;
    await idbClear();
    state.meta = { lastBookId: null, books: [] };
    saveMeta();
    renderLibrary();
  });

  els.nextBtn.addEventListener("click", nextPage);
  els.tapNext.addEventListener("click", nextPage);
  els.prevBtn.addEventListener("click", prevPage);
  els.tapPrev.addEventListener("click", prevPage);
  els.firstBtn.addEventListener("click", firstPage);
  els.lastBtn.addEventListener("click", lastPage);

  els.zoomRange.addEventListener("input", (e) => setZoom(e.target.value));
  els.zoomInBtn.addEventListener("click", () => setZoom(state.settings.zoom + 5));
  els.zoomOutBtn.addEventListener("click", () => setZoom(state.settings.zoom - 5));

  els.soundBtn.addEventListener("click", () => {
    state.settings.sound = !state.settings.sound;
    applySettings();
    saveSettings();
  });

  els.themeBtn.addEventListener("click", () => {
    state.settings.dark = !state.settings.dark;
    applySettings();
    saveSettings();
  });

  els.fullscreenBtn.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      alert("Fullscreen is not available in this browser.");
    }
  });

  window.addEventListener("keydown", (e) => {
    if (els.readerScreen.classList.contains("hidden")) return;
    if (e.key === "ArrowRight") nextPage();
    if (e.key === "ArrowLeft") prevPage();
  });

  window.addEventListener("pagehide", () => {
    if (!state.currentBook) return;
    state.currentBook.lastPageIndex = state.currentPageIndex;
    addOrUpdateMeta(state.currentBook);
    idbPut(state.currentBook).catch(() => {});
  });

  async function init() {
    if (!window.pdfjsLib || !window.St) {
      alert("Required libraries did not load. Please check internet and reload.");
      return;
    }

    state.db = await openDB();
    applySettings();
    renderLibrary();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  init().catch(err => {
    console.error(err);
    alert("App failed to start. Please reload.");
  });
})();
