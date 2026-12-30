/* =====================================================================
   Configuración de conexión a Supabase
   ---------------------------------------------------------------------
   La clave "publishable" es pública por diseño: puede ir en el repo.
   Lo que NUNCA debe llegar aquí es la clave secreta (sb_secret_...) ni
   el token de GitHub.
   ===================================================================== */
window.EPP_CONFIG = {
  SUPABASE_URL: 'https://bfhfnldqwsrcpsdqpyat.supabase.co',
  SUPABASE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmaGZubGRxd3NyY3BzZHFweWF0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA1OTk3NDMsImV4cCI6MjEwNjE3NTc0M30.9lgh1NJG6_fJOKyVZPf8v4pQKbXCQ4EVVIJDPuUbvkY',

  // Clave de la función cargar_todo(): evita que cualquiera con la clave
  // pública vacíe la base. No es seguridad real (está en el código), es
  // una barrera; para eso está RLS.
  CLAVE_CARGA: 'epp-paramonga-2026'
};
