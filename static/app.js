const el = (id) => document.getElementById(id);

const form = el("searchForm");
const fileInput = el("fileInput");
const fileName = el("fileName");
const searchBtn = el("searchBtn");
const clearBtn = el("clearBtn");
const statusEl = el("status");
const previewEl = el("preview");
const resultsEl = el("results");
const metaEl = el("meta");
const downloadBtn = el("downloadBtn");
const loadingEl = el("loading");

const startCameraBtn = el("startCameraBtn");
const captureBtn = el("captureBtn");
const stopCameraBtn = el("stopCameraBtn");
const videoEl = el("video");
const canvasEl = el("canvas");

let mediaStream = null;
let lastMatches = [];

function setLoading(isLoading) {
  if (!loadingEl) return;
  loadingEl.classList.toggle("show", Boolean(isLoading));
  loadingEl.setAttribute("aria-hidden", isLoading ? "false" : "true");
}

function renderSkeleton(count = 8) {
  resultsEl.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const sk = document.createElement("div");
    sk.className = "skeleton";
    const shimmer = document.createElement("div");
    shimmer.className = "shimmer";
    const bar1 = document.createElement("div");
    bar1.className = "bar";
    const bar2 = document.createElement("div");
    bar2.className = "bar small";
    sk.appendChild(shimmer);
    sk.appendChild(bar1);
    sk.appendChild(bar2);
    frag.appendChild(sk);
  }
  resultsEl.appendChild(frag);
}

function setStatus(text, kind) {
  statusEl.textContent = text || "";
  statusEl.classList.remove("error", "ok");
  if (kind) statusEl.classList.add(kind);
}

async function stopCamera() {
  if (mediaStream) {
    for (const t of mediaStream.getTracks()) t.stop();
  }
  mediaStream = null;
  videoEl.srcObject = null;
  videoEl.pause?.();
  captureBtn.disabled = true;
  stopCameraBtn.disabled = true;
}

async function startCamera() {
  try {
    await stopCamera();
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false,
    });
    videoEl.srcObject = mediaStream;
    await videoEl.play();
    captureBtn.disabled = false;
    stopCameraBtn.disabled = false;
    setStatus("Camera ready.");
  } catch (err) {
    setStatus("Could not access camera (permission denied or not available).", "error");
    await stopCamera();
  }
}

async function searchBlob(blob, filename) {
  setBusy(true);
  clearResults();
  setStatus("Searching…");
  setLoading(true);
  renderSkeleton();

  try {
    const fd = new FormData();
    fd.append("file", blob, filename);

    const res = await fetch("/api/search", {
      method: "POST",
      body: fd,
    });

    const isJson = (res.headers.get("content-type") || "").includes(
      "application/json"
    );

    const body = isJson ? await res.json() : null;

    if (!res.ok) {
      const detail = body?.detail || `HTTP ${res.status}`;
      setStatus(detail, "error");
      return;
    }

    renderMatches(body);
    setStatus("Done.", "ok");
  } catch (err) {
    setStatus("Request failed.", "error");
  } finally {
    setBusy(false);
    setLoading(false);
  }
}

function clearResults() {
  resultsEl.innerHTML = "";
  metaEl.textContent = "";
  downloadBtn.disabled = true;
  lastMatches = [];
}

function setBusy(busy) {
  searchBtn.disabled = busy || !fileInput.files?.length;
  clearBtn.disabled = busy;
  fileInput.disabled = busy;
  startCameraBtn.disabled = busy;
  captureBtn.disabled = busy || !mediaStream;
  stopCameraBtn.disabled = busy || !mediaStream;
  downloadBtn.disabled = busy || !lastMatches.length;
}

function renderMatches(payload) {
  clearResults();
  const count = payload?.count ?? 0;
  const threshold = payload?.threshold;
  metaEl.textContent = `Found ${count} match(es) (threshold ${threshold})`;

  const matches = payload?.matches || [];
  if (!matches.length) return;

  lastMatches = matches;
  downloadBtn.disabled = false;

  const frag = document.createDocumentFragment();
  for (const m of matches) {
    const card = document.createElement("div");
    card.className = "card";

    const img = document.createElement("img");
    img.loading = "lazy";
    img.src = m.url;
    img.alt = m.image;

    const cap = document.createElement("div");
    cap.className = "cap";

    const name = document.createElement("div");
    name.className = "name";
    name.textContent = m.image;

    const score = document.createElement("div");
    score.className = "score";
    score.textContent = `similarity: ${Number(m.similarity).toFixed(4)}`;

    cap.appendChild(name);
    cap.appendChild(score);
    card.appendChild(img);
    card.appendChild(cap);

    frag.appendChild(card);
  }

  resultsEl.appendChild(frag);
}

fileInput.addEventListener("change", () => {
  clearResults();
  setStatus("");

  const file = fileInput.files?.[0];
  if (!file) {
    fileName.textContent = "No file selected";
    previewEl.style.display = "none";
    previewEl.src = "";
    searchBtn.disabled = true;
    clearBtn.disabled = true;
    return;
  }

  fileName.textContent = file.name;
  searchBtn.disabled = false;
  clearBtn.disabled = false;

  const url = URL.createObjectURL(file);
  previewEl.src = url;
  previewEl.style.display = "block";
});

clearBtn.addEventListener("click", () => {
  form.reset();
  fileName.textContent = "No file selected";
  previewEl.style.display = "none";
  previewEl.src = "";
  clearResults();
  setStatus("");
  searchBtn.disabled = true;
  clearBtn.disabled = true;
  stopCamera();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const file = fileInput.files?.[0];
  if (!file) return;

  await searchBlob(file, file.name);
});

startCameraBtn.addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("Camera not supported in this browser.", "error");
    return;
  }
  await startCamera();
});

stopCameraBtn.addEventListener("click", async () => {
  await stopCamera();
  setStatus("Camera stopped.");
});

captureBtn.addEventListener("click", async () => {
  if (!mediaStream) return;

  const w = videoEl.videoWidth || 1280;
  const h = videoEl.videoHeight || 720;

  canvasEl.width = w;
  canvasEl.height = h;
  const ctx = canvasEl.getContext("2d");
  ctx.drawImage(videoEl, 0, 0, w, h);

  canvasEl.toBlob(async (blob) => {
    if (!blob) {
      setStatus("Could not capture image.", "error");
      return;
    }

    const previewUrl = URL.createObjectURL(blob);
    previewEl.src = previewUrl;
    previewEl.style.display = "block";
    fileName.textContent = "captured-selfie.jpg";
    searchBtn.disabled = true;
    clearBtn.disabled = false;

    await searchBlob(blob, "captured-selfie.jpg");
  }, "image/jpeg", 0.92);
});

downloadBtn.addEventListener("click", async () => {
  if (!lastMatches.length) return;

  setStatus("Preparing download…");
  downloadBtn.disabled = true;

  try {
    const images = lastMatches.map((m) => m.image);
    const res = await fetch("/api/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images }),
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        detail = body?.detail || detail;
      } catch (_) {}
      setStatus(detail, "error");
      return;
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "matches.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatus("Download started.", "ok");
  } catch (err) {
    setStatus("Download failed.", "error");
  } finally {
    downloadBtn.disabled = !lastMatches.length;
  }
});

window.addEventListener("beforeunload", () => {
  stopCamera();
});
