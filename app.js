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

let kioscoStream = null;
let kioscoInterval = null;
let procesandoFrame = false;
let ultimoFichajePorEmpleado = {};

let enrollStream = null;
let enrollDescriptor = null;
let enrollPhotoBase64 = null;

let evStream = null;
let evPhotoBase64 = null;
let evTipoActual = "ENTRADA";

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
    status.textContent = "Cargando detector facial...";
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
    status.textContent = "Cargando puntos biométricos...";
    await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
    status.textContent = "Cargando motor de reconocimiento...";
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
    modelosCargados = true;
    reconstruirFaceMatcher();
    loader.classList.add("hidden");
  } catch {
    status.textContent = "Error al cargar modelos. Verifica tu conexión e intenta recargar.";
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

function reconstruirFaceMatcher() {
  const empleados = obtenerEmpleados();
  if (!modelosCargados || empleados.length === 0) {
    faceMatcher = null;
    return;
  }
  const labeledDescriptors = empleados.map(emp => {
    const float32 = new Float32Array(emp.descriptor);
    return new faceapi.LabeledFaceDescriptors(emp.id, [float32]);
  });
  faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, 0.52);
}

function cambiarVistaPrincipal(vista) {
  if (modoKioscoBloqueado) return;
  const vKiosco = document.getElementById("vistaKiosco");
  const vOficina = document.getElementById("vistaOficina");
  const nKiosco = document.getElementById("navKiosco");
  const nOficina = document.getElementById("navOficina");

  if (vista === "kiosco") {
    detenerCamaraEnrolamiento();
    vKiosco.classList.remove("hidden");
    vOficina.classList.add("hidden");
    nKiosco.className = "py-2 text-xs font-bold rounded-lg bg-[#AB1628] text-white transition";
    nOficina.className = "py-2 text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    evaluarGeocerca();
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
    sedes: { sec: "adminSedes", btn: "subTabSedes" },
    bitacora: { sec: "adminBitacora", btn: "subTabBitacora" }
  };

  Object.keys(tabs).forEach(k => {
    const secEl = document.getElementById(tabs[k].sec);
    const btnEl = document.getElementById(tabs[k].btn);
    if (k === sub) {
      secEl.classList.remove("hidden");
      btnEl.className = "py-2 text-xs font-bold rounded-lg bg-[#5a1a2e] text-white transition";
    } else {
      secEl.classList.add("hidden");
      btnEl.className = "py-2 text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    }
  });

  if (sub !== "personal") detenerCamaraEnrolamiento();
  if (sub === "bitacora") renderizarBitacoras();
}

function cargarSelectoresSedes() {
  const optionsHtml = SEDES.map(s => `<option value="${s.id}">${s.nombre}</option>`).join("");
  const selectKiosco = document.getElementById("selectSedeKiosco");
  const selectEnroll = document.getElementById("enrollSede");

  selectKiosco.innerHTML = optionsHtml;
  selectEnroll.innerHTML = optionsHtml;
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
  document.getElementById("kioscoSedeBadge").textContent = `Sede: ${sede.nombre}`;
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
    gpsText.textContent = "Sin GPS";
    gpsDot.className = "w-2 h-2 rounded-full bg-red-500";
    return;
  }

  gpsText.textContent = "Ubicando...";
  gpsDot.className = "w-2 h-2 rounded-full bg-amber-400 animate-pulse";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      ubicacionActual = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        precision: Math.round(pos.coords.accuracy)
      };
      gpsText.textContent = `GPS ±${ubicacionActual.precision}m`;
      gpsDot.className = "w-2 h-2 rounded-full bg-[#16a34a]";
      evaluarGeocerca();
    },
    () => {
      gpsText.textContent = "GPS bloqueado";
      gpsDot.className = "w-2 h-2 rounded-full bg-red-500";
      document.getElementById("kioscoGeoStatus").innerHTML = `<span class="text-red-400">Activa los permisos de ubicación</span>`;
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
  const statusEl = document.getElementById("kioscoGeoStatus");

  if (!ubicacionActual) {
    statusEl.textContent = "Esperando señal GPS...";
    return;
  }

  if (!sede || !sede.lat) {
    dentroDeGeocerca = true;
    distanciaActualMetros = 0;
    statusEl.innerHTML = `<span class="text-[#16a34a]">Ubicación libre activa</span>`;
    return;
  }

  distanciaActualMetros = calcularDistanciaMetros(
    ubicacionActual.lat,
    ubicacionActual.lng,
    sede.lat,
    sede.lng
  );

  if (distanciaActualMetros <= sede.radioMetros) {
    dentroDeGeocerca = true;
    statusEl.innerHTML = `<span class="text-[#16a34a]">✓ Dentro de geocerca (${distanciaActualMetros} m)</span>`;
  } else {
    dentroDeGeocerca = false;
    statusEl.innerHTML = `<span class="text-amber-400">⚠ Fuera de rango (${distanciaActualMetros} m / máx ${sede.radioMetros} m)</span>`;
  }
}

async function iniciarKiosco() {
  if (!modelosCargados) {
    mostrarToast("Espera a que terminen de cargar los modelos faciales.", "error");
    return;
  }

  const empleados = obtenerEmpleados();
  if (empleados.length === 0) {
    mostrarToast("Primero enrola al menos un elemento en el Panel de Oficina.", "error");
    return;
  }

  reconstruirFaceMatcher();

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
    document.getElementById("btnIniciarKiosco").classList.add("hidden");
    document.getElementById("btnDetenerKiosco").classList.remove("hidden");

    const badge = document.getElementById("scanStateBadge");
    badge.textContent = "Escaneando...";
    badge.className = "text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#16a34a]/20 text-[#16a34a] border border-[#16a34a]/40";
    document.getElementById("scanStatusText").textContent = "Coloca el rostro dentro del óvalo para fichar en automático.";

    kioscoInterval = setInterval(escanearRostroKiosco, 900);
  } catch {
    mostrarToast("No se pudo abrir la cámara. Verifica permisos HTTPS.", "error");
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

  document.getElementById("kioscoVideo").classList.add("hidden");
  document.getElementById("kioscoFaceGuide").classList.add("hidden");
  document.getElementById("kioscoPlaceholder").classList.remove("hidden");
  document.getElementById("btnDetenerKiosco").classList.add("hidden");
  document.getElementById("btnIniciarKiosco").classList.remove("hidden");

  const ring = document.getElementById("faceRing");
  ring.classList.remove("ring-match", "ring-unknown");

  const badge = document.getElementById("scanStateBadge");
  badge.textContent = "Inactivo";
  badge.className = "text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-zinc-900 text-zinc-400 border border-zinc-800";
  document.getElementById("scanStatusText").textContent = "Presiona iniciar para activar el reloj checador facial.";
}

async function escanearRostroKiosco() {
  if (procesandoFrame || !kioscoStream || !faceMatcher) return;
  const video = document.getElementById("kioscoVideo");
  if (video.readyState !== 4) return;

  procesandoFrame = true;
  const ring = document.getElementById("faceRing");
  const statusText = document.getElementById("scanStatusText");

  try {
    const detection = await faceapi
      .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor();

    if (!detection) {
      ring.classList.remove("ring-match", "ring-unknown");
      statusText.textContent = "Esperando rostro frente a la cámara...";
      procesandoFrame = false;
      return;
    }

    const bestMatch = faceMatcher.findBestMatch(detection.descriptor);

    if (bestMatch.label === "unknown") {
      ring.classList.remove("ring-match");
      ring.classList.add("ring-unknown");
      statusText.textContent = "Rostro no reconocido. Si eres cubre-turno usa el botón de Eventual.";
      procesandoFrame = false;
      return;
    }

    const empleado = obtenerEmpleados().find(e => e.id === bestMatch.label);
    if (!empleado) {
      procesandoFrame = false;
      return;
    }

    const ahoraMs = Date.now();
    const ultimoMs = ultimoFichajePorEmpleado[empleado.id] || 0;

    if (ahoraMs - ultimoMs < COOLDOWN_MS) {
      ring.classList.add("ring-match");
      const restantes = Math.ceil((COOLDOWN_MS - (ahoraMs - ultimoMs)) / 60000);
      statusText.textContent = `${empleado.nombre} ya registró hace un momento (espera ${restantes} min).`;
      procesandoFrame = false;
      return;
    }

    ring.classList.remove("ring-unknown");
    ring.classList.add("ring-match");

    ultimoFichajePorEmpleado[empleado.id] = ahoraMs;
    const fotoEvidencia = capturarEvidenciaDesdeVideo(video, "kioscoCaptureCanvas");
    const tipo = determinarSiguienteTipo(empleado.id);

    registrarMovimiento({
      empleadoId: empleado.id,
      nombre: empleado.nombre,
      puesto: empleado.puesto,
      modo: "plantilla",
      motivo: "",
      tipo,
      foto: fotoEvidencia
    });

    mostrarTarjetaMatch(empleado.nombre, tipo, fotoEvidencia);
    statusText.textContent = `✓ ${tipo} registrada automáticamente para ${empleado.nombre}`;
  } catch {
    statusText.textContent = "Ajusta la iluminación y mira de frente.";
  }

  procesandoFrame = false;
}

function determinarSiguienteTipo(empleadoId) {
  const hoy = new Date().toLocaleDateString("es-MX");
  const historial = obtenerHistorial();
  const ultimoHoy = historial.find(r => r.empleadoId === empleadoId && r.fecha === hoy);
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
    : "Sin GPS";
  ctx.fillText(`${ts} | GPS: ${coords}`, 12, canvas.height - 16);

  return canvas.toDataURL("image/jpeg", 0.7);
}

function mostrarTarjetaMatch(nombre, tipo, foto) {
  const card = document.getElementById("matchCard");
  document.getElementById("matchPhoto").src = foto;
  const tipoEl = document.getElementById("matchTipo");
  tipoEl.textContent = `${tipo} REGISTRADA`;
  tipoEl.className = tipo === "ENTRADA"
    ? "text-[10px] font-extrabold uppercase tracking-wider text-[#16a34a]"
    : "text-[10px] font-extrabold uppercase tracking-wider text-[#AB1628]";

  document.getElementById("matchNombre").textContent = nombre;
  const hora = new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  const geoTxt = dentroDeGeocerca ? "En geocerca" : `Fuera de rango (${distanciaActualMetros || 0}m)`;
  document.getElementById("matchMeta").textContent = `${hora} • ${geoTxt}`;

  card.classList.remove("hidden");
  setTimeout(() => {
    card.classList.add("hidden");
  }, 4500);
}

function registrarMovimiento({ empleadoId, nombre, puesto, modo, motivo, tipo, foto }) {
  const sede = SEDES.find(s => s.id === sedeKioscoActual) || SEDES[0];
  const ahora = new Date();

  const registro = {
    id: Date.now(),
    empleadoId,
    nombre,
    puesto: puesto || (modo === "eventual" ? "Eventual" : "Guardia"),
    modo,
    motivo,
    tipo,
    sedeId: sede.id,
    sedeNombre: sede.nombre,
    fecha: ahora.toLocaleDateString("es-MX"),
    hora: ahora.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }),
    lat: ubicacionActual ? ubicacionActual.lat : null,
    lng: ubicacionActual ? ubicacionActual.lng : null,
    enGeocerca: dentroDeGeocerca,
    distancia: distanciaActualMetros,
    foto
  };

  const historial = obtenerHistorial();
  historial.unshift(registro);
  guardarHistorialStorage(historial);
  renderizarBitacoras();
  mostrarToast(`${tipo}: ${nombre}`, "ok");
}

async function iniciarCamaraEnrolamiento() {
  try {
    detenerCamaraEnrolamiento();
    enrollStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });

    const video = document.getElementById("enrollVideo");
    video.srcObject = enrollStream;
    video.classList.remove("hidden");

    document.getElementById("enrollPreview").classList.add("hidden");
    document.getElementById("enrollPlaceholder").classList.add("hidden");
    document.getElementById("btnEnrollSnap").classList.remove("hidden");
  } catch {
    mostrarToast("No se pudo abrir la webcam.", "error");
  }
}

function detenerCamaraEnrolamiento() {
  if (enrollStream) {
    enrollStream.getTracks().forEach(t => t.stop());
    enrollStream = null;
  }
  const video = document.getElementById("enrollVideo");
  if (video) video.classList.add("hidden");
  const btnSnap = document.getElementById("btnEnrollSnap");
  if (btnSnap) btnSnap.classList.add("hidden");
}

async function capturarRostroEnrolamiento() {
  const video = document.getElementById("enrollVideo");
  const canvas = document.getElementById("enrollCanvas");
  const preview = document.getElementById("enrollPreview");

  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  preview.src = dataUrl;
  preview.classList.remove("hidden");
  detenerCamaraEnrolamiento();

  await analizarImagenEnrolamiento(preview, dataUrl);
}

function procesarFotoSubida(event) {
  const file = event.target.files[0];
  if (!file) return;
  detenerCamaraEnrolamiento();

  const reader = new FileReader();
  reader.onload = () => {
    const preview = document.getElementById("enrollPreview");
    preview.src = reader.result;
    preview.classList.remove("hidden");
    document.getElementById("enrollPlaceholder").classList.add("hidden");
    preview.onload = () => analizarImagenEnrolamiento(preview, reader.result);
  };
  reader.readAsDataURL(file);
}

async function analizarImagenEnrolamiento(imgElement, dataUrl) {
  const status = document.getElementById("enrollFaceStatus");
  status.textContent = "Analizando rostro...";
  status.className = "text-[11px] font-semibold text-amber-400";
  enrollDescriptor = null;
  enrollPhotoBase64 = null;

  try {
    const detection = await faceapi
      .detectSingleFace(imgElement, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor();

    if (!detection) {
      status.textContent = "No se detectó un rostro claro";
      status.className = "text-[11px] font-semibold text-red-400";
      mostrarToast("No se detectó rostro. Usa una foto de frente y con buena luz.", "error");
      return;
    }

    enrollDescriptor = Array.from(detection.descriptor);
    enrollPhotoBase64 = dataUrl;
    status.textContent = "Rostro listo ✓ (128 pts)";
    status.className = "text-[11px] font-semibold text-[#16a34a]";
    mostrarToast("Vector biométrico generado correctamente.", "ok");
  } catch {
    status.textContent = "Error al analizar";
    status.className = "text-[11px] font-semibold text-red-400";
  }
}

function guardarEmpleado() {
  const nombre = document.getElementById("enrollNombre").value.trim();
  const id = document.getElementById("enrollId").value.trim().toUpperCase();
  const puesto = document.getElementById("enrollPuesto").value.trim() || "Guardia";
  const sedeId = document.getElementById("enrollSede").value;
  const sedeObj = SEDES.find(s => s.id === sedeId);

  if (!nombre || !id) {
    mostrarToast("Ingresa el nombre completo y el ID de empleado.", "error");
    return;
  }
  if (!enrollDescriptor || !enrollPhotoBase64) {
    mostrarToast("Primero captura o sube una foto válida para generar el rostro.", "error");
    return;
  }

  const empleados = obtenerEmpleados();
  const existeIndex = empleados.findIndex(e => e.id === id);

  const nuevoEmpleado = {
    id,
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
  document.getElementById("enrollId").value = "";
  document.getElementById("enrollPuesto").value = "";
  document.getElementById("enrollFile").value = "";
  document.getElementById("enrollPreview").classList.add("hidden");
  document.getElementById("enrollPlaceholder").classList.remove("hidden");
  document.getElementById("enrollFaceStatus").textContent = "Sin rostro procesado";
  document.getElementById("enrollFaceStatus").className = "text-[11px] font-semibold text-amber-400";
  enrollDescriptor = null;
  enrollPhotoBase64 = null;

  mostrarToast(`${nombre} enrolado en plantilla.`, "ok");
}

function eliminarEmpleado(id) {
  const empleados = obtenerEmpleados().filter(e => e.id !== id);
  guardarEmpleadosStorage(empleados);
  reconstruirFaceMatcher();
  renderizarEmpleados();
  mostrarToast("Elemento eliminado de la plantilla.", "ok");
}

function renderizarEmpleados() {
  const contenedor = document.getElementById("listaEmpleados");
  const empleados = obtenerEmpleados();
  document.getElementById("countEmpleados").textContent = `${empleados.length} elementos`;

  if (empleados.length === 0) {
    contenedor.innerHTML = `<p class="text-xs text-zinc-500 text-center py-4">Aún no hay personal enrolado. Da de alta el primero arriba.</p>`;
    return;
  }

  contenedor.innerHTML = empleados.map(emp => `
    <div class="flex items-center gap-3 p-2.5 rounded-xl bg-black/70 border border-zinc-800">
      <img src="${emp.foto}" class="w-11 h-11 rounded-lg object-cover border border-zinc-700 shrink-0" />
      <div class="flex-1 min-w-0">
        <p class="text-xs font-bold text-white truncate">${emp.nombre}</p>
        <p class="text-[11px] text-zinc-400 truncate">${emp.id} • ${emp.puesto}</p>
        <p class="text-[10px] text-[#16a34a] truncate">${emp.sedeNombre}</p>
      </div>
      <button onclick="eliminarEmpleado('${emp.id}')" class="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-red-950 text-[11px] font-bold text-zinc-400 hover:text-red-400 border border-zinc-800 transition">
        Baja
      </button>
    </div>
  `).join("");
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
}

function setTipoEventual(tipo) {
  evTipoActual = tipo;
  const bIn = document.getElementById("evBtnEntrada");
  const bOut = document.getElementById("evBtnSalida");
  if (tipo === "ENTRADA") {
    bIn.className = "py-2 rounded-xl text-xs font-bold bg-[#16a34a] text-white";
    bOut.className = "py-2 rounded-xl text-xs font-bold bg-zinc-900 text-zinc-400 border border-zinc-800";
  } else {
    bOut.className = "py-2 rounded-xl text-xs font-bold bg-[#AB1628] text-white";
    bIn.className = "py-2 rounded-xl text-xs font-bold bg-zinc-900 text-zinc-400 border border-zinc-800";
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
    mostrarToast("No se pudo abrir la cámara.", "error");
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
    mostrarToast("Escribe el nombre del elemento eventual.", "error");
    return;
  }
  if (!evPhotoBase64) {
    mostrarToast("Toma la selfie de evidencia del eventual.", "error");
    return;
  }

  registrarMovimiento({
    empleadoId: `EV-${Date.now().toString().slice(-4)}`,
    nombre,
    puesto: "Eventual",
    modo: "eventual",
    motivo,
    tipo: evTipoActual,
    foto: evPhotoBase64
  });

  cerrarModalEventual();
}

function renderizarBitacoras() {
  const historial = obtenerHistorial();
  const hoy = new Date().toLocaleDateString("es-MX");
  const deHoy = historial.filter(r => r.fecha === hoy);

  document.getElementById("countHoyKiosco").textContent = `${deHoy.length} registros`;
  const kioscoCont = document.getElementById("kioscoRecientes");

  if (deHoy.length === 0) {
    kioscoCont.innerHTML = `<p class="text-xs text-zinc-500 text-center py-3">Sin marcaciones en este turno.</p>`;
  } else {
    kioscoCont.innerHTML = deHoy.slice(0, 6).map(item => generarCardRegistro(item)).join("");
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
  return `
    <div class="flex items-center gap-3 p-2.5 rounded-xl bg-black/75 border border-zinc-800">
      <img src="${item.foto}" class="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0" />
      <div class="flex-1 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold text-white truncate">${item.nombre}</p>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${item.tipo === 'ENTRADA' ? 'bg-[#16a34a]/20 text-[#16a34a]' : 'bg-[#AB1628]/25 text-[#ff6b7a]'}">
            ${item.tipo} • ${item.hora.slice(0, 5)}
          </span>
        </div>
        <p class="text-[11px] text-zinc-400 truncate">${item.sedeNombre} • ${item.fecha}</p>
        <div class="flex items-center gap-2 mt-0.5 flex-wrap">
          ${item.modo === 'eventual' ? `<span class="text-[10px] text-amber-400 font-semibold">Eventual: ${item.motivo}</span>` : `<span class="text-[10px] text-zinc-500">${item.empleadoId}</span>`}
          <span class="text-[10px] ${item.enGeocerca ? 'text-[#16a34a]' : 'text-amber-400'}">
            ${item.enGeocerca ? '✓ En geocerca' : `⚠ A ${item.distancia || 0}m`}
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

  const encabezados = ["Fecha", "Hora", "ID", "Nombre", "Tipo", "Modo", "Motivo", "Sede", "Geocerca", "Distancia_m", "Lat", "Lng"];
  const filas = historial.map(r => [
    r.fecha,
    r.hora,
    r.empleadoId,
    `"${r.nombre}"`,
    r.tipo,
    r.modo,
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
