# Compromisos y evidencias de cierre

## Acceso

Hallazgos usa el mismo servicio de Supabase en el servidor local y en la web. Las sesiones anteriores al despliegue requieren iniciar sesión una vez en Hallazgos. El módulo no pide una contraseña adicional. Las fotos permanecen en el bucket privado y se vinculan por código de hallazgo y compromiso. Las fotos importadas en bloque sin un compromiso coincidente permanecen guardadas y se vinculan al incorporar el compromiso correspondiente.

## Activación del servicio compartido

1. Identificar el proyecto de la constante SUPABASE_URL en `hallazgos/app.js`. La URL de notificaciones y el vínculo local de la CLI pueden apuntar a otro proyecto. No usar esos identificadores para esta migración.
2. En el editor SQL del proyecto de Hallazgos, ejecutar [compromisos.sql](../migracion/supabase/HALLAZGOS/compromisos.sql). Requiere la tabla hallazgos con COD_HALLAZGO único, gerencias_acceso, validar_acceso y Supabase Storage. Se crean tablas independientes y un bucket privado. La vista cuenta archivos directamente desde storage.objects.
3. Desplegar desde la raíz con `supabase functions deploy cierres --project-ref <referencia-de-Hallazgos>`. Conservar la validación JWT de la puerta de enlace para el cliente actual con clave anon. La función usa SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY del servidor. Nunca copiar esa clave al navegador.
4. Publicar los archivos de hallazgos juntos después del servidor. Verificar con Seguridad Industrial y una cuenta de sección. Esta última solo debe leer los compromisos de su ámbito. Verificar que no haya acceso anónimo al bucket. Los enlaces de lectura caducan a los 15 minutos y la sesión de cierres a las 8 horas.
5. Ejecutar `node --test scripts/compromisos.test.cjs` para revisar la lógica local.

## Importación

Usar el panel de actualización de Seguridad Industrial en este orden.

1. Actualizar el maestro si faltan hallazgos. No se borran registros ausentes.
2. Subir el Excel de compromisos. La primera hoja debe incluir los 13 encabezados del reporte. Se actualiza por COD Compr. sin reasignar un código a otro hallazgo. Si un hallazgo no existe o cambia el vínculo se rechaza el lote completo. Las celdas vacías del reporte actualizan los campos correspondientes.
3. Elegir la carpeta completa export_hallazgos_fotos. Se aceptan carpetas anidadas y nombres como `hallazgo_123/comp_78_obs_4.jpg` o `123/comp_78_obs_4.png`. Si se incluye manifiesto_fotos.csv se comprueban ruta, códigos y tamaño. Las fotos van a `123/78/obs_4.jpg`. Se omiten rutas ya presentes. Los archivos con otro nombre, sin par válido o de más de 10 MiB no se cargan. El resumen permite descargar las incidencias.
4. Para reanudar, seleccionar de nuevo la misma carpeta y repetir el paso 3. Una ruta ya guardada no se sobrescribe, aunque se haya cambiado el contenido local. Las fotos iniciales se consultan desde el módulo original.

## Lectura

Los filtros permiten seleccionar únicamente 2025 o 2026, un año a la vez, según la fecha del acontecimiento. El año predeterminado es 2026. Al abrir compromisos se toma el año del maestro. Limpiar los demás filtros conserva el año seleccionado. Se omiten los anulados. La importación conserva los datos históricos sin mostrarlos en estas vistas.

Un compromiso cuenta como cerrado si tiene fecha de cierre. Sin esa fecha, es vencido si el plazo ya pasó en Lima y pendiente en los demás casos. La verificación y el estado actual del hallazgo son independientes. Los indicadores de fotos se superponen a los estados. Una diferencia de cantidades requiere revisión y nunca genera un cierre automático.
