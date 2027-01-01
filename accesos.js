// Administración compartida. Cada módulo valida permisos y guarda en su propio proyecto.
window.abrirUsuarios = async function ({ cargar, guardar, hallazgos = false }) {
  const modal = document.createElement('dialog');
  modal.style.cssText = 'margin:auto;padding:0;border:0;border-radius:18px;width:min(94vw,600px);max-height:90dvh;color:#16332a;background:white';
  modal.innerHTML = `
    <style>
      dialog::backdrop{background:#071f1cc2}
      .sst-usuarios{padding:24px;font:15px/1.4 system-ui;text-align:left}
      .sst-usuarios h2{font-size:21px;font-weight:700;margin:0 0 12px}
      .sst-usuarios label{display:block;margin:12px 0 4px;font-weight:600}
      .sst-usuarios :is(select,input:not([type=checkbox])){box-sizing:border-box;display:block;width:100%;background:#fff;color:#142d28;border:1px solid #bdd1ca;border-radius:9px;padding:10px;font:16px system-ui;margin-top:4px}
      .sst-usuarios button{border:0;border-radius:9px;padding:10px 14px;font-weight:600;background:#eaf3ef;color:#11533d;cursor:pointer}
      .sst-usuarios button[type=submit]{background:#0b6b44;color:#fff}
      .sst-usuarios button[name=baja]{color:#a61b24;background:#fef1f2}
      .sst-usuarios footer{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}
      .sst-usuarios [role=status]{color:#814316;margin-top:12px}
      .sst-usuarios [hidden]{display:none!important}
      .sst-usuarios :disabled{opacity:.7}
      .sst-usuarios small{display:block;margin-top:6px;color:#475569}
    </style>
    <form class="sst-usuarios">
      <button type="button" name="cerrar" style="float:right">Cerrar</button>
      <h2>Usuarios de ${hallazgos ? 'Hallazgos' : 'EPPs y Uniformes'}</h2>
      <label>Usuario<select name="cuenta"><option value="">Crear usuario</option></select></label>
      <small hidden></small>
      <label>Gerencia<select name="gerencia" required></select></label>
      <label ${hallazgos ? '' : 'hidden style="display:none"'}>Sección / área<select name="seccion"></select></label>
      <label>Nombre del usuario<input name="nombre" maxlength="100" required autocomplete="off"></label>
      <label>Contraseña<input type="password" name="clave" minlength="10" autocomplete="new-password"></label>
      <label hidden>Acceso al sistema<select name="activo"><option value="si">Permitido</option><option value="no">Suspendido</option></select></label>
      <footer><button type="submit">Crear usuario</button><button type="button" name="baja" hidden>Eliminar</button></footer>
      <div role="status" aria-live="polite"></div>
    </form>`;
  document.body.append(modal);
  modal.showModal();
  modal.onclose = () => modal.remove();
  const form = modal.querySelector('form');
  const { cuenta, gerencia, seccion, nombre, clave, activo, baja, cerrar } = form.elements;
  const btn = form.querySelector('[type=submit]');
  const estado = form.querySelector('[role=status]');
  cerrar.onclick = () => modal.close();
  let perfiles = [], areas = [];
  function opciones(select, valores) {
    select.replaceChildren(new Option('Selecciona una opción', ''));
    for (const v of [...new Set(valores)].sort()) select.add(new Option(v, v));
  }
  function completar(select, valor) {
    if (valor && !Array.from(select.options).some(o => o.value === valor)) select.add(new Option(valor, valor));
    select.value = valor || '';
  }
  gerencia.onchange = () => {
    opciones(seccion, areas.filter(a => a.gerencia === gerencia.value).map(a => a.seccion));
    seccion.required = hallazgos;
  };
  cuenta.onchange = () => {
    const u = perfiles.find(p => p.id === cuenta.value);
    const administrador = !hallazgos && !!(u?.administrador ?? u?.protegido);
    const protegido = hallazgos && !!u?.protegido;
    const aviso = form.querySelector('small');
    aviso.hidden = !administrador && !protegido && !u?.gerente;
    aviso.textContent = administrador ? 'Administrador de EPPs y Uniformes'
      : protegido ? 'Perfil especial de solo lectura.'
      : 'Gerente con acceso a toda su gerencia.';
    opciones(gerencia, areas.map(a => a.gerencia));
    completar(gerencia, u?.gerencia);
    gerencia.onchange();
    completar(seccion, u?.seccion);
    if (u && !u.seccion) {
      seccion.options[0].text = 'Sin sección asignada';
      seccion.required = false;
    }
    if (u && !u.gerencia) gerencia.options[0].text = 'Sin gerencia asignada';
    gerencia.disabled = seccion.disabled = protegido || !!u?.gerente;
    nombre.disabled = protegido;
    nombre.value = u?.nombre || '';
    activo.value = u?.activo === false ? 'no' : 'si';
    activo.parentElement.hidden = !u || protegido || administrador;
    clave.parentElement.hidden = protegido;
    clave.value = '';
    clave.required = !u;
    clave.placeholder = u ? 'En blanco para conservarla' : 'Mínimo 10 caracteres';
    btn.textContent = u ? 'Guardar cambios' : 'Crear usuario';
    btn.hidden = protegido;
    baja.hidden = !u || protegido || administrador;
    estado.textContent = '';
  };
  async function listar() {
    const datos = await cargar();
    perfiles = datos.perfiles;
    areas = datos.areas;
    cuenta.replaceChildren(new Option('Crear usuario', ''));
    const grupo = document.createElement('optgroup');
    grupo.label = 'Usuarios registrados (' + perfiles.length + ')';
    for (const u of perfiles) grupo.append(new Option(u.nombre + (u.activo ? '' : ' · Suspendido'), u.id));
    if (perfiles.length) cuenta.append(grupo);
    cuenta.value = '';
    cuenta.onchange();
  }
  async function ejecutar(accion, mensaje) {
    btn.disabled = baja.disabled = cuenta.disabled = true;
    estado.textContent = 'Procesando…';
    try {
      await accion();
      await listar();
      estado.textContent = mensaje;
    } catch (e) { estado.textContent = e.message; }
    finally { btn.disabled = baja.disabled = cuenta.disabled = false; }
  }
  form.onsubmit = e => {
    e.preventDefault();
    if (btn.disabled || btn.hidden) return;
    const datos = { accion:'guardar', id:cuenta.value || null, gerencia:gerencia.value,
      seccion:seccion.value, nombre:nombre.value.trim(), clave:clave.value, activo:activo.value === 'si' };
    ejecutar(() => guardar(datos), datos.id ? 'Cambios guardados.' : 'Usuario creado.');
  };
  baja.onclick = () => {
    const id = cuenta.value;
    if (id && confirm('¿Eliminar el acceso de ' + cuenta.selectedOptions[0].text + '?'))
      ejecutar(() => guardar({ accion:'eliminar', id }), 'Usuario eliminado.');
  };
  btn.disabled = true;
  try { await listar(); btn.disabled = false; } catch (e) { estado.textContent = e.message; }
};
