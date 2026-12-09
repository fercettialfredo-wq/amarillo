const SEDES = [
  { id: "sede_1", nombre: "Residencial Gardenias", lat: 19.3467, lng: -99.1892, radioMetros: 150 },
  { id: "sede_2", nombre: "Residencial SEI", lat: 19.3910, lng: -99.2720, radioMetros: 150 },
  { id: "sede_3", nombre: "Fuente Azul", lat: 19.4326, lng: -99.1332, radioMetros: 150 },
  { id: "sede_4", nombre: "Único de Coyoacán", lat: 19.3500, lng: -99.1620, radioMetros: 150 },
  { id: "sede_libre", nombre: "Punto Abierto / Supervisión Móvil", lat: null, lng: null, radioMetros: null }
];

let modoActual = "plantilla";
let ubicacionActual = null;
let dentroDeGeocerca = false;
let distanciaActualMetros = null;
let streamActivo = null;
let fotoBase64 = null;

document.addEventListener("DOMContentLoaded", () => {
  cargarSedes();
  actualizarReloj();
  setInterval(actualizarReloj, 1000);
  obtenerUbicacion();
  renderizarHistorial();
});

function cargarSedes() {
  const select = document.getElementById("selectSede");
  select.innerHTML = SEDES.map(s => `<option value="${s.id}">${s.nombre}</option>`).join("");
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

function setModo(modo) {
  modoActual = modo;
  const tabP = document.getElementById("tabPlantilla");
  const tabE = document.getElementById("tabEventual");
  const extra = document.getElementById("campoEventualExtra");

  if (modo === "plantilla") {
    tabP.className = "py-2 text-xs font-bold rounded-lg bg-[#AB1628] text-white transition";
    tabE.className = "py-2 text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    extra.classList.add("hidden");
  } else {
    tabE.className = "py-2 text-xs font-bold rounded-lg bg-amber-600 text-white transition";
    tabP.className = "py-2 text-xs font-bold rounded-lg text-zinc-400 hover:text-white transition";
    extra.classList.remove("hidden");
  }
}

function obtenerUbicacion() {
  const gpsText = document.getElementById("gpsText");
  const gpsDot = document.getElementById("gpsDot");

  if (!navigator.geolocation) {
    gpsText.textContent = "Sin GPS";
    gpsDot.className = "w-2 h-2 rounded-full bg-red-500";
    mostrarToast("Tu navegador no soporta geolocalización.", "error");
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
      gpsDot.className = "w-2 h-2 rounded-full bg-emerald-400";
      evaluarGeocerca();
    },
    () => {
      gpsText.textContent = "GPS bloqueado";
      gpsDot.className = "w-2 h-2 rounded-full bg-red-500";
      document.getElementById("distanciaTexto").textContent = "Activa los permisos de ubicación";
      mostrarToast("Activa el GPS para poder registrar asistencia.", "error");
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
  const sedeId = document.getElementById("selectSede").value;
  const sede = SEDES.find(s => s.id === sedeId);
  const distEl = document.getElementById("distanciaTexto");

  if (!ubicacionActual) {
    distEl.textContent = "Esperando señal GPS...";
    return;
  }

  if (!sede.lat) {
    dentroDeGeocerca = true;
    distanciaActualMetros = 0;
    distEl.innerHTML = `<span class="text-emerald-400">Ubicación libre registrada</span>`;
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
    distEl.innerHTML = `<span class="text-emerald-400">Dentro de geocerca (${distanciaActualMetros} m)</span>`;
  } else {
    dentroDeGeocerca = false;
    distEl.innerHTML = `<span class="text-amber-400">Fuera de rango (${distanciaActualMetros} m / máx ${sede.radioMetros} m)</span>`;
  }
}

async function iniciarCamara() {
  try {
    detenerCamara();
    streamActivo = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });

    const video = document.getElementById("cameraStream");
    video.srcObject = streamActivo;
    video.classList.remove("hidden");

    document.getElementById("cameraPlaceholder").classList.add("hidden");
    document.getElementById("photoPreview").classList.add("hidden");
    document.getElementById("faceGuide").classList.remove("hidden");

    document.getElementById("btnAbrirCamara").classList.add("hidden");
    document.getElementById("btnRetomarFoto").classList.add("hidden");
    document.getElementById("btnTomarFoto").classList.remove("hidden");
  } catch {
    mostrarToast("No se pudo acceder a la cámara. Verifica permisos HTTPS.", "error");
  }
}

function capturarFoto() {
  const video = document.getElementById("cameraStream");
  const canvas = document.getElementById("photoCanvas");
  const preview = document.getElementById("photoPreview");

  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext("2d");

  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
  ctx.fillRect(0, canvas.height - 44, canvas.width, 44);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 14px Montserrat, sans-serif";
  const timestamp = new Date().toLocaleString("es-MX");
  const coords = ubicacionActual
    ? `${ubicacionActual.lat.toFixed(5)}, ${ubicacionActual.lng.toFixed(5)}`
    : "Sin GPS";
  ctx.fillText(`${timestamp}  |  GPS: ${coords}`, 12, canvas.height - 17);

  fotoBase64 = canvas.toDataURL("image/jpeg", 0.75);
  preview.src = fotoBase64;
  preview.classList.remove("hidden");

  detenerCamara();
  document.getElementById("cameraStream").classList.add("hidden");
  document.getElementById("faceGuide").classList.add("hidden");
  document.getElementById("btnTomarFoto").classList.add("hidden");
  document.getElementById("btnRetomarFoto").classList.remove("hidden");

  const status = document.getElementById("fotoStatus");
  status.textContent = "Capturada ✓";
  status.className = "text-[11px] font-semibold text-emerald-400";
}

function detenerCamara() {
  if (streamActivo) {
    streamActivo.getTracks().forEach(t => t.stop());
    streamActivo = null;
  }
}

function registrarAsistencia(tipo) {
  const nombre = document.getElementById("inputNombre").value.trim();
  const motivo = document.getElementById("inputMotivo").value.trim();
  const sedeSelect = document.getElementById("selectSede");
  const sedeNombre = sedeSelect.options[sedeSelect.selectedIndex].text;

  if (!nombre) {
    mostrarToast("Escribe tu nombre completo o ID.", "error");
    return;
  }
  if (!ubicacionActual) {
    mostrarToast("Se requiere ubicación GPS para fichar.", "error");
    return;
  }
  if (!fotoBase64) {
    mostrarToast("Toma tu selfie de validación antes de registrar.", "error");
    return;
  }

  const registro = {
    id: Date.now(),
    tipo,
    modo: modoActual,
    nombre,
    motivo: modoActual === "eventual" ? (motivo || "Cubre-turno") : "",
    sede: sedeNombre,
    fechaHora: new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }),
    lat: ubicacionActual.lat,
    lng: ubicacionActual.lng,
    enGeocerca: dentroDeGeocerca,
    distancia: distanciaActualMetros,
    foto: fotoBase64
  };

  const historial = JSON.parse(localStorage.getItem("asistencia_logs") || "[]");
  historial.unshift(registro);
  localStorage.setItem("asistencia_logs", JSON.stringify(historial));

  const badge = document.getElementById("shiftStatusBadge");
  if (tipo === "ENTRADA") {
    badge.textContent = `Turno activo • ${sedeNombre}`;
    badge.className = "px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30";
  } else {
    badge.textContent = "Turno finalizado";
    badge.className = "px-3 py-1 rounded-full text-xs font-semibold bg-zinc-800 text-zinc-300";
  }

  renderizarHistorial();
  mostrarToast(`${tipo} registrada correctamente.`, "ok");

  fotoBase64 = null;
  document.getElementById("photoPreview").classList.add("hidden");
  document.getElementById("cameraPlaceholder").classList.remove("hidden");
  document.getElementById("btnRetomarFoto").classList.add("hidden");
  document.getElementById("btnAbrirCamara").classList.remove("hidden");
  const status = document.getElementById("fotoStatus");
  status.textContent = "Pendiente";
  status.className = "text-[11px] font-semibold text-amber-400";
}

function renderizarHistorial() {
  const contenedor = document.getElementById("listaRegistros");
  const historial = JSON.parse(localStorage.getItem("asistencia_logs") || "[]");

  if (historial.length === 0) {
    contenedor.innerHTML = `<p class="text-xs text-zinc-500 text-center py-4">Aún no hay marcaciones registradas.</p>`;
    return;
  }

  contenedor.innerHTML = historial.map(item => `
    <div class="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800">
      <img src="${item.foto}" class="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0" />
      <div class="flex-1 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold text-white truncate">${item.nombre}</p>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md ${item.tipo === 'ENTRADA' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}">
            ${item.tipo} • ${item.fechaHora}
          </span>
        </div>
        <p class="text-[11px] text-zinc-400 truncate">${item.sede}</p>
        <div class="flex items-center gap-2 mt-0.5">
          ${item.modo === 'eventual' ? `<span class="text-[10px] text-amber-400 font-semibold">Eventual: ${item.motivo}</span>` : ''}
          <span class="text-[10px] ${item.enGeocerca ? 'text-emerald-400' : 'text-amber-400'}">
            ${item.enGeocerca ? '✓ En geocerca' : `⚠ A ${item.distancia}m`}
          </span>
        </div>
      </div>
    </div>
  `).join("");
}

function limpiarHistorial() {
  localStorage.removeItem("asistencia_logs");
  renderizarHistorial();
  mostrarToast("Historial local limpiado.", "ok");
}

function mostrarToast(mensaje, tipo) {
  const toast = document.getElementById("toast");
  toast.textContent = mensaje;
  toast.className = `fixed bottom-5 left-1/2 -translate-x-1/2 max-w-xs w-[90%] px-4 py-3 rounded-xl text-xs font-semibold text-center shadow-2xl transition-all duration-300 z-50 ${
    tipo === "error" ? "bg-red-600 text-white" : "bg-emerald-600 text-white"
  }`;
  toast.style.opacity = "1";
  setTimeout(() => { toast.style.opacity = "0"; }, 3000);
}
