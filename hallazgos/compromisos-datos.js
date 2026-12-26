const DatosCierre = (() => {
    const campos = {
        hallazgo: 'COD Hallazgo', codigo: 'COD Compr.', ingreso: 'Fecha Ingreso',
        plazo: 'Fecha Compromiso', prioridad: 'Prioridad', responsable: 'Responsable',
        compromiso: 'Compromiso', observacion: 'Observación', cierre: 'Fecha Cierre',
        verificado: 'Fecha Verif.', estado: 'Est. Hallazgo', verificacion: 'Verificación', fotos: 'Fotos'
    };
    const texto = v => String(v ?? '').trim();
    const normal = v => texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.\s_]/g, '');
    const dos = x => String(x).padStart(2, '0');
    function fecha(valor, calendario) {
        if (!texto(valor) || valor === '-') return null;
        let d, m, y;
        if (typeof valor === 'number') {
            ({ d, m, y } = XLSX.SSF.parse_date_code(valor, { date1904: calendario }) || {});
        } else {
            const partes = texto(valor).split(/[T ]/)[0].split(/[/-]/).map(Number);
            [d, m, y] = partes[0] > 999 ? partes.reverse() : partes;
        }
        const iso = y + '-' + dos(m) + '-' + dos(d);
        if (!Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString().slice(0, 10) !== iso)
            throw Error('Fecha inválida');
        return iso;
    }

    function leer(libro) {
        const hoja = libro.Sheets[libro.SheetNames[0]];
        if (!hoja?.['!ref']) throw Error('Hoja vacía');
        const [titulos, ...filas] = XLSX.utils.sheet_to_json(hoja, { header: 1, blankrows: true });
        const inicio = XLSX.utils.decode_range(hoja['!ref']).s.r + 2;
        const columnas = Object.entries(campos).map(([campo, titulo]) => {
            const nombres = titulos.map(normal);
            const i = nombres.indexOf(normal(titulo));
            if (i < 0 || nombres.lastIndexOf(normal(titulo)) !== i)
                throw Error('Columna ausente o repetida: ' + titulo);
            return [campo, i];
        });
        const lista = new Map();
        filas.forEach((fila, i) => {
            if (!fila.some(texto)) return;
            const c = {};
            for (const [campo, j] of columnas) {
                const v = texto(fila[j]);
                const error = () => Error('Fila ' + (inicio + i) + ' · Revisa ' + campos[campo]);
                if (['codigo', 'hallazgo', 'fotos'].includes(campo) && !/^\d+$/.test(v)) throw error();
                if (['ingreso', 'plazo', 'cierre', 'verificado'].includes(campo)) {
                    try { c[campo] = fecha(fila[j], libro.Workbook?.WBProps?.date1904); }
                    catch { throw error(); }
                } else c[campo] = campo === 'fotos' ? Number(v) : v;
            }
            if (lista.has(c.codigo)) throw Error('Compromiso repetido: ' + c.codigo);
            lista.set(c.codigo, c);
        });
        if (!lista.size) throw Error('No hay compromisos');
        return [...lista.values()];
    }

    function preparar(archivos, compromisos, manifiesto) {
        const pares = new Map(compromisos.map(c => [c.hallazgo + '/' + c.codigo, c]));
        const pendientes = [], incidencias = [], vistos = new Set(), indice = new Map();
        let repetidas = 0;
        if (manifiesto != null) {
            const [cabecera, ...lineas] = manifiesto.trim().split(/\r?\n/);
            if (cabecera !== 'cod_hallazgo;cod_compromiso;cod_observ;archivo_relativo;bytes')
                throw Error('Encabezados de manifiesto_fotos.csv inválidos');
            for (const linea of lineas) {
                const [h, c, o, ruta, bytes] = linea.split(';');
                if (!ruta || indice.has(ruta)) throw Error('Fila inválida o repetida en el manifiesto: ' + ruta);
                indice.set(ruta, [h, c, o, bytes].join('/'));
            }
        }
        for (const file of archivos) {
            const ruta = file.webkitRelativePath.split('/').slice(-2).join('/');
            if (file.name === 'manifiesto_fotos.csv') continue;
            const m = /^(?:hallazgo_)?(\d+)\/comp_(\d+)_obs_(\d+)\.(jpg|jpeg|png)$/i.exec(ruta);
            const problema = razon => incidencias.push([ruta, razon]);
            if (!m) { problema('Nombre no reconocido'); continue; }
            const [, h, c, o, ext] = m;
            const par = h + '/' + c;
            const destino = par + '/obs_' + o + (ext.toLowerCase() === 'png' ? '.png' : '.jpg');
            const esperado = indice.get(ruta);
            indice.delete(ruta);
            if (manifiesto != null && esperado !== [h, c, o, file.size].join('/')) {
                problema('No coincide con el manifiesto'); continue;
            }
            if (!file.size || file.size > 10485760) { problema('Tamaño inválido'); continue; }
            const registro = pares.get(par);
            if (!registro) { problema('Sin compromiso vinculado'); continue; }
            if (vistos.has(destino) || registro.archivos.includes(destino)) { repetidas++; continue; }
            vistos.add(destino);
            pendientes.push({ file, destino });
        }
        for (const ruta of indice.keys()) incidencias.push([ruta, 'Falta el archivo']);
        return { pendientes, incidencias, repetidas };
    }

    function estado(c, hoy) {
        if (c.cierre) return 'Cerrado';
        return c.plazo && c.plazo < hoy ? 'Vencido' : 'Pendiente';
    }
    return { leer, preparar, estado };
})();
if (typeof module !== 'undefined') module.exports = DatosCierre;
