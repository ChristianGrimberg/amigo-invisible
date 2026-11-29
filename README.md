# Amigo invisible

Aplicación estática en español para organizar un intercambio de regalos. Ingresá de 2 a 50 participantes, agregá exclusiones si hace falta y compartí por privado el enlace individual de cada persona.

El sorteo se ejecuta en el navegador. Los nombres y las asignaciones no se guardan en el repositorio ni se envían a un servidor. Cada enlace contiene una asignación en el fragmento de la URL. Cualquiera que tenga el enlace puede ver esa asignación, incluso quien lo generó. Guardá los enlaces antes de cerrar o recargar la página.

## Probar localmente

Ejecutá `python3 -m http.server 8000` en la raíz del repo y abrí http://localhost:8000/. Para compartir enlaces con otras personas, generá el sorteo desde la URL publicada.

## GitHub Pages

En el repositorio público, abrí **Settings → Pages**. En **Source**, elegí **Deploy from a branch** y publicá desde **main** y **/ (root)**.
