/* ============================================================
   MAPA: seguimiento de maquinarias + puntos críticos
   ============================================================ */

const SUPABASE_URL = 'https://bfhfnldqwsrcpsdqpyat.supabase.co';
const SUPABASE_KEY = 'sb_publishable_z-jW4WrGLq7wEhCI_CW3Ig_vQZwtOMh';
const FUNC_PUSH = 'https://bfhfnldqwsrcpsdqpyat.supabase.co/functions/v1/send-push-notification';

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/* ------------------------------------------------------------
   Capas superpuestas ajustables
   ------------------------------------------------------------ */
const CAPAS = {
    canales: {
        id: 1,
        nombre: 'Seguimiento de maquinarias',
        archivo: 'assets/mapa-canales.png',
        norte: -10.6248, sur: -10.7800, este: -77.6800, oeste: -77.8859,
        opacidad: 0.55,
        overlay: null
    },
    puntos: {
        id: 2,
        nombre: 'Puntos críticos',
        // 👇 CAMBIAMOS LA IMAGEN A LA DE CANALES
        archivo: 'assets/mapa-canales.png', 
        // 👇 COPIAMOS LAS COORDENADAS DE "canales" PARA QUE LA IMAGEN ENCAJE PERFECTO
        norte: -10.6248, sur: -10.7800, este: -77.6800, oeste: -77.8859, 
        opacidad: 0.55, // Le bajé la opacidad para que se vea igual que antes
        overlay: null
    }
};

let capaActiva = 'puntos';
let mapa;
let modoAjuste = false;
let marcNO = null;
let marcSE = null;
let marcadoresUnidades = [];
let simulando = false;
let ultimoEnvio = 0;
let mostrarUnidades = true;
let mostrarCompuertas = true;
let mostrarPuntos = true;

/* ------------------------------------------------------------
   Sesion y permisos
   La sesion del conductor se lee de la base al arrancar (por el id del
   equipo). localStorage ya no decide si hay turno.
   ------------------------------------------------------------ */
let SESION_CONDUCTOR = null;

function sesionConductor() {
    return SESION_CONDUCTOR;
}

const CLAVE_DISPOSITIVO = 'pc_dispositivo';

function dispositivoEquipo() {
    try {
        if (window.AndroidUbicacion && window.AndroidUbicacion.obtenerDispositivo) {
            const nativo = String(window.AndroidUbicacion.obtenerDispositivo() || '').trim();
            if (nativo) return nativo;
        }
    } catch (e) {}
    try {
        let id = localStorage.getItem(CLAVE_DISPOSITIVO);
        if (!id) {
            id = 'web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
            localStorage.setItem(CLAVE_DISPOSITIVO, id);
        }
        return id;
    } catch (e) {
        return '';
    }
}

async function cargarSesionConductor() {
    const disp = dispositivoEquipo();
    if (!disp) return null;

    const buscar = async () => {
        try {
            const { data, error } = await db.rpc('sesion_unidad_por_dispositivo', { p_dispositivo: disp });
            if (error || !data || !data.ok) return null;
            return {
                unidad: data.unidad,
                nombre: data.user_id,
                dni: data.dni,
                inicio: data.inicio,
                dispositivo: disp
            };
        } catch (e) {
            return null;
        }
    };

    const directa = await buscar();
    if (directa) { SESION_CONDUCTOR = directa; return directa; }

    // Turno abierto por una version anterior (sin id de equipo): el celular
    // guarda usuario y unidad en sus preferencias nativas. La base confirma
    // que ese turno sigue abierto y a nombre de esa persona; solo entonces se
    // anota el equipo en ese turno. NUNCA se crea ni se recupera un turno
    // desde la memoria del telefono: si lo liberaron, se pide DNI otra vez.
    let nativa = '';
    try {
        if (window.AndroidUbicacion && window.AndroidUbicacion.obtenerSesionGuardada) {
            nativa = String(window.AndroidUbicacion.obtenerSesionGuardada() || '');
        }
    } catch (e) { nativa = ''; }

    if (nativa && nativa.indexOf('|') > 0) {
        const partes = nativa.split('|');
        const usuario = partes[0].trim();
        const unidad = partes[1].trim();
        if (usuario && unidad) {
            try {
                const { data } = await db.rpc('adoptar_turno', {
                    p_unidad: unidad,
                    p_user_id: usuario,
                    p_dispositivo: disp
                });
                if (data && data.ok) {
                    const adoptada = await buscar();
                    if (adoptada) { SESION_CONDUCTOR = adoptada; return adoptada; }
                }
            } catch (e) {}
        }
    }

    return null;
}

function usuarioPlan() {
    try { return JSON.parse(localStorage.getItem('pc_user') || 'null'); } catch (e) { return null; }
}

function normalizar(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

/* Quién ve el mapa: toda la Gerencia de Campo, el gerente directo de cada
   gerencia y César Chunga (el único que lo edita). Nadie más. */

/* Permisos de visibilidad por persona (los pone el panel «Personas»).
   Si la sesión viene de una versión anterior sin los campos, se usa el
   criterio viejo para no dejar a nadie afuera. */
function permisosMapa(u) {
    if (!u) return { medidas: false, mapa: false, compuertas: false };
    if (typeof u.puede_medidas !== 'boolean' && typeof u.puede_mapa !== 'boolean') {
        const mapa = ['gerente_general', 'gerencial_legal', 'gdo', 'gerente_campo'].indexOf(u.rol) !== -1
                  || normalizar(u.gerencia_key || '').indexOf('gerencia de campo') === 0
                  || normalizar((u.seccion || '') + ' ' + (u.area || '')).indexOf('seguridad industrial') !== -1
                  || normalizar(u.area || '').indexOf('chunga') !== -1;
        const soloCompuertas = String(u.gerencia_key || '').trim().toUpperCase() === 'GERENCIA DE CAMPO'
                            && String(u.rol || '').trim().toLowerCase() === 'area';
        return { medidas: !soloCompuertas, mapa: mapa && !soloCompuertas, compuertas: mapa || soloCompuertas };
    }
    return {
        medidas: u.puede_medidas === true,
        mapa: u.puede_mapa === true,
        compuertas: u.puede_compuertas === true || u.puede_mapa === true
    };
}

function accesoPermitido() {
    if (sesionConductor()) return true;
    const u = usuarioPlan();
    if (!u) return false;
    const p = permisosMapa(u);
    if (p.mapa || p.compuertas) return true;
    return puedeEditarMapa();
}

/* Editar el mapa (puntos, líneas, máquinas, georreferencia) es solo de
   Seguridad Industrial —César Chunga—. El resto entra y ve todo lo que él publica. */
function puedeEditarMapa() {
    if (sesionConductor()) return false;
    const u = usuarioPlan();
    if (!u) return false;
    
    // AGREGA ESTA LÍNEA PARA PERMITIR AL GERENTE GENERAL
    if (u.rol === 'gerente_general') return true; 

    const texto = normalizar((u.seccion || '') + ' ' + (u.area || ''));
    
    // O si prefieres dárselo por tu nombre exacto, agrégalo aquí:
    return texto.includes('seguridad industrial') || texto.includes('chunga') || texto.includes('melgar belmont');
}

function esMovil() {
    return window.innerWidth < 900 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/* Editar la ficha del punto (responsable, equipos) y subir sus fotos.
   Se abre a Gerencia de Campo y a Seguridad Industrial, sin pasar por el
   modo edición del mapa: mover puntos, dibujar y las máquinas siguen
   siendo solo de Seguridad Industrial. */
function puedeEditarPunto() {
    if (sesionConductor()) return false;
    if (puedeEditarMapa()) return true;
    const u = usuarioPlan();
    if (!u) return false;
    const clave = normalizar(u.gerencia_key || '');
    const rol = normalizar(u.rol || '');
    const texto = normalizar((u.seccion || '') + ' ' + (u.area || ''));
    return clave.indexOf('gerencia de campo') === 0
        || rol === 'gerente_campo'
        || texto.indexOf('gerencia de campo') !== -1;
}

/* ------------------------------------------------------------
   Fondo del mapa
   Sentinel-2 cloudless (EOX, CC BY 4.0) es el fondo normal: libre, 10 m por
   píxel y sin cuota. Esri «World Imagery» (© Esri, Maxar) tiene más detalle,
   pero se cobra por tile arriba de 2 millones al mes, así que queda como capa
   opcional para pocos roles.

   Para habilitarla: generar una API key en ArcGIS Location Platform restringida
   al dominio de la app y pegarla acá abajo. Sin clave, el botón no aparece.
   ------------------------------------------------------------ */
const CLAVE_ESRI = 'AAPTaBLvV4_KJp6HMTz__7qr5AQ..5mvKfo9oiozrkyq8yTLYC4BRDRQwh2LS3geDcBClh2bA3pyrGQwAIZJlxPAiJW0xG1M88c8iROHKbK1pVHjCjRS20XQ0Trr4kgBl67D0Fiz6u8dxskhlRCfDV3TOgHEGa420MhggKv6H783cEqYfSFNsXMcgXGWwcwH9BJ4xTzae8zyTvU8O70J8WeNlK_raGYDzEx0hZ2niOQf_WEZj8MoX9fOl8DNPy652QDI74Lz8pGdQnwtw2ug.AT1_eewcXHnE';
const FONDO_SENTINEL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
const FONDO_ESRI = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=' + CLAVE_ESRI;
const ATRIB_SENTINEL = 'Sentinel-2 cloudless — <a href="https://s2maps.eu" target="_blank" rel="noopener">s2maps.eu</a> · EOX IT Services GmbH · CC BY 4.0 · datos Copernicus modificados';
const ATRIB_ESRI = 'Imágenes © Esri, Maxar';
const CLAVE_FONDO = 'pc_fondo_mapa';

let capaFondo = null;
let nombreFondo = 'sentinel';

function puedeAltaResolucion() {
    if (!CLAVE_ESRI) return false;
    if (sesionConductor()) return false;
    const u = usuarioPlan();
    if (!u) return false;
    if (['gerente_general', 'gerencial_legal', 'gdo', 'gerente_campo'].indexOf(u.rol) !== -1) return true;
    return puedeEditarMapa();
}

function crearCapaFondo(nombre) {
    const esEsri = nombre === 'esri';
    const capa = L.tileLayer(esEsri ? FONDO_ESRI : FONDO_SENTINEL, {
        maxZoom: 18,
        /* Esri tiene detalle hasta z17 en Paramonga; Sentinel-2 llega a z14
           por sus 10 m por píxel. Arriba de eso Leaflet amplía. */
        maxNativeZoom: esEsri ? 17 : 14,
        attribution: esEsri ? ATRIB_ESRI : ATRIB_SENTINEL
    });
    if (esEsri) {
        capa.on('tileerror', () => {
            if (nombreFondo !== 'esri') return;
            avisoFondo('No se pudo cargar la imagen de alta resolución. Vuelvo al fondo libre.');
            aplicarFondo('sentinel');
        });
    }
    return capa;
}

function aplicarFondo(nombre) {
    if (!mapa) return;
    if (nombre === 'esri' && !puedeAltaResolucion()) nombre = 'sentinel';
    if (capaFondo) mapa.removeLayer(capaFondo);
    capaFondo = crearCapaFondo(nombre);
    capaFondo.addTo(mapa);
    if (capaFondo.bringToBack) capaFondo.bringToBack();
    nombreFondo = nombre;
    try { localStorage.setItem(CLAVE_FONDO, nombre); } catch (e) {}
    actualizarBotonFondo();
}

function actualizarBotonFondo() {
    const b = document.getElementById('btn-fondo');
    if (!b) return;
    const esEsri = nombreFondo === 'esri';
    b.innerHTML = '<i class="fas fa-layer-group"></i> ' + (esEsri ? 'Alta resolución ON' : 'Alta resolución');
    b.style.background = esEsri ? '#1d4ed8' : '#0f172a';
}

function avisoFondo(texto) {
    let caja = document.getElementById('aviso-fondo');
    if (!caja) {
        caja = document.createElement('div');
        caja.id = 'aviso-fondo';
        caja.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:26px;z-index:4000;' +
            'background:rgba(15,23,42,.94);color:#fff;padding:10px 14px;border-radius:10px;' +
            'font-size:.76rem;font-weight:600;max-width:88vw;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.3);';
        document.body.appendChild(caja);
    }
    caja.textContent = texto;
    clearTimeout(avisoFondo._t);
    avisoFondo._t = setTimeout(() => { if (caja.parentNode) caja.parentNode.removeChild(caja); }, 3200);
}

/* La barra blanca va por encima del mapa, así que los controles de Leaflet
   (zoom y botón de alta resolución) quedaban escondidos debajo. Se empuja el
   contenedor de controles lo que mide la barra y se recalcula al cambiar el
   tamaño de la ventana, porque en el celular la barra ocupa más alto. */
function ajustarControlesAlMapa() {
    const barra = document.querySelector('.barra');
    const alto = barra ? Math.ceil(barra.getBoundingClientRect().height) : 0;
    document.querySelectorAll('.leaflet-top').forEach((el) => { el.style.top = (alto + 6) + 'px'; });
}

function crearBotonFondo() {
    if (!puedeAltaResolucion() || document.getElementById('btn-fondo')) return;
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.id = 'btn-fondo';
    boton.title = 'Cambiar entre imagen satelital libre y de alta resolución';
    boton.style.cssText = 'display:flex;align-items:center;gap:6px;background:#0f172a;color:#fff;' +
        'border:none;border-radius:8px;padding:8px 10px;font-size:.72rem;font-weight:700;' +
        'box-shadow:0 2px 8px rgba(15,23,42,.3);cursor:pointer;';
    boton.addEventListener('click', () => {
        if (nombreFondo !== 'esri') {
            aplicarFondo('esri');
            avisoFondo('Imagen de alta resolución (Esri). Consume la cuota mensual de la cuenta.');
        } else {
            aplicarFondo('sentinel');
            avisoFondo('Fondo satelital libre (Sentinel-2).');
        }
    });

    const control = L.control({ position: 'topright' });
    control.onAdd = function () {
        const caja = L.DomUtil.create('div');
        caja.appendChild(boton);
        L.DomEvent.disableClickPropagation(caja);
        return caja;
    };
    control.addTo(mapa);
    actualizarBotonFondo();
}

/* ------------------------------------------------------------
   Inicio
   ------------------------------------------------------------ */
function iniciarMapa() {
    if (!accesoPermitido()) {
        const m = document.getElementById('sin-acceso');
        if (m) m.style.display = 'flex';
        const barra = document.querySelector('.barra');
        if (barra) barra.style.display = 'none';
        return;
    }

    mapa = L.map('mapa', { zoomControl: true, maxZoom: 18 }).setView([-10.7100, -77.7900], 13);

    /* Se respeta el fondo elegido la última vez; si era Esri y ya no hay clave
       o el rol no alcanza, aplicarFondo lo devuelve a Sentinel solo. */
    let fondoGuardado = null;
    try { fondoGuardado = localStorage.getItem(CLAVE_FONDO); } catch (e) {}
    aplicarFondo(fondoGuardado === 'esri' ? 'esri' : 'sentinel');
    crearBotonFondo();

    /* Los controles del mapa no deben quedar debajo de la barra blanca. En el
       celular la barra cambia de alto cuando se acomodan sus filas, así que se
       observa su tamaño en vez de calcularlo una sola vez. */
    ajustarControlesAlMapa();
    setTimeout(ajustarControlesAlMapa, 400);
    window.addEventListener('resize', ajustarControlesAlMapa);
    if (window.ResizeObserver) {
        const barra = document.querySelector('.barra');
        if (barra) new ResizeObserver(ajustarControlesAlMapa).observe(barra);
    }

    mapa.on('click', async (e) => {
        if (editorActivo) { await clickEditor(e.latlng); return; }
        if (!simulando) return;
        await moverSimulacion(e.latlng.lat, e.latlng.lng);
    });

    cargarCapas();
    initCapasVectoriales();
    cargarUnidades();
    aplicarSesionConductor();
    setInterval(cargarUnidades, 30000);

    // Aviso de version nueva al entrar al mapa (APK)
    try {
        if (window.AndroidUbicacion && window.AndroidUbicacion.revisarActualizacion) {
            window.AndroidUbicacion.revisarActualizacion();
        }
    } catch (e) {}
}

/* ------------------------------------------------------------
   Capas
   ------------------------------------------------------------ */
function limites(capa) {
    return [[capa.sur, capa.oeste], [capa.norte, capa.este]];
}

function dibujarTodasLasCapas() {
    Object.keys(CAPAS).forEach(k => {
        const c = CAPAS[k];
        if (c.overlay) { mapa.removeLayer(c.overlay); c.overlay = null; }
        if (k !== capaActiva) return;

        c.overlay = L.imageOverlay(c.archivo, limites(c), {
            opacity: c.opacidad,
            interactive: false
        }).addTo(mapa);
    });
}

    async function cargarCapas() {
    try {
        const { data, error } = await db.from('mapa_capa').select('*');
        if (error) throw error;

        (data || []).forEach(fila => {
            const clave = Object.keys(CAPAS).find(k => CAPAS[k].id === fila.id);
            if (!clave) return;
            const c = CAPAS[clave];
            c.norte = fila.norte; c.sur = fila.sur; c.este = fila.este; c.oeste = fila.oeste;
            if (fila.opacidad != null) c.opacidad = fila.opacidad;
        });
        
        dibujarTodasLasCapas();
    
        // 👇 AGREGAMOS ESTO: Mueve la barrita a la opacidad real guardada
        const barra = document.getElementById('opacidad');
        if (barra) barra.value = Math.round(CAPAS[capaActiva].opacidad * 100);
        // 👆

        mapa.fitBounds(limites(CAPAS[capaActiva]), { padding: [30, 30] });
        actualizarControles();
    } catch (e) {
        console.error(e);
        const est = document.getElementById('estado');
        if (est) est.textContent = 'No se pudo leer la capa: ' + e.message;
    }
}

function mostrarCapa(clave) {
    /* No dejar una línea a medio dibujar: se guardaría en la pestaña equivocada */
    if (editorActivo && clave !== capaActiva) {
        terminarLinea(true);
        verticesLinea = [];
    }
    capaActiva = clave;

    document.querySelectorAll('.tab-capa').forEach(b => {
        b.classList.toggle('activo', b.dataset.capa === clave);
    });

    dibujarTodasLasCapas();
    aplicarVisibilidadCapas();

    const barra = document.getElementById('opacidad');
    if (barra) barra.value = Math.round(CAPAS[clave].opacidad * 100);

    const titulo = document.getElementById('leyenda-titulo');
    if (titulo) titulo.textContent = 'Ajustando: ' + CAPAS[clave].nombre;

    if (modoAjuste) crearMarcasEsquinas();
    actualizarControles();
}

function actualizarControles() {
    const botonEd = document.getElementById('btn-editar-puntos');
    if (botonEd) {
        const puede = !esMovil() && puedeEditarMapa();
        botonEd.style.display = puede ? 'inline-flex' : 'none';
    }

    // Nos aseguramos de que el botón de gestión de compuertas sea visible si el usuario tiene permiso
    const botonCompuertas = document.getElementById('btn-compuertas');
    if (botonCompuertas) {
        botonCompuertas.style.display = 'inline-flex';
    }

    /* «Ajustar capa» solo se muestra dentro del editor */
    const botonAjustar = document.getElementById('btn-ajustar');
    if (botonAjustar) botonAjustar.style.display = 'none';
}

/* ------------------------------------------------------------
   Ajuste de la capa activa
   ------------------------------------------------------------ */
function alternarAjuste() {
    if (!puedeEditarMapa()) return;
    modoAjuste = !modoAjuste;

    document.getElementById('btn-ajustar').classList.toggle('activo', modoAjuste);
    document.getElementById('leyenda').style.display = modoAjuste ? 'block' : 'none';

    const titulo = document.getElementById('leyenda-titulo');
    if (titulo) titulo.textContent = 'Ajustando: ' + CAPAS[capaActiva].nombre;

    if (modoAjuste) {
        crearMarcasEsquinas();
    } else {
        if (marcNO) { mapa.removeLayer(marcNO); marcNO = null; }
        if (marcSE) { mapa.removeLayer(marcSE); marcSE = null; }
    }
}

function pinEsquina(lat, lon, texto) {
    return L.marker([lat, lon], {
        draggable: true,
        icon: L.divIcon({
            className: '',
            html: `<div style="background:#10b981;color:#fff;padding:4px 8px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;">${texto}</div>`,
            iconAnchor: [18, 10]
        })
    }).addTo(mapa);
}

function crearMarcasEsquinas() {
    if (marcNO) { mapa.removeLayer(marcNO); marcNO = null; }
    if (marcSE) { mapa.removeLayer(marcSE); marcSE = null; }

    const c = CAPAS[capaActiva];
    marcNO = pinEsquina(c.norte, c.oeste, 'NO');
    marcSE = pinEsquina(c.sur, c.este, 'SE');

    marcNO.on('drag', (e) => {
        const p = e.target.getLatLng();
        c.norte = p.lat; c.oeste = p.lng;
        actualizarOverlayActivo();
    });

    marcSE.on('drag', (e) => {
        const p = e.target.getLatLng();
        c.sur = p.lat; c.este = p.lng;
        actualizarOverlayActivo();
    });
}

function actualizarOverlayActivo() {
    const c = CAPAS[capaActiva];
    if (c.overlay) c.overlay.setBounds(limites(c));
}

async function guardarCapa() {
    if (!puedeEditarMapa()) return;
    const c = CAPAS[capaActiva];
    const boton = document.getElementById('btn-guardar');
    boton.disabled = true;
    boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando';

    const { error } = await db.from('mapa_capa').upsert({
        id: c.id, norte: c.norte, sur: c.sur, este: c.este, oeste: c.oeste,
        opacidad: c.opacidad, actualizado_en: new Date().toISOString()
    }, { onConflict: 'id' });

    boton.disabled = false;
    boton.innerHTML = '<i class="fas fa-floppy-disk"></i> Guardar';

    const est = document.getElementById('estado');
    if (est) est.textContent = error ? 'Error al guardar: ' + error.message : 'Capa guardada ✓';

    if (!error) alternarAjuste();
}

let temporizadorOpacidad = null;

function cambiarOpacidad(valor) {
    const c = CAPAS[capaActiva];
    c.opacidad = Number(valor) / 100;
    if (c.overlay) c.overlay.setOpacity(c.opacidad);

    // Esperamos un momento a que dejes de mover el slider para guardar
    clearTimeout(temporizadorOpacidad);
    temporizadorOpacidad = setTimeout(async () => {
        try {
            // Usamos UPDATE en lugar de UPSERT para evitar el error de campos faltantes
            const { error } = await db.from('mapa_capa')
                .update({ 
                    opacidad: c.opacidad, 
                    actualizado_en: new Date().toISOString() 
                })
                .eq('id', c.id); // Solo actualiza la capa actual
            
            const est = document.getElementById('estado');
            if (error) {
                console.error('Error al guardar opacidad:', error);
                if (est) est.textContent = 'Error al guardar opacidad';
            } else {
                if (est) est.textContent = 'Opacidad guardada ✓';
            }
        } catch (e) {
            console.warn('No se pudo guardar la opacidad', e);
            const est = document.getElementById('estado');
            if (est) est.textContent = 'Error de red al guardar';
        }
    }, 800);
}

/* ------------------------------------------------------------
   Unidades en vivo
   ------------------------------------------------------------ */
async function cargarUnidades() {
    try {
        const { data, error } = await db.from('ubicaciones').select('*')
            .order('actualizado_en', { ascending: false });
        if (error) throw error;

        marcadoresUnidades.forEach(m => capaUnidades.removeLayer(m));
        marcadoresUnidades = [];

        (data || []).forEach(u => {
            const minutos = (Date.now() - new Date(u.actualizado_en).getTime()) / 60000;
            const color = minutos < 30 ? '#1e3a8a' : minutos < 120 ? '#f59e0b' : '#dc2626';
            const hora = new Date(u.actualizado_en).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

            const marcador = L.marker([u.lat, u.lon], {
                icon: L.divIcon({
                    className: '',
                    html: `<div style="font-size:22px;color:${color};text-shadow: 0 0 2px #fff, 0 0 5px #fff, 0 0 10px #fff;"><i class="fas fa-truck-pickup"></i></div>`,
                    iconSize: [24, 24], iconAnchor: [12, 12]
                })
            }).addTo(capaUnidades);

            const uSeguro = String(u.user_id || '').replace(/'/g, '');
            const unSeguro = String(u.unidad || '').replace(/'/g, '');
            const tokSeguro = String(u.token || '').replace(/'/g, '');

            marcador.bindPopup(
                `<strong>${u.user_id || 'Sin nombre'}</strong><br>` +
                `<span style="color:#1e3a8a;font-weight:700">🚚 ${u.unidad || 'sin unidad'}</span><br>` +
                `Actualizado: ${hora}<br>Precisión: ${Math.round(u.precision_m || 0)} m<br><br>` +
                `<button onclick="alertarUnidad('${uSeguro}','${unSeguro}','${tokSeguro}')" style="background:#dc2626;color:#fff;border:none;border-radius:8px;padding:8px 12px;font-size:.78rem;font-weight:700;cursor:pointer;">🚨 Alertar evacuación</button>`
            );

            if (u.unidad) {
                marcador.bindTooltip(u.unidad, {
                    permanent: true, direction: 'bottom', className: 'etiqueta-unidad', offset: [0, 8]
                });
            }

            marcadoresUnidades.push(marcador);
        });

        const est = document.getElementById('estado');
        if (est && Date.now() > estadoBloqueadoHasta) {
            est.textContent = (data || []).length + ' unidad(es)';
        }
    } catch (e) {
        console.warn('Unidades:', e);
    }
}

function centrarEnDatos() {
    if (marcadoresUnidades.length > 0) {
        mapa.fitBounds(L.featureGroup(marcadoresUnidades).getBounds(), { padding: [50, 50] });
    } else {
        mapa.fitBounds(limites(CAPAS[capaActiva]), { padding: [30, 30] });
    }
}

/* ------------------------------------------------------------
   Alertas
   ------------------------------------------------------------ */
async function buscarToken(usuario) {
    if (!usuario) return null;
    const { data } = await db.from('push_subscriptions').select('token, user_id');
    const buscado = normalizar(usuario);
    const fila = (data || []).find(r => normalizar(r.user_id) === buscado && r.token && r.token.length > 30);
    return fila ? fila.token : null;
}

async function alertarUnidad(usuario, unidad, token) {
    const quien = unidad || usuario;
    if (!quien) { alert('La unidad no tiene identificación.'); return; }

    let tokenFinal = token || null;

    // Primero: el celular del titular de esa unidad
    if (!tokenFinal) {
        const debidos = await tokensDeUnidad(unidad || '');
        if (debidos.tokens.length) tokenFinal = debidos.tokens[0];
    }
    if (!tokenFinal) tokenFinal = await buscarToken(usuario);

    if (!tokenFinal && usuario) {
        const { data } = await db.from('ubicaciones').select('token').eq('user_id', usuario).maybeSingle();
        if (data && data.token) tokenFinal = data.token;
    }

    if (!tokenFinal) {
        alert('La unidad ' + (unidad || usuario) + ' no tiene celular registrado para alarmas.\n\nEl conductor debe cerrar turno y volver a iniciarlo aceptando las notificaciones.');
        await registrarAlerta(unidad, usuario, null, 'sin_token', 'sin celular registrado');
        return;
    }

    if (!confirm('¿Alertar a ' + quien + ' para que evacue a un lugar seguro?')) return;

    const cuerpo = 'Evacue de inmediato y diríjase a un lugar seguro.';
    const titulo = 'EVACUACIÓN · ' + quien;

    try {
        const resp = await fetch(FUNC_PUSH, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: titulo, body: cuerpo,
                userId: usuario || null, token: tokenFinal
            })
        });
        const datos = await resp.json().catch(() => ({}));
        const enviados = datos.fcm_enviados ?? 0;
        const est = document.getElementById('estado');
        if (est) est.textContent = 'Alerta enviada a ' + quien + ' · equipos: ' + enviados;
        await registrarAlerta(unidad, usuario, tokenFinal, enviados > 0 ? 'enviada' : 'sin_entrega', 'evacuacion manual');
    } catch (e) {
        const est = document.getElementById('estado');
        if (est) est.textContent = 'No se pudo enviar: ' + e.message;
        await registrarAlerta(unidad, usuario, tokenFinal, 'error', e.message);
    }
}

/* ------------------------------------------------------------
   Sesion de la unidad: dueño unico y token vigente
   ------------------------------------------------------------ */
async function sincronizarSuscripcion(c) {
    if (!c || !c.nombre || !c.unidad) return;
    let token = null;
    try { token = localStorage.getItem('pushToken'); } catch (e) {}
    if (!token || String(token).length < 30) return;

    // Solo se mantiene el token al dia: el turno ya existe en la base
    try {
        await db.from('sesiones_unidad')
            .update({ token: token })
            .eq('unidad', c.unidad);

        const { data } = await db.from('push_subscriptions')
            .select('id')
            .eq('token', token)
            .limit(1);

        if (!data || !data.length) {
            await db.from('push_subscriptions').insert({
                user_id: c.nombre,
                token: token,
                unidad: c.unidad
            });
        }
    } catch (e) {
        console.warn('sincronizar sesion', e);
    }
}

/* ------------------------------------------------------------
   Sesion de conductor
   ------------------------------------------------------------ */
function aplicarSesionConductor() {
    const c = sesionConductor();
    if (!c) return;

    // 1) Primero el envio de ubicacion: nunca debe depender de la interfaz
    try { iniciarRastreoSilencioso(c); } catch (e) { console.warn('rastreo', e); }

    // 2) Refrescar que esta unidad corresponde a este celular (para las alertas)
    try { sincronizarSuscripcion(c); } catch (e) { console.warn('suscripcion', e); }

    // 3) Vigilar que el turno siga abierto: si lo liberan, el celular se cierra
    try { vigilarTurno(); } catch (e) { console.warn('vigilancia', e); }

    // 4) Luego la pantalla de turno (si algo falla, el mapa sigue visible)
    try { mostrarPantallaTurno(c); } catch (e) { console.warn('pantalla turno', e); }
}

/* Overlay creado por JS: no depende del HTML y no oculta el mapa */
function mostrarPantallaTurno(c) {
    if (document.getElementById('pantalla-turno')) return;

    const capa = document.createElement('div');
    capa.id = 'pantalla-turno';
    capa.style.cssText = 'position:fixed;inset:0;z-index:5000;background:linear-gradient(160deg,#ecfdf5 0%,#f8fafc 55%,#eef2ff 100%);display:flex;align-items:center;justify-content:center;padding:22px;';

    let inicio = new Date();
    try { if (c.inicio) inicio = new Date(c.inicio); } catch (e) {}
    const fecha = inicio.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
    const hora = inicio.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

    capa.innerHTML = `
        <div style="width:100%;max-width:400px;background:#fff;border-radius:22px;padding:26px 22px;box-shadow:0 18px 50px rgba(15,23,42,.16);text-align:center;font-family:inherit;">
            <div style="width:62px;height:62px;border-radius:50%;background:#dcfce7;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;">
                <i class="fas fa-satellite-dish" style="font-size:25px;color:#16a34a"></i>
            </div>
            <h1 style="margin:0 0 6px;font-size:1.25rem;color:#0f172a">Turno activo</h1>
            <p style="margin:0 0 18px;font-size:.84rem;color:#64748b">Tu ubicación se está compartiendo con el centro de operaciones.</p>

            <div style="text-align:left;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;margin-bottom:16px;">
                <div style="font-size:.62rem;letter-spacing:.09em;color:#94a3b8;font-weight:700">UNIDAD</div>
                <div style="font-size:1.02rem;font-weight:700;color:#166534;margin-bottom:10px">${(c.unidad || '—')}</div>
                <div style="font-size:.62rem;letter-spacing:.09em;color:#94a3b8;font-weight:700">CONDUCTOR</div>
                <div style="font-size:.9rem;font-weight:600;color:#0f172a;margin-bottom:10px">${(c.nombre || '—')}</div>
                ${c.dni ? `<div style="font-size:.62rem;letter-spacing:.09em;color:#94a3b8;font-weight:700">DNI</div>
                <div style="font-size:.84rem;color:#334155;margin-bottom:10px">${c.dni}</div>` : ''}
                <div style="font-size:.62rem;letter-spacing:.09em;color:#94a3b8;font-weight:700">INICIO DEL TURNO</div>
                <div style="font-size:.84rem;color:#334155">${fecha} · ${hora}</div>
            </div>

            <div style="font-size:.72rem;color:#b45309;background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:9px 11px;margin-bottom:16px;text-align:left;">
                Mantén la ubicación activada. Si la desactivas, la app se bloqueará hasta permitirla otra vez.
            </div>

            <button id="btn-turno-cerrar" style="width:100%;padding:12px;border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:12px;font-size:.88rem;font-weight:700;cursor:pointer;">
                <i class="fas fa-right-from-bracket"></i> Cerrar turno
            </button>
        </div>`;

    document.body.appendChild(capa);

    const boton = document.getElementById('btn-turno-cerrar');
    if (boton) boton.addEventListener('click', cerrarTurno);
}

function iniciarRastreoSilencioso(c) {
    if (!navigator.geolocation) return;

    if (window.AndroidUbicacion && window.AndroidUbicacion.iniciarServicio) {
        window.AndroidUbicacion.iniciarServicio(c.nombre, c.unidad);
    }

    if (!window.__vigilando) {
        window.__vigilando = true;
        window.__vigiaGps = navigator.geolocation.watchPosition(
            (pos) => enviarUbicacion(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
            (err) => {
                const est = document.getElementById('estado');
                if (est) est.textContent = 'GPS: ' + (err.message || 'sin permiso de ubicación');
            },
            { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 }
        );
    }
}

/* ------------------------------------------------------------
   Vigilancia del turno
   Cada medio minuto el celular le pregunta a la base si este equipo
   sigue en turno. Solo cuando la base responde "no" se cierra: un
   fallo de red no cierra nada.
   ------------------------------------------------------------ */
const MS_VIGILANCIA = 30000;
let temporizadorTurno = null;
let turnoAnulado = false;

async function vigilarTurno() {
    if (temporizadorTurno || turnoAnulado) return;

    const revisar = async () => {
        if (turnoAnulado || !SESION_CONDUCTOR) return;
        const disp = dispositivoEquipo();
        if (!disp) return;
        let data = null;
        try {
            const res = await db.rpc('sesion_unidad_por_dispositivo', { p_dispositivo: disp });
            if (res.error) return;          // sin datos: se reintenta, no se cierra
            data = res.data;
        } catch (e) {
            return;                          // idem
        }
        if (!data || data.ok === false) cerrarPorLiberacion();
    };

    temporizadorTurno = setInterval(revisar, MS_VIGILANCIA);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) revisar(); });
}

/* El turno desaparecio de la base: el celular deja de enviar y se cierra */
function cerrarPorLiberacion() {
    if (turnoAnulado) return;
    turnoAnulado = true;
    SESION_CONDUCTOR = null;

    if (temporizadorTurno) { clearInterval(temporizadorTurno); temporizadorTurno = null; }
    try {
        if (window.__vigiaGps !== null && window.__vigiaGps !== undefined) {
            navigator.geolocation.clearWatch(window.__vigiaGps);
        }
    } catch (e) {}
    window.__vigilando = false;
    window.__vigiaGps = null;

    try {
        if (window.AndroidUbicacion && window.AndroidUbicacion.detenerServicio) {
            window.AndroidUbicacion.detenerServicio();
        }
    } catch (e) {}

    try {
        localStorage.removeItem('conductor');
        localStorage.removeItem('pushToken');
    } catch (e) {}

    if (document.getElementById('pantalla-liberado')) return;

    const capa = document.createElement('div');
    capa.id = 'pantalla-liberado';
    capa.style.cssText = 'position:fixed;inset:0;z-index:6000;background:linear-gradient(160deg,#fef2f2 0%,#f8fafc 55%,#eef2ff 100%);display:flex;align-items:center;justify-content:center;padding:22px;';
    capa.innerHTML = `
        <div style="width:100%;max-width:400px;background:#fff;border-radius:22px;padding:26px 22px;box-shadow:0 18px 50px rgba(15,23,42,.16);text-align:center;font-family:inherit;">
            <div style="width:62px;height:62px;border-radius:50%;background:#fee2e2;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;">
                <i class="fas fa-unlink" style="font-size:24px;color:#b91c1c"></i>
            </div>
            <h1 style="margin:0 0 8px;font-size:1.2rem;color:#0f172a">Turno cerrado</h1>
            <p style="margin:0 0 6px;font-size:.86rem;color:#334155;line-height:1.45">
                Seguridad Industrial cerró este turno desde el panel.
            </p>
            <p style="margin:0 0 18px;font-size:.84rem;color:#64748b;line-height:1.45">
                Tu ubicación ya no se comparte. Para volver a trabajar, ingresa de nuevo con tu DNI.
            </p>
            <button id="btn-liberado-seguir" style="width:100%;padding:12px;border:none;background:#0f172a;color:#fff;border-radius:12px;font-size:.88rem;font-weight:700;cursor:pointer;font-family:inherit;">
                <i class="fas fa-right-to-bracket"></i> Ingresar de nuevo
            </button>
        </div>`;

    document.body.appendChild(capa);
    const boton = document.getElementById('btn-liberado-seguir');
    if (boton) boton.addEventListener('click', () => { window.location.href = 'conductor.html?v=22'; });

    setTimeout(() => { window.location.href = 'conductor.html?v=22'; }, 5000);
}

async function enviarUbicacion(lat, lon, precision) {
    if (turnoAnulado) return;
    const ahora = Date.now();
    if (ahora - ultimoEnvio < 20000) return;
    ultimoEnvio = ahora;

    const c = sesionConductor();
    let token = null;
    try { token = localStorage.getItem('pushToken'); } catch (e) {}

    const fila = {
        user_id: c ? c.nombre : 'UNIDAD MOVIL',
        unidad: c ? c.unidad : null,
        lat, lon,
        precision_m: precision || null,
        actualizado_en: new Date().toISOString()
    };
    if (token) fila.token = token;   // solo se escribe si existe

    const { error } = await db.from('ubicaciones').upsert(fila, { onConflict: 'user_id' });
    if (error) {
        const est = document.getElementById('estado');
        if (est) est.textContent = 'No se pudo enviar: ' + error.message;
    }
}

async function cerrarTurno() {
    if (!confirm('¿Finalizar el turno? Se dejará de compartir la ubicación.')) return;
    const c = sesionConductor();

    /* El cierre lo pidio el conductor: la vigilancia no debe mostrar
       el aviso de "cerrado desde el panel". */
    turnoAnulado = true;
    if (temporizadorTurno) { clearInterval(temporizadorTurno); temporizadorTurno = null; }

    // 1) Cerrar el turno en la base: borra la fila, limpia posicion y
    //    suscripcion, y deja el registro en el historial
    try {
        await db.rpc('cerrar_turno', {
            p_unidad: c ? c.unidad : null,
            p_dispositivo: dispositivoEquipo()
        });
    } catch (e) {
        console.warn('cerrar turno', e);
    }

    // 2) Detener el servicio nativo
    try {
        if (window.AndroidUbicacion && window.AndroidUbicacion.detenerServicio) {
            window.AndroidUbicacion.detenerServicio();
        }
    } catch (e) {
        console.warn('detener servicio', e);
    }

    // 3) Olvidar restos en este celular
    SESION_CONDUCTOR = null;
    try {
        localStorage.removeItem('conductor');
        localStorage.removeItem('pushToken');
    } catch (e) {}

    window.location.href = 'conductor.html?v=21';
}

/* ------------------------------------------------------------
   Simulacion (solo para pruebas)
   ------------------------------------------------------------ */
function alternarSimulacion() {
    simulando = !simulando;
    const bs = document.getElementById('btn-simular');
    if (bs) bs.classList.toggle('activo', simulando);
}

async function moverSimulacion(lat, lon) {
    const sel = document.getElementById('sel-unidad');
    const unidad = (sel && sel.value) ? sel.value : 'SIMULACION';

    await db.from('ubicaciones').upsert({
        user_id: 'SIMULACION', unidad, lat, lon, precision_m: 8,
        actualizado_en: new Date().toISOString()
    }, { onConflict: 'user_id' });

    cargarUnidades();
}


/* ============================================================
   EDITOR DE PUNTOS CRITICOS (vectores)
   ============================================================ */
let editorActivo = false;
let modoEditor = null;
/* Color con el que se dibujan las líneas y zonas nuevas */
let colorLinea = '#06b6d4';
let capaUnidades = null;
let capaMaquinas = null;
let capaCampos = null;
let maquinasCache = [];
let capaPuntos = null;
let capaLineas = null;      /* líneas de la pestaña Puntos críticos */
let capaLineasSeg = null;   /* líneas de la pestaña Seguimiento de maquinarias */
let capaCamposAipsa = null; /* sectores del KMZ, solo en Seguimiento */
let capaCompuertasMapa = null; /* compuertas con coordenadas, solo en Puntos críticos */
let capaZonasCriticas = null;  /* huaico y desborde, solo en Puntos críticos */
let verticesLinea = [];
let lineaTemporal = null;
let marcadoresVertices = [];

function initCapasVectoriales() {
    capaUnidades = L.layerGroup().addTo(mapa);
    capaMaquinas = L.layerGroup();
    capaPuntos = L.layerGroup();
    capaLineas = L.layerGroup();
    capaLineasSeg = L.layerGroup();
    capaCamposAipsa = L.layerGroup();
    capaCompuertasMapa = L.layerGroup();
    capaZonasCriticas = L.layerGroup();
    capaCampos = L.layerGroup().addTo(mapa);
    cargarVectores();
    cargarMaquinas();
    cargarListaMaquinas();
    cargarCampos();
    cargarCamposAipsa();
    cargarZonasCriticas();
    cargarCompuertasMapa();
    aplicarVisibilidadCapas();
}

/* ================= CAMPOS DE LA EMPRESA (KMZ) ================= */
async function cargarCampos() {
    if (!capaCampos) return;
    try {
        const resp = await fetch('assets/campos.geojson?v=1');
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const datos = await resp.json();

        capaCampos.clearLayers();

        L.geoJSON(datos, {
            /* El editor necesita atravesar los campos con la línea: el polígono
               deja de capturar el clic mientras se edita (ver CSS .mapa-editando) */
            className: 'campo-poligono',
            style: () => ({
                color: '#06b6d4',
                weight: 1.5,
                opacity: 0.95,
                fillColor: '#22d3ee',
                fillOpacity: 0.10
            }),
            onEachFeature: (feat, capa) => {
                capa.options.className = 'campo-poligono';
                const p = feat.properties || {};
                const nombre = p.campo || 'Campo';
                const admin = p.admin || 'Sin administración';
                const est = p.estacion ? ('<br>Estación: ' + p.estacion) : '';
                capa.bindPopup(
                    '<strong>' + nombre + '</strong><br>' +
                    'Administración: ' + admin + est
                );
                capa.bindTooltip(nombre, { permanent: false, direction: 'center', className: 'etiqueta-unidad' });
            }
        }).addTo(capaCampos);

        /* Si el semáforo ya estaba en rojo, pintar los campos y evacuar */
        try { revisarEvacuacion(); } catch (e) {}
    } catch (e) {
        console.warn('campos', e);
    }
}

/* ============================================================
   ROJO: los campos se pintan de rojo. La evacuación a las
   unidades la manda el servidor (alarmar_rojo) al declarar rojo;
   acá ya no se calcula quién está dentro o cerca.
   ============================================================ */
const COLOR_CAMPO = '#06b6d4';        // turquesa normal
const COLOR_CAMPO_ROJO = '#dc2626';

let semaforoActual = { nivel: 'verde', vigente_desde: null };

/* Capas (polígonos) de los campos tal como están dibujadas */
function capasDeCampos() {
    const salida = [];
    if (!capaCampos) return salida;
    capaCampos.eachLayer(function (capa) {
        if (typeof capa.setStyle === 'function' && typeof capa.getLatLngs === 'function') salida.push(capa);
    });
    return salida;
}

/* Pinta los campos de rojo (evacuación) o los devuelve a su color normal */
function aplicarSemaforoEnCampos() {
    const rojo = semaforoActual.nivel === 'rojo';
    try { document.body.classList.toggle('mapa-evac', rojo); } catch (e) {}
    capasDeCampos().forEach(function (capa) {
        capa.setStyle(rojo
            ? { color: COLOR_CAMPO_ROJO, weight: 2.5, opacity: 1, fillColor: COLOR_CAMPO_ROJO, fillOpacity: 0.45 }
            : { color: COLOR_CAMPO, weight: 1.5, opacity: 0.95, fillColor: '#22d3ee', fillOpacity: 0.10 });
    });
}

/* Revisa el semáforo y pinta los campos de rojo cuando corresponde.
   La evacuación ya NO se calcula acá: al declarar rojo, el servidor manda
   la alarma a todas las unidades en turno (función alarmar_rojo). */
async function revisarEvacuacion() {
    /* Si el semáforo todavía no emitió su nivel, se usa la copia del equipo */
    if (!semaforoActual.vigente_desde) {
        try {
            const local = JSON.parse(localStorage.getItem('sem_estado') || 'null');
            if (local && local.nivel) {
                semaforoActual = { nivel: local.nivel, vigente_desde: local.vigente_desde || null };
            }
        } catch (e) {}
    }

    aplicarSemaforoEnCampos();
}

/* El semáforo avisa cada vez que se pinta */
window.addEventListener('sem:nivel', function (ev) {
    const d = (ev && ev.detail) || {};
    semaforoActual = { nivel: d.nivel || 'verde', vigente_desde: d.vigente_desde || null };
    try { revisarEvacuacion(); } catch (e) {}
    /* Nivel nuevo = declaración nueva: los ✓ del nivel anterior dejan de valer. */
    try { if (typeof cargarCompuertasMapa === 'function') cargarCompuertasMapa(); } catch (e) {}
});

/* ================= MAQUINAS DE PUNTOS CRITICOS ================= */
const RADIO_PUNTO_M = 150;      // distancia para asignar la maquina al punto
const RADIO_AYUDA_M = 600;      // dentro de este radio se muestra la ayuda visual

function distanciaMetros(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const f1 = lat1 * Math.PI / 180, f2 = lat2 * Math.PI / 180;
    const df = (lat2 - lat1) * Math.PI / 180;
    const dl = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(df/2)**2 + Math.cos(f1)*Math.cos(f2)*Math.sin(dl/2)**2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

/* Coordenadas de los puntos en memoria: el arrastre NO consulta la nube */
let puntosCache = [];
let marcadoresPuntos = {};
let guiaPunto = null;
let estadoBloqueadoHasta = 0;

function fijarEstado(ms) {
    estadoBloqueadoHasta = Date.now() + (ms || 20000);
}

function esPuntoNumerado(p) {
    return p && p.tipo !== 'retro' && p.tipo !== 'excavadora';
}

/* Punto numerado mas cercano, calculado en el celular (sin red) */
function puntoMasCercanoLocal(lat, lon) {
    let mejor = null;
    for (const p of puntosCache) {
        if (!esPuntoNumerado(p)) continue;
        const d = distanciaMetros(lat, lon, Number(p.lat), Number(p.lon));
        if (!isFinite(d)) continue;
        if (!mejor || d < mejor.dist) mejor = Object.assign({}, p, { dist: d });
    }
    return mejor;
}

/* Compatibilidad: solo consulta la nube si la cache esta vacia */
async function puntoMasCercano(lat, lon) {
    await asegurarPuntos();
    const mejor = puntoMasCercanoLocal(lat, lon);
    return (mejor && mejor.dist <= RADIO_PUNTO_M) ? mejor : null;
}

/* Si la cache quedo vacia (red lenta al abrir), se carga al empezar a arrastrar */
async function asegurarPuntos() {
    if (puntosCache.length) return true;
    try {
        const { data } = await db.from('mapa_puntos').select('*').order('orden');
        if (data && data.length) { puntosCache = data; return true; }
    } catch (e) { console.warn('puntos', e); }
    return false;
}

function iconoMaquinaDe(marca) {
    try {
        const el = marca.getElement();
        return el ? el.querySelector('.icono-maquina') : null;
    } catch (e) { return null; }
}

/* Resalta el punto objetivo mientras se arrastra la maquina */
function resaltarPuntoCercano(orden) {
    Object.keys(marcadoresPuntos).forEach(k => {
        const marca = marcadoresPuntos[k];
        const div = marca && marca.getElement ? marca.getElement().querySelector('.punto-critico') : null;
        if (div) div.classList.toggle('cerca', Number(marca.__orden) === Number(orden));
    });
}

/* Linea punteada entre la maquina y el punto mas cercano */
function actualizarGuia(marca, cerca, dentro) {
    retirarGuia();
    if (!cerca || cerca.dist > RADIO_AYUDA_M) return;
    const pos = marca.getLatLng();
    guiaPunto = L.polyline([[pos.lat, pos.lng], [Number(cerca.lat), Number(cerca.lon)]], {
        color: dentro ? '#dc2626' : '#f59e0b',
        weight: dentro ? 3 : 2,
        opacity: .9,
        dashArray: '7 7',
        className: 'linea-guia',
        interactive: false
    }).addTo(mapa);
}

function retirarGuia() {
    if (guiaPunto) { try { mapa.removeLayer(guiaPunto); } catch (e) {} guiaPunto = null; }
}

/* Aviso flotante: confirma en pantalla que paso con la alerta */
let temporizadorAviso = null;
function avisar(texto, tipo) {
    let caja = document.getElementById('toast-mapa');
    if (!caja) {
        caja = document.createElement('div');
        caja.id = 'toast-mapa';
        document.body.appendChild(caja);
    }
    caja.textContent = texto;
    caja.className = 'visible ' + (tipo || 'info');
    const est = document.getElementById('estado');
    if (est) est.textContent = texto;
    fijarEstado();
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(() => { caja.className = ''; }, 6000);
}

async function cargarListaMaquinas() {
    const sel = document.getElementById('sel-maquina');
    if (!sel) return;
    const { data } = await db.from('unidades').select('nombre')
        .eq('prefijo', 'PUNTOS CRITICOS').eq('activo', true).order('nombre');
    sel.innerHTML = (data || []).map(u => `<option value="${u.nombre}">${u.nombre}</option>`).join('');
}

async function cargarMaquinas() {
    if (!capaMaquinas) return;
    capaMaquinas.clearLayers();

    const { data } = await db.from('mapa_maquinas').select('*');
    maquinasCache = data || [];

    maquinasCache.forEach(m => {
        const tipo = m.unidad.includes('RETRO') ? 'retro'
            : (m.unidad.includes('ARRASTRE') || m.unidad.includes('EXCAVADORA')) ? 'excavadora' : 'retro';
        const tam = m.tamano || 40;

        const marca = L.marker([m.lat, m.lon], {
            draggable: editorActivo,
            bubblingMouseEvents: false,
            icon: L.divIcon({
                className: '',
                html: `<div class="icono-maquina" style="width:${tam}px;height:${Math.round(tam*0.76)}px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.5))">${iconoMaquinaria(tipo)}</div>`,
                iconSize: [tam, Math.round(tam*0.76)],
                iconAnchor: [Math.round(tam/2), Math.round(tam*0.68)]
            })
        }).addTo(capaMaquinas);

        marca.bindTooltip(m.unidad + (m.punto_orden ? ' · punto ' + m.punto_orden : ''),
            { permanent: false, direction: 'top' });

        marca.on('click', () => {
            if (!editorActivo) return;
            marca.bindPopup(
                '<strong>' + m.unidad + '</strong><br>Punto: ' + (m.punto_orden || 'sin asignar') +
                '<br><br><button onclick="eliminarMaquina(\'' + m.id + '\',\'' + m.unidad.replace(/'/g, '') + '\')" ' +
                'style="background:#dc2626;color:#fff;border:none;border-radius:8px;padding:7px 11px;font-size:.76rem;font-weight:700;cursor:pointer;">Eliminar maquinaria</button>'
            ).openPopup();
        });

        marca.on('contextmenu', async (ev) => {
            L.DomEvent.stopPropagation(ev);
            if (!editorActivo) return;
            if (!confirm('¿Quitar ' + m.unidad + ' del mapa?')) return;
            await db.from('mapa_maquinas').delete().eq('id', m.id);
            cargarMaquinas();
        });

        marca.on('dragstart', async () => {
            const div = iconoMaquinaDe(marca);
            if (div) div.classList.add('arrastrando');
            if (!puntosCache.length) await asegurarPuntos();
            avisar('Arrastra hasta el punto crítico. La animación avisa cuando ya está dentro del radio.', 'info');
        });

        // Arrastre: todo se calcula en el celular, sin consultar la nube
        marca.on('drag', (ev) => {
            const pos = ev.target.getLatLng();
            const cerca = puntoMasCercanoLocal(pos.lat, pos.lng);
            const dentro = !!(cerca && cerca.dist <= RADIO_PUNTO_M);

            const div = iconoMaquinaDe(marca);
            if (div) div.classList.toggle('choque', dentro);

            resaltarPuntoCercano(dentro && cerca ? cerca.orden : null);
            actualizarGuia(marca, cerca, dentro);

            const est = document.getElementById('estado');
            if (!est || !cerca || cerca.dist > RADIO_AYUDA_M) return;
            est.textContent = dentro
                ? '🎯 ' + m.unidad + ' dentro del punto ' + cerca.orden + ' – ' + (cerca.nombre || '') +
                  ' (' + Math.round(cerca.dist) + ' m) · suelta para asignar y alertar'
                : 'A ' + Math.round(cerca.dist) + ' m del punto ' + cerca.orden + ' – ' + (cerca.nombre || '') +
                  ' (faltan ' + Math.max(0, Math.round(cerca.dist - RADIO_PUNTO_M)) + ' m)';
            fijarEstado();
        });

        marca.on('dragend', async (ev) => {
            if (!puedeEditarMapa()) return;
            const pos = ev.target.getLatLng();
            const cerca = puntoMasCercanoLocal(pos.lat, pos.lng);
            const dentro = !!(cerca && cerca.dist <= RADIO_PUNTO_M);
            const punto = dentro ? cerca : null;

            const div = iconoMaquinaDe(marca);
            if (div) {
                div.classList.remove('arrastrando');
                div.classList.remove('choque');
            }
            resaltarPuntoCercano(null);
            retirarGuia();

            m.lat = pos.lat; m.lon = pos.lng;
            m.punto_orden = punto ? punto.orden : null;
            m.__dirty = false;

            // Se guarda al instante: no hace falta pulsar Guardar
            const { error } = await db.from('mapa_maquinas').update({
                lat: m.lat, lon: m.lon, punto_orden: m.punto_orden,
                actualizado_en: new Date().toISOString()
            }).eq('id', m.id);

            if (error) {
                avisar('No se pudo guardar la posición de ' + m.unidad + ': ' + error.message, 'warn');
                return;
            }

            if (!punto) {
                avisar('ℹ️ ' + m.unidad + ' movida · sin punto a menos de ' + RADIO_PUNTO_M + ' m', 'info');
                return;
            }

            // Animacion de choque (la alarma al punto critico se retiro:
            // las alertas automaticas ahora las manda el servidor en rojo)
            if (div) {
                div.classList.add('choque');
                const quitar = () => { try { div.classList.remove('choque'); } catch (e) {} };
                setTimeout(quitar, 2500);
            }

            avisar(
                '🚨 ' + m.unidad + ' asignada al punto ' + punto.orden + ' – ' + (punto.nombre || '') +
                ' (' + Math.round(punto.dist) + ' m)',
                'ok'
            );
        });
    });
}

/* Celular del titular de la unidad (sesion unica) */
async function tokensDeUnidad(unidad) {
    const buscado = normalizar(unidad);
    try {
        const { data } = await db.from('sesiones_unidad')
            .select('unidad, user_id, token, inicio');

        const sesion = (data || []).find(s => normalizar(s.unidad) === buscado);
        if (!sesion) return { tokens: [], conductores: [] };

        let token = sesion.token ? String(sesion.token) : '';
        if (token.length < 30) token = await buscarToken(sesion.user_id);

        return {
            tokens: token ? [token] : [],
            conductores: sesion.user_id ? [sesion.user_id] : []
        };
    } catch (e) {
        console.warn('tokensDeUnidad', e);
        return { tokens: [], conductores: [] };
    }
}

/* Registro de cada alerta enviada (para saber si llego o no) */
async function registrarAlerta(unidad, user_id, token, resultado, detalle) {
    try {
        await db.from('alertas_log').insert({
            unidad: unidad || null,
            user_id: user_id || null,
            token: token ? String(token).slice(0, 40) : null,
            resultado: resultado,
            detalle: detalle || null
        });
    } catch (e) { console.warn('alertas_log', e); }
}

/* (La alerta al asignar una máquina a un punto crítico se retiró: era una
   alarma del sistema anterior. Las evacuaciones ahora las manda el servidor
   cuando el semáforo pasa a rojo.) */

async function eliminarMaquina(id, unidad) {
    if (!confirm('¿Eliminar ' + unidad + ' del mapa?')) return;
    await db.from('mapa_maquinas').delete().eq('id', id);
    const est = document.getElementById('estado');
    if (est) est.textContent = '✓ ' + unidad + ' eliminada';
    cargarMaquinas();
}

async function colocarMaquina(latlng) {
    const sel = document.getElementById('sel-maquina');
    const unidad = sel && sel.value ? sel.value : null;
    if (!unidad) { alert('No hay máquinas de puntos críticos registradas.'); return; }

    const cerca = puntoMasCercanoLocal(latlng.lat, latlng.lng);
    const punto = (cerca && cerca.dist <= RADIO_PUNTO_M) ? cerca : null;

    await db.from('mapa_maquinas').upsert({
        unidad,
        lat: latlng.lat,
        lon: latlng.lng,
        punto_orden: punto ? punto.orden : null,
        tamano: 40,
        actualizado_en: new Date().toISOString()
    }, { onConflict: 'unidad' });

    cargarMaquinas();

    if (!punto) {
        avisar('ℹ️ ' + unidad + ' colocada sin punto a menos de ' + RADIO_PUNTO_M + ' m', 'info');
        return;
    }

    avisar('🚨 ' + unidad + ' asignada al punto ' + punto.orden + ' – ' + (punto.nombre || ''), 'ok');
}

async function cambiarTamanoMaquinas(valor) {
    const tam = Number(valor);
    for (const m of maquinasCache) {
        await db.from('mapa_maquinas').update({ tamano: tam }).eq('id', m.id);
    }
    cargarMaquinas();
}

/* Muestra solo lo que corresponde a la pestaña activa */
function mostrarGrupo(grupo, visible) {
    if (!grupo) return;
    if (visible) {
        if (!mapa.hasLayer(grupo)) mapa.addLayer(grupo);
    } else if (mapa.hasLayer(grupo)) {
        mapa.removeLayer(grupo);
    }
}

function aplicarVisibilidadCapas() {
    if (!mapa || !capaUnidades) return;

    // 1. Capas base (siempre visibles)
    mostrarGrupo(capaCampos, true); 
    mostrarGrupo(capaLineasSeg, true); 
    mostrarGrupo(capaCamposAipsa, true);
    
    // 2. Capas controladas ÚNICAMENTE por tus nuevos botones
    mostrarGrupo(capaUnidades, mostrarUnidades); 
    mostrarGrupo(capaCompuertasMapa, mostrarCompuertas);
    mostrarGrupo(capaPuntos, mostrarPuntos);
    
    // 3. Resto de capas
    mostrarGrupo(capaZonasCriticas, true); 
    mostrarGrupo(capaMaquinas, !!usuarioPlan());
    mostrarGrupo(capaLineas, true);

    aplicarSemaforoEnCampos();
}
function toggleCapaMapa(tipo) {
    if (!mapa) return;

    // Cambiamos el estado (de true a false, o viceversa)
    if (tipo === 'unidad') {
        mostrarUnidades = !mostrarUnidades;
        document.getElementById('btn-capa-unidad').classList.toggle('inactivo', !mostrarUnidades);
    } 
    else if (tipo === 'compuerta') {
        mostrarCompuertas = !mostrarCompuertas;
        document.getElementById('btn-capa-compuerta').classList.toggle('inactivo', !mostrarCompuertas);
    } 
    else if (tipo === 'punto') {
        mostrarPuntos = !mostrarPuntos;
        document.getElementById('btn-capa-punto').classList.toggle('inactivo', !mostrarPuntos);
    }

    // Refrescamos el mapa con los nuevos estados
    aplicarVisibilidadCapas();
}


/* Color y grosor segun el tipo de linea */
function estiloLinea(color) {
    if (color === '#06b6d4') return { color: '#06b6d4', weight: 4, borde: 0 };
    if (color === '#eab308') return { color: '#eab308', weight: 8, borde: 12 };
    
    // CORRECCIÓN: Usa el color elegido. Si por alguna razón llega vacío, usa rojo como último recurso.
    return { color: color || '#dc2626', weight: 8, borde: 12 };
}


/* Iconos vectoriales de maquinaria (sin archivos externos) */
function iconoMaquinaria(tipo) {
    if (tipo === 'retro') {
        return `<svg viewBox="0 0 64 48" width="46" height="35" xmlns="http://www.w3.org/2000/svg">
            <rect x="6" y="26" width="30" height="12" rx="3" fill="#facc15" stroke="#a16207" stroke-width="2"/>
            <rect x="16" y="14" width="16" height="14" rx="3" fill="#facc15" stroke="#a16207" stroke-width="2"/>
            <rect x="19" y="17" width="10" height="7" rx="2" fill="#7dd3fc" stroke="#0369a1" stroke-width="1"/>
            <circle cx="13" cy="40" r="6" fill="#334155" stroke="#0f172a" stroke-width="2"/>
            <circle cx="31" cy="40" r="6" fill="#334155" stroke="#0f172a" stroke-width="2"/>
            <path d="M38 30 L48 20 L54 24 L44 34 Z" fill="#facc15" stroke="#a16207" stroke-width="2"/>
            <path d="M6 30 L-2 34 L4 38 L10 34 Z" fill="#facc15" stroke="#a16207" stroke-width="2"/>
        </svg>`;
    }
    return `<svg viewBox="0 0 64 48" width="46" height="35" xmlns="http://www.w3.org/2000/svg">
        <rect x="8" y="28" width="28" height="10" rx="3" fill="#facc15" stroke="#a16207" stroke-width="2"/>
        <rect x="14" y="18" width="14" height="11" rx="3" fill="#facc15" stroke="#a16207" stroke-width="2"/>
        <rect x="17" y="21" width="8" height="6" rx="1" fill="#7dd3fc" stroke="#0369a1" stroke-width="1"/>
        <path d="M36 30 L48 12 L54 16 L44 34 Z" fill="#facc15" stroke="#a16207" stroke-width="2"/>
        <path d="M46 12 L56 6 L60 12 L52 16 Z" fill="#a16207" stroke="#854d0e" stroke-width="1"/>
        <rect x="6" y="38" width="32" height="6" rx="3" fill="#334155" stroke="#0f172a" stroke-width="2"/>
        <circle cx="12" cy="41" r="2.5" fill="#94a3b8"/>
        <circle cx="22" cy="41" r="2.5" fill="#94a3b8"/>
        <circle cx="32" cy="41" r="2.5" fill="#94a3b8"/>
    </svg>`;
}

/* ============================================================
   DIBUJO DE LÍNEAS Y ZONAS SIN TOCAR LA NUBE
   Todo lo que se dibuja queda "pendiente" y solo se escribe en
   Supabase cuando se pulsa Guardar. Al cancelar se descarta.
   ============================================================ */
let lineasCache = [];            /* filas tal como están en la nube */
let pendientesLineas = [];       /* figuras nuevas o fusionadas, sin id */
let lineasBorradas = new Set();  /* ids de la nube que se borrarán al guardar */

const SNAP_PX = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ? 20 : 14;
const TOL_M = 0.75;              /* dos vértices a menos de 75 cm son el mismo */

/* ¿Hay algo dibujado sin guardar? */
function hayCambiosLineas() {
    return pendientesLineas.length > 0 || lineasBorradas.size > 0;
}

/* Marca el botón Guardar cuando hay figuras sin publicar */
function actualizarBotonGuardar() {
    const bg = document.getElementById('btn-guardar-editor');
    if (!bg) return;
    const n = pendientesLineas.length + lineasBorradas.size;
    
    // Si hay cambios, le pone la clase para que cambie de color
    bg.classList.toggle('con-cambios', n > 0);
    
    // SOLO EL ÍCONO, SIN TEXTO
    bg.innerHTML = '<i class="fas fa-floppy-disk"></i>';
    
    // El mensaje se muestra en el tooltip al pasar el mouse
    bg.title = n > 0 ? `Guardar cambios (${n} pendientes)` : 'Guardar cambios';
}

/* Descarta lo dibujado y vuelve a lo que hay en la nube */
function descartarCambiosLineas() {
    pendientesLineas = [];
    lineasBorradas = new Set();
    actualizarBotonGuardar();
}

/* Figuras que deben verse ahora: las de la nube + las pendientes,
   sin las que están marcadas para borrar. */
function lineasParaPintar() {
    const reemplazadas = new Set();
    pendientesLineas.forEach(p => (p.reemplaza || []).forEach(id => reemplazadas.add(id)));
    const base = lineasCache.filter(l => l && !lineasBorradas.has(l.id) && !reemplazadas.has(l.id));
    return base.concat(pendientesLineas);
}

/* Punto de pantalla de una coordenada [lat, lon] */
function puntoPantalla(lat, lon) {
    return mapa.latLngToContainerPoint([lat, lon]);
}

/* ¿Estas dos coordenadas caen a menos de N píxeles en pantalla? */
function cercaEnPantalla(lat, lon, coord, px) {
    if (!mapa || !coord) return false;
    return puntoPantalla(lat, lon).distanceTo(puntoPantalla(coord[0], coord[1])) <= (px || SNAP_PX);
}

/* Vértice ya marcado en el mapa más cercano al clic (el "imán").
   Devuelve la coordenada exacta del vértice existente, no una copia. */
function verticeMasCercano(latlng, umbralPx) {
    if (!mapa || !latlng) return null;
    const objetivo = mapa.latLngToContainerPoint(latlng);
    const ambito = ambitoActual();
    let mejor = null;
    let mejorDist = Infinity;

    lineasParaPintar().forEach(l => {
        if (!Array.isArray(l.coords)) return;
        if ((l.ambito || 'criticos') !== ambito) return;
        l.coords.forEach(c => {
            if (!Array.isArray(c) || c.length < 2) return;
            const d = objetivo.distanceTo(puntoPantalla(c[0], c[1]));
            if (d <= (umbralPx || SNAP_PX) && d < mejorDist) { mejorDist = d; mejor = c; }
        });
    });

    return mejor;
}

/* Aviso visual corto cuando se reutiliza un vértice existente */
function pulsoVertice(lat, lon) {
    if (!mapa) return;
    const aro = L.circleMarker([lat, lon], {
        radius: 7, color: '#2563eb', weight: 3, fill: false, interactive: false
    }).addTo(mapa);
    setTimeout(() => { try { mapa.removeLayer(aro); } catch (e) {} }, 450);
}

/* Copia el anillo sin vértices repetidos y sin el cierre duplicado */
function anilloLimpio(coords) {
    const salida = [];
    (coords || []).forEach(c => {
        if (!Array.isArray(c) || c.length < 2) return;
        const lat = Number(c[0]), lon = Number(c[1]);
        if (!isFinite(lat) || !isFinite(lon)) return;
        const ult = salida[salida.length - 1];
        if (ult && Math.abs(ult[0] - lat) < 1e-9 && Math.abs(ult[1] - lon) < 1e-9) return;
        salida.push([lat, lon]);
    });
    if (salida.length > 2) {
        const a = salida[0], b = salida[salida.length - 1];
        if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) salida.pop();
    }
    return salida;
}

/* Copia el anillo usando exactamente los vértices que ya existen, para que
   las dos figuras compartan el mismo punto y no quede un borde doble
   (ese borde doble era el origen de la línea que partía la zona). */
function ajustarAnilloAVertices(anillo, ambito) {
    const existentes = [];
    lineasParaPintar().forEach(l => {
        if (!Array.isArray(l.coords)) return;
        if ((l.ambito || 'criticos') !== ambito) return;
        l.coords.forEach(c => { if (Array.isArray(c) && c.length >= 2) existentes.push(c); });
    });

    return anillo.map(c => {
        let mejor = null, mejorDist = Infinity;
        existentes.forEach(e => {
            const d = distanciaMetros(c[0], c[1], e[0], e[1]);
            if (d < mejorDist) { mejorDist = d; mejor = e; }
        });
        if (mejor && mejorDist <= TOL_M) return [Number(mejor[0]), Number(mejor[1])];
        return [c[0], c[1]];
    });
}

/* Anillo [lat, lon] abierto -> polígono de turf (lng, lat) ya cerrado */
function poligonoTurf(anillo) {
    const cerrado = anillo.slice();
    cerrado.push(cerrado[0]);
    return turf.cleanCoords(turf.polygon([cerrado.map(c => [c[1], c[0]])]));
}

/* Cuántos vértices de un anillo coinciden con los de otro */
function cuantosVerticesComparte(a, b) {
    let n = 0;
    a.forEach(va => {
        if (b.some(vb => distanciaMetros(va[0], va[1], vb[0], vb[1]) <= TOL_M)) n++;
    });
    return n;
}

/* ¿Se solapan de verdad? (tocar apenas el borde no cuenta) */
function seSolapan(a, b) {
    try {
        if (typeof turf === 'undefined') return false;
        if (!turf.booleanIntersects(a, b)) return false;
        const cortar = turf.intersect || turf.intersection;
        const inter = cortar ? cortar(a, b) : null;
        if (!inter) return false;
        const areaInter = turf.area(inter);
        const areaMenor = Math.min(turf.area(a), turf.area(b));
        return areaInter > Math.max(1, areaMenor * 0.02);
    } catch (e) { return false; }
}

/* Escribe en la nube lo dibujado. Si algo falla, no se descarta nada. */
async function guardarLineasPendientes() {
    let cambios = 0;

    for (const id of Array.from(lineasBorradas)) {
        const { error } = await db.from('mapa_lineas').delete().eq('id', id);
        if (error) throw new Error(error.message || 'No se pudo borrar una figura');
        cambios++;
    }

    for (const fig of pendientesLineas.slice()) {
        const { error } = await db.from('mapa_lineas').insert({
            nombre: fig.nombre || 'Zona',
            color: fig.color,
            grosor: fig.grosor,
            tipo: fig.tipo,
            ambito: fig.ambito,
            coords: fig.coords
        });
        if (error) throw new Error(error.message || 'No se pudo guardar una figura');
        cambios++;
    }

    descartarCambiosLineas();
    return cambios;
}

let cargandoVectores = false;

async function cargarVectores() {
    if (cargandoVectores) return;
    cargandoVectores = true;

    try {
        capaPuntos.clearLayers();
        capaLineas.clearLayers();
        if (capaLineasSeg) capaLineasSeg.clearLayers();
        marcadoresPuntos = {};

        const { data: puntos } = await db.from('mapa_puntos').select('*').order('orden');
        if (puntos) {
            const movidos = puntosCache.filter(p => p.__dirty);
            puntosCache = puntos.map(p => {
                const movido = movidos.find(m => m.id === p.id);
                return movido ? movido : p;
            });
        }

        (puntosCache || []).forEach(p => {
            const esMaquina = (p.tipo === 'retro' || p.tipo === 'excavadora');
            const numero = Number(p.orden) || 0;
            
            // Leemos el color de la base de datos
            const colorFondo = p.color || '#1d4ed8'; 

            const icono = esMaquina
                ? L.divIcon({ className: '', html: '<div class="icono-maquina">' + iconoMaquinaria(p.tipo) + '</div>', iconSize: [46, 35], iconAnchor: [23, 30] })
                // Le aplicamos el color al estilo
                : L.divIcon({ className: '', html: '<div class="punto-critico' + (numero > 0 ? '' : ' sin-numero') + '" style="background-color: ' + colorFondo + ';"><span>' + (numero > 0 ? numero : '?') + '</span></div>', iconSize: [32, 32], iconAnchor: [16, 16] });

            const marcador = L.marker([p.lat, p.lon], { draggable: editorActivo, icon: icono }).addTo(capaPuntos);
            marcador.__orden = numero;
            marcadoresPuntos[p.id] = marcador;

            if (!esMaquina) marcador.bindTooltip(tarjetaPunto(p), { sticky: true, direction: 'top', className: 'tip-punto', opacity: 1 });

            marcador.on('dragend', (ev) => {
                const pos = ev.target.getLatLng();
                p.lat = pos.lat; p.lon = pos.lng; p.__dirty = true;
            });

            marcador.on('contextmenu', async (ev) => {
                L.DomEvent.stopPropagation(ev);
                if (!editorActivo) return;
                if (!confirm('¿Borrar este punto?')) return;
                await db.from('mapa_puntos').delete().eq('id', p.id);
                cargarVectores();
            });

            marcador.on('click', async () => {
                if (editorActivo && modoEditor === 'borrar') {
                    if (!confirm('¿Borrar el punto?')) return;
                    await db.from('mapa_puntos').delete().eq('id', p.id);
                    cargarVectores();
                    return;
                }
                if (esMaquina) return; 
                
                // CORRECCIÓN: Siempre se abre en modo lectura (false)
                abrirFichaPunto(p, false); 
            });
        });

        const { data: lineas } = await db.from('mapa_lineas').select('*');
        lineasCache = Array.isArray(lineas) ? lineas : [];
        pintarLineas();
    } catch (e) {
        console.warn("Error al cargar vectores:", e);
    } finally {
        cargandoVectores = false;
    }
}

/* Pinta las figuras guardadas y las que todavía no se han guardado */
function pintarLineas() {
    capaLineas.clearLayers();
    if (capaLineasSeg) capaLineasSeg.clearLayers();

    lineasParaPintar().forEach(l => {
        if (!Array.isArray(l.coords) || l.coords.length < 2) return;
        const destino = (l.ambito === 'seguimiento' && capaLineasSeg) ? capaLineasSeg : capaLineas;
        const estilo = estiloLinea(l.color || '#dc2626');
        const grosor = l.grosor || estilo.weight;

        if (l.tipo === 'poligono') {
            L.polygon(l.coords, { 
                color: 'rgba(0,0,0,.5)', weight: grosor + 4, opacity: 1, 
                fillColor: estilo.color, fillOpacity: 0.30, 
                lineCap: 'round', lineJoin: 'round' 
            }).addTo(destino);
            
            L.polygon(l.coords, { 
                color: estilo.color, weight: grosor, opacity: 1, 
                fill: false, lineCap: 'round', lineJoin: 'round' 
            }).addTo(destino);
        } else {
            L.polyline(l.coords, { 
                color: 'rgba(0,0,0,.5)', weight: grosor + 4, opacity: 1, 
                interactive: false, lineCap: 'round', lineJoin: 'round' 
            }).addTo(destino);
            
            L.polyline(l.coords, { 
                color: estilo.color, weight: grosor, opacity: 1, 
                lineCap: 'round', lineJoin: 'round' 
            }).addTo(destino);
        }

        // --- DIBUJAR LOS PUNTOS VISIBLES (SIN DUPLICADOS) ---
        // AQUÍ ESTÁ EL CAMBIO: Solo dibuja los puntos si estás en modo 'linea'
        if (editorActivo && modoEditor === 'linea') {
            // Filtramos las coordenadas para eliminar duplicados exactos
            const puntosUnicos = l.coords.filter((coord, index, self) =>
                index === self.findIndex((t) => (
                    Math.abs(t[0] - coord[0]) < 0.00001 && Math.abs(t[1] - coord[1]) < 0.00001
                ))
            );

            puntosUnicos.forEach(coord => {
                L.circleMarker([coord[0], coord[1]], {
                    radius: 5,
                    color: '#ffffff', // Borde blanco
                    weight: 2,
                    fillColor: '#3b82f6', // Centro azul
                    fillOpacity: 1,
                    interactive: false 
                }).addTo(destino);
            });
        }

        // Capa invisible para detectar clics
        const areaClic = l.tipo === 'poligono' 
            ? L.polygon(l.coords, { color: 'transparent', fillColor: 'transparent', fillOpacity: 0 }) 
            : L.polyline(l.coords, { color: 'transparent', weight: grosor + 10 });
            
        areaClic.addTo(destino);

        areaClic.on('click', (ev) => manejarClicFigura(ev, l));
    });
}

/* Qué pasa al tocar una figura ya dibujada estando en el editor.
   En modo línea NO se guarda ni se cierra nada solo: solo se agrega
   el vértice (o se reutiliza el que ya está marcado). */
function manejarClicFigura(ev, figura) {
    if (!editorActivo) return;

    if (modoEditor === 'borrar') {
        L.DomEvent.stopPropagation(ev);
        if (!confirm('¿Borrar esta figura?')) return;
        borrarFigura(figura);
        return;
    }

    if (modoEditor !== 'linea') return;

    // El clic sobre la figura no debe llegar al mapa: sería un punto doble
    L.DomEvent.stopPropagation(ev);

    const existente = verticeMasCercano(ev.latlng);
    if (existente) agregarVertice(existente[0], existente[1]);
    else agregarVertice(ev.latlng.lat, ev.latlng.lng);
}

/* Borra una figura mientras se edita: queda pendiente hasta Guardar */
function borrarFigura(figura) {
    if (figura && figura.__nueva) {
        const i = pendientesLineas.indexOf(figura);
        if (i !== -1) pendientesLineas.splice(i, 1);
    } else if (figura && figura.id != null) {
        lineasBorradas.add(figura.id);
    }
    pintarLineas();
    actualizarBotonGuardar();
    avisar('Figura marcada para borrar. Pulsa Guardar para confirmarlo.', 'info');
}

async function guardarEdicion() {
    if (!puedeEditarMapa()) return;
    if (!confirm('¿Seguro que querés guardar los cambios del mapa?')) return;
    
    const est = document.getElementById('estado');
    let cambios = 0;
    const estabaAjustando = modoAjuste; // Guardamos si estábamos en modo ajuste

    // 1. Si estamos en modo "Ajustar capa", guardamos la georreferencia primero
    if (estabaAjustando) {
        const c = CAPAS[capaActiva];
        const { error } = await db.from('mapa_capa').upsert({
            id: c.id, norte: c.norte, sur: c.sur, este: c.este, oeste: c.oeste,
            opacidad: c.opacidad, actualizado_en: new Date().toISOString()
        }, { onConflict: 'id' });

        if (error) {
            if (est) est.textContent = 'Error al guardar capa: ' + error.message;
            return;
        }
        alternarAjuste(); // Cierra el modo ajuste
        cambios++;
    }

    // 2. Publicar las líneas y zonas dibujadas (solo se guardan aquí)
    if (hayCambiosLineas()) {
        try {
            cambios += await guardarLineasPendientes();
        } catch (e) {
            console.warn('guardar lineas', e);
            if (est) est.textContent = 'No se pudieron guardar las figuras: ' + e.message;
            avisar('No se pudieron guardar las figuras: ' + e.message, 'warn');
            return; // no se cierra el editor: lo dibujado sigue pendiente
        }
    }

    // 3. Guardar los puntos que se hayan movido
    for (const p of puntosCache) {
        if (!p.__dirty) continue;
        await db.from('mapa_puntos').update({ lat: p.lat, lon: p.lon }).eq('id', p.id);
        p.__dirty = false;
        cambios++;
    }

    // 4. Guardar las máquinas que se hayan movido
    for (const m of maquinasCache) {
        if (!m.__dirty) continue;
        const antes = m.punto_orden;
        await db.from('mapa_maquinas').update({
            lat: m.lat, lon: m.lon, punto_orden: m.punto_orden,
            actualizado_en: new Date().toISOString()
        }).eq('id', m.id);
        
        // (Asignar a un punto crítico ya no dispara alarma: eso lo hace el
        // servidor cuando el semáforo pasa a rojo.)
        m.__dirty = false;
        cambios++;
    }

    if (est) {
        est.textContent = cambios > 0 
            ? ('✓ ' + (estabaAjustando ? 'Capa y ' : '') + cambios + ' cambio(s) guardado(s)') 
            : 'Sin cambios pendientes';
    }

    // Al guardar se cierra el editor
    if (editorActivo) alternarEditor();
}

function alternarEditor() {
    if (!puedeEditarMapa()) return;
    editorActivo = !editorActivo;
    
    document.body.classList.toggle('mapa-editando', editorActivo);
    if (editorActivo && mapa) { try { mapa.closePopup(); } catch (e) {} }
    
    // Ocultar la barra principal y mostrar la flotante
    const barraNormal = document.querySelector('.barra');
    if (barraNormal) barraNormal.style.display = editorActivo ? 'none' : 'flex';

    const barraFlotante = document.getElementById('barra-editor-flotante');
    if (barraFlotante) barraFlotante.style.display = editorActivo ? 'flex' : 'none';

    // Mostrar/ocultar botones específicos
    const bg = document.getElementById('btn-guardar-editor');
    if (bg) bg.style.display = editorActivo ? 'inline-flex' : 'none';
    const ba = document.getElementById('btn-ajustar');
    if (ba) ba.style.display = editorActivo ? 'inline-flex' : 'none';
    const pal = document.getElementById('paleta-linea');
    if (pal) pal.style.display = 'none';

    document.getElementById('leyenda-editor').style.display = editorActivo ? 'block' : 'none';

    if (!editorActivo) {
        // Al salir del editor, limpiamos todo
        setModoEditor(null);
        terminarLinea(true);
        mapa.dragging.enable();
        mapa.getContainer().style.cursor = '';
        
        puntosCache.forEach(p => p.__dirty = false);
        maquinasCache.forEach(m => m.__dirty = false);
        descartarCambiosLineas();

        cargarVectores();
        cargarMaquinas();
    } else {
        // Al entrar al editor
        descartarCambiosLineas();
        actualizarBotonGuardar();
        try { cargarMaquinas(); cargarVectores(); } catch (e) {}
        const cm = document.getElementById('ctrl-maquina');
        if (cm) cm.style.display = 'none';
        document.getElementById('btn-unidad')?.classList.remove('activo');
    }
}

/* Cambia el color de la línea en curso y lo deja elegido para la próxima */
function setColorLinea(color) {
    colorLinea = color;
    document.querySelectorAll('.pc-color').forEach(b => {
        b.classList.toggle('activo', b.dataset.color === color);
    });
    if (lineaTemporal) {
        const e = estiloLinea(colorLinea);
        lineaTemporal.setStyle({ color: e.color, weight: e.weight });
    }
}

function setModoEditor(modo) {
    if (modo === 'compuerta') {
        abrirOpcionesCompuerta();
        return;
    }

    if (modo === 'roja' || modo === 'amarilla' || modo === 'turquesa') {
        if (modo === 'roja') colorLinea = '#dc2626';
        if (modo === 'amarilla') colorLinea = '#eab308';
        if (modo === 'turquesa') colorLinea = '#06b6d4';
        modo = 'linea';
    }
    modoEditor = modo;

    document.querySelectorAll('.btn-modo-ed').forEach(b => {
        b.classList.toggle('activo', b.dataset.modo === modo);
    });

    const esLinea = (modo === 'linea');
    const esPunto = (modo === 'punto');
    
    // Paleta de líneas
    const pal = document.getElementById('paleta-linea');
    if (pal) pal.style.display = esLinea ? 'inline-flex' : 'none';
    
    // Paleta de puntos
    const palPunto = document.getElementById('paleta-punto');
    if (palPunto) palPunto.style.display = esPunto ? 'inline-flex' : 'none';

    document.getElementById('btn-terminar-linea').style.display = esLinea ? 'inline-flex' : 'none';
    document.getElementById('btn-cerrar-zona').style.display = esLinea ? 'inline-flex' : 'none';
    if (esLinea) setColorLinea(colorLinea);

    mapa.dragging.enable();
    
    mapa.getContainer().style.cursor =
        (modo === 'punto' || modo === 'retro' || modo === 'excavadora' || modo === 'linea')
            ? 'crosshair' : '';

    if (modo !== 'maquina') {
        const cm = document.getElementById('ctrl-maquina');
        if (cm) cm.style.display = 'none';
        document.getElementById('btn-unidad')?.classList.remove('activo');
    }
    if (modo !== 'linea') terminarLinea(true);
}
let colorPunto = '#1d4ed8'; // Color por defecto
function abrirOpcionesCompuerta() {
    const cuerpo = `
        <p style="font-size:.88rem;color:#475569;margin-bottom:18px;text-align:center;line-height:1.4;">
            ¿Cómo deseas agregar esta nueva compuerta?
        </p>
        <div style="display:flex;flex-direction:column;gap:12px;">
            <button id="btn-comp-mapa" class="panel-btn" style="padding:16px;justify-content:center;border-color:#bae6fd;background:#f0f9ff;color:#0284c7;">
                <i class="fas fa-map-marker-alt" style="font-size:1.2rem;margin-right:8px;"></i> 
                <span style="font-size:.9rem;">Seleccionar en el mapa</span>
            </button>
            <button id="btn-comp-coord" class="panel-btn" style="padding:16px;justify-content:center;">
                <i class="fas fa-keyboard" style="font-size:1.2rem;margin-right:8px;color:#64748b;"></i> 
                <span style="font-size:.9rem;color:#334155;">Escribir coordenadas</span>
            </button>
        </div>
    `;
    const capa = panelMapa('Agregar Compuerta', cuerpo, '');
    
    capa.querySelector('#btn-comp-mapa').addEventListener('click', () => {
        cerrarPanelMapa(false);
        modoEditor = 'compuerta';
        document.querySelectorAll('.btn-modo-ed').forEach(b => {
            b.classList.toggle('activo', b.dataset.modo === 'compuerta');
        });
        mapa.getContainer().style.cursor = 'crosshair';
        avisar('Haz clic en el mapa para ubicar la compuerta.', 'info');
    });

    capa.querySelector('#btn-comp-coord').addEventListener('click', () => {
        cerrarPanelMapa(false);
        abrirModalCompuertaManual();
    });
}

function abrirModalCompuertaManual() {
    const cuerpo = `
        <div class="panel-campo">
            <label>Nombre de la compuerta *</label>
            <input id="nueva-compuerta-nombre" type="text" placeholder="Ej. Compuerta Norte" autocomplete="off">
        </div>
        <div class="panel-campo">
            <label>Administración *</label>
            <select id="nueva-compuerta-admin" style="width: 100%; box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 10px; padding: 9px 11px; font-size: .86rem; color: #0f172a; font-family: inherit; background: #fff;">
                ${opcionesAdminCompuerta('Administracion 3')}
            </select>
        </div>
        <div style="display:flex;gap:10px;">
            <div class="panel-campo" style="flex:1;">
                <label>Latitud *</label>
                <input id="nueva-compuerta-lat" type="number" step="any" placeholder="-10.67140">
            </div>
            <div class="panel-campo" style="flex:1;">
                <label>Longitud *</label>
                <input id="nueva-compuerta-lon" type="number" step="any" placeholder="-77.75900">
            </div>
        </div>
    `;
    const botones = `
        <button type="button" class="panel-btn" id="btn-cancelar-compuerta-manual">Cancelar</button>
        <button type="button" class="panel-btn principal" id="btn-guardar-compuerta-manual">Guardar</button>
    `;
    const capa = panelMapa('Ubicación Manual', cuerpo, botones);

    capa.querySelector('#btn-cancelar-compuerta-manual').addEventListener('click', () => cerrarPanelMapa(false));
    
    setTimeout(() => {
        const input = capa.querySelector('#nueva-compuerta-nombre');
        if (input) input.focus();
    }, 100);

    capa.querySelector('#btn-guardar-compuerta-manual').addEventListener('click', async () => {
        const nombre = capa.querySelector('#nueva-compuerta-nombre').value.trim();
        const admin = capa.querySelector('#nueva-compuerta-admin').value;
        const latStr = capa.querySelector('#nueva-compuerta-lat').value.trim();
        const lonStr = capa.querySelector('#nueva-compuerta-lon').value.trim();

        if (!nombre) { avisar('Escribe el nombre de la compuerta.', 'warn'); return; }
        
        const lat = parseFloat(latStr);
        const lon = parseFloat(lonStr);
        if (isNaN(lat) || isNaN(lon)) { avisar('Las coordenadas ingresadas no son válidas.', 'warn'); return; }
        if (!coordenadaEnGrados(lat, lon)) {
            avisar('Eso parece UTM (metros). Escribe grados decimales: latitud -10.67 y longitud -77.79, por ejemplo.', 'warn');
            return;
        }

        const btn = capa.querySelector('#btn-guardar-compuerta-manual');
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';

        const { error } = await db.from('compuertas').insert({
            nombre: nombre, administracion: admin, estado: 'cerrada', lat: lat, lon: lon
        });

        if (error) {
            avisar('No se pudo crear: ' + error.message, 'warn');
            btn.disabled = false;
            btn.textContent = 'Guardar';
        } else {
            avisar('Compuerta creada y ubicada.', 'ok');
            cerrarPanelMapa(false);
            cargarCompuertasMapa(); // Refresca el mapa
        }
    });
}
function setColorPunto(color) {
    colorPunto = color;
    document.querySelectorAll('#paleta-punto .pc-color').forEach(b => {
        b.classList.toggle('activo', b.dataset.color === color);
    });
}
/* Muestra u oculta el selector de unidad, para no cargar la barra */
function alternarUnidad() {
    if (!editorActivo) return;
    const cm = document.getElementById('ctrl-maquina');
    if (!cm) return;
    const abrir = cm.style.display === 'none' || !cm.style.display;
    if (abrir) {
        setModoEditor('maquina');
        cm.style.display = 'inline-flex';
        document.getElementById('btn-unidad')?.classList.add('activo');
    } else {
        setModoEditor(null);
        cm.style.display = 'none';
        document.getElementById('btn-unidad')?.classList.remove('activo');
    }
}

async function clickEditor(latlng) {
    if (!editorActivo || !modoEditor || !puedeEditarMapa()) return;

    if (modoEditor === 'punto' || modoEditor === 'retro' || modoEditor === 'excavadora') {
        
        const datos = {
            lat: latlng.lat, 
            lon: latlng.lng, 
            orden: 0,
            tipo: modoEditor === 'punto' ? 'punto' : modoEditor
        };

        // Si es un punto normal, le agregamos el color elegido en la barra
        if (modoEditor === 'punto') {
            datos.color = colorPunto;
        }

        const { data, error } = await db.from('mapa_puntos').insert(datos).select().limit(1);
        
        if (error) {
            console.warn('punto', error);
            avisar('No se pudo crear el punto: ' + error.message, 'warn');
            return;
        }
        cargarVectores();
        
        if (data && data[0]) {
            // Guardamos el ID del punto recién creado en una variable global
            window.puntoNuevoTemporal = data[0].id;
            // Lo abrimos directamente en modo edición
            setTimeout(() => abrirFichaPunto(data[0], true), 500);
        }
        return;
    }

    if (modoEditor === 'compuerta') {
        abrirModalCompuerta(latlng.lat, latlng.lng);
        return;
    }

    if (modoEditor === 'maquina') {
        await colocarMaquina(latlng);
        return;
    }

    if (modoEditor === 'linea') {
        agregarVertice(latlng.lat, latlng.lng);
    }
}
let tempCompuertaLat = null;
let tempCompuertaLon = null;

function abrirModalCompuerta(lat, lon) {
    tempCompuertaLat = lat;
    tempCompuertaLon = lon;

    // Reutilizamos tu función panelMapa para mantener el mismo diseño
    const cuerpo = `
        <div class="panel-campo">
            <label>Nombre de la compuerta *</label>
            <input id="nueva-compuerta-nombre" type="text" placeholder="Ej. Compuerta Norte" autocomplete="off">
        </div>
        <div class="panel-campo">
            <label>Administración *</label>
            <select id="nueva-compuerta-admin" style="width: 100%; box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 10px; padding: 9px 11px; font-size: .86rem; color: #0f172a; font-family: inherit; background: #fff;">
                ${opcionesAdminCompuerta('Administracion 3')}
            </select>
        </div>
        <div class="panel-campo">
            <label>Ubicación seleccionada</label>
            <p style="font-size: 0.8rem; color: #64748b; margin:0; padding: 8px; background: #f8fafc; border-radius: 8px;">
                Lat: ${lat.toFixed(5)} <br> Lon: ${lon.toFixed(5)}
            </p>
        </div>
    `;

    const botones = `
        <button type="button" class="panel-btn" id="btn-cancelar-compuerta">Cancelar</button>
        <button type="button" class="panel-btn principal" id="btn-guardar-compuerta">Guardar</button>
    `;

    const capa = panelMapa('Agregar compuerta', cuerpo, botones);

    capa.querySelector('#btn-cancelar-compuerta').addEventListener('click', cerrarPanelMapa);
    
    // Enfocar el input automáticamente
    setTimeout(() => {
        const input = document.getElementById('nueva-compuerta-nombre');
        if (input) input.focus();
    }, 100);

capa.querySelector('#btn-guardar-compuerta').addEventListener('click', guardarNuevaCompuerta);
}

async function guardarNuevaCompuerta() {
    const nombre = document.getElementById('nueva-compuerta-nombre').value.trim();
    const admin = document.getElementById('nueva-compuerta-admin').value;
    const btn = document.getElementById('btn-guardar-compuerta');

    if (!nombre) {
        avisar('Escribe el nombre de la compuerta.', 'warn');
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';

    const { error } = await db.from('compuertas').insert({
        nombre: nombre,
        administracion: admin,
        estado: 'cerrada',
        lat: tempCompuertaLat,
        lon: tempCompuertaLon
    });

    btn.disabled = false;
    btn.textContent = 'Guardar';

    if (error) {
        avisar('No se pudo crear la compuerta: ' + error.message, 'warn');
    } else {
        avisar('Compuerta creada y ubicada.', 'ok');
        cerrarPanelMapa(); // Cierra el modal bonito
        cargarCompuertasMapa();
         setModoEditor(null); // Refresca la capa del mapa para que aparezca de inmediato
    }
}

/* Vértices de la figura en construcción (estilo Google Earth) */
function agregarVertice(lat, lon) {
    // 1) IMÁN: si el clic cae sobre un vértice ya marcado se usa ESE punto,
    //    con sus mismas coordenadas. Nunca se crea un punto nuevo al ladito.
    const existente = verticeMasCercano(L.latLng(lat, lon));
    if (existente) {
        lat = Number(existente[0]);
        lon = Number(existente[1]);
        pulsoVertice(lat, lon);
    }

    // 2) Tocar el primer vértice de la figura en curso la cierra
    if (verticesLinea.length >= 2 && cercaEnPantalla(lat, lon, verticesLinea[0], SNAP_PX)) {
        cerrarZona();
        return; // no se agrega otro punto
    }

    // 3) Un doble clic no debe dejar dos veces el mismo punto
    const ultimo = verticesLinea[verticesLinea.length - 1];
    if (ultimo && cercaEnPantalla(lat, lon, ultimo, 4)) return;

    verticesLinea.push([lat, lon]);

    const marca = L.marker([lat, lon], {
        draggable: true,
        icon: L.divIcon({
            className: '', html: '<div class="vertice-editor"></div>',
            iconSize: [16, 16], iconAnchor: [8, 8]
        })
    }).addTo(mapa);

    marca.on('contextmenu', (ev) => {
        L.DomEvent.stopPropagation(ev);
        const idx = marcadoresVertices.findIndex(m => m.marca === marca);
        if (idx === -1) return;
        mapa.removeLayer(marca);
        marcadoresVertices.splice(idx, 1);
        verticesLinea.splice(idx, 1);
        redibujarTemporal();
    });

    marca.on('drag', (ev) => {
        const idx = marcadoresVertices.findIndex(m => m.marca === marca);
        if (idx === -1) return;
        const pos = ev.target.getLatLng();
        verticesLinea[idx] = [pos.lat, pos.lng];
        redibujarTemporal();
    });

    marcadoresVertices.push({ marca, lat, lon });
    redibujarTemporal();
}

function redibujarTemporal() {
    if (lineaTemporal) { mapa.removeLayer(lineaTemporal); lineaTemporal = null; }
    if (verticesLinea.length < 2) return;

    const cTmp = colorLinea;
    const eTmp = estiloLinea(cTmp);

    lineaTemporal = L.polyline(verticesLinea, {
        color: eTmp.color, weight: eTmp.weight, opacity: 1,
        lineCap: 'round', lineJoin: 'round'
    }).addTo(mapa);
}

function limpiarVertices() {
    marcadoresVertices.forEach(m => mapa.removeLayer(m.marca));
    marcadoresVertices = [];
    if (lineaTemporal) { mapa.removeLayer(lineaTemporal); lineaTemporal = null; }
}


/* Pestaña en la que se está dibujando: define dónde se guarda y dónde se ve */
function ambitoActual() {
    return capaActiva === 'canales' ? 'seguimiento' : 'criticos';
}

/* Cierra la zona. Si comparte al menos dos vértices con una zona ya hecha
   (o se solapa con ella), se unen en una sola figura y desaparece el borde
   que quedaba en medio, como el rombo de la baraja. Nada se publica hasta
   pulsar Guardar. */
function cerrarZona() {
    if (typeof turf === 'undefined') {
        alert('No se pudo cargar la librería de geometría. Revisa la conexión y recarga la página.');
        return;
    }

    if (verticesLinea.length < 3) {
        if (verticesLinea.length === 0) return;
        alert('Marca al menos 3 vértices para cerrar una zona (o haz clic en el primer punto para cerrarla).');
        return;
    }

    const ambito = ambitoActual();
    const anillo = anilloLimpio(verticesLinea);
    if (anillo.length < 3) {
        alert('La zona necesita al menos 3 vértices distintos.');
        return;
    }

    const colorFinal = colorLinea;
    const eFinal = estiloLinea(colorFinal);

    // Los vértices pasan a ser exactamente los que ya estaban marcados
    const anilloAjustado = ajustarAnilloAVertices(anillo, ambito);

    let zona;
    try {
        zona = poligonoTurf(anilloAjustado);
    } catch (e) {
        alert('La forma dibujada no es válida. Revisa que las líneas no se crucen.');
        return;
    }

    const reemplaza = [];
    let huboFusion = false;

    const candidatas = lineasParaPintar().filter(l =>
        l.tipo === 'poligono' &&
        (l.ambito || 'criticos') === ambito &&
        Array.isArray(l.coords) && l.coords.length >= 3
    );

    for (const otra of candidatas) {
        const anilloOtro = anilloLimpio(otra.coords);
        if (anilloOtro.length < 3) continue;

        let vieja;
        try {
            vieja = poligonoTurf(anilloOtro);
        } catch (e) { continue; }

        // Regla pedida: con dos vértices en común ya se fusionan
        const comparten = cuantosVerticesComparte(anilloAjustado, anilloOtro);
        if (comparten < 2 && !seSolapan(zona, vieja)) continue;

        let fusion = null;
        try { fusion = turf.union(zona, vieja); } catch (e) { fusion = null; }
        if (!fusion || !fusion.geometry) continue;
        // Si al unirlas quedan islas separadas no hay borde común que quitar
        if (fusion.geometry.type !== 'Polygon') continue;

        zona = fusion;
        huboFusion = true;

        if (otra.__nueva) {
            const i = pendientesLineas.indexOf(otra);
            if (i !== -1) pendientesLineas.splice(i, 1);
        } else if (otra.id != null) {
            reemplaza.push(otra.id);
        }
    }

    let coords = anilloLimpio(zona.geometry.coordinates[0].map(c => [c[1], c[0]]));
    if (coords.length < 3) {
        alert('La forma resultante no es válida.');
        return;
    }
    // Se guarda cerrada, igual que las zonas que ya existen
    coords.push([coords[0][0], coords[0][1]]);

    pendientesLineas.push({
        id: null, __nueva: true,
        nombre: huboFusion ? 'Zona Unificada' : 'Zona',
        color: colorFinal,
        grosor: eFinal.weight,
        tipo: 'poligono',
        ambito: ambito,
        coords: coords,
        reemplaza: reemplaza
    });
    reemplaza.forEach(id => lineasBorradas.add(id));

    limpiarVertices();
    verticesLinea = [];
    pintarLineas();
    actualizarBotonGuardar();

    avisar(huboFusion
        ? 'Zona fusionada: se quitó la línea del medio. Pulsa Guardar para publicarla.'
        : 'Zona cerrada. Pulsa Guardar para publicarla.', 'ok');
}

/* Termina la línea en curso: la deja pendiente y la empalma con las
   líneas abiertas que toquen sus extremos. */
function terminarLinea(cancelar) {
    const trazo = anilloLimpio(verticesLinea);
    limpiarVertices();
    verticesLinea = [];

    if (cancelar || trazo.length < 2) return;

    const ambito = ambitoActual();
    const colorFinal = colorLinea;
    const eFinal = estiloLinea(colorFinal);

    let coords = trazo.slice();
    const reemplaza = [];
    const usadas = new Set();

    const mismoPunto = (a, b) => distanciaMetros(a[0], a[1], b[0], b[1]) <= TOL_M;

    const candidatas = () => lineasParaPintar().filter(l =>
        l.tipo === 'linea' &&
        (l.ambito || 'criticos') === ambito &&
        Array.isArray(l.coords) && l.coords.length >= 2
    );

    // Encadenar con las líneas que ya toquen un extremo (pueden ser varias)
    let unida = true;
    while (unida) {
        unida = false;
        for (const otra of candidatas()) {
            if (usadas.has(otra)) continue;
            const c = otra.coords;
            if (mismoPunto(c[0], c[c.length - 1])) continue; // cerrada: no se toca

            const ini = coords[0];
            const fin = coords[coords.length - 1];
            let unido = null;

            if (mismoPunto(fin, c[0])) {
                unido = coords.concat(c.slice(1));                       // nueva + vieja
            } else if (mismoPunto(fin, c[c.length - 1])) {
                unido = coords.concat(c.slice().reverse().slice(1));     // nueva + vieja al revés
            } else if (mismoPunto(ini, c[0])) {
                unido = c.slice().reverse().concat(coords.slice(1));     // vieja al revés + nueva
            } else if (mismoPunto(ini, c[c.length - 1])) {
                unido = c.concat(coords.slice(1));                       // vieja + nueva
            }

            if (!unido) continue;

            coords = unido;
            usadas.add(otra);
            if (otra.__nueva) {
                const i = pendientesLineas.indexOf(otra);
                if (i !== -1) pendientesLineas.splice(i, 1);
            } else if (otra.id != null) {
                reemplaza.push(otra.id);
            }
            unida = true;
            break;
        }
    }

    pendientesLineas.push({
        id: null, __nueva: true,
        nombre: reemplaza.length ? 'Línea Unificada' : 'Línea',
        color: colorFinal,
        grosor: eFinal.weight,
        tipo: 'linea',
        ambito: ambito,
        coords: coords,
        reemplaza: reemplaza
    });
    reemplaza.forEach(id => lineasBorradas.add(id));

    pintarLineas();
    actualizarBotonGuardar();
    avisar('Línea lista. Pulsa Guardar para publicarla.', 'ok');
}


async function borrarPunto(id) {
    if (!confirm('¿Borrar este punto?')) return;
    await db.from('mapa_puntos').delete().eq('id', id);
    cargarVectores();
}

/* ============================================================
   CAMPOS DEL KMZ: solo en Seguimiento de maquinarias
   El borde verde ya viene cortado donde hay una linea turquesa
   (esas mandan: son los campos en riesgo que pasan a rojo).
   ============================================================ */
async function cargarCamposAipsa() {
    if (!capaCamposAipsa) return;
    try {
        const resp = await fetch('assets/campos-aipsa.geojson?v=1');
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const datos = await resp.json();
        capaCamposAipsa.clearLayers();

        const sectores = { type: 'FeatureCollection', features: [] };
        const bordes = { type: 'FeatureCollection', features: [] };
        (datos.features || []).forEach(f => {
            const tipo = f.properties && f.properties.tipo;
            (tipo === 'borde' ? bordes : sectores).features.push(f);
        });

        L.geoJSON(sectores, {
            className: 'sector-aipsa',
            style: {
                color: '#16a34a', weight: 0, opacity: 0,
                fillColor: '#16a34a', fillOpacity: 0.16
            },
            onEachFeature: (f, capa) => {
                const nombre = (f.properties && f.properties.nombre) || '';
                if (nombre) {
                    capa.bindTooltip(nombre, {
                        sticky: true, direction: 'top', className: 'tip-sector'
                    });
                }
            }
        }).addTo(capaCamposAipsa);

        L.geoJSON(bordes, {
            className: 'borde-aipsa',
            style: {
                color: '#16a34a', weight: 2, opacity: 0.95,
                lineCap: 'round', lineJoin: 'round', interactive: false
            }
        }).addTo(capaCamposAipsa);
    } catch (e) {
        console.warn('campos AIPSA', e);
    }
}

/* ============================================================
   HUAICO Y DESBORDE: solo en Puntos criticos
   Cada zona lleva el color de su KMZ (huaico celeste, desborde rojo).
   ============================================================ */
async function cargarZonasCriticas() {
    if (!capaZonasCriticas) return;
    try {
        const resp = await fetch('assets/zonas-criticas.geojson?v=1');
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const datos = await resp.json();
        capaZonasCriticas.clearLayers();

        L.geoJSON(datos, {
            className: 'zona-critica',
            style: (f) => {
                const p = f.properties || {};
                const relleno = p.relleno || '#dc2626';
                return {
                    color: relleno, weight: 2, opacity: 0.9,
                    fillColor: relleno, fillOpacity: p.alfa || 0.2
                };
            },
            onEachFeature: (f, capa) => {
                const p = f.properties || {};
                if (p.nombre) {
                    capa.bindTooltip(p.nombre, {
                        sticky: true, direction: 'top', className: 'tip-sector'
                    });
                }
            }
        }).addTo(capaZonasCriticas);
    } catch (e) {
        console.warn('zonas criticas', e);
    }
}

/* ============================================================
   COMPUERTAS EN EL MAPA (pestaña Puntos criticos)
   El color sale del estado de la tabla compuertas.
   ============================================================ */
let compuertasMapa = [];

/* Las administraciones se guardan tal cual en la base: estos ids tienen que
   ser los mismos del panel de compuertas (compuertas.js, PC_ADMINISTRACIONES),
   si no la compuerta no aparece en ninguna pestaña del panel. */
const ADMIN_COMPUERTA = [
    { id: 'Administracion 1', titulo: 'Administración 1' },
    { id: 'Administracion 2', titulo: 'Administración 2' },
    { id: 'Administracion 3', titulo: 'Administración 3' },
    { id: 'Ingenieria Agricola', titulo: 'Ingeniería Agrícola' }
];

/* Opciones del <select> de administración. Si la compuerta trae un valor que
   no está en la lista (datos viejos), se agrega igual para no perderlo. */
function opcionesAdminCompuerta(actual) {
    const valor = String(actual || '').trim();
    let html = ADMIN_COMPUERTA.map(a =>
        '<option value="' + a.id + '"' +
        (normalizar(a.id) === normalizar(valor) ? ' selected' : '') + '>' +
        a.titulo + '</option>'
    ).join('');
    if (valor && !ADMIN_COMPUERTA.some(a => normalizar(a.id) === normalizar(valor))) {
        html += '<option value="' + escaparHtml(valor) + '" selected>' + escaparHtml(valor) + '</option>';
    }
    return html;
}

/* Deja el celular en 9 dígitos (acepta +51, espacios y guiones) */
function telefonoMapa(valor) {
    let d = String(valor || '').replace(/\D/g, '');
    if (d.length === 11 && d.indexOf('51') === 0) d = d.slice(2);
    if (d.length === 12 && d.indexOf('051') === 0) d = d.slice(3);
    return d;
}

/* Leaflet dibuja en grados decimales. Si lat/lon llegan en UTM (metros, tipo
   197745 / 8832005) el marcador no se pinta y parece que la compuerta
   desaparecio, asi que se descarta y se avisa en consola. */
function coordenadaEnGrados(lat, lon) {
    return isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/* Encargados (tabla compuertas_contactos) de una compuerta */
async function contactosDeCompuerta(id) {
    try {
        const { data, error } = await db.from('compuertas_contactos')
            .select('id, nombre, cargo, telefono')
            .eq('compuerta_id', id)
            .order('id');
        if (error) throw error;
        return data || [];
    } catch (e) {
        console.warn('contactos compuerta', e);
        return [];
    }
}

/* Quitar la compuerta del MAPA: solo se borran las coordenadas. La fila, sus
   fotos y sus encargados siguen en el panel de Compuertas, que es donde se
   elimina de verdad. */
async function quitarCompuertaDelMapa(c) {
    if (!puedeEditarMapa()) {
        avisar('No tienes permiso para quitar compuertas del mapa.', 'warn');
        return;
    }
    if (!confirm('¿Quitar la compuerta "' + (c.nombre || '') + '" del mapa?\n\n' +
        'Solo se borran las coordenadas. La compuerta sigue en el panel de ' +
        'Compuertas, con sus fotos y encargados; ahí tiene su propia eliminación.')) return;

    const u = usuarioPlan();
    const { error } = await db.from('compuertas').update({
        lat: null,
        lon: null,
        actualizado_por: (u && (u.nombre || u.area)) || null,
        actualizado_en: new Date().toISOString()
    }).eq('id', c.id);

    if (error) {
        avisar('No se pudo quitar del mapa: ' + error.message, 'warn');
        return;
    }
    avisar('Compuerta quitada del mapa. Sigue en el panel de Compuertas.', 'ok');
    cerrarPanelMapa(false);
    cargarCompuertasMapa();
}

function esCompuertaAbierta(c) {
    return String(c && c.estado || '').toLowerCase().indexOf('abiert') === 0;
}

/* Declaración de semáforo en curso. El check vale para esta declaración:
   al declarar un nivel nuevo, los ✓ viejos dejan de mostrarse solos. */
let eventoCompuertas = 0;

function compuertaChequeada(c) {
    return Number(c && c.check_evento) > 0 && Number(c.check_evento) === Number(eventoCompuertas);
}

/* Clave de la sesión del portal (la que valida las funciones de la base) */
function clavePortalMapa() {
    try { return localStorage.getItem('pc_sesion_clave') || null; } catch (e) { return null; }
}

/* El check lo pone solo quien edita compuertas (los jefes). */
function puedeChequearCompuerta() {
    if (sesionConductor()) return false;
    const u = usuarioPlan();
    if (!u) return false;
    if (typeof u.puede_editar_compuertas === 'boolean') return u.puede_editar_compuertas;
    return puedeEditarMapa();
}

/* Editar la ficha de la compuerta (plan, administración, encargados): los
   jefes que editan compuertas y Seguridad Industrial. */
function puedeEditarCompuerta() {
    if (sesionConductor()) return false;
    if (puedeEditarMapa()) return true;
    const u = usuarioPlan();
    return !!u && u.puede_editar_compuertas === true;
}

async function marcarCheckCompuerta(c, valor) {
    const { data, error } = await db.rpc('marcar_compuerta_check', {
        p_clave: clavePortalMapa(),
        p_compuerta: c.id,
        p_valor: !!valor
    });
    if (error) {
        avisar('No se pudo guardar el check: ' + error.message, 'warn');
        return;
    }
    if (!data || data.ok !== true) {
        avisar(data && data.motivo === 'sin_permiso'
            ? 'Solo los jefes pueden poner el check.'
            : 'No se pudo guardar el check.', 'warn');
        return;
    }
    avisar(valor ? 'Check puesto' : 'Check quitado', 'ok');
    cerrarPanelMapa(false);
    cargarCompuertasMapa();
}

async function cargarCompuertasMapa() {
    if (!capaCompuertasMapa) return;
    try {
        const [resGates, resEvento] = await Promise.all([
            db.from('compuertas')
                .select('id, administracion, nombre, estado, plan_rojo, check_evento, check_por, lat, lon')
                .not('lat', 'is', null),
            db.from('semaforo_eventos').select('id').order('id', { ascending: false }).limit(1)
        ]);
        if (resGates.error) throw resGates.error;
        compuertasMapa = resGates.data || [];
        eventoCompuertas = (resEvento && resEvento.data && resEvento.data[0] && Number(resEvento.data[0].id)) || 0;
    } catch (e) {
        console.warn('compuertas mapa', e);
        return;
    }

    capaCompuertasMapa.clearLayers();

    compuertasMapa.forEach(c => {
        if (!coordenadaEnGrados(Number(c.lat), Number(c.lon))) {
            console.warn('Compuerta sin coordenadas validas (se oculta del mapa):', c.nombre, c.lat, c.lon);
            return;
        }

        /* El círculo dice QUÉ TOCA HACER (el plan), no lo que está pasando.
           Abrir = verde, cerrar = rojo, igual que la tarjeta del panel. */
        const abre = (c.plan_rojo || 'cerrar') === 'abrir';
        const abierta = esCompuertaAbierta(c);
        const chequeada = compuertaChequeada(c);

        const marca = L.marker([Number(c.lat), Number(c.lon)], {
            icon: L.divIcon({
                className: '',
                html: '<span class="pin-compuerta">' +
                    '<img src="assets/compuerta.png" class="compuerta-mapa-img ' + (abre ? 'abierta' : 'cerrada') + '">' +
                    (chequeada ? '<b class="compuerta-check" title="Cumplido">&#10003;</b>' : '') +
                    '</span>',
                iconSize: [40, 40],
                iconAnchor: [20, 20]
            })
        }).addTo(capaCompuertasMapa);

        marca.bindTooltip(
            '<b>' + (c.nombre || 'Compuerta') + '</b><br>' +
            '<span style="font-weight:800;color:' + (abre ? '#86efac' : '#fca5a5') + '">' +
                'En rojo: ' + (abre ? 'SE ABRE' : 'SE CIERRA') + '</span><br>' +
            '<span style="opacity:.8">Ahora: ' + (abierta ? 'abierta' : 'cerrada') + ' · ' +
                (c.administracion || '') + '</span>' +
            (chequeada ? '<br><span style="color:#86efac;font-weight:700">&#10003; Cumplido</span>' : ''),
            { direction: 'top', className: 'tip-compuerta', opacity: 1 }
        );

        marca.on('click', () => {
            // En el editor, el modo borrar quita la compuerta del mapa.
            // Fuera del editor, siempre abre la ficha en modo lectura.
            if (editorActivo && modoEditor === 'borrar') {
                quitarCompuertaDelMapa(c);
                return;
            }
            abrirFichaCompuerta(c, false);
        });
    });
}

/* ============================================================
   FICHAS, FOTOS Y GALERIAS
   ============================================================ */
const BUCKET_FOTOS = 'medidas-fotos';

function tarjetaPunto(p) {
    const num = Number(p.orden) > 0 ? 'Punto ' + p.orden : 'Punto sin número';
    const nombre = p.nombre ? ' · ' + p.nombre : '';
    const resp = p.responsable
        ? '<b>' + escaparHtml(p.responsable) + '</b>'
        : '<i style="opacity:.7">Sin responsable asignado</i>';
    const equipos = p.equipos
        ? escaparHtml(p.equipos)
        : '<i style="opacity:.7">Sin equipos asignados</i>';
    return '<div class="tip-ficha">' +
        '<div class="tip-ficha-tit">' + escaparHtml(num + nombre) + '</div>' +
        '<div class="tip-ficha-fila"><span>Responsable</span>' + resp + '</div>' +
        '<div class="tip-ficha-fila"><span>Equipo y máquinas</span>' + equipos + '</div>' +
        '</div>';
}

function escaparHtml(t) {
    return String(t == null ? '' : t)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function panelMapa(titulo, cuerpoHtml, botones) {
    cerrarPanelMapa();
    const capa = document.createElement('div');
    capa.id = 'panel-mapa';
    capa.className = 'panel-mapa';
    capa.innerHTML = '<div class="panel-mapa-caja">' +
        '<div class="panel-mapa-cab"><h2>' + escaparHtml(titulo) + '</h2>' +
        '<button type="button" class="panel-mapa-x" aria-label="Cerrar">&times;</button></div>' +
        '<div class="panel-mapa-cuerpo">' + cuerpoHtml + '</div>' +
        (botones ? '<div class="panel-mapa-pie">' + botones + '</div>' : '') +
        '</div>';
    document.body.appendChild(capa);
    
    // Al hacer clic fuera o en la X, se pasa "true" para cancelar la creación
    capa.addEventListener('click', (ev) => { if (ev.target === capa) cerrarPanelMapa(true); });
    capa.querySelector('.panel-mapa-x').addEventListener('click', () => cerrarPanelMapa(true));
    if (window.ESC) escPanelMapa = ESC.apilar(() => cerrarPanelMapa(true));
    return capa;
}

/* Cambia el «volver» del panel recién abierto: Escape vuelve al paso
   anterior en lugar de cerrar toda la ventana. */
function panelAlEscapar(fn) {
    if (window.ESC) ESC.cambiar(fn);
}

async function cerrarPanelMapa(cancelarCreacion = false) {
    if (escPanelMapa) { escPanelMapa(); escPanelMapa = null; }
    panelFichaEnEdicion = false;
    const p = document.getElementById('panel-mapa');
    if (p) p.remove();

    // Si se estaba creando un punto nuevo y se cancela, lo borramos para que no quede huérfano
    if (cancelarCreacion && window.puntoNuevoTemporal) {
        try {
            await db.from('mapa_puntos').delete().eq('id', window.puntoNuevoTemporal);
        } catch (e) {
            console.warn('Error al borrar punto temporal:', e);
        }
        window.puntoNuevoTemporal = null;
        if (typeof cargarVectores === 'function') cargarVectores();
    }
}

async function fotosDe(destino) {
    const campo = destino.tipo === 'punto' ? 'punto_id' : 'compuerta_id';
    try {
        const { data, error } = await db.from('mapa_fotos')
            .select('*').eq(campo, destino.id).order('creado_en');
        if (error) throw error;
        return (data || []).map(f => Object.assign({}, f, {
            url: db.storage.from(BUCKET_FOTOS).getPublicUrl(f.storage_path).data.publicUrl
        }));
    } catch (e) {
        console.warn('fotos', e);
        return [];
    }
}

/* Guardamos las fotos de la galería abierta para el lightbox */
let fotosGaleriaActual = [];

function htmlGaleria(fotos, editable, destino, puedeSubir) {
    fotosGaleriaActual = fotos || [];
    // Subir fotos: lo que diga el contexto (o el modo edición).
    // Borrar fotos: solo Seguridad Industrial.
    const subir = (puedeSubir === undefined) ? !!editable : !!puedeSubir;
    const borrar = !!editable && puedeEditarMapa();

    if (!fotos.length) {
        return '<p class="panel-mapa-vacio">Todavía no hay fotos aquí.</p>' +
            (subir ? bloqueSubirFoto(destino) : '');
    }
    const celdas = fotos.map((f, i) =>
        '<figure class="panel-foto">' +
        '<img src="' + f.url + '" alt="' + escaparHtml(f.nombre || 'Foto') +
            '" loading="lazy" class="panel-foto-img" data-idx="' + i + '">' +
        (borrar ? '<button type="button" class="panel-foto-x" data-id="' + f.id +
            '" data-path="' + escaparHtml(f.storage_path) + '" aria-label="Quitar foto">&times;</button>' : '') +
        '</figure>'
    ).join('');
    return '<div class="panel-fotos">' + celdas + '</div>' +
        (subir ? bloqueSubirFoto(destino) : '');
}
let lightboxIdx = 0;
let panelFichaEnEdicion = false;
let escLightbox = null;
let escPanelMapa = null;
let escEditor = null;

function abrirLightbox(idx) {
    if (!fotosGaleriaActual.length) return;
    lightboxIdx = Math.max(0, Math.min(idx, fotosGaleriaActual.length - 1));
    mostrarLightbox();
}

function mostrarLightbox() {
    let caja = document.getElementById('lightbox-mapa');
    if (!caja) {
        caja = document.createElement('div');
        caja.id = 'lightbox-mapa';
        caja.className = 'lightbox-mapa';
        caja.innerHTML =
            '<button type="button" class="lb-cerrar" aria-label="Cerrar">&times;</button>' +
            '<button type="button" class="lb-nav lb-prev" aria-label="Anterior">&#10094;</button>' +
            '<img class="lb-img" src="" alt="">' +
            '<button type="button" class="lb-nav lb-next" aria-label="Siguiente">&#10095;</button>' +
            '<div class="lb-contador"></div>';
        document.body.appendChild(caja);
        caja.addEventListener('click', (ev) => { if (ev.target === caja) cerrarLightbox(); });
        caja.querySelector('.lb-cerrar').addEventListener('click', cerrarLightbox);
        caja.querySelector('.lb-prev').addEventListener('click', () => moverLightbox(-1));
        caja.querySelector('.lb-next').addEventListener('click', () => moverLightbox(1));

        /* Deslizar en el celular */
        let touchX = null;
        caja.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
        caja.addEventListener('touchend', (e) => {
            if (touchX === null) return;
            const dx = e.changedTouches[0].clientX - touchX;
            if (Math.abs(dx) > 40) moverLightbox(dx > 0 ? -1 : 1);
            touchX = null;
        });
    }
    const foto = fotosGaleriaActual[lightboxIdx];
    if (!foto) return;
    const img = caja.querySelector('.lb-img');
    img.src = foto.url;
    img.alt = foto.nombre || 'Foto';
    caja.querySelector('.lb-contador').textContent =
        (lightboxIdx + 1) + ' / ' + fotosGaleriaActual.length;
    const varias = fotosGaleriaActual.length > 1;
    caja.querySelector('.lb-prev').style.display = varias ? 'flex' : 'none';
    caja.querySelector('.lb-next').style.display = varias ? 'flex' : 'none';
    caja.classList.add('visible');
    if (window.ESC && !escLightbox) escLightbox = ESC.apilar(cerrarLightbox);
}

function moverLightbox(dir) {
    if (!fotosGaleriaActual.length) return;
    lightboxIdx = (lightboxIdx + dir + fotosGaleriaActual.length) % fotosGaleriaActual.length;
    mostrarLightbox();
}

function cerrarLightbox() {
    const caja = document.getElementById('lightbox-mapa');
    if (caja) caja.classList.remove('visible');
    if (escLightbox) { escLightbox(); escLightbox = null; }
}

/* Click en cualquier miniatura */
document.addEventListener('click', (ev) => {
    const img = ev.target && ev.target.closest ? ev.target.closest('.panel-foto-img') : null;
    if (!img) return;
    abrirLightbox(Number(img.dataset.idx));
});

/* Teclado: ← → para navegar. Escape lo maneja la pila compartida. */
document.addEventListener('keydown', (ev) => {
    const caja = document.getElementById('lightbox-mapa');
    if (!caja || !caja.classList.contains('visible')) return;
    if (ev.key === 'ArrowLeft') moverLightbox(-1);
    else if (ev.key === 'ArrowRight') moverLightbox(1);
});

/* Tres formas de elegir la foto. Android ya no ofrece cámara cuando el
   campo pide solo imágenes, así que cada opción tiene su propio input:
   - capture  -> app de cámara (pide permiso la primera vez)
   - image/*  -> selector de fotos del sistema
   - * / *    -> administrador de archivos del teléfono */
let camaraPendienteMapa = false;
let destinoCamaraMapa = null;

function camaraNativaMapa() {
    return !!(window.AndroidUbicacion && window.AndroidUbicacion.tomarFoto);
}

function bloqueSubirFoto(destino) {
    const d = destino.tipo + ':' + destino.id;
    return '<div class="foto-opciones">' +
        '<label class="panel-subir" data-camara="1">' +
        '<i class="fas fa-camera"></i> Cámara' +
        '<input type="file" accept="image/*" capture="environment" data-destino="' + d + '">' +
        '</label>' +
        '<label class="panel-subir">' +
        '<i class="fas fa-images"></i> Galería' +
        '<input type="file" accept="image/*" data-destino="' + d + '">' +
        '</label>' +
        '<label class="panel-subir">' +
        '<i class="fas fa-folder-open"></i> Archivos' +
        '<input type="file" accept="*/*" data-destino="' + d + '">' +
        '</label>' +
        '</div>';
}

/* Si vuelve a la página sin haber elegido nada después de "Cámara",
   el permiso está bloqueado: se ofrece abrir los ajustes. */
document.addEventListener('click', (ev) => {
    const lbl = ev.target && ev.target.closest ? ev.target.closest('label[data-camara]') : null;
    if (!lbl) return;

    // En la app se usa la camara nativa: el WebView ignora el atributo
    // capture y terminaba abriendo la galeria. Se corta el label para
    // que no abra tambien el selector.
    if (camaraNativaMapa()) {
        ev.preventDefault();
        const input = lbl.querySelector('input[data-destino]');
        const [tipo, id] = String(input ? input.dataset.destino : '').split(':');
        destinoCamaraMapa = tipo ? { tipo: tipo, id: tipo === 'punto' ? id : Number(id) } : null;
        try { window.AndroidUbicacion.tomarFoto(); } catch (e) { avisar('No se pudo abrir la cámara', 'warn'); }
        return;
    }

    camaraPendienteMapa = true;
    setTimeout(() => { camaraPendienteMapa = false; }, 120000);
}, true);

/* Galeria y archivos: el permiso de fotos se pide al usar la funcion,
   no al abrir el mapa. Si lo niega, se vuelve a pedir en el siguiente toque. */
document.addEventListener('click', (ev) => {
    const lbl = ev.target && ev.target.closest ? ev.target.closest('label.panel-subir') : null;
    if (!lbl || lbl.hasAttribute('data-camara')) return;
    const input = lbl.querySelector('input[type="file"]');
    if (!input) return;
    if (!camaraNativaMapa() || !window.AndroidUbicacion.tienePermisoFotos) return;

    let hay = true;
    try { hay = window.AndroidUbicacion.tienePermisoFotos(); } catch (e) {}
    if (hay) return;

    ev.preventDefault();
    try { window.AndroidUbicacion.pedirPermisoFotos(); } catch (e) {}
    avisar('Concede el permiso de fotos y vuelve a tocar esta opción.', 'warn');
}, true);

window.addEventListener('focus', () => {
    if (!camaraPendienteMapa) return;
    setTimeout(async () => {
        if (!camaraPendienteMapa) return;
        camaraPendienteMapa = false;
        const nativo = !!(window.AndroidUbicacion && window.AndroidUbicacion.abrirAjustes);
        if (!nativo) {
            let estado = null;
            try { estado = (await navigator.permissions.query({ name: 'camera' })).state; } catch (e) {}
            if (estado !== 'denied') return;
            avisar('El navegador no abrió la cámara. Revisa los permisos del sitio.', 'warn');
            return;
        }
        if (confirm('Falta el permiso de cámara.\n\n¿Abrir los ajustes de la app para activarlo?')) {
            try { window.AndroidUbicacion.abrirAjustes(); } catch (e) {}
        }
    }, 1200);
});

async function abrirGaleriaFotos(destino) {
    const capa = panelMapa(destino.titulo, '<p class="panel-mapa-vacio">Cargando fotos…</p>');
    const fotos = await fotosDe(destino);
    const cuerpo = capa.querySelector('.panel-mapa-cuerpo');
    if (!cuerpo) return;
    cuerpo.innerHTML = htmlGaleria(fotos, false, destino);
}

function abrirFichaPunto(p, esEdicion = false) {
    const editar = esEdicion;
    panelFichaEnEdicion = editar;
    const numero = Number(p.orden) > 0 ? String(p.orden) : '';
    
    const dis = editar ? '' : 'readonly';
    const disStyle = editar ? '' : 'style="background:#f8fafc; color:#64748b; cursor:default;"';

    // --- SELECTOR DE COLORES PREDETERMINADOS ---
    const coloresPunto = [
        { hex: '#1d4ed8', nombre: 'Azul' },
        { hex: '#dc2626', nombre: 'Rojo' },
        { hex: '#eab308', nombre: 'Amarillo' },
        { hex: '#16a34a', nombre: 'Verde' }
    ];
    const colorActual = (p.color || '#1d4ed8').toLowerCase();

    let htmlColores = '';
    coloresPunto.forEach(c => {
        const activo = colorActual === c.hex.toLowerCase();
        htmlColores += `
            <div onclick="if(${editar}) { 
                document.getElementById('ficha-color').value='${c.hex}'; 
                this.parentNode.querySelectorAll('.opcion-color').forEach(el => el.style.boxShadow='0 0 0 1px #cbd5e1'); 
                this.style.boxShadow='0 0 0 3px #0f172a'; 
            }" 
            style="width: 32px; height: 32px; border-radius: 50%; background-color: ${c.hex}; cursor: ${editar ? 'pointer' : 'default'}; box-shadow: ${activo ? '0 0 0 3px #0f172a' : '0 0 0 1px #cbd5e1'}; transition: all 0.2s;" 
            class="opcion-color" title="${c.nombre}"></div>`;
    });
    // -------------------------------------------------

    const cuerpo =
        '<div class="panel-campo"><label>Número del punto</label>' +
        '<input id="ficha-numero" type="number" min="0" step="1" value="' + escaparHtml(numero) + '" placeholder="Ej. 12" ' + dis + ' ' + disStyle + '></div>' +
        
        // SELECTOR VISUAL
        '<div class="panel-campo"><label>Color del punto</label>' +
        '<input type="hidden" id="ficha-color" value="' + (p.color || '#1d4ed8') + '">' +
        '<div style="display: flex; gap: 12px; padding: 4px 0; align-items: center;">' + htmlColores + '</div></div>' +

        '<div class="panel-campo"><label>Responsable</label>' +
        '<input id="ficha-responsable" type="text" value="' + escaparHtml(p.responsable || '') +
        '" placeholder="Quién responde por este punto" ' + dis + ' ' + disStyle + '></div>' +
        '<div class="panel-campo"><label>Equipo y máquinas necesarias</label>' +
        '<textarea id="ficha-equipos" rows="3" placeholder="Ej. retroexcavadora, volquete, cuadrilla de 4" ' + dis + ' ' + disStyle + '>' +
        escaparHtml(p.equipos || '') + '</textarea></div>' +
        '<div class="panel-campo"><label>Fotos de este punto</label>' +
        '<div id="ficha-fotos"><p class="panel-mapa-vacio">Cargando fotos…</p></div></div>';

    let titulo = 'Punto ' + (numero || 'sin número');
    if (p.nombre) titulo += ' · ' + p.nombre;
    if (p.responsable) titulo += ' — ' + p.responsable;

    let botones = '';
    if (editar) {
        botones = '<button type="button" class="panel-btn principal" id="ficha-guardar">Guardar</button>' +
                  '<button type="button" class="panel-btn" id="ficha-cerrar">Cerrar</button>';
    } else {
        botones = (puedeEditarPunto() ? '<button type="button" class="panel-btn principal" id="ficha-editar"><i class="fas fa-pen"></i> Editar</button>' : '') +
                  '<button type="button" class="panel-btn" id="ficha-cerrar">Cerrar</button>';
    }

    const capa = panelMapa(titulo, cuerpo, botones);

    capa.querySelector('#ficha-cerrar').addEventListener('click', () => cerrarPanelMapa(true));

    const btnEditar = capa.querySelector('#ficha-editar');
    if (btnEditar) {
        btnEditar.addEventListener('click', () => {
            cerrarPanelMapa(false);
            abrirFichaPunto(p, true);
        });
    }

    const btnGuardar = capa.querySelector('#ficha-guardar');
    if (btnGuardar) {
        btnGuardar.addEventListener('click', async () => {
            if (!puedeEditarPunto()) { avisar('No tienes permiso para editar este punto', 'warn'); return; }
            
            const num = parseInt(capa.querySelector('#ficha-numero').value, 10);
            const colorVal = capa.querySelector('#ficha-color').value;
            const responsable = capa.querySelector('#ficha-responsable').value.trim();
            const equipos = capa.querySelector('#ficha-equipos').value.trim();
            
            const { error } = await db.from('mapa_puntos').update({
                orden: isFinite(num) && num > 0 ? num : 0,
                responsable: responsable || null,
                equipos: equipos || null,
                color: colorVal
            }).eq('id', p.id);
            
            if (error) {
                avisar('No se pudo guardar: ' + error.message, 'warn');
                return;
            }
            
            p.orden = isFinite(num) && num > 0 ? num : 0;
            p.responsable = responsable || null;
            p.equipos = equipos || null;
            p.color = colorVal;

            window.puntoNuevoTemporal = null;

            avisar('Punto guardado', 'ok');
            cerrarPanelMapa(false);
            cargarVectores();
        });
    }

    Promise.all([fotosDe({ tipo: 'punto', id: p.id })]).then(([fotos]) => {
        const caja = capa.querySelector('#ficha-fotos');
        if (!caja) return;
        // CORRECCIÓN AQUÍ: Se pasa 'editar' como último parámetro en lugar de 'editar || puedeEditarPunto()'
        caja.innerHTML = htmlGaleria(fotos, editar, { tipo: 'punto', id: p.id }, editar);
    });
}

/* ---- Ficha de compuerta: lectura y edición ------------------------------- */
let compuertaContactosEdit = [];   /* copia de trabajo de los encargados */
let compuertaEnEdicion = null;     /* compuerta abierta en la ficha */

function filaContactoHtml(k, i) {
    return '<div class="ficha-contacto" data-idx="' + i + '">' +
        '<input class="fc-nombre" type="text" placeholder="Nombre y apellidos" ' +
            'value="' + escaparHtml(k.nombre || '') + '">' +
        '<input class="fc-cargo" type="text" placeholder="Cargo" ' +
            'value="' + escaparHtml(k.cargo || '') + '">' +
        '<input class="fc-telefono" type="tel" inputmode="numeric" placeholder="Celular (9 dígitos)" ' +
            'value="' + escaparHtml(k.telefono || '') + '">' +
        '<button type="button" class="ficha-contacto-x" title="Quitar encargado" ' +
            'aria-label="Quitar encargado">&times;</button>' +
        '</div>';
}

function pintarContactosEdit(capa) {
    const caja = capa.querySelector('#ficha-contactos');
    if (!caja) return;
    caja.innerHTML = compuertaContactosEdit.length
        ? compuertaContactosEdit.map(filaContactoHtml).join('')
        : '<p class="panel-mapa-vacio">Todavía no hay encargados.</p>';
}

/* Pasa lo que hay escrito en el formulario al arreglo de trabajo */
function leerContactosEdit(capa) {
    const filas = capa.querySelectorAll('.ficha-contacto');
    compuertaContactosEdit = Array.prototype.map.call(filas, (f, i) => ({
        id: (compuertaContactosEdit[i] && compuertaContactosEdit[i].id) || null,
        nombre: f.querySelector('.fc-nombre').value.trim(),
        cargo: f.querySelector('.fc-cargo').value.trim(),
        telefono: f.querySelector('.fc-telefono').value.trim()
    }));
}

/* Guarda el plan, la administración y los encargados en una sola operación.
   El estado (abierta/cerrada) ya no se edita a mano: lo pone el check. */
async function guardarFichaCompuerta(c, capa) {
    if (!puedeEditarCompuerta()) {
        avisar('No tienes permiso para editar compuertas.', 'warn');
        return;
    }

    const plan = capa.querySelector('#ficha-plan').value;
    const admin  = capa.querySelector('#ficha-admin').value;

    leerContactosEdit(capa);
    const conDatos = compuertaContactosEdit.filter(k => k.nombre || k.cargo || k.telefono);

    for (const k of conDatos) {
        if (!k.nombre) { avisar('Cada encargado necesita un nombre.', 'warn'); return; }
        k.telefono = telefonoMapa(k.telefono);
        if (k.telefono.length !== 9) {
            avisar('El celular de ' + k.nombre + ' debe tener 9 dígitos.', 'warn');
            return;
        }
    }

    const btn = capa.querySelector('#ficha-guardar');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';

    const u = usuarioPlan();
    const { error } = await db.from('compuertas').update({
        plan_rojo: plan,
        administracion: admin,
        actualizado_por: (u && (u.nombre || u.area)) || null,
        actualizado_en: new Date().toISOString()
    }).eq('id', c.id);

    if (error) {
        btn.disabled = false;
        btn.textContent = 'Guardar';
        avisar('No se pudo guardar la compuerta: ' + error.message, 'warn');
        return;
    }

    /* Encargados: se borran los que quitaste, se actualizan los que cambiaron
       y se insertan los nuevos. */
    const actuales = conDatos.filter(k => k.id).map(k => k.id);
    const originales = (c.contactos || []).map(k => k.id);
    const aBorrar = originales.filter(id => actuales.indexOf(id) === -1);

    let fallo = '';
    if (aBorrar.length) {
        const { error: e } = await db.from('compuertas_contactos').delete().in('id', aBorrar);
        if (e) fallo = e.message;
    }
    for (const k of conDatos) {
        if (fallo) break;
        if (k.id) {
            const { error: e } = await db.from('compuertas_contactos')
                .update({ nombre: k.nombre, cargo: k.cargo || null, telefono: k.telefono })
                .eq('id', k.id);
            if (e) fallo = e.message;
        } else {
            const { error: e } = await db.from('compuertas_contactos')
                .insert({ compuerta_id: c.id, nombre: k.nombre, cargo: k.cargo || null, telefono: k.telefono });
            if (e) fallo = e.message;
        }
    }

    btn.disabled = false;
    btn.textContent = 'Guardar';

    if (fallo) {
        avisar('Se guardó el plan, pero fallaron los encargados: ' + fallo, 'warn');
    } else {
        avisar('Compuerta guardada', 'ok');
    }
    cerrarPanelMapa(false);
    cargarCompuertasMapa();
}

async function abrirFichaCompuerta(c, esEdicion = false) {
    const editar = !!esEdicion;
    compuertaEnEdicion = c;

    const abierta = esCompuertaAbierta(c);
    const abre = (c.plan_rojo || 'cerrar') === 'abrir';   /* qué toca hacer en rojo */
    const chequeada = compuertaChequeada(c);
    const contactos = await contactosDeCompuerta(c.id);
    c.contactos = contactos;
    compuertaContactosEdit = contactos.map(k => Object.assign({}, k));

    let cuerpo;
    let botones;

    if (editar) {
        cuerpo =
            '<div class="panel-campo">' +
                '<label>Al declararse ROJO *</label>' +
                '<select id="ficha-plan">' +
                    '<option value="abrir"' + (abre ? ' selected' : '') + '>Se abre</option>' +
                    '<option value="cerrar"' + (abre ? '' : ' selected') + '>Se cierra</option>' +
                '</select>' +
                '<p class="panel-mapa-nota" style="margin:6px 0 0">Es la lista que ve el personal de campo.</p>' +
            '</div>' +
            '<div class="panel-campo">' +
                '<label>Administración *</label>' +
                '<select id="ficha-admin">' + opcionesAdminCompuerta(c.administracion) + '</select>' +
            '</div>' +
            '<div class="panel-campo">' +
                '<label>Encargados</label>' +
                '<div id="ficha-contactos"></div>' +
                '<button type="button" class="panel-subir" id="ficha-add-contacto" style="width:100%">' +
                    '<i class="fas fa-user-plus"></i> Añadir encargado</button>' +
            '</div>' +
            '<div class="panel-campo">' +
                '<label>Fotos</label>' +
                '<div id="ficha-fotos"><p class="panel-mapa-vacio">Cargando fotos…</p></div>' +
            '</div>' +
            (puedeEditarMapa()
                ? '<button type="button" class="ficha-quitar-mapa" id="ficha-quitar-mapa">' +
                    '<i class="fas fa-trash"></i> Quitar del mapa (solo coordenadas)</button>'
                : '');
        botones =
            '<button type="button" class="panel-btn" id="ficha-cancelar">Cancelar</button>' +
            '<button type="button" class="panel-btn principal" id="ficha-guardar">' +
                '<i class="fas fa-floppy-disk"></i> Guardar</button>';
    } else {
        const lista = contactos.length
            ? '<ul class="ficha-lista">' + contactos.map(k =>
                '<li><b>' + escaparHtml(k.nombre) + '</b>' +
                (k.cargo ? ' · ' + escaparHtml(k.cargo) : '') +
                (k.telefono ? '<br><a href="tel:' + escaparHtml(k.telefono) + '">' +
                    escaparHtml(k.telefono) + '</a>' : '') +
                '</li>').join('') + '</ul>'
            : '<p class="panel-mapa-vacio">Sin encargados. Entra en Editar para agregarlos.</p>';

        cuerpo =
            '<p class="panel-mapa-nota">Al declararse ROJO: <b>' + (abre ? 'SE ABRE' : 'SE CIERRA') + '</b><br>' +
                'Ahora: ' + (abierta ? 'abierta' : 'cerrada') + ' · ' +
                escaparHtml(c.administracion || 'sin administración') + '</p>' +
            '<p class="panel-mapa-nota" style="font-weight:700;color:' + (chequeada ? '#15803d' : '#b45309') + '">' +
                (chequeada
                    ? '&#10003; Cumplido' + (c.check_por ? ' · ' + escaparHtml(c.check_por) : '')
                    : 'Sin confirmar') +
            '</p>' +
            '<div class="panel-campo"><label>Encargados</label>' + lista + '</div>' +
            '<div class="panel-campo"><label>Fotos</label>' +
                '<div id="ficha-fotos"><p class="panel-mapa-vacio">Cargando fotos…</p></div></div>';
        botones =
            (puedeChequearCompuerta()
                ? '<button type="button" class="panel-btn' + (chequeada ? '' : ' principal') + '" id="ficha-check">' +
                    (chequeada
                        ? '<i class="fas fa-xmark"></i> Quitar check'
                        : '<i class="fas fa-check"></i> Cumplido') + '</button>'
                : '') +
            (puedeEditarCompuerta()
                ? '<button type="button" class="panel-btn" id="ficha-editar">' +
                    '<i class="fas fa-pen"></i> Editar</button>'
                : '') +
            '<button type="button" class="panel-btn" id="ficha-cerrar">Cerrar</button>';
    }

    const capa = panelMapa(c.nombre || 'Compuerta', cuerpo, botones);
    panelFichaEnEdicion = editar;

    if (editar) {
        pintarContactosEdit(capa);

        capa.querySelector('#ficha-cancelar').addEventListener('click', () => cerrarPanelMapa(false));
        capa.querySelector('#ficha-guardar').addEventListener('click', () => guardarFichaCompuerta(c, capa));

        capa.querySelector('#ficha-add-contacto').addEventListener('click', () => {
            leerContactosEdit(capa);
            compuertaContactosEdit.push({ id: null, nombre: '', cargo: '', telefono: '' });
            pintarContactosEdit(capa);
            const filas = capa.querySelectorAll('.ficha-contacto');
            const ultima = filas[filas.length - 1];
            if (ultima) ultima.querySelector('.fc-nombre').focus();
        });

        capa.addEventListener('click', (ev) => {
            const x = ev.target && ev.target.closest ? ev.target.closest('.ficha-contacto-x') : null;
            if (!x) return;
            const fila = x.closest('.ficha-contacto');
            leerContactosEdit(capa);
            compuertaContactosEdit.splice(Number(fila.dataset.idx), 1);
            pintarContactosEdit(capa);
        });

        const quitarMapa = capa.querySelector('#ficha-quitar-mapa');
        if (quitarMapa) quitarMapa.addEventListener('click', () => quitarCompuertaDelMapa(c));
    } else {
        capa.querySelector('#ficha-cerrar').addEventListener('click', () => cerrarPanelMapa(false));

        const btnCheck = capa.querySelector('#ficha-check');
        if (btnCheck) btnCheck.addEventListener('click', () => marcarCheckCompuerta(c, !chequeada));

        const btnEditar = capa.querySelector('#ficha-editar');
        if (btnEditar) {
            btnEditar.addEventListener('click', () => {
                cerrarPanelMapa(false);
                abrirFichaCompuerta(c, true);
            });
        }
    }

    const fotos = await fotosDe({ tipo: 'compuerta', id: c.id });
    const caja = capa.querySelector('#ficha-fotos');
    if (caja) caja.innerHTML = htmlGaleria(fotos, editar, { tipo: 'compuerta', id: c.id }, editar);
}

/* Subir y borrar fotos (una sola ruta para puntos y compuertas) */
document.addEventListener('change', async (ev) => {
    const input = ev.target;
    if (!input || !input.matches || !input.matches('input[data-destino]')) return;
    camaraPendienteMapa = false;
    const archivo = input.files && input.files[0];
    if (!archivo) return;
    const [tipo, id] = String(input.dataset.destino).split(':');
    const destino = { tipo: tipo, id: tipo === 'punto' ? id : Number(id) };
    input.value = '';
    await subirFotoArchivo(archivo, destino);
});

/* La app devuelve la foto tomada con la camara nativa (o el motivo). */
window.__fotoCamara = function (payload) {
    camaraPendienteMapa = false;
    if (!payload || payload === 'cancelado') return;
    if (payload === 'permiso') {
        if (confirm('Falta el permiso de cámara.\n\n¿Abrir los ajustes de la app para activarlo?')) {
            try { window.AndroidUbicacion.abrirAjustes(); } catch (e) {}
        }
        return;
    }
    if (payload === 'sincamara') { avisar('Este teléfono no tiene app de cámara', 'warn'); return; }
    if (payload.indexOf('data:') !== 0) { avisar('No se pudo leer la foto', 'warn'); return; }
    const destino = destinoCamaraMapa;
    destinoCamaraMapa = null;
    if (!destino || !destino.tipo) { avisar('Se perdió el destino de la foto', 'warn'); return; }
    try {
        const binario = atob(payload.split(',')[1]);
        const bytes = new Uint8Array(binario.length);
        for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
        const archivo = new File([bytes], 'camara_' + Date.now() + '.jpg', { type: 'image/jpeg' });
        subirFotoArchivo(archivo, destino);
    } catch (e) {
        console.error('camara', e);
        avisar('No se pudo preparar la foto', 'warn');
    }
};

async function subirFotoArchivo(archivo, destino) {
    if (!archivo || !archivo.type.startsWith('image/')) {
        avisar('Solo se permiten imágenes', 'warn');
        return;
    }
    avisar('Subiendo foto…', 'info');
    try {
        const comprimida = await comprimirArchivo(archivo);
        const path = 'mapa/' + destino.tipo + '/' + destino.id + '/' + Date.now() + '.jpg';
        const { error: errSubida } = await db.storage.from(BUCKET_FOTOS)
            .upload(path, comprimida, { cacheControl: '31536000', upsert: false });
        if (errSubida) throw errSubida;

        const fila = { nombre: archivo.name, storage_path: path, subido_por: nombreDeQuien() };
        if (destino.tipo === 'punto') fila.punto_id = destino.id; else fila.compuerta_id = destino.id;
        const { error: errInsert } = await db.from('mapa_fotos').insert(fila);
        if (errInsert) {
            await db.storage.from(BUCKET_FOTOS).remove([path]);
            throw errInsert;
        }
        avisar('Foto guardada', 'ok');
        await refrescarFotosDe(destino);
    } catch (e) {
        console.error(e);
        avisar('No se pudo subir la foto: ' + (e.message || e), 'warn');
    }
}

function nombreDeQuien() {
    const u = usuarioPlan();
    if (u && u.area) return u.area;
    const c = sesionConductor();
    if (c && c.nombre) return c.nombre;
    return null;
}

async function refrescarFotosDe(destino) {
    const caja = document.querySelector('#panel-mapa #ficha-fotos');
    if (!caja) return;
    const fotos = await fotosDe(destino);
    // Usa la variable local para saber si estamos editando
    const subir = panelFichaEnEdicion
        || (destino && destino.tipo === 'punto' && puedeEditarPunto());
    caja.innerHTML = htmlGaleria(fotos, panelFichaEnEdicion, destino, subir);
}

document.addEventListener('click', async (ev) => {
    const boton = ev.target && ev.target.closest ? ev.target.closest('.panel-foto-x') : null;
    if (!boton) return;
    ev.preventDefault();
    // Quitamos la validación de editorActivo, porque el botón solo existe si estamos en la ficha en modo edición
    if (!confirm('¿Quitar esta foto?')) return;
    
    // ... el resto del código de borrado se queda igual ...
    const id = boton.dataset.id;
    const path = boton.dataset.path;
    try {
        const { data } = await db.from('mapa_fotos').select('*').eq('id', id).maybeSingle();
        await db.from('mapa_fotos').delete().eq('id', id);
        if (path) await db.storage.from(BUCKET_FOTOS).remove([path]);
        const destino = data && data.compuerta_id
            ? { tipo: 'compuerta', id: data.compuerta_id }
            : { tipo: 'punto', id: data && data.punto_id };
        await refrescarFotosDe(destino);
    } catch (e) {
        console.warn('borrar foto', e);
        avisar('No se pudo quitar la foto', 'warn');
    }
});

/* Reduce la foto antes de subirla (mismo criterio que las fotos de medidas) */
function comprimirArchivo(archivo, maxLado, calidad) {
    maxLado = maxLado || 1280;
    calidad = calidad || 0.72;
    return new Promise((resolve) => {
        const url = URL.createObjectURL(archivo);
        const img = new Image();
        img.onload = () => {
            let { width: w, height: h } = img;
            const escala = Math.min(1, maxLado / Math.max(w, h));
            w = Math.round(w * escala);
            h = Math.round(h * escala);
            const lienzo = document.createElement('canvas');
            lienzo.width = w; lienzo.height = h;
            lienzo.getContext('2d').drawImage(img, 0, 0, w, h);
            URL.revokeObjectURL(url);
            lienzo.toBlob((blob) => resolve(blob || archivo), 'image/jpeg', calidad);
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(archivo); };
        img.src = url;
    });
}
function volverAlOrigen(e) {
    if (e) e.preventDefault();

    // Si venimos de la página principal, volvemos ahí
    const origen = sessionStorage.getItem('plan_estado_mapa') ? 'index.html' : null;
    
    if (origen) {
        window.location.href = origen;
        return;
    }

    // Si no hay memoria, usamos la página de donde vino
    if (document.referrer && document.referrer.includes(window.location.host)) {
        window.location.href = document.referrer;
        return;
    }

    // Si todo falla, volvemos al inicio
    window.location.href = 'index.html';
}
(async () => {
    const u = JSON.parse(localStorage.getItem('pc_user') || 'null');

    // Quien solo tiene compuertas no dibuja el mapa: su pantalla es el
    // panel de compuertas (lo abre mapa.html).
    if (u && permisosMapa(u).compuertas && !permisosMapa(u).mapa) {
        console.log('Permiso solo compuertas. Omitiendo carga del mapa.');
        return;
    }

    await cargarSesionConductor();
    iniciarMapa();
})();
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        // Si hay una ventana de detalles abierta, la cerramos (y cancelamos creación)
        const panel = document.getElementById('panel-mapa');
        if (panel) {
            cerrarPanelMapa(true);
            return; 
        }
        // Si no hay ventanas, cerramos el editor del mapa
        if (editorActivo) {
            alternarEditor(); 
        }
    }
});
