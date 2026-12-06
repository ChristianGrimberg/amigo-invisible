# Amigo invisible

Aplicación en español para organizar intercambios de regalos. El sitio se publica en GitHub Pages y usa Supabase para las cuentas, los sorteos, las asignaciones y los pedidos de soporte.

## Publicación y versión

GitHub Pages publica desde `main` y la raíz del repositorio. Antes de integrar un cambio, actualizá la versión semántica del pie de `index.html` y usá ese mismo valor en el parámetro de versión de los recursos modificados. Subí el parche para correcciones, la versión menor para funciones compatibles y la mayor para cambios incompatibles.

## Soporte y administración

Desde **Soporte**, las personas con sesión pueden enviar una consulta general o asociarla con un sorteo vigente propio. Desde **Administración**, una cuenta habilitada puede revisar pedidos, responder, consultar usuarios, sorteos y actividad, y editar los datos permitidos de un sorteo vigente.

El rol de administración se asigna desde Supabase al identificador de la cuenta. El panel muestra actividad de autenticación disponible y cambios de datos auditados desde la instalación del esquema. Nunca muestra las asignaciones individuales ni datos de acceso.

## Pruebas de regresión

Ejecutá `node --test tests/*.test.cjs` desde la raíz. Las pruebas usan respuestas ficticias para verificar la navegación por hash, la actualización de sorteos y el aislamiento entre sesiones.

Para habilitar el calendario del sorteo y su lista de participantes, aplicar `supabase/detalle-sorteo.sql` después de instalar `supabase/sorteos.sql` y antes de desplegar el frontend. La lista devuelve únicamente nombres y solo a la persona organizadora o a quienes ya están inscriptos.

Para mostrar avatares de perfil a las mismas personas autorizadas, aplicar después `supabase/avatares-participantes.sql` con `supabase/perfil.sql` ya instalado.

Antes de publicar el cliente con listados paginados, aplicá `supabase/sorteos-paginados.sql` después de `supabase/codigos-de-sorteo.sql`. La RPC anterior sigue disponible para clientes previos.

## Conexión de una copia propia

Para ejecutar una copia local, creá `config.js` a partir de `config.example.js` y cargá la URL y la clave publicable de tu proyecto Supabase. Serví el sitio por HTTP. Instalá los scripts SQL del proyecto según las instrucciones anteriores y configurá las URL de retorno de Auth si usás Google.

Para publicar un fork, seleccioná **GitHub Actions** como origen de Pages y creá las variables de repositorio `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` en **Settings → Secrets and variables → Actions → Variables**. Ejecutá **Publicar en GitHub Pages**. El workflow genera la configuración con los valores de ese repositorio. Usá exclusivamente una clave publicable.

## Actualización 1.6.10

Aplicar `supabase/unificar-edicion-sorteos.sql` después de `supabase/ajustar-cupo-vigente.sql`. El día de cierre ya cuenta como cerrado; cambiar el cierre de un sorteo realizado exige confirmar la anulación. GitHub Pages no aplica SQL automáticamente.

## Actualización 1.8.3

Aplicá `supabase/correos-unicos.sql` después de instalar la columna `amigo_profiles.contact_email`. Luego desplegá `supabase/functions/registrar-usuario` con la configuración de JWT existente y publicá el frontend. Las cuentas anteriores sin correo deberán ingresarlo al guardar el perfil. El correo de contacto y los correos de acceso de Google quedan reservados para una sola cuenta.

## Actualización 1.9.0

Aplicá `supabase/panel-administracion.sql` después de `supabase/mejoras-administracion.sql`, `supabase/correos-unicos.sql` y `supabase/correos-unicos-alta-diferida.sql`, antes de publicar el frontend. La migración conserva los pedidos y copia la última respuesta disponible de cada pedido al historial de conversación.

## Actualización 1.10.0

Aplicá `supabase/participantes-manuales.sql` después de `supabase/avatares-participantes.sql` y `supabase/administracion.sql`, antes de publicar el frontend. Las altas manuales respetan el cupo y solo se pueden editar antes del cierre. El correo debe corresponder al acceso verificado para que la persona pueda ver su resultado.

## Actualización 1.11.0

Aplicá `supabase/modalidad-inscripcion.sql` después de `supabase/participantes-manuales.sql` y `supabase/sorteos-paginados.sql`. Los sorteos previos conservan la inscripción por código o enlace. Los sorteos nuevos usan carga manual salvo que se marque la casilla.
