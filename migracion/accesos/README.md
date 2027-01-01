# Accesos de EPPs y Hallazgos

Estos archivos son locales. No desplegar el frontend antes de preparar las dos bases y las funciones. Probar primero en una copia y respaldar tablas, funciones y permisos. Los dos SQL se aplican una sola vez y en proyectos distintos.

## Proyecto principal

1. Ejecutar `principal.sql`. El esquema `sst_acceso` es privado y no debe exponerse en la API. Se conservan las tablas de Plan y Extintores.
2. Desplegar `epp-accesos` en el proyecto principal. La función valida el token con Supabase Auth y consulta al administrador en cada operación.
3. Con el secreto de servicio del proyecto principal en la variable privada `SST_SERVICE_ROLE`, ejecutar `scripts/alta-inicial-epps.mjs` con la contraseña inicial en la entrada estándar. El script está fijado al proyecto principal. En PowerShell 7 puede usarse `Read-Host -MaskInput | node scripts/alta-inicial-epps.mjs`. Quitar la variable después. No introducir la contraseña en el código.
4. Verificar el ingreso de César y crear una cuenta de prueba desde Administrar usuarios. Los identificadores internos de Auth son aleatorios. Los usuarios solo eligen gerencia y nombre. No se copian contraseñas ni permisos de Plan.
5. Comprobar que una cuenta normal entra en ambos módulos, no puede administrar usuarios y pierde acceso al desactivarla. Los clientes antiguos de EPPs que sigan usando la clave anónima dejarán de poder leer las tablas del proyecto principal.

## Hallazgos

La fase 1 (`hallazgos.sql`) ya está aplicada. No repetirla. La gestión de usuarios está habilitada en la versión local. Las contraseñas existentes se conservan y las cuentas nuevas usan bcrypt. La política de lectura aplica el alcance a las solicitudes del nuevo panel que envían sesión. Las solicitudes sin cabecera de sesión mantienen la lectura anterior por compatibilidad y aún no hay aislamiento completo en la API.

1. Para la fase 2, preparar la actualización de `cierres`, el frontend y el flujo de recordatorios en la misma ventana de cambio. Activar `sesionNuevaRRLL` solo con la nueva función de cierres.
2. Al aplicar `hallazgos-restricciones.sql`, consultar en privado `select clave from h_interno.recordatorio` y guardar el resultado como secreto de Actions `HALLAZGOS_RECORDATORIO`. Nunca incluir ese valor en el repositorio. Hasta configurar el secreto no ejecutar el recordatorio contra el proyecto migrado.
3. Desplegar la función `cierres` de Hallazgos y los cambios web autorizados. Las sesiones antiguas sin token requieren un nuevo ingreso. Ejecutar el recordatorio en modo de simulación y verificar que coincida con el recuento de actos abiertos. No enviar avisos durante esta comprobación.
4. Desde Seguridad Industrial, abrir Usuarios y elegir Crear usuario o seleccionar un nombre para editarlo. La columna `DESC_AREA` contiene la gerencia y `DESC_SECCION` identifica el área operativa. Seguridad Industrial y Relaciones Laborales son de solo lectura. El alcance de los gerentes se conserva. Editar o suspender una cuenta cierra sus sesiones.
5. Probar dos cuentas de áreas distintas, el administrador, los cierres y Relaciones Laborales. La seguridad de filas no convierte en privados los enlaces públicos a archivos que ya existían.

No retirar los proyectos de origen durante estas verificaciones.
