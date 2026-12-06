/* Informe mensual de Actos Inseguros, siguiendo el formato enviado a gerencia. */
(function () {
    'use strict';

    const VERDE = '00B449';
    const VERDE_OSCURO = '078B17';
    const NEGRO = '111111';
    const BLANCO = 'FFFFFF';
    const GRIS = 'D9D9D9';
    const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
    const MESES_CORTOS_PPT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    function texto(slide, value, x, y, w, h, extra = {}) {
        slide.addText(String(value), {
            x, y, w, h, fontFace: 'Calibri', fontSize: 14, color: NEGRO,
            margin: 0.03, breakLine: false, valign: 'mid',
            ...extra
        });
    }

    function marco(slide, pptx, logoData) {
        slide.background = { color: BLANCO };
        slide.addShape(pptx.ShapeType.rect, { x: 0.64, y: 0.08, w: 0.045, h: 6.65, line: { color: VERDE_OSCURO }, fill: { color: VERDE_OSCURO } });
        slide.addShape(pptx.ShapeType.rect, { x: 0, y: 7.1, w: 13.333, h: 0.4, line: { color: VERDE_OSCURO }, fill: { color: VERDE_OSCURO } });
        slide.addImage({ data: logoData, x: 12.43, y: 0.12, w: 0.55, h: 0.48 });
    }

    function encabezado(slide, titulo) {
        texto(slide, titulo, 2.3, 0.34, 8.75, 0.3, {
            bold: true, color: VERDE_OSCURO, align: 'center', underline: { color: VERDE_OSCURO }
        });
        const anchoLinea = Math.min(8.5, 0.1 + titulo.length * 0.097);
        slide.addShape('line', {
            x: (13.333 - anchoLinea) / 2, y: 0.66, w: anchoLinea, h: 0,
            line: { color: VERDE_OSCURO, width: 1 }
        });
    }

    async function consultarTodos() {
        const filas = [];
        for (let desde = 0; ; desde += 1000) {
            const { data, error } = await supabaseClient.from('hallazgos')
                .select('"COD_HALLAZGO","FECHA_ACONTECIMIENTO","ESTADO","DESC_EVENTO","ACONTECIMIENTO","descripcion_acto"')
                .eq('"DESC_EVENTO"', 'Acto Subestandar')
                .neq('"ESTADO"', 'Anulado')
                .order('"FECHA_ACONTECIMIENTO"', { ascending: true })
                .range(desde, desde + 999);
            if (error) throw error;
            filas.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        return filas;
    }

    async function consultarFotos(actos) {
        const porActo = new Map();
        const ids = actos.map(a => a.COD_HALLAZGO).filter(Boolean);
        for (let i = 0; i < ids.length; i += 100) {
            const { data, error } = await supabaseClient.from('imagenes_hallazgos')
                .select('hallazgo_id,storage_path,destacada,created_at')
                .in('hallazgo_id', ids.slice(i, i + 100));
            if (error) throw error;
            for (const foto of data || []) {
                const key = String(foto.hallazgo_id);
                if (!porActo.has(key)) porActo.set(key, []);
                porActo.get(key).push(foto);
            }
        }
        for (const fotos of porActo.values()) {
            fotos.sort((a, b) => Number(Boolean(b.destacada)) - Number(Boolean(a.destacada)) ||
                String(a.created_at || '').localeCompare(String(b.created_at || '')));
        }
        return porActo;
    }

    function imagenComoDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const lector = new FileReader();
            lector.onload = () => resolve(lector.result);
            lector.onerror = () => reject(new Error('No se pudo leer la fotografía.'));
            lector.readAsDataURL(blob);
        });
    }

    async function obtenerImagen(foto, ratio) {
        const url = urlFotoHallazgo(foto.storage_path);
        const respuesta = await fetch(url);
        if (!respuesta.ok) throw new Error(`No se pudo descargar la foto ${foto.storage_path}`);
        const blob = await respuesta.blob();
        if (!blob.type.startsWith('image/')) throw new Error(`El archivo ${foto.storage_path} no es una imagen.`);
        // Normaliza formatos y limita el tamaño para que el PPT siga siendo manejable.
        const imagen = await createImageBitmap(blob);
        const lienzo = document.createElement('canvas');
        lienzo.width = 900;
        lienzo.height = Math.round(900 / ratio);
        const ctx = lienzo.getContext('2d');
        const escala = Math.max(lienzo.width / imagen.width, lienzo.height / imagen.height);
        const w = imagen.width * escala;
        const h = imagen.height * escala;
        ctx.drawImage(imagen, (lienzo.width - w) / 2, (lienzo.height - h) / 2, w, h);
        imagen.close();
        return imagenComoDataUrl(await new Promise(resolve => lienzo.toBlob(resolve, 'image/jpeg', 0.85)));
    }

    function celda(slide, value, x, y, w, h, opts = {}) {
        slide.addShape('rect', {
            x, y, w, h, line: { color: NEGRO, width: 0.55 },
            fill: { color: opts.fill || BLANCO }
        });
        texto(slide, value, x + 0.02, y + 0.01, w - 0.04, h - 0.02, {
            bold: Boolean(opts.bold),
            align: opts.align || 'center', color: opts.color || NEGRO,
            fit: 'shrink'
        });
    }

    function portada(pptx, filas, anio, mes, logoData) {
        const slide = pptx.addSlide();
        marco(slide, pptx, logoData);
        encabezado(slide, `ACTOS INSEGUROS DE ${MESES[mes - 1]} DEL ${anio}`);

        const meses = Array.from({ length: mes }, (_, i) => i + 1);
        const identificados = meses.map(m => filas.filter(f => { const p = parsearFechaHallazgo(f.FECHA_ACONTECIMIENTO); return p.anio === String(anio) && p.mes === m; }).length);
        const cerrados = meses.map(m => filas.filter(f => { const p = parsearFechaHallazgo(f.FECHA_ACONTECIMIENTO); return p.anio === String(anio) && p.mes === m && f.ESTADO === 'Cerrado'; }).length);
        const anteriores = meses.map(m => filas.filter(f => { const p = parsearFechaHallazgo(f.FECHA_ACONTECIMIENTO); return p.anio === String(anio - 1) && p.mes === m; }).length);
        const totales = [anteriores, identificados, cerrados].map(a => a.reduce((s, n) => s + n, 0));
        const porcentaje = (a, b) => b ? `${(a / b * 100).toFixed(1)}%` : '0.0%';

        const x0 = 0.88, y0 = 2.35, labelW = 2.65, totalW = 1.55;
        const ancho = Math.min(12.1, 5.3 + mes * 0.86);
        const colW = (ancho - labelW - totalW) / mes;
        const h = 0.34;
        celda(slide, 'Hallazgo de actos inseguros', x0, y0, ancho - totalW, 0.4, { fill: VERDE, bold: true });
        celda(slide, 'Total Anual\nHallazgos', x0 + ancho - totalW, y0, totalW, 0.74, { fill: VERDE, bold: true });
        celda(slide, 'Meses', x0, y0 + 0.4, labelW, h, { align: 'left' });
        meses.forEach((m, i) => celda(slide, MESES_CORTOS_PPT[m - 1], x0 + labelW + i * colW, y0 + 0.4, colW, h, { bold: true }));
        const filasTabla = [
            [`Hallazgos ${anio - 1}`, anteriores, totales[0]],
            [`Hallazgos identificados ${anio}`, identificados, totales[1]],
            [`Hallazgos cerrados ${anio}`, cerrados, totales[2]],
            ['% de cumplimiento mensual', meses.map((_, i) => porcentaje(cerrados[i], identificados[i])), porcentaje(totales[2], totales[1])]
        ];
        filasTabla.forEach(([nombre, valores, total], ri) => {
            const y = y0 + 0.74 + ri * h;
            const fill = ri === 3 ? VERDE : (ri % 2 === 0 ? GRIS : BLANCO);
            celda(slide, nombre, x0, y, labelW, h, { fill, align: 'left', bold: ri === 3 });
            valores.forEach((v, i) => celda(slide, v, x0 + labelW + i * colW, y, colW, h, { fill, bold: ri === 3 }));
            celda(slide, total, x0 + ancho - totalW, y, totalW, h, { fill, bold: true });
        });
    }

    function diapositivaActos(pptx, actos, fotosPorActo, anio, mes, logoData) {
        const slide = pptx.addSlide();
        marco(slide, pptx, logoData);
        const ultimoDia = new Date(anio, mes, 0).getDate();
        encabezado(slide, `ACTOS INSEGUROS DEL 01 AL ${ultimoDia} ${MESES[mes - 1]} DEL ${anio}`);
        const xs = [1.04, 5.17, 9.3];
        actos.forEach((acto, i) => {
            const x = xs[i], w = 3.72;
            const fotos = fotosPorActo.get(String(acto.COD_HALLAZGO)) || [];
            if (fotos.length === 0) {
                slide.addShape(pptx.ShapeType.rect, { x, y: 1.06, w, h: 3.55, line: { color: 'DDDDDD' }, fill: { color: 'F5F5F5' } });
                texto(slide, 'Sin fotografía', x, 2.65, w, 0.32, { color: '777777', align: 'center' });
            } else {
                const h = 3.55 / fotos.length;
                fotos.forEach((foto, j) => slide.addImage({ data: foto.data, x, y: 1.06 + j * h, w, h }));
            }
            slide.addShape(pptx.ShapeType.roundRect, {
                x, y: 4.85, w, h: 1.82, rectRadius: 0.2,
                line: { color: VERDE, width: 2.6 }, fill: { color: BLANCO }
            });
            const descripcion = acto.descripcion_acto || acto.ACONTECIMIENTO || '(Sin descripción)';
            texto(slide, descripcion, x + 0.24, 5.08, w - 0.48, 1.35, {
                breakLine: false, valign: 'mid', fit: 'shrink',
                margin: 0
            });
        });
    }

    async function exportar() {
        const boton = document.getElementById('btn-exportar-actos-pptx');
        if (!boton || boton.disabled) return;
        const anio = anioActosSeleccionado, mes = mesActosSeleccionado;
        boton.disabled = true;
        const textoOriginal = boton.textContent;
        boton.textContent = 'Preparando PowerPoint…';
        try {
            if (typeof PptxGenJS === 'undefined') throw new Error('No se cargó el generador de PowerPoint.');
            const filas = await consultarTodos();
            const actos = filas.filter(a => { const p = parsearFechaHallazgo(a.FECHA_ACONTECIMIENTO); return p.anio === String(anio) && p.mes === mes; });
            if (!actos.length) { alert(`No hay actos inseguros en ${MESES[mes - 1]} de ${anio}.`); return; }
            const fotosPorActo = await consultarFotos(actos);
            const logoRespuesta = await fetch('assets/logo.png');
            if (!logoRespuesta.ok) throw new Error('No se pudo cargar el logo del informe.');
            const logoData = await imagenComoDataUrl(await logoRespuesta.blob());
            for (const acto of actos) {
                const fotos = (fotosPorActo.get(String(acto.COD_HALLAZGO)) || []).slice(0, 2);
                for (const foto of fotos) foto.data = await obtenerImagen(foto, 3.72 / (3.55 / fotos.length));
                fotosPorActo.set(String(acto.COD_HALLAZGO), fotos);
            }
            const pptx = new PptxGenJS();
            pptx.layout = 'LAYOUT_WIDE';
            pptx.author = 'Agro Industrial Paramonga';
            pptx.subject = `Actos Inseguros - ${MESES[mes - 1]} ${anio}`;
            portada(pptx, filas, anio, mes, logoData);
            for (let i = 0; i < actos.length; i += 3) {
                diapositivaActos(pptx, actos.slice(i, i + 3), fotosPorActo, anio, mes, logoData);
            }
            await pptx.writeFile({ fileName: `ACTOS INSEGUROS ${MESES[mes - 1]} ${anio}.pptx` });
        } catch (error) {
            console.error('Error al exportar Actos Inseguros:', error);
            alert(`No se pudo generar el PowerPoint: ${error.message || error}`);
        } finally {
            boton.disabled = false;
            boton.textContent = textoOriginal;
        }
    }

    document.getElementById('btn-exportar-actos-pptx')?.addEventListener('click', exportar);
})();
