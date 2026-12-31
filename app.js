const LOGIC_APP_URL = "https://prod-13.mexicocentral.logic.azure.com:443/workflows/b9c72600a3b64e03b0e34f8ee930ca61/triggers/manual/paths/invoke?api-version=2016-10-01&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=lrTvcgAaPbt0_JSfG_A5ZnASOJP7tc3erTd0BRm4Iow";
const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/";
const STORAGE_EMPLOYEES = "ravens_access_employees_v3";
const STORAGE_LOGS = "ravens_access_logs_v3";
const STORAGE_QUEUE = "ravens_access_pending_queue_v1";
const MATCH_THRESHOLD = 0.5;
const SCAN_COOLDOWN_MS = 10000;
const DEFAULT_RADIUS_METERS = 150;

const GEOCERCAS = [
  { nombre: "Punto 01 - Corporativo", lat: 19.432608, lng: -99.133209, radio: 150 },
  { nombre: "Punto 02 - Gardenias", lat: 19.350000, lng: -99.200000, radio: 150 },
  { nombre: "Punto 03 - Fuente Azul", lat: 19.360000, lng: -99.210000, radio: 150 },
  { nombre: "Punto 04 - Único Coyoacán", lat: 19.346700, lng: -99.161700, radio: 150 },
  { nombre: "Punto 05 - Residencial SEI", lat: 19.370000, lng: -99.220000, radio: 150 },
  { nombre: "Punto 06 - Bosque Real", lat: 19.423000, lng: -99.293000, radio: 200 },
  { nombre: "Punto 07 - Hacienda el Ciervo", lat: 19.399000, lng: -99.286000, radio: 150 },
  { nombre: "Punto 08 - Residencial Isola", lat: 19.380000, lng: -99.230000, radio: 150 }
];

let modelsReady = false;
let mediaStream = null;
let currentLocation = { lat: null, lng: null };
let lastCheckTimestamps = {};
let isSyncingQueue = false;

const liveClockEl = document.getElementById("liveClock");
const gpsStatusEl = document.getElementById("gpsStatus");
const videoChecador = document.getElementById("videoChecador");
const checadorStage = document.getElementById("checadorStage");
const checadorHint = document.getElementById("checadorHint");
const scanBanner = document.getElementById("scanBanner");
const bannerTitle = document.getElementById("bannerTitle");
const bannerSub = document.getElementById("bannerSub");
const lastCheckBox = document.getElementById("lastCheckBox");

document.addEventListener("DOMContentLoaded", () => {
  registerServiceWorker();
  startClock();
  initGps();
  bootChecador();

  window.addEventListener("online", () => {
    syncEmployeesFromServer();
    flushOfflineQueue();
  });

  setInterval(flushOfflineQueue, 30000);
});

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function startClock() {
  const update = () => {
    liveClockEl.textContent = new Date().toLocaleTimeString("es-MX", {
      hour12: false
    });
  };
  update();
  setInterval(update, 1000);
}

function initGps() {
  if (!("geolocation" in navigator)) {
    gpsStatusEl.textContent = "GPS: No disponible";
    return;
  }

  navigator.geolocation.watchPosition(
    (pos) => {
      currentLocation = {
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6))
      };
      gpsStatusEl.textContent = `GPS: ${currentLocation.lat}, ${currentLocation.lng}`;
      gpsStatusEl.classList.add("ok");
    },
    () => {
      gpsStatusEl.textContent = "GPS: Sin permiso";
      gpsStatusEl.classList.remove("ok");
    },
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 }
  );
}

async function bootChecador() {
  await startCamera();
  await Promise.all([loadModels(), syncEmployeesFromServer()]);
  flushOfflineQueue();
  setInterval(processFrame, 450);
}

async function startCamera() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 800 }
      },
      audio: false
    });
    videoChecador.srcObject = mediaStream;
  } catch {
    checadorHint.textContent = "Permite el acceso a la cámara";
  }
}

async function loadModels() {
  try {
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    modelsReady = true;
    checadorHint.textContent = "Coloca tu rostro dentro de la silueta";
  } catch {
    checadorHint.textContent = "Error al iniciar reconocimiento";
  }
}

async function syncEmployeesFromServer() {
  if (!LOGIC_APP_URL || LOGIC_APP_URL.includes("PEGA_AQUI")) return;
  try {
    const res = await fetch(LOGIC_APP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "GET_PERSONAL" })
    });
    if (!res.ok) return;

    const rawList = await res.json();
    if (!Array.isArray(rawList)) return;

    const parsed = rawList
      .map((item) => {
        let descriptor = null;
        try {
          descriptor = typeof item.vector === "string" ? JSON.parse(item.vector) : item.vector;
        } catch {
          descriptor = null;
        }
        if (!Array.isArray(descriptor) || descriptor.length === 0) return null;
        return {
          id: String(item.id || item.nss),
          nombre: String(item.nombre || "").trim(),
          nss: String(item.nss || "").trim(),
          descriptor
        };
      })
      .filter(Boolean);

    localStorage.setItem(STORAGE_EMPLOYEES, JSON.stringify(parsed));
  } catch {
    // Si no hay internet, sigue usando el caché local sin interrumpir
  }
}

async function processFrame() {
  if (!modelsReady || !mediaStream || videoChecador.readyState < 2) return;

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.5
  });

  const detection = await faceapi
    .detectSingleFace(videoChecador, options)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) {
    checadorStage.classList.remove("face-detected");
    checadorHint.textContent = "Coloca tu rostro dentro de la silueta";
    return;
  }

  checadorStage.classList.add("face-detected");

  const employees = getEmployees();
  if (employees.length === 0) {
    checadorHint.textContent = "Rostro detectado · Sin personal cargado";
    return;
  }

  let bestMatch = null;
  let lowestDistance = 1;

  for (const emp of employees) {
    const storedVector = new Float32Array(emp.descriptor);
    const distance = faceapi.euclideanDistance(detection.descriptor, storedVector);
    if (distance < lowestDistance) {
      lowestDistance = distance;
      bestMatch = emp;
    }
  }

  if (bestMatch && lowestDistance <= MATCH_THRESHOLD) {
    const now = Date.now();
    const lastTime = lastCheckTimestamps[bestMatch.id] || 0;

    if (now - lastTime < SCAN_COOLDOWN_MS) {
      checadorHint.textContent = `Reconocido: ${bestMatch.nombre}`;
      return;
    }

    lastCheckTimestamps[bestMatch.id] = now;
    await registerAttendance(bestMatch);
  } else {
    checadorHint.textContent = "Rostro no reconocido";
  }
}

async function registerAttendance(employee) {
  const fechaIso = new Date().toISOString();
  const horaLocal = new Date(fechaIso).toLocaleTimeString("es-MX", { hour12: false });
  const lat = currentLocation.lat ?? 0;
  const lng = currentLocation.lng ?? 0;
  const puntoServicio = resolveGeofence(currentLocation.lat, currentLocation.lng);

  const hashPayload = `${employee.nss}|${fechaIso}|${lat},${lng}|${puntoServicio}`;
  const hashSHA256 = await generateSha256(hashPayload);

  const record = {
    accion: "REGISTRAR_ASISTENCIA",
    nombre: employee.nombre,
    nss: employee.nss,
    fechaHora: fechaIso,
    latitud: lat,
    longitud: lng,
    puntoServicio,
    hashSHA256
  };

  const logs = getLogs();
  logs.unshift(record);
  localStorage.setItem(STORAGE_LOGS, JSON.stringify(logs.slice(0, 100)));

  const sent = await sendAttendanceToServer(record);
  if (!sent) {
    enqueueOffline(record);
  }

  const syncLabel = sent ? "Sincronizado" : "Guardado offline (pendiente)";
  checadorHint.textContent = "Asistencia registrada";
  bannerTitle.textContent = employee.nombre;
  bannerSub.textContent = `${horaLocal} · ${syncLabel}`;
  scanBanner.classList.remove("hidden");

  lastCheckBox.innerHTML = `
    <strong>Último registro:</strong> ${escapeHtml(employee.nombre)} (${escapeHtml(employee.nss)})<br>
    Hora: ${horaLocal} · ${syncLabel}<br>
    Hash: ${hashSHA256.slice(0, 16)}...
  `;

  setTimeout(() => {
    scanBanner.classList.add("hidden");
  }, 4000);
}

async function sendAttendanceToServer(record) {
  if (!LOGIC_APP_URL || LOGIC_APP_URL.includes("PEGA_AQUI") || !navigator.onLine) {
    return false;
  }
  try {
    const res = await fetch(LOGIC_APP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record)
    });
    return res.ok;
  } catch {
    return false;
  }
}

function enqueueOffline(record) {
  const queue = getQueue();
  queue.push(record);
  localStorage.setItem(STORAGE_QUEUE, JSON.stringify(queue));
}

async function flushOfflineQueue() {
  if (isSyncingQueue || !navigator.onLine) return;
  const queue = getQueue();
  if (queue.length === 0) return;

  isSyncingQueue = true;
  const remaining = [];

  for (const item of queue) {
    const ok = await sendAttendanceToServer(item);
    if (!ok) remaining.push(item);
  }

  localStorage.setItem(STORAGE_QUEUE, JSON.stringify(remaining));
  isSyncingQueue = false;
}

function resolveGeofence(lat, lng) {
  if (lat === null || lng === null) return "Sin GPS";
  let closestName = "Fuera de geocerca";
  let minDistance = Infinity;

  for (const site of GEOCERCAS) {
    const dist = haversineMeters(lat, lng, site.lat, site.lng);
    const radius = site.radio || DEFAULT_RADIUS_METERS;
    if (dist <= radius && dist < minDistance) {
      minDistance = dist;
      closestName = site.nombre;
    }
  }
  return closestName;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function generateSha256(text) {
  if (window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `LOCAL-${Date.now().toString(16)}`;
}

function getEmployees() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_EMPLOYEES)) || [];
  } catch {
    return [];
  }
}

function getLogs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_LOGS)) || [];
  } catch {
    return [];
  }
}

function getQueue() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_QUEUE)) || [];
  } catch {
    return [];
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
