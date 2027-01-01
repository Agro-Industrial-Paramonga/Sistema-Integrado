(async () => {
  'use strict';
  const { SUPABASE_URL: base, SUPABASE_KEY: key } = window.EPP_CONFIG;
  const sesion = 'sst.epps.sesion';
  const login = document.getElementById('login-form');
  const ruta = location.pathname.split('/').pop() || 'index.html';
  const destino = new URLSearchParams(location.search).get('volver');
  const paginas = ['index.html','actualizar.html','actualizar_uniformes.html','consumo.html',
    'consumo_uniformes.html','epps.html','stock.html','uniformes.html'];
  let token = sessionStorage.getItem(sesion);
  function salir() {
    sessionStorage.removeItem(sesion);
    if (token) fetch(base + '/auth/v1/logout?scope=local', {
      method: 'POST', keepalive: true, headers: { apikey:key, Authorization:'Bearer ' + token }
    }).catch(() => {});
    location.replace('ingreso.html?volver=' + encodeURIComponent(ruta));
  }
  async function api(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', cache:'no-store',
      headers: { apikey:key, Authorization:'Bearer ' + (token || key), 'Content-Type':'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const datos = await response.json();
    if (!response.ok) throw Error(datos.mensaje || 'No se pudo verificar el acceso.');
    return datos;
  }
  if (login) {
    const gerencia = document.getElementById('gerencia');
    const usuario = document.getElementById('usuario');
    const clave = document.getElementById('clave');
    const error = document.getElementById('login-error');
    const boton = login.querySelector('button');
    token = null;
    try {
      const filas = await api('/rest/v1/rpc/epp_directorio', {});
      for (const g of new Set(filas.map(u => u.gerencia))) gerencia.add(new Option(g,g));
      gerencia.onchange = () => {
        usuario.length = 1;
        for (const u of filas.filter(u => u.gerencia === gerencia.value)) usuario.add(new Option(u.nombre,u.usuario));
        usuario.disabled = !gerencia.value;
        clave.value = '';
      };
      if (!filas.length) throw Error();
      boton.disabled = false;
    } catch { error.textContent = 'No se pudo cargar el directorio de usuarios.'; }
    login.onsubmit = async e => {
      e.preventDefault();
      boton.disabled = true;
      error.textContent = '';
      try {
        const datos = await api('/auth/v1/token?grant_type=password', {
          email: usuario.value + '@sst.invalid', password: clave.value
        });
        token = datos.access_token;
        if (!token || !await api('/rest/v1/rpc/epp_permitido',{modulo:'epps'})) throw Error();
        sessionStorage.setItem(sesion, token);
        location.replace(paginas.includes(destino) ? destino : 'index.html');
      } catch {
        token = null;
        clave.value = '';
        error.textContent = 'Usuario o contraseña incorrectos, o cuenta inactiva.';
        boton.disabled = false;
      }
    };
    return;
  }
  if (!token) return salir();
  try {
    const permitido = modulo => api('/rest/v1/rpc/epp_permitido', { modulo });
    if (!await permitido('epps')) return salir();
    window.EPP_CONFIG.TOKEN = token;
    const nav = document.querySelector('.menu-lateral nav');
    function enlace(texto, click) {
      const a = document.createElement('a');
      a.href = '#';
      a.textContent = texto;
      a.onclick = e => { e.preventDefault(); click(); };
      nav.append(a);
    }
    if (await permitido('admin')) enlace('Administrar usuarios', () => abrirUsuarios({
      async cargar() {
        const perfiles = await api('/rest/v1/epp_usuarios?select=id,nombre,gerencia,activo,administrador&order=nombre');
        const gerencias = ['GERENCIA DE CAMPO','GERENCIA DSRR ORGANIZ Y SOSTEN','GERENCIA DE ADM Y FINANZAS',
          'GERENCIA GENERAL','GERENCIA LEGAL Y RELACIONES LABORALES','GERENCIA DE FABRICA'];
        return { perfiles, areas:[...gerencias,...perfiles.map(p => p.gerencia)].map(gerencia => ({gerencia})) };
      },
      guardar: datos => api('/functions/v1/epp-accesos', datos)
    }));
    enlace('Cerrar sesión', salir);
    window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
    for (const tag of document.querySelectorAll('script[data-modulo]')) {
      await new Promise((resolve,reject) => {
        const script = document.createElement('script');
        script.src = tag.dataset.modulo;
        script.onload = resolve;
        script.onerror = reject;
        document.body.append(script);
      });
    }
    document.body.style.visibility = '';
    document.dispatchEvent(new Event('epp:inicio'));
  } catch { salir(); }
})();
