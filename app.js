const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/";
const STORAGE_EMPLOYEES = "ravens_access_employees_v2";
const STORAGE_LOGS = "ravens_access_logs_v2";
const MATCH_THRESHOLD = 0.5;
const SCAN_COOLDOWN_MS = 10000;

const POSES = [
  { label: "Paso 1: Mira de frente", button: "Capturar Toma 1 (Frente)" },
  { label: "Paso 2: Gira leve a la izquierda ←", button: "Capturar Toma 2 (Izquierda)" },
  { label: "Paso 3: Gira leve a la derecha →", button: "Capturar Toma 3 (Derecha)" }
];

let modelsReady = false;
let activeTab = "checador";
let mediaStream = null;
let detectionTimer = null;
let currentLocation = { lat: null, lng: null };
let latestRegDetection = null;
let capturedDescriptors = [];
let lastCheckTimestamps = {};

const modelStatusEl = document.getElementById("modelStatus");
const gpsStatusEl = document.getElementById("gpsStatus");
const videoChecador = document.getElementById("videoChecador");
const videoRegistro = document.getElementById("videoRegistro");
const checadorStage = document.getElementById("checadorStage");
const registroStage = document.getElementById("registroStage");
const checadorHint = document.getElementById("checadorHint");
const scanBanner = document.getElementById("scanBanner");
const stepCounter = document.getElementById("stepCounter");
const registroPoseGuide = document.getElementById("registroPoseGuide");
const registroFaceState = document.getElementById("registroFaceState");
const btnCapturarToma = document.getElementById("btnCapturarToma");
const btnReiniciarTomas = document.getElementById("btnReiniciarTomas");
const btnGuardarEmpleado = document.getElementById("btnGuardarEmpleado");
const registroForm = document.getElementById("registroForm");
const captureCanvas = document.getElementById("captureCanvas");
const toastEl = document.getElementById("toast");

document.addEventListener("DOMContentLoaded", () => {
  initTabs();
  initGps();
  initEvents();
  renderLists();
  bootSystem();
});

async function bootSystem() {
  await startCamera();
  await loadModels();
  startDetectionLoop();
}

function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      buttons.forEach((b) => b.classList.remove("active"));
      panels.forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${activeTab}`).classList.add("active");

      attachStreamToActiveVideo();
      if (activeTab === "historial") {
        renderLists();
      }
    });
  });
}

function initEvents() {
  btnCapturarToma.addEventListener("click", handleCaptureShot);
  btnReiniciarTomas.addEventListener("click", resetCaptures);
  registroForm.addEventListener("submit", handleSaveEmployee);
  document.getElementById("btnExportarCsv").addEventListener("click", exportCsv);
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
    attachStreamToActiveVideo();
  } catch (err) {
    modelStatusEl.textContent = "Sin acceso a cámara";
    modelStatusEl.className = "status-pill error";
    showToast("Permite el acceso a la cámara para usar Ravens Access.");
  }
}

function attachStreamToActiveVideo() {
  if (!mediaStream) return;
  if (activeTab === "checador") {
    videoChecador.srcObject = mediaStream;
  } else if (activeTab === "registro") {
    videoRegistro.srcObject = mediaStream;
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
  } catch (err) {
    modelStatusEl.textContent = "Error al cargar IA";
    modelStatusEl.className = "status-pill error";
    showToast("No se pudieron cargar los modelos de reconocimiento facial.");
  }
}

function startDetectionLoop() {
  if (detectionTimer) clearInterval(detectionTimer);
  detectionTimer = setInterval(async () => {
    if (!modelsReady || !mediaStream) return;
    if (activeTab === "checador") {
      await processChecadorFrame();
    } else if (activeTab === "registro") {
      await processRegistroFrame();
    }
  }, 450);
}

async function detectSingleFace(videoEl) {
  if (!videoEl || videoEl.readyState < 2) return null;
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.5
  });
  return faceapi
    .detectSingleFace(videoEl, options)
    .withFaceLandmarks()
    .withFaceDescriptor();
}

async function processRegistroFrame() {
  if (capturedDescriptors.length >= 3) {
    registroStage.classList.add("face-detected");
    registroFaceState.textContent = "Las 3 tomas están completas";
    btnCapturarToma.disabled = true;
    return;
  }

  const detection = await detectSingleFace(videoRegistro);
  if (detection) {
    latestRegDetection = detection;
    registroStage.classList.add("face-detected");
    registroFaceState.textContent = "Rostro alineado · Listo para capturar";
    btnCapturarToma.disabled = false;
  } else {
    latestRegDetection = null;
    registroStage.classList.remove("face-detected");
    registroFaceState.textContent = "Acomoda tu rostro dentro de la silueta";
    btnCapturarToma.disabled = true;
  }
}

function handleCaptureShot() {
  if (!latestRegDetection || capturedDescriptors.length >= 3) return;

  const stepIndex = capturedDescriptors.length;
  capturedDescriptors.push(Array.from(latestRegDetection.descriptor));

  const thumbUrl = snapshotVideo(videoRegistro);
  const thumbEl = document.getElementById(`thumb${stepIndex}`);
  const slotEl = document.getElementById(`slot${stepIndex}`);
  thumbEl.src = thumbUrl;
  thumbEl.classList.remove("hidden");
  slotEl.classList.remove("active");
  slotEl.classList.add("done");

  updateCaptureUi();
  showToast(`Toma ${stepIndex + 1} de 3 capturada correctamente.`);
}

function updateCaptureUi() {
  const count = capturedDescriptors.length;

  if (count < 3) {
    stepCounter.textContent = `Toma ${count + 1} de 3`;
    registroPoseGuide.textContent = POSES[count].label;
    btnCapturarToma.textContent = POSES[count].button;
    const nextSlot = document.getElementById(`slot${count}`);
    if (nextSlot) nextSlot.classList.add("active");
    btnGuardarEmpleado.disabled = true;
    btnGuardarEmpleado.textContent = `Guardar Empleado (${count}/3 tomas)`;
  } else {
    stepCounter.textContent = "3 de 3 listas";
    registroPoseGuide.textContent = "Vector promediado listo para guardar";
    btnCapturarToma.textContent = "Capturas Completas";
    btnCapturarToma.disabled = true;
    btnGuardarEmpleado.disabled = false;
    btnGuardarEmpleado.textContent = "Guardar Empleado";
  }
}

function resetCaptures() {
  capturedDescriptors = [];
  latestRegDetection = null;

  for (let i = 0; i < 3; i++) {
    const thumbEl = document.getElementById(`thumb${i}`);
    const slotEl = document.getElementById(`slot${i}`);
    thumbEl.src = "";
    thumbEl.classList.add("hidden");
    slotEl.classList.remove("done", "active");
  }
  document.getElementById("slot0").classList.add("active");
  updateCaptureUi();
}

function averageDescriptors(descriptors) {
  const length = descriptors[0].length;
  const averaged = new Array(length).fill(0);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let j = 0; j < descriptors.length; j++) {
      sum += descriptors[j][i];
    }
    averaged[i] = sum / descriptors.length;
  }
  return averaged;
}

function handleSaveEmployee(e) {
  e.preventDefault();
  if (capturedDescriptors.length < 3) {
    showToast("Debes completar las 3 tomas antes de guardar.");
    return;
  }

  const nombre = document.getElementById("regNombre").value.trim();
  const nss = document.getElementById("regNss").value.trim();
  const tipo = document.getElementById("regTipo").value;
  const punto = document.getElementById("regPunto").value;

  if (!nombre || !nss) {
    showToast("Completa el nombre y el NSS.");
    return;
  }

  const employees = getEmployees();
  const averagedDescriptor = averageDescriptors(capturedDescriptors);
  const employee = {
    id: `EMP-${Date.now()}`,
    nombre,
    nss,
    tipo,
    punto,
    tomas: 3,
    descriptor: averagedDescriptor,
    creadoEn: new Date().toISOString()
  };

  employees.push(employee);
  localStorage.setItem(STORAGE_EMPLOYEES, JSON.stringify(employees));

  registroForm.reset();
  resetCaptures();
  renderLists();
  showToast(`${nombre} registrado con perfil facial de 3 tomas.`);
}

async function processChecadorFrame() {
  const employees = getEmployees();
  const detection = await detectSingleFace(videoChecador);

  if (!detection) {
    checadorStage.classList.remove("face-detected");
    checadorHint.textContent = "Coloca tu rostro dentro de la silueta";
    return;
  }

  checadorStage.classList.add("face-detected");

  if (employees.length === 0) {
    checadorHint.textContent = "Sin personal registrado aún";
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
  const tipo = document.getElementById("checadorTipo").value;
  const punto = document.getElementById("checadorPunto").value;
  const fechaIso = new Date().toISOString();
  const confianza = Math.max(0, Math.round((1 - distance) * 100));

  const payload = `${employee.nss}|${tipo}|${punto}|${fechaIso}|${currentLocation.lat},${currentLocation.lng}`;
  const hash = await generateSha256(payload);

  const logs = getLogs();
  logs.unshift({
    id: `LOG-${Date.now()}`,
    nombre: employee.nombre,
    nss: employee.nss,
    tipoPersonal: employee.tipo,
    movimiento: tipo,
    punto,
    fecha: fechaIso,
    lat: currentLocation.lat,
    lng: currentLocation.lng,
    confianza,
    hash
  });

  localStorage.setItem(STORAGE_LOGS, JSON.stringify(logs));

  checadorHint.textContent = `${tipo} registrada`;
  scanBanner.textContent = `${employee.nombre} · ${tipo} (${confianza}%)`;
  scanBanner.classList.remove("hidden");

  setTimeout(() => {
    scanBanner.classList.add("hidden");
  }, 3500);
}

async function generateSha256(text) {
  if (window.crypto && window.crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `LOCAL-${Date.now().toString(16)}`;
}

function snapshotVideo(videoEl) {
  captureCanvas.width = videoEl.videoWidth || 320;
  captureCanvas.height = videoEl.videoHeight || 420;
  const ctx = captureCanvas.getContext("2d");
  ctx.drawImage(videoEl, 0, 0, captureCanvas.width, captureCanvas.height);
  return captureCanvas.toDataURL("image/jpeg", 0.7);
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

function renderLists() {
  const employees = getEmployees();
  const logs = getLogs();

  document.getElementById("countEmpleados").textContent = employees.length;
  document.getElementById("countAsistencias").textContent = logs.length;

  const empContainer = document.getElementById("listaEmpleados");
  if (employees.length === 0) {
    empContainer.innerHTML = `<div class="empty-state">No hay personal registrado todavía.</div>`;
  } else {
    empContainer.innerHTML = employees
      .map(
        (emp) => `
      <div class="list-item">
        <div class="list-info">
          <h3>${escapeHtml(emp.nombre)}</h3>
          <p>NSS: ${escapeHtml(emp.nss)} · ${escapeHtml(emp.tipo)} · ${escapeHtml(emp.punto)}</p>
        </div>
        <button class="btn-delete" onclick="deleteEmployee('${emp.id}')">Eliminar</button>
      </div>`
      )
      .join("");
  }

  const logContainer = document.getElementById("listaAsistencias");
  if (logs.length === 0) {
    logContainer.innerHTML = `<div class="empty-state">Aún no se registran asistencias.</div>`;
  } else {
    logContainer.innerHTML = logs
      .map((log) => {
        const dateStr = new Date(log.fecha).toLocaleString("es-MX");
        const gpsStr = log.lat ? `${log.lat}, ${log.lng}` : "Sin GPS";
        return `
      <div class="list-item">
        <div class="list-info">
          <h3>${escapeHtml(log.nombre)} (${escapeHtml(log.nss)})</h3>
          <p>${dateStr} · ${escapeHtml(log.punto)}</p>
          <p>GPS: ${gpsStr} · Hash: ${log.hash.slice(0, 12)}...</p>
        </div>
        <span class="badge-type ${log.movimiento.toLowerCase()}">${escapeHtml(log.movimiento)}</span>
      </div>`;
      })
      .join("");
  }
}

window.deleteEmployee = function (id) {
  const employees = getEmployees().filter((emp) => emp.id !== id);
  localStorage.setItem(STORAGE_EMPLOYEES, JSON.stringify(employees));
  renderLists();
  showToast("Empleado eliminado.");
};

function exportCsv() {
  const logs = getLogs();
  if (logs.length === 0) {
    showToast("No hay asistencias para exportar.");
    return;
  }

  const headers = ["Fecha", "Nombre", "NSS", "Personal", "Movimiento", "Punto", "Lat", "Lng", "Confianza%", "HashSHA256"];
  const rows = logs.map((l) => [
    new Date(l.fecha).toLocaleString("es-MX"),
    `"${l.nombre}"`,
    l.nss,
    l.tipoPersonal,
    l.movimiento,
    `"${l.punto}"`,
    l.lat ?? "",
    l.lng ?? "",
    l.confianza,
    l.hash
  ]);

  const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ravens-access-asistencias-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, 3000);
}
