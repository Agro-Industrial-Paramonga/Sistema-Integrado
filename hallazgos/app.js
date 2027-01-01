// ==========================================
// VARIABLES GLOBALES
// ==========================================
let miGrafico = null;
let modoActualGrafico = 'por-gerencia';
let paginaActual = 1;
const registrosPorPagina = 20;
let totalRegistros = 0;
let totalPaginas = 1;
let searchTerm = '';

let usuarioActual = null;
let eventoSeleccionado = '';
let estadoSeleccionado = '';
let mesSeleccionado = '';

let vistaActual = 'hallazgos';
let subVistaActos = 'indicadores';
let mesActosSeleccionado = new Date().getMonth() + 1;
let anioActosSeleccionado = 2026;
let mesFaltasSeleccionado = 0; // 0 = todos los meses
const medidasRRLLPorHallazgo = new Map();
let anioFaltasSeleccionado = 2026;

// ============ RRLL ============
let usuarioRRLL = null;
let rrllPaginaActual = 1;
let rrllTotalPaginas = 1;
const rrllRegistrosPorPagina = 15;
let rrllSearchTerm = '';
let rrllHallazgoActual = null;
let rrllCasoActual = null;
let rrllCatalogoFaltas = [];
let rrllFaltasHallazgo = [];
let rrllFeriados = [];
let rrllBloqueActual = 1;
let rrllBorrador = null;

const RRLL_FECHA_INICIO = '2025-01-01';
const RRLL_DESC_EVENTO  = 'Acto Subestandar';
const RRLL_DESC_EMPRESA = 'AGRO INDUSTRIAL PARAMONGA SA';
const RRLL_DIAS_DESCARGO = 3;

const EVENTOS_DISPONIBLES = [
    { valor: 'Acto Subestandar',      etiqueta: 'Acto Subestándar'      },
    { valor: 'Condicion Subestandar', etiqueta: 'Condición Subestándar' }
];

const ESTADOS_DISPONIBLES = ['Abierto', 'Cerrado'];
const NOMBRE_ADMIN = 'Seguridad Industrial';
const NOMBRE_RRLL  = 'Relaciones Laborales';

const GERENCIAS_ACCESO_TOTAL = [
    'GERENCIA GENERAL',
    'GERENCIA LEGAL Y RELAC LABORAL'
];
// Excluir la gerencia de las lecturas sin alterar el maestro ni las filas sin gerencia.
function consultarHallazgosVisibles(columnas, opciones) {
    return supabaseClient.from('hallazgos').select(columnas, opciones)
        .or('DESC_AREA.is.null,DESC_AREA.not.ilike.*senati*');
}

const GERENCIAS_EXCLUIDAS = [
    'Relaciones Laborales',
    'GERENCIA LEGAL Y RELAC LABORAL'
];
const ANIOS_OPERATIVOS = ['2025', '2026'];

const CORRECCIONES_ORTOGRAFICAS = {
    'FABRICA':                        'FÁBRICA',
    'ELABORACION':                    'ELABORACIÓN',
    'ADMINISTRACION':                 'ADMINISTRACIÓN',
    'PRODUCCION':                     'PRODUCCIÓN',
    'LOGISTICA':                      'LOGÍSTICA',
    'ALMACEN':                        'ALMACÉN',
    'DESTILERIA':                     'DESTILERÍA',
    'AGRICOLA':                       'AGRÍCOLA',
    'ELECTRICO':                      'ELÉCTRICO',
    'MECANICO':                       'MECÁNICO',
    'QUIMICO':                        'QUÍMICO',
    'INSTRUMENTACION':                'INSTRUMENTACIÓN',
    'AUTOMATIZACION':                 'AUTOMATIZACIÓN',
    'CERTIFICACION':                  'CERTIFICACIÓN',
    'CAPACITACION':                   'CAPACITACIÓN',
    'EVALUACION':                     'EVALUACIÓN',
    'INSPECCION':                     'INSPECCIÓN',
    'PREVENCION':                     'PREVENCIÓN',
    'CORRECCION':                     'CORRECCIÓN',
    'OPERACION':                      'OPERACIÓN',
    'MANTENIMIENTO MECANICO':         'MANTENIMIENTO MECÁNICO',
    'GERENCIA LEGAL Y RELAC LABORAL': 'GERENCIA LEGAL Y RELACIONES LABORALES',
};

Chart.register(ChartDataLabels);

// ==========================================
// 1. CONFIGURACIÓN
// ==========================================
const SUPABASE_URL = 'https://bfwyedbiguytlrooiglj.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmd3llZGJpZ3V5dGxyb29pZ2xqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2Nzc5MzAsImV4cCI6MjEwNTI1MzkzMH0.5m5ZzlZ88FONEp1NDwhLXts3YToEk1AIA-AaCW-R6RQ';

// La gestión de usuarios y la migración de Relaciones Laborales son independientes.
const gestionUsuariosHallazgos = true;
const sesionNuevaRRLL = false;
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, gestionUsuariosHallazgos ? {
    global: {
        fetch(url, init = {}) {
            const token = usuarioActual?.tokenHallazgos || usuarioRRLL?.tokenHallazgos;
            if (!token || !String(url).startsWith(SUPABASE_URL + '/rest/v1/')) return fetch(url, init);
            const headers = new Headers(init.headers);
            headers.set('x-hallazgos', token);
            return fetch(url, { ...init, headers });
        }
    }
} : {});

/* Base de notificaciones push (proyecto Supabase de Plan de Contingencia).
   Los dispositivos de los jefes se guardan ahí como "jefe:<DESC_SECCION>". */
const PUSH_URL_FN = 'https://bfhfnldqwsrcpsdqpyat.supabase.co/functions/v1/send-push-notification';

const MESES_NOMBRES = ['','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MESES_CORTOS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

function nombreMes(n) { return MESES_NOMBRES[n] || ''; }

// ==========================================
// 1b. HELPERS
// ==========================================
function normalizarTexto(s) {
    return (s || '').toString().trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function esAdminReal() {
    return usuarioActual && usuarioActual.esAdmin === true;
}

function usuarioVeTodo() {
    if (!usuarioActual) return false;
    if (usuarioActual.esAdmin) return true;
    if (!usuarioActual.es_gerente) return false;
    return GERENCIAS_ACCESO_TOTAL.includes(usuarioActual.gerencia_key);
}

function aplicarFiltroSeccion(q) {
    if (usuarioActual && !usuarioActual.esAdmin && !usuarioActual.es_gerente && usuarioActual.desc_seccion) {
        return q.eq('"DESC_SECCION"', usuarioActual.desc_seccion);
    }
    return q;
}

function puedeSubirExcel() {
    return esAdminReal();
}

function anioPermitido(valor) {
    return ANIOS_OPERATIVOS.includes(String(valor)) ? String(valor) : '2026';
}

function configurarAnio(selector, valor = '2026') {
    selector.replaceChildren(...ANIOS_OPERATIVOS.map(a => new Option(a, a)));
    selector.value = anioPermitido(valor);
}

function filtrarAnio(q, anio = document.getElementById('filtro-anio').value) {
    return q.like('"FECHA_ACONTECIMIENTO"', '%/' + anioPermitido(anio) + '%');
}

function embellecer(texto) {
    if (!texto) return texto;
    const key = texto.toString().trim().toUpperCase();
    return CORRECCIONES_ORTOGRAFICAS[key] || texto;
}

function escaparAttr(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
        '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
}

function escaparHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
        '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
}

function parsearFechaHallazgo(fecha) {
    const partes = (fecha || '').split('/');
    if (partes.length !== 3) return { anio: null, mes: null };
    return {
        anio: partes[2] ? partes[2].substring(0, 4) : null,
        mes: parseInt(partes[1]) || null
    };
}

// ==========================================
// 2. FONDO ANIMADO
// ==========================================
function generarCanaveral() {
    const cont = document.getElementById('canas');
    if (!cont) return;
    cont.innerHTML = '';
    const esMovil = window.innerWidth < 768;
    const totalBack = esMovil ? 15 : 25;
    const totalFront = esMovil ? 30 : 55;
    for (let i = 0; i < totalBack; i++) cont.appendChild(crearCana(i, totalBack, true));
    for (let i = 0; i < totalFront; i++) cont.appendChild(crearCana(i, totalFront, false));
}

function crearCana(index, total, esBack) {
    const cana = document.createElement('div');
    cana.className = 'cana' + (esBack ? ' cana-back' : '');
    const posBase = index / total;
    const leftPct = posBase * 108 - 4 + (Math.random() * 3 - 1.5);
    cana.style.left = leftPct + '%';
    const profundidad = esBack ? Math.random() * 0.35 : 0.35 + Math.random() * 0.65;
    const altura = esBack ? 40 + profundidad * 25 : 55 + profundidad * 45;
    cana.style.height = altura + '%';
    const dur = esBack ? 4.5 + Math.random() * 2 : 3 + Math.random() * 2;
    cana.style.setProperty('--dur', dur.toFixed(2) + 's');
    cana.style.setProperty('--delay', (-Math.random() * 4).toFixed(2) + 's');
    cana.style.zIndex = esBack
        ? String(Math.round(profundidad * 50))
        : String(100 + Math.round(profundidad * 100));
    cana.innerHTML = generarSVGCana(index, esBack);
    return cana;
}

function generarSVGCana(index, esBack) {
    const paleta = [
        { stalk: '#7A8838', leafA: '#8B9A45', leafB: '#4A5A20' },
        { stalk: '#6B7833', leafA: '#7A8838', leafB: '#3D4A18' },
        { stalk: '#889B48', leafA: '#A0B058', leafB: '#5E6F2A' },
        { stalk: '#5E6B28', leafA: '#7A8838', leafB: '#2F3A17' },
        { stalk: '#98A855', leafA: '#B0BE68', leafB: '#6B7D35' }
    ];
    const col = paleta[Math.floor(Math.random() * paleta.length)];
    const idStalk = `stalk_${index}_${esBack ? 'b' : 'f'}`;
    const idLeaf = `leaf_${index}_${esBack ? 'b' : 'f'}`;
    const topStalk = 60 + Math.random() * 80;
    const numHojas = 5 + Math.floor(Math.random() * 4);
    let hojas = '';
    for (let h = 0; h < numHojas; h++) {
        const frac = h / (numHojas - 1);
        const y = topStalk + 20 + Math.pow(frac, 0.75) * (480 - topStalk - 20);
        const dir = h % 2 === 0 ? 1 : -1;
        const L = 22 + Math.random() * 22;
        const durHoja = (2 + Math.random() * 2).toFixed(2);
        const delayHoja = (-Math.random() * 3).toFixed(2);
        const x0 = 50;
        const d = `
            M ${x0},${y}
            Q ${x0 + dir * L * 0.5},${y - L * 0.75} ${x0 + dir * L * 0.85},${y - L * 0.8}
            Q ${x0 + dir * L * 1.05},${y - L * 0.6} ${x0 + dir * L * 0.95},${y - L * 0.35}
            Q ${x0 + dir * L * 0.45},${y - L * 0.15} ${x0},${y}
            Z
        `;
        hojas += `
            <path class="hoja" d="${d}" fill="url(#${idLeaf})"
                  stroke="${col.leafB}" stroke-width="0.4" stroke-opacity="0.7"
                  style="transform-origin: ${x0}px ${y}px;
                         --durHoja: ${durHoja}s;
                         --delayHoja: ${delayHoja}s;" />
        `;
    }
    return `
        <svg viewBox="0 0 100 500" preserveAspectRatio="xMidYMax meet">
            <defs>
                <linearGradient id="${idStalk}" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="${col.leafA}"/>
                    <stop offset="100%" stop-color="${col.stalk}"/>
                </linearGradient>
                <linearGradient id="${idLeaf}" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stop-color="${col.leafB}"/>
                    <stop offset="55%" stop-color="${col.leafA}"/>
                    <stop offset="100%" stop-color="${col.stalk}"/>
                </linearGradient>
            </defs>
            <path d="M 48.5,500 Q 49,300 49.5,${topStalk} L 50.5,${topStalk} Q 51,300 51.5,500 Z"
                  fill="url(#${idStalk})"/>
            ${hojas}
        </svg>
    `;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', generarCanaveral);
} else {
    generarCanaveral();
}

let timeoutResize;
window.addEventListener('resize', () => {
    clearTimeout(timeoutResize);
    timeoutResize = setTimeout(generarCanaveral, 300);
});

// ==========================================
// 3. LOGIN
// ==========================================
async function cargarOpcionesLogin() {
    const { data, error } = await supabaseClient
        .from('gerencias_acceso')
        .select('gerencia_key')
        .neq('nombre', NOMBRE_RRLL)
        .eq(gestionUsuariosHallazgos ? 'activo' : 'es_gerente', true)
        .not('gerencia_key', 'is', null)
        .not('gerencia_key', 'ilike', '%senati%');
    if (error) { console.error(error); return; }

    const gerencias = [...new Set(data.map(d => d.gerencia_key))].sort();
    const sel = document.getElementById('login-gerencia');
    sel.innerHTML = '<option value="">Selecciona tu gerencia...</option>';
    gerencias.forEach(g => {
        sel.add(new Option(embellecer(g), g));
    });
}

async function cargarPersonasDeGerencia(gerenciaKey) {
    const selPersona = document.getElementById('login-persona');
    selPersona.innerHTML = '<option value="">Selecciona tu nombre...</option>';

    if (!gerenciaKey) {
        selPersona.disabled = true;
        selPersona.innerHTML = '<option value="">Selecciona primero tu gerencia...</option>';
        return;
    }

    const consulta = supabaseClient
        .from('gerencias_acceso')
        .select('nombre, es_gerente')
        .eq('gerencia_key', gerenciaKey)
        .neq('nombre', NOMBRE_RRLL)
        .order('es_gerente', { ascending: false })
        .order('nombre');
    if (gestionUsuariosHallazgos) consulta.eq('activo', true);
    const { data, error } = await consulta;

    if (error) { console.error(error); return; }

        selPersona.disabled = false;
    data.forEach(p => {
        // Eliminamos la distinción visual de "(Gerente)"
        selPersona.add(new Option(p.nombre, p.nombre));
    });
}

async function intentarLogin() {
    const nombre = document.getElementById('login-persona').value;
    const password = document.getElementById('login-password').value;
    const errorBox = document.getElementById('login-error');
    errorBox.classList.add('hidden');

    if (!nombre || !password) {
        errorBox.textContent = 'Por favor, selecciona tu nombre e ingresa la contraseña.';
        errorBox.classList.remove('hidden');
        return;
    }

    const { data, error } = await Cierres.autenticar(nombre, password);

    if (error || !data || data.length === 0) {
        errorBox.textContent = 'Credenciales incorrectas.';
        errorBox.classList.remove('hidden');
        return;
    }

    if (data[0].es_admin && !data[0].gerencia_key) {
        errorBox.textContent = 'Esta cuenta es de administrador. Usa el menú superior.';
        errorBox.classList.remove('hidden');
        return;
    }

    usuarioActual = {
        tokenHallazgos: data[0].tokenHallazgos,
        nombre:       data[0].nombre,
        gerencia_key: data[0].gerencia_key,
        es_gerente:   data[0].es_gerente,
        desc_seccion: data[0].desc_seccion,
        esAdmin:      data[0].es_admin === true
    };
    localStorage.setItem('usuario', JSON.stringify(usuarioActual));
    sessionStorage.removeItem('usuario');
    await iniciarDashboard();
}

async function intentarLoginAdmin() {
    const password = document.getElementById('admin-password').value;
    const errorBox = document.getElementById('admin-error');
    errorBox.classList.add('hidden');

    if (!password) {
        errorBox.textContent = 'Ingresa la contraseña de administrador.';
        errorBox.classList.remove('hidden');
        return;
    }

    const { data, error } = await Cierres.autenticar(NOMBRE_ADMIN, password);

    if (error || !data?.[0]?.es_admin) {
        errorBox.textContent = 'Contraseña incorrecta.';
        errorBox.classList.remove('hidden');
        return;
    }

    usuarioActual = { nombre: data[0].nombre, esAdmin: true, tokenHallazgos: data[0].tokenHallazgos };
    localStorage.setItem('usuario', JSON.stringify(usuarioActual));
    sessionStorage.removeItem('usuario');
    await iniciarDashboard();
}

async function intentarLoginRRLL() {
    const password = document.getElementById('relaciones-password').value;
    const errorBox = document.getElementById('relaciones-error');
    errorBox.classList.add('hidden');

    if (!password) {
        errorBox.textContent = 'Ingresa la contraseña.';
        errorBox.classList.remove('hidden');
        return;
    }

    const { data, error } = sesionNuevaRRLL
        ? await Cierres.autenticar(NOMBRE_RRLL, password)
        : await supabaseClient.rpc('validar_acceso', { p_nombre: NOMBRE_RRLL, p_password: password });

    if (error || !data || data.length === 0) {
        errorBox.textContent = 'Contraseña incorrecta.';
        errorBox.classList.remove('hidden');
        return;
    }

    usuarioRRLL = { nombre: NOMBRE_RRLL, tokenHallazgos: data[0].tokenHallazgos };
    localStorage.setItem('usuarioRRLL', JSON.stringify(usuarioRRLL));
    sessionStorage.removeItem('usuarioRRLL');
    await iniciarPanelRRLL();
}

async function cerrarSesion() {
    Cierres.salir();
    // Le avisamos al sistema que elimine el celular de las notificaciones
    if (usuarioActual && window.__desregistrarPushJefe) {
        await window.__desregistrarPushJefe(usuarioActual);
    }

    localStorage.removeItem('usuario');
    localStorage.removeItem('usuarioRRLL');
    sessionStorage.removeItem('usuario');
    sessionStorage.removeItem('usuarioRRLL');
    location.reload();
}

// ==========================================
// 4. INICIAR DASHBOARD
// ==========================================
async function iniciarDashboard() {
    document.getElementById('pantalla-login').classList.add('hidden');
    document.getElementById('panel-relaciones').classList.add('hidden');
    document.getElementById('app-principal').classList.remove('hidden');
    document.getElementById('usuario-actual').textContent = embellecer(usuarioActual.nombre);

    const fondo = document.querySelector('.fondo-animado');
    if (fondo) fondo.style.display = 'none';

    if (gestionUsuariosHallazgos && puedeSubirExcel()) {
        const usuarios = document.getElementById('admin-usuarios');
        usuarios.classList.remove('hidden');
        async function administrar(accion, datos = {}) {
            const respuesta = await supabaseClient.rpc('h_usuarios', { accion, datos });
            if (respuesta.error?.code === '42501') throw Error('Vuelve a iniciar sesión con una cuenta de administrador.');
            if (respuesta.error) throw Error(respuesta.error.message);
            return respuesta.data;
        }
        usuarios.onclick = () => abrirUsuarios({
            hallazgos: true, cargar: () => administrar('listar'),
            guardar: datos => administrar(datos.accion, datos)
        });
    }
    if (puedeSubirExcel()) {
        const panelExcel = document.getElementById('admin-excel-panel');
        if (panelExcel) panelExcel.classList.remove('hidden');
    }

    if (usuarioVeTodo()) {
        const tabsNav = document.getElementById('tabs-nav');
        if (tabsNav) tabsNav.classList.remove('hidden');
    }

    renderizarBotonesEvento();
    renderizarBotonesEstado();
    renderizarBotonesAnioActos();
    renderizarBotonesMesActos();

    await cargarFiltros();
    await aplicarRestriccionesUsuario();
    await cargarDashboard();
    await cargarTabla();
    await dibujarGrafico();
    await cargarCatalogoFaltas();

    suscribirRealtimeFotosHallazgos();
    suscribirRealtimeMedidaFotos();
}

async function aplicarRestriccionesUsuario() {
    const selGerencia = document.getElementById('filtro-gerencia');
    const selArea     = document.getElementById('filtro-area');

    if (usuarioVeTodo()) {
        selGerencia.disabled = false;
        selGerencia.classList.remove('bg-slate-100', 'cursor-not-allowed', 'text-slate-500');
        selArea.disabled = false;
        selArea.classList.remove('bg-slate-100', 'cursor-not-allowed', 'text-slate-500');
        return;
    }

    selGerencia.value = usuarioActual.gerencia_key;
    selGerencia.disabled = true;
    selGerencia.classList.add('bg-slate-100', 'cursor-not-allowed', 'text-slate-500');

    await actualizarFiltroAreas();

    if (!usuarioActual.es_gerente && usuarioActual.desc_seccion) {
        selArea.value = usuarioActual.desc_seccion;
        selArea.disabled = true;
        selArea.classList.add('bg-slate-100', 'cursor-not-allowed', 'text-slate-500');
    }
}

// ==========================================
// 5. TABS
// ==========================================
function cambiarVista(vista) {
    if (vista === vistaActual) return;
    vistaActual = vista;
    document.getElementById('vista-cierres').hidden = vista !== 'cierres';

    if ((vista === 'actos' || vista === 'condiciones') && !usuarioVeTodo()) {
        vistaActual = 'hallazgos';
        return;
    }

    const vHallazgos = document.getElementById('vista-hallazgos');
    const vActos = document.getElementById('vista-actos');
    const vCondiciones = document.getElementById('vista-condiciones');
    const tabH = document.getElementById('tab-hallazgos');
    const tabA = document.getElementById('tab-actos');
    const tabC = document.getElementById('tab-condiciones');

    vHallazgos.classList.toggle('hidden', vista !== 'hallazgos');
    vActos.classList.toggle('hidden', vista !== 'actos');
    vCondiciones.classList.toggle('hidden', vista !== 'condiciones');
    tabH.classList.toggle('tab-btn-active', vista === 'hallazgos');
    tabA.classList.toggle('tab-btn-active', vista === 'actos');
    tabC.classList.toggle('tab-btn-active', vista === 'condiciones');
    if (vista === 'cierres') {
        configurarAnio(document.getElementById('c-anio'), obtenerFiltros().anio);
        Cierres.mostrar();
        return;
    }
    if (vista === 'condiciones') {
        window.cargarVistaCondiciones?.();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }

    if (vista === 'hallazgos') {
        vHallazgos.classList.remove('hidden');
        vActos.classList.add('hidden');
        tabH.classList.add('tab-btn-active');
        tabA.classList.remove('tab-btn-active');
    } else {
        vHallazgos.classList.add('hidden');
        vActos.classList.remove('hidden');
        tabH.classList.remove('tab-btn-active');
        tabA.classList.add('tab-btn-active');

        if (subVistaActos === 'faltas') cargarRankingFaltas();
        else cargarActosInseguros();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cambiarSubVistaActos(sub) {
    if (sub === subVistaActos) return;
    subVistaActos = sub;

    const btnInd = document.getElementById('subt-tab-indicadores');
    const btnFal = document.getElementById('subt-tab-faltas');
    const viewInd = document.getElementById('subt-vista-indicadores');
    const viewFal = document.getElementById('subt-vista-faltas');

    if (sub === 'indicadores') {
        btnInd.classList.add('tab-btn-active');
        btnFal.classList.remove('tab-btn-active');
        viewInd.classList.remove('hidden');
        viewFal.classList.add('hidden');
        cargarActosInseguros();
    } else {
        btnInd.classList.remove('tab-btn-active');
        btnFal.classList.add('tab-btn-active');
        viewInd.classList.add('hidden');
        viewFal.classList.remove('hidden');
        cargarRankingFaltas();
    }
}

// ==========================================
// 6. BOTONES EVENTO / ESTADO
// ==========================================
function renderizarBotonesEvento() {
    const generarBotones = (esGrafico) => EVENTOS_DISPONIBLES.map(e => {
        const activo = eventoSeleccionado === e.valor;
        const etiqueta = esGrafico
            ? (e.valor === 'Acto Subestandar' ? 'Actos' : 'Condiciones')
            : e.etiqueta;
        return `<button data-valor="${e.valor}"
             class="btn-evento filter-chip w-full min-h-[2.5rem] h-auto px-2 sm:px-3 py-2 text-[10px] sm:text-xs font-semibold rounded-lg border transition flex items-center justify-center leading-tight text-center
            ${activo
                ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm shadow-emerald-700/20'
                : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/50'}">
            ${etiqueta}
        </button>`;
    }).join('');

    const contTop = document.getElementById('filtro-evento-botones');
    if (contTop) contTop.innerHTML = generarBotones(false);
    const contChart = document.getElementById('filtro-evento-grafico');
    if (contChart) contChart.innerHTML = generarBotones(true);

    document.querySelectorAll('.btn-evento').forEach(btn => {
        btn.addEventListener('click', () => {
            const val = btn.dataset.valor;
            eventoSeleccionado = (eventoSeleccionado === val) ? '' : val;
            renderizarBotonesEvento();
            refrescarTodo();
        });
    });
}

function renderizarBotonesEstado() {
    const cont = document.getElementById('filtro-estado-botones');
    cont.innerHTML = ESTADOS_DISPONIBLES.map(e => {
        const activo = estadoSeleccionado === e;
        return `<button data-valor="${e}"
            class="btn-estado filter-chip w-full min-h-[2.5rem] h-auto px-2 sm:px-3 py-2 text-[10px] sm:text-xs font-semibold rounded-lg border transition flex items-center justify-center leading-tight text-center
            ${activo
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm shadow-slate-900/20'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 hover:bg-slate-50'}">
            ${e}
        </button>`;
    }).join('');

    cont.querySelectorAll('.btn-estado').forEach(btn => {
        btn.addEventListener('click', () => {
            const val = btn.dataset.valor;
            estadoSeleccionado = (estadoSeleccionado === val) ? '' : val;
            renderizarBotonesEstado();
            refrescarTodo();
        });
    });
}

function renderizarBotonesAnioActos() {
    const cont = document.getElementById('anios-actos');
    if (!cont) return;

    const anios = ANIOS_OPERATIVOS.map(Number);
    cont.innerHTML = '';

    anios.forEach(anio => {
        const activo = anioActosSeleccionado === anio;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tab-btn ' + (activo ? 'tab-btn-active' : '');
        btn.dataset.anio = anio;
        btn.textContent = anio;
        btn.addEventListener('click', () => {
            if (anioActosSeleccionado === anio) return;
            anioActosSeleccionado = anio;
            actosTodosCache = null;
            const hoy = new Date();
            const anioHoy = hoy.getFullYear();
            const mesHoy  = hoy.getMonth() + 1;
            const mesMax = anioActosSeleccionado === anioHoy ? mesHoy : 12;
            if (mesActosSeleccionado > mesMax) mesActosSeleccionado = mesMax;
            renderizarBotonesAnioActos();
            renderizarBotonesMesActos();
            cargarActosInseguros();
        });
        cont.appendChild(btn);
    });
}

function renderizarBotonesMesActos() {
    const cont = document.getElementById('meses-actos');
    if (!cont) return;

    const hoy = new Date();
    const anioHoy = hoy.getFullYear();
    const mesHoy  = hoy.getMonth() + 1;

    let mesLimite = 12;
    if (anioActosSeleccionado === anioHoy) mesLimite = mesHoy;
    else if (anioActosSeleccionado > anioHoy) mesLimite = 0;

    if (mesActosSeleccionado > mesLimite) mesActosSeleccionado = mesLimite || mesHoy;

    cont.innerHTML = '';
    for (let i = 1; i <= mesLimite; i++) {
        const activo = mesActosSeleccionado === i;
        const btn = document.createElement('button');
        btn.className = 'mes-btn ' + (activo ? 'mes-btn-active' : '');
        btn.dataset.mes = i;
        btn.textContent = MESES_CORTOS[i - 1];
        btn.addEventListener('click', () => {
            mesActosSeleccionado = i;
            renderizarBotonesMesActos();
            cargarActosInseguros();
        });
        cont.appendChild(btn);
    }
}

// ==========================================
// 7. FILTROS
// ==========================================
// Las consultas de estadísticas pueden superar el límite de filas de PostgREST.
async function todasLasFilasHallazgos(consulta) {
    const filas = [];
    consulta = consulta.order('id');
    for (let desde = 0; ; desde += 1000) {
        const { data, error } = await consulta.range(desde, desde + 999);
        if (error) return { data: [], error };
        filas.push(...data);
        if (data.length < 1000) return { data: filas, error: null };
    }
}

// El panel y Condiciones comparten el universo de gerencias del selector.
function consultarHallazgosPanel(columnas, opciones) {
    return consultarHallazgosVisibles(columnas, opciones)
        .not('"DESC_AREA"', 'is', null)
        .neq('"DESC_AREA"', '')
        .not('"DESC_AREA"', 'in', '(' + GERENCIAS_EXCLUIDAS.map(g => JSON.stringify(g)).join(',') + ')');
}

async function cargarFiltros() {
    configurarAnio(document.getElementById('filtro-anio'));

    let qGer = consultarHallazgosPanel('"DESC_AREA"').neq('"ESTADO"', 'Anulado');
    const { data: gerencias } = await todasLasFilasHallazgos(qGer);

    const gerenciasUnicas = [...new Set(gerencias.map(g => g.DESC_AREA))]
        .sort();
    const selGerencia = document.getElementById('filtro-gerencia');
    selGerencia.innerHTML = '<option value="">Todas</option>';
    gerenciasUnicas.forEach(g => selGerencia.innerHTML += `<option value="${g}">${embellecer(g)}</option>`);

    await actualizarFiltroAreas();
}

async function actualizarFiltroAreas() {
    const gerencia = document.getElementById('filtro-gerencia').value;
    const selArea = document.getElementById('filtro-area');
    const valorPrevio = selArea.value;
    selArea.innerHTML = '<option value="">Todas</option>';

    let query = consultarHallazgosPanel('"DESC_SECCION"').not('"DESC_SECCION"', 'is', null).neq('"ESTADO"', 'Anulado');
    if (gerencia) query = query.eq('"DESC_AREA"', gerencia);

    const { data } = await todasLasFilasHallazgos(query);
    const areasUnicas = [...new Set(data.map(a => a.DESC_SECCION))].sort();
    areasUnicas.forEach(a => selArea.innerHTML += `<option value="${a}">${embellecer(a)}</option>`);

    if (areasUnicas.includes(valorPrevio)) selArea.value = valorPrevio;
}

// Muestra por descripción del maestro del 25/12/2026. No modifica la prioridad.
const muestraCampo = {
    2025: new Set([5681, 6469, 7355, 7356, 7360, 7361, 7363]),
    2026: new Set([7925, 7934, 7940, 9101, 9115, 9118, 9144])
};

let campoCompleto = false;
const controlCampo = document.getElementById('control-campo');
controlCampo.onclick = () => {
    campoCompleto = !campoCompleto;
    mesSeleccionado = '';
    refrescarTodo();
};

function codigosCampo({anio, evento, estado, gerencia}) {
    if ((evento && evento !== 'Condicion Subestandar') ||
        (estado && estado !== 'Abierto') ||
        (gerencia && gerencia !== 'GERENCIA DE CAMPO')) return null;
    return muestraCampo[anio];
}

function filtrarPanel(q) {
    q = aplicarFiltroSeccion(q);
    const codigos = codigosCampo(obtenerFiltros());
    if (!codigos || campoCompleto) return q;
    // Mantener las otras gerencias, los actos y las condiciones cerradas.
    return q.or([
        'DESC_AREA.neq.GERENCIA DE CAMPO',
        'DESC_EVENTO.neq.Condicion Subestandar',
        'DESC_EVENTO.is.null',
        'ESTADO.neq.Abierto',
        'COD_HALLAZGO.in.(' + [...codigos].join(',') + ')'
    ].join(','));
}

function obtenerFiltros() {
    return {
        anio: anioPermitido(document.getElementById('filtro-anio').value),
        evento: eventoSeleccionado,
        estado: estadoSeleccionado,
        gerencia: document.getElementById('filtro-gerencia').value,
        area: document.getElementById('filtro-area').value,
    };
}

// ==========================================
// 8. KPIs
// ==========================================
async function cargarDashboard() {
    try {
        const { anio, evento, estado, gerencia, area } = obtenerFiltros();

        const muestra = codigosCampo(obtenerFiltros());

        controlCampo.hidden = !muestra;
        controlCampo.textContent = campoCompleto ? 'Ver selecci\u00f3n' : 'Ver todas';
        document.getElementById('etiqueta-total').textContent = muestra && !campoCompleto
            ? 'Hallazgos seleccionados' : 'Total Hallazgos';

        let queryTotal = consultarHallazgosPanel('*', { count: 'exact', head: true });
        let queryCerrados = consultarHallazgosPanel('*', { count: 'exact', head: true }).eq('"ESTADO"', 'Cerrado');
        let queryPendientes = consultarHallazgosPanel('*', { count: 'exact', head: true }).eq('"ESTADO"', 'Abierto');

        queryTotal = filtrarAnio(queryTotal);
        queryCerrados = filtrarAnio(queryCerrados);
        queryPendientes = filtrarAnio(queryPendientes);

        const aplicarFiltros = (q, completo = false) => {
            q = q.neq('"ESTADO"', 'Anulado');
            if (evento) q = q.eq('"DESC_EVENTO"', evento);
            if (estado) q = q.eq('"ESTADO"', estado);
            if (gerencia) q = q.eq('"DESC_AREA"', gerencia);
            if (area) q = q.eq('"DESC_SECCION"', area);
            return completo ? aplicarFiltroSeccion(q) : filtrarPanel(q);
        };

        const [resTotal, resCerrados, resPendientes, globalCampo] = await Promise.all([
            aplicarFiltros(queryTotal), aplicarFiltros(queryCerrados), aplicarFiltros(queryPendientes),
            muestra && !campoCompleto ? aplicarFiltros(filtrarAnio(consultarHallazgosPanel('*', { count: 'exact', head: true })), true) : null
        ]);

        for (const resultado of [resTotal, resCerrados, resPendientes, globalCampo]) {
            if (resultado?.error) throw resultado.error;
        }

        const total = resTotal.count || 0;
        document.getElementById('alcance-campo').textContent = globalCampo
            ? `${total} de ${globalCampo.count} en gerencias visibles` : 'Gerencias visibles';
        const cerrados = resCerrados.count || 0;
        const pendientes = resPendientes.count || 0;
        const porcentaje = total > 0 ? ((cerrados / total) * 100).toFixed(2) : 0;

        document.getElementById('stat-total').textContent = total.toLocaleString();
        document.getElementById('stat-cerrados').textContent = cerrados.toLocaleString();
        document.getElementById('stat-pendientes').textContent = pendientes.toLocaleString();

        const elPorcentaje = document.getElementById('stat-porcentaje');
        elPorcentaje.textContent = `${porcentaje}%`;
        const numPct = parseFloat(porcentaje);
        if (numPct < 75) {
            elPorcentaje.className = 'text-2xl sm:text-4xl md:text-5xl font-bold text-red-600 tracking-tight leading-none';
        } else if (numPct < 90) {
            elPorcentaje.className = 'text-2xl sm:text-4xl md:text-5xl font-bold text-amber-500 tracking-tight leading-none';
        } else {
            elPorcentaje.className = 'text-2xl sm:text-4xl md:text-5xl font-bold text-emerald-600 tracking-tight leading-none';
        }

    } catch (error) {
        console.error('❌ Error dashboard:', error.message);
    }
}

// ==========================================
// 9. GRÁFICO
// ==========================================
async function dibujarGrafico() {
    const { anio, evento, estado, gerencia, area } = obtenerFiltros();
    const titulo = document.getElementById('titulo-grafico');
    const subtitulo = document.getElementById('subtitulo-grafico');
    const btnVolver = document.getElementById('btn-volver-grafico');

    if (miGrafico) { miGrafico.destroy(); miGrafico = null; }

    const anioActual = new Date().getFullYear();
    const mesActual = new Date().getMonth() + 1;

    const esAnioActual = parseInt(anio) === anioActual;
    const mesLimite = esAnioActual ? mesActual : 12;
    const sufijoAcum = esAnioActual ? ` (Ene–${nombreMes(mesLimite)})` : '';

    if (!gerencia && !area) {
        modoActualGrafico = 'por-gerencia';
        btnVolver.classList.add('hidden');
        titulo.textContent = `Hallazgos por Gerencia · ${anio}`;
        subtitulo.textContent = `Acumulado${sufijoAcum} · Haz clic en una gerencia para ver sus áreas`;

        let q = consultarHallazgosPanel('"FECHA_ACONTECIMIENTO","ESTADO","DESC_AREA"')

            .neq('"ESTADO"', 'Anulado');
        q = filtrarAnio(q);
        if (evento) q = q.eq('"DESC_EVENTO"', evento);
        if (estado) q = q.eq('"ESTADO"', estado);
        q = filtrarPanel(q);

        const { data, error } = await todasLasFilasHallazgos(q);
        if (error) { console.error(error); return; }

        const porG = {};
        data.forEach(h => {
            const m = parseInt((h.FECHA_ACONTECIMIENTO || '').split('/')[1]);
            if (!m || m > mesLimite) return;
            if (!porG[h.DESC_AREA]) porG[h.DESC_AREA] = { c: 0, p: 0 };
            if (h.ESTADO === 'Cerrado') porG[h.DESC_AREA].c++;
            if (h.ESTADO === 'Abierto') porG[h.DESC_AREA].p++;
        });

        const gerencias = Object.keys(porG).sort();
        pintarGrafico(gerencias, gerencias.map(g => porG[g].c), gerencias.map(g => porG[g].p), false, 'por-gerencia');
        return;
    }

    if (gerencia && !area) {
        modoActualGrafico = 'por-area';
        btnVolver.classList.remove('hidden');
        titulo.textContent = `Hallazgos por Área · ${embellecer(gerencia)}`;
        subtitulo.textContent = `Acumulado${sufijoAcum} · Haz clic en un área para ver su tendencia mensual`;

        let q = consultarHallazgosPanel('"FECHA_ACONTECIMIENTO","ESTADO","DESC_SECCION"')
            .eq('"DESC_AREA"', gerencia)
            .not('"DESC_SECCION"', 'is', null)
            .neq('"ESTADO"', 'Anulado');
        q = filtrarAnio(q);
        if (evento) q = q.eq('"DESC_EVENTO"', evento);
        if (estado) q = q.eq('"ESTADO"', estado);
        q = filtrarPanel(q);

        const { data, error } = await todasLasFilasHallazgos(q);
        if (error) { console.error(error); return; }

        const porA = {};
        data.forEach(h => {
            const m = parseInt((h.FECHA_ACONTECIMIENTO || '').split('/')[1]);
            if (!m || m > mesLimite) return;
            if (!porA[h.DESC_SECCION]) porA[h.DESC_SECCION] = { c: 0, p: 0 };
            if (h.ESTADO === 'Cerrado') porA[h.DESC_SECCION].c++;
            if (h.ESTADO === 'Abierto') porA[h.DESC_SECCION].p++;
        });

        const areas = Object.keys(porA).sort();
        pintarGrafico(areas, areas.map(a => porA[a].c), areas.map(a => porA[a].p), false, 'por-area');
        return;
    }

    if (area) {
        modoActualGrafico = 'mensual';
        btnVolver.classList.remove('hidden');
        titulo.textContent = `Evolución Mensual · ${embellecer(area)}`;
        if (mesSeleccionado !== '') {
            subtitulo.innerHTML = `Acumulado${sufijoAcum} · <span class="text-emerald-700 font-semibold">Filtrado por: ${nombreMes(mesSeleccionado)}</span> · Clic de nuevo para quitar`;
        } else {
            subtitulo.textContent = `Acumulado${sufijoAcum} · Haz clic en un mes para filtrar la tabla`;
        }

        let q = consultarHallazgosPanel('"FECHA_ACONTECIMIENTO","ESTADO"')
            .eq('"DESC_SECCION"', area)
            .neq('"ESTADO"', 'Anulado');
        q = filtrarAnio(q);
        if (gerencia) q = q.eq('"DESC_AREA"', gerencia);
        if (evento) q = q.eq('"DESC_EVENTO"', evento);
        if (estado) q = q.eq('"ESTADO"', estado);
        q = filtrarPanel(q);

        const { data, error } = await todasLasFilasHallazgos(q);
        if (error) { console.error(error); return; }

        const porMes = {};
        for (let i = 1; i <= 12; i++) porMes[i] = { c: 0, p: 0 };
        data.forEach(h => {
            const m = parseInt((h.FECHA_ACONTECIMIENTO || '').split('/')[1]);
            if (!m || m > mesLimite) return;
            if (h.ESTADO === 'Cerrado') porMes[m].c++;
            if (h.ESTADO === 'Abierto') porMes[m].p++;
        });

        const labels = [], dataC = [], dataP = [];
        let sumC = 0, sumP = 0;
        for (let i = 1; i <= mesLimite; i++) {
            sumC += porMes[i].c;
            sumP += porMes[i].p;
            labels.push(MESES_CORTOS[i-1]);
            dataC.push(sumC);
            dataP.push(sumP);
        }
        pintarGrafico(labels, dataC, dataP, true, 'mensual');
        return;
    }
}

function partirTexto(str, maxChars) {
    if (!str) return '';
    const palabras = str.split(' ');
    const lineas = [];
    let lineaActual = '';
    palabras.forEach(p => {
        if ((lineaActual + ' ' + p).trim().length > maxChars && lineaActual !== '') {
            lineas.push(lineaActual.trim());
            lineaActual = p;
        } else {
            lineaActual += ' ' + p;
        }
    });
    if (lineaActual) lineas.push(lineaActual.trim());
    return lineas;
}

function pintarGrafico(labels, dataC, dataP, esAcumulado, modo) {
    const ctx = document.getElementById('grafico-area').getContext('2d');

    const verdeNormal = '#10b981';
    const verdeOscuro = '#047857';
    const rojoNormal = '#ef4444';
    const rojoOscuro = '#b91c1c';

    let bgCArray = Array(labels.length).fill(verdeNormal);
    let bgPArray = Array(labels.length).fill(rojoNormal);

    if (modo === 'mensual' && mesSeleccionado !== '') {
        const idx = mesSeleccionado - 1;
        if (idx >= 0 && idx < labels.length) {
            bgCArray[idx] = verdeOscuro;
            bgPArray[idx] = rojoOscuro;
        }
    }

    miGrafico = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: esAcumulado ? 'Cerrados (Acum.)' : 'Cerrados',
                    data: dataC,
                    backgroundColor: bgCArray,
                    borderRadius: 6,
                    borderSkipped: false,
                    barPercentage: 0.7,
                    categoryPercentage: 0.8
                },
                {
                    label: esAcumulado ? 'Pendientes (Acum.)' : 'Pendientes',
                    data: dataP,
                    backgroundColor: bgPArray,
                    borderRadius: 6,
                    borderSkipped: false,
                    barPercentage: 0.7,
                    categoryPercentage: 0.8
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            onClick: (event, elements) => {
                if (elements.length === 0) return;
                manejarClickBarra(modo, labels[elements[0].index]);
            },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        usePointStyle: true,
                        pointStyle: 'circle',
                        padding: 20,
                        font: { size: 11, weight: '600', family: 'Inter' },
                        color: '#64748b'
                    }
                },
                datalabels: {
                    anchor: 'end',
                    align: 'top',
                    offset: 4,
                    formatter: (v) => v > 0 ? v : '',
                    font: { size: 10, weight: '700', family: 'Inter' },
                    color: '#475569'
                },
                tooltip: {
                    backgroundColor: '#0f172a',
                    padding: 12,
                    titleFont: { size: 12, weight: '600', family: 'Inter' },
                    bodyFont: { size: 12, family: 'Inter' },
                    cornerRadius: 8,
                    displayColors: true,
                    callbacks: {
                        title: (items) => embellecer(labels[items[0].dataIndex])
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { precision: 0, color: '#94a3b8', font: { size: 10, family: 'Inter' } },
                    grid: { color: '#f1f5f9', drawBorder: false },
                    grace: '15%'
                },
                x: {
                    ticks: {
                        autoSkip: false,
                        maxRotation: window.innerWidth < 640 ? 90 : 0,
                        minRotation: window.innerWidth < 640 ? 45 : 0,
                        color: '#64748b',
                        font: { size: window.innerWidth < 640 ? 9 : 10, weight: '500', family: 'Inter' },
                        callback: function(value) {
                            const label = this.getLabelForValue(value);
                            const bonito = embellecer(label);
                            if (window.innerWidth < 640) {
                                if (bonito.length <= 12) return bonito;
                                return partirTexto(bonito, 14);
                            }
                            if (bonito.length <= 15) return bonito;
                            return partirTexto(bonito, 18);
                        }
                    },
                    grid: { display: false }
                }
            }
        }
    });
}

// ==========================================
// 10. CLIC EN BARRAS
// ==========================================
async function manejarClickBarra(modo, label) {
    if (modo === 'por-gerencia') {
        if (!usuarioVeTodo()) return;
        document.getElementById('filtro-gerencia').value = label;
        await actualizarFiltroAreas();
        document.getElementById('filtro-area').value = '';
        mesSeleccionado = '';
    } else if (modo === 'por-area') {
        document.getElementById('filtro-area').value = label;
        mesSeleccionado = '';
    } else if (modo === 'mensual') {
        const mesNum = MESES_CORTOS.indexOf(label) + 1;
        mesSeleccionado = (mesSeleccionado === mesNum) ? '' : mesNum;
        await dibujarGrafico();
        await cargarTabla();
        return;
    }
    await refrescarTodo();
}

document.getElementById('btn-volver-grafico').addEventListener('click', async () => {
    mesSeleccionado = '';
    if (modoActualGrafico === 'mensual') {
        document.getElementById('filtro-area').value = '';
    } else if (modoActualGrafico === 'por-area') {
        if (usuarioVeTodo()) document.getElementById('filtro-gerencia').value = '';
        document.getElementById('filtro-area').value = '';
        await actualizarFiltroAreas();
        if (!usuarioVeTodo()) {
            document.getElementById('filtro-gerencia').value = usuarioActual.gerencia_key;
            if (!usuarioActual.es_gerente && usuarioActual.desc_seccion) {
                document.getElementById('filtro-area').value = usuarioActual.desc_seccion;
            }
        }
    }
    await refrescarTodo();
});

// ==========================================
// 11. TABLA PRINCIPAL
// ==========================================
/* Campana de aviso al jefe: solo para admin y hallazgos abiertos. */
function botonCampanaHTML(h) {
    if (!esAdminReal()) return '';
    if (h.ESTADO !== 'Abierto') return '';
    if (String(h.DESC_EVENTO || '').trim() !== 'Acto Subestandar') return '';
    const seccion = escaparAttr(h.DESC_SECCION || '');
    const codigo = escaparAttr(h.COD_HALLAZGO || '');
    const texto = escaparAttr(h.ACONTECIMIENTO || '');
    return `<button type="button" class="btn-campana" data-notificar="1"
                data-codigo="${codigo}" data-seccion="${seccion}" data-texto="${texto}"
                title="Notificar al jefe de ${seccion}">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                          d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6 6 0 10-12 0v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"></path>
                </svg>
            </button>`;
}

async function cargarTabla() {
    try {
        const { anio, evento, estado, gerencia, area } = obtenerFiltros();
        const offset = (paginaActual - 1) * registrosPorPagina;

        let q = consultarHallazgosPanel('"COD_HALLAZGO","FECHA_ACONTECIMIENTO","DESC_SECCION","ESTADO","DESC_EVENTO","ACONTECIMIENTO","USR_RESPONSABLE","USR_REASIGNADO","MEDIDA","FECHA_CIERRE","USR_CIERRE"', { count: 'exact' })
            .neq('"ESTADO"', 'Anulado');

        q = filtrarAnio(q);

        if (mesSeleccionado !== '') {
            const mesStr = String(mesSeleccionado).padStart(2, '0');
            q = q.like('"FECHA_ACONTECIMIENTO"', `%/${mesStr}/%`);
        }
        if (evento) q = q.eq('"DESC_EVENTO"', evento);
        if (estado) q = q.eq('"ESTADO"', estado);
        if (gerencia) q = q.eq('"DESC_AREA"', gerencia);
        if (area) q = q.eq('"DESC_SECCION"', area);
        if (searchTerm) q = q.ilike('"COD_HALLAZGO"', `%${searchTerm}%`);
        q = filtrarPanel(q);

        const { data, count, error } = await q
            .order('"FECHA_ACONTECIMIENTO"', { ascending: false })
            .range(offset, offset + registrosPorPagina - 1);

        if (error) throw error;

        const idsVisibles = (data || []).map(h => h.COD_HALLAZGO).filter(Boolean);
        if (idsVisibles.length > 0) await cargarImagenesHallazgos(idsVisibles);

        totalRegistros = count || 0;
        totalPaginas = Math.ceil(totalRegistros / registrosPorPagina) || 1;

        document.getElementById('contador-tabla').textContent = totalRegistros.toLocaleString();
        document.getElementById('pagina-actual').textContent = paginaActual;
        document.getElementById('total-paginas').textContent = totalPaginas;
        document.getElementById('btn-prev').disabled = paginaActual <= 1;
        document.getElementById('btn-next').disabled = paginaActual >= totalPaginas;

        const tbody = document.getElementById('tabla-body');
        const cardsContainer = document.getElementById('tabla-cards');

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center py-12 text-slate-400 text-sm">No se encontraron hallazgos</td></tr>`;
            cardsContainer.innerHTML = `<div class="text-center py-12 text-slate-400 text-sm">No se encontraron hallazgos</div>`;
            return;
        }

        const generarBadge = (estado) => {
            if (estado === 'Cerrado') {
                return '<span class="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap"><span class="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>Cerrado</span>';
            } else if (estado === 'Abierto') {
                return '<span class="inline-flex items-center gap-1.5 bg-red-50 text-red-700 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap"><span class="w-1.5 h-1.5 bg-red-500 rounded-full"></span>Abierto</span>';
            }
            return `<span class="inline-flex items-center gap-1.5 bg-slate-100 text-slate-600 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap">${estado || '-'}</span>`;
        };

        tbody.innerHTML = data.map(h => {
            const { anio: anioStr, mes } = parsearFechaHallazgo(h.FECHA_ACONTECIMIENTO);
            const mesStr = mes ? nombreMes(mes) : '';
            return `
                <tr class="row-hover transition">
                    <td class="px-6 py-4 font-semibold text-slate-800 text-xs whitespace-nowrap">${h.COD_HALLAZGO || '-'}</td>
                    <td class="px-6 py-4 text-slate-600 text-xs whitespace-nowrap">${anioStr}</td>
                    <td class="px-6 py-4 text-slate-600 text-xs whitespace-nowrap">${mesStr}</td>
                    <td class="px-6 py-4 whitespace-nowrap">
                    <p class="text-slate-700 text-xs font-medium leading-tight">${escaparHTML(embellecer(h.DESC_SECCION)) || '-'}</p>
                    <p class="text-slate-500 text-[11px] leading-tight mt-0.5">${escaparHTML(h.USR_REASIGNADO || h.USR_RESPONSABLE || '') || ''}</p>
                    </td>
                    <td class="px-6 py-4 whitespace-nowrap">${generarBadge(h.ESTADO)}</td>
                    <td class="px-6 py-4 whitespace-nowrap text-center">${Cierres.boton(h)} ${botonCampanaHTML(h)}</td>
                    <td class="px-6 py-4 text-slate-600 text-xs">${h.ACONTECIMIENTO || '-'}</td>
                </tr>
            `;
        }).join('');

        cardsContainer.innerHTML = data.map(h => {
            const { anio: anioStr, mes } = parsearFechaHallazgo(h.FECHA_ACONTECIMIENTO);
            const mesStr = mes ? nombreMes(mes) : '';
            return `
                <div class="p-4 space-y-2 hover:bg-slate-50 transition">
                    <div class="flex justify-between items-start gap-3">
                        <span class="font-bold text-slate-800 text-sm">${h.COD_HALLAZGO || '-'}</span>
                        ${generarBadge(h.ESTADO)}
                    </div>
                    <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span><strong class="text-slate-700 font-semibold">Año:</strong> ${anioStr || '-'}</span>
                        <span><strong class="text-slate-700 font-semibold">Mes:</strong> ${mesStr || '-'}</span>
                    </div>
                    <div class="text-xs leading-tight">
    <p class="text-slate-700">
        <strong class="text-slate-700 font-semibold">Área:</strong> ${escaparHTML(embellecer(h.DESC_SECCION)) || '-'}
    </p>
    <p class="text-slate-500 text-[11px] mt-0.5 pl-0.5">${escaparHTML(h.USR_REASIGNADO || h.USR_RESPONSABLE || '') || ''}</p>
</div>
                    <p class="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-100 mt-2">
                        ${h.ACONTECIMIENTO || '-'}
                    </p>
                    <div class="flex items-center justify-between pt-2 border-t border-slate-100 mt-2">
                        <span class="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Seguimiento</span>
                        <div class="flex items-center gap-2">
                            ${Cierres.boton(h)}
                            ${botonCampanaHTML(h)}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        // Campanas de aviso (solo admin, solo hallazgos abiertos)
        document.querySelectorAll('#tabla-body button[data-notificar], #tabla-cards button[data-notificar]')
            .forEach(btn => btn.addEventListener('click', (e) => {
                e.stopPropagation();
                notificarHallazgoAlJefe(btn, btn.dataset.codigo, btn.dataset.seccion, btn.dataset.texto);
            }));

    } catch (error) {
        console.error('❌ Error tabla:', error.message);
    }
}

// ==========================================
// 12. EVENTOS
// ==========================================
document.getElementById('btn-prev').addEventListener('click', () => {
    if (paginaActual > 1) { paginaActual--; cargarTabla(); }
});
document.getElementById('btn-next').addEventListener('click', () => {
    if (paginaActual < totalPaginas) { paginaActual++; cargarTabla(); }
});

let timeoutBuscador;
document.getElementById('buscador').addEventListener('input', (e) => {
    clearTimeout(timeoutBuscador);
    timeoutBuscador = setTimeout(() => {
        searchTerm = e.target.value;
        paginaActual = 1;
        cargarTabla();
    }, 500);
});

async function refrescarTodo() {
    paginaActual = 1;
    await cargarDashboard();
    await cargarTabla();
    await dibujarGrafico();
}

document.getElementById('filtro-anio').addEventListener('change', () => { mesSeleccionado = ''; refrescarTodo(); });
document.getElementById('filtro-gerencia').addEventListener('change', async () => { mesSeleccionado = ''; await actualizarFiltroAreas(); refrescarTodo(); });
document.getElementById('filtro-area').addEventListener('change', () => { mesSeleccionado = ''; refrescarTodo(); });

document.getElementById('login-gerencia').addEventListener('change', (e) => {
    cargarPersonasDeGerencia(e.target.value);
});

document.getElementById('btn-login').addEventListener('click', intentarLogin);
document.getElementById('login-password').addEventListener('keypress', (e) => { if (e.key === 'Enter') intentarLogin(); });

const btnHamb = document.getElementById('btn-hamburguesa-login');
const menuAdmin = document.getElementById('menu-admin');
const formNormal = document.getElementById('form-login-normal');
const formAdmin = document.getElementById('form-login-admin');
const formRRLL = document.getElementById('form-login-relaciones');

btnHamb.addEventListener('click', (e) => {
    e.stopPropagation();
    menuAdmin.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
    if (!menuAdmin.contains(e.target) && e.target !== btnHamb && !btnHamb.contains(e.target)) {
        menuAdmin.classList.add('hidden');
    }
});

document.getElementById('btn-modo-admin').addEventListener('click', () => {
    menuAdmin.classList.add('hidden');
    formNormal.classList.add('hidden');
    formRRLL.classList.add('hidden');
    formAdmin.classList.remove('hidden');
    document.getElementById('admin-password').focus();
});

document.getElementById('btn-modo-relaciones').addEventListener('click', () => {
    menuAdmin.classList.add('hidden');
    formNormal.classList.add('hidden');
    formAdmin.classList.add('hidden');
    formRRLL.classList.remove('hidden');
    document.getElementById('relaciones-password').focus();
});

document.getElementById('btn-volver-normal').addEventListener('click', () => {
    formAdmin.classList.add('hidden');
    formRRLL.classList.add('hidden');
    formNormal.classList.remove('hidden');
    document.getElementById('admin-password').value = '';
    document.getElementById('admin-error').classList.add('hidden');
});

document.getElementById('btn-volver-relaciones').addEventListener('click', () => {
    formAdmin.classList.add('hidden');
    formRRLL.classList.add('hidden');
    formNormal.classList.remove('hidden');
    document.getElementById('relaciones-password').value = '';
    document.getElementById('relaciones-error').classList.add('hidden');
});

document.getElementById('btn-login-admin').addEventListener('click', intentarLoginAdmin);
document.getElementById('admin-password').addEventListener('keypress', (e) => { if (e.key === 'Enter') intentarLoginAdmin(); });

document.getElementById('btn-login-relaciones').addEventListener('click', intentarLoginRRLL);
document.getElementById('relaciones-password').addEventListener('keypress', (e) => { if (e.key === 'Enter') intentarLoginRRLL(); });

document.getElementById('btn-logout').addEventListener('click', cerrarSesion);
document.getElementById('btn-logout-relaciones').addEventListener('click', cerrarSesion);

document.getElementById('tab-hallazgos').addEventListener('click', () => cambiarVista('hallazgos'));
document.getElementById('tab-actos').addEventListener('click', () => cambiarVista('actos'));
document.getElementById('tab-condiciones').addEventListener('click', () => cambiarVista('condiciones'));

/* Pestanas dentro de Relaciones Laborales */
document.getElementById('rrll-tab-casos')?.addEventListener('click', () => salirActosEnRRLL());
document.getElementById('rrll-tab-actos')?.addEventListener('click', () => entrarActosEnRRLL());
document.getElementById('btn-rrll-ver-actos')?.addEventListener('click', () => entrarActosEnRRLL());

document.getElementById('subt-tab-indicadores').addEventListener('click', () => cambiarSubVistaActos('indicadores'));
document.getElementById('subt-tab-faltas').addEventListener('click', () => cambiarSubVistaActos('faltas'));


/* ==========================================
   CAMBIAR CONTRASEÑA (Hallazgos AIP)
   ========================================== */
function abrirModalPasswordAIP() {
    if (!usuarioActual) return;
    document.getElementById('aip-pass-actual').value = '';
    document.getElementById('aip-pass-nueva').value = '';
    document.getElementById('aip-pass-repetir').value = '';
    document.getElementById('aip-pass-error').classList.add('hidden');
    const m = document.getElementById('modal-pass-aip');
    m.classList.remove('hidden');
    m.classList.add('flex');
}

function cerrarModalPasswordAIP() {
    const m = document.getElementById('modal-pass-aip');
    m.classList.add('hidden');
    m.classList.remove('flex');
}

async function guardarPasswordAIP() {
    const error = document.getElementById('aip-pass-error');
    const btn = document.getElementById('aip-pass-guardar');
    const actual = document.getElementById('aip-pass-actual').value;
    const nueva = document.getElementById('aip-pass-nueva').value;
    const repetir = document.getElementById('aip-pass-repetir').value;

    const fallar = (msg) => { error.textContent = msg; error.classList.remove('hidden'); };
    error.classList.add('hidden');

    if (!actual || !nueva || !repetir) return fallar('Completa los tres campos.');
    if (nueva.length < 6) return fallar('La nueva contraseña debe tener al menos 6 caracteres.');
    if (nueva !== repetir) return fallar('Las contraseñas nuevas no coinciden.');

    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
        const { data, error: err } = await supabaseClient.rpc('cambiar_password_acceso', {
            p_nombre: usuarioActual.nombre,
            p_actual: actual,
            p_nueva: nueva
        });
        if (err) throw err;
        if (!data) return fallar('La contraseña actual no es correcta.');

        cerrarModalPasswordAIP();
        alert('Tu contraseña se actualizó correctamente.');
    } catch (e) {
        console.error(e);
        fallar('No se pudo cambiar la contraseña.');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar';
    }
}

// ==========================================
// 13. INIT
// ==========================================
async function init() {
    await cargarOpcionesLogin();
    
    const guardado = localStorage.getItem('usuario') || sessionStorage.getItem('usuario');
    const guardadoRRLL = localStorage.getItem('usuarioRRLL') || sessionStorage.getItem('usuarioRRLL');

    let sesionRestaurada = false;

    if (guardado) {
        try {
            const parsed = JSON.parse(guardado);
            // Permitir administradores o usuarios normales
            if (parsed && (parsed.esAdmin === true || parsed.gerencia_key !== undefined)) {
                usuarioActual = parsed;
                if (gestionUsuariosHallazgos) {
                    const { data: perfil } = await supabaseClient.rpc('h_perfil').single();
                    if (!perfil || perfil.nombre !== parsed.nombre || perfil.nombre === NOMBRE_RRLL) {
                        usuarioActual = null;
                        throw Error('Vuelve a iniciar sesión.');
                    }
                    usuarioActual = { ...perfil, esAdmin: perfil.es_admin, tokenHallazgos: parsed.tokenHallazgos };
                }
                sesionRestaurada = true;
                await iniciarDashboard();
            } else {
                localStorage.removeItem('usuario');
                sessionStorage.removeItem('usuario');
            }
        } catch (e) {
            console.error('Error al restaurar sesión AIP:', e);
            if (!sesionRestaurada) {
                localStorage.removeItem('usuario');
                sessionStorage.removeItem('usuario');
            }
        }
    }

    // Si no hay sesión normal, intentar con Relaciones Laborales
    if (!sesionRestaurada && guardadoRRLL) {
        try {
            const parsedRRLL = JSON.parse(guardadoRRLL);
            if (parsedRRLL && parsedRRLL.nombre) {
                usuarioRRLL = parsedRRLL;
                if (sesionNuevaRRLL) {
                    const { data: perfil } = await supabaseClient.rpc('h_perfil').single();
                    if (perfil?.nombre !== NOMBRE_RRLL) {
                        usuarioRRLL = null;
                        throw Error('Vuelve a iniciar sesión.');
                    }
                }
                await iniciarPanelRRLL();
            } else {
                localStorage.removeItem('usuarioRRLL');
                sessionStorage.removeItem('usuarioRRLL');
            }
        } catch (e) {
            console.error('Error al restaurar sesión RRLL:', e);
            localStorage.removeItem('usuarioRRLL');
            sessionStorage.removeItem('usuarioRRLL');
        }
    }
}

// ==========================================
// 14. EXCEL (ADMIN)
// ==========================================
const btnToggleExcel = document.getElementById('btn-toggle-excel');
const excelPanelContent = document.getElementById('excel-panel-content');
const btnCerrarExcel = document.getElementById('btn-cerrar-excel');

if (btnToggleExcel) {
    btnToggleExcel.addEventListener('click', (e) => {
        e.stopPropagation();
        excelPanelContent.classList.toggle('hidden');
    });

    btnCerrarExcel.addEventListener('click', () => {
        excelPanelContent.classList.add('hidden');
    });

    document.addEventListener('click', (e) => {
        if (!excelPanelContent.contains(e.target) && !btnToggleExcel.contains(e.target)) {
            excelPanelContent.classList.add('hidden');
        }
    });
}

function prepararExcelHallazgos(hoja) {
    const campos = {
        COD_HALLAZGO: 'Código', FECHA_REGISTRO: 'Fecha Registro',
        FECHA_ACONTECIMIENTO: 'Fecha Acontecimiento', USR_REGISTRA: 'Registrado Por',
        USR_AUTORIZADO: 'Autorizado Por', PRIORIDAD: 'Prioridad',
        DESC_EVENTO: 'Evento', DESC_EMPRESA: 'Empresa', DESC_AREA: 'Área',
        DESC_SECCION: 'Sección', USR_RESPONSABLE: 'Responsable', USR_REASIGNADO: 'Reasignado',
        ACONTECIMIENTO: 'Acontecimiento', MEDIDA: 'Medida Correctiva',
        NRO_DOC: 'Nro. Documento', TRABAJADOR: 'Trabajador',
        FECHA_CIERRE: 'Fecha Cierre', USR_CIERRE: 'Usuario Cierre',
        ESTADO: 'Estado', DESC_PELIGRO: 'Peligros', DESC_RIESGOS: 'Riesgos'
    };
    const normalizar = valor => String(valor ?? '').trim().normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[\s_.]+/g, ' ');
    const alias = new Map();
    for (const [campo, titulo] of Object.entries(campos)) {
        alias.set(normalizar(campo), campo);
        alias.set(normalizar(titulo), campo);
    }

    if (!hoja?.['!ref']) throw new Error('La primera hoja está vacía.');
    const inicio = XLSX.utils.decode_range(hoja['!ref']).s.r;
    // Leer por posición para detectar encabezados repetidos y conservar el formato visible.
    const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, blankrows: true });
    const indices = new Map();
    const errores = [];
    filas[0].forEach((titulo, i) => {
        const clave = normalizar(titulo);
        // Estos campos pertenecen al sistema y nunca se sobrescriben desde Excel.
        if (['ID', 'CREATED AT', 'DESCRIPCION ACTO'].includes(clave)) return;
        const campo = alias.get(clave);
        if (!campo) {
            if (clave) errores.push('Columna desconocida: ' + titulo);
        } else if (indices.has(campo)) {
            errores.push('Columna repetida: ' + campos[campo]);
        } else {
            indices.set(campo, i);
        }
    });
    const faltantes = Object.keys(campos).filter(c => !indices.has(c));
    if (faltantes.length) errores.push('Faltan columnas: ' + faltantes.map(c => campos[c]).join(', '));
    if (errores.length) throw new Error(errores.join('\n'));

    const codigos = new Map();
    const registros = [];
    for (let i = 1; i < filas.length; i++) {
        const fila = filas[i];
        if (!fila.some(valor => String(valor ?? '').trim())) continue;
        const numero = inicio + i + 1;
        const sinTitulo = fila.findIndex((valor, j) => String(valor ?? '').trim() && !normalizar(filas[0][j]));
        if (sinTitulo !== -1) throw new Error('Datos sin encabezado en ' + XLSX.utils.encode_col(sinTitulo) + numero);
        const codigo = String(fila[indices.get('COD_HALLAZGO')] ?? '').trim();
        if (!codigo) throw new Error('Falta el código en la fila ' + numero);
        if (codigos.has(codigo)) {
            throw new Error(`Código ${codigo} repetido en las filas ${codigos.get(codigo)} y ${numero}.`);
        }
        codigos.set(codigo, numero);
        const registro = {};
        for (const [campo, j] of indices) registro[campo] = fila[j] ?? null;
        registro.COD_HALLAZGO = codigo;
        registros.push(registro);
    }
    if (!registros.length) throw new Error('La primera hoja no contiene registros.');
    return registros;
}

document.getElementById('btnSubirExcel').addEventListener('click', async () => {
    if (!puedeSubirExcel()) {
        alert("⛔ Solo los administradores pueden subir el Excel.");
        return;
    }

    const fileInput = document.getElementById('inputExcel');
    const file = fileInput.files[0];

    if (!file) {
        alert("⚠️ Por favor selecciona un archivo Excel primero.");
        return;
    }

    const btn = document.getElementById('btnSubirExcel');
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Procesando...';
    btn.classList.add('opacity-70', 'cursor-not-allowed');

    let etapa = 'No se pudo leer el Excel';
    try {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        etapa = 'Revisa la primera hoja del Excel';
        const registros = prepararExcelHallazgos(workbook.Sheets[workbook.SheetNames[0]]);
        etapa = 'Error al actualizar Hallazgos';
        const { error } = await supabaseClient.from('hallazgos')
            .upsert(registros, { onConflict: 'COD_HALLAZGO', ignoreDuplicates: false });
        if (error) throw error;

        etapa = 'Datos guardados. No se pudo refrescar la vista';
        campoCompleto = false;
        Cierres.invalidar();
        await window.invalidarCondiciones?.(vistaActual === 'condiciones');
        fileInput.value = '';
        excelPanelContent.classList.add('hidden');
        actosTodosCache = null;
        await refrescarTodo();
        if (vistaActual === 'actos') {
            if (subVistaActos === 'faltas') cargarRankingFaltas();
            else cargarActosInseguros();
        }
        alert(`✅ Base de datos actualizada. Se procesaron ${registros.length} registros.`);
    } catch (err) {
        alert(`❌ ${etapa}:\n${err.message || err}`);
    } finally {
        btn.disabled = false;
        btn.textContent = textoOriginal;
        btn.classList.remove('opacity-70', 'cursor-not-allowed');
    }
});

// ==========================================
// 15. FOTOS DE HALLAZGOS
// ==========================================
let imagenesHallazgosCache = [];
const hallazgosConFotosConsultados = new Set();
let fotosHallazgoCtx = { hallazgoId: null };
let realtimeFotosActivo = false;

function contarFotosHallazgo(id) {
    return imagenesHallazgosCache.filter(i => i.hallazgo_id === id).length;
}

function urlFotoHallazgo(path) {
    const { data } = supabaseClient.storage.from('hallazgos-fotos').getPublicUrl(path);
    return data.publicUrl;
}

function botonFotosHallazgoHTML(hallazgoId) {
    const total = contarFotosHallazgo(hallazgoId);
    return `
        <button type="button"
                class="btn-fotos-hallazgo ${total > 0 ? 'tiene-fotos' : ''}"
                data-hallazgo-id="${escaparAttr(hallazgoId)}"
                aria-haspopup="dialog" title="Fotos iniciales, compromisos y evidencias de cierre">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path>
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"></path>
            </svg>
            <span>${total}</span> · Ver detalle
        </button>
    `;
}

async function cargarImagenesHallazgos(idsHallazgos) {
    const idsNuevos = (idsHallazgos || []).filter(id => id && !hallazgosConFotosConsultados.has(id));
    if (idsNuevos.length === 0) return;

    const { data, error } = await supabaseClient
        .from('imagenes_hallazgos')
        .select('id, hallazgo_id, storage_path, nombre, subido_por, created_at, destacada')
        .in('hallazgo_id', idsNuevos);

    if (error) { console.error('Error cargando fotos:', error); return; }

    idsNuevos.forEach(id => hallazgosConFotosConsultados.add(id));
    (data || []).forEach(img => {
        if (!imagenesHallazgosCache.some(i => i.id === img.id)) {
            imagenesHallazgosCache.push(img);
        }
    });
}

function actualizarContadoresFotosEnTabla() {
    document.querySelectorAll('.btn-fotos-hallazgo').forEach(btn => {
        const id = btn.dataset.hallazgoId;
        if (!id) return;
        const total = contarFotosHallazgo(id);
        btn.classList.toggle('tiene-fotos', total > 0);
        const span = btn.querySelector('span');
        if (span) span.textContent = total;
    });
}

async function comprimirImagenHallazgo(file, tipo = file.type === 'image/png' ? 'image/png' : 'image/jpeg') {
    const url = URL.createObjectURL(file);
    const canvas = document.createElement('canvas');
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (tipo === 'image/jpeg') {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0);
        const copia = await new Promise(resolve => canvas.toBlob(resolve, tipo, 0.82));
        if (copia?.size && copia.type === tipo && (copia.size < file.size || file.type !== tipo)) {
            return copia;
        }
        if (file.type === tipo) return file;
        throw Error('No se pudo convertir la foto al formato de destino.');
    } finally {
        canvas.width = canvas.height = 0;
        URL.revokeObjectURL(url);
    }
}

function abrirModalFotosHallazgo(hallazgoId) {
    fotosHallazgoCtx = { hallazgoId, fotoId: null };
    document.getElementById('foto-hallazgo-input').value = '';
    renderFotosHallazgoModal();
    const m = document.getElementById('modal-fotos-hallazgo');
    m.classList.remove('hidden');
    m.classList.add('flex');
    setTimeout(() => m.focus(), 50);
}

function cerrarModalFotosHallazgo() {
    const m = document.getElementById('modal-fotos-hallazgo');
    m.classList.add('hidden');
    m.classList.remove('flex');
    fotosHallazgoCtx.hallazgoId = null;
}

function controlesFotos(indiceFoto, totalFotos) {
    return totalFotos > 1 ? `
    <button type="button" class="acto-foto-nav acto-foto-prev" data-dir="-1" aria-label="Foto anterior">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7"/></svg>
    </button>
    <button type="button" class="acto-foto-nav acto-foto-next" data-dir="1" aria-label="Foto siguiente">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>
    </button>
    <span class="acto-foto-contador" data-contador aria-live="polite">${indiceFoto + 1} / ${totalFotos}</span>
` : '';
}

function renderFotosHallazgoModal() {
    const hallazgoId = fotosHallazgoCtx.hallazgoId;
    if (!hallazgoId) return;

    const fotos = imagenesHallazgosCache.filter(i => i.hallazgo_id === hallazgoId);
    const grid = document.getElementById('fotos-hallazgo-grid');
    const info = document.getElementById('modal-fotos-info');
    const toolbar = document.getElementById('fotos-hallazgo-toolbar');

    toolbar.classList.toggle('hidden', !esAdminReal());

    info.textContent = fotos.length === 0
        ? 'Sin fotos'
        : `${fotos.length} foto${fotos.length > 1 ? 's' : ''}`;

    if (fotos.length === 0) {
        grid.innerHTML = `
            <div class="col-span-full text-center py-12 text-slate-400">
                <svg class="w-12 h-12 mx-auto mb-3 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                          d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
                </svg>
                <p class="text-sm">No hay fotos cargadas</p>
            </div>`;
        return;
    }

    const actual = fotos.findIndex(f => f.id === fotosHallazgoCtx.fotoId);
    const indice = actual < 0 ? 0 : actual;
    const foto = fotos[indice];
    fotosHallazgoCtx.fotoId = foto.id;
    const url = escaparAttr(urlFotoHallazgo(foto.storage_path));
    grid.innerHTML = `
        <div class="foto-inicial">
            <img src="${url}" alt="Foto ${indice + 1} del hallazgo ${escaparAttr(hallazgoId)}"
                 decoding="async" class="cursor-zoom-in" data-lightbox-url="${url}">
            ${controlesFotos(indice, fotos.length)}
            ${esAdminReal() ? `
                <button type="button"
                        class="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-900/70 hover:bg-red-600 text-white flex items-center justify-center text-xs backdrop-blur-sm transition"
                        data-delete-id="${escaparAttr(foto.id)}"
                        data-delete-path="${escaparAttr(foto.storage_path)}"
                        aria-label="Eliminar foto actual" title="Eliminar foto actual">✕</button>
            ` : ''}
        </div>`;
}

function cambiarFotoHallazgo(paso) {
    const fotos = imagenesHallazgosCache.filter(f => f.hallazgo_id === fotosHallazgoCtx.hallazgoId);
    if (fotos.length < 2) return;
    const actual = fotos.findIndex(f => f.id === fotosHallazgoCtx.fotoId);
    fotosHallazgoCtx.fotoId = fotos[(actual + paso + fotos.length) % fotos.length].id;
    renderFotosHallazgoModal();
    document.querySelector(`#fotos-hallazgo-grid [data-dir="${paso}"]`)?.focus({ preventScroll: true });
}

document.getElementById('fotos-hallazgo-grid').addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    cambiarFotoHallazgo(e.key === 'ArrowLeft' ? -1 : 1);
});

document.getElementById('fotos-hallazgo-grid').addEventListener('click', (e) => {
    const flecha = e.target.closest('button[data-dir]');
    if (flecha) return cambiarFotoHallazgo(Number(flecha.dataset.dir));
    const img = e.target.closest('img[data-lightbox-url]');
    if (img) return abrirLightboxHallazgo(img.dataset.lightboxUrl);
    const btn = e.target.closest('button[data-delete-id]');
    if (btn) return eliminarFotoHallazgo(btn.dataset.deleteId, btn.dataset.deletePath);
});

// Compartir los mismos controles con la galería de Actos Inseguros.
const panelFotos = document.getElementById('fotos-hallazgo-panel');
const origenFotos = panelFotos.parentElement;
const visorFotos = document.getElementById('lightbox-hallazgo');
const origenVisor = visorFotos.parentElement;
const dialogoDetalle = document.getElementById('c-detalle');

async function integrarFotosHallazgo(id) {
    fotosHallazgoCtx = { hallazgoId: id, fotoId: null };
    document.getElementById('foto-hallazgo-input').value = '';
    document.getElementById('c-iniciales').append(panelFotos);
    dialogoDetalle.append(visorFotos);
    renderFotosHallazgoModal();
    await cargarImagenesHallazgos([id]);
    if (dialogoDetalle.open && fotosHallazgoCtx.hallazgoId === id) {
        renderFotosHallazgoModal();
        actualizarContadoresFotosEnTabla();
    }
}

dialogoDetalle.addEventListener('cancel', e => {
    if (!visorFotos.classList.contains('hidden')) {
        e.preventDefault();
        cerrarLightboxHallazgo();
    }
});
dialogoDetalle.addEventListener('close', () => {
    if (dialogoDetalle.open) return;
    cerrarLightboxHallazgo();
    origenVisor.append(visorFotos);
    origenFotos.append(panelFotos);
    fotosHallazgoCtx.hallazgoId = null;
});

function abrirLightboxHallazgo(url) {
    document.getElementById('lightbox-hallazgo-img').src = url;
    const lb = document.getElementById('lightbox-hallazgo');
    lb.classList.remove('hidden');
    lb.classList.add('flex');
}
function cerrarLightboxHallazgo() {
    const lb = document.getElementById('lightbox-hallazgo');
    lb.classList.add('hidden');
    lb.classList.remove('flex');
    document.getElementById('lightbox-hallazgo-img').src = '';
}
document.getElementById('lightbox-hallazgo').addEventListener('click', cerrarLightboxHallazgo);

document.getElementById('btn-subir-foto-hallazgo').addEventListener('click', () => {
    if (!esAdminReal()) return;
    document.getElementById('foto-hallazgo-input').click();
});

async function subirArchivoFoto(file) {
    if (!esAdminReal()) return;
    if (!file) return;
    if (!file.type.startsWith('image/')) { alert('Solo se permiten imágenes.'); return; }

    const hallazgoId = fotosHallazgoCtx.hallazgoId;
    if (!hallazgoId) return;

    const btn = document.getElementById('btn-subir-foto-hallazgo');
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Subiendo…';

    try {
        const blob = await comprimirImagenHallazgo(file);
        const path = `${hallazgoId}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;

        const { error: errUp } = await supabaseClient.storage
            .from('hallazgos-fotos')
            .upload(path, blob, { cacheControl: '31536000', upsert: false, contentType: blob.type });
        if (errUp) throw errUp;

        const esLaPrimera = contarFotosHallazgo(hallazgoId) === 0;

        const { error: errIns } = await supabaseClient
            .from('imagenes_hallazgos')
            .insert({
                hallazgo_id: hallazgoId,
                nombre: file.name || `pegada-${Date.now()}.jpg`,
                storage_path: path,
                subido_por: usuarioActual?.nombre || null,
                destacada: esLaPrimera
            });

        if (errIns) {
            await supabaseClient.storage.from('hallazgos-fotos').remove([path]);
            throw errIns;
        }

        hallazgosConFotosConsultados.delete(hallazgoId);
        await cargarImagenesHallazgos([hallazgoId]);
        renderFotosHallazgoModal();
        actualizarContadoresFotosEnTabla();
        if (vistaActual === 'actos' && subVistaActos === 'indicadores') renderGridActos();

    } catch (err) {
        console.error(err);
        alert('No se pudo subir la foto.');
    } finally {
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

document.getElementById('foto-hallazgo-input').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const f of files) await subirArchivoFoto(f);
});

document.addEventListener('paste', async (e) => {
    const modal = document.getElementById('modal-fotos-hallazgo');
    if (!dialogoDetalle.open && modal.classList.contains('hidden')) return;
    if (!esAdminReal()) return;
    if (!fotosHallazgoCtx.hallazgoId) return;

    const items = (e.clipboardData && e.clipboardData.items) || [];
    const files = [];
    for (const it of items) {
        if (it.kind === 'file' && it.type.startsWith('image/')) {
            const f = it.getAsFile();
            if (f) files.push(f);
        }
    }
    if (files.length === 0) return;
    e.preventDefault();
    for (const f of files) await subirArchivoFoto(f);
});

async function eliminarFotoHallazgo(fotoId, storagePath) {
    if (!esAdminReal()) return;
    if (!confirm('¿Eliminar esta foto?')) return;

    const { error: errDel } = await supabaseClient.storage
        .from('hallazgos-fotos').remove([storagePath]);
    if (errDel) { console.error(errDel); alert('No se pudo eliminar el archivo.'); return; }

    await supabaseClient.from('imagenes_hallazgos').delete().eq('id', fotoId);

    imagenesHallazgosCache = imagenesHallazgosCache.filter(i => i.id !== fotoId);
    renderFotosHallazgoModal();
    actualizarContadoresFotosEnTabla();
    if (vistaActual === 'actos' && subVistaActos === 'indicadores') renderGridActos();
}

function suscribirRealtimeFotosHallazgos() {
    if (realtimeFotosActivo) return;
    realtimeFotosActivo = true;

    supabaseClient
        .channel('imagenes_hallazgos_rt')
        .on('postgres_changes',
            { event: '*', schema: 'public', table: 'imagenes_hallazgos' },
            (payload) => {
                if (payload.eventType === 'INSERT' && payload.new) {
                    if (!imagenesHallazgosCache.some(i => i.id === payload.new.id)) {
                        imagenesHallazgosCache.push(payload.new);
                    }
                    hallazgosConFotosConsultados.add(payload.new.hallazgo_id);
                } else if (payload.eventType === 'UPDATE' && payload.new) {
                    const idx = imagenesHallazgosCache.findIndex(i => i.id === payload.new.id);
                    if (idx >= 0) imagenesHallazgosCache[idx] = payload.new;
                    else imagenesHallazgosCache.push(payload.new);
                } else if (payload.eventType === 'DELETE' && payload.old) {
                    imagenesHallazgosCache = imagenesHallazgosCache.filter(i => i.id !== payload.old.id);
                }
                actualizarContadoresFotosEnTabla();
                if (fotosHallazgoCtx.hallazgoId) {
                    renderFotosHallazgoModal();
                }
                if (vistaActual === 'actos' && subVistaActos === 'indicadores') renderGridActos();
            })
        .subscribe();
}

// ==========================================
// 16. ACTOS INSEGUROS
// ==========================================
let actosTodosCache = null;
let actosDelMesCache = [];
let editarActoCtx = { hallazgoId: null };
const MOSTRAR_MEDIDA_DISCIPLINARIA = false;

async function cargarActosInseguros() {
    await cargarKPIActos();
    await cargarActosDelMes(mesActosSeleccionado);
}

function aplicarVisibilidadMesesKPI() {
    const hoy = new Date();
    const anioHoy = hoy.getFullYear();
    const mesHoy  = hoy.getMonth() + 1;

    const mesLimite = anioHoy === anioActosSeleccionado ? mesHoy : 12;

    for (let i = 1; i <= 12; i++) {
        const mostrar = i <= mesLimite;
        const th = document.querySelector(`[data-kpi-mes="${i}"]`);
        if (th) th.style.display = mostrar ? '' : 'none';
        document.querySelectorAll(`[data-kpi$="-${i}"]`).forEach(td => {
            td.style.display = mostrar ? '' : 'none';
        });
    }
}

async function cargarKPIActos() {
    const periodo = anioActosSeleccionado;
    const consulta = consultarHallazgosVisibles('"FECHA_ACONTECIMIENTO","ESTADO"')
        .eq('"DESC_EVENTO"', 'Acto Subestandar')
        .neq('"ESTADO"', 'Anulado');
    const { data, error } = await todasLasFilasHallazgos(filtrarAnio(consulta, periodo));

    if (error) { console.error('Error KPI actos:', error); return; }

    if (periodo !== anioActosSeleccionado) return;
    document.getElementById('kpi-identificados').textContent = 'Hallazgos identificados ' + periodo;
    document.getElementById('kpi-cerrados').textContent = 'Hallazgos cerrados ' + periodo;
    aplicarVisibilidadMesesKPI();

    const result = {
        identificados:   Array(12).fill(0),
        cerrados:   Array(12).fill(0),
        pct:        Array(12).fill(0)
    };

    (data || []).forEach(h => {
        const { anio, mes } = parsearFechaHallazgo(h.FECHA_ACONTECIMIENTO);
        if (!anio || !mes) return;
        const idx = mes - 1;
        if (anio === String(periodo)) {
            result.identificados[idx]++;
            if (h.ESTADO === 'Cerrado') result.cerrados[idx]++;
        }
    });

    for (let i = 0; i < 12; i++) {
        result.pct[i] = result.identificados[i] > 0
            ? (result.cerrados[i] / result.identificados[i]) * 100
            : 0;
    }

    for (let i = 1; i <= 12; i++) {
        setKpiText(`iden-${i}`, result.identificados[i-1]);
        setKpiText(`cerr-${i}`, result.cerrados[i-1]);
        setKpiText(`pct-${i}`, result.pct[i-1].toFixed(1) + '%');
    }

    const totalIden = result.identificados.reduce((a,b) => a+b, 0);
    const totalCerr = result.cerrados.reduce((a,b) => a+b, 0);
    const totalPct = totalIden > 0 ? (totalCerr / totalIden) * 100 : 0;

    setKpiText('iden-total', totalIden);
    setKpiText('cerr-total', totalCerr);
    setKpiText('pct-total', totalPct.toFixed(1) + '%');
}

function setKpiText(key, valor) {
    const el = document.querySelector(`[data-kpi="${key}"]`);
    if (el) el.textContent = valor;
}

async function cargarActosDelMes(mes) {
    const periodo = anioActosSeleccionado;
    if (!actosTodosCache) {
        const { data, error } = await todasLasFilasHallazgos(filtrarAnio(consultarHallazgosVisibles('"COD_HALLAZGO","FECHA_ACONTECIMIENTO","DESC_SECCION","ACONTECIMIENTO","descripcion_acto"')
            .eq('"DESC_EVENTO"', 'Acto Subestandar')
            .neq('"ESTADO"', 'Anulado')
            .order('"FECHA_ACONTECIMIENTO"', { ascending: true }), periodo));
        if (periodo !== anioActosSeleccionado) return;

        if (error) {
            console.error('Error cargando actos:', error);
            document.getElementById('grid-actos').innerHTML =
                `<div class="col-span-full text-center py-12 text-red-500 text-sm">Error: ${error.message}</div>`;
            return;
        }
        actosTodosCache = data || [];
    }

    actosDelMesCache = actosTodosCache.filter(a => {
        const { anio, mes: m } = parsearFechaHallazgo(a.FECHA_ACONTECIMIENTO);
        return anio === String(anioActosSeleccionado) && m === mes;
    });

    const ids = actosDelMesCache.map(a => a.COD_HALLAZGO).filter(Boolean);
    if (ids.length > 0) {
        await cargarImagenesHallazgos(ids);
        await cargarMedidasRRLLDeActos(ids);
    }

    renderGridActos();
}


/* Trae la medida disciplinaria registrada en Relaciones Laborales para cada acto. */
async function cargarMedidasRRLLDeActos(ids) {
    const faltantes = (ids || [])
        .map(String)
        .filter(id => id && !medidasRRLLPorHallazgo.has(id));
    if (faltantes.length === 0) return;

    const { data, error } = await supabaseClient
        .from('relaciones_casos')
        .select('hallazgo_id, medida_disciplinaria, dias_suspension, afecta_incentivos')
        .in('hallazgo_id', faltantes);

    if (error) { console.error('Error cargando medidas disciplinarias:', error); return; }

    faltantes.forEach(id => medidasRRLLPorHallazgo.set(id, null));
    (data || []).forEach(r => {
        if (r.hallazgo_id != null) medidasRRLLPorHallazgo.set(String(r.hallazgo_id), r);
    });
}

function textoMedidaDisciplinaria(codigo) {
    const caso = medidasRRLLPorHallazgo.get(String(codigo));
    if (!caso || !caso.medida_disciplinaria) return { texto: 'Sin amonestación', clase: 'text-slate-500' };

    if (caso.medida_disciplinaria === 'Suspensión') {
        const dias = caso.dias_suspension || 0;
        return { texto: 'Suspensión' + (dias ? ` (${dias} día${dias === 1 ? '' : 's'})` : ''), clase: 'text-red-600' };
    }
    if (caso.medida_disciplinaria === 'Amonestación') {
        const extra = caso.afecta_incentivos ? ' (afecta incentivos)' : '';
        return { texto: 'Amonestación' + extra, clase: 'text-amber-600' };
    }
    return { texto: caso.medida_disciplinaria, clase: 'text-slate-700' };
}

function renderGridActos() {
    const cont = document.getElementById('grid-actos');
    if (!cont) return;

    if (actosDelMesCache.length === 0) {
        cont.innerHTML = `<div class="col-span-full text-center py-12 text-slate-400 text-sm">No hay actos inseguros registrados en ${nombreMes(mesActosSeleccionado)} ${anioActosSeleccionado}.</div>`;
        return;
    }

    const admin = esAdminReal();
    cont.innerHTML = '';

    actosDelMesCache.forEach(acto => {
        const codigo = acto.COD_HALLAZGO;
        const fotosActo = imagenesHallazgosCache.filter(i => i.hallazgo_id === codigo);
        const totalFotos = fotosActo.length;
        let indiceFoto = 0;
        if (totalFotos > 0) {
            const iDestacada = fotosActo.findIndex(f => f.destacada === true);
            indiceFoto = iDestacada >= 0 ? iDestacada : 0;
        }
        const foto = totalFotos > 0 ? fotosActo[indiceFoto] : null;
        const url = foto ? urlFotoHallazgo(foto.storage_path) : null;
        const texto = acto.descripcion_acto || acto.ACONTECIMIENTO || '(Sin descripción)';
        const medida = textoMedidaDisciplinaria(codigo);

        const card = document.createElement('div');
        card.className = 'acto-card';
        card.dataset.hallazgoId = codigo;

        card.innerHTML = `
            <div class="acto-card-foto" data-foto-url="${url ? escaparAttr(url) : ''}">
                ${url
                    ? `<img src="${escaparAttr(url)}" alt="${escaparAttr(codigo)}" loading="lazy" decoding="async">`
                    : `<div class="w-full h-full flex items-center justify-center text-slate-300">
                          <svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                                    d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path>
                          </svg>
                       </div>`
                }
                ${controlesFotos(indiceFoto, totalFotos)}
                ${admin ? `
                    <button type="button" class="acto-card-btn-edit" data-action="fotos" title="Gestionar fotos">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                                  d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path>
                        </svg>
                    </button>
                ` : ''}
            </div>
            <div class="p-3 sm:p-4">
                <p class="text-[10px] font-bold text-emerald-700 tracking-wider uppercase mb-1">${escaparHTML(codigo)}</p>
                <p class="acto-card-hint-editable text-xs text-slate-700 leading-relaxed"
                   data-action="${admin ? 'editar' : 'nada'}"
                   data-hallazgo-id="${escaparAttr(codigo)}">${escaparHTML(texto)}</p>
                                ${MOSTRAR_MEDIDA_DISCIPLINARIA ? `
                <p class="text-[11px] mt-2 pt-2 border-t border-slate-100">
                    <span class="font-semibold text-slate-500">Medida disciplinaria:</span>
                    <span class="font-bold ${medida.clase}">${escaparHTML(medida.texto)}</span>
                </p>
                ` : ''}
            </div>
        `;

        card.querySelector('.acto-card-foto').addEventListener('click', (e) => {
            if (e.target.closest('[data-action="fotos"]')) return;
            if (e.target.closest('.acto-foto-nav')) return;
            const actual = e.currentTarget.dataset.fotoUrl;
            if (actual) abrirLightboxHallazgo(actual);
        });

        if (totalFotos > 1) {
            const contenedor = card.querySelector('.acto-card-foto');
            const imgEl = contenedor.querySelector('img');
            const contador = contenedor.querySelector('[data-contador]');
            let idx = indiceFoto;

            const pintarFoto = () => {
                const f = fotosActo[idx];
                if (!f) return;
                const nueva = urlFotoHallazgo(f.storage_path);
                if (imgEl) imgEl.src = nueva;
                contenedor.dataset.fotoUrl = nueva;
                if (contador) contador.textContent = (idx + 1) + ' / ' + totalFotos;
            };

            card.querySelectorAll('.acto-foto-nav').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const dir = Number(btn.dataset.dir) || 1;
                    idx = (idx + dir + totalFotos) % totalFotos;
                    pintarFoto();
                });
            });
        }

        const btnFotos = card.querySelector('[data-action="fotos"]');
        if (btnFotos) {
            btnFotos.addEventListener('click', (e) => {
                e.stopPropagation();
                abrirModalFotosHallazgo(codigo);
            });
        }

        const pTexto = card.querySelector('[data-action="editar"]');
        if (pTexto) {
            pTexto.addEventListener('click', () => abrirModalEditarActo(codigo, texto));
        }

        const btnNotificar = card.querySelector('[data-action="notificar"]');
        if (btnNotificar) {
            btnNotificar.addEventListener('click', (e) => {
                e.stopPropagation();
                notificarHallazgoAlJefe(btnNotificar, codigo, acto.DESC_SECCION, acto.descripcion_acto || acto.ACONTECIMIENTO);
            });
        }

        cont.appendChild(card);
    });
}

/* ==========================================================
   NOTIFICAR AL JEFE (solo admin)
   Envía la alarma push al jefe del departamento del hallazgo.
   El jefe recibe en los celulares donde haya iniciado sesión.
   ========================================================== */
/* Variable global para guardar qué botón se presionó y sus datos */
let ctxNotificacion = { boton: null, codigo: '', seccion: '', texto: '' };

async function notificarHallazgoAlJefe(boton, codigo, seccionRaw, textoRaw) {
    if (!esAdminReal()) return;

    const seccion = String(seccionRaw || '').replace(/\s+/g, ' ').trim();
    if (!seccion) {
        alert('Este hallazgo no tiene departamento (DESC_SECCION). No se puede notificar a nadie.');
        return;
    }

    // Guardamos los datos para usarlos si el usuario confirma
    ctxNotificacion = { boton, codigo, seccion, texto: textoRaw };

    // Rellenamos la ventana modal
    document.getElementById('modal-notif-seccion').textContent = `"${seccion}"`;
    document.getElementById('modal-notif-codigo').textContent = codigo;

    // Mostramos la ventana modal
    const modal = document.getElementById('modal-confirmar-notificacion');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

async function ejecutarNotificacion() {
    const { boton, codigo, seccion, texto: textoRaw } = ctxNotificacion;
    if (!boton) return;

    // Cerramos la ventana modal
    const modal = document.getElementById('modal-confirmar-notificacion');
    modal.classList.add('hidden');
    modal.classList.remove('flex');

    const texto = String(textoRaw || '').substring(0, 140);
    const contenidoOriginal = boton.innerHTML;
    boton.disabled = true;
    boton.textContent = '...';

    try {
        const resp = await fetch(PUSH_URL_FN, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: '⚠️ ACTO INSEGURO ABIERTO',
                body: `${seccion} · ${codigo}${texto ? '\n' + texto : ''}`,
                userId: 'jefe:' + seccion
            })
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.ok) throw new Error(data.error || ('HTTP ' + resp.status));

        if (!data.total_subs) {
            alert(`No se pudo entregar.\n\nNingún jefe de "${seccion}" tiene la app registrada todavía.\nPídele que abra Hallazgos e inicie sesión una vez con su usuario.`);
        } else {
            boton.classList.add('enviada');
            setTimeout(() => boton.classList.remove('enviada'), 3000);
            alert(`✅ Alarma enviada al jefe de "${seccion}".\n\nDispositivos notificados: ${data.fcm_enviados || 0}`);
        }
    } catch (err) {
        console.error('[notificar]', err);
        alert('❌ No se pudo enviar la alarma: ' + (err.message || err));
    } finally {
        boton.disabled = false;
        boton.innerHTML = contenidoOriginal;
        ctxNotificacion = { boton: null, codigo: '', seccion: '', texto: '' };
    }
}

/* Enlazar los botones del modal (esto va suelto en el archivo, no dentro de otra función) */
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btn-cancelar-notificacion')?.addEventListener('click', () => {
        document.getElementById('modal-confirmar-notificacion').classList.add('hidden');
        document.getElementById('modal-confirmar-notificacion').classList.remove('flex');
    });
    document.getElementById('btn-confirmar-notificacion')?.addEventListener('click', ejecutarNotificacion);
});

function obtenerFotoDestacada(hallazgoId) {
    const fotos = imagenesHallazgosCache.filter(i => i.hallazgo_id === hallazgoId);
    if (fotos.length === 0) return null;
    const destacada = fotos.find(f => f.destacada === true);
    return destacada || fotos[0];
}

// ==========================================
// 17. MODAL EDITAR TEXTO + FALTAS
// ==========================================
let catalogoFaltasCache = [];
let faltasDelActoActual = [];

async function abrirModalEditarActo(hallazgoId, textoActual) {
    if (!esAdminReal()) return;
    editarActoCtx.hallazgoId = hallazgoId;
    document.getElementById('editar-acto-texto').value = textoActual || '';

    if (catalogoFaltasCache.length === 0) await cargarCatalogoFaltas();

    faltasDelActoActual = await cargarFaltasDelActo(hallazgoId);
    renderChipsFaltas();

    const inp = document.getElementById('falta-buscar');
    inp.value = '';
    document.getElementById('falta-sugerencias').classList.add('hidden');

    const m = document.getElementById('modal-editar-acto');
    m.classList.remove('hidden');
    m.classList.add('flex');
    setTimeout(() => document.getElementById('editar-acto-texto').focus(), 50);
}

function cerrarModalEditarActo() {
    const m = document.getElementById('modal-editar-acto');
    m.classList.add('hidden');
    m.classList.remove('flex');
    editarActoCtx.hallazgoId = null;
    faltasDelActoActual = [];
}

document.getElementById('btn-guardar-acto').addEventListener('click', async () => {
    if (!esAdminReal()) return;
    const hallazgoId = editarActoCtx.hallazgoId;
    if (!hallazgoId) return;

    const nuevoTexto = document.getElementById('editar-acto-texto').value.trim();

    const { error } = await supabaseClient
        .from('hallazgos')
        .update({ descripcion_acto: nuevoTexto || null })
        .eq('COD_HALLAZGO', hallazgoId);

    if (error) {
        console.error(error);
        alert('No se pudo guardar el texto.');
        return;
    }

    const acto = actosDelMesCache.find(a => a.COD_HALLAZGO === hallazgoId);
    if (acto) acto.descripcion_acto = nuevoTexto || null;
    if (actosTodosCache) {
        const a2 = actosTodosCache.find(a => a.COD_HALLAZGO === hallazgoId);
        if (a2) a2.descripcion_acto = nuevoTexto || null;
    }

    cerrarModalEditarActo();
    renderGridActos();
});

async function cargarCatalogoFaltas() {
    const { data, error } = await supabaseClient
        .from('catalogo_faltas')
        .select('id, nombre')
        .eq('activo', true)
        .order('nombre');
    if (error) { console.error(error); return; }
    catalogoFaltasCache = data || [];
}

function buscarFaltas(query) {
    const q = normalizarTexto(query || '');
    const base = q
        ? catalogoFaltasCache.filter(f => normalizarTexto(f.nombre).includes(q))
        : catalogoFaltasCache;
    return base.slice(0, 30);
}

async function cargarFaltasDelActo(hallazgoId) {
    const { data, error } = await supabaseClient
        .from('hallazgo_faltas')
        .select('falta_id, catalogo_faltas(id, nombre)')
        .eq('hallazgo_id', hallazgoId);
    if (error) { console.error(error); return []; }
    return (data || []).map(d => ({
        falta_id: d.falta_id,
        nombre: d.catalogo_faltas?.nombre || `Falta #${d.falta_id}`
    }));
}

async function agregarFaltaAlActo(hallazgoId, faltaId) {
    const { error } = await supabaseClient
        .from('hallazgo_faltas')
        .insert({ hallazgo_id: hallazgoId, falta_id: faltaId });
    if (error && !String(error.message || '').includes('duplicate')) {
        console.error(error); return false;
    }
    return true;
}

async function quitarFaltaDelActo(hallazgoId, faltaId) {
    const { error } = await supabaseClient
        .from('hallazgo_faltas')
        .delete()
        .eq('hallazgo_id', hallazgoId)
        .eq('falta_id', faltaId);
    if (error) { console.error(error); return false; }
    return true;
}

async function crearFaltaNueva(nombre) {
    const limpio = nombre.trim();
    if (!limpio) return null;
    const { data, error } = await supabaseClient
        .from('catalogo_faltas')
        .insert({ nombre: limpio, activo: true })
        .select()
        .single();
    if (error) { console.error(error); return null; }
    catalogoFaltasCache.push(data);
    catalogoFaltasCache.sort((a, b) => a.nombre.localeCompare(b.nombre));
    return data;
}

function renderChipsFaltas() {
    const cont = document.getElementById('faltas-chips');
    if (!cont) return;
    if (faltasDelActoActual.length === 0) {
        cont.innerHTML = '<p class="text-xs text-slate-400 italic">Sin faltas asignadas</p>';
        return;
    }
    cont.innerHTML = faltasDelActoActual.map(f => `
        <span class="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold px-2.5 py-1 rounded-full">
            ${escaparHTML(f.nombre)}
            <button type="button" data-quitar-falta="${f.falta_id}" class="text-emerald-600 hover:text-red-600 leading-none text-sm" title="Quitar">×</button>
        </span>
    `).join('');
    cont.querySelectorAll('[data-quitar-falta]').forEach(btn => {
        btn.addEventListener('click', () => quitarFaltaUI(parseInt(btn.dataset.quitarFalta)));
    });
}

async function quitarFaltaUI(faltaId) {
    const hallazgoId = editarActoCtx.hallazgoId;
    if (!hallazgoId) return;
    if (!confirm('¿Quitar esta falta del acto?')) return;
    const ok = await quitarFaltaDelActo(hallazgoId, faltaId);
    if (ok) {
        faltasDelActoActual = faltasDelActoActual.filter(f => f.falta_id !== faltaId);
        renderChipsFaltas();
    }
}

function renderSugerenciasFaltas(query) {
    const box = document.getElementById('falta-sugerencias');
    const yaAsignadas = new Set(faltasDelActoActual.map(f => f.falta_id));
    const coincidencias = buscarFaltas(query).filter(f => !yaAsignadas.has(f.id));

    let html = '';
    coincidencias.forEach(f => {
        html += `<button type="button" data-add-falta="${f.id}"
            class="w-full text-left px-4 py-2.5 hover:bg-emerald-50 text-sm border-b border-slate-100 last:border-0 transition">
            ${escaparHTML(f.nombre)}
        </button>`;
    });

    const q = (query || '').trim();
    const existeExacta = q && catalogoFaltasCache.some(f => normalizarTexto(f.nombre) === normalizarTexto(q));
    if (q && !existeExacta) {
        html += `<button type="button" data-crear-falta="1"
            class="w-full text-left px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-sm border-t-2 border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2 transition">
            <span class="text-base leading-none">＋</span> Crear nueva: "${escaparHTML(q)}"
        </button>`;
    }

    if (!html) {
        box.classList.add('hidden');
        return;
    }
    box.innerHTML = html;
    box.classList.remove('hidden');

    box.querySelectorAll('[data-add-falta]').forEach(btn => {
        btn.addEventListener('click', () => asignarFaltaUI(parseInt(btn.dataset.addFalta)));
    });
    const btnCrear = box.querySelector('[data-crear-falta]');
    if (btnCrear) btnCrear.addEventListener('click', () => crearFaltaUI(query));
}

async function asignarFaltaUI(faltaId) {
    const hallazgoId = editarActoCtx.hallazgoId;
    if (!hallazgoId) return;
    const ok = await agregarFaltaAlActo(hallazgoId, faltaId);
    if (!ok) { alert('No se pudo asignar la falta.'); return; }
    const falta = catalogoFaltasCache.find(f => f.id === faltaId);
    if (falta && !faltasDelActoActual.some(f => f.falta_id === faltaId)) {
        faltasDelActoActual.push({ falta_id: faltaId, nombre: falta.nombre });
    }
    renderChipsFaltas();
    document.getElementById('falta-buscar').value = '';
    document.getElementById('falta-sugerencias').classList.add('hidden');
}

async function crearFaltaUI(query) {
    const nombre = (query || '').trim();
    if (!nombre) return;
    const nueva = await crearFaltaNueva(nombre);
    if (!nueva) { alert('No se pudo crear la falta.'); return; }
    await asignarFaltaUI(nueva.id);
}

(function initAutocompleteFaltas() {
    const inp = document.getElementById('falta-buscar');
    const box = document.getElementById('falta-sugerencias');
    if (!inp) return;

    inp.addEventListener('input', () => renderSugerenciasFaltas(inp.value));
    inp.addEventListener('focus', () => renderSugerenciasFaltas(inp.value));

    document.addEventListener('click', (e) => {
        if (!e.target.closest('#falta-buscar') && !e.target.closest('#falta-sugerencias')) {
            box.classList.add('hidden');
        }
    });
})();

// ==========================================
// 18. RANKING DE FALTAS
// ==========================================
const NOMBRES_MES_FALTAS = ['Todos los meses', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function renderizarFiltrosFaltas() {
    const cont = document.getElementById('faltas-anios');
    const sel = document.getElementById('faltas-mes');
    if (!cont || !sel) return;

    cont.innerHTML = '';
    ANIOS_OPERATIVOS.map(texto => ({ valor: Number(texto), texto })).forEach(op => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tab-btn ' + (anioFaltasSeleccionado === op.valor ? 'tab-btn-active' : '');
        btn.dataset.anio = op.valor;
        btn.textContent = op.texto;
        btn.addEventListener('click', () => {
            if (anioFaltasSeleccionado === op.valor) return;
            anioFaltasSeleccionado = op.valor;
            renderizarFiltrosFaltas();
            cargarRankingFaltas();
        });
        cont.appendChild(btn);
    });

    sel.innerHTML = NOMBRES_MES_FALTAS
        .map((nombre, i) => `<option value="${i}">${nombre}</option>`)
        .join('');
    sel.value = String(mesFaltasSeleccionado);
}

async function cargarRankingFaltas() {
    const tbody = document.getElementById('ranking-faltas-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="text-center py-12 text-slate-400 text-sm">Cargando…</td></tr>';

    renderizarFiltrosFaltas();

    const selMes = document.getElementById('faltas-mes');
    if (selMes) {
        mesFaltasSeleccionado = Number(selMes.value) || 0;
        selMes.onchange = () => {
            mesFaltasSeleccionado = Number(selMes.value) || 0;
            cargarRankingFaltas();
        };
    }

    let consulta = consultarHallazgosVisibles('"COD_HALLAZGO"')
        .eq('"DESC_EVENTO"', 'Acto Subestandar')
        .neq('"ESTADO"', 'Anulado');

    consulta = filtrarAnio(consulta, anioFaltasSeleccionado);
    if (mesFaltasSeleccionado) {
        consulta = consulta.like('"FECHA_ACONTECIMIENTO"', '%/' + String(mesFaltasSeleccionado).padStart(2, '0') + '/%');
    }

    const { data: actos, error: errA } = await todasLasFilasHallazgos(consulta);

    if (errA) { console.error(errA); renderRankingFaltas([]); return; }

    const ids = (actos || []).map(a => a.COD_HALLAZGO).filter(Boolean);
    if (ids.length === 0) { renderRankingFaltas([]); return; }

    const { data, error } = await supabaseClient
        .from('hallazgo_faltas')
        .select('falta_id, catalogo_faltas(nombre)')
        .in('hallazgo_id', ids);

    if (error) { console.error(error); renderRankingFaltas([]); return; }

    const conteo = {};
    (data || []).forEach(r => {
        const id = r.falta_id;
        const nombre = r.catalogo_faltas?.nombre || `Falta #${id}`;
        if (!conteo[id]) conteo[id] = { falta_id: id, nombre, cantidad: 0 };
        conteo[id].cantidad++;
    });

    const ranking = Object.values(conteo).sort((a, b) => b.cantidad - a.cantidad);
    renderRankingFaltas(ranking);
}

function renderRankingFaltas(ranking) {
    const tbody = document.getElementById('ranking-faltas-body');
    const sub = document.getElementById('ranking-subtitulo');
    if (!tbody) return;

    if (ranking.length === 0) {
        let periodo;
        if (mesFaltasSeleccionado) {
            periodo = NOMBRES_MES_FALTAS[mesFaltasSeleccionado] + ' ' + anioFaltasSeleccionado;
        } else {
            periodo = 'el año ' + anioFaltasSeleccionado;
        }
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-12 text-slate-400 text-sm">Aún no hay faltas etiquetadas en actos de ${periodo}.</td></tr>`;
        if (sub) sub.textContent = 'Sin datos';
        return;
    }

    const total = ranking.reduce((acc, r) => acc + r.cantidad, 0);
    if (sub) sub.textContent = `${total} etiqueta${total !== 1 ? 's' : ''} en ${ranking.length} falta${ranking.length !== 1 ? 's' : ''} distinta${ranking.length !== 1 ? 's' : ''} · Clic en una falta para ver/editar su medida de acción`;

    tbody.innerHTML = ranking.map((r, i) => {
        const pct = total > 0 ? (r.cantidad / total) * 100 : 0;
        return `
            <tr class="hover:bg-emerald-50/40 cursor-pointer transition"
                data-falta-id="${r.falta_id}"
                data-falta-nombre="${escaparAttr(r.nombre)}"
                data-falta-cant="${r.cantidad}">
                <td class="px-2 sm:px-4 py-3 text-slate-500 font-semibold">${i + 1}</td>
                <td class="px-2 sm:px-4 py-3 text-slate-800 font-medium whitespace-nowrap">${escaparHTML(r.nombre)}</td>
                <td class="px-2 sm:px-4 py-3 text-center font-bold text-slate-900">${r.cantidad}</td>
                <td class="hidden sm:table-cell px-4 py-3 text-center text-slate-600 text-xs">${pct.toFixed(1)}%</td>
                <td class="hidden sm:table-cell px-4 py-3">
                    <div class="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div class="h-full bg-emerald-500 rounded-full" style="width:${pct}%"></div>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('tr[data-falta-id]').forEach(tr => {
        tr.addEventListener('click', () => {
            abrirModalMedidaAccion(
                parseInt(tr.dataset.faltaId),
                tr.dataset.faltaNombre,
                parseInt(tr.dataset.faltaCant)
            );
        });
    });
}

// ==========================================
// 19. MEDIDA DE ACCIÓN POR FALTA
// ==========================================
let medidaAccionCtx = { faltaId: null, faltaNombre: '', cantidad: 0 };
let medidaFotosCache = [];
let realtimeMedidaFotosActivo = false;

function urlFotoMedida(path) {
    const { data } = supabaseClient.storage.from('medidas-accion').getPublicUrl(path);
    return data.publicUrl;
}

async function abrirModalMedidaAccion(faltaId, faltaNombre, cantidad) {
    medidaAccionCtx = { faltaId, faltaNombre, cantidad };

    document.getElementById('modal-medida-titulo').textContent = faltaNombre;
    document.getElementById('modal-medida-sub').textContent =
        `${cantidad} ${cantidad === 1 ? 'incidencia' : 'incidencias'} en ${anioFaltasSeleccionado}`;

    const m = document.getElementById('modal-medida-accion');
    m.classList.remove('hidden');
    m.classList.add('flex');

    const admin = esAdminReal();
    const ta = document.getElementById('medida-accion-texto');
    const btnGuardar = document.getElementById('btn-guardar-medida');
    const btnSubir = document.getElementById('btn-subir-medida-foto');

    ta.readOnly = !admin;
    ta.classList.toggle('bg-slate-100', !admin);
    ta.classList.toggle('cursor-not-allowed', !admin);
    btnGuardar.classList.toggle('hidden', !admin);
    btnSubir.classList.toggle('hidden', !admin);

    await cargarMedidaAccion(faltaId);
}

function cerrarModalMedidaAccion() {
    const m = document.getElementById('modal-medida-accion');
    m.classList.add('hidden');
    m.classList.remove('flex');
    medidaAccionCtx = { faltaId: null, faltaNombre: '', cantidad: 0 };
    medidaFotosCache = [];
}

async function cargarMedidaAccion(faltaId) {
    const { data: catalogo, error: errCat } = await supabaseClient
        .from('catalogo_faltas')
        .select('medida_accion')
        .eq('id', faltaId)
        .maybeSingle();

    if (errCat) console.error(errCat);
    const texto = catalogo?.medida_accion || '';
    document.getElementById('medida-accion-texto').value = texto;
    document.getElementById('medida-accion-vacio').classList.toggle('hidden', !!texto);

    await cargarFotosMedida(faltaId);
    renderMedidaFotos();
}

async function cargarFotosMedida(faltaId) {
    const { data, error } = await supabaseClient
        .from('medida_accion_fotos')
        .select('id, falta_id, nombre, storage_path, subido_por, created_at')
        .eq('falta_id', faltaId)
        .order('created_at', { ascending: false });

    if (error) { console.error(error); medidaFotosCache = []; return; }
    medidaFotosCache = data || [];
}

function renderMedidaFotos() {
    const cont = document.getElementById('medida-fotos-grid');
    if (!cont) return;

    if (medidaFotosCache.length === 0) {
        cont.innerHTML = `<p class="col-span-full text-xs text-slate-400 italic">Sin evidencia fotográfica.</p>`;
        return;
    }

    const admin = esAdminReal();
    cont.innerHTML = '';
    medidaFotosCache.forEach((f, idx) => {
        const url = urlFotoMedida(f.storage_path);
        const item = document.createElement('div');
        item.className = 'relative aspect-square rounded-xl overflow-hidden bg-slate-100 group';
        item.innerHTML = `
            <img src="${url}"
                 alt="${escaparAttr(f.nombre)}"
                 loading="${idx === 0 ? 'eager' : 'lazy'}"
                 decoding="async"
                 class="w-full h-full object-cover cursor-zoom-in transition group-hover:scale-105"
                 data-medida-lightbox-url="${escaparAttr(url)}">
            ${admin ? `
                <button type="button"
                        class="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/70 hover:bg-red-600 text-white flex items-center justify-center text-[10px] backdrop-blur-sm transition"
                        data-medida-delete-id="${escaparAttr(f.id)}"
                        data-medida-delete-path="${escaparAttr(f.storage_path)}"
                        title="Eliminar">✕</button>
            ` : ''}
        `;
        cont.appendChild(item);
    });
}

document.getElementById('medida-fotos-grid')?.addEventListener('click', (e) => {
    const img = e.target.closest('img[data-medida-lightbox-url]');
    if (img) return abrirLightboxHallazgo(img.dataset.medidaLightboxUrl);
    const btn = e.target.closest('button[data-medida-delete-id]');
    if (btn) return eliminarFotoMedida(btn.dataset.medidaDeleteId, btn.dataset.medidaDeletePath);
});

document.getElementById('btn-guardar-medida')?.addEventListener('click', async () => {
    if (!esAdminReal()) return;
    const faltaId = medidaAccionCtx.faltaId;
    if (!faltaId) return;

    const texto = document.getElementById('medida-accion-texto').value.trim();

    const { error } = await supabaseClient
        .from('catalogo_faltas')
        .update({ medida_accion: texto || null })
        .eq('id', faltaId);

    if (error) { console.error(error); alert('No se pudo guardar la medida.'); return; }

    document.getElementById('medida-accion-vacio').classList.toggle('hidden', !!texto);
    cerrarModalMedidaAccion();
});

document.getElementById('btn-subir-medida-foto')?.addEventListener('click', () => {
    if (!esAdminReal()) return;
    document.getElementById('medida-foto-input').click();
});

document.getElementById('medida-foto-input')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const f of files) await subirArchivoMedidaFoto(f);
});

async function subirArchivoMedidaFoto(file) {
    if (!esAdminReal()) return;
    if (!file) return;
    if (!file.type.startsWith('image/')) { alert('Solo se permiten imágenes.'); return; }

    const faltaId = medidaAccionCtx.faltaId;
    if (!faltaId) return;

    const btn = document.getElementById('btn-subir-medida-foto');
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Subiendo…';

    try {
        const blob = await comprimirImagenHallazgo(file);
        const path = `falta-${faltaId}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;

        const { error: errUp } = await supabaseClient.storage
            .from('medidas-accion')
            .upload(path, blob, { cacheControl: '31536000', upsert: false, contentType: blob.type });
        if (errUp) throw errUp;

        const { error: errIns } = await supabaseClient
            .from('medida_accion_fotos')
            .insert({
                falta_id: faltaId,
                nombre: file.name || `pegada-${Date.now()}.jpg`,
                storage_path: path,
                subido_por: usuarioActual?.nombre || null
            });

        if (errIns) {
            await supabaseClient.storage.from('medidas-accion').remove([path]);
            throw errIns;
        }

        await cargarFotosMedida(faltaId);
        renderMedidaFotos();

    } catch (err) {
        console.error(err);
        alert('No se pudo subir la foto.');
    } finally {
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

document.addEventListener('paste', async (e) => {
    const modal = document.getElementById('modal-medida-accion');
    if (!modal || modal.classList.contains('hidden')) return;
    if (!esAdminReal()) return;
    if (!medidaAccionCtx.faltaId) return;

    const items = (e.clipboardData && e.clipboardData.items) || [];
    const files = [];
    for (const it of items) {
        if (it.kind === 'file' && it.type.startsWith('image/')) {
            const f = it.getAsFile();
            if (f) files.push(f);
        }
    }
    if (files.length === 0) return;
    e.preventDefault();
    for (const f of files) await subirArchivoMedidaFoto(f);
});

async function eliminarFotoMedida(fotoId, storagePath) {
    if (!esAdminReal()) return;
    if (!confirm('¿Eliminar esta foto?')) return;

    const { error: errDel } = await supabaseClient.storage
        .from('medidas-accion').remove([storagePath]);
    if (errDel) { console.error(errDel); alert('No se pudo eliminar el archivo.'); return; }

    await supabaseClient.from('medida_accion_fotos').delete().eq('id', fotoId);
    await cargarFotosMedida(medidaAccionCtx.faltaId);
    renderMedidaFotos();
}

function suscribirRealtimeMedidaFotos() {
    if (realtimeMedidaFotosActivo) return;
    realtimeMedidaFotosActivo = true;

    supabaseClient
        .channel('medida_accion_fotos_rt')
        .on('postgres_changes',
            { event: '*', schema: 'public', table: 'medida_accion_fotos' },
            async (payload) => {
                const faltaAfectada = payload.new?.falta_id || payload.old?.falta_id;
                if (!faltaAfectada) return;
                if (faltaAfectada === medidaAccionCtx.faltaId) {
                    await cargarFotosMedida(faltaAfectada);
                    renderMedidaFotos();
                }
            })
        .subscribe();
}

// ==========================================
// 20. MÓDULO RRLL (Relaciones Laborales)
// ==========================================

/* ==========================================
   RRLL -> ACTOS INSEGUROS (dentro del mismo panel)
   La pestana muestra la vista de Actos Inseguros
   sin salir de Relaciones Laborales.
   ========================================== */

function marcarTabRRLL(cual) {
    const activo = 'bg-white border border-slate-200 shadow-sm text-slate-800 text-sm font-semibold px-3 py-2 rounded-lg transition flex items-center gap-2';
    const inactivo = 'bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold px-3 py-2 rounded-lg transition flex items-center gap-2';

    const bCasos = document.getElementById('rrll-tab-casos');
    const bActos = document.getElementById('rrll-tab-actos');
    if (bCasos) bCasos.className = (cual === 'casos') ? activo : inactivo;
    if (bActos) bActos.className = (cual === 'actos') ? activo : inactivo;
}

let estadoOcultosRRLL = null;
let padreOriginalVistaActos = null;

function entrarActosEnRRLL() {
    const main = document.querySelector('#panel-relaciones main');
    const vista = document.getElementById('vista-actos');
    const seccion = document.getElementById('rrll-seccion-actos');
    if (!main || !vista || !seccion) return;

    if (!padreOriginalVistaActos) padreOriginalVistaActos = vista.parentElement;

    if (!estadoOcultosRRLL) {
        estadoOcultosRRLL = [...main.children]
            .filter(el => el.id !== 'rrll-tabs' && el.id !== 'rrll-seccion-actos')
            .map(el => ({ el, estabaOculto: el.classList.contains('hidden') }));
        estadoOcultosRRLL.forEach(o => o.el.classList.add('hidden'));
    }

    seccion.classList.remove('hidden');
    seccion.appendChild(vista);
    vista.classList.remove('hidden');

    marcarTabRRLL('actos');

    cargarActosSiHaceFalta().then(() => {
        if (subVistaActos === 'faltas') cargarRankingFaltas();
    });
}

function salirActosEnRRLL() {
    const seccion = document.getElementById('rrll-seccion-actos');
    const vista = document.getElementById('vista-actos');

    if (vista && padreOriginalVistaActos) {
        vista.classList.add('hidden');
        padreOriginalVistaActos.appendChild(vista);
    }
    if (seccion) seccion.classList.add('hidden');

    if (estadoOcultosRRLL) {
        estadoOcultosRRLL.forEach(o => {
            if (o.estabaOculto) o.el.classList.add('hidden');
            else o.el.classList.remove('hidden');
        });
        estadoOcultosRRLL = null;
    }

    marcarTabRRLL('casos');
}

let actosCargados = false;
async function cargarActosSiHaceFalta() {
    if (actosCargados) return;
    actosCargados = true;
    try {
        if (!usuarioActual) {
            usuarioActual = {
                nombre: NOMBRE_RRLL,
                esAdmin: false,
                es_gerente: true,
                gerencia_key: 'GERENCIA GENERAL'
            };
        }
        renderizarBotonesEvento();
        renderizarBotonesEstado();
        renderizarBotonesAnioActos();
        renderizarBotonesMesActos();
        await cargarFiltros();
        await cargarDashboard();
        await dibujarGrafico();
        await cargarActosInseguros();
    } catch (e) {
        console.error('No se pudieron cargar los actos inseguros:', e);
    }
}

async function iniciarPanelRRLL() {
    if (estadoOcultosRRLL) salirActosEnRRLL();
    document.getElementById('pantalla-login').classList.add('hidden');
    document.getElementById('app-principal').classList.add('hidden');
    document.getElementById('panel-relaciones').classList.remove('hidden');
    document.getElementById('relaciones-usuario-actual').textContent = NOMBRE_RRLL;

    const fondo = document.querySelector('.fondo-animado');
    if (fondo) fondo.style.display = 'none';

    await cargarCatalogoFaltasRRLL();
    await cargarFeriados();
    await autoAvanzarCasosVencidos();
    inicializarFiltrosRRLL();
    await cargarTablaRRLL();
    await cargarPanelAvisos();
}

/* ==========================================
   FILTRO POR AÑO Y MES (Relaciones Laborales)
   Solo permite periodos desde RRLL_FECHA_INICIO
   hasta el último mes disponible del año elegido.
   ========================================== */
let rrllFiltroAnio = '';
let rrllFiltroMes = '';

function inicializarFiltrosRRLL() {
    const selAnio = document.getElementById('rrll-filtro-anio');
    if (!selAnio) return;

    configurarAnio(selAnio);
    rrllFiltroAnio = anioPermitido(selAnio.value);

    actualizarMesesRRLL();

    selAnio.addEventListener('change', () => {
        rrllFiltroAnio = anioPermitido(selAnio.value);
        actualizarMesesRRLL();
        rrllPaginaActual = 1;
        cargarTablaRRLL();
    });

    document.getElementById('rrll-filtro-mes')?.addEventListener('change', (e) => {
        rrllFiltroMes = e.target.value;
        rrllPaginaActual = 1;
        cargarTablaRRLL();
    });
}

function actualizarMesesRRLL() {
    const selMes = document.getElementById('rrll-filtro-mes');
    if (!selMes) return;

    const [anioIni, mesIni] = RRLL_FECHA_INICIO.split('-').map(Number);
    const anio = Number(rrllFiltroAnio) || anioIni;
    const hoy = new Date();
    const anioHoy = hoy.getFullYear();
    const mesHoy = hoy.getMonth() + 1;

    const desde = (anio === anioIni) ? mesIni : 1;
    const hasta = (anio === anioHoy) ? mesHoy : 12;

    let html = '';
    for (let m = desde; m <= hasta; m++) {
        html += `<option value="${m}">${nombreMes(m)}</option>`;
    }
    selMes.innerHTML = html;

    const preferido = (anio === anioHoy && mesHoy >= desde) ? mesHoy : hasta;
    selMes.value = String(preferido);
    rrllFiltroMes = selMes.value;
}

async function cargarCatalogoFaltasRRLL() {
    const { data, error } = await supabaseClient
        .from('catalogo_faltas')
        .select('id, nombre')
        .eq('activo', true)
        .order('nombre');
    if (error) { console.error(error); return; }
    rrllCatalogoFaltas = data || [];
}

async function cargarFeriados() {
    const { data, error } = await supabaseClient.from('feriados').select('fecha');
    if (error) { console.error(error); return; }
    rrllFeriados = (data || []).map(f => f.fecha);
}

async function autoAvanzarCasosVencidos() {
    try {
        const { data, error } = await supabaseClient
            .from('relaciones_casos')
            .select('*')
            .eq('paso_actual', 3)
            .is('descargo', null);
        if (error || !data) return;
        const hoy = new Date();
        for (const caso of data) {
            if (!caso.fecha_emision_1) continue;
            const emision = new Date(caso.fecha_emision_1);
            const dias = contarDiasHabilesDesde(emision, hoy);
            if (dias >= RRLL_DIAS_DESCARGO) {
                await supabaseClient.from('relaciones_casos').update({
                    descargo: 'sin', paso_actual: 4, updated_at: new Date().toISOString()
                }).eq('id', caso.id);
            }
        }
    } catch (err) { console.error('Error auto-avance:', err); }
}

function contarDiasHabilesDesde(inicio, fin) {
    let contador = 0;
    const cursor = new Date(inicio);
    cursor.setHours(0,0,0,0);
    const finCopia = new Date(fin);
    finCopia.setHours(0,0,0,0);
    while (cursor < finCopia) {
        cursor.setDate(cursor.getDate() + 1);
        if (esDiaHabil(cursor)) contador++;
        if (contador > 60) break;
    }
    return contador;
}

async function cargarTablaRRLL() {
    try {
        const offset = (rrllPaginaActual - 1) * rrllRegistrosPorPagina;
        const [anioIni, mesIni] = RRLL_FECHA_INICIO.split('-');
        const anioFiltro = rrllFiltroAnio || anioIni;
        const mesFiltro = rrllFiltroMes || mesIni;
        const sufijoFecha = `/${String(mesFiltro).padStart(2, '0')}/${anioFiltro}`;

        let q = consultarHallazgosVisibles('"COD_HALLAZGO","FECHA_ACONTECIMIENTO","DESC_AREA","DESC_SECCION","ACONTECIMIENTO","TRABAJADOR","NRO_DOC"', { count: 'exact' })
            .neq('"ESTADO"', 'Anulado')
            .eq('"DESC_EVENTO"', RRLL_DESC_EVENTO)
            .eq('"DESC_EMPRESA"', RRLL_DESC_EMPRESA)
            .like('"FECHA_ACONTECIMIENTO"', `%${sufijoFecha}%`);

        if (rrllSearchTerm) {
            q = q.or(`"TRABAJADOR".ilike.%${rrllSearchTerm}%,"NRO_DOC".ilike.%${rrllSearchTerm}%,"ACONTECIMIENTO".ilike.%${rrllSearchTerm}%`);
        }

        const { data, count, error } = await q
            .order('"FECHA_ACONTECIMIENTO"', { ascending: false })
            .range(offset, offset + rrllRegistrosPorPagina - 1);

        if (error) throw error;

        const total = count || 0;
        rrllTotalPaginas = Math.ceil(total / rrllRegistrosPorPagina) || 1;

        const elContador = document.getElementById('relaciones-contador');
        if (elContador) elContador.textContent = total.toLocaleString() + ' hallazgo' + (total === 1 ? '' : 's');

        const tbody = document.getElementById('relaciones-tabla-body');

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" class="text-center py-12 text-slate-400 text-sm">No se encontraron actos para el período seleccionado</td></tr>`;
            return;
        }
        const hallazgoIds = data.map(h => h.COD_HALLAZGO);
        const { data: casos } = await supabaseClient
            .from('relaciones_casos')
            .select('*')
            .in('hallazgo_id', hallazgoIds);

        const casosMap = {};
        (casos || []).forEach(c => { casosMap[c.hallazgo_id] = c; });
        const { data: faltasData } = await supabaseClient
            .from('hallazgo_faltas')
            .select('hallazgo_id, catalogo_faltas(nombre)')
            .in('hallazgo_id', hallazgoIds);

        const faltasMap = {};
        (faltasData || []).forEach(r => {
            if (!faltasMap[r.hallazgo_id]) faltasMap[r.hallazgo_id] = [];
            const nombre = r.catalogo_faltas?.nombre || '';
            if (nombre) faltasMap[r.hallazgo_id].push(nombre);
        });
        tbody.innerHTML = data.map(h => {
            const caso = casosMap[h.COD_HALLAZGO] || null;
            const faltasArr = faltasMap[h.COD_HALLAZGO] || [];
            const faltaHtml = faltasArr.length > 0
                ? faltasArr.map(f => `<div>${escaparHTML(f)}</div>`).join('')
                : '<span class="text-slate-300 text-xs">—</span>';
            const estado = caso ? obtenerNombrePaso(caso) : 'Sin iniciar';
            const dias = calcularDiasHabilesRestantes(caso);

            let diasHtml;
            if (!dias || dias.cerrado || dias.restantes === 0) diasHtml = '<span class="text-slate-300 text-xs">—</span>';
            else if (dias.vence) diasHtml = '<span class="inline-flex items-center gap-1 bg-red-50 text-red-700 px-2 py-1 rounded-md text-[11px] font-bold">⚠️ Vencido</span>';
            else if (dias.restantes <= 5) diasHtml = `<span class="inline-flex items-center gap-1 bg-red-50 text-red-700 px-2 py-1 rounded-md text-[11px] font-bold">${dias.restantes} días</span>`;
            else if (dias.restantes <= 10) diasHtml = `<span class="inline-flex items-center gap-1 bg-amber-50 text-amber-700 px-2 py-1 rounded-md text-[11px] font-semibold">${dias.restantes} días</span>`;
            else diasHtml = `<span class="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-1 rounded-md text-[11px] font-semibold">${dias.restantes} días</span>`;

            return `<tr class="row-hover transition cursor-pointer" data-hallazgo-id="${escaparAttr(h.COD_HALLAZGO)}">
    <td class="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">${escaparHTML(h.FECHA_ACONTECIMIENTO) || '-'}</td>
    <td class="px-4 py-3 text-slate-700 text-xs whitespace-nowrap">
        ${h.TRABAJADOR
            ? `<button type="button"
                       class="btn-historial-trabajador text-left font-semibold text-slate-800 hover:text-blue-700 hover:underline transition"
                       data-worker-name="${escaparAttr(h.TRABAJADOR)}"
                       data-worker-dni="${escaparAttr(h.NRO_DOC || '')}"
                       title="Ver historial de faltas">${escaparHTML(h.TRABAJADOR)}</button>`
            : '-'}
    </td>
    <td class="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">${escaparHTML(h.NRO_DOC) || '-'}</td>
    <td class="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">${escaparHTML(embellecer(h.DESC_AREA)) || '-'}</td>
    <td class="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">${escaparHTML(embellecer(h.DESC_SECCION)) || '-'}</td>
    <td class="px-4 py-3 text-slate-600 text-xs" style="max-width:300px;">${escaparHTML((h.ACONTECIMIENTO || '-').substring(0, 80))}${(h.ACONTECIMIENTO || '').length > 80 ? '...' : ''}</td>
    <td class="px-4 py-3 text-slate-700 text-xs" style="max-width:280px;">${faltaHtml}</td>
    <td class="px-4 py-3 text-xs whitespace-nowrap">${escaparHTML(estado)}</td>
    <td class="px-4 py-3 whitespace-nowrap">${diasHtml}</td>
</tr>`;
        }).join('');

        // ---- Listado en tarjetas (vista principal) ----
        const cardsCont = document.getElementById('rrll-cards');
        if (cardsCont) {
            cardsCont.innerHTML = data.map(h => {
                const casoC = casosMap[h.COD_HALLAZGO] || null;
                const estadoC = casoC ? obtenerNombrePaso(casoC) : 'Sin iniciar';
                const diasC = calcularDiasHabilesRestantes(casoC);
                const vencido = !!(diasC && diasC.vence);
                const diasTxt = (diasC && !diasC.cerrado && diasC.restantes > 0)
                    ? (vencido ? 'Vencido' : diasC.restantes + ' días hábiles')
                    : '—';

                return `
                <div class="bg-white border border-slate-200 rounded-xl p-4">
                    <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Trabajador</p>
                    <button type="button"
                            class="btn-historial-trabajador block text-left text-[13px] font-semibold text-[#17233B] hover:text-[#2457E6] mt-0.5"
                            data-worker-name="${escaparAttr(h.TRABAJADOR || '')}"
                            data-worker-dni="${escaparAttr(h.NRO_DOC || '')}">
                        ${escaparHTML(h.TRABAJADOR) || '—'}
                    </button>
                    <p class="text-[11px] text-slate-400 mt-0.5">
                        DNI ${escaparHTML(h.NRO_DOC) || '—'}
                        <span class="mx-1 text-slate-300">·</span>
                        ${escaparHTML(embellecer(h.DESC_SECCION)) || '—'}
                    </p>

                    <div class="flex items-end justify-between gap-3 mt-3 pt-3 border-t border-slate-100">
                        <div class="min-w-0">
                            <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Estado del proceso</p>
                            <button type="button"
                                    class="btn-abrir-expediente inline-flex items-center gap-1 mt-1 text-[12px] font-semibold ${vencido ? 'text-red-600' : 'text-amber-700'} hover:underline"
                                    data-hallazgo="${escaparAttr(h.COD_HALLAZGO)}">
                                ${escaparHTML(estadoC)}
                                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
                            </button>
                        </div>
                        <div class="text-right flex-shrink-0">
                            <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Días hábiles</p>
                            <p class="text-[12px] font-semibold mt-1 ${vencido ? 'text-red-600' : 'text-slate-700'}">${diasTxt}</p>
                        </div>
                    </div>
                </div>`;
            }).join('');

            cardsCont.querySelectorAll('.btn-historial-trabajador').forEach(el => {
                el.addEventListener('click', () => {
                    abrirModalHistorialTrabajador(el.dataset.workerName, el.dataset.workerDni);
                });
            });
            cardsCont.querySelectorAll('.btn-abrir-expediente').forEach(el => {
                el.addEventListener('click', () => abrirDrawerRRLL(el.dataset.hallazgo));
            });
        }

        requestAnimationFrame(sincronizarScrollHorizontalRRLL);
    } catch (error) { console.error('❌ Error tabla RRLL:', error.message); }
}

function sincronizarScrollHorizontalRRLL() {
    const wrapper = document.getElementById('rrll-table-wrapper');
    const track   = document.getElementById('rrll-hscroll');
    const thumb   = document.getElementById('rrll-hscroll-thumb');
    if (!wrapper || !track || !thumb) return;

    const updateThumb = () => {
        const trackWidth   = track.clientWidth;
        const contentWidth = wrapper.scrollWidth;
        const visibleWidth = wrapper.clientWidth;

        if (contentWidth <= visibleWidth) {
            track.style.display = 'none';
            return;
        }
        track.style.display = '';

        const thumbWidth   = Math.max(30, (visibleWidth / contentWidth) * trackWidth);
        const maxScroll    = contentWidth - visibleWidth;
        const maxThumbLeft = trackWidth - thumbWidth;
        const ratio        = maxScroll > 0 ? wrapper.scrollLeft / maxScroll : 0;

        thumb.style.width = thumbWidth + 'px';
        thumb.style.left  = (ratio * maxThumbLeft) + 'px';
    };

    updateThumb();

    if (!track.dataset.sincronizado) {
        wrapper.addEventListener('scroll', updateThumb, { passive: true });
        window.addEventListener('resize', updateThumb);

        let dragging = false, startX = 0, startScrollLeft = 0;
        thumb.addEventListener('mousedown', (e) => {
            dragging = true;
            thumb.classList.add('dragging');
            startX = e.clientX;
            startScrollLeft = wrapper.scrollLeft;
            e.preventDefault();
        });
        document.addEventListener('mousemove', (e) => {
            if (!dragging) return;
            const dx           = e.clientX - startX;
            const trackWidth   = track.clientWidth;
            const thumbWidth   = thumb.offsetWidth;
            const maxThumbLeft = trackWidth - thumbWidth;
            const maxScroll    = wrapper.scrollWidth - wrapper.clientWidth;
            const ratio        = maxThumbLeft > 0 ? (dx / maxThumbLeft) : 0;
            wrapper.scrollLeft = startScrollLeft + (ratio * maxScroll);
        });
        document.addEventListener('mouseup', () => {
            if (!dragging) return;
            dragging = false;
            thumb.classList.remove('dragging');
        });

        track.addEventListener('click', (e) => {
            if (e.target === thumb) return;
            const rect         = track.getBoundingClientRect();
            const clickX       = e.clientX - rect.left;
            const thumbWidth   = thumb.offsetWidth;
            const trackWidth   = track.clientWidth;
            const maxScroll    = wrapper.scrollWidth - wrapper.clientWidth;
            const maxThumbLeft = trackWidth - thumbWidth;
            const targetLeft   = Math.max(0, Math.min(maxThumbLeft, clickX - thumbWidth / 2));
            const ratio        = maxThumbLeft > 0 ? (targetLeft / maxThumbLeft) : 0;
            wrapper.scrollLeft = ratio * maxScroll;
        });

        track.dataset.sincronizado = '1';
    }
}

async function cargarPanelAvisos() {
    try {
        const { data, error } = await supabaseClient
            .from('relaciones_casos')
            .select('*')
            .eq('paso_actual', 4)
            .eq('descargo', 'sin')
            .is('fecha_emision_2', null);
        if (error || !data) return;

        const panel = document.getElementById('relaciones-avisos');
        const lista = document.getElementById('relaciones-avisos-lista');
        const contador = document.getElementById('relaciones-avisos-contador');

        if (data.length === 0) { panel.classList.add('hidden'); return; }

        const ids = data.map(v => v.hallazgo_id);
        const { data: hallazgos } = await consultarHallazgosVisibles('"COD_HALLAZGO","TRABAJADOR","NRO_DOC","DESC_AREA"')
            .in('"COD_HALLAZGO"', ids);

        const hallazgosMap = {};
        (hallazgos || []).forEach(h => { hallazgosMap[h.COD_HALLAZGO] = h; });

        const avisosVisibles = data.filter(c => hallazgosMap[c.hallazgo_id]);
        contador.textContent = avisosVisibles.length;
        if (!avisosVisibles.length) {
            panel.classList.add('hidden');
            lista.replaceChildren();
            return;
        }
        lista.innerHTML = avisosVisibles.map(c => {
            const h = hallazgosMap[c.hallazgo_id];
            return `<div class="bg-white border border-amber-200 rounded-lg p-3 flex justify-between items-center gap-3 cursor-pointer hover:bg-amber-50 transition" onclick="abrirDrawerRRLL('${escaparAttr(c.hallazgo_id)}')">
                <div class="flex-1 min-w-0">
                    <p class="text-xs font-bold text-slate-800 truncate">${escaparHTML(h.TRABAJADOR) || 'Trabajador'}</p>
                    <p class="text-[11px] text-slate-500 truncate">DNI: ${escaparHTML(h.NRO_DOC) || '-'} · ${escaparHTML(embellecer(h.DESC_AREA)) || '-'}</p>
                </div>
                <div class="text-right shrink-0">
                    <p class="text-[10px] text-amber-700 font-semibold">SIN DESCARGO</p>
                    <p class="text-[10px] text-slate-500">${formatearFecha(c.fecha_emision_1)}</p>
                </div>
            </div>`;
        }).join('');
        panel.classList.remove('hidden');
    } catch (err) { console.error('Error panel avisos:', err); }
}

// ==========================================
// HELPERS DE CARTAS RRLL
// ==========================================
function obtenerInfoCartas(caso) {
    const extras = Array.isArray(caso.cartas_adicionales) ? caso.cartas_adicionales : [];
    const cartas = [];
    extras.forEach((e, idx) => {
        cartas.push({
            numero: e.numero || (2 + idx),
            emision: e.fecha_emision,
            recepcion: e.fecha_recepcion || null,
            destinatario: e.destinatario,
            url: e.url,
            tipo: 'adicional',
            idx
        });
    });
    const ultima = cartas[cartas.length - 1] || null;
    const pendienteRecepcion = ultima && !ultima.recepcion;
    return { cartas, ultima, pendienteRecepcion };
}

function obtenerNombrePaso(caso) {
    if (!caso) return 'Sin iniciar';
    const paso = caso.paso_actual;
    if (paso >= 8) return 'Cerrado';
    if (paso === 1) return 'Emisión 1.ª carta';
    if (paso === 2) return 'Confirmar recepción 1.ª carta';
    if (paso === 3) {
        const dias = calcularDiasDescargoRestantes(caso);
        return dias > 0 ? `Descargo del colaborador (${dias} día${dias !== 1 ? 's' : ''})` : 'Descargo del colaborador';
    }
    if (paso === 4 || paso === 5) {
        const info = obtenerInfoCartas(caso);
        if (!caso.fecha_emision_2) return 'Emisión 2.ª carta';
        if (info.ultima && !info.ultima.recepcion) {
            return `Confirmar recepción ${info.ultima.numero}.ª carta`;
        }
        return 'Envío de nueva carta o medida disciplinaria';
    }
    if (paso === 6) return 'Medida disciplinaria';
    if (paso === 7) return 'Cierre de caso';
    return 'Sin iniciar';
}

function calcularDiasHabilesRestantes(caso) {
    if (!caso) return null;
    if (!caso.fecha_emision_1) return null;
    if (caso.fecha_cierre) return { vence: false, restantes: 0, cerrado: true };
    const inicio = new Date(caso.fecha_emision_1);
    const hoy = new Date();
    const transcurridos = contarDiasHabilesDesde(inicio, hoy);
    const restantes = Math.max(0, 30 - transcurridos);
    return { vence: restantes === 0, restantes, cerrado: false };
}

function calcularDiasDescargoRestantes(caso) {
    if (!caso || !caso.fecha_emision_1) return 0;
    const transcurridos = contarDiasHabilesDesde(new Date(caso.fecha_emision_1), new Date());
    return Math.max(0, RRLL_DIAS_DESCARGO - transcurridos);
}

function esDiaHabil(fecha) {
    const dia = fecha.getDay();
    if (dia === 0 || dia === 6) return false;
    const yyyy = fecha.getFullYear();
    const mm = String(fecha.getMonth() + 1).padStart(2, '0');
    const dd = String(fecha.getDate()).padStart(2, '0');
    return !rrllFeriados.includes(`${yyyy}-${mm}-${dd}`);
}

function opcionesDestinatario(nombreTrabajador, valorActual) {
    const valorColab = nombreTrabajador || 'El propio colaborador';
    const opciones = [
        { value: valorColab, label: `El propio colaborador (${nombreTrabajador || 'sin nombre'})` },
        { value: '__otro__', label: 'Otro (jefe / supervisor / encargado)' }
    ];
    const esOtro = valorActual && valorActual !== valorColab && valorActual !== nombreTrabajador;
    return opciones.map(o => `<option value="${escaparAttr(o.value)}" ${(esOtro ? o.value === '__otro__' : o.value === valorActual) ? 'selected' : ''}>${escaparHTML(o.label)}</option>`).join('');
}

function formatearFecha(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    const dia = String(d.getDate()).padStart(2, '0');
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const anio = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${dia}/${mes}/${anio} ${hh}:${mm}`;
}

// ==========================================
// DRAWER RRLL - SLIDER DE BLOQUES
// ==========================================
async function abrirDrawerRRLL(codHallazgo) {
    rrllBloqueActual = 1;
    window._rrllBloqueInicializado = false;
    try {
        const { data: hallazgo, error: errH } = await consultarHallazgosVisibles('"COD_HALLAZGO","FECHA_ACONTECIMIENTO","DESC_AREA","DESC_SECCION","ACONTECIMIENTO","TRABAJADOR","NRO_DOC"')
            .eq('"COD_HALLAZGO"', codHallazgo).single();
        if (errH) throw errH;

        const { data: casoData } = await supabaseClient
            .from('relaciones_casos')
            .select('*')
            .eq('hallazgo_id', codHallazgo)
            .maybeSingle();

        rrllHallazgoActual = hallazgo;
        const { data: faltas } = await supabaseClient
            .from('hallazgo_faltas')
            .select('falta_id, catalogo_faltas(nombre)')
            .eq('hallazgo_id', codHallazgo);

        rrllFaltasHallazgo = (faltas || []).map(f => ({
            id: f.falta_id,
            nombre: f.catalogo_faltas?.nombre || `Falta #${f.falta_id}`
        }));
        rrllCasoActual = casoData || {
            hallazgo_id: codHallazgo, paso_actual: 1,
            cargo_1_url: null, cargo_1_destinatario: null, cargo_1_firmado_url: null,
            fecha_emision_1: null, fecha_recepcion_1: null, fecha_limite_descargo: null,
            descargo: null, descargo_url: null,
            cargo_2_url: null, cargo_2_destinatario: null, fecha_emision_2: null,
            fecha_recepcion_2: null,
            cartas_adicionales: [], medida_disciplinaria: null,
            dias_suspension: null, afecta_incentivos: null, fecha_cierre: null
        };

        document.getElementById('relaciones-drawer-titulo').textContent = hallazgo.TRABAJADOR || hallazgo.COD_HALLAZGO;
    const subDrawer = document.getElementById('relaciones-drawer-sub');
    if (subDrawer) subDrawer.textContent =
        'DNI ' + (rrllHallazgoActual.NRO_DOC || '—') + ' · ' + (embellecer(rrllHallazgoActual.DESC_SECCION) || '—');
        renderizarDrawerRRLL();
        document.getElementById('relaciones-drawer').classList.add('active');
        document.getElementById('relaciones-drawer-overlay').classList.add('active');
    } catch (err) {
        console.error('Error al abrir drawer:', err);
        alert('Error al cargar el caso. Verifica la consola.');
    }
}

function cerrarDrawerRRLL() {
    document.getElementById('relaciones-drawer').classList.remove('active');
    document.getElementById('relaciones-drawer-overlay').classList.remove('active');
    rrllHallazgoActual = null;
    rrllCasoActual = null;
}

function calcularBloquesRRLL(caso) {
    const bloques = [];

    bloques.push({
        numero: 1,
        titulo: 'Primera carta',
        emision: caso.fecha_emision_1 || null,
        recepcion: caso.fecha_recepcion_1 || null,
        recepcionRegistro: (caso.meta && caso.meta.recepcion_1_registro) || null,
        descargo: caso.descargo || null,
        descargo_url: caso.descargo_url || null,
        carta_url: caso.cargo_1_url || null,
        carta_firmada_url: caso.cargo_1_firmado_url || null,
        destinatario: caso.cargo_1_destinatario || null,
        tipo: 'trabajador',
        tipoCarta: 'primera'
    });

    const extras = Array.isArray(caso.cartas_adicionales) ? caso.cartas_adicionales : [];
    extras.forEach((e, idx) => {
        bloques.push({
            numero: 2 + idx,
            titulo: `Carta ${2 + idx}`,
            emision: e.fecha_emision,
            recepcion: e.fecha_recepcion || null,
            recepcionRegistro: e.fecha_recepcion_registro || null,
            descargo: e.descargo || null,
            descargo_url: e.descargo_url || null,
            carta_url: e.url || null,
            carta_firmada_url: e.carta_firmada_url || null,
            destinatario: e.destinatario || null,
            tipo: e.tipo || 'trabajador',
            tipoCarta: 'adicional',
            idx
        });
    });

    if (rrllBorrador) {
        bloques.push({
            numero: bloques.length + 1,
            titulo: 'Nueva carta',
            emision: null,
            recepcion: null,
            descargo: null,
            carta_url: null,
            destinatario: rrllBorrador.destinatario || null,
            tipo: rrllBorrador.tipo || 'trabajador',
            esBorrador: true
        });
    }

    return bloques;
}

function bloqueActivoRRLL(bloques, caso) {
    if (caso.paso_actual >= 8 || caso.medida_disciplinaria) return bloques.length;
    const ultimo = bloques[bloques.length - 1];
    if (ultimo.esVirtual) return ultimo.numero;
    return ultimo.numero;
}

function fechaCortaRRLL(valor) {
    if (!valor) return '—';
    const MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    const m = String(valor).match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
    if (m) return `${+m[1]} ${MESES[+m[2] - 1]}. ${m[3]}`;

    const f = new Date(valor);
    if (isNaN(f)) return '—';
    return `${f.getDate()} ${MESES[f.getMonth()]}. ${f.getFullYear()}`;
}

function fechaHoraRRLL(valor) {
    if (!valor) return '';
    const f = new Date(valor);
    if (isNaN(f)) return fechaCortaRRLL(valor);
    const hh = String(f.getHours()).padStart(2, '0');
    const mm = String(f.getMinutes()).padStart(2, '0');
    return `${fechaCortaRRLL(valor)} · ${hh}:${mm}`;
}

function renderizarDrawerRRLL() {
    const caso = rrllCasoActual;
    const h = rrllHallazgoActual;

    const bloques = calcularBloquesRRLL(caso);
    const activoAuto = bloqueActivoRRLL(bloques, caso);
    if (rrllBloqueActual < 1) rrllBloqueActual = 1;
    if (rrllBloqueActual > bloques.length) rrllBloqueActual = bloques.length;
    if (!window._rrllBloqueInicializado) {
        rrllBloqueActual = activoAuto;
        window._rrllBloqueInicializado = true;
    }

    const cerrado = !!(caso.fecha_cierre || caso.paso_actual >= 8 || caso.medida_disciplinaria);
    const dias = calcularDiasHabilesRestantes(caso);

    let plazoValor = '—';
    let plazoClase = 'text-slate-500';
    if (dias && !dias.cerrado && dias.restantes > 0) {
        plazoValor = dias.vence ? 'Vencido' : `${dias.restantes} días hábiles`;
        plazoClase = (dias.vence || dias.restantes <= 5) ? 'text-red-600'
            : (dias.restantes <= 10 ? 'text-amber-600' : 'text-slate-700');
    }

    const bloque = bloques[rrllBloqueActual - 1];
    const contenidoBloque = renderBloqueRRLL(bloque, caso, h, bloques);

    const puedeAtras = rrllBloqueActual > 1;
    const puedeAdelante = rrllBloqueActual < bloques.length;

    const flechaAtras = `
        <button id="rrll-nav-prev" ${!puedeAtras ? 'disabled' : ''}
            class="flex-shrink-0 w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/></svg>
        </button>`;

    const flechaAdelante = `
        <button id="rrll-nav-next" ${!puedeAdelante ? 'disabled' : ''}
            class="flex-shrink-0 w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
        </button>`;

    const dots = bloques.map((b, i) => {
        const n = i + 1;
        const activo = n === rrllBloqueActual;
        const completado = !!b.recepcion && (n < bloques.length || caso.medida_disciplinaria || caso.fecha_cierre);
        const clase = activo
            ? 'bg-[#2457E6] w-5'
            : completado
                ? 'bg-emerald-400 w-1.5'
                : 'bg-slate-300 w-1.5';
        return `<button data-bloque="${n}" class="rrll-dot h-1.5 ${clase} rounded-full transition-all"></button>`;
    }).join('');

    const etiqueta = 'text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400';
    const valor = 'text-[13px] text-slate-800 font-medium mt-0.5';

    document.getElementById('relaciones-drawer-content').innerHTML = `

        <section class="mt-5">
            <h3 class="text-[13px] font-semibold text-[#17233B] mb-2">Resumen del caso</h3>
            <div class="bg-white border border-slate-200 rounded-xl">
                <dl class="grid grid-cols-2 gap-x-4 gap-y-3 p-4">
                    <div>
                        <dt class="${etiqueta}">Gerencia</dt>
                        <dd class="${valor}">${escaparHTML(embellecer(h.DESC_AREA)) || '—'}</dd>
                    </div>
                    <div>
                        <dt class="${etiqueta}">Área</dt>
                        <dd class="${valor}">${escaparHTML(embellecer(h.DESC_SECCION)) || '—'}</dd>
                    </div>
                    <div>
                        <dt class="${etiqueta}">Fecha del acontecimiento</dt>
                        <dd class="${valor}">${fechaCortaRRLL(h.FECHA_ACONTECIMIENTO)}</dd>
                    </div>
                    <div>
                        <dt class="${etiqueta}">Plazo restante</dt>
                        <dd class="text-[13px] font-semibold mt-0.5 ${plazoClase}">${plazoValor}</dd>
                    </div>
                </dl>
                <div class="px-4 pb-4">
                    <dt class="${etiqueta}">Acontecimiento</dt>
                    <dd class="text-[12.5px] text-slate-600 leading-relaxed mt-1">${escaparHTML(h.ACONTECIMIENTO) || '—'}</dd>
                </div>
            </div>
        </section>

        <section class="mt-6">
            <div class="flex items-start justify-between gap-3 mb-3">
                <div>
                    <h3 class="text-[13px] font-semibold text-[#17233B]">Cartas del proceso</h3>
                    <p class="text-[11px] text-slate-400">Documentos y seguimiento de recepción</p>
                </div>
                <span class="text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-2.5 py-1 whitespace-nowrap">
                    ${bloques.length} carta${bloques.length === 1 ? '' : 's'}
                </span>
            </div>

            ${cerrado ? '' : `
            <button id="rrll-add-carta-top"
                    class="mb-3 w-full bg-[#2457E6] hover:bg-[#1d46bd] text-white text-[12px] font-semibold py-2.5 rounded-lg transition flex items-center justify-center gap-2">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                Añadir carta
            </button>`}

            <div class="flex items-center justify-between gap-3 mb-2">
                ${flechaAtras}
                <div class="flex-1 min-w-0 text-center">
                    <p class="text-[12px] font-semibold text-slate-700 truncate">${escaparHTML(bloque.titulo)}</p>
                    <p class="text-[10px] text-slate-400">Bloque ${rrllBloqueActual} de ${bloques.length}</p>
                </div>
                ${flechaAdelante}
            </div>

            <div class="flex items-center justify-center gap-1.5 mb-4">${dots}</div>

            ${contenidoBloque}

            
        </section>
    `;

    bindEventosPasos();
}

function cartaMedidaDe(caso) {
    return (caso && caso.meta && caso.meta.carta_medida) || null;
}

function renderBloqueRRLL(bloque, caso, h, bloques) {
    const numero = bloque.numero;
    if (bloque.esBorrador) return renderBloqueBorrador(bloque, h);

    const casoCerrado = !!caso.fecha_cierre || caso.paso_actual >= 8;
    const esTrabajador = (bloque.tipo || 'trabajador') === 'trabajador';
    const cmActual = cartaMedidaDe(caso);
    const medidaFijada = !!(cmActual && cmActual.medida);
    const medidaEnCurso = !!cmActual;
    const descargoActual = (numero === 1) ? (caso.descargo || null) : (bloque.descargo || null);
    const descargoUrlActual = (numero === 1) ? (caso.descargo_url || null) : (bloque.descargo_url || null);
    const tituloRecepcion = (numero === 1) ? 'Recepción de primera carta' : ('Recepción de carta ' + numero);

    const LABEL = 'text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400';
    const INPUT = 'w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2457E6]/25';
    const PRIMARIO = 'w-full bg-[#2457E6] hover:bg-[#1d46bd] text-white text-xs font-semibold py-2.5 rounded-lg transition';
    const LINK = 'inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#2457E6] hover:underline';
    const CHIP = (txt, tono) => {
        const t = tono === 'ok' ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
            : tono === 'pend' ? 'bg-amber-50 text-amber-700 border-amber-100'
                : 'bg-slate-50 text-slate-500 border-slate-200';
        return `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border ${t} whitespace-nowrap">${txt}</span>`;
    };
    const ICONO_PDF = `<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;

    /* ---------------- hito: emisión ---------------- */
    let hitoEmision = '';
    if (!bloque.emision) {
        hitoEmision = (numero === 1) ? `
            <div>
                <p class="text-[12px] font-semibold text-[#17233B]">Documento por emitir</p>
                <p class="text-[11px] text-slate-500 mt-1">Dirigida a: <span class="font-medium text-slate-700">${escaparHTML(h.TRABAJADOR) || '—'}</span></p>
                <button id="rrll-btn-generar-1" class="mt-3 ${PRIMARIO}">Generar primera carta</button>
            </div>` : `
            <div>
                <p class="text-[12px] font-semibold text-[#17233B]">Documento por emitir</p>
                <label class="block ${LABEL} mt-3 mb-1">Destinatario</label>
                <select id="rrll-dest-${numero}" class="${INPUT}">${opcionesDestinatario(h.TRABAJADOR, '')}</select>
                <input type="text" id="rrll-dest-${numero}-otro" placeholder="Nombre del destinatario" class="hidden ${INPUT} mt-2">
                <button id="rrll-btn-generar-${numero}" class="mt-3 ${PRIMARIO}">Generar carta ${numero}</button>
            </div>`;
    } else {
        hitoEmision = `
            <div>
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <p class="text-[12px] font-semibold text-[#17233B]">Documento emitido</p>
                        <p class="text-[11px] text-slate-400 mt-0.5">${fechaHoraRRLL(bloque.emision)}</p>
                    </div>
                    ${CHIP('Emitida', 'ok')}
                </div>
                ${bloque.destinatario ? `<p class="text-[11px] text-slate-500 mt-1.5">Destinatario: <span class="text-slate-700 font-medium">${escaparHTML(bloque.destinatario)}</span></p>` : ''}
                <div class="flex items-center justify-between gap-2 mt-2.5">
                    ${bloque.carta_url ? `<a href="${escaparAttr(bloque.carta_url)}" target="_blank" class="${LINK}">${ICONO_PDF}Ver PDF</a>` : '<span></span>'}
                    <button id="rrll-btn-editar-carta-${numero}" data-carta-num="${numero}" data-carta-dest="${escaparAttr(bloque.destinatario || '')}"
                            class="rrll-btn-editar-carta inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 hover:text-[#17233B] transition">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                        Editar
                    </button>
                </div>
            </div>`;
    }

    /* ---------------- hito: recepción ---------------- */
    const hoyISO = new Date().toISOString().slice(0, 10);
    let hitoRecepcion = '';
    if (bloque.emision && !bloque.recepcion) {
        hitoRecepcion = `
            <div>
                <p class="text-[12px] font-semibold text-[#17233B]">${tituloRecepcion}</p>
                <label class="block ${LABEL} mt-3 mb-1">Fecha de recepción (manual)</label>
                <input type="date" id="rrll-recep-fecha-${numero}" value="${hoyISO}" class="${INPUT}">
                <p class="text-[10px] text-slate-400 mt-1">Fecha de subida: automática</p>
                <label class="block ${LABEL} mt-3 mb-1">Cargo firmado (PDF)</label>
                <input type="file" id="rrll-file-${numero}-firmado" accept="application/pdf"
                       class="w-full text-[11px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer border border-slate-200 rounded-lg p-1 bg-white">
                <button id="rrll-btn-recepcion-${numero}" class="mt-3 ${PRIMARIO}">Confirmar recepción</button>
            </div>`;
    } else if (bloque.recepcion) {
        hitoRecepcion = `
            <div>
                <div class="flex items-start justify-between gap-2">
                    <p class="text-[12px] font-semibold text-[#17233B]">${tituloRecepcion}</p>
                    ${CHIP('Recibida', 'ok')}
                </div>
                <p class="text-[11px] text-slate-500 mt-1">Recepción: <span class="text-slate-700">${fechaHoraRRLL(bloque.recepcion)}</span></p>
                ${bloque.recepcionRegistro ? `<p class="text-[10px] text-slate-400 mt-0.5">Subida: ${fechaHoraRRLL(bloque.recepcionRegistro)}</p>` : ''}
                ${bloque.carta_firmada_url ? `
                <div class="flex items-center gap-2 mt-2">
                    <a href="${escaparAttr(bloque.carta_firmada_url)}" target="_blank" class="${LINK}">${ICONO_PDF}Ver PDF firmado</a>
                    <button id="rrll-borrar-firmado-${numero}" title="Quitar este archivo"
                            class="w-5 h-5 rounded-full border border-red-100 bg-red-50 text-red-600 hover:bg-red-100 text-[10px] font-bold leading-none flex items-center justify-center transition">✕</button>
                </div>` : ''}
            </div>`;
    }

    /* ---------------- carta de medida ---------------- */
    const cm = cmActual;
    let cuerpoCartaMedida = '';
    if (!cm) {
        cuerpoCartaMedida = `
            <p class="text-[11px] text-slate-500 mt-2">Primero emite la carta que comunica la medida. Se redacta aquí mismo, sin crear otro bloque.</p>
            <button id="rrll-medida-emitir-${numero}" class="mt-2 ${PRIMARIO}">Emitir carta de medida</button>`;
    } else {
        cuerpoCartaMedida = `
            <div class="flex items-center justify-between gap-2 mt-2">
                ${cm.url ? `<a href="${escaparAttr(cm.url)}" target="_blank" class="${LINK}">${ICONO_PDF}Ver PDF</a>` : '<span class="text-[11px] text-slate-400">Sin PDF</span>'}
                <button id="rrll-medida-borrar-carta-${numero}" title="Eliminar la carta y empezar de cero"
                        class="w-5 h-5 rounded-full border border-red-100 bg-red-50 text-red-600 hover:bg-red-100 text-[10px] font-bold leading-none flex items-center justify-center transition">✕</button>
            </div>
            ${cm.fecha_emision ? `<p class="text-[10px] text-slate-400 mt-1">Emitida: ${fechaHoraRRLL(cm.fecha_emision)}</p>` : ''}
            ${!cm.fecha_recepcion ? `
                <label class="block ${LABEL} mt-3 mb-1">Fecha de recepción (manual)</label>
                <input type="date" id="rrll-medida-recep-fecha-${numero}" value="${hoyISO}" class="${INPUT}">
                <p class="text-[10px] text-slate-400 mt-1">Fecha de subida: automática</p>
                <label class="block ${LABEL} mt-3 mb-1">Cargo firmado (PDF)</label>
                <input type="file" id="rrll-medida-file-${numero}" accept="application/pdf"
                       class="w-full text-[11px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer border border-slate-200 rounded-lg p-1 bg-white">
                <button id="rrll-medida-confirmar-${numero}" class="mt-2 w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold py-2.5 rounded-lg transition">Confirmar recepción de la carta</button>
            ` : `
                <div class="mt-2">
                    <p class="text-[11px] text-slate-500">Recepción: <span class="text-slate-700">${fechaHoraRRLL(cm.fecha_recepcion)}</span></p>
                    ${cm.fecha_recepcion_registro ? `<p class="text-[10px] text-slate-400 mt-0.5">Subida: ${fechaHoraRRLL(cm.fecha_recepcion_registro)}</p>` : ''}
                    ${cm.firmada_url ? `<div class="flex items-center gap-2 mt-1.5">
                        <a href="${escaparAttr(cm.firmada_url)}" target="_blank" class="${LINK}">${ICONO_PDF}Ver PDF firmado</a>
                        <button id="rrll-medida-borrar-firmado-${numero}" title="Quitar archivo"
                                class="w-5 h-5 rounded-full border border-red-100 bg-red-50 text-red-600 hover:bg-red-100 text-[10px] font-bold leading-none flex items-center justify-center">✕</button>
                    </div>` : ''}
                </div>`}
        `;
    }

    /* ---------------- acciones sobre la carta ---------------- */
    let acciones = '';
    if (bloque.recepcion && !casoCerrado) {
        acciones = `
        <div class="mt-2.5">
            <button id="rrll-add-btn-${numero}"
                    class="${medidaEnCurso ? 'hidden ' : ''}w-full border border-dashed border-slate-300 rounded-xl py-2.5 text-[11px] font-semibold text-slate-500 hover:border-[#2457E6]/50 hover:text-[#2457E6] hover:bg-slate-50 transition">
                + Añadir descargo o medida
            </button>

            <div id="rrll-menu-${numero}" class="hidden mt-2 border border-slate-200 rounded-xl bg-white p-2 space-y-1.5">
                ${!descargoActual ? `<button id="rrll-opt-descargo-${numero}" class="w-full text-left px-3 py-2 rounded-lg text-[11px] font-semibold text-[#2457E6] hover:bg-slate-50 border border-slate-200">Subir descargo</button>` : ''}
                ${esTrabajador ? `<button id="rrll-opt-medida-${numero}" class="w-full text-left px-3 py-2 rounded-lg text-[11px] font-semibold text-amber-700 hover:bg-amber-50 border border-amber-200">Pasar a medida</button>` : ''}
            </div>

            <div id="rrll-panel-descargo-${numero}" class="hidden mt-2 border border-slate-200 rounded-xl bg-white p-3">
                <label class="block ${LABEL} mb-1">Descargo (PDF)</label>
                <input type="file" id="rrll-file-descargo-${numero}" accept="application/pdf"
                       class="w-full text-[11px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer border border-slate-200 rounded-lg p-1 bg-white mb-2">
                <button id="rrll-btn-descargo-${numero}" class="${PRIMARIO}">Guardar descargo y continuar</button>
            </div>

            ${esTrabajador ? `
            <div id="rrll-panel-medida-${numero}" class="${medidaEnCurso ? '' : 'hidden '}mt-2 border border-slate-200 rounded-xl bg-white p-3">
                <p class="text-[12px] font-semibold text-[#17233B] mb-2">Medida disciplinaria</p>
                <label class="block ${LABEL} mb-1">Tipo de medida</label>
                <select id="rrll-select-medida-${numero}" ${medidaFijada ? 'disabled' : ''} class="${INPUT} disabled:bg-slate-50 disabled:text-slate-500">
                    <option value="">Selecciona la medida...</option>
                    <option value="Suspensión">Suspensión</option>
                    <option value="Amonestación">Amonestación</option>
                </select>
                <div id="rrll-medida-extra-${numero}"></div>
                ${medidaFijada ? `<p class="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mt-2">${(function () {
                    if (!cmActual) return '';
                    if (cmActual.medida === 'Suspensión') {
                        const d = cmActual.dias_suspension || 0;
                        return d + ' día' + (d === 1 ? '' : 's') + ' de suspensión';
                    }
                    if (cmActual.medida === 'Amonestación') {
                        return 'Amonestación: ' + (cmActual.afecta_incentivos ? 'sí afecta incentivos' : 'no afecta incentivos');
                    }
                    return cmActual.medida || '';
                })()}</p>` : ''}

                <div class="mt-3 pt-3 border-t border-slate-100">
                    <p class="${LABEL} mb-1">Carta de medida disciplinaria</p>
                    ${cuerpoCartaMedida}
                </div>

                <button id="rrll-btn-guardar-medida-${numero}" ${(!cm || !cm.fecha_recepcion) ? 'disabled' : ''}
                        class="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg py-2.5 transition mt-3">
                    Aplicar medida y cerrar caso
                </button>
                ${(!cm || !cm.fecha_recepcion) ? `<p class="text-[10px] text-slate-400 mt-1 text-center">Se habilita cuando la carta de medida tenga recepción confirmada.</p>` : ''}
            </div>` : ''}
        </div>`;
    }

    /* ---------------- resumen de descargo ---------------- */
    let resumenDescargo = '';
    if (descargoActual) {
        const esCon = descargoActual === 'con';
        resumenDescargo = `
        <div class="mt-2.5 border border-slate-200 rounded-xl bg-white p-3">
            <div class="flex items-center justify-between gap-2">
                <p class="text-[12px] font-semibold text-[#17233B]">Descargo</p>
                ${CHIP(esCon ? 'Presentado' : 'No presentado', esCon ? 'ok' : 'neutro')}
            </div>
            ${descargoUrlActual ? `<a href="${escaparAttr(descargoUrlActual)}" target="_blank" class="${LINK} mt-2">${ICONO_PDF}Ver descargo</a>` : ''}
        </div>`;
    }

    /* ---------------- caso cerrado ---------------- */
    let resumenCerrado = '';
    if (casoCerrado) {
        const filas = [];
        if (caso.medida_disciplinaria) {
            const detalle = (caso.medida_disciplinaria === 'Suspensión')
                ? `${caso.dias_suspension || 0} día${(caso.dias_suspension || 0) === 1 ? '' : 's'}`
                : (caso.afecta_incentivos ? 'sí afecta incentivos' : 'no afecta incentivos');
            filas.push([ 'Medida disciplinaria', `${caso.medida_disciplinaria} (${detalle})` ]);
        }
        if (cmActual) {
            if (cmActual.fecha_emision) filas.push([ 'Carta de medida emitida', fechaHoraRRLL(cmActual.fecha_emision) ]);
            if (cmActual.url) filas.push([ 'Carta de medida', { url: cmActual.url } ]);
            if (cmActual.fecha_recepcion) filas.push([ 'Recepción de la carta', fechaHoraRRLL(cmActual.fecha_recepcion) ]);
            if (cmActual.fecha_recepcion_registro) filas.push([ 'Subida del cargo', fechaHoraRRLL(cmActual.fecha_recepcion_registro) ]);
            if (cmActual.firmada_url) filas.push([ 'Cargo firmado', { url: cmActual.firmada_url } ]);
        }
        if (caso.fecha_cierre) filas.push([ 'Fecha de cierre', fechaHoraRRLL(caso.fecha_cierre) ]);

        resumenCerrado = `
        <div class="mt-2.5 border border-slate-200 rounded-xl bg-white p-3">
            <div class="flex items-center gap-2 mb-2">
                <span class="w-5 h-5 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"/></svg>
                </span>
                <p class="text-[12px] font-semibold text-[#17233B]">Caso cerrado</p>
            </div>
            <div class="space-y-1">
                ${filas.map(([k, v]) => `
                    <div class="flex items-start justify-between gap-3">
                        <span class="text-[11px] text-slate-400">${k}</span>
                        ${(v && v.url)
                            ? `<a href="${escaparAttr(v.url)}" target="_blank" class="text-[11px] font-semibold text-[#2457E6] hover:underline">Ver PDF</a>`
                            : `<span class="text-[11px] text-slate-700 text-right">${escaparHTML(v)}</span>`}
                    </div>`).join('')}
            </div>
        </div>`;
    }

    /* ---------------- tarjeta ---------------- */
    const estadoCarta = bloque.recepcion ? CHIP('Recibida', 'ok')
        : (bloque.emision ? CHIP('Emitida', 'ok') : CHIP('Pendiente', 'neutro'));

    return `
    <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div class="p-4">
            <div class="flex items-start gap-3">
                <div class="w-9 h-9 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center flex-shrink-0">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                </div>
                <div class="flex-1 min-w-0">
                    <div class="flex items-center justify-between gap-2">
                        <p class="text-[13px] font-semibold text-[#17233B]">${escaparHTML(bloque.titulo)}</p>
                        ${estadoCarta}
                    </div>
                    ${hitoEmision}
                </div>
            </div>
        </div>
        ${hitoRecepcion ? `<div class="px-4 pb-4 border-t border-slate-100 pt-3">${hitoRecepcion}</div>` : ''}
    </div>
    ${acciones}
    ${resumenDescargo}
    ${resumenCerrado}
    `;
}

function renderBloqueBorrador(bloque, h) {
    const esSup = (bloque.tipo === 'supervisor');
    const LABEL = 'text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400';
    const INPUT = 'w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2457E6]/25';

    return `
    <div class="border border-dashed border-[#2457E6]/40 rounded-xl bg-slate-50/60 p-4">
        <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#2457E6]">Nueva carta</p>
        <p class="text-[12px] font-semibold text-[#17233B] mt-0.5 mb-3">Documento por crear</p>

        <label class="block ${LABEL} mb-1">Dirigida a</label>
        <select id="rrll-bor-tipo" class="${INPUT} mb-3">
            <option value="trabajador" ${esSup ? '' : 'selected'}>Trabajador</option>
            <option value="supervisor" ${esSup ? 'selected' : ''}>Supervisor / jefe / encargado</option>
        </select>

        <div id="rrll-bor-trabajador" class="${esSup ? 'hidden' : ''}">
            <label class="block ${LABEL} mb-1">Destinatario</label>
            <p class="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-700">${escaparHTML(h.TRABAJADOR) || '—'}</p>
        </div>

        <div id="rrll-bor-supervisor" class="${esSup ? '' : 'hidden'}">
            <label class="block ${LABEL} mb-1">Nombre del destinatario</label>
            <input type="text" id="rrll-bor-nombre" placeholder="Escribe el nombre" class="${INPUT}">
        </div>

        <div class="flex gap-2 mt-4">
            <button id="rrll-bor-cancelar" class="flex-1 border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold py-2 rounded-lg hover:bg-slate-50 transition">Cancelar</button>
            <button id="rrll-bor-crear" class="flex-1 bg-[#2457E6] hover:bg-[#1d46bd] text-white text-[11px] font-semibold py-2 rounded-lg transition">Crear carta</button>
        </div>
    </div>`;
}

function bindEventosPasos() {
    const caso = rrllCasoActual;
    const h = rrllHallazgoActual;
    const bloques = calcularBloquesRRLL(caso);
    const cmActual = cartaMedidaDe(caso);
    const medidaFijada = !!(cmActual && cmActual.medida);

    const mostrarPanel = (num, panel) => {
        ['descargo', 'medida', 'carta'].forEach(p => {
            document.getElementById(`rrll-panel-${p}-${num}`)?.classList.add('hidden');
        });
        document.getElementById(`rrll-panel-${panel}-${num}`)?.classList.remove('hidden');
        document.getElementById(`rrll-menu-${num}`)?.classList.add('hidden');
    };

    document.getElementById('rrll-nav-prev')?.addEventListener('click', () => {
        if (rrllBloqueActual > 1) {
            rrllBloqueActual--;
            renderizarDrawerRRLL();
        }
    });
    document.getElementById('rrll-nav-next')?.addEventListener('click', () => {
        if (rrllBloqueActual < bloques.length) {
            rrllBloqueActual++;
            renderizarDrawerRRLL();
        }
    });
    document.querySelectorAll('.rrll-dot').forEach(dot => {
        dot.addEventListener('click', () => {
            const n = parseInt(dot.dataset.bloque);
            if (n >= 1 && n <= bloques.length) {
                rrllBloqueActual = n;
                renderizarDrawerRRLL();
            }
        });
    });

    const numBloqueActual = bloques[rrllBloqueActual - 1]?.numero || 1;

    // Todas las cartas se generan con el editor propio (ver carta-rrll.js)
    const abrirEditorCarta = (num, dest) => {
        if (window.CartaRRLL) window.CartaRRLL.abrir(num, dest);
        else alert('❌ No se cargó el generador de cartas. Recarga la página.');
    };

    document.getElementById('rrll-btn-generar-1')?.addEventListener('click', () => abrirEditorCarta(1));

    document.querySelectorAll('.rrll-btn-editar-carta').forEach(btn => {
        btn.addEventListener('click', () => {
            abrirEditorCarta(parseInt(btn.dataset.cartaNum, 10) || 1, btn.dataset.cartaDest || '');
        });
    });

    if (numBloqueActual >= 2) {
        document.getElementById(`rrll-btn-generar-${numBloqueActual}`)?.addEventListener('click', () => {
            const destSelect = document.getElementById(`rrll-dest-${numBloqueActual}`)?.value;
            const destOtro = document.getElementById(`rrll-dest-${numBloqueActual}-otro`)?.value?.trim() || '';
            const destinatario = destSelect === '__otro__' ? destOtro : destSelect;
            if (!destinatario) { alert('⚠️ Ingresa el destinatario.'); return; }
            abrirEditorCarta(numBloqueActual, destinatario);
        });

        document.getElementById(`rrll-dest-${numBloqueActual}`)?.addEventListener('change', (e) => {
            const otroInput = document.getElementById(`rrll-dest-${numBloqueActual}-otro`);
            if (e.target.value === '__otro__') otroInput.classList.remove('hidden');
            else otroInput.classList.add('hidden');
        });
    }

    document.getElementById(`rrll-btn-recepcion-${numBloqueActual}`)?.addEventListener('click', async () => {
    const file = document.getElementById(`rrll-file-${numBloqueActual}-firmado`)?.files[0];
    if (!file) { alert('⚠️ Sube el PDF del cargo firmado.'); return; }
    if (file.type !== 'application/pdf') { alert('⚠️ El archivo debe ser PDF.'); return; }
    try {
        const num = numBloqueActual;
        const path = `${h.COD_HALLAZGO}/carta_${num}_FIRMADA_${Date.now()}.pdf`;
        const { error: upErr } = await supabaseClient.storage.from('relaciones-cargos').upload(path, file, { contentType: 'application/pdf', upsert: true });
        if (upErr) throw upErr;
        const { data: urlData } = supabaseClient.storage.from('relaciones-cargos').getPublicUrl(path);
        const url = urlData.publicUrl;

        const inputFecha = document.getElementById(`rrll-recep-fecha-${num}`);
        const fechaManual = inputFecha && inputFecha.value
            ? new Date(inputFecha.value + 'T12:00:00').toISOString()
            : new Date().toISOString();
        const fechaSubida = new Date().toISOString();

        if (num === 1) {
            await guardarPaso(caso.id, {
                cargo_1_firmado_url: url,
                fecha_recepcion_1: fechaManual,
                meta: { ...(caso.meta || {}), recepcion_1_registro: fechaSubida },
                paso_actual: 3
            });
        } else {
            const { data: casoFresh } = await supabaseClient
                .from('relaciones_casos')
                .select('cartas_adicionales')
                .eq('id', caso.id)
                .single();
            const cartas = Array.isArray(casoFresh?.cartas_adicionales) ? [...casoFresh.cartas_adicionales] : [];
            const idx = num - 2;
            if (cartas[idx]) {
                cartas[idx] = {
                    ...cartas[idx],
                    fecha_recepcion: fechaManual,
                    fecha_recepcion_registro: fechaSubida,
                    carta_firmada_url: url
                };
            } else {
                cartas[idx] = {
                    numero: num,
                    destinatario: '',
                    url: null,
                    fecha_emision: null,
                    fecha_recepcion: new Date().toISOString(),
                    carta_firmada_url: url,
                    descargo: null,
                    descargo_url: null
                };
            }
            await guardarPaso(caso.id, { cartas_adicionales: cartas });
        }
        await abrirDrawerRRLL(h.COD_HALLAZGO);
        await cargarTablaRRLL();
        await cargarPanelAvisos();
    } catch (err) { alert('Error: ' + err.message); }
});


    /* Quitar el PDF de recepcion subido por error */
    document.getElementById(`rrll-borrar-firmado-${rrllBloqueActual}`)?.addEventListener('click', async () => {
        const num = rrllBloqueActual;
        if (!confirm('¿Quitar el cargo de recepción subido?')) return;
        try {
            if (num === 1) {
                await guardarPaso(caso.id, { cargo_1_firmado_url: null });
            } else {
                const { data: fresh } = await supabaseClient
                    .from('relaciones_casos')
                    .select('cartas_adicionales')
                    .eq('id', caso.id)
                    .single();
                const cartas = Array.isArray(fresh?.cartas_adicionales) ? [...fresh.cartas_adicionales] : [];
                const idx = num - 2;
                if (cartas[idx]) cartas[idx] = { ...cartas[idx], carta_firmada_url: null };
                await guardarPaso(caso.id, { cartas_adicionales: cartas });
            }
            await abrirDrawerRRLL(h.COD_HALLAZGO);
            await cargarTablaRRLL();
        } catch (err) { alert('Error: ' + err.message); }
    });

    document.getElementById(`rrll-add-btn-${numBloqueActual}`)?.addEventListener('click', () => {
        document.getElementById(`rrll-menu-${numBloqueActual}`)?.classList.toggle('hidden');
    });

    document.getElementById(`rrll-opt-descargo-${numBloqueActual}`)?.addEventListener('click', () => mostrarPanel(numBloqueActual, 'descargo'));
    document.getElementById(`rrll-opt-medida-${numBloqueActual}`)?.addEventListener('click', () => mostrarPanel(numBloqueActual, 'medida'));
    document.getElementById('rrll-add-carta-top')?.addEventListener('click', () => {
        rrllBorrador = { tipo: 'trabajador' };
        rrllBloqueActual = calcularBloquesRRLL(caso).length;
        renderizarDrawerRRLL();
    });

    if (bloques[rrllBloqueActual - 1] && bloques[rrllBloqueActual - 1].esBorrador) {
        const selTipo = document.getElementById('rrll-bor-tipo');
        selTipo?.addEventListener('change', (e) => {
            const esSup = e.target.value === 'supervisor';
            document.getElementById('rrll-bor-trabajador')?.classList.toggle('hidden', esSup);
            document.getElementById('rrll-bor-supervisor')?.classList.toggle('hidden', !esSup);
        });

        document.getElementById('rrll-bor-cancelar')?.addEventListener('click', () => {
            rrllBorrador = null;
            rrllBloqueActual = Math.max(1, rrllBloqueActual - 1);
            renderizarDrawerRRLL();
        });

        document.getElementById('rrll-bor-crear')?.addEventListener('click', () => {
            const tipo = selTipo?.value || 'trabajador';
            let destino = '';
            if (tipo === 'supervisor') {
                destino = document.getElementById('rrll-bor-nombre')?.value?.trim() || '';
                if (!destino) { alert('\u26A0\uFE0F Escribe el nombre del destinatario.'); return; }
            } else {
                destino = h.TRABAJADOR || '';
            }
            if (window.CartaRRLL) window.CartaRRLL.abrir(rrllBloqueActual, destino, tipo);
            else alert('\u274C No se carg\u00F3 el generador de cartas.');
        });
    }

    document.getElementById(`rrll-btn-descargo-${numBloqueActual}`)?.addEventListener('click', async () => {
        const num = numBloqueActual;
        const file = document.getElementById(`rrll-file-descargo-${num}`)?.files[0];
        if (!file) { alert('⚠️ Sube el PDF del descargo.'); return; }
        if (file.type !== 'application/pdf') { alert('⚠️ El archivo debe ser PDF.'); return; }
        try {
            const path = `${h.COD_HALLAZGO}/descargo_carta_${num}_${Date.now()}.pdf`;
            const { error: upErr } = await supabaseClient.storage.from('relaciones-cargos').upload(path, file, { contentType: 'application/pdf', upsert: true });
            if (upErr) throw upErr;
            const { data: urlData } = supabaseClient.storage.from('relaciones-cargos').getPublicUrl(path);
            const url = urlData.publicUrl;
            if (num === 1) {
                await guardarPaso(caso.id, { descargo: 'con', descargo_url: url, paso_actual: 4 });
                await abrirDrawerRRLL(h.COD_HALLAZGO);
                await cargarTablaRRLL();
                await cargarPanelAvisos();
                return;
            }


            const { data: casoFresh } = await supabaseClient
                .from('relaciones_casos')
                .select('cartas_adicionales')
                .eq('id', caso.id)
                .single();
            const cartas = Array.isArray(casoFresh?.cartas_adicionales) ? [...casoFresh.cartas_adicionales] : [];
            const idx = num - 2;
            if (cartas[idx]) {
                cartas[idx] = { ...cartas[idx], descargo: 'con', descargo_url: url };
            } else {
                cartas[idx] = {
                    numero: num,
                    destinatario: '',
                    url: null,
                    fecha_emision: null,
                    fecha_recepcion: null,
                    descargo: 'con',
                    descargo_url: url
                };
            }
            await guardarPaso(caso.id, { cartas_adicionales: cartas });
            await abrirDrawerRRLL(h.COD_HALLAZGO);
            await cargarTablaRRLL();
        } catch (err) { alert('Error: ' + err.message); }
    });

    /* Carta de medida disciplinaria: emitir, editar, recepcion */
    document.getElementById(`rrll-medida-emitir-${numBloqueActual}`)?.addEventListener('click', async () => {
        const num = numBloqueActual;
        const medida = document.getElementById(`rrll-select-medida-${num}`)?.value;
        if (!medida) { alert('⚠️ Selecciona la medida antes de generar la carta.'); return; }

        const previo = { ...(cartaMedidaDe(caso) || {}) };
        previo.medida = medida;
        if (medida === 'Suspensión') {
            previo.dias_suspension = parseInt(document.getElementById(`rrll-dias-susp-${num}`)?.value) || 1;
        } else if (medida === 'Amonestación') {
            previo.afecta_incentivos = document.getElementById(`rrll-afecta-${num}`)?.value === 'true';
        }

        try {
            await guardarPaso(caso.id, { meta: { ...(caso.meta || {}), carta_medida: previo } });
            caso.meta = { ...(caso.meta || {}), carta_medida: previo };
        } catch (err) { alert('Error: ' + err.message); return; }

        if (window.CartaRRLL) window.CartaRRLL.abrir(num, h.TRABAJADOR || '', 'trabajador', 'medida');
    });

    /* Eliminar la carta de medida y empezar de cero */
    document.getElementById(`rrll-medida-borrar-carta-${numBloqueActual}`)?.addEventListener('click', async () => {
        if (!confirm('¿Eliminar la carta de medida? Se borra la medida elegida y podrás empezar de nuevo.')) return;
        try {
            const meta = { ...(caso.meta || {}) };
            meta.carta_medida = null;
            await guardarPaso(caso.id, { meta });
            await abrirDrawerRRLL(h.COD_HALLAZGO);
        } catch (err) { alert('Error: ' + err.message); }
    });

    document.getElementById(`rrll-medida-confirmar-${numBloqueActual}`)?.addEventListener('click', async () => {
        const num = numBloqueActual;
        const input = document.getElementById(`rrll-medida-recep-fecha-${num}`);
        const archivo = document.getElementById(`rrll-medida-file-${num}`)?.files?.[0];
        if (!archivo) { alert('⚠️ Sube el cargo firmado en PDF.'); return; }
        if (archivo.type !== 'application/pdf') { alert('⚠️ El archivo debe ser PDF.'); return; }

        try {
            const path = `${h.COD_HALLAZGO}/carta_medida_${num}_firmada_${Date.now()}.pdf`;
            const subida = await supabaseClient.storage
                .from('relaciones-cargos')
                .upload(path, archivo, { contentType: 'application/pdf', upsert: true });
            if (subida.error) throw subida.error;
            const url = supabaseClient.storage.from('relaciones-cargos').getPublicUrl(path).data.publicUrl;

            const cm = { ...(cartaMedidaDe(caso) || {}) };
            cm.fecha_recepcion = input && input.value ? new Date(input.value + 'T12:00:00').toISOString() : new Date().toISOString();
            cm.fecha_recepcion_registro = new Date().toISOString();
            cm.firmada_url = url;

            await guardarPaso(caso.id, { meta: { ...(caso.meta || {}), carta_medida: cm } });
            await abrirDrawerRRLL(h.COD_HALLAZGO);
            await cargarTablaRRLL();
        } catch (err) { alert('Error: ' + err.message); }
    });

    document.getElementById(`rrll-medida-borrar-firmado-${numBloqueActual}`)?.addEventListener('click', async () => {
        if (!confirm('¿Quitar el cargo firmado de la carta de medida?')) return;
        try {
            const cm = { ...(cartaMedidaDe(caso) || {}) };
            cm.firmada_url = null;
            cm.fecha_recepcion = null;
            cm.fecha_recepcion_registro = null;
            await guardarPaso(caso.id, { meta: { ...(caso.meta || {}), carta_medida: cm } });
            await abrirDrawerRRLL(h.COD_HALLAZGO);
        } catch (err) { alert('Error: ' + err.message); }
    });

    document.getElementById(`rrll-select-medida-${numBloqueActual}`)?.addEventListener('change', (e) => {
        const val = e.target.value;
        const extra = document.getElementById(`rrll-medida-extra-${numBloqueActual}`);
        if (!extra) return;
        if (val === 'Suspensión') {
            extra.classList.remove('hidden');
            extra.innerHTML = `<label class="text-[10px] text-slate-500 uppercase tracking-wider font-semibold block mt-2">Días de suspensión</label>
                <input type="number" id="rrll-dias-susp-${numBloqueActual}" min="1" value="1" class="w-full bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500">`;
        } else if (val === 'Amonestación') {
            extra.classList.remove('hidden');
            extra.innerHTML = `<label class="text-[10px] text-slate-500 uppercase tracking-wider font-semibold block mt-2">¿Afecta incentivos?</label>
                <select id="rrll-afecta-${numBloqueActual}" class="w-full bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500">
                    <option value="true">Sí, afecta incentivos</option>
                    <option value="false">No afecta incentivos</option>
                </select>`;
        } else { extra.classList.add('hidden'); extra.innerHTML = ''; }
    });

    document.getElementById(`rrll-btn-guardar-medida-${numBloqueActual}`)?.addEventListener('click', async () => {
        const num = numBloqueActual;
        const medida = document.getElementById(`rrll-select-medida-${num}`)?.value
            || (cmActual && cmActual.medida) || '';
        if (!medida) { alert('⚠️ Selecciona la medida.'); return; }

        const cm = cartaMedidaDe(caso);
        if (!cm || !cm.fecha_recepcion) {
            alert('⚠️ Primero emite la carta de medida y confirma su recepción.');
            return;
        }
        const payload = { medida_disciplinaria: medida, paso_actual: 8, fecha_cierre: new Date().toISOString() };
        if (medida === 'Suspensión') {
            const dias = parseInt(document.getElementById(`rrll-dias-susp-${num}`)?.value)
                || (cmActual && cmActual.dias_suspension) || 0;
            if (!dias || dias < 1) { alert('⚠️ Ingresa días de suspensión válidos.'); return; }
            payload.dias_suspension = dias;
        } else if (medida === 'Amonestación') {
            const valorAfecta = document.getElementById(`rrll-afecta-${num}`)?.value;
            payload.afecta_incentivos = (valorAfecta != null)
                ? valorAfecta === 'true'
                : !!(cmActual && cmActual.afecta_incentivos);
        }
        try {
            await guardarPaso(caso.id, payload);
            await abrirDrawerRRLL(h.COD_HALLAZGO);
            await cargarTablaRRLL();
        } catch (err) { alert('Error: ' + err.message); }
    });
    /* Restaurar la medida ya elegida (los campos extra deben existir ya) */
    if (medidaFijada && cmActual && cmActual.medida) {
        const selMedida = document.getElementById(`rrll-select-medida-${numBloqueActual}`);
        if (selMedida) {
            selMedida.value = cmActual.medida;
            selMedida.dispatchEvent(new Event('change'));

            const inputDias = document.getElementById(`rrll-dias-susp-${numBloqueActual}`);
            if (inputDias && cmActual.dias_suspension) inputDias.value = cmActual.dias_suspension;

            const selAfecta = document.getElementById(`rrll-afecta-${numBloqueActual}`);
            if (selAfecta && cmActual.afecta_incentivos != null) {
                selAfecta.value = cmActual.afecta_incentivos ? 'true' : 'false';
            }
        }
    }

}

async function guardarPaso(casoId, payload) {
    if (casoId) {
        const { error } = await supabaseClient
            .from('relaciones_casos')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', casoId);
        if (error) throw error;
    } else {
        const { error } = await supabaseClient
            .from('relaciones_casos')
            .insert([{ hallazgo_id: rrllHallazgoActual.COD_HALLAZGO, ...payload }]);
        if (error) throw error;
    }
}

// ==========================================
// EVENTOS RRLL GLOBALES
// ==========================================
document.getElementById('modal-historial-lista')?.addEventListener('click', (e) => {
    const img = e.target.closest('img[data-historial-lightbox-url]');
    if (img) abrirLightboxHallazgo(img.dataset.historialLightboxUrl);
});
document.getElementById('relaciones-btn-prev')?.addEventListener('click', () => {
    if (rrllPaginaActual > 1) { rrllPaginaActual--; cargarTablaRRLL(); }
});
document.getElementById('relaciones-btn-next')?.addEventListener('click', () => {
    if (rrllPaginaActual < rrllTotalPaginas) { rrllPaginaActual++; cargarTablaRRLL(); }
});
let timeoutBuscadorRRLL;
document.getElementById('relaciones-buscador')?.addEventListener('input', (e) => {
    clearTimeout(timeoutBuscadorRRLL);
    timeoutBuscadorRRLL = setTimeout(() => {
        rrllSearchTerm = e.target.value;
        rrllPaginaActual = 1;
        cargarTablaRRLL();
    }, 500);
});
document.getElementById('btn-cerrar-drawer')?.addEventListener('click', cerrarDrawerRRLL);
document.getElementById('relaciones-drawer-overlay')?.addEventListener('click', cerrarDrawerRRLL);
document.getElementById('relaciones-tabla-body')?.addEventListener('click', (e) => {
    const btnHist = e.target.closest('.btn-historial-trabajador');
    if (btnHist) {
        e.stopPropagation();
        abrirModalHistorialTrabajador(btnHist.dataset.workerName, btnHist.dataset.workerDni);
        return;
    }
    const tr = e.target.closest('tr[data-hallazgo-id]');
    if (tr) abrirDrawerRRLL(tr.dataset.hallazgoId);
});

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const drawer = document.getElementById('relaciones-drawer');
    if (drawer && drawer.classList.contains('active')) {
        cerrarDrawerRRLL();
    }
});

// ==========================================
// 21. HISTORIAL DE FALTAS POR TRABAJADOR
// ==========================================
async function abrirModalHistorialTrabajador(nombre, dni) {
    const titulo = document.getElementById('modal-historial-titulo');
    const sub = document.getElementById('modal-historial-sub');
    const resumen = document.getElementById('modal-historial-resumen');
    const lista = document.getElementById('modal-historial-lista');

    titulo.textContent = nombre || 'Trabajador';
    sub.textContent = dni ? `DNI ${dni}` : '';
    resumen.innerHTML = '<p class="text-sm text-slate-400 italic">Cargando…</p>';
    lista.innerHTML = '';

    const modal = document.getElementById('modal-historial-trabajador');
    modal.classList.remove('hidden');
    modal.classList.add('flex');

    try {
        let q = consultarHallazgosVisibles('"COD_HALLAZGO","FECHA_ACONTECIMIENTO","DESC_AREA","DESC_SECCION","ACONTECIMIENTO","ESTADO"')
            .eq('"DESC_EVENTO"', 'Acto Subestandar')
            .neq('"ESTADO"', 'Anulado');

        q = filtrarAnio(q, rrllFiltroAnio);
        if (dni) q = q.eq('"NRO_DOC"', dni);
        else if (nombre) q = q.eq('"TRABAJADOR"', nombre);

        const { data: hallazgos, error: errH } = await q;
        if (errH) throw errH;

        if (!hallazgos || hallazgos.length === 0) {
            resumen.innerHTML = '<p class="text-sm text-slate-400 italic">Sin hallazgos registrados.</p>';
            return;
        }

        const ids = hallazgos.map(h => h.COD_HALLAZGO);
        const { data: faltasData, error: errF } = await supabaseClient
            .from('hallazgo_faltas')
            .select('hallazgo_id, falta_id, catalogo_faltas(nombre)')
            .in('hallazgo_id', ids);
        if (errF) throw errF;
        const { data: fotosData } = await supabaseClient
            .from('imagenes_hallazgos')
            .select('hallazgo_id, storage_path, destacada, created_at')
            .in('hallazgo_id', ids)
            .order('destacada', { ascending: false })
            .order('created_at', { ascending: true });

        const fotoPorHallazgo = {};
        (fotosData || []).forEach(f => {
            if (!fotoPorHallazgo[f.hallazgo_id]) {
                fotoPorHallazgo[f.hallazgo_id] = f.storage_path;
            }
        });

        const faltasPorHallazgo = {};
        (faltasData || []).forEach(r => {
            if (!faltasPorHallazgo[r.hallazgo_id]) faltasPorHallazgo[r.hallazgo_id] = [];
            faltasPorHallazgo[r.hallazgo_id].push(r.catalogo_faltas?.nombre || `Falta #${r.falta_id}`);
        });

        const totalHallazgos = hallazgos.length;

        resumen.innerHTML = `
            <div class="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <p class="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Hallazgos</p>
                <p class="text-2xl font-bold text-slate-800 leading-tight">${totalHallazgos}</p>
            </div>
        `;

        lista.innerHTML = hallazgos.map(h => {
            const faltas = faltasPorHallazgo[h.COD_HALLAZGO] || [];
            const faltasHtml = faltas.length > 0
                ? faltas.map(f => `<span class="inline-block bg-emerald-100 text-emerald-800 text-[11px] font-semibold px-2 py-0.5 rounded-full mr-1 mb-1">${escaparHTML(f)}</span>`).join('')
                : '<span class="text-xs text-slate-400 italic">Sin faltas etiquetadas</span>';

            const fotoPath = fotoPorHallazgo[h.COD_HALLAZGO];
            const fotoUrl = fotoPath ? urlFotoHallazgo(fotoPath) : null;

            return `
                <div class="border border-slate-200 rounded-lg p-3 bg-white flex gap-3">
                    ${fotoUrl
                        ? `<img src="${escaparAttr(fotoUrl)}"
                                alt="${escaparAttr(h.COD_HALLAZGO)}"
                                class="w-24 h-24 object-cover rounded-lg cursor-zoom-in border border-slate-200 flex-shrink-0"
                                loading="lazy"
                                data-historial-lightbox-url="${escaparAttr(fotoUrl)}">`
                        : `<div class="w-24 h-24 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-300 flex-shrink-0">
                              <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                                        d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path>
                              </svg>
                           </div>`}
                    <div class="flex-1 min-w-0">
                        <div class="flex justify-between items-start gap-2 mb-2">
                            <div class="min-w-0">
                                <p class="text-xs font-bold text-slate-800">${escaparHTML(h.COD_HALLAZGO)}</p>
                                <p class="text-[11px] text-slate-500">${escaparHTML(h.FECHA_ACONTECIMIENTO) || '-'}</p>
                            </div>
                        </div>
                        <div class="mb-2">${faltasHtml}</div>
                        <p class="text-[11px] text-slate-600 leading-relaxed">${escaparHTML((h.ACONTECIMIENTO || '').substring(0, 140))}${(h.ACONTECIMIENTO || '').length > 140 ? '...' : ''}</p>
                    </div>
                </div>
            `;
        }).join('');

    } catch (err) {
        console.error('Error historial:', err);
        resumen.innerHTML = `<p class="text-sm text-red-500">Error: ${escaparHTML(err.message)}</p>`;
    }
}

function cerrarModalHistorialTrabajador() {
    const modal = document.getElementById('modal-historial-trabajador');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

// ==========================================
// INICIO
// ==========================================
init();


document.getElementById('btn-cambiar-pass')?.addEventListener('click', abrirModalPasswordAIP);
document.getElementById('aip-pass-cancelar')?.addEventListener('click', cerrarModalPasswordAIP);
document.getElementById('aip-pass-guardar')?.addEventListener('click', guardarPasswordAIP);
