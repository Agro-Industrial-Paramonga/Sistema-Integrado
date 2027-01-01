// Ejecutar una vez, en un terminal privado, tras instalar principal.sql.
// La contraseña se lee por stdin. No se imprime ni se envía a GitHub.
import { randomUUID } from 'node:crypto';
const base = 'https://bfhfnldqwsrcpsdqpyat.supabase.co';
const key = process.env.SST_SERVICE_ROLE;
if (!key || process.stdin.isTTY) throw Error('Se requiere SST_SERVICE_ROLE y la contraseña por entrada estándar.');
const partes = [];
for await (const parte of process.stdin) partes.push(parte);
const password = Buffer.concat(partes).toString('utf8').replace(/\r?\n$/, '');
if (password.length < 10 || Buffer.byteLength(password) > 72) throw Error('Longitud de contraseña inválida.');
async function api(path, method = 'GET', body) {
  const r = await fetch(base + path, {
    method, redirect: 'error',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type':'application/json' },
    body: body && JSON.stringify(body)
  });
  if (!r.ok) throw Error('No se pudo completar la operación. HTTP ' + r.status);
  return r;
}
const usuarios = '/rest/v1/epp_usuarios';
if ((await (await api(usuarios + '?select=id&limit=1')).json()).length) throw Error('La tabla ya tiene usuarios.');
const [origen] = await (await api('/rest/v1/usuarios?select=area,gerencia_key&activo=eq.true&area=eq.CHUNGA%20LEONARDO%20CESAR')).json();
if (!origen?.gerencia_key) throw Error('No se encontró a César en el directorio.');
const usuario = randomUUID();
const auth = '/auth/v1/admin/users';
const { id } = await (await api(auth, 'POST', { email: usuario+'@sst.invalid', password, email_confirm:true })).json();
try {
  await api(usuarios, 'POST', { id, usuario, nombre:origen.area, gerencia:origen.gerencia_key, administrador:true });
} catch (error) {
  // Confirmar primero que no se guardó el perfil si falló la respuesta.
  const filas = await (await api(usuarios + '?select=id&id=eq.' + id)).json();
  if (!filas.length) { await api(auth + '/' + id, 'DELETE'); throw error; }
}
console.log('Administrador inicial de EPPs creado.');
