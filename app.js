const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/";
const STORAGE_EMPLOYEES = "ravens_access_employees_v2";
const STORAGE_LOGS = "ravens_access_logs_v2";
const MATCH_THRESHOLD = 0.5;
const SCAN_COOLDOWN_MS = 10000;

let modelsReady = false;
let mediaStream = null;
let selectedTipo = "ENTRADA";
let currentLocation = { lat: null, lng: null };
let lastCheckTimestamps = {};

const modelStatusEl = document.getElementById("modelStatus");
const liveClockEl = document.getElementById("liveClock");
const gpsStatusEl = document.getElementById("gpsStatus");
const videoChecador = document.getElementById("videoChecador");
const checadorStage = document.getElementById("checadorStage");
const checadorHint = document.getElementById("checadorHint");
const scanBanner = document.getElementById("scanBanner");
const bannerTitle = document.getElementById("bannerTitle");
const bannerSub = document.getElementById("bannerSub");
const lastCheckBox = document.getElementById("lastCheckBox");
const puntoSelect = document.getElementById("checadorPunto");

document.addEventListener("DOMContentLoaded", () => {
  startClock();
  initMovementButtons();
  initGps();
  bootChecador();
});

function startClock() {
  const update = () => {
    liveClockEl.textContent = new Date().toLocaleTimeString("es-MX", {
      hour12: false
    });
  };
  update();
  setInterval(update, 1000);
}

function initMovementButtons() {
  const buttons = document.querySelectorAll(".move-btn");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      selectedTipo = btn.dataset.tipo;
    });
  });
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
  await loadModels();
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
    modelStatusEl.textContent = "Sin cámara";
    modelStatusEl.className = "status-pill error";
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
    modelStatusEl.textContent = "IA Lista";
    modelStatusEl.className = "status-pill ready";
  } catch {
    modelStatusEl.textContent = "Error IA";
    modelStatusEl.className = "status-pill error";
    checadorHint.textContent = "No se pudo cargar la IA facial";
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
    checadorHint.textContent = "Rostro detectado · Sin base de personal";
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
    await registerAttendance(bestMatch, lowestDistance);
  } else {
    checadorHint.textContent = "Rostro no reconocido";
  }
}

async function registerAttendance(employee, distance) {
  const punto = puntoSelect.value;
  const fechaIso = new Date().toISOString();
  const horaLocal = new Date(fechaIso).toLocaleTimeString("es-MX", { hour12: false });
  const confianza = Math.max(0, Math.round((1 - distance) * 100));

  const payload = `${employee.nss}|${selectedTipo}|${punto}|${fechaIso}|${currentLocation.lat},${currentLocation.lng}`;
  const hash = await generateSha256(payload);

  const logs = getLogs();
  logs.unshift({
    id: `LOG-${Date.now()}`,
    nombre: employee.nombre,
    nss: employee.nss,
    movimiento: selectedTipo,
    punto,
    fecha: fechaIso,
    lat: currentLocation.lat,
    lng: currentLocation.lng,
    confianza,
    hash
  });

  localStorage.setItem(STORAGE_LOGS, JSON.stringify(logs));

  checadorHint.textContent = `${selectedTipo} registrada`;
  bannerTitle.textContent = `${employee.nombre} · ${selectedTipo}`;
  bannerSub.textContent = `${horaLocal} · ${punto} · Confianza ${confianza}%`;
  scanBanner.classList.remove("hidden");

  lastCheckBox.innerHTML = `
    <strong>Último registro:</strong> ${escapeHtml(employee.nombre)} (${escapeHtml(employee.nss)})<br>
    ${selectedTipo} · ${horaLocal} · ${escapeHtml(punto)}<br>
    Hash: ${hash.slice(0, 16)}...
  `;

  setTimeout(() => {
    scanBanner.classList.add("hidden");
  }, 4000);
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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
