const test = require('node:test');
const assert = require('node:assert/strict');
const { preparar, estado, leer } = require('../hallazgos/compromisos-datos.js');

const registro = { hallazgo: '123', codigo: '78', archivos: [] };
const foto = { webkitRelativePath: 'export/export/hallazgo_123/comp_78_obs_4.jpg', size: 100 };
const csv = 'cod_hallazgo;cod_compromiso;cod_observ;archivo_relativo;bytes\r\n123;78;4;hallazgo_123/comp_78_obs_4.jpg;100';

test('únicamente vincula pares válidos y valida tamaño y observación', () => {
    assert.equal(preparar([foto], [registro], csv).pendientes[0].destino, '123/78/obs_4.jpg');
    assert.equal(preparar([{ ...foto, size: 90 }], [registro], csv).pendientes.length, 0);
    assert.equal(preparar([foto], [registro], csv.replace(';4;', ';5;')).pendientes.length, 0);
    assert.equal(preparar([foto], [{ ...registro, hallazgo: '321' }], csv).pendientes.length, 0);
    assert.equal(preparar([], [registro], csv).incidencias.length, 1);
});

test('reanudación y duplicados sin manifiesto', () => {
    const lote = preparar([foto, foto], [registro]);
    assert.equal(lote.pendientes.length, 1);
    assert.equal(lote.repetidas, 1);
    const previo = { ...registro, archivos: [lote.pendientes[0].destino] };
    assert.equal(preparar([foto], [previo], csv).repetidas, 1);
});

test('la fecha límite incluye el mismo día y el cierre tiene precedencia', () => {
    const c = { plazo: '2026-01-01' };
    assert.equal(estado(c, c.plazo), 'Pendiente');
    assert.equal(estado(c, '2026-01-02'), 'Vencido');
    assert.equal(estado({ ...c, cierre: '2026-01-02' }, '2026-01-03'), 'Cerrado');
});

test('encabezados del reporte, códigos repetidos y fechas inválidas', () => {
    const cabecera = ['COD Hallazgo', 'COD Compr.', 'Fecha Ingreso', 'Fecha Compromiso', 'Prioridad',
        'Responsable', 'Compromiso', 'Observación', 'Fecha Cierre', 'Fecha Verif.', 'Est. Hallazgo', 'Verificación', 'Fotos'];
    const fila = [123, 78, '01/01/2026', '2026-02-15', '', '', '', '', '', '', 'Abierto', '', 2];
    global.XLSX = { utils: { sheet_to_json: h => h.filas, decode_range: () => ({ s: { r: 0 } }) } };
    const libro = (...filas) => ({ SheetNames: ['a'], Sheets: { a: { '!ref': 'A1:M3', filas } } });
    assert.equal(leer(libro(cabecera, fila))[0].ingreso, '2026-01-01');
    assert.throws(() => leer(libro(cabecera, fila, fila)), /repetido/);
    assert.throws(() => leer(libro(cabecera.slice(1), fila)), /Columna/);
    assert.throws(() => leer(libro(cabecera, [1, 2, '31/02/2026'])), /Fecha Ingreso/);
});
