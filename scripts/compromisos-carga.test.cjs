const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const fuente = fs.readFileSync(require.resolve('../hallazgos/compromisos.js'), 'utf8');
for (const maximo of [250, 1000]) {
    test('Carga completa, cache y recarga con limite ' + maximo, async () => {
        const filas = Array.from({length: 3100}, (_, codigo) => ({ codigo }));
        let llamadas = 0;
        const usuarioActual = { nombre: 'test', tokenHallazgos: 'a' };
        const cargar = vm.runInNewContext(fuente.replace('return { autenticar,', 'return { cargar, autenticar,') + '\nCierres.cargar', {
            usuarioActual,
            document: { getElementById: () => ({}), addEventListener() {} },
            supabaseClient: { functions: { async invoke(_, { body }) {
                llamadas++;
                return { data: filas.slice(body.inicio, body.inicio + Math.min(maximo, body.limite)) };
            } } }
        });
        const [a,b] = await Promise.all([cargar(), cargar()]);
        assert.equal(a,b);
        assert.deepEqual(Array.from(a), filas);
        assert.equal(await cargar(), a);
        const peticiones = maximo === 250 ? 13 : 4;
        assert.equal(llamadas, peticiones);
        await cargar(true);
        assert.equal(llamadas, 2 * peticiones);
        usuarioActual.tokenHallazgos = 'b';
        await cargar();
        assert.equal(llamadas, 3 * peticiones);
    });
}
