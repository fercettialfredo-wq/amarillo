const PROXY_URL = "https://proxybiometrico-ftb9f3d8bsd2e6dy.mexicocentral-01.azurewebsites.net/api/proxybiometrico";
const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/";
const COOLDOWN_MS = 60000;
const OVERLAY_DURATION_MS = 4000;
const MATCH_THRESHOLD = 0.52;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const GEOCERCAS = [
  { nombre: "Residencial Loma de Bosque", lat: 19.3926, lng: -99.2768, radio: 150 },
  { nombre: "Residencial Gardenias", lat: 19.3928, lng: -99.2765, radio: 150 },
  { nombre: "Bodega Black", lat: 19.4435, lng: -99.2125, radio: 150 },
  { nombre: "Condesa (Chilpancingo 39)", lat: 19.4085, lng: -99.1695, radio: 150 },
  { nombre: "Oficinas Polanco (Enrique Wallon)", lat: 19.4302, lng: -99.1818, radio: 150 },
  { nombre: "Fuente de Molinos 40", lat: 19.4235, lng: -99.2395, radio: 150 },
  { nombre: "Residencial San Isidro", lat: 19.4832, lng: -99.2138, radio: 150 },
  { nombre: "Industria Textil 12 Ambulancias", lat: 19.4678, lng: -99.2362, radio: 150 },
  { nombre: "Casa Chapultepec", lat: 19.4106, lng: -99.1878, radio: 150 },
  { nombre: "Corporativo Llevell Polanco", lat: 19.4407, lng: -99.2008, radio: 150 },
  { nombre: "Corporativo Insurgentes", lat: 19.3736, lng: -99.1778, radio: 150 },
  { nombre: "Residencial SEI", lat: 19.3948, lng: -99.2862, radio: 180 },
  { nombre: "Residencial Anáhuac", lat: 19.4032, lng: -99.2665, radio: 180 },
  { nombre: "Isola Infinito", lat: 19.3592, lng: -99.2745, radio: 180 },
  { nombre: "La Cima Veracruz", lat: 19.3568, lng: -99.2985, radio: 180 },
  { nombre: "Oficina Group Ravens", lat: 19.3812, lng: -99.1886, radio: 150 }
];

const STORAGE_PERSONAL = "ravens_personal_cache_v1";
const STORAGE_LAST_SYNC = "ravens_last_personal_sync_v1";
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
    syncOfflineQueue();
    if (shouldRefreshDaily()) {
      checkForAppUpdate();
      refreshPersonalFromServer();
    }
  });
  window.addEventListener("offline", updateNetworkUI);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && navigator.onLine) {
      syncOfflineQueue();
      if (shouldRefreshDaily()) {
        checkForAppUpdate();
        refreshPersonalFromServer();
      }
    }
  });

  startGPS();
  await startCamera();
  await loadModels();
  await loadPersonal();
  syncOfflineQueue();
  startScanLoop();

  setInterval(() => {
    if (navigator.onLine) {
      checkForAppUpdate();
      refreshPersonalFromServer();
      syncOfflineQueue();
    }
  }, ONE_DAY_MS);
});

function shouldRefreshDaily() {
  const lastSync = Number(localStorage.getItem(STORAGE_LAST_SYNC) || "0");
  return Date.now() - lastSync >= ONE_DAY_MS;
}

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
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
  );
}

function getFreshCoords() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(currentCoords);
      return;
    }

    let settled = false;
    const fallbackTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(currentCoords);
      }
    }, 4000);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const punto = detectGeocerca(lat, lng);
        currentCoords = { lat, lng, puntoServicio: punto };
        gpsStatus.textContent = punto;
        resolve(currentCoords);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        resolve(currentCoords);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 4000 }
    );
  });
}

function detectGeocerca(lat, lng) {
  let closestName = "Fuera de geocerca";
  let closestDist = Infinity;

  for (const g of GEOCERCAS) {
    const dist = distanceMeters(lat, lng, g.lat, g.lng);
    if (dist <= g.radio && dist < closestDist) {
      closestDist = dist;
      closestName = g.nombre;
    }
  }

  return closestName;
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

  if (navigator.onLine && (!cached || shouldRefreshDaily())) {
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
      localStorage.setItem(STORAGE_LAST_SYNC, String(Date.now()));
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
    const vectorRaw = item.VectorFacial || item.vectorFacial || item.vector;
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
  scanBanner.textContent = "Verificando ubicación GPS...";
  const coords = await getFreshCoords();

  const fechaHora = new Date().toISOString();
  const horaLocal = new Date().toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit"
  });

  const payloadBase = {
    accion: "REGISTRAR_ASISTENCIA",
    nombre: person.nombre,
    nss: person.nss,
    puntoServicio: coords.puntoServicio,
    latitud: coords.lat,
    longitud: coords.lng,
    fechaHora
  };

  const hashSHA256 = await sha256(
    `${payloadBase.nss}|${payloadBase.fechaHora}|${payloadBase.latitud}|${payloadBase.longitud}|${payloadBase.puntoServicio}`
  );
  const payload = { ...payloadBase, hashSHA256 };

  showSuccessOverlay(person.nombre, `${horaLocal} • ${coords.puntoServicio}`);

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
    puntoServicio: coords.puntoServicio,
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
