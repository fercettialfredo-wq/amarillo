const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/";
const COOLDOWN_MS = 5 * 60 * 1000;

const SEDES = [
  { id: "sede_01", nombre: "Residencial Gardenias", lat: 19.3467, lng: -99.1892, radioMetros: 150 },
  { id: "sede_02", nombre: "Residencial SEI", lat: 19.3910, lng: -99.2720, radioMetros: 150 },
  { id: "sede_03", nombre: "Fuente Azul", lat: 19.4326, lng: -99.1332, radioMetros: 150 },
  { id: "sede_04", nombre: "Único de Coyoacán", lat: 19.3500, lng: -99.1620, radioMetros: 150 },
  { id: "sede_05", nombre: "Palacio Versalles", lat: 19.4320, lng: -99.2000, radioMetros: 150 },
  { id: "sede_06", nombre: "Residencial Isola", lat: 19.3600, lng: -99.2600, radioMetros: 150 },
  { id: "sede_07", nombre: "Punto de Servicio 07", lat: 19.3900, lng: -99.1700, radioMetros: 150 },
  { id: "sede_08", nombre: "Punto de Servicio 08", lat: 19.4000, lng: -99.1800, radioMetros: 150 },
  { id: "sede_09", nombre: "Punto de Servicio 09", lat: 19.4100, lng: -99.1900, radioMetros: 150 },
  { id: "sede_10", nombre: "Punto de Servicio 10", lat: 19.4200, lng: -99.2100, radioMetros: 150 },
  { id: "sede_11", nombre: "Punto de Servicio 11", lat: 19.3700, lng: -99.1500, radioMetros: 150 },
  { id: "sede_12", nombre: "Punto de Servicio 12", lat: 19.3800, lng: -99.1600, radioMetros: 150 },
  { id: "sede_13", nombre: "Punto de Servicio 13", lat: 19.3550, lng: -99.2200, radioMetros: 150 },
  { id: "sede_14", nombre: "Punto de Servicio 14", lat: 19.3650, lng: -99.2400, radioMetros: 150 },
  { id: "sede_15", nombre: "Punto de Servicio 15", lat: 19.4150, lng: -99.1450, radioMetros: 150 },
  { id: "sede_16", nombre: "Punto de Servicio 16", lat: 19.4250, lng: -99.1550, radioMetros: 150 },
  { id: "sede_libre", nombre: "Supervisión Móvil (Ubicación Libre)", lat: null, lng: null, radioMetros: null }
];

let modelosCargados = false;
let faceMatcher = null;
let ubicacionActual = null;
let dentroDeGeocerca = false;
let distanciaActualMetros = null;
let sedeKioscoActual = SEDES[0].id;
let modoKioscoBloqueado = false;
let vistaActual = "kiosco";

let kioscoStream = null;
let kioscoInterval = null;
let procesandoFrame = false;
let pausadoPorExito = false;
let ultimoFichajePorEmpleado = {};

let enrollStream = null;
let enrollDescriptor = null;
let enrollPhotoBase64 = null;
let guardandoEmpleado = false;

let evStream = null;
let evPhotoBase64 = null;
let evTipoActual = "ENTRADA";

let ofEvStream = null;
let ofEvPhotoBase64 = null;
let ofEvTipoActual = "ENTRADA";

document.addEventListener("DOMContentLoaded", async () => {
  verificarParametroURL();
  cargarSelectoresSedes();
  actualizarReloj();
  setInterval(actualizarReloj, 1000);
  obtenerUbicacion();
  renderizarEmpleados();
  renderizarSedesAdmin();
  renderizarBitacoras();
  await cargarModelosFaciales();
  if (vistaActual === "kiosco") {
    iniciarKiosco();
  }
});

function verificarParametroURL() {
  const params = new URLSearchParams(window.location.search);
  const sedeParam = params.get("sede");
  if (sedeParam && SEDES.some(s => s.id === sedeParam)) {
    sedeKioscoActual = sedeParam;
    modoKioscoBloqueado = true;
    document.getElementById("mainModeNav").classList.add("hidden");
    document.getElementById("kioscoSedeSelectorWrap").classList.add("hidden");
  }
}

async function cargarModelosFaciales() {
  const loader = document.getElementById("modelLoader");
  const status = document.getElementById("loaderStatus");
  try {
    status.textContent = "Cargando cámara inteligente...";
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    modelosCargados = true;
    reconstruirFaceMatcher();
    loader.classList.add("hidden");
  } catch {
    status.textContent = "Sin conexión. Recarga la página para intentar de nuevo.";
  }
}

function obtenerEmpleados() {
  return JSON.parse(localStorage.getItem("ravens_empleados") || "[]");
}

function guardarEmpleadosStorage(lista) {
  localStorage.setItem("ravens_empleados", JSON.stringify(lista));
}

function obtenerHistorial() {
  return JSON.parse(localStorage.getItem("ravens_asistencia_logs") || "[]");
}

function guardarHistorialStorage(lista) {
  localStorage.setItem("ravens_asistencia_logs", JSON.stringify(lista));
}

function obtenerClaveEmpleado(emp) {
  return emp.nss || emp.id;
}

function reconstruirFaceMatcher() {
  const empleados = obtenerEmpleados();
  if (!modelosCargados || empleados.length === 0) {
    faceMatcher = null;
    return;
  }
  const labeledDescriptors = empleados.map(emp => {
    const float32 = new Float32Array(emp.descriptor);
    return new faceapi.LabeledFaceDescriptors(obtenerClaveEmpleado(emp), [float32]);
  });
  faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, 0.52);
}

function cambiarVistaPrincipal(vista) {
  if (modoKioscoBloqueado) return;
  vistaActual = vista;
  const vKiosco = document.getElementById("vistaKiosco");
  const vOficina = document.getElementById("vistaOficina");
  const nKiosco = document.getElementById("navKiosco");
  const nOficina = document.getElementById("navOficina");

  if (vista === "kiosco") {
    detenerCamaraEnrolamiento();
    detenerCamaraOfEv();
    vKiosco.classList.remove("hidden");
    vOficina.classList.add("hidden");
    nKiosco.className = "py-2 text-xs font-bold rounded-lg bg-[#AB1628] text-white transition";
    nOficina.className = "py-2 text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    evaluarGeocerca();
    iniciarKiosco();
  } else {
    detenerKiosco();
    vKiosco.classList.add("hidden");
    vOficina.classList.remove("hidden");
    nOficina.className = "py-2 text-xs font-bold rounded-lg bg-[#AB1628] text-white transition";
    nKiosco.className = "py-2 text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    renderizarEmpleados();
    renderizarBitacoras();
  }
}

function cambiarSubVistaOficina(sub) {
  const tabs = {
    personal: { sec: "adminPersonal", btn: "subTabPersonal" },
    eventuales: { sec: "adminEventuales", btn: "subTabEventuales" },
    sedes: { sec: "adminSedes", btn: "subTabSedes" },
    bitacora: { sec: "adminBitacora", btn: "subTabBitacora" }
  };

  Object.keys(tabs).forEach(k => {
    const secEl = document.getElementById(tabs[k].sec);
    const btnEl = document.getElementById(tabs[k].btn);
    if (k === sub) {
      secEl.classList.remove("hidden");
      btnEl.className = "py-2 text-[11px] sm:text-xs font-bold rounded-lg bg-[#5a1a2e] text-white transition";
    } else {
      secEl.classList.add("hidden");
      btnEl.className = "py-2 text-[11px] sm:text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    }
  });

  if (sub !== "personal") detenerCamaraEnrolamiento();
  if (sub !== "eventuales") detenerCamaraOfEv();
  if (sub === "bitacora") renderizarBitacoras();
}

function cargarSelectoresSedes() {
  const optionsHtml = SEDES.map(s => `<option value="${s.id}">${s.nombre}</option>`).join("");
  const selectKiosco = document.getElementById("selectSedeKiosco");
  const selectEnroll = document.getElementById("enrollSede");
  const selectOfEv = document.getElementById("ofEvSede");

  selectKiosco.innerHTML = optionsHtml;
  selectEnroll.innerHTML = optionsHtml;
  selectOfEv.innerHTML = optionsHtml;
  selectKiosco.value = sedeKioscoActual;

  actualizarBadgeSedeKiosco();
}

function cambiarSedeKiosco() {
  sedeKioscoActual = document.getElementById("selectSedeKiosco").value;
  actualizarBadgeSedeKiosco();
  evaluarGeocerca();
}

function actualizarBadgeSedeKiosco() {
  const sede = SEDES.find(s => s.id === sedeKioscoActual) || SEDES[0];
  document.getElementById("kioscoSedeBadge").textContent = sede.nombre;
}

function actualizarReloj() {
  const ahora = new Date();
  document.getElementById("currentTime").textContent = ahora.toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  document.getElementById("currentDate").textContent = ahora.toLocaleDateString("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function obtenerUbicacion() {
  const gpsText = document.getElementById("gpsText");
  const gpsDot = document.getElementById("gpsDot");

  if (!navigator.geolocation) {
    gpsText.textContent = "Sin ubicación";
    gpsDot.className = "w-2.5 h-2.5 rounded-full bg-red-500";
    return;
  }

  gpsText.textContent = "Ubicando...";
  gpsDot.className = "w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      ubicacionActual = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        precision: Math.round(pos.coords.accuracy)
      };
      gpsText.textContent = "Ubicación lista";
      gpsDot.className = "w-2.5 h-2.5 rounded-full bg-[#16a34a]";
      evaluarGeocerca();
    },
    () => {
      gpsText.textContent = "Activa el GPS";
      gpsDot.className = "w-2.5 h-2.5 rounded-full bg-red-500";
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function evaluarGeocerca() {
  const sede = SEDES.find(s => s.id === sedeKioscoActual);
  if (!ubicacionActual) return;

  if (!sede || !sede.lat) {
    dentroDeGeocerca = true;
    distanciaActualMetros = 0;
    return;
  }

  distanciaActualMetros = calcularDistanciaMetros(
    ubicacionActual.lat,
    ubicacionActual.lng,
    sede.lat,
    sede.lng
  );
  dentroDeGeocerca = distanciaActualMetros <= sede.radioMetros;
}

async function iniciarKiosco() {
  if (!modelosCargados) return;

  reconstruirFaceMatcher();
  const placeholderMsg = document.getElementById("placeholderMsg");
  const btnIniciar = document.getElementById("btnIniciarKiosco");
  const scanTitle = document.getElementById("scanTitle");
  const scanStatusText = document.getElementById("scanStatusText");

  try {
    detenerKiosco();
    kioscoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });

    const video = document.getElementById("kioscoVideo");
    video.srcObject = kioscoStream;
    video.classList.remove("hidden");

    document.getElementById("kioscoPlaceholder").classList.add("hidden");
    document.getElementById("kioscoFaceGuide").classList.remove("hidden");
    btnIniciar.classList.add("hidden");

    if (obtenerEmpleados().length === 0) {
      scanTitle.textContent = "SIN PERSONAL REGISTRADO";
      scanStatusText.textContent = "Registra primero a los guardias en Panel de Oficina";
    } else {
      scanTitle.textContent = "MIRA A LA CÁMARA";
      scanStatusText.textContent = "Pon tu cara dentro del círculo";
    }

    kioscoInterval = setInterval(escanearRostroKiosco, 850);
  } catch {
    placeholderMsg.textContent = "Permite el uso de la cámara para checar";
    btnIniciar.classList.remove("hidden");
    scanTitle.textContent = "CÁMARA APAGADA";
    scanStatusText.textContent = "Toca el botón verde para prenderla";
  }
}

function detenerKiosco() {
  if (kioscoInterval) {
    clearInterval(kioscoInterval);
    kioscoInterval = null;
  }
  if (kioscoStream) {
    kioscoStream.getTracks().forEach(t => t.stop());
    kioscoStream = null;
  }
  procesandoFrame = false;

  const video = document.getElementById("kioscoVideo");
  if (video) video.classList.add("hidden");
  const guide = document.getElementById("kioscoFaceGuide");
  if (guide) guide.classList.add("hidden");
  const placeholder = document.getElementById("kioscoPlaceholder");
  if (placeholder) placeholder.classList.remove("hidden");
  const ring = document.getElementById("faceRing");
  if (ring) ring.classList.remove("ring-match", "ring-unknown");
}

async function escanearRostroKiosco() {
  if (procesandoFrame || pausadoPorExito || !kioscoStream || !faceMatcher) return;
  const video = document.getElementById("kioscoVideo");
  if (video.readyState !== 4) return;

  procesandoFrame = true;
  const ring = document.getElementById("faceRing");
  const scanTitle = document.getElementById("scanTitle");
  const statusText = document.getElementById("scanStatusText");

  try {
    const detection = await faceapi
      .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor();

    if (!detection) {
      ring.classList.remove("ring-match", "ring-unknown");
      scanTitle.textContent = "MIRA A LA CÁMARA";
      statusText.textContent = "Pon tu cara dentro del círculo";
      procesandoFrame = false;
      return;
    }

    const bestMatch = faceMatcher.findBestMatch(detection.descriptor);

    if (bestMatch.label === "unknown") {
      ring.classList.remove("ring-match");
      ring.classList.add("ring-unknown");
      scanTitle.textContent = "NO TE RECONOCÍ";
      statusText.textContent = "Acércate un poco más o usa el botón de Eventual";
      procesandoFrame = false;
      return;
    }

    const empleado = obtenerEmpleados().find(e => obtenerClaveEmpleado(e) === bestMatch.label);
    if (!empleado) {
      procesandoFrame = false;
      return;
    }

    const empKey = obtenerClaveEmpleado(empleado);
    const ahoraMs = Date.now();
    const ultimoMs = ultimoFichajePorEmpleado[empKey] || 0;

    if (ahoraMs - ultimoMs < COOLDOWN_MS) {
      ring.classList.add("ring-match");
      scanTitle.textContent = `YA CHECASTE, ${empleado.nombre.split(" ")[0].toUpperCase()}`;
      statusText.textContent = "Tu pase ya quedó guardado hace un momento";
      procesandoFrame = false;
      return;
    }

    ring.classList.remove("ring-unknown");
    ring.classList.add("ring-match");

    ultimoFichajePorEmpleado[empKey] = ahoraMs;
    const fotoEvidencia = capturarEvidenciaDesdeVideo(video, "kioscoCaptureCanvas");
    const tipo = determinarSiguienteTipo(empKey);

    registrarMovimiento({
      nss: empKey,
      nombre: empleado.nombre,
      puesto: empleado.puesto,
      modo: "plantilla",
      motivo: "",
      tipo,
      foto: fotoEvidencia
    });

    mostrarPantallaExito(empleado.nombre, tipo);
  } catch {
    scanTitle.textContent = "MIRA A LA CÁMARA";
    statusText.textContent = "Mantente quieto un segundo";
  }

  procesandoFrame = false;
}

function reproducirBip() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {}
}

function mostrarPantallaExito(nombre, tipo) {
  pausadoPorExito = true;
  reproducirBip();

  const pantalla = document.getElementById("pantallaExito");
  const subtitulo = document.getElementById("exitoSubtitulo");
  const nombreEl = document.getElementById("exitoNombre");
  const horaEl = document.getElementById("exitoHora");

  pantalla.classList.remove("hidden", "exito-entrada", "exito-salida");
  pantalla.classList.add(tipo === "ENTRADA" ? "exito-entrada" : "exito-salida");

  subtitulo.textContent = tipo === "ENTRADA" ? "ENTRADA REGISTRADA" : "SALIDA REGISTRADA";
  nombreEl.textContent = nombre;
  horaEl.textContent = `${new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false })} hrs`;

  setTimeout(() => {
    pantalla.classList.add("hidden");
    pausadoPorExito = false;
  }, 3500);
}

function determinarSiguienteTipo(nss) {
  const hoy = new Date().toLocaleDateString("es-MX");
  const historial = obtenerHistorial();
  const ultimoHoy = historial.find(r => (r.nss || r.empleadoId) === nss && r.fecha === hoy);
  if (!ultimoHoy) return "ENTRADA";
  return ultimoHoy.tipo === "ENTRADA" ? "SALIDA" : "ENTRADA";
}

function capturarEvidenciaDesdeVideo(videoEl, canvasId) {
  const canvas = document.getElementById(canvasId);
  canvas.width = videoEl.videoWidth || 640;
  canvas.height = videoEl.videoHeight || 480;
  const ctx = canvas.getContext("2d");

  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
  ctx.fillRect(0, canvas.height - 42, canvas.width, 42);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 13px Montserrat, sans-serif";
  const ts = new Date().toLocaleString("es-MX");
  const coords = ubicacionActual
    ? `${ubicacionActual.lat.toFixed(5)}, ${ubicacionActual.lng.toFixed(5)}`
    : "Oficina";
  ctx.fillText(`${ts} | ${coords}`, 12, canvas.height - 16);

  return canvas.toDataURL("image/jpeg", 0.7);
}

function registrarMovimiento({ nss, nombre, puesto, modo, motivo, tipo, foto, sedeOverrideId, origen }) {
  const sede = SEDES.find(s => s.id === (sedeOverrideId || sedeKioscoActual)) || SEDES[0];
  const ahora = new Date();

  const registro = {
    id: Date.now(),
    nss,
    nombre,
    puesto: puesto || (modo === "eventual" ? "Eventual" : "Guardia"),
    modo,
    motivo,
    tipo,
    origen: origen || "Kiosco",
    sedeId: sede.id,
    sedeNombre: sede.nombre,
    fecha: ahora.toLocaleDateString("es-MX"),
    hora: ahora.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }),
    lat: ubicacionActual ? ubicacionActual.lat : null,
    lng: ubicacionActual ? ubicacionActual.lng : null,
    enGeocerca: origen === "Oficina" ? true : dentroDeGeocerca,
    distancia: origen === "Oficina" ? 0 : distanciaActualMetros,
    foto: foto || ""
  };

  const historial = obtenerHistorial();
  historial.unshift(registro);
  guardarHistorialStorage(historial);
  renderizarBitacoras();
}

async function iniciarCamaraEnrolamiento() {
  try {
    detenerCamaraEnrolamiento();
    enrollDescriptor = null;
    enrollPhotoBase64 = null;

    const status = document.getElementById("enrollFaceStatus");
    status.textContent = "Cámara activa";
    status.className = "text-[11px] font-bold px-2.5 py-1 rounded-full bg-zinc-900 text-amber-400 border border-zinc-800";

    enrollStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });

    const video = document.getElementById("enrollVideo");
    video.srcObject = enrollStream;
    video.classList.remove("hidden");

    document.getElementById("enrollPreview").classList.add("hidden");
    document.getElementById("enrollPlaceholder").classList.add("hidden");
    document.getElementById("enrollFaceGuide").classList.remove("hidden");
    document.getElementById("enrollFaceRing").classList.remove("ring-match", "ring-unknown");

    document.getElementById("btnEnrollCam").classList.add("hidden");
    document.getElementById("btnEnrollRetake").classList.add("hidden");
    document.getElementById("btnEnrollSnap").classList.remove("hidden");
  } catch {
    mostrarToast("No se pudo abrir la cámara. Verifica permisos.", "error");
  }
}

function detenerCamaraEnrolamiento() {
  if (enrollStream) {
    enrollStream.getTracks().forEach(t => t.stop());
    enrollStream = null;
  }
  const video = document.getElementById("enrollVideo");
  if (video) video.classList.add("hidden");
  const guide = document.getElementById("enrollFaceGuide");
  if (guide) guide.classList.add("hidden");
  const btnSnap = document.getElementById("btnEnrollSnap");
  if (btnSnap) btnSnap.classList.add("hidden");
}

async function capturarRostroEnrolamiento() {
  const video = document.getElementById("enrollVideo");
  const canvas = document.getElementById("enrollCanvas");
  const preview = document.getElementById("enrollPreview");
  const overlay = document.getElementById("enrollLoadingOverlay");
  const loadingText = document.getElementById("enrollLoadingText");
  const status = document.getElementById("enrollFaceStatus");

  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  preview.src = dataUrl;
  preview.classList.remove("hidden");
  detenerCamaraEnrolamiento();

  loadingText.textContent = "Analizando rostro...";
  overlay.classList.remove("hidden");
  status.textContent = "Analizando...";
  status.className = "text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40";

  enrollDescriptor = null;
  enrollPhotoBase64 = null;

  try {
    await new Promise(resolve => {
      if (preview.complete) resolve();
      else preview.onload = resolve;
    });

    const detection = await faceapi
      .detectSingleFace(preview, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor();

    overlay.classList.add("hidden");

    if (!detection) {
      preview.classList.add("hidden");
      document.getElementById("enrollPlaceholder").classList.remove("hidden");
      document.getElementById("btnEnrollCam").classList.remove("hidden");
      document.getElementById("btnEnrollRetake").classList.add("hidden");

      status.textContent = "Sin rostro detectado";
      status.className = "text-[11px] font-bold px-2.5 py-1 rounded-full bg-red-500/20 text-red-400 border border-red-500/40";
      mostrarToast("No se detectó un rostro claro. Colócalo dentro del óvalo e intenta de nuevo.", "error");
      return;
    }

    enrollDescriptor = Array.from(detection.descriptor);
    enrollPhotoBase64 = dataUrl;

    document.getElementById("btnEnrollRetake").classList.remove("hidden");
    status.textContent = "Rostro listo ✓";
    status.className = "text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#16a34a]/20 text-[#16a34a] border border-[#16a34a]/40";
    mostrarToast("Rostro capturado. Ahora presiona Guardar y Registrar Elemento.", "ok");
  } catch {
    overlay.classList.add("hidden");
    document.getElementById("btnEnrollCam").classList.remove("hidden");
    status.textContent = "Error al analizar";
    status.className = "text-[11px] font-bold px-2.5 py-1 rounded-full bg-red-500/20 text-red-400 border border-red-500/40";
    mostrarToast("Error al procesar la imagen. Intenta de nuevo.", "error");
  }
}

function guardarEmpleado() {
  if (guardandoEmpleado) return;

  const nombre = document.getElementById("enrollNombre").value.trim();
  const nss = document.getElementById("enrollNss").value.replace(/\s+/g, "").trim();
  const puesto = document.getElementById("enrollPuesto").value.trim() || "Guardia";
  const sedeId = document.getElementById("enrollSede").value;
  const sedeObj = SEDES.find(s => s.id === sedeId);

  if (!nombre) {
    mostrarToast("Ingresa el nombre completo del elemento.", "error");
    return;
  }
  if (!nss) {
    mostrarToast("Ingresa el Número de Seguridad Social (NSS).", "error");
    return;
  }
  if (!enrollDescriptor || !enrollPhotoBase64) {
    mostrarToast("Primero captura el rostro con la cámara.", "error");
    return;
  }

  guardandoEmpleado = true;
  const btn = document.getElementById("btnGuardarEmpleado");
  const spinner = document.getElementById("saveSpinner");
  const btnText = document.getElementById("saveBtnText");
  const overlay = document.getElementById("enrollLoadingOverlay");
  const loadingText = document.getElementById("enrollLoadingText");

  btn.disabled = true;
  btn.classList.add("opacity-75");
  spinner.classList.remove("hidden");
  btnText.textContent = "Guardando en plantilla...";
  loadingText.textContent = "Guardando datos...";
  overlay.classList.remove("hidden");

  setTimeout(() => {
    const empleados = obtenerEmpleados();
    const existeIndex = empleados.findIndex(e => obtenerClaveEmpleado(e) === nss);

    const nuevoEmpleado = {
      nss,
      nombre,
      puesto,
      sedeId,
      sedeNombre: sedeObj ? sedeObj.nombre : "",
      foto: enrollPhotoBase64,
      descriptor: enrollDescriptor,
      fechaAlta: new Date().toLocaleDateString("es-MX")
    };

    if (existeIndex >= 0) {
      empleados[existeIndex] = nuevoEmpleado;
    } else {
      empleados.unshift(nuevoEmpleado);
    }

    guardarEmpleadosStorage(empleados);
    reconstruirFaceMatcher();
    renderizarEmpleados();

    document.getElementById("enrollNombre").value = "";
    document.getElementById("enrollNss").value = "";
    document.getElementById("enrollPuesto").value = "";
    document.getElementById("enrollPreview").classList.add("hidden");
    document.getElementById("enrollPlaceholder").classList.remove("hidden");
    document.getElementById("btnEnrollRetake").classList.add("hidden");
    document.getElementById("btnEnrollCam").classList.remove("hidden");

    const status = document.getElementById("enrollFaceStatus");
    status.textContent = "Pendiente de captura";
    status.className = "text-[11px] font-bold px-2.5 py-1 rounded-full bg-zinc-900 text-amber-400 border border-zinc-800";

    enrollDescriptor = null;
    enrollPhotoBase64 = null;

    overlay.classList.add("hidden");
    btn.disabled = false;
    btn.classList.remove("opacity-75");
    spinner.classList.add("hidden");
    btnText.textContent = "Guardar y Registrar Elemento";
    guardandoEmpleado = false;

    mostrarToast(`✓ ${nombre} registrado en la plantilla.`, "ok");
  }, 550);
}

function eliminarEmpleado(nss) {
  const empleados = obtenerEmpleados().filter(e => obtenerClaveEmpleado(e) !== nss);
  guardarEmpleadosStorage(empleados);
  reconstruirFaceMatcher();
  renderizarEmpleados();
  mostrarToast("Elemento dado de baja.", "ok");
}

function renderizarEmpleados() {
  const contenedor = document.getElementById("listaEmpleados");
  const empleados = obtenerEmpleados();
  document.getElementById("countEmpleados").textContent = `${empleados.length} elementos`;

  if (empleados.length === 0) {
    contenedor.innerHTML = `<p class="text-xs text-zinc-500 text-center py-4">Aún no hay personal enrolado. Da de alta el primero arriba.</p>`;
    return;
  }

  contenedor.innerHTML = empleados.map(emp => {
    const clave = obtenerClaveEmpleado(emp);
    return `
      <div class="flex items-center gap-3 p-2.5 rounded-xl bg-black/70 border border-zinc-800">
        <img src="${emp.foto}" class="w-11 h-11 rounded-lg object-cover border border-zinc-700 shrink-0" />
        <div class="flex-1 min-w-0">
          <p class="text-xs font-bold text-white truncate">${emp.nombre}</p>
          <p class="text-[11px] text-zinc-400 truncate">NSS: ${clave} • ${emp.puesto}</p>
          <p class="text-[10px] text-[#16a34a] truncate">${emp.sedeNombre}</p>
        </div>
        <button onclick="eliminarEmpleado('${clave}')" class="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-red-950 text-[11px] font-bold text-zinc-400 hover:text-red-400 border border-zinc-800 transition">
          Baja
        </button>
      </div>
    `;
  }).join("");
}

function setTipoOfEv(tipo) {
  ofEvTipoActual = tipo;
  const bIn = document.getElementById("ofEvBtnEntrada");
  const bOut = document.getElementById("ofEvBtnSalida");
  if (tipo === "ENTRADA") {
    bIn.className = "py-2.5 rounded-xl text-xs font-black bg-[#16a34a] text-white";
    bOut.className = "py-2.5 rounded-xl text-xs font-black bg-zinc-900 text-zinc-400 border border-zinc-800";
  } else {
    bOut.className = "py-2.5 rounded-xl text-xs font-black bg-[#AB1628] text-white";
    bIn.className = "py-2.5 rounded-xl text-xs font-black bg-zinc-900 text-zinc-400 border border-zinc-800";
  }
}

async function iniciarCamaraOfEv() {
  try {
    detenerCamaraOfEv();
    ofEvStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    const video = document.getElementById("ofEvVideo");
    video.srcObject = ofEvStream;
    video.classList.remove("hidden");
    document.getElementById("ofEvPlaceholder").classList.add("hidden");
    document.getElementById("ofEvPreview").classList.add("hidden");
    document.getElementById("btnOfEvCam").classList.add("hidden");
    document.getElementById("btnOfEvSnap").classList.remove("hidden");
  } catch {
    mostrarToast("No se pudo abrir la cámara.", "error");
  }
}

function detenerCamaraOfEv() {
  if (ofEvStream) {
    ofEvStream.getTracks().forEach(t => t.stop());
    ofEvStream = null;
  }
  const video = document.getElementById("ofEvVideo");
  if (video) video.classList.add("hidden");
  const btnSnap = document.getElementById("btnOfEvSnap");
  if (btnSnap) btnSnap.classList.add("hidden");
  const btnCam = document.getElementById("btnOfEvCam");
  if (btnCam) btnCam.classList.remove("hidden");
}

function capturarFotoOfEv() {
  const video = document.getElementById("ofEvVideo");
  ofEvPhotoBase64 = capturarEvidenciaDesdeVideo(video, "ofEvCanvas");
  const preview = document.getElementById("ofEvPreview");
  preview.src = ofEvPhotoBase64;
  preview.classList.remove("hidden");
  detenerCamaraOfEv();
  document.getElementById("ofEvFotoStatus").textContent = "Foto lista ✓";
  document.getElementById("ofEvFotoStatus").className = "text-[11px] text-[#16a34a] font-bold";
}

function guardarEventualOficina() {
  const nombre = document.getElementById("ofEvNombre").value.trim();
  const motivo = document.getElementById("ofEvMotivo").value.trim() || "Cubre-turno";
  const sedeId = document.getElementById("ofEvSede").value;

  if (!nombre) {
    mostrarToast("Escribe el nombre del elemento eventual.", "error");
    return;
  }

  registrarMovimiento({
    nss: `EV-${Date.now().toString().slice(-4)}`,
    nombre,
    puesto: "Eventual",
    modo: "eventual",
    motivo,
    tipo: ofEvTipoActual,
    foto: ofEvPhotoBase64 || "",
    sedeOverrideId: sedeId,
    origen: "Oficina"
  });

  document.getElementById("ofEvNombre").value = "";
  document.getElementById("ofEvMotivo").value = "";
  document.getElementById("ofEvPreview").classList.add("hidden");
  document.getElementById("ofEvPlaceholder").classList.remove("hidden");
  document.getElementById("ofEvFotoStatus").textContent = "Sin foto";
  document.getElementById("ofEvFotoStatus").className = "text-[11px] text-zinc-500 font-semibold";
  ofEvPhotoBase64 = null;

  mostrarToast(`✓ Eventual ${nombre} registrado en bitácora.`, "ok");
}

function renderizarSedesAdmin() {
  const contenedor = document.getElementById("listaSedesAdmin");
  const baseUrl = `${window.location.origin}${window.location.pathname}`;

  contenedor.innerHTML = SEDES.map(sede => {
    const link = `${baseUrl}?sede=${sede.id}`;
    return `
      <div class="p-3 rounded-xl bg-black/70 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="text-xs font-bold text-white truncate">${sede.nombre}</p>
          <p class="text-[10px] text-zinc-500 truncate">${sede.lat ? `GPS: ${sede.lat}, ${sede.lng} (Radio ${sede.radioMetros}m)` : "Sin restricción de geocerca"}</p>
        </div>
        <div class="flex gap-2 shrink-0">
          <button onclick="copiarEnlace('${link}')" class="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-[#5a1a2e] text-white text-[11px] font-bold border border-zinc-700 transition">
            Copiar Enlace
          </button>
          <a href="${link}" target="_blank" class="px-3 py-1.5 rounded-lg bg-[#16a34a]/20 hover:bg-[#16a34a]/30 text-[#16a34a] text-[11px] font-bold border border-[#16a34a]/40 transition">
            Abrir
          </a>
        </div>
      </div>
    `;
  }).join("");
}

function copiarEnlace(texto) {
  navigator.clipboard.writeText(texto).then(() => {
    mostrarToast("Enlace de kiosco copiado.", "ok");
  });
}

function abrirModalEventual() {
  detenerKiosco();
  evPhotoBase64 = null;
  document.getElementById("evNombre").value = "";
  document.getElementById("evMotivo").value = "";
  document.getElementById("evPreview").classList.add("hidden");
  document.getElementById("evPlaceholder").classList.remove("hidden");
  document.getElementById("btnEvCamara").classList.remove("hidden");
  document.getElementById("btnEvCapturar").classList.add("hidden");
  setTipoEventual("ENTRADA");
  document.getElementById("modalEventual").classList.remove("hidden");
}

function cerrarModalEventual() {
  detenerCamaraEventual();
  document.getElementById("modalEventual").classList.add("hidden");
  if (vistaActual === "kiosco") iniciarKiosco();
}

function setTipoEventual(tipo) {
  evTipoActual = tipo;
  const bIn = document.getElementById("evBtnEntrada");
  const bOut = document.getElementById("evBtnSalida");
  if (tipo === "ENTRADA") {
    bIn.className = "py-3 rounded-xl text-xs font-black bg-[#16a34a] text-white";
    bOut.className = "py-3 rounded-xl text-xs font-black bg-zinc-900 text-zinc-400 border border-zinc-800";
  } else {
    bOut.className = "py-3 rounded-xl text-xs font-black bg-[#AB1628] text-white";
    bIn.className = "py-3 rounded-xl text-xs font-black bg-zinc-900 text-zinc-400 border border-zinc-800";
  }
}

async function iniciarCamaraEventual() {
  try {
    detenerCamaraEventual();
    evStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    const video = document.getElementById("evVideo");
    video.srcObject = evStream;
    video.classList.remove("hidden");
    document.getElementById("evPlaceholder").classList.add("hidden");
    document.getElementById("evPreview").classList.add("hidden");
    document.getElementById("btnEvCamara").classList.add("hidden");
    document.getElementById("btnEvCapturar").classList.remove("hidden");
  } catch {
    mostrarToast("No se pudo prender la cámara.", "error");
  }
}

function detenerCamaraEventual() {
  if (evStream) {
    evStream.getTracks().forEach(t => t.stop());
    evStream = null;
  }
  document.getElementById("evVideo").classList.add("hidden");
}

function capturarFotoEventual() {
  const video = document.getElementById("evVideo");
  evPhotoBase64 = capturarEvidenciaDesdeVideo(video, "evCanvas");
  const preview = document.getElementById("evPreview");
  preview.src = evPhotoBase64;
  preview.classList.remove("hidden");
  detenerCamaraEventual();
  document.getElementById("btnEvCapturar").classList.add("hidden");
  document.getElementById("btnEvCamara").classList.remove("hidden");
}

function guardarAsistenciaEventual() {
  const nombre = document.getElementById("evNombre").value.trim();
  const motivo = document.getElementById("evMotivo").value.trim() || "Cubre-turno";

  if (!nombre) {
    mostrarToast("Escribe tu nombre completo.", "error");
    return;
  }
  if (!evPhotoBase64) {
    mostrarToast("Tómate primero la foto.", "error");
    return;
  }

  registrarMovimiento({
    nss: `EV-${Date.now().toString().slice(-4)}`,
    nombre,
    puesto: "Eventual",
    modo: "eventual",
    motivo,
    tipo: evTipoActual,
    foto: evPhotoBase64,
    origen: "Kiosco"
  });

  cerrarModalEventual();
  mostrarPantallaExito(nombre, evTipoActual);
}

function renderizarBitacoras() {
  const historial = obtenerHistorial();
  const hoy = new Date().toLocaleDateString("es-MX");
  const deHoy = historial.filter(r => r.fecha === hoy);

  document.getElementById("countHoyKiosco").textContent = `${deHoy.length}`;
  const kioscoCont = document.getElementById("kioscoRecientes");

  if (deHoy.length === 0) {
    kioscoCont.innerHTML = `<p class="text-xs text-zinc-500 text-center py-2">Aún no hay pases registrados hoy.</p>`;
  } else {
    kioscoCont.innerHTML = deHoy.slice(0, 5).map(item => generarCardRegistro(item)).join("");
  }

  document.getElementById("statTotal").textContent = historial.length;
  document.getElementById("statEntradas").textContent = historial.filter(r => r.tipo === "ENTRADA").length;
  document.getElementById("statSalidas").textContent = historial.filter(r => r.tipo === "SALIDA").length;
  document.getElementById("statEventuales").textContent = historial.filter(r => r.modo === "eventual").length;

  const adminCont = document.getElementById("listaBitacoraAdmin");
  if (historial.length === 0) {
    adminCont.innerHTML = `<p class="text-xs text-zinc-500 text-center py-6">Aún no hay registros de asistencia.</p>`;
  } else {
    adminCont.innerHTML = historial.map(item => generarCardRegistro(item)).join("");
  }
}

function generarCardRegistro(item) {
  const nssVal = item.nss || item.empleadoId || "";
  const avatarHtml = item.foto
    ? `<img src="${item.foto}" class="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0" />`
    : `<div class="w-12 h-12 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-xs font-black text-amber-400 shrink-0">EV</div>`;

  return `
    <div class="flex items-center gap-3 p-2.5 rounded-xl bg-black/75 border border-zinc-800">
      ${avatarHtml}
      <div class="flex-1 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold text-white truncate">${item.nombre}</p>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${item.tipo === 'ENTRADA' ? 'bg-[#16a34a]/20 text-[#16a34a]' : 'bg-[#AB1628]/25 text-[#ff6b7a]'}">
            ${item.tipo} • ${item.hora.slice(0, 5)}
          </span>
        </div>
        <p class="text-[11px] text-zinc-400 truncate">${item.sedeNombre} • ${item.fecha}</p>
        <div class="flex items-center gap-2 mt-0.5 flex-wrap">
          ${item.modo === 'eventual' ? `<span class="text-[10px] text-amber-400 font-semibold">Eventual (${item.origen || 'Kiosco'}): ${item.motivo}</span>` : `<span class="text-[10px] text-zinc-500">NSS: ${nssVal}</span>`}
          <span class="text-[10px] ${item.enGeocerca ? 'text-[#16a34a]' : 'text-amber-400'}">
            ${item.origen === 'Oficina' ? '✓ Registro Oficina' : (item.enGeocerca ? '✓ En sede' : `⚠ A ${item.distancia || 0}m`)}
          </span>
        </div>
      </div>
    </div>
  `;
}

function exportarCSV() {
  const historial = obtenerHistorial();
  if (historial.length === 0) {
    mostrarToast("No hay registros para exportar.", "error");
    return;
  }

  const encabezados = ["Fecha", "Hora", "NSS", "Nombre", "Tipo", "Modo", "Origen", "Motivo", "Sede", "Geocerca", "Distancia_m", "Lat", "Lng"];
  const filas = historial.map(r => [
    r.fecha,
    r.hora,
    r.nss || r.empleadoId || "",
    `"${r.nombre}"`,
    r.tipo,
    r.modo,
    r.origen || "Kiosco",
    `"${r.motivo || ''}"`,
    `"${r.sedeNombre}"`,
    r.enGeocerca ? "SI" : "NO",
    r.distancia ?? "",
    r.lat ?? "",
    r.lng ?? ""
  ].join(","));

  const csv = [encabezados.join(","), ...filas].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `asistencia_group_ravens_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function limpiarHistorial() {
  localStorage.removeItem("ravens_asistencia_logs");
  ultimoFichajePorEmpleado = {};
  renderizarBitacoras();
  mostrarToast("Bitácora limpiada.", "ok");
}

function mostrarToast(mensaje, tipo) {
  const toast = document.getElementById("toast");
  toast.textContent = mensaje;
  toast.className = `fixed bottom-5 left-1/2 -translate-x-1/2 max-w-xs w-[90%] px-4 py-3 rounded-xl text-xs font-semibold text-center shadow-2xl transition-all duration-300 z-50 ${
    tipo === "error" ? "bg-[#AB1628] text-white" : "bg-[#16a34a] text-white"
  }`;
  toast.style.opacity = "1";
  setTimeout(() => { toast.style.opacity = "0"; }, 3000);
}
