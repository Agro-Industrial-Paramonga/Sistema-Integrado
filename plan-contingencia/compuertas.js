/* ============================================================
   COMPUERTAS: panel de administraciones, estados y responsables
   Solo visible para Seguridad Industrial.
   Todo sale de la base: compuertas, compuertas_contactos y
   compuertas_personas (directorio de cada administración).
   ============================================================ */

const PC_ADMINISTRACIONES = [
    { id: 'Administracion 1', titulo: 'Administración 1', subtitulo: 'Huayto · Upacá' },
    { id: 'Administracion 2', titulo: 'Administración 2', subtitulo: 'Lateral Molle y ramales' },
    { id: 'Administracion 3', titulo: 'Administración 3', subtitulo: 'Cerro Blanco · Lampay · Paramonga' },
    // AGREGA ESTA LÍNEA:
    { id: 'Ingenieria Agricola', titulo: 'Ingeniería Agrícola', subtitulo: 'Sectores y canales de ingeniería' } 
];

const PC_MENSAJE_TABLA = 'Falta la tabla de responsables en la base. Ejecuta el SQL (sql/compuertas_responsables.sql) y vuelve a intentar.';
const PC_MENSAJE_PERSONAS = 'Falta el directorio de personas en la base. Ejecuta el SQL (sql/compuertas_personas.sql) y vuelve a intentar.';

let pcAdminActual = 'Administracion 3';
let pcCompuertas = [];
let pcContactos = {};        /* id de compuerta -> lista de responsables */
let pcTablaContactos = true; /* false si aún no existe compuertas_contactos */
let pcPersonas = {};         /* administracion -> lista del directorio */
let pcTablaPersonas = true;  /* false si aún no existe compuertas_personas */
let pcAsignando = false;     /* true mientras se elige gente del directorio */
let pcMensajeAsignar = '';   /* aviso que se muestra al volver al selector */
let pcCargando = false;

/* ESC: el panel queda abajo, el detalle/directorio encima y los
   formularios del pie en el último nivel. Cada uno apila su «volver». */
let pcEscPanel = null;
let pcEscDetalle = null;
let pcEscPie = null;
let pcEscConfirmar = null;

function pcEscApilarPanel() {
    if (!window.ESC || pcEscPanel) return;
    pcEscPanel = ESC.apilar(pcCerrar);
}

function pcEscApilarDetalle() {
    if (!window.ESC || pcEscDetalle) return;
    pcEscDetalle = ESC.apilar(pcCerrarDetalle);
}

function pcEscPonerPie(fn) {
    if (!window.ESC) return;
    pcEscQuitarPie();
    pcEscPie = ESC.apilar(fn);
}

function pcEscQuitarPie() {
    if (!pcEscPie) return;
    pcEscPie();
    pcEscPie = null;
}

/* ------------------------------------------------------------
   Utilidades
   ------------------------------------------------------------ */
function pcEscape(t) {
    return String(t == null ? '' : t)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function pcNormalizar(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

/* ¿El error es porque la tabla todavía no se creó en Supabase? */
function pcFaltaTabla(error) {
    if (!error) return false;
    if (error.code === '42P01' || error.code === 'PGRST205') return true;
    const texto = String(error.message || error.details || error.hint || '');
    return /does not exist|no existe|could not find the table/i.test(texto);
}

/* Deja el celular en 9 dígitos (acepta +51, espacios y guiones) */
function pcTelefono(valor) {
    let d = String(valor || '').replace(/\D/g, '');
    if (d.length === 11 && d.indexOf('51') === 0) d = d.slice(2);
    if (d.length === 12 && d.indexOf('051') === 0) d = d.slice(3);
    return d;
}

function pcFecha(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/* ------------------------------------------------------------
   Permisos: solo Seguridad Industrial
   ------------------------------------------------------------ */
function pcPuedeVer() {
    try {
        const u = JSON.parse(localStorage.getItem('pc_user') || 'null');
        if (!u) return false;

        // Permiso por persona (panel «Personas»); el rol ya no decide.
        if (u.puede_compuertas === true || u.puede_mapa === true) return true;

        // Damos acceso total al Gerente General y a Melgar Belmont
        if (u.rol === 'gerente_general' || String(u.nombre || '').toLowerCase().includes('melgar')) return true;

        const texto = pcNormalizar(String(u.seccion || '') + ' ' + String(u.area || '') + ' ' + String(u.nombre || ''));
        const esSeguridad = texto.includes('seguridad industrial') || texto.includes('chunga');
        
        // Permitir a cualquiera de Gerencia de Campo
        const esCampo = String(u.gerencia_key || '').trim().toUpperCase() === 'GERENCIA DE CAMPO';
        
        return esSeguridad || esCampo;
    } catch (e) { return false; }
}

/* Ver el panel NO es lo mismo que editarlo.

   Quien solo ve compuertas tiene delante una hoja: qué se abre y qué se
   cierra al declararse ROJO. Nada de contactos, ni fotos, ni estado actual.

   Editar (añadir, borrar, encargados, ubicación, plan y el check) lo decide
   el panel «Personas» con la casilla «Edita compuertas», no el rol. El rol
   solo se usa mientras la sesión venga de una versión anterior sin ese dato. */
function pcPuedeEditar() {
    try {
        const u = JSON.parse(localStorage.getItem('pc_user') || 'null');
        if (!u) return false;

        if (typeof u.puede_editar_compuertas === 'boolean') return u.puede_editar_compuertas;

        /* Sesión vieja: mismo criterio de antes, para no quitarle la edición
           a los jefes que no han vuelto a entrar. */
        if (u.rol === 'gerente_general' || String(u.nombre || '').toLowerCase().includes('melgar')) return true;
        const texto = pcNormalizar(String(u.seccion || '') + ' ' + String(u.area || '') + ' ' + String(u.nombre || ''));
        if (texto.includes('seguridad industrial') || texto.includes('chunga')) return true;
        if (String(u.rol || '').trim().toLowerCase() === 'area') return false;
        return String(u.gerencia_key || '').trim().toUpperCase() === 'GERENCIA DE CAMPO';
    } catch (e) { return false; }
}

/* Nombre viejo, misma cosa: se conserva para no tocar cada llamada. */
function pcPuedeAdministrar() {
    return pcPuedeEditar();
}

function pcUsuario() {
    try {
        const u = JSON.parse(localStorage.getItem('pc_user') || 'null');
        return u ? (u.nombre || u.area || 'Seguridad Industrial') : 'Seguridad Industrial';
    } catch (e) { return 'Seguridad Industrial'; }
}

/* ------------------------------------------------------------
   Datos
   ------------------------------------------------------------ */
async function pcCargar() {
    /* Los responsables y el directorio solo se piden si la persona puede
       editarlos: quien únicamente ve la lista no tiene por qué recibirlos. */
    const puedeEditar = pcPuedeEditar();
    const [resGates, resCont, resPers] = await Promise.all([
        db.from('compuertas')
            // CORRECCIÓN AQUÍ: Agregamos lat, lon al select
            .select('id, administracion, nombre, estado, plan_rojo, check_evento, check_por, check_en, actualizado_por, actualizado_en, lat, lon')
            .order('nombre'),
        puedeEditar
            ? db.from('compuertas_contactos')
                .select('id, compuerta_id, nombre, cargo, telefono')
                .order('id')
            : Promise.resolve({ data: [], error: null }),
        puedeEditar
            ? db.from('compuertas_personas')
                .select('id, administracion, nombre, cargo, telefono')
                .eq('activo', true)
                .order('nombre')
            : Promise.resolve({ data: [], error: null })
    ]);

    if (resGates.error) {
        console.warn('compuertas', resGates.error);
        return 'No se pudieron leer las compuertas: ' + resGates.error.message;
    }

    pcCompuertas = resGates.data || [];

    if (resCont.error) {
        /* La tabla aún no existe: se avisa en el detalle */
        pcTablaContactos = false;
        pcContactos = {};
    } else {
        pcTablaContactos = true;
        const mapa = {};
        (resCont.data || []).forEach(fila => {
            const k = fila.compuerta_id;
            if (!mapa[k]) mapa[k] = [];
            mapa[k].push(fila);
        });
        pcContactos = mapa;
    }

    if (resPers.error) {
        /* El directorio aún no existe: queda el alta manual */
        pcTablaPersonas = false;
        pcPersonas = {};
    } else {
        pcTablaPersonas = true;
        const porAdmin = {};
        (resPers.data || []).forEach(fila => {
            const k = fila.administracion;
            if (!porAdmin[k]) porAdmin[k] = [];
            porAdmin[k].push(fila);
        });
        pcPersonas = porAdmin;
    }
    return null;
}

/* Personas del directorio que pertenecen a una administración */
function pcPersonasDe(administracion) {
    return (pcPersonas[administracion] || []).slice().sort((a, b) =>
        String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
}

/* Responsables de una compuerta: siempre los que están en la base */
function pcContactosDe(c) {
    return (pcContactos[c.id] || []).map(p => ({
        id: p.id, nombre: p.nombre, cargo: p.cargo, telefono: p.telefono
    }));
}

/* ------------------------------------------------------------
   Panel principal
   ------------------------------------------------------------ */
function pcAbrir() {
    const panel = document.getElementById('pc-panel');
    if (!panel) return;
    panel.style.display = 'flex';
    pcBloquearFondo(true);
    pcEscApilarPanel();
    pcPintar();
}

async function pcCerrar() {
    const panel = document.getElementById('pc-panel');
    if (panel) panel.style.display = 'none';
    if (pcEscPanel) { pcEscPanel(); pcEscPanel = null; }
    pcCerrarDetalle();
    pcBloquearFondo(false);

    // Quien solo tiene compuertas sale al login al cerrar: su única pantalla
    // son las compuertas. Jefes y supervisores cierran el panel y siguen en el
    // mapa, con su sesión intacta.
    // Hay que cerrar también la sesión en la base: si solo borramos la copia
    // local, index.html la recupera por equipo y devuelve al panel (rebote).
    const u = JSON.parse(localStorage.getItem('pc_user') || 'null');
    const soloCompuertas = !!u && (
        typeof u.puede_mapa === 'boolean'
            ? (u.puede_compuertas === true && u.puede_mapa !== true && u.puede_medidas !== true)
            : (String(u.gerencia_key || '').trim().toUpperCase() === 'GERENCIA DE CAMPO'
               && String(u.rol || '').trim().toLowerCase() === 'area')
    );
    if (soloCompuertas) {
        try {
            const clave = localStorage.getItem('pc_sesion_clave') || null;
            const disp = localStorage.getItem('pc_dispositivo') || null;
            await db.rpc('cerrar_sesion_panel', { p_clave: clave, p_dispositivo: disp });
        } catch (e) { console.warn('cerrar sesion panel', e); }
        localStorage.removeItem('pc_user');
        try { localStorage.removeItem('pc_sesion_clave'); } catch (e) {}
        window.location.href = 'index.html';
    }
}

/* Evita que la pagina se arrastre de lado mientras el panel esta abierto */
function pcBloquearFondo(bloquear) {
    const html = document.documentElement;
    if (bloquear) {
        if (html.dataset.pcOverflow === undefined) html.dataset.pcOverflow = html.style.overflow || '';
        html.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
    } else {
        html.style.overflow = html.dataset.pcOverflow || '';
        delete html.dataset.pcOverflow;
        document.body.style.overflow = '';
    }
}

async function pcPintar() {
    const grid = document.getElementById('pc-grid');
    if (!grid) return;
    if (pcCargando) return;
    pcCargando = true;

    const admin = PC_ADMINISTRACIONES.find(a => a.id === pcAdminActual) || PC_ADMINISTRACIONES[0];
    const titulo = document.getElementById('pc-admin');
    const sub = document.getElementById('pc-sub');
    if (titulo) titulo.textContent = admin.titulo;
    if (sub) sub.textContent = admin.subtitulo + ' · al declararse ROJO';

    document.querySelectorAll('.pc-tab').forEach(b => {
        b.classList.toggle('activo', b.dataset.admin === pcAdminActual);
    });

    grid.innerHTML = '<div class="pc-vacio">Cargando compuertas…</div>';
    const error = await pcCargar();
    pcCargando = false;

    if (error) {
        grid.innerHTML = '<div class="pc-aviso error">' + pcEscape(error) + '</div>';
        return;
    }

    const lista = pcCompuertas.filter(c => c.administracion === pcAdminActual);
    grid.innerHTML = '';

    if (!lista.length) {
        grid.innerHTML = '<div class="pc-vacio">Sin compuertas registradas para esta administración.' +
            (pcPuedeEditar() ? '<br>Añade una con el botón de arriba.' : '') + '</div>';
        return;
    }

    const puedeEditar = pcPuedeEditar();

    lista.forEach(c => {
        /* La tarjeta muestra el PLAN, no el estado: qué se hace al
           declararse ROJO. Es la hoja que pide el gerente. */
        const abre = (c.plan_rojo || 'cerrar') === 'abrir';
        const cuantos = pcContactosDe(c).length;

        const card = document.createElement('div');
        card.className = 'pc-card ' + (abre ? 'abierta' : 'cerrada') + (puedeEditar ? '' : ' solo-lectura');
        if (puedeEditar) {
            card.setAttribute('role', 'button');
            card.tabIndex = 0;
        }
        card.innerHTML =
            (puedeEditar
                ? '<button type="button" class="pc-chip plan ' + (abre ? 'abierta' : 'cerrada') + '" ' +
                  'title="Cambiar qué se hace al declararse rojo">' + (abre ? 'ABRIR' : 'CERRAR') + '</button>'
                : '<span class="pc-chip plan ' + (abre ? 'abierta' : 'cerrada') + '">' +
                  (abre ? 'ABRIR' : 'CERRAR') + '</span>') +
            (puedeEditar ? '<button type="button" class="pc-borrar" title="Eliminar compuerta" ' +
                'aria-label="Eliminar compuerta"><i class="fas fa-xmark"></i></button>' : '') +
            '<div class="pc-gate">' +
            '<img src="assets/compuertas/gate-' + (abre ? 'green' : 'red') + '.gif" alt="" loading="lazy">' +
            '</div>' +
            '<div class="pc-nombre">' + pcEscape(c.nombre) + '</div>' +
            (puedeEditar ? '<div class="pc-hint">' + cuantos + ' responsable' + (cuantos === 1 ? '' : 's') + '</div>' : '');

        /* Arriba a la izquierda: qué se hace en rojo. Un toque lo cambia (con aviso previo) */
        const chip = card.querySelector('.pc-chip');
        if (puedeEditar) {
            chip.addEventListener('click', (ev) => {
                ev.stopPropagation();
                pcPedirCambioPlan(c);
            });
        }

        /* Arriba a la derecha: eliminar la compuerta (con aviso previo) */
        const borrar = card.querySelector('.pc-borrar');
        if (borrar) {
            borrar.addEventListener('click', (ev) => {
                ev.stopPropagation();
                pcPedirEliminarCompuerta(c, cuantos);
            });
        }

        /* Solo quien edita entra al detalle (responsables, fotos, ubicación).
           El que solo ve compuertas no abre nada. */
        if (puedeEditar) {
            card.addEventListener('click', () => pcDetalle(c));
            card.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pcDetalle(c); }
            });
        }

        grid.appendChild(card);
    });
}

/* ------------------------------------------------------------
   Detalle de una compuerta
   ------------------------------------------------------------ */
function pcAviso(caja, texto, esError) {
    const aviso = caja.querySelector('#pc-aviso');
    if (!aviso) return;
    aviso.textContent = texto || '';
    aviso.className = 'pc-aviso' + (esError ? ' error' : '');
    aviso.style.display = texto ? 'block' : 'none';
}

function pcDetalle(c) {
    const caja = document.getElementById('pc-detalle');
    if (!caja) return;

    const abre = (c.plan_rojo || 'cerrar') === 'abrir';
    const contactos = pcContactosDe(c);

    let html = '<div class="pc-detalle-caja">';

    html += '<div class="pc-detalle-head">' +
        '<img src="assets/compuertas/gate-' + (abre ? 'green' : 'red') + '.gif" alt="">' +
        '<div><h3>' + pcEscape(c.nombre) + '</h3>' +
        '<span class="pc-estado ' + (abre ? 'ok' : 'no') + '">EN ROJO: ' + (abre ? 'SE ABRE' : 'SE CIERRA') + '</span></div>' +
        '</div>';

    if (c.actualizado_por) {
        html += '<p class="pc-nota">Último cambio: ' + pcEscape(c.actualizado_por) +
            (c.actualizado_en ? ' · ' + pcEscape(pcFecha(c.actualizado_en)) : '') + '</p>';
    }

    // NUEVO: Aviso de si está en el mapa o no
    if (c.lat && c.lon) {
        html += '<p class="pc-nota" style="color:#0ea5e9;font-weight:700;"><i class="fas fa-map-marker-alt"></i> Ubicada en el mapa</p>';
    } else {
        html += '<p class="pc-nota" style="color:#b45309;font-weight:700;"><i class="fas fa-eye-slash"></i> Solo visualización (sin coordenadas)</p>';
    }

    html += '<div id="pc-aviso" class="pc-aviso" style="display:none"></div>';

    if (pcPuedeVer() && !pcTablaContactos) {
        html += '<div class="pc-banner">' + pcEscape(PC_MENSAJE_TABLA) + '</div>';
    }

    html += '<div class="pc-lista" id="pc-lista">';
    if (!contactos.length) {
        html += '<p class="pc-vacio">Sin responsables registrados.</p>';
    }
    contactos.forEach(p => {
        html += '<div class="pc-persona">';
        html += '<a class="pc-p-link" href="tel:+51' + pcEscape(p.telefono) + '">' +
            '<span class="pc-p-nombre">' + pcEscape(p.nombre) + '</span>' +
            '<span class="pc-p-cargo">' + pcEscape(p.cargo || '') + '</span>' +
            '<span class="pc-p-tel"><i class="fas fa-phone"></i> ' + pcEscape(p.telefono) + '</span>' +
            '</a>';
        if (pcPuedeAdministrar()) {
            html += '<button type="button" class="pc-p-del" data-quitar="' + p.id + '" aria-label="Quitar responsable">' +
                '<i class="fas fa-trash"></i></button>';
        }
        html += '</div>';
    });
    html += '</div>';

    html += '<div class="pc-pie" id="pc-pie"></div>';
    html += '</div>';

    caja.innerHTML = html;
    caja.style.display = 'flex';
    pcEscApilarDetalle();

    caja.querySelectorAll('[data-quitar]').forEach(b => {
        b.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            pcQuitarResponsable(c, Number(b.dataset.quitar), caja);
        });
    });

    pcPintarPie(c, caja);
}

/* Pie fijo del detalle: los botones quedan siempre a la vista */
function pcPintarPie(c, caja) {
    const pie = caja.querySelector('#pc-pie');
    if (!pie) return;
    pcEscQuitarPie();

    let h = '';
    const tieneUbicacion = c.lat && c.lon;

    if (pcPuedeAdministrar()) {
        if (tieneUbicacion) {
            // Si ya está en el mapa, mostramos Editar y Quitar
            h += '<div style="display:flex; gap:8px; margin-bottom:8px;">' +
                 '<button type="button" class="pc-btn-add" id="pc-ubicar-mapa" style="flex:1; border-color:#bae6fd;background:#f0f9ff;color:#0284c7;margin:0;">' +
                 '<i class="fas fa-map-marker-alt"></i> Editar ubicación</button>' +
                 '<button type="button" class="pc-btn-add" id="pc-eliminar-mapa" style="flex:1; border-color:#fecaca;background:#fef2f2;color:#b91c1c;margin:0;">' +
                 '<i class="fas fa-trash"></i> Quitar del mapa</button>' +
                 '</div>';
        } else {
            // Si no está en el mapa, solo mostramos Ubicar
            h += '<button type="button" class="pc-btn-add" id="pc-ubicar-mapa" style="border-color:#bae6fd;background:#f0f9ff;color:#0284c7;margin-bottom:8px;">' +
                 '<i class="fas fa-map-marker-alt"></i> Ubicar en el mapa</button>';
        }
    }

    if (pcPuedeAdministrar() && pcTablaContactos) {
        h += '<button type="button" class="pc-btn-add" id="pc-add-persona">' +
            '<i class="fas fa-user-plus"></i> Añadir responsable</button>';
    }

    h += '<button type="button" class="pc-volver" id="pc-volver">Volver</button>';

    pie.innerHTML = h;

    const volver = pie.querySelector('#pc-volver');
    if (volver) volver.addEventListener('click', pcCerrarDetalle);

    // Evento para editar o poner coordenadas
    const ubicar = pie.querySelector('#pc-ubicar-mapa');
    if (ubicar) ubicar.addEventListener('click', () => pcFormUbicacion(c, caja));

    // Evento para quitar del mapa directamente
    const eliminar = pie.querySelector('#pc-eliminar-mapa');
    if (eliminar) {
        eliminar.addEventListener('click', async () => {
            if (!confirm('¿Quitar la compuerta "' + c.nombre + '" del mapa? Las coordenadas se borrarán y solo quedará en el panel.')) return;
            
            pcCargando = true;
            const { error } = await db.from('compuertas').update({ lat: null, lon: null }).eq('id', c.id);
            pcCargando = false;
            
            if (error) {
                pcAviso(caja, 'No se pudo quitar del mapa: ' + error.message, true);
                return;
            }

            await pcRefrescarDetalle(c.id);
            if (typeof cargarCompuertasMapa === 'function') cargarCompuertasMapa();
        });
    }

    const add = pie.querySelector('#pc-add-persona');
    if (add) add.addEventListener('click', () => pcFormularioResponsable(c, caja));
}
function pcFormUbicacion(c, caja) {
    const pie = caja.querySelector('#pc-pie');
    if (!pie) return;

    // Tomamos los valores actuales para que no salga vacío
    const valLat = c.lat ? c.lat : '';
    const valLon = c.lon ? c.lon : '';

    pie.innerHTML = '<form class="pc-form" id="pc-form-ubicacion">' +
        '<p class="pc-form-titulo" style="font-size:.9rem;margin-bottom:8px;">Ubicación Geográfica</p>' +
        '<input name="lat" type="number" step="any" placeholder="Latitud (ej. -10.67140)" value="' + valLat + '" required>' +
        '<input name="lon" type="number" step="any" placeholder="Longitud (ej. -77.75900)" value="' + valLon + '" required>' +
        '<div class="pc-form-acciones" style="margin-top:10px;">' +
        '<button type="submit" class="pc-btn ok">Guardar</button>' +
        '<button type="button" class="pc-btn" id="pc-cancelar-ubicacion">Cancelar</button>' +
        '</div></form>';

    const form = pie.querySelector('#pc-form-ubicacion');
    
    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const datos = new FormData(form);
        const lat = parseFloat(datos.get('lat'));
        const lon = parseFloat(datos.get('lon'));
        
        if (isNaN(lat) || isNaN(lon)) { pcAviso(caja, 'Coordenadas no válidas', true); return; }
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            pcAviso(caja, 'Eso parece UTM (metros). Escribe grados decimales: ' +
                'latitud entre -90 y 90, longitud entre -180 y 180.', true);
            return;
        }

        pcCargando = true;
        const { error } = await db.from('compuertas').update({ lat: lat, lon: lon }).eq('id', c.id);
        pcCargando = false;

        if (error) {
            pcAviso(caja, 'No se pudo guardar: ' + error.message, true);
            return;
        }

        await pcRefrescarDetalle(c.id);
        if (typeof cargarCompuertasMapa === 'function') cargarCompuertasMapa();
    });

    pie.querySelector('#pc-cancelar-ubicacion').addEventListener('click', () => pcPintarPie(c, caja));
    pcEscPonerPie(() => pcPintarPie(c, caja));
}

/* El pie del detalle abre el directorio de la administración.
   Un toque en una persona la vuelve responsable de esta compuerta,
   sin volver a escribir nombre ni celular. */
function pcFormularioResponsable(c, caja) {
    const pie = caja.querySelector('#pc-pie');
    if (!pie) return;
    pcAsignando = true;

    const admin = PC_ADMINISTRACIONES.find(a => a.id === c.administracion);
    const personas = pcPersonasDe(c.administracion);
    const yaAsignados = {};
    pcContactosDe(c).forEach(p => { yaAsignados[pcTelefono(p.telefono)] = true; });
    const libres = personas.filter(p => !yaAsignados[pcTelefono(p.telefono)]);

    let h = '<div class="pc-picker">' +
        '<p class="pc-form-titulo" style="font-size:.9rem;margin:0">' +
        '<i class="fas fa-users" style="color:#0e7490"></i> Asignar responsable</p>' +
        '<p class="pc-nota" style="margin:0">Toca una persona para sumarla a esta compuerta. ' +
        'Son las de ' + pcEscape(admin ? admin.titulo : c.administracion) + '.</p>';

    if (pcMensajeAsignar) {
        h += '<div class="pc-aviso">' + pcEscape(pcMensajeAsignar) + '</div>';
        pcMensajeAsignar = '';
    }

    if (!pcTablaPersonas) {
        h += '<div class="pc-aviso error">' + pcEscape(PC_MENSAJE_PERSONAS) + '</div>';
    } else if (!personas.length) {
        h += '<div class="pc-vacio">Todavía no hay personas en esta administración. Usa «Persona nueva».</div>';
    } else if (!libres.length) {
        h += '<div class="pc-vacio">Todas las personas del directorio ya son responsables de esta compuerta.</div>';
    } else {
        h += '<input type="search" id="pc-buscar-persona" class="pc-buscar" ' +
            'placeholder="Buscar por nombre, cargo o celular" autocomplete="off">' +
            '<div class="pc-picker-lista" id="pc-picker-lista">';
        libres.forEach(p => {
            h += '<button type="button" class="pc-dir-item" data-asignar="' + p.id + '" ' +
                'data-buscar="' + pcEscape(pcNormalizar(p.nombre + ' ' + (p.cargo || '') + ' ' + p.telefono)) + '">' +
                '<span class="pc-dir-mas"><i class="fas fa-plus"></i></span>' +
                '<span class="pc-dir-datos">' +
                '<span class="pc-p-nombre">' + pcEscape(p.nombre) + '</span>' +
                '<span class="pc-p-cargo">' + pcEscape(p.cargo || 'Sin cargo') + '</span>' +
                '<span class="pc-p-tel"><i class="fas fa-phone"></i> ' + pcEscape(p.telefono) + '</span>' +
                '</span></button>';
        });
        h += '</div>';
    }

    h += '<div class="pc-form-acciones">' +
        '<button type="button" class="pc-btn" id="pc-nueva-persona">' +
        '<i class="fas fa-user-plus"></i> Persona nueva</button>' +
        '<button type="button" class="pc-btn" id="pc-cancelar-asignar">Volver</button>' +
        '</div></div>';

    pie.innerHTML = h;

    const buscar = pie.querySelector('#pc-buscar-persona');
    if (buscar) {
        buscar.addEventListener('input', () => {
            const q = pcNormalizar(buscar.value);
            pie.querySelectorAll('.pc-dir-item').forEach(b => {
                b.style.display = !q || b.dataset.buscar.indexOf(q) !== -1 ? '' : 'none';
            });
        });
        buscar.focus();
    }

    pie.querySelectorAll('[data-asignar]').forEach(b => {
        b.addEventListener('click', () => {
            const p = personas.find(x => String(x.id) === b.dataset.asignar);
            if (p) pcAsignarPersona(c, p, caja, b);
        });
    });

    const nueva = pie.querySelector('#pc-nueva-persona');
    if (nueva) {
        nueva.addEventListener('click', () => pcFormularioManual(c, caja));
    }

    const cancelar = pie.querySelector('#pc-cancelar-asignar');
    if (cancelar) {
        cancelar.addEventListener('click', () => {
            pcAsignando = false;
            pcPintarPie(c, caja);
        });
    }

    pcEscPonerPie(() => {
        pcAsignando = false;
        pcPintarPie(c, caja);
    });
}

/* Alta manual para gente que todavía no está en el directorio.
   Se guarda en la compuerta y también en el directorio. */
function pcFormularioManual(c, caja) {
    const pie = caja.querySelector('#pc-pie');
    if (!pie) return;
    const admin = PC_ADMINISTRACIONES.find(a => a.id === c.administracion);

    pie.innerHTML = '<form class="pc-form" id="pc-form-contacto">' +
        '<p class="pc-form-titulo" style="font-size:.9rem;margin:0">Persona nueva · ' +
        pcEscape(admin ? admin.titulo : c.administracion) + '</p>' +
        '<p class="pc-nota" style="margin:0">Se agrega a esta compuerta y al directorio de la administración.</p>' +
        '<input name="nombre" type="text" placeholder="Nombre y apellidos" autocomplete="off" required>' +
        '<input name="cargo" type="text" placeholder="Cargo (supervisor, caporal, …)" autocomplete="off">' +
        '<input name="telefono" type="tel" inputmode="tel" placeholder="Celular (9 dígitos)" autocomplete="off" required>' +
        '<div class="pc-form-acciones">' +
        '<button type="submit" class="pc-btn ok">Guardar</button>' +
        '<button type="button" class="pc-btn" id="pc-cancelar-contacto">Volver</button>' +
        '</div></form>';

    const form = pie.querySelector('#pc-form-contacto');
    form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        pcGuardarResponsable(c, form, caja);
    });

    pie.querySelector('#pc-cancelar-contacto').addEventListener('click', () => pcFormularioResponsable(c, caja));

    pcEscPonerPie(() => pcFormularioResponsable(c, caja));

    const primero = form.querySelector('input[name="nombre"]');
    if (primero) primero.focus();
}

function pcCerrarDetalle() {
    const caja = document.getElementById('pc-detalle');
    if (caja) { caja.style.display = 'none'; caja.innerHTML = ''; }
    pcEscQuitarPie();
    if (pcEscDetalle) { pcEscDetalle(); pcEscDetalle = null; }
    pcAsignando = false;
    pcMensajeAsignar = '';
}

/* ------------------------------------------------------------
   Aviso previo y cambio de estado desde la etiqueta de la tarjeta
   ------------------------------------------------------------ */
function pcConfirmar(titulo, texto, etiqueta, claseBoton, accion) {
    const caja = document.getElementById('pc-confirmar');
    if (!caja) return;
    if (pcEscConfirmar) { pcEscConfirmar(); pcEscConfirmar = null; }

    caja.querySelector('#pc-conf-titulo').textContent = titulo;
    caja.querySelector('#pc-conf-texto').textContent = texto;

    const aceptar = caja.querySelector('#pc-conf-aceptar');
    const cancelar = caja.querySelector('#pc-conf-cancelar');
    aceptar.textContent = etiqueta;
    aceptar.className = 'pc-btn ' + claseBoton;

    const cerrar = () => {
        caja.style.display = 'none';
        aceptar.onclick = null;
        cancelar.onclick = null;
        if (pcEscConfirmar) { pcEscConfirmar(); pcEscConfirmar = null; }
    };

    cancelar.onclick = cerrar;
    aceptar.onclick = async () => {
        cerrar();
        await accion();
    };
    caja.onclick = (ev) => { if (ev.target === caja) cerrar(); };

    caja.style.display = 'flex';
    if (window.ESC) pcEscConfirmar = ESC.apilar(cerrar);
}

function pcPedirCambioPlan(c) {
    const abre = (c.plan_rojo || 'cerrar') === 'abrir';
    const nuevo = abre ? 'cerrar' : 'abrir';

    pcConfirmar(
        abre ? 'Al declararse rojo: cerrar' : 'Al declararse rojo: abrir',
        'La compuerta "' + c.nombre + '" quedará como «' + (nuevo === 'abrir' ? 'se abre' : 'se cierra') +
        '» cuando el semáforo esté en ROJO. Esta es la lista que ve el personal de campo.',
        nuevo === 'abrir' ? 'Se abre' : 'Se cierra',
        nuevo === 'abrir' ? 'verde' : 'rojo',
        () => pcCambiarPlan(c, nuevo)
    );
}

/* ------------------------------------------------------------
   Cambiar el plan (no el estado de la compuerta)
   ------------------------------------------------------------ */
async function pcCambiarPlan(c, nuevo) {
    if (pcCargando) return;
    pcCargando = true;

    const { error } = await db.from('compuertas')
        .update({
            plan_rojo: nuevo,
            actualizado_por: pcUsuario(),
            actualizado_en: new Date().toISOString()
        })
        .eq('id', c.id);

    pcCargando = false;

    if (error) {
        console.warn('cambiar plan', error);
        alert('No se pudo cambiar: ' + error.message);
        return;
    }

    await pcPintar();
    if (typeof cargarCompuertasMapa === 'function') cargarCompuertasMapa();
}

/* ------------------------------------------------------------
   Responsables
   ------------------------------------------------------------ */
async function pcGuardarResponsable(c, form, caja) {
    const datos = new FormData(form);
    const nombre = String(datos.get('nombre') || '').trim();
    const cargo = String(datos.get('cargo') || '').trim();
    const telefono = pcTelefono(datos.get('telefono'));

    if (!nombre) { pcAviso(caja, 'Escribe el nombre del responsable.', true); return; }
    if (telefono.length !== 9) { pcAviso(caja, 'El celular debe tener 9 dígitos (ejemplo 987654321).', true); return; }

    if (pcContactosDe(c).some(p => pcTelefono(p.telefono) === telefono)) {
        pcAviso(caja, 'Esa persona ya es responsable de esta compuerta.', true);
        return;
    }

    pcCargando = true;
    const { error } = await db.from('compuertas_contactos').insert({
        compuerta_id: c.id,
        nombre: nombre,
        cargo: cargo || null,
        telefono: telefono
    });
    pcCargando = false;

    if (error) {
        console.warn('alta responsable', error);
        pcAviso(caja, error.code === '42501' ? PC_MENSAJE_TABLA : 'No se pudo guardar: ' + error.message, true);
        return;
    }

    /* La persona nueva también queda en el directorio, para no volver a
       escribirla en las demás compuertas de la administración. */
    if (pcTablaPersonas) {
        const { error: errorDir } = await db.from('compuertas_personas').upsert({
            administracion: c.administracion,
            nombre: nombre,
            cargo: cargo || null,
            telefono: telefono,
            activo: true
        }, { onConflict: 'administracion,telefono' });
        if (errorDir) console.warn('alta en directorio', errorDir);
    }

    pcAsignando = false;
    await pcRefrescarDetalle(c.id);
}

/* Un clic en una persona del directorio la asigna a esta compuerta */
async function pcAsignarPersona(c, persona, caja, boton) {
    if (pcCargando) return;
    const telefono = pcTelefono(persona.telefono);

    if (telefono.length !== 9) {
        pcMensajeAsignar = 'Esa persona no tiene un celular de 9 dígitos. Edítala en el directorio.';
        pcFormularioResponsable(c, caja);
        return;
    }
    if (pcContactosDe(c).some(p => pcTelefono(p.telefono) === telefono)) {
        pcMensajeAsignar = persona.nombre + ' ya es responsable de esta compuerta.';
        pcFormularioResponsable(c, caja);
        return;
    }

    if (boton) boton.disabled = true;
    pcCargando = true;
    const { error } = await db.from('compuertas_contactos').insert({
        compuerta_id: c.id,
        nombre: persona.nombre,
        cargo: persona.cargo || null,
        telefono: telefono
    });
    pcCargando = false;

    if (error) {
        console.warn('asignar responsable', error);
        if (boton) boton.disabled = false;
        pcAviso(caja, error.code === '42501' ? PC_MENSAJE_TABLA : 'No se pudo asignar: ' + error.message, true);
        return;
    }

    pcMensajeAsignar = persona.nombre + ' asignado como responsable.';
    await pcRefrescarDetalle(c.id);
}

async function pcQuitarResponsable(c, id, caja) {
    pcCargando = true;
    const { error } = await db.from('compuertas_contactos').delete().eq('id', id);
    pcCargando = false;

    if (error) {
        pcAviso(caja, 'No se pudo quitar: ' + error.message, true);
        return;
    }
    await pcRefrescarDetalle(c.id);
}

/* ------------------------------------------------------------
   Directorio de personas de la administración
   ------------------------------------------------------------ */
function pcPersonasAbrir() {
    const caja = document.getElementById('pc-detalle');
    if (!caja) return;
    pcAsignando = false;
    pcMensajeAsignar = '';
    pcPersonasPintar(caja);
    caja.style.display = 'flex';
    pcEscApilarDetalle();
}

function pcPersonasPintar(caja, mensaje) {
    if (!caja) caja = document.getElementById('pc-detalle');
    if (!caja) return;

    const admin = PC_ADMINISTRACIONES.find(a => a.id === pcAdminActual) || PC_ADMINISTRACIONES[0];
    const personas = pcPersonasDe(pcAdminActual);

    let h = '<div class="pc-detalle-caja">' +
        '<div class="pc-detalle-head"><div>' +
        '<h3>Personas · ' + pcEscape(admin.titulo) + '</h3>' +
        '<span class="pc-estado ok">Directorio de esta administración</span>' +
        '</div></div>' +
        '<div id="pc-aviso" class="pc-aviso" style="display:none"></div>';

    if (mensaje) h += '<div class="pc-aviso">' + pcEscape(mensaje) + '</div>';

    if (!pcTablaPersonas) {
        h += '<div class="pc-banner">' + pcEscape(PC_MENSAJE_PERSONAS) + '</div>';
    }

    h += '<div class="pc-lista" id="pc-lista">';
    if (!personas.length) {
        h += '<p class="pc-vacio">Aún no hay personas en esta administración. ' +
            'Añade la primera con el botón de abajo.</p>';
    }
    personas.forEach(p => {
        h += '<div class="pc-persona">' +
            '<div class="pc-p-link">' +
            '<span class="pc-p-nombre">' + pcEscape(p.nombre) + '</span>' +
            '<span class="pc-p-cargo">' + pcEscape(p.cargo || 'Sin cargo') + '</span>' +
            '<span class="pc-p-tel"><i class="fas fa-phone"></i> ' + pcEscape(p.telefono) + '</span>' +
            '</div>' +
            '<button type="button" class="pc-p-edit" data-editar-persona="' + p.id + '" ' +
            'aria-label="Editar persona"><i class="fas fa-pen"></i></button>' +
            '<button type="button" class="pc-p-del" data-borrar-persona="' + p.id + '" ' +
            'aria-label="Quitar del directorio"><i class="fas fa-trash"></i></button>' +
            '</div>';
    });
    h += '</div>';

    h += '<div class="pc-pie" id="pc-pie">' +
        '<button type="button" class="pc-btn-add" id="pc-persona-nueva">' +
        '<i class="fas fa-user-plus"></i> Añadir persona</button>' +
        '<button type="button" class="pc-volver" id="pc-personas-volver">Volver</button>' +
        '</div></div>';

    caja.innerHTML = h;
    caja.style.display = 'flex';
    pcEscQuitarPie();
    pcEscApilarDetalle();

    caja.querySelectorAll('[data-editar-persona]').forEach(b => {
        b.addEventListener('click', () => {
            const p = personas.find(x => String(x.id) === b.dataset.editarPersona);
            if (p) pcPersonaForm(pcAdminActual, p, caja, () => pcPersonasPintar(caja));
        });
    });

    caja.querySelectorAll('[data-borrar-persona]').forEach(b => {
        b.addEventListener('click', () => {
            const p = personas.find(x => String(x.id) === b.dataset.borrarPersona);
            if (p) pcPedirBorrarPersona(p, caja);
        });
    });

    const nueva = caja.querySelector('#pc-persona-nueva');
    if (nueva) {
        nueva.addEventListener('click', () => {
            pcPersonaForm(pcAdminActual, null, caja, () => pcPersonasPintar(caja));
        });
    }

    const volver = caja.querySelector('#pc-personas-volver');
    if (volver) volver.addEventListener('click', pcCerrarDetalle);
}

/* Alta y edición de una persona. La administración va fija: es la que
   se estaba viendo cuando se abrió el directorio o la compuerta. */
function pcPersonaForm(administracion, persona, caja, volver) {
    if (!caja) caja = document.getElementById('pc-detalle');
    if (!caja) return;

    const admin = PC_ADMINISTRACIONES.find(a => a.id === administracion) || PC_ADMINISTRACIONES[0];
    const editando = !!persona;

    caja.innerHTML = '<div class="pc-detalle-caja">' +
        '<h3 class="pc-form-titulo">' + (editando ? 'Editar persona' : 'Nueva persona') + '</h3>' +
        '<p class="pc-nota">Quedará disponible para las compuertas de esta administración.</p>' +
        '<div class="pc-admin-fijo"><i class="fas fa-location-dot"></i> ' +
        pcEscape(admin.titulo) + '</div>' +
        '<div id="pc-aviso" class="pc-aviso" style="display:none"></div>' +
        '<form class="pc-form" id="pc-form-persona">' +
        '<input name="nombre" type="text" placeholder="Nombre y apellidos" autocomplete="off" required value="' +
        (persona ? pcEscape(persona.nombre) : '') + '">' +
        '<input name="cargo" type="text" placeholder="Cargo (supervisor, caporal, …)" autocomplete="off" value="' +
        (persona ? pcEscape(persona.cargo || '') : '') + '">' +
        '<input name="telefono" type="tel" inputmode="tel" placeholder="Celular (9 dígitos)" autocomplete="off" required value="' +
        (persona ? pcEscape(persona.telefono) : '') + '">' +
        '<div class="pc-form-acciones">' +
        '<button type="submit" class="pc-btn ok">Guardar</button>' +
        '<button type="button" class="pc-btn" id="pc-cancelar-persona">Cancelar</button>' +
        '</div></form></div>';

    caja.style.display = 'flex';
    pcEscApilarDetalle();

    const form = caja.querySelector('#pc-form-persona');
    form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        pcGuardarPersona(administracion, persona, form, caja, volver);
    });

    caja.querySelector('#pc-cancelar-persona').addEventListener('click', () => {
        if (typeof volver === 'function') volver(); else pcPersonasPintar(caja);
    });

    pcEscPonerPie(() => {
        if (typeof volver === 'function') volver(); else pcPersonasPintar(caja);
    });

    const primero = form.querySelector('input[name="nombre"]');
    if (primero) primero.focus();
}

async function pcGuardarPersona(administracion, persona, form, caja, volver) {
    const datos = new FormData(form);
    const nombre = String(datos.get('nombre') || '').trim();
    const cargo = String(datos.get('cargo') || '').trim();
    const telefono = pcTelefono(datos.get('telefono'));

    if (!nombre) { pcAviso(caja, 'Escribe el nombre de la persona.', true); return; }
    if (telefono.length !== 9) { pcAviso(caja, 'El celular debe tener 9 dígitos (ejemplo 987654321).', true); return; }

    const repetida = pcPersonasDe(administracion).some(p =>
        pcTelefono(p.telefono) === telefono &&
        (!persona || Number(p.id) !== Number(persona.id)));
    if (repetida) {
        pcAviso(caja, 'Ya hay una persona con ese celular en esta administración.', true);
        return;
    }

    pcCargando = true;
    let error;
    if (persona) {
        ({ error } = await db.from('compuertas_personas')
            .update({
                nombre: nombre,
                cargo: cargo || null,
                telefono: telefono,
                actualizado_en: new Date().toISOString()
            })
            .eq('id', persona.id));
    } else {
        ({ error } = await db.from('compuertas_personas').insert({
            administracion: administracion,
            nombre: nombre,
            cargo: cargo || null,
            telefono: telefono
        }));
    }
    pcCargando = false;

    if (error) {
        console.warn('guardar persona', error);
        pcAviso(caja, pcFaltaTabla(error)
            ? PC_MENSAJE_PERSONAS
            : 'No se pudo guardar: ' + error.message, true);
        return;
    }

    /* Si cambió el nombre, el cargo o el celular, se actualizan también sus
       responsables ya asignados en las compuertas de esta administración. */
    if (persona) {
        const ids = pcCompuertas
            .filter(c => c.administracion === administracion)
            .map(c => c.id);
        if (ids.length) {
            const { error: errorSync } = await db.from('compuertas_contactos')
                .update({ nombre: nombre, cargo: cargo || null, telefono: telefono })
                .in('compuerta_id', ids)
                .eq('telefono', pcTelefono(persona.telefono));
            if (errorSync) console.warn('sincronizar responsables', errorSync);
        }
    }

    await pcCargar();
    if (typeof volver === 'function') volver(); else pcPersonasPintar(caja);
}

function pcPedirBorrarPersona(persona, caja) {
    pcConfirmar(
        'Quitar del directorio',
        '¿Quitar a ' + persona.nombre + ' del directorio de esta administración? ' +
        'Seguirá como responsable en las compuertas donde ya esté asignada.',
        'Quitar',
        'rojo',
        async () => {
            pcCargando = true;
            const { error } = await db.from('compuertas_personas').delete().eq('id', persona.id);
            pcCargando = false;

            if (error) {
                pcAviso(caja, 'No se pudo quitar: ' + error.message, true);
                return;
            }
            await pcCargar();
            pcPersonasPintar(caja, persona.nombre + ' se quitó del directorio.');
        }
    );
}

/* ------------------------------------------------------------
   Compuertas: alta y baja
   ------------------------------------------------------------ */
function pcFormCompuerta() {
    const caja = document.getElementById('pc-detalle');
    if (!caja) return;
    const admin = PC_ADMINISTRACIONES.find(a => a.id === pcAdminActual) || PC_ADMINISTRACIONES[0];

    caja.innerHTML =
        '<div class="pc-detalle-caja">' +
        '<h3 class="pc-form-titulo">Nueva compuerta · ' + pcEscape(admin.titulo) + '</h3>' +
        '<p class="pc-nota">' + pcEscape(admin.subtitulo) + '</p>' +
        '<div id="pc-aviso" class="pc-aviso" style="display:none"></div>' +
        '<form class="pc-form" id="pc-form-compuerta" style="display:flex">' +
        '<input name="nombre" type="text" placeholder="Nombre de la compuerta" autocomplete="off" required>' +
        
        // NUEVOS CAMPOS OPCIONALES
        '<div style="display:flex;gap:8px;margin-top:8px;">' +
            '<input name="lat" type="number" step="any" placeholder="Latitud (opcional)" style="flex:1;font-size:.8rem;padding:8px;">' +
            '<input name="lon" type="number" step="any" placeholder="Longitud (opcional)" style="flex:1;font-size:.8rem;padding:8px;">' +
        '</div>' +

        '<div class="pc-form-acciones" style="margin-top:12px;">' +
        '<button type="submit" class="pc-btn ok">Crear</button>' +
        '<button type="button" class="pc-btn" id="pc-cancelar-compuerta">Cancelar</button>' +
        '</div>' +
        '</form>' +
        '</div>';

    caja.style.display = 'flex';
    pcEscQuitarPie();
    pcEscApilarDetalle();

    const form = caja.querySelector('#pc-form-compuerta');
    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const datos = new FormData(form);
        await pcGuardarCompuerta(
            String(datos.get('nombre') || ''), 
            caja,
            String(datos.get('lat') || '').trim(),
            String(datos.get('lon') || '').trim()
        );
    });

    const cancelar = caja.querySelector('#pc-cancelar-compuerta');
    cancelar.addEventListener('click', pcCerrarDetalle);

    const primero = form.querySelector('input[name="nombre"]');
    if (primero) primero.focus();
}

async function pcGuardarCompuerta(nombre, caja, latStr, lonStr) {
    const limpio = nombre.trim();
    if (!limpio) { pcAviso(caja, 'Escribe el nombre de la compuerta.', true); return; }

    const repetida = pcCompuertas.some(c =>
        c.administracion === pcAdminActual && pcNormalizar(c.nombre) === pcNormalizar(limpio));
    if (repetida) { pcAviso(caja, 'Ya existe una compuerta con ese nombre en esta administración.', true); return; }

    // Validar coordenadas
    let lat = null;
    let lon = null;
    if (latStr && lonStr) {
        lat = parseFloat(latStr);
        lon = parseFloat(lonStr);
        if (isNaN(lat) || isNaN(lon)) {
            pcAviso(caja, 'Las coordenadas no son válidas. Deja ambos campos vacíos o ingresa números correctos.', true);
            return;
        }
    }

    pcCargando = true;
    const { error } = await db.from('compuertas').insert({
        administracion: pcAdminActual,
        nombre: limpio,
        estado: 'cerrada',
        plan_rojo: 'cerrar',
        lat: lat,
        lon: lon
    });
    pcCargando = false;

    if (error) {
        console.warn('alta compuerta', error);
        pcAviso(caja, error.code === '42501' ? PC_MENSAJE_TABLA : 'No se pudo crear: ' + error.message, true);
        return;
    }

    pcCerrarDetalle();
    await pcPintar();
    
    // Refrescar mapa si la función está disponible en la página
    if (typeof cargarCompuertasMapa === 'function') cargarCompuertasMapa();
}

function pcPedirEliminarCompuerta(c, cuantos) {
    const detalle = cuantos
        ? ' También se borrarán sus ' + cuantos + ' responsable' + (cuantos === 1 ? '' : 's') + '.'
        : '';
    pcConfirmar(
        'Eliminar compuerta',
        '¿Eliminar la compuerta "' + c.nombre + '"?' + detalle + ' Esta acción no se puede deshacer.',
        'Eliminar',
        'rojo',
        () => pcQuitarCompuerta(c)
    );
}

async function pcQuitarCompuerta(c) {
    pcCargando = true;
    const { error } = await db.from('compuertas').delete().eq('id', c.id);
    pcCargando = false;

    if (error) {
        console.warn('baja compuerta', error);
        alert('No se pudo eliminar: ' + error.message);
        return;
    }

    pcCerrarDetalle();
    await pcPintar();
}

/* Vuelve a pintar el panel y reabre el detalle de la misma compuerta.
   Si se estaba eligiendo gente del directorio, vuelve a abrir el selector. */
async function pcRefrescarDetalle(id) {
    const seguirAsignando = pcAsignando;
    await pcPintar();
    const c = pcCompuertas.find(x => x.id === id);
    if (!c) { pcCerrarDetalle(); return; }
    pcDetalle(c);
    if (seguirAsignando) {
        pcFormularioResponsable(c, document.getElementById('pc-detalle'));
    }
}

/* ------------------------------------------------------------
   Inicio: boton visible solo para Seguridad Industrial
   ------------------------------------------------------------ */
function pcIniciar() {
    const boton = document.getElementById('btn-compuertas');
    if (!boton) return;

    if (!pcPuedeVer()) { boton.style.display = 'none'; return; }
    boton.style.display = 'inline-flex';

    if (boton.dataset.listo === '1') return;
    boton.dataset.listo = '1';

    boton.addEventListener('click', pcAbrir);

    document.querySelectorAll('.pc-tab').forEach(b => {
        b.addEventListener('click', () => {
            pcAdminActual = b.dataset.admin;
            pcCerrarDetalle();
            pcPintar();
        });
    });

    const cerrar = document.getElementById('pc-cerrar');
    if (cerrar) cerrar.addEventListener('click', pcCerrar);

    const refrescar = document.getElementById('pc-refrescar');
    if (refrescar) refrescar.addEventListener('click', () => { pcPintar(); });

    const nueva = document.getElementById('pc-add-compuerta');
    if (nueva) {
        if (pcPuedeAdministrar()) nueva.addEventListener('click', pcFormCompuerta);
        else nueva.style.display = 'none';
    }

    /* Directorio de personas de la administración activa */
    const personasBtn = document.getElementById('pc-add-personas');
    if (personasBtn) {
        if (pcPuedeAdministrar()) personasBtn.addEventListener('click', pcPersonasAbrir);
        else personasBtn.style.display = 'none';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    /* El mapa se arma por JS; espera a que exista la barra */
    setTimeout(pcIniciar, 800);
});
