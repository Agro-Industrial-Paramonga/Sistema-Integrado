const Cierres = (() => {
    const el = id => document.getElementById(id);
    const esc = v => escaparHTML(v);
    const fecha = iso => iso ? iso.split('-').reverse().join('/') : '—';
    const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
    const claveSesion = 'sesionCierres';
    const maestro = new Map();
    let registros, pagina = 0, filtro = 'Total', pausa = false, ocupado = false;
    const porPagina = 30;
    const filtros = ['gerencia', 'area', 'responsable', 'prioridad'];
    async function enviar(body) {
        const { data, error } = await supabaseClient.functions.invoke('cierres', { body });
        if (error) throw Error('No se pudo conectar al servicio de cierres. Comprueba la conexión y el despliegue.');
        if (data.error) throw Error(data.error);
        return data;
    }

    const sinServicio = 'Tu sesión es anterior a la activación de Supabase o ha vencido. Inicia sesión en Hallazgos para ver los cierres.';

    async function autenticar(nombre, clave) {
        localStorage.removeItem(claveSesion);
        sessionStorage.removeItem(claveSesion);
        const { data, error } = await supabaseClient.functions.invoke('cierres', {
            body: { accion: 'sesion', nombre, clave }
        });
        if (data?.usuario && data.token) {
            return { data: [{ ...data.usuario, tokenHallazgos: data.token }] };
        }
        if (data?.error) return { error: data.error };
        if (!gestionUsuariosHallazgos) {
            return supabaseClient.rpc('validar_acceso', { p_nombre: nombre, p_password: clave });
        }
        return { error: error || 'No se pudo iniciar sesión.' };
    }

    function tokenActual() {
        return usuarioActual?.tokenHallazgos || localStorage.getItem(claveSesion) || sessionStorage.getItem(claveSesion);
    }

    function salir() {
        invalidarLista();
        maestro.clear();
        const token = tokenActual() || usuarioRRLL?.tokenHallazgos;
        localStorage.removeItem(claveSesion);
        sessionStorage.removeItem(claveSesion);
        if (token) enviar({ accion: 'salir', token, nombre: usuarioActual?.nombre || usuarioRRLL?.nombre }).catch(() => {});
    }

    async function api(accion, parametros = {}) {
        const token = tokenActual();
        if (!token) throw Error(sinServicio);
        const datos = await enviar({ accion, ...parametros, nombre: usuarioActual.nombre, token });
        if (datos.vencida) {
            invalidarLista();
            throw Error(sinServicio);
        }
        return datos;
    }

    let pendiente, sesionLista, actualizado = 0, version = 0;

    function invalidarLista() {
        version++;
        registros = pendiente = sesionLista = null;
    }

    async function descargar(id) {
        const lista = [];
        while (true) {
            const tramo = await api('listar', { inicio: lista.length, limite: 1000 });
            if (id !== version || sesionLista !== tokenActual()) throw Error(sinServicio);
            lista.push(...tramo);
            // Older servers cap responses at 250 rows.
            if (tramo.length < 250) break;
        }
        registros = lista.filter(c => !/senati/i.test(c.gerencia));
        actualizado = Date.now();
        return registros;
    }

    async function cargar(forzar = false) {
        const token = tokenActual();
        if (sesionLista !== token) invalidarLista();
        if (!token) throw Error(sinServicio);
        if (pendiente) return pendiente;
        if (!forzar && registros && Date.now() - actualizado < 60000) return registros;
        sesionLista = token;
        const id = version;
        pendiente = descargar(id).finally(() => {
            if (id === version) pendiente = null;
        });
        return pendiente;
    }

    function opciones() {
        const sel = el('c-anio');
        configurarAnio(sel, sel.value || el('filtro-anio').value);
        for (const campo of filtros) {
            const control = el('c-' + campo);
            const anterior = control.value;
            const valores = [...new Set(registros.map(c => c[campo]).filter(Boolean))].sort();
            control.replaceChildren(new Option('Todos', ''));
            valores.forEach(v => control.add(new Option(v, v)));
            if (valores.includes(anterior)) control.value = anterior;
        }
    }

    function dibujar() {
        if (!registros) return;
        const anio = anioPermitido(el('c-anio').value);
        const buscar = el('c-buscar').value.toLowerCase().trim();
        const desde = el('c-desde').value, hasta = el('c-hasta').value;
        const dia = hoy();
        const base = registros.filter(c =>
            parsearFechaHallazgo(c.fecha).anio === anio &&
            c.estado_actual !== 'Anulado' &&
            filtros.every(k => !el('c-' + k).value || el('c-' + k).value === c[k]) &&
            (!desde || c.plazo >= desde) && (!hasta || (c.plazo && c.plazo <= hasta)) &&
            (!buscar || [c.codigo, c.hallazgo, c.compromiso, c.descripcion].join(' ').toLowerCase().includes(buscar))
        );
        const grupos = {
            Total: base,
            Pendientes: base.filter(c => DatosCierre.estado(c, dia) === 'Pendiente'),
            Vencidos: base.filter(c => DatosCierre.estado(c, dia) === 'Vencido'),
            Cerrados: base.filter(c => c.cierre),
            'Sin evidencia': base.filter(c => !c.archivos.length),
            'Fotos por revisar': base.filter(c => c.archivos.length !== c.fotos)
        };
        el('c-kpi').innerHTML = Object.entries(grupos).map(([k, filas]) =>
            `<button data-grupo="${k}" aria-pressed="${k === filtro}">${k}<b>${filas.length}</b></button>`).join('');
        const filas = grupos[filtro].sort((a,b) => Number(b.codigo) - Number(a.codigo));
        const paginas = Math.ceil(filas.length / porPagina);
        pagina = Math.min(pagina, Math.max(0, paginas - 1));
        el('c-lista').innerHTML = !filas.length ? '<p>' + ('Sin compromisos para estos filtros.') + '</p>' :
            `<table><thead><tr><th>Hallazgo</th><th>Compromiso</th><th>Responsable</th><th>Plazo</th><th>Estado</th><th>Fotos / previstas</th></tr></thead><tbody>` +
            filas.slice(pagina * porPagina, (pagina + 1) * porPagina).map(c => {
                const estado = DatosCierre.estado(c, dia);
                return `<tr><td><button data-hallazgo="${esc(c.hallazgo)}" data-codigo="${esc(c.codigo)}">#${esc(c.hallazgo)} ↗</button>
                    <small>${esc(c.area)}</small></td><td><small>#${esc(c.codigo)} · ${esc(c.prioridad)}</small>${esc(c.compromiso || 'Sin texto en el Excel')}</td>
                    <td>${esc(c.responsable)}</td><td>${esc(fecha(c.plazo))}</td>
                    <td class="${estado === 'Vencido' ? 'c-alerta' : ''}">${estado}<small>${esc(c.verificacion)}</small></td>
                    <td><button data-hallazgo="${esc(c.hallazgo)}" data-codigo="${esc(c.codigo)}">${c.archivos.length} / ${c.fotos} ${c.fotos !== c.archivos.length ? ' ⚠' : ''}</button></td></tr>`;
            }).join('') + '</tbody></table>';
        el('c-lista').scrollTop = 0;
        el('c-paginas').innerHTML = paginas ? `<button data-paso="-1" ${pagina ? '' : 'disabled'}>Anterior</button>
            <span>${pagina + 1} / ${paginas} · ${filas.length} compromisos</span>
            <button data-paso="1" ${pagina + 1 >= paginas ? 'disabled' : ''}>Siguiente</button>` : '';
    }

    async function mostrar(forzar = false) {
        el('c-lista').innerHTML = '<p>Cargando compromisos…</p>';
        el('c-kpi').replaceChildren();
        el('c-paginas').replaceChildren();
        try {
            await cargar(forzar);
            opciones();
            pagina = 0;
            dibujar();
        } catch (error) { el('c-lista').textContent = error.message; }
    }

    function imagen(url, titulo) {
        return `<a href="${esc(url)}" target="_blank" rel="noopener"><img loading="lazy" alt="${esc(titulo)}" src="${esc(url)}"></a>`;
    }

    async function detalle(h, codigo) {
        const ficha = el('c-ficha');
        el('c-detalle').showModal();
        el('c-detalle').scrollTop = 0;
        ficha.innerHTML = `
            <div class="c-fotos"><section id="c-iniciales"><b>Antes · Fotos iniciales</b></section>
            <section><b>Compromisos y evidencias de cierre</b><div id="c-seguimiento">Cargando…</div></section></div>`;
        const seguimiento = el('c-seguimiento');
        const encabezado = el('c-resumen-hallazgo');
        encabezado.textContent = '#' + h + (maestro.get(h)?.ESTADO ? ' · ' + maestro.get(h).ESTADO : '');
        integrarFotosHallazgo(h).catch(() => {
            if (seguimiento.isConnected) el('c-iniciales').append('No se pudieron consultar las fotos.');
        });
        try {
            const fila = maestro.get(h);
            let lista = [], aviso = '';
            try { lista = (await cargar()).filter(c => c.hallazgo === h); }
            catch (error) { aviso = error.message; }
            if (!seguimiento.isConnected || !el('c-detalle').open) return;
            seguimiento.replaceChildren();
            const primero = lista[0] || fila;
            if (!primero) {
                seguimiento.textContent = aviso || 'No hay compromisos vinculados al hallazgo #' + h;
                return;
            }
            encabezado.textContent = '#' + h + ' · ' + (fila?.ESTADO || primero.estado_actual);
            if (!lista.length) {
                seguimiento.innerHTML = `<p>${esc(aviso || 'Sin compromisos vinculados.')}</p>
                    <b>Medida correctiva del maestro</b>
                    <p>${esc(fila.MEDIDA || 'Sin medida registrada')}</p>
                    <small>Responsable</small>${esc(fila.USR_REASIGNADO && fila.USR_REASIGNADO !== '-' ? fila.USR_REASIGNADO : fila.USR_RESPONSABLE)}
                    <p>Cierre: ${esc(fila.FECHA_CIERRE || '—')} · ${esc(fila.USR_CIERRE || '—')}</p>`;
            }
            for (const c of lista) {
                const d = document.createElement('details');
                d.innerHTML = `<summary>Compromiso #${esc(c.codigo)} · ${DatosCierre.estado(c, hoy())} · ${c.archivos.length} de ${c.fotos} fotos</summary>
                    <p>${esc(c.compromiso || 'Sin texto en el Excel')}</p>
                    <div class="c-datos"><span><small>Responsable</small>${esc(c.responsable)}</span><span><small>Prioridad</small>${esc(c.prioridad)}</span>
                    <span><small>Ingreso</small>${esc(fecha(c.ingreso))}</span><span><small>Plazo</small>${esc(fecha(c.plazo))}</span>
                    <span><small>Cierre</small>${esc(fecha(c.cierre))}</span><span><small>Verificación · ${esc(c.verificacion)}</small>${esc(fecha(c.verificado))}</span></div>
                    <p><small>Observación de cierre</small>${esc(c.observacion || 'Sin observación')}</p>
                    <b>Después · Cierre</b><p class="galeria">Sin evidencia cargada</p>`;
                d.ontoggle = async () => {
                    if (!d.open || !c.archivos.length) return;
                    const galeria = d.querySelector('.galeria');
                    galeria.textContent = 'Consultando evidencias…';
                    try {
                        const fotos = await api('ver', { codigo: c.codigo });
                        galeria.innerHTML = fotos.map(f => f.signedUrl ?
                            imagen(f.signedUrl, 'Evidencia de cierre') + '<small>' + esc(f.path.split('/').pop()) + '</small>' :
                            'Foto no disponible').join('');
                    } catch (error) { galeria.textContent = error.message; }
                };
                seguimiento.append(d);
                d.open = codigo ? c.codigo === codigo : c === primero;
            }
        } catch (error) { seguimiento.textContent = error.message; }
    }

    function informe(incidencias) {
        const boton = el('c-informe');
        boton.hidden = !incidencias.length;
        boton.onclick = () => {
            const enlace = document.createElement('a');
            enlace.download = 'incidencias-cierres.txt';
            enlace.href = URL.createObjectURL(new Blob([incidencias.map(f => f.join(' · ')).join('\n')], { type: 'text/plain' }));
            enlace.click();
            setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
        };
    }

    async function importarExcel() {
        const archivo = el('archivo-compromisos').files[0];
        if (!archivo) throw Error('Selecciona el Excel de compromisos.');
        const lista = DatosCierre.leer(XLSX.read(await archivo.arrayBuffer(), { type: 'array' }));
        const sinTexto = lista.filter(c => !c.compromiso).length;
        if (!confirm(`Actualizar ${lista.length} compromisos, incluidos ${sinTexto} sin texto. ¿Continuar?`)) return 'Carga cancelada.';
        const { total } = await api('guardar', { filas: lista });
        invalidarLista();
        el('archivo-compromisos').value = '';
        return `${total} compromisos procesados. ${sinTexto} sin texto. Ya puedes revisar la carpeta de evidencias.`;
    }

    async function importarFotos() {
        const archivos = Array.from(el('carpeta-cierre').files);
        if (!archivos.length) throw Error('Selecciona la carpeta de evidencias.');
        const csv = archivos.filter(f => f.name === 'manifiesto_fotos.csv');
        if (csv.length > 1) throw Error('Selecciona una sola exportación.');
        const lista = await cargar(true);
        if (!lista.length) throw Error('Primero carga el Excel de compromisos y comprueba el maestro.');
        const plan = DatosCierre.preparar(archivos, lista, await csv[0]?.text());
        const { pendientes, incidencias, repetidas } = plan;
        const resumen = `${pendientes.length} por subir · ${repetidas} ya presentes o repetidas · ${incidencias.length} incidencias`;
        function comparar() {
            const diferencias = lista.filter(c => c.fotos !== c.archivos.length);
            for (const c of diferencias) incidencias.push(['Hallazgo ' + c.hallazgo + ', compromiso ' + c.codigo,
                c.archivos.length + ' fotos de ' + c.fotos + ' previstas']);
            informe(incidencias);
            return diferencias.length;
        }
        if (!pendientes.length) return resumen + '\n' + comparar() + ' compromisos con diferencias en fotos.';
        informe(incidencias);
        if (!confirm(resumen + (csv.length ? '' : '\nSin manifiesto. Se usarán los nombres de carpeta y archivo.') + '\n¿Subir las evidencias válidas?')) return resumen;
        const progreso = el('c-progreso');
        progreso.hidden = el('c-pausa').hidden = false;
        progreso.max = pendientes.length;
        progreso.value = 0;
        pausa = false;
        let subidas = 0, diferencias;
        const porCodigo = new Map(lista.map(c => [c.codigo, c]));
        try {
            // Limitar las fotos que se decodifican simultáneamente en el móvil.
            const tamanoLote = 2;
            for (let i = 0; i < pendientes.length && !pausa; i += tamanoLote) {
                const lote = pendientes.slice(i, i + tamanoLote);
                const tokens = await api('preparar', { rutas: lote.map(f => f.destino) });
                await Promise.all(lote.map(async ({ file, destino }, j) => {
                    try {
                        const contentType = destino.endsWith('.png') ? 'image/png' : 'image/jpeg';
                        if (!tokens[j]) throw Error('No se pudo autorizar el archivo');
                        const foto = await comprimirImagenHallazgo(file, contentType);
                        const { error } = await supabaseClient.storage.from('cierres-hallazgos')
                            .uploadToSignedUrl(destino, tokens[j], foto, { contentType, upsert: false });
                        if (error) throw error;
                        porCodigo.get(destino.split('/')[1]).archivos.push(destino);
                        subidas++;
                    } catch (error) { incidencias.push([destino, error.message]); }
                    progreso.value++;
                    el('c-resumen').textContent = `${progreso.value} de ${pendientes.length} procesadas · ${subidas} subidas`;
                }));
            }
        } finally {
            diferencias = comparar();
        }
        return `${resumen}\n${subidas} subidas · ${progreso.value - subidas} fallidas · ${pendientes.length - progreso.value} sin procesar.
${diferencias} compromisos con diferencias en fotos.
Para reanudar o reintentar, vuelve a revisar la misma carpeta.`;
    }

    async function importar(tarea) {
        if (!puedeSubirExcel() || ocupado) return;
        ocupado = true;
        excelPanelContent.classList.add('hidden');
        el('avance-cierre').hidden = false;
        el('avance-cierre').textContent = 'Ver carga';
        el('c-carga').showModal();
        el('c-progreso').hidden = el('c-informe').hidden = true;
        el('c-resumen').textContent = 'Revisando archivos…';
        try {
            el('c-resumen').textContent = await tarea();
        } catch (error) {
            el('c-resumen').textContent = error.message + '\nPuedes volver a intentar la carga.';
        } finally {
            invalidarLista();
            ocupado = false;
            el('c-pausa').hidden = true;
            el('avance-cierre').textContent = 'Ver resumen de carga';
            if (vistaActual === 'cierres') await mostrar();
        }
    }

    el('volver-cierres').onclick = () => cambiarVista('hallazgos');
    el('recargar-cierres').onclick = () => mostrar(true);
    el('subir-compromisos').onclick = () => importar(importarExcel);
    el('subir-carpeta').onclick = () => importar(importarFotos);
    el('avance-cierre').onclick = () => el('c-carga').showModal();
    el('c-pausa').onclick = () => { pausa = true; };
    el('c-filtros').oninput = () => { pagina = 0; dibujar(); };
    el('c-limpiar').onclick = () => {
        el('c-filtros').querySelectorAll('select:not(#c-anio),input').forEach(n => n.value = '');
        pagina = 0;
        filtro = 'Total';
        dibujar();
    };
    document.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-cerrar')) b.closest('dialog').close();
        if (b.matches('.btn-fotos-hallazgo')) detalle(b.dataset.hallazgoId);
        if (b.dataset.hallazgo && b.closest('#c-lista')) detalle(b.dataset.hallazgo, b.dataset.codigo);
        if (b.dataset.grupo) { filtro = b.dataset.grupo; pagina = 0; dibujar(); }
        if (b.dataset.paso) { pagina += Number(b.dataset.paso); dibujar(); }
    });
    return { autenticar, salir, mostrar, invalidar: () => { invalidarLista(); maestro.clear(); },
        boton(fila) {
            const h = String(fila.COD_HALLAZGO);
            maestro.set(h, fila);
            return botonFotosHallazgoHTML(h);
        } };
})();
