const PROXY_URL = "https://proxybiometrico-ftb9f3d8bsd2e6dy.mexicocentral-01.azurewebsites.net/api/proxybiometrico";
const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/";
const COOLDOWN_MS = 60000;
const OVERLAY_DURATION_MS = 4000;
const MATCH_THRESHOLD = 0.52;
const UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000;

const GEOCERCAS = [
  { nombre: "Punto 01 - Corporativo", lat: 19.3573, lng: -99.1621, radio: 120 },
  { nombre: "Punto 02 - Gardenias", lat: 19.3420, lng: -99.1800, radio: 120 },
  { nombre: "Punto 03 - Fuente Azul", lat: 19.3500, lng: -99.1700, radio: 120 },
  { nombre: "Punto 04 - Único Coyoacán", lat: 19.3467, lng: -99.1617, radio: 120 },
  { nombre: "Punto 05 - Residencial SEI", lat: 19.3600, lng: -99.1900, radio: 120 },
  { nombre: "Punto 06 - Bosque Real", lat: 19.4200, lng: -99.2800, radio: 150 },
  { nombre: "Punto 07 - Hacienda el Ciervo", lat: 19.4050, lng: -99.2750, radio: 150 },
  { nombre: "Punto 08 - Residencial Isola", lat: 19.3700, lng: -99.2100, radio: 150 }
];

const STORAGE_PERSONAL = "ravens_personal_cache_v1";
const STORAGE_HISTORY = "ravens_history_v1";
const STORAGE_QUEUE = "ravens_offline_queue_v1";

const video = document.getElementById("video");
const faceGuide = document.getElementById("faceGuide");
const scanBanner = document.getElementById("scanBanner");
const gpsStatus = document.getElementById("gpsStatus");
const netDot = document.getElementById("netDot");
const liveClock = document.getElementById("liveClock");
const personalCount = document.getElementById("personalCount");
const historyList = document.getElementById("historyList");
const pendingBadge = document.getElementById("pendingBadge");
const successOverlay = document.getElementById("successOverlay");
const overlayName = document.getElementById("overlayName");
const overlayMeta = document.getElementById("overlayMeta");

let faceMatcher = null;
let personalMap = new Map();
let currentCoords = { lat: 0, lng: 0, puntoServicio: "Sin GPS" };
let isPaused = false;
let isSyncing = false;
let lastScanByNss = new Map();
let swRegistration = null;
let isReloadingForUpdate = false;

window.addEventListener("DOMContentLoaded", async () => {
  setupAutoUpdate();
  startClock();
  updateNetworkUI();
  renderHistory();
  updatePendingBadge();

  window.addEventListener("online", () => {
    updateNetworkUI();
    checkForAppUpdate();
    syncOfflineQueue();
    refreshPersonalFromServer();
  });
  window.addEventListener("offline", updateNetworkUI);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && navigator.onLine) {
      checkForAppUpdate();
      syncOfflineQueue();
    }
  });

  startGPS();
  await startCamera();
  await loadModels();
  await loadPersonal();
  syncOfflineQueue();
  startScanLoop();
});

function setupAutoUpdate() {
  if (!("serviceWorker" in navigator)) return;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (isReloadingForUpdate) return;
    isReloadingForUpdate = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register("sw.js", { updateViaCache: "none" })
    .then((reg) => {
      swRegistration = reg;
      if (reg.waiting) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
      }
      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            newWorker.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });
      setInterval(checkForAppUpdate, UPDATE_CHECK_INTERVAL_MS);
    })
    .catch(() => {});
}

function checkForAppUpdate() {
  if (swRegistration && navigator.onLine) {
    swRegistration.update().catch(() => {});
  }
}

function startClock() {
  const tick = () => {
    liveClock.textContent = new Date().toLocaleTimeString("es-MX", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  };
  tick();
  setInterval(tick, 1000);
}

function updateNetworkUI() {
  netDot.classList.toggle("offline", !navigator.onLine);
}

function startGPS() {
  if (!navigator.geolocation) {
    gpsStatus.textContent = "GPS no disponible";
    return;
  }

  navigator.geolocation.watchPosition(
    (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const punto = detectGeocerca(lat, lng);
      currentCoords = { lat, lng, puntoServicio: punto };
      gpsStatus.textContent = punto;
    },
    () => {
      gpsStatus.textContent = "Activa el GPS";
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
  );
}

function detectGeocerca(lat, lng) {
  for (const g of GEOCERCAS) {
    if (distanceMeters(lat, lng, g.lat, g.lng) <= g.radio) {
      return g.nombre;
    }
  }
  return "Fuera de geocerca";
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 800 } },
      audio: false
    });
    video.srcObject = stream;
    scanBanner.textContent = "Cargando reconocimiento facial...";
  } catch {
    scanBanner.textContent = "Permite el acceso a la cámara";
  }
}

async function loadModels() {
  try {
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
  } catch {
    scanBanner.textContent = "Conéctate una vez para descargar modelos";
  }
}

async function loadPersonal() {
  const cached = localStorage.getItem(STORAGE_PERSONAL);
  if (cached) {
    try {
      applyPersonalList(JSON.parse(cached));
    } catch {}
  }

  if (navigator.onLine) {
    await refreshPersonalFromServer();
  }
}

async function refreshPersonalFromServer() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "GET_PERSONAL" }),
      signal: controller.signal
    });
    const json = await res.json();
    const raw = Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [];
    if (raw.length > 0) {
      localStorage.setItem(STORAGE_PERSONAL, JSON.stringify(raw));
      applyPersonalList(raw);
    }
  } catch {
  } finally {
    clearTimeout(timer);
  }
}

function applyPersonalList(list) {
  const labeledDescriptors = [];
  personalMap.clear();

  for (const item of list) {
    const nombre = item.Nombre || item.nombre || item.Title;
    const nss = String(item.NSS || item.nss || "").trim();
    const vectorRaw = item.VectorFacial || item.vectorFacial;
    if (!nombre || !nss || !vectorRaw) continue;

    try {
      const arr = typeof vectorRaw === "string" ? JSON.parse(vectorRaw) : vectorRaw;
      if (Array.isArray(arr) && arr.length === 128) {
        labeledDescriptors.push(new faceapi.LabeledFaceDescriptors(nss, [new Float32Array(arr)]));
        personalMap.set(nss, { nombre, nss });
      }
    } catch {}
  }

  if (labeledDescriptors.length > 0) {
    faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, MATCH_THRESHOLD);
    personalCount.textContent = `${labeledDescriptors.length} guardias activos`;
    if (!isPaused) scanBanner.textContent = "Coloca tu cara dentro del círculo";
  } else {
    personalCount.textContent = "0 guardias cargados";
    scanBanner.textContent = "Sin personal registrado";
  }
}

function startScanLoop() {
  setInterval(async () => {
    if (isPaused || !faceMatcher || video.readyState < 2) return;

    const detection = await faceapi
      .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor();

    if (!detection) {
      faceGuide.classList.remove("active");
      scanBanner.textContent = "Coloca tu cara dentro del círculo";
      return;
    }

    faceGuide.classList.add("active");
    const match = faceMatcher.findBestMatch(detection.descriptor);

    if (match.label === "unknown") {
      scanBanner.textContent = "Rostro no reconocido";
      return;
    }

    const now = Date.now();
    const lastTime = lastScanByNss.get(match.label) || 0;
    if (now - lastTime < COOLDOWN_MS) {
      const person = personalMap.get(match.label);
      scanBanner.textContent = `${person ? person.nombre : "Guardia"} ya registró hace un momento`;
      return;
    }

    lastScanByNss.set(match.label, now);
    const person = personalMap.get(match.label);
    if (person) {
      await handleAttendance(person);
    }
  }, 700);
}

async function handleAttendance(person) {
  isPaused = true;
  const fechaHora = new Date().toISOString();
  const horaLocal = new Date().toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit"
  });

  const payloadBase = {
    accion: "REGISTRAR_ASISTENCIA",
    nombre: person.nombre,
    nss: person.nss,
    puntoServicio: currentCoords.puntoServicio,
    latitud: String(currentCoords.lat),
    longitud: String(currentCoords.lng),
    fechaHora
  };

  const hashSHA256 = await sha256(
    `${payloadBase.nss}|${payloadBase.fechaHora}|${payloadBase.latitud}|${payloadBase.longitud}|${payloadBase.puntoServicio}`
  );
  const payload = { ...payloadBase, hashSHA256 };

  showSuccessOverlay(person.nombre, `${horaLocal} • ${currentCoords.puntoServicio}`);

  let synced = false;
  if (navigator.onLine) {
    synced = await sendToProxy(payload);
  }

  if (!synced) {
    enqueueOffline(payload);
  }

  addHistoryEntry({
    id: fechaHora + person.nss,
    nombre: person.nombre,
    hora: horaLocal,
    puntoServicio: currentCoords.puntoServicio,
    synced
  });

  setTimeout(() => {
    successOverlay.hidden = true;
    faceGuide.classList.remove("active");
    scanBanner.textContent = "Coloca tu cara dentro del círculo";
    isPaused = false;
  }, OVERLAY_DURATION_MS);
}

function showSuccessOverlay(nombre, meta) {
  overlayName.textContent = nombre;
  overlayMeta.textContent = meta;
  successOverlay.hidden = false;
  playSuccessBeep();
  if (navigator.vibrate) navigator.vibrate([150, 60, 150]);
}

function playSuccessBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {}
}

async function sendToProxy(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const json = await res.json();
    return res.ok && json.success;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function enqueueOffline(payload) {
  const queue = JSON.parse(localStorage.getItem(STORAGE_QUEUE) || "[]");
  queue.push(payload);
  localStorage.setItem(STORAGE_QUEUE, JSON.stringify(queue));
  updatePendingBadge();
}

async function syncOfflineQueue() {
  if (!navigator.onLine || isSyncing) return;
  const queue = JSON.parse(localStorage.getItem(STORAGE_QUEUE) || "[]");
  if (queue.length === 0) return;

  isSyncing = true;
  const remaining = [];
  for (const item of queue) {
    const ok = await sendToProxy(item);
    if (!ok) remaining.push(item);
  }

  localStorage.setItem(STORAGE_QUEUE, JSON.stringify(remaining));
  updatePendingBadge();
  if (remaining.length === 0) {
    markAllHistorySynced();
  }
  isSyncing = false;
}

function updatePendingBadge() {
  const queue = JSON.parse(localStorage.getItem(STORAGE_QUEUE) || "[]");
  if (queue.length > 0) {
    pendingBadge.textContent = `${queue.length} pendientes`;
    pendingBadge.hidden = false;
  } else {
    pendingBadge.hidden = true;
  }
}

function addHistoryEntry(entry) {
  const list = JSON.parse(localStorage.getItem(STORAGE_HISTORY) || "[]");
  list.unshift(entry);
  localStorage.setItem(STORAGE_HISTORY, JSON.stringify(list.slice(0, 15)));
  renderHistory();
}

function markAllHistorySynced() {
  const list = JSON.parse(localStorage.getItem(STORAGE_HISTORY) || "[]").map((item) => ({
    ...item,
    synced: true
  }));
  localStorage.setItem(STORAGE_HISTORY, JSON.stringify(list));
  renderHistory();
}

function renderHistory() {
  const list = JSON.parse(localStorage.getItem(STORAGE_HISTORY) || "[]");
  if (list.length === 0) {
    historyList.innerHTML = `<li class="empty">Sin registros en este dispositivo.</li>`;
    return;
  }

  historyList.innerHTML = list
    .map(
      (item) => `
      <li class="history-item">
        <div class="history-main">
          <span class="history-name">${escapeHtml(item.nombre)}</span>
          <span class="history-sub">${escapeHtml(item.hora)} • ${escapeHtml(item.puntoServicio)}</span>
        </div>
        <span class="history-status ${item.synced ? "ok" : "pending"}">
          ${item.synced ? "Guardado" : "Pendiente"}
        </span>
      </li>`
    )
    .join("");
}

async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
