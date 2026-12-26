/* Vista de condiciones y orden de prioridad guardado en este navegador. */
(function () {
    'use strict';

    const gerenciaEl = document.getElementById('condiciones-gerencia');
    const areaEl = document.getElementById('condiciones-area');
    const estadoEl = document.getElementById('condiciones-estado');
    const anioEl = document.getElementById('condiciones-anio');
    const listaEl = document.getElementById('condiciones-lista');
    const tituloListaEl = document.getElementById('condiciones-titulo-lista');
    const contadorEl = document.getElementById('condiciones-contador');
    const visorEl = document.getElementById('condiciones-lightbox');
    const visorImagenEl = document.getElementById('condiciones-lightbox-imagen');
    const visorContadorEl = document.getElementById('condiciones-lightbox-contador');
    const visorAnteriorEl = document.getElementById('condiciones-lightbox-anterior');
    const visorSiguienteEl = document.getElementById('condiciones-lightbox-siguiente');
    let condiciones = null;
    let fotosPorCodigo = new Map();
    let visibles = [];
    let cargando = null;
    let anioInicializado = false;
    let arrastre = null;
    let galeria = null;
    let overflowAnterior = '';
    let mostrarTodas = false;
    const alternar = document.createElement('button');
    alternar.type = 'button';
    alternar.className = 'ml-2 underline';
    alternar.onclick = () => {
        mostrarTodas = !mostrarTodas;
        renderizar();
    };

    function seleccionCampo() {
        return codigosCampo({ anio: anioEl.value, evento: 'Condicion Subestandar',
            estado: estadoEl.value, gerencia: gerenciaEl.value });
    }

    function claveOrden() {
        return 'aip-condiciones-orden-v1:' + JSON.stringify([
            gerenciaEl.value, areaEl.value, estadoEl.value,
            ...(anioEl.value ? [anioEl.value] : []),
            ...(seleccionCampo() && !mostrarTodas ? ['muestra'] : [])
        ]);
    }

    function leerOrden() {
        try {
            const valor = JSON.parse(localStorage.getItem(claveOrden()) || '[]');
            return Array.isArray(valor) ? valor.map(String) : [];
        } catch (_) { return []; }
    }

    function guardarOrden() {
        const codigos = [...listaEl.querySelectorAll('[data-condicion-codigo]')]
            .map(el => el.dataset.condicionCodigo);
        try { localStorage.setItem(claveOrden(), JSON.stringify(codigos)); }
        catch (error) { console.warn('No se pudo guardar el orden de condiciones:', error); }
        visibles.sort((a, b) => codigos.indexOf(String(a.COD_HALLAZGO)) - codigos.indexOf(String(b.COD_HALLAZGO)));
        actualizarNumeros();
    }

    function llenarSelect(el, valores, previo) {
        el.replaceChildren(new Option('Todas', ''));
        valores.forEach(valor => el.add(new Option(embellecer(valor), valor)));
        el.value = valores.includes(previo) ? previo : '';
    }

    function actualizarAreas() {
        const previo = areaEl.value;
        const areas = [...new Set(condiciones
            .filter(c => !gerenciaEl.value || c.DESC_AREA === gerenciaEl.value)
            .map(c => c.DESC_SECCION).filter(Boolean))].sort();
        llenarSelect(areaEl, areas, previo);
    }

    async function consultarCondiciones() {
        const filas = [];
        for (let desde = 0; ; desde += 1000) {
            const { data, error } = await consultarHallazgosPanel('"COD_HALLAZGO","DESC_AREA","DESC_SECCION","ESTADO","ACONTECIMIENTO","FECHA_ACONTECIMIENTO","created_at"')
                .eq('"DESC_EVENTO"', 'Condicion Subestandar')
                .neq('"ESTADO"', 'Anulado')
                .order('created_at', { ascending: false })
                .range(desde, desde + 999);
            if (error) throw error;
            filas.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        return filas.filter(c => c.COD_HALLAZGO);
    }

    async function consultarFotos(filas) {
        const mapa = new Map();
        const ids = [...new Set(filas.map(c => c.COD_HALLAZGO))];
        for (let i = 0; i < ids.length; i += 100) {
            const { data, error } = await supabaseClient.from('imagenes_hallazgos')
                .select('hallazgo_id,storage_path,destacada,created_at')
                .in('hallazgo_id', ids.slice(i, i + 100));
            if (error) throw error;
            for (const foto of data || []) {
                const codigo = String(foto.hallazgo_id);
                if (!mapa.has(codigo)) mapa.set(codigo, []);
                mapa.get(codigo).push(foto);
            }
        }
        for (const fotos of mapa.values()) {
            fotos.sort((a, b) => Number(Boolean(b.destacada)) - Number(Boolean(a.destacada)) ||
                String(a.created_at || '').localeCompare(String(b.created_at || '')));
        }
        return mapa;
    }

    function mostrarFotoGaleria() {
        if (!galeria) return;
        const foto = galeria.fotos[galeria.indice];
        visorImagenEl.src = urlFotoHallazgo(foto.storage_path);
        visorImagenEl.alt = `Fotografía ${galeria.indice + 1} de ${galeria.fotos.length} del hallazgo ${galeria.codigo}`;
        visorContadorEl.textContent = `${galeria.codigo} · ${galeria.indice + 1} / ${galeria.fotos.length}`;
        const varias = galeria.fotos.length > 1;
        visorAnteriorEl.classList.toggle('hidden', !varias);
        visorSiguienteEl.classList.toggle('hidden', !varias);
    }

    function abrirGaleria(codigo) {
        const fotos = fotosPorCodigo.get(codigo) || [];
        if (!fotos.length) return;
        galeria = { codigo, fotos, indice: 0 };
        mostrarFotoGaleria();
        visorEl.classList.remove('hidden');
        visorEl.classList.add('flex');
        overflowAnterior = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.getElementById('condiciones-lightbox-cerrar').focus();
    }

    function cerrarGaleria() {
        visorEl.classList.add('hidden');
        visorEl.classList.remove('flex');
        visorImagenEl.src = '';
        document.body.style.overflow = overflowAnterior;
        galeria = null;
    }

    function cambiarFoto(paso) {
        if (!galeria || galeria.fotos.length < 2) return;
        galeria.indice = (galeria.indice + paso + galeria.fotos.length) % galeria.fotos.length;
        mostrarFotoGaleria();
    }

    function actualizarNumeros() {
        listaEl.querySelectorAll('[data-condicion-codigo]').forEach((el, i) => {
            const posicion = el.querySelector('[data-posicion]');
            if (posicion) posicion.textContent = i + 1;
        });
    }

    function renderizar() {
        arrastre = null;
        const abiertos = estadoEl.value === 'Abierto';
        const orden = abiertos ? leerOrden() : [];
        const indice = new Map(orden.map((codigo, i) => [codigo, i]));
        visibles = condiciones.filter(c =>
            (!gerenciaEl.value || c.DESC_AREA === gerenciaEl.value) &&
            (!areaEl.value || c.DESC_SECCION === areaEl.value) &&
            c.ESTADO === estadoEl.value &&
            parsearFechaHallazgo(c.FECHA_ACONTECIMIENTO).anio === anioPermitido(anioEl.value)
        ).sort((a, b) => {
            const ia = indice.get(String(a.COD_HALLAZGO));
            const ib = indice.get(String(b.COD_HALLAZGO));
            if (ia != null && ib != null) return ia - ib;
            if (ia != null) return -1;
            if (ib != null) return 1;
            return String(b.created_at || '').localeCompare(String(a.created_at || ''));
        });
        const seleccion = seleccionCampo();
        const total = visibles.length;
        if (seleccion && !mostrarTodas) {
            visibles = visibles.filter(c => c.DESC_AREA !== 'GERENCIA DE CAMPO' || seleccion.has(Number(c.COD_HALLAZGO)));
        }
        contadorEl.textContent = `${visibles.length} ${visibles.length === 1 ? 'condición' : 'condiciones'}`;
        if (seleccion) {
            if (!mostrarTodas) contadorEl.textContent = `Selección de ${visibles.length} de ${total} condiciones`;
            alternar.textContent = mostrarTodas ? 'Ver selección' : 'Ver todas';
            contadorEl.append(alternar);
        }
        tituloListaEl.textContent = abiertos ? 'Orden de prioridad' : 'Condiciones cerradas';
        listaEl.replaceChildren();
        if (!visibles.length) {
            listaEl.innerHTML = total
                ? '<p class="p-6 text-sm text-slate-500">La selección no incluye condiciones de esta área.</p>'
                : '<p class="p-6 text-sm text-slate-500">No hay condiciones para estos filtros.</p>';
            return;
        }
        const fragmento = document.createDocumentFragment();
        visibles.forEach((condicion, i) => {
            const codigo = String(condicion.COD_HALLAZGO);
            const fotos = fotosPorCodigo.get(codigo) || [];
            const foto = fotos[0];
            const url = foto ? urlFotoHallazgo(foto.storage_path) : '';
            const fila = document.createElement('article');
            fila.className = 'condicion-fila flex items-center gap-3 sm:gap-5 p-3 sm:p-4 bg-white';
            fila.dataset.condicionCodigo = codigo;
            fila.innerHTML = `
                ${abiertos ? `<span data-posicion class="flex-shrink-0 w-9 h-9 sm:w-12 sm:h-12 rounded-lg bg-emerald-700 text-white font-bold text-lg sm:text-xl flex items-center justify-center">${i + 1}</span>` : ''}
                ${url ? `<button type="button" class="condicion-foto relative w-20 h-16 sm:w-40 sm:h-24 flex-shrink-0 rounded-lg overflow-hidden cursor-zoom-in" data-codigo="${escaparAttr(codigo)}" aria-label="Ampliar ${fotos.length} ${fotos.length === 1 ? 'fotografía' : 'fotografías'} del hallazgo ${escaparAttr(codigo)}"><img src="${escaparAttr(url)}" alt="Foto del hallazgo ${escaparAttr(codigo)}" loading="lazy" class="w-full h-full object-cover">${fotos.length > 1 ? `<span class="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">1 / ${fotos.length}</span>` : ''}</button>` : '<div class="w-20 h-16 sm:w-40 sm:h-24 flex-shrink-0 rounded-lg bg-slate-100 text-slate-400 text-xs flex items-center justify-center text-center">Sin foto</div>'}
                <div class="min-w-0 flex-1">
                    <p class="text-xs sm:text-sm font-bold text-emerald-800">${escaparHTML(codigo)}</p>
                    <p class="text-xs sm:text-sm text-slate-800 mt-1 leading-snug">${escaparHTML(condicion.ACONTECIMIENTO || '(Sin descripción)')}</p>
                    <p class="text-[11px] text-slate-500 mt-2">${escaparHTML(embellecer(condicion.DESC_SECCION) || 'Sin área')} · ${escaparHTML(embellecer(condicion.DESC_AREA) || 'Sin gerencia')}</p>
                    <span class="inline-block mt-1 text-[11px] font-semibold ${condicion.ESTADO === 'Cerrado' ? 'text-emerald-700' : 'text-rose-700'}">${escaparHTML(condicion.ESTADO || '')}</span>
                </div>
                ${abiertos && esAdminReal() ? `<button type="button" class="condicion-asa flex-shrink-0 p-3 rounded-lg text-slate-500 hover:bg-emerald-50 cursor-pointer" style="touch-action:none" aria-label="Mover ${escaparAttr(codigo)} para cambiar prioridad" title="Clic para mover; otro clic para guardar"><svg width="18" height="26" viewBox="0 0 18 26" fill="currentColor" aria-hidden="true"><circle cx="5" cy="5" r="2"/><circle cx="13" cy="5" r="2"/><circle cx="5" cy="13" r="2"/><circle cx="13" cy="13" r="2"/><circle cx="5" cy="21" r="2"/><circle cx="13" cy="21" r="2"/></svg></button>` : ''}
            `;
            fragmento.appendChild(fila);
        });
        listaEl.appendChild(fragmento);
    }

    async function cargar() {
        if (!usuarioVeTodo()) return;
        if (!condiciones) {
            if (!cargando) cargando = (async () => {
                listaEl.innerHTML = '<p class="p-6 text-sm text-slate-500">Cargando condiciones…</p>';
                condiciones = await consultarCondiciones();
                fotosPorCodigo = await consultarFotos(condiciones);
                const gerencias = [...new Set(condiciones.map(c => c.DESC_AREA).filter(Boolean))].sort();
                llenarSelect(gerenciaEl, gerencias, gerenciaEl.value);
                actualizarAreas();
                if (!anioInicializado) {
                    configurarAnio(anioEl, document.getElementById('filtro-anio').value);
                    anioInicializado = true;
                }
            })().finally(() => { cargando = null; });
            try { await cargando; }
            catch (error) {
                condiciones = null;
                console.error('Error cargando condiciones:', error);
                listaEl.textContent = 'No se pudieron cargar las condiciones. Vuelve a abrir esta pestaña para reintentar.';
                return;
            }
        }
        renderizar();
    }

    for (const filtro of [gerenciaEl, estadoEl, anioEl]) {
        filtro.addEventListener('change', () => { mostrarTodas = false; });
    }
    gerenciaEl.addEventListener('change', () => { actualizarAreas(); renderizar(); });
    areaEl.addEventListener('change', renderizar);
    estadoEl.addEventListener('change', renderizar);
    window.invalidarCondiciones = async (visible = false) => {
        mostrarTodas = false;
        if (cargando) await cargando.catch(() => {});
        condiciones = null;
        if (visible) await cargar();
    };
    anioEl.addEventListener('change', renderizar);
    listaEl.addEventListener('click', event => {
        const botonFoto = event.target.closest('.condicion-foto');
        if (botonFoto) abrirGaleria(botonFoto.dataset.codigo);
    });
    document.getElementById('condiciones-lightbox-cerrar').addEventListener('click', cerrarGaleria);
    visorAnteriorEl.addEventListener('click', () => cambiarFoto(-1));
    visorSiguienteEl.addEventListener('click', () => cambiarFoto(1));
    visorEl.addEventListener('click', event => { if (event.target === visorEl) cerrarGaleria(); });
    document.addEventListener('keydown', event => {
        if (!galeria) return;
        if (event.key === 'Escape') cerrarGaleria();
        else if (event.key === 'ArrowLeft') cambiarFoto(-1);
        else if (event.key === 'ArrowRight') cambiarFoto(1);
    });
    let inicioDeslizamiento = null;
    visorImagenEl.addEventListener('touchstart', event => {
        inicioDeslizamiento = event.touches[0]?.clientX ?? null;
    }, { passive: true });
    visorImagenEl.addEventListener('touchend', event => {
        if (inicioDeslizamiento == null) return;
        const diferencia = (event.changedTouches[0]?.clientX ?? inicioDeslizamiento) - inicioDeslizamiento;
        if (Math.abs(diferencia) > 45) cambiarFoto(diferencia < 0 ? 1 : -1);
        inicioDeslizamiento = null;
    }, { passive: true });

    listaEl.addEventListener('click', event => {
        const asa = event.target.closest('.condicion-asa');
        if (!asa || !esAdminReal() || estadoEl.value !== 'Abierto') return;
        if (arrastre && Date.now() - arrastre.ultimoMovimientoTactil < 300) return;
        if (arrastre) {
            if (asa !== arrastre.asa) return;
            arrastre.fila.classList.remove('arrastrando');
            asa.classList.remove('ordenando');
            guardarOrden();
            const fila = arrastre.fila;
            fila.classList.add('soltada');
            setTimeout(() => fila.classList.remove('soltada'), 300);
            arrastre = null;
            return;
        }
        const fila = asa.closest('[data-condicion-codigo]');
        arrastre = { asa, fila, ultimoMovimientoTactil: 0 };
        fila.classList.add('arrastrando');
        asa.classList.add('ordenando');
    });

    listaEl.addEventListener('pointerdown', event => {
        if (arrastre && event.pointerType === 'touch' && event.target.closest('.condicion-asa') === arrastre.asa) {
            arrastre.touchInicio = { x: event.clientX, y: event.clientY };
        }
    });

    window.addEventListener('pointermove', event => {
        if (!arrastre) return;
        if (event.pointerType === 'touch') {
            if (!arrastre.touchInicio || event.buttons === 0) return;
            if (Math.hypot(event.clientX - arrastre.touchInicio.x, event.clientY - arrastre.touchInicio.y) < 8) return;
            arrastre.ultimoMovimientoTactil = Date.now();
        }
        const destino = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-condicion-codigo]');
        if (!destino || destino === arrastre.fila || destino.parentElement !== listaEl) return;
        const mitad = destino.getBoundingClientRect().top + destino.getBoundingClientRect().height / 2;
        listaEl.insertBefore(arrastre.fila, event.clientY < mitad ? destino : destino.nextSibling);
        actualizarNumeros();
    });
    window.addEventListener('pointerup', () => { if (arrastre) arrastre.touchInicio = null; });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !arrastre) return;
        renderizar();
    });

    window.cargarVistaCondiciones = cargar;
})();
