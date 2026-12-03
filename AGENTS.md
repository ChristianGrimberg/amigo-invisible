# Consultas y persistencia

Aplicá esta regla a cada mejora que cree o modifique una lectura de Supabase, incluidos los refrescos periódicos y los selectores de formularios.

- Para colecciones que puedan crecer, filtrá por usuario autorizado y criterios de la vista en el servidor antes de paginar. Definí un tamaño máximo en SQL y un orden estable con un identificador único como desempate. Usá desplazamiento o cursor según la consulta.
- Devolvé únicamente las columnas que muestra la vista. Cargá el detalle al abrirlo y el destinatario únicamente al solicitar su revelación. Respetá los permisos en cada página.
- Al cambiar de filtro o sesión, reiniciá la paginación y descartá respuestas anteriores. El refresco periódico debe pedir solo los datos necesarios para la vista activa.
- Probá con más registros que el límite, una página final incompleta, una colección vacía y un cambio de usuario o filtro. Si una consulta devuelve un único registro o un conjunto de tamaño fijo, documentá ese alcance en el PR.
- Esta regla limita la lectura y transferencia. Conservá los registros históricos según el comportamiento del producto.

## Referencias del proyecto

En `scripts/support.js`, Soporte y Administración envían `p_offset` a sus RPC y navegan en bloques de 20. La medición de espacio es un dato agregado.

En `scripts/app.js`, `amigo_list` todavía alimenta Mis sorteos, Histórico y el selector de soporte con una sola respuesta. Al modificar ese flujo, separá los consumidores y aplicá el filtro vigente/histórico antes del límite en Supabase. En el detalle, revisá por separado el total y la página visible de participantes para conservar el contador y los permisos.
