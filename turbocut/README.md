# TurboCUT

Analiza un disco o una carpeta a toda velocidad, te enseña qué ocupa más y te ayuda a borrar lo que sobra. Es como WinDirStat o WizTree, con un buscador instantáneo como Everything y un buscador de duplicados, todo sobre el mismo análisis y con la misma interfaz que el resto de herramientas.

- **`TurboCUT.exe`**: un único ejecutable (~12 MB). Se instala con [TurboSETUP](../installer/) o se descarga suelto de la [Release](https://github.com/warmasster/tools/releases/tag/apps); no necesita instalar nada.
- **Dos formas de escanear**:
  - **Modo normal** (sin permisos): recorre las carpetas en paralelo. Un disco de 600 GB con 1,3 millones de archivos tarda unos 25 s la primera vez y unos 5 s las siguientes, porque Windows ya tiene las carpetas en caché. Un archivo con varios nombres (enlaces duros, como los de `C:\Windows\WinSxS`) cuenta una sola vez, igual que en modo turbo; sus otros nombres salen con la etiqueta «enlace duro» y no suman (no ocupan más). Solo en discos locales NTFS o ReFS: en unidades de red cada nombre cuenta, como antes.
  - **Modo turbo** (como administrador): lee la MFT, el índice interno de NTFS, de un tirón, igual que WizTree. El mismo disco de 600 GB tarda unos 3-4 s, incluso la primera vez, y además ve las carpetas protegidas (`System Volume Information`, la papelera de otros usuarios…). Se activa con «Activar modo turbo» o en Ajustes → «Abrir siempre en modo turbo».
- **Qué enseña**:
  - **Carpetas**: lista ordenada por tamaño, con barras, número de archivos y fecha. Arriba se ve siempre la ruta entera, con un botón para copiarla. En las carpetas conocidas (WinSxS, `node_modules`, la caché de shaders…) sale un «?» que cuenta qué son y si se pueden borrar.
  - **Mapa** (botón «Mapa»): rectángulos (treemap) donde cada color es un tipo de archivo. Al pasar el ratón por encima dice qué es; con doble clic entras en esa carpeta. Sale oculto hasta que lo pones, y se acuerda.
  - **Vista previa**: al señalar un archivo sale arriba a la derecha su miniatura (fotos, vídeos, PDF o el principio de un texto), con sus medidas o lo que dura. «Ver en grande» lo abre dentro de TurboCUT y con las flechas se pasa al siguiente. Lo que solo está en la nube no se descarga.
  - **Archivos más grandes**: los 300 mayores de la carpeta actual y sus subcarpetas. Puedes filtrarlos por tipo pulsando en el panel «Por tipo», o dejar solo los que llevan más de 6 meses, 1 o 2 años sin cambios.
  - **Buscar**: busca por nombre en todo lo analizado mientras escribes (unos 20 ms con 1,3 millones de archivos). Filtros por tipo, tamaño y fecha, solo archivos o solo carpetas, y en todo el análisis o solo en la carpeta actual. Las tildes dan igual (y si las escribes, lo que las lleva sale primero). Varias palabras se buscan a la vez; `"entre comillas"` busca la frase; `.mp4` o `ext:mp4,mkv` filtran por extensión; `*` y `?` valen en cualquier sitio (`img_*.jpg`).
  - **Duplicados**: encuentra archivos idénticos. Primero agrupa por tamaño sin leer nada; luego descarta los enlaces duros (son el mismo archivo), compara el principio y el final, y a los que siguen empatados les lee el contenido entero (SHA-256). «Marcar copias» marca todas menos una por grupo (la más antigua, la más reciente o la de ruta más corta) y nunca deja marcar todas. Por defecto no mira Windows, Archivos de programa, AppData, `node_modules` ni `.git`.
  - **Limpieza**: busca sola temporales, cachés de navegadores, de shaders, de apps y de programación, volcados de errores, instaladores y ZIP viejos en Descargas, `node_modules` sin tocar, carpetas `target` de Rust y modelos de IA. Lo separa en «Seguro de borrar», «Papelera» (con la fecha de lo último que tiraste), «Revisa antes» y «Para que lo sepas» (`hiberfil.sys`, `pagefile.sys`). Los temporales de los dos últimos días no se tocan, ni las piezas de programas instalados, ni los programas portátiles que haya en Descargas; en lo de «Revisa antes», la pregunta enseña cada cosa y se puede quitar de la lista.
  - **Programas**: lo que tienes instalado (también los juegos de Steam), de mayor a menor y con lo que ocupa de verdad su carpeta. «Desinstalar…» abre el desinstalador de cada uno y, cuando acaba, TurboCUT te dice si ha dejado restos.
  - **Qué ha crecido**: compara con el análisis anterior de la misma unidad o carpeta, o con la fecha que elijas, y te dice qué carpetas han crecido o bajado. Una línea enseña cuánto espacio quedaba libre en cada fecha. En Ajustes se puede activar una flecha en la lista para cada carpeta que haya cambiado, y elegir a partir de cuánto se avisa (100 MB por defecto). Si el análisis anterior se hizo en el otro modo (o con una versión que contaba distinto los enlaces duros), lo avisa.
- **Hacer sitio**:
  - **Necesito espacio** (en el panel del disco): dices cuántos GB te hacen falta y junta todo lo que se puede quitar, con su motivo: limpieza, papelera, copias repetidas, descargas viejas y archivos grandes olvidados. Solo viene marcado lo seguro; el resto lo eliges tú, uno a uno si quieres. De los archivos repetidos siempre se queda una copia, elijas lo que elijas.
  - **Mover a otro disco**: copia, comprueba que ha llegado igual y solo entonces quita el original. Se puede cancelar en cualquier momento sin perder nada. No se ofrece con carpetas de Windows, de programas ni de juegos instalados, ni con enlaces.
  - **Comprimir sin borrar** (botón derecho en una carpeta de un disco interno NTFS): usa la compresión de Windows 10 y 11, la de `compact /exe`. Antes prueba con una muestra y te dice cuánto ahorrarías; todo se abre igual y se deshace desde el mismo sitio.
- **Borrar con seguridad**:
  - Por defecto todo va a la papelera. Si algo no cabe en ella, Windows avisa antes de borrarlo para siempre. El aviso de después dice cuánto ha quedado libre y cuánto está aún en la papelera, y deja vaciarla.
  - **Deshacer** (en ese aviso, en el panel del disco o con Ctrl+Z) devuelve a su sitio justo lo que acabas de enviar a la papelera. Si allí ya hay otra cosa con ese nombre, pregunta: nunca pisa nada. Vale hasta que se cierra TurboCUT; después sigue en la papelera de Windows.
  - «Borrar para siempre» pide confirmación aparte.
  - Si intentas borrar algo de Windows, de Archivos de programa, tu carpeta de usuario o una de las tuyas entera (Documentos, Imágenes, Escritorio…), TurboCUT avisa y no deja seguir hasta que marques «Sé lo que hago».
  - Si un archivo está en uso, dice qué programa lo tiene abierto.
  - Las cachés y los temporales de la pestaña Limpieza se borran directamente, porque mandarlos a la papelera no liberaría espacio. Lo que esté en uso se salta solo.

## Uso

- **Analizar**: pulsa una unidad, usa «Elegir una carpeta…» o arrastra una carpeta a la ventana.
- **Moverse**: un clic en una carpeta para entrar (o Intro), Retroceso para subir, Alt+← y Alt+→ (o los botones del ratón) para volver atrás y adelante, Ctrl+F para buscar (Esc vuelve a donde estabas). En los archivos, doble clic los abre (en modo turbo los abre el Explorador, sin permisos de administrador).
- **Borrar uno**: el icono de la papelera de cada fila, o Supr (Mayús+Supr lo borra para siempre).
- **Seleccionar varios**: cada fila tiene su casilla, y la de la cabecera marca o desmarca todo (también Ctrl+A). Mayús+clic marca todo lo que hay entre el último que tocaste y ese, y Mayús+flechas hace lo mismo con el teclado. También vale Ctrl+clic o Espacio, y Escape lo desmarca todo. Se puede ir marcando en carpetas distintas: la barra de abajo se despliega con todo lo elegido, para quitar cosas o ir a donde están.
- **Botón derecho** (o Mayús+F10): abrir, mostrar en el Explorador, copiar ruta, volver a leer la carpeta, mover, comprimir, guardar la lista en una hoja de cálculo o borrar. Sobre algo marcado vale para todo lo marcado. «Volver a leer» no bloquea la ventana (puedes seguir mirando) y se puede cancelar.
- **«En disco» o «Tamaño real»** (Ajustes): «En disco» es lo que de verdad ocupa. No cuenta los archivos de OneDrive que solo están en la nube y sí tiene en cuenta la compresión.

Los ajustes y el historial de análisis se guardan en `%APPDATA%\TurboCUT`. El historial solo guarda el tamaño de las carpetas de más de 8 MB (unos 200 KB por disco y fecha) y, como mucho, de los últimos 30 discos o carpetas. De cada uno se quedan varias fechas, más espaciadas cuanto más viejas. Se compara con el último análisis; si es de hace menos de 6 horas, con el anterior a ese, para que analizar dos veces seguidas no borre lo que había crecido.

## Compilar

Necesita Go y Wails v2:

```powershell
.\build.ps1
```

Las pruebas incluyen un disco NTFS falso en memoria para probar el lector de la MFT sin ser administrador. La papelera, los programas instalados y el otro disco también son de mentira (`dobles_test.go`): no tocan nada de este ordenador. Para medir un disco de verdad:

```powershell
$env:TURBOCUT_SCAN = "C:\"; go test -run Real -v .
$env:TURBOCUT_DUPES = "1"   # además, busca duplicados de 10 MB o más
```

Para probar la interfaz con `wails dev` sin que se relance como administrador (si está activado «Abrir siempre en modo turbo»), pon antes `$env:TURBOCUT_NO_ELEVATE = "1"`.

Estructura:

| Archivo | Qué hace |
|---|---|
| `walk.go` | Modo normal: lee carpetas en paralelo con `GetFileInformationByHandleEx` (tamaños y fechas de golpe). |
| `mft.go` | Modo turbo: abre `\\.\C:`, lee la MFT y reconstruye el árbol en memoria. |
| `tree.go` | El árbol en arrays planos (48 bytes por archivo) y sus operaciones. |
| `cleanup.go` | Reglas de la pestaña Limpieza. |
| `history.go` | Guarda las carpetas grandes de cada análisis y calcula qué ha crecido. |
| `delete.go`, `winapi.go` | Borrar, vaciar la papelera y quién tiene un archivo abierto (Restart Manager). |
| `papelera.go` | Enviar a la papelera apuntando el identificador de cada cosa, y «Deshacer». |
| `espacio.go`, `tuyo.go` | «Necesito espacio» y las carpetas del usuario que se avisan antes de borrar. |
| `find.go`, `nombres.go` | Pestaña Buscar: búsqueda por nombre con filtros sobre el árbol en memoria, sin tildes y con comodines. |
| `dupes.go` | Pestaña Duplicados: tamaños, enlaces duros, principio y final, contenido entero. |
| `programas.go` | Pestaña Programas: registro (solo lectura), bibliotecas de Steam y restos al desinstalar. |
| `mover.go`, `comprimir.go`, `trabajo.go` | Mover a otro disco, comprimir con WOF y lo que comparten: progreso y cancelar. |
| `vista.go`, `quees.go`, `lista.go` | Vista previa, «¿Qué es esto?» y la hoja de cálculo de «Guardar esta lista…». |
| `app.go` | Lo que llama la interfaz: listados, mapa, archivos más grandes, tipos… |
| `frontend/` | Interfaz (HTML, CSS y JS sin dependencias). |
