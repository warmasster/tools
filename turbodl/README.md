# TurboDL

Gestor de descargas multiconexión que funciona **entero dentro de Chrome**, sin programas externos. Cuando haces clic en un enlace de descarga, TurboDL la intercepta y la baja por trozos en paralelo (HTTP Range). Guarda los trozos en el almacenamiento privado de la extensión (OPFS) y, al terminar, deja el archivo en tu carpeta de Descargas.

**Opcional: motor nativo en Go** ([`native/`](native/)). Viene dentro de `TurboDL.exe` y, si está instalado, la extensión le pasa las descargas a él:

- hasta 64 conexiones, sin el límite de 6 por servidor de Chrome;
- una conexión TCP por trabajador, aunque el servidor sea HTTP/2;
- reparte las conexiones entre las IPs del servidor;
- escribe directamente en la carpeta final, sin copia, y marca el archivo como descargado de Internet, igual que Chrome.

Además hace falta para elegir carpeta, mover o borrar archivos. Todo lo demás (interceptación, gestor, pausa y reanudación) funciona igual sin él.

- **Hasta 6 conexiones por descarga**, con reparto dinámico: cuando una conexión acaba su trozo, parte por la mitad el trozo pendiente más grande y se pone con esa mitad.
- **Pausar y reanudar**, también tras cerrar Chrome (o si se cuelga): al volver a abrirlo sigue donde iba.
- **Reintentos por trozo** (hasta 5, con espera creciente) sin afectar al resto.
- **Detecta si el archivo cambia en el servidor** (ETag / Last-Modified con If-Range) y en ese caso vuelve a empezar.
- **Cookies y Referer** de la página original, para descargas que piden sesión.
- **Gestor de descargas** en una pestaña, con barra de segmentos al estilo IDM, velocidad y tiempo restante.
- **Carpetas:** eliges dónde se guarda y, si quieres, una carpeta para cada tipo (vídeos, música, documentos…). Lo ya bajado se puede mover.
- **Varios enlaces de una vez:** pégalos o arrástralos al gestor y elige cuáles bajar.
- **Varias descargas a la vez:** Ctrl o Mayús y clic para elegirlas, y el botón derecho para pausarlas, seguirlas, cancelarlas o moverlas juntas.
- **Límite de velocidad** para todas juntas, que se nota al momento.
- **Si se va Internet, sigue sola** cuando vuelve.
- **Métricas:** cuánto lleva y cuánto tardó cada descarga (sin contar pausas ni cola), con la velocidad media.
- **Ventanita del icono:** lo que está bajando ahora, con sus botones, sin abrir el gestor.
- Interfaz en español, tema oscuro y sin librerías externas.

## Instalar

### Fácil: con TurboSETUP o `TurboDL.exe`

[TurboSETUP](../installer/) descarga `TurboDL.exe` y lo lanza; también puedes bajarlo tú de la [Release](https://github.com/warmasster/tools/releases/tag/apps).

Un único ejecutable lleva dentro la extensión y el motor nativo:

1. **Doble clic en `TurboDL.exe`.** Sin permisos de administrador:
   - instala el motor;
   - copia la extensión a `%LOCALAPPDATA%\TurboDL\extension`;
   - deja esa ruta en el portapapeles y abre `chrome://extensions`.
2. En esa pestaña, activa **Modo de desarrollador** (arriba a la derecha).
3. Pulsa **Cargar descomprimida**, pega la ruta (`Ctrl+V`) en la barra de la ventana y pulsa **Seleccionar carpeta**.

Solo hay que hacerlo una vez. Para actualizar, pulsa **Actualizar** en TurboSETUP (o doble clic en el `TurboDL.exe` nuevo) y luego ↻ en TurboDL dentro de `chrome://extensions`. El propio instalador detecta si ya la tienes cargada y te dice qué hacer.

Para ver qué hay instalado y dónde:

```bash
TurboDL.exe status
```

Para quitarlo todo:

```bash
TurboDL.exe uninstall
```

y luego quita TurboDL en `chrome://extensions`.

`TurboDL.exe` se genera con `native/build.ps1` (necesita [Go](https://go.dev); el icono se genera sin descargar nada).

**¿Por qué hay que dar el último paso a mano?** Chrome en Windows no deja que un programa instale extensiones que no vengan de la Chrome Web Store (salvo en equipos de empresa), y desde la versión 137 tampoco por línea de comandos. La única forma de instalar con un solo clic sería publicarla en la Chrome Web Store.

### Manual (desarrollo)

1. Abre `chrome://extensions` y activa **Modo de desarrollador**.
2. Pulsa **Cargar descomprimida** y elige esta carpeta (`turbodl/`, la que contiene `manifest.json`).
3. Para el motor nativo, ejecuta `native/build.ps1` y luego `TurboDL.exe install`.

El ID de la extensión es siempre `loafabaafjgjbfobghcldnkofbjjficn`, se cargue desde donde se cargue: está fijado con `key` en el manifest, y el motor nativo solo acepta a esa extensión.

Necesita Chrome 116 o posterior.

## Uso

- **Automático**: haz clic en cualquier enlace de descarga. Si el archivo pasa del tamaño mínimo (10 MB por defecto) y el servidor permite descargar por partes, se encarga TurboDL. Si no, la descarga sigue con Chrome como siempre. La de Chrome solo se cancela cuando TurboDL ya tiene la suya en marcha; y si el motor nativo no tiene permiso nada más empezar (inicio de sesión HTTP, enlaces que solo valen desde el navegador), se la vuelve a pasar a Chrome.
- **Enlace caducado**: si una descarga parada falla porque su enlace ya no vale, vuelve a pulsar Descargar en la web: TurboDL reconoce el mismo archivo y sigue donde iba. También puedes pegarle el enlace nuevo con **Poner enlace nuevo**; si es de otro archivo, avisa antes de tirar lo bajado.
- **A la fuerza**: clic derecho en un enlace → **Descargar con TurboDL**. Así se ignora el tamaño mínimo y, si el servidor no admite Range, se descarga con una sola conexión. También puedes pegar un enlace en el gestor, con o sin el `https://`. Si lo que contesta la web es una página (la de «entra con tu cuenta», por ejemplo) y no el archivo, te lo dice en vez de guardarla con el nombre del archivo.
- **Varios enlaces**: pégalos con `Ctrl+V` en cualquier parte del gestor, o arrastra encima enlaces o texto. Sale una lista con el nombre y el tamaño de cada uno (los mira de 3 en 3); quita los que no quieras y pulsa **Descargar**.
- **El mismo enlace otra vez**: si ya se está bajando, te lo dice; si se había quedado en pausa o con error, sigue donde iba; y si ya lo tienes (mismo tamaño y el archivo sigue en su carpeta), te deja abrirlo, volver a bajarlo o dejarlo. Si lo pides desde la propia web, se baja y un aviso te deja abrir el que tenías o no bajarlo otra vez; un doble clic en Descargar baja uno solo.
- **Ventanita** (icono de la barra): un interruptor para encender y apagar TurboDL, la velocidad, las 3 descargas que más importan ahora con sus botones (pausar, seguir, cancelar, abrir, mostrar en carpeta…) y los botones **Abrir gestor** y **Ajustes**. Copiar el enlace sale al pasar por la fila o con el botón derecho.
- **Atajo**: `Alt+Mayús+T` enciende o apaga TurboDL. Se cambia en `chrome://extensions/shortcuts`. Apagado, lo que descargues lo baja Chrome y el icono muestra `OFF`.

### El gestor

- **En curso**: pausar, seguir, cancelar y, en el menú **⋮** o con el botón derecho, lo demás. Cancelar dice cuánto se borra y pide un segundo clic. Si el servidor no deja seguir a medias, la tarjeta lo avisa.
- **Orden**: arrastra las tarjetas (o **Subir** y **Bajar** en el menú). **Empezar ya** mete una que espera; si no hay sitio, la última que entró lo deja y sigue después por donde iba.
- **Varias**: Ctrl+clic, Mayús+clic o `Ctrl+A`, y **Opciones**. **Pausar todo** y **Reanudar todo** salen cuando hay más de una.
- **Límite de velocidad**: pulsa la velocidad, arriba. **Suave** es la mitad de lo que da tu línea; también puedes escribir un número. Se reparte entre todas.
- **Terminadas**: doble clic para abrir. En el menú: mover a otra carpeta, volver a bajar y borrar el archivo, que siempre va a la Papelera. Si el archivo ya no está, el botón pasa a ser **Volver a bajar**. Se puede buscar y filtrar por tipo y fecha.
- **Vaciar lista** y **Quitar de la lista** no tocan los archivos y se pueden deshacer durante unos segundos.
- **Si falla la conexión**, la descarga espera y lo vuelve a intentar sola, cada vez con más calma, o en cuanto vuelve Internet. **Pausar** la para de verdad.
- **Descargar con Chrome** es el plan B si una falla. La de TurboDL no se quita hasta que Chrome acepta la suya.

| Con el teclado | |
|---|---|
| Flechas, espacio, `Mayús`+flechas | Ir de una a otra y elegirlas |
| `Intro` | Pausar o seguir; abrir una terminada |
| `Alt`+flechas | Cambiar el orden |
| `Supr` | Cancelar, o quitar de la lista |
| `Ctrl+Z` | Deshacer, mientras se ve el aviso |

### Ajustes

Están en el gestor: encender y apagar, los avisos de Windows, el tamaño mínimo, cuántas descargas a la vez (4; las demás esperan en cola), la carpeta y las carpetas por tipo. En **Avanzado**: **Rápido (recomendado)** o **Solo Chrome**, las conexiones por descarga y las webs que se quedan en Chrome (puedes pegar la dirección entera).

Elegir carpeta, mover y borrar necesitan `TurboDL.exe`, y el límite de velocidad no va con uno anterior a esto. Si falta o es viejo, se dice, y lo demás funciona igual. Si la carpeta elegida ya no está, se guarda en Descargas y la tarjeta lo dice. Si falta el disco donde se estaba guardando una, no empieza de cero: lo dice, y con el disco puesto **Reintentar** sigue donde iba.

## Cómo funciona

```
background.js (service worker)       ← intercepta, sondea, orquesta, entrega, badge
   │  chrome.runtime.sendMessage
   ▼
offscreen.html / offscreen.js        ← motor persistente: planificador de conexiones, blob URL final
   │  new Worker()
   ▼
download-worker.js (uno por descarga) ← fetch por rangos → OPFS (FileSystemSyncAccessHandle)
   │
IndexedDB  ← estado compartido (downloads · segments · history)
BroadcastChannel('turbodl') ← progreso en vivo → manager.html / popup.html
```

- **El service worker no descarga nada**, porque Chrome lo duerme a los 30 s. Todo el trabajo pesado se hace en el documento offscreen y en sus workers.
- **Un worker por descarga**: solo se puede abrir un `SyncAccessHandle` por archivo, así que todas las conexiones de una descarga escriben desde el mismo worker, cada una en su posición (`write(buf, {at})`). Los datos se leen en streaming y no se acumulan en RAM.
- **Guardado del progreso** cada ~1 s, en este orden: se copian las posiciones, se hace `flush()` y luego se escribe en IndexedDB. Así lo guardado nunca va por delante de lo que está realmente en disco, y sobrevive a un cierre brusco.
- **Interceptación** (`onDeterminingFilename`):
  - se ignoran las descargas creadas por extensiones, incluida la entrega final de TurboDL, para que no haya bucles;
  - se hace un `GET` con `Range: bytes=0-0` (3 s como máximo; 20 s si el enlace lo pides tú) y solo se toma el control si responde 206, el tamaño coincide y no es HTML;
  - siempre se llama a `suggest()`.
- **Cookies y Referer**: `fetch` no deja fijarlos, así que se ponen con reglas de sesión de `declarativeNetRequest`. Se limitan a `tabIds: [-1]` y al dominio de la descarga, y se borran al pausar o terminar (y, si el service worker murió a mitad, al volver a arrancar). Las cookies solo se fuerzan si con `credentials: 'include'` el servidor responde como si no hubieran llegado. Si Chrome no dice de qué página viene la descarga, solo se usa como Referer la pestaña activa cuando es del mismo sitio.
- **Entrega**: se crea un blob URL sobre el archivo de OPFS (sin copiarlo a memoria) y se pasa a `chrome.downloads.download`. Cuando se completa, se borra el temporal y el estado.
- **Capa de backend** (`lib/backend.js`): `InBrowserBackend` (offscreen, workers y OPFS) y `NativeBackend` (Native Messaging con `com.turbodl.native`) tienen la misma interfaz. Las descargas nuevas van al nativo si está instalado; las que ya existían siguen con el motor con el que empezaron. Detalles del motor nativo en [native/README.md](native/README.md).

## Servidor de pruebas

`dev/test-server.js` sirve un archivo grande generado al vuelo (no ocupa disco). Admite Range, ETag/If-Range y un límite de velocidad **por conexión**, para que se note la mejora.

```bash
node dev/test-server.js --size 2GB --rate 2MB
```

Abre `http://localhost:8077/`: hay enlaces para cada caso (archivo grande, archivo pequeño, descarga HTML, `blob:`, `data:`, descarga con sesión).

| Opción | Qué hace |
|---|---|
| `--port 8077` | Puerto |
| `--size 2GB` | Tamaño de `/file.bin` |
| `--rate 2MB` | Límite por conexión en bytes/s (`0` = sin límite) |
| `--no-range` | Ignora Range (siempre 200 con el archivo entero) |
| `--fail-rate 0.01` | Probabilidad de cortar la conexión en cada bloque de 64 KB |
| `--change-etag-after 30` | A los N segundos el archivo cambia (nuevo ETag y contenido) |
| `--verbose` | Una línea por petición |

Otras rutas: `/__hash` (SHA-256 esperado), `/__stats` (conexiones simultáneas, cortes, Referer y cookies recibidos) y `/__bump` (cambiar la versión del archivo).

## Pruebas automáticas

`dev/run-tests.js` arranca un Chrome real sin ventana, con un perfil temporal, y carga la extensión por el protocolo de DevTools. Después levanta los servidores de prueba y comprueba el SHA-256 de cada archivo final.

```bash
node dev/run-tests.js
```

Opciones:

- `--size 120MB` y `--rate 2MB`: tamaño del archivo y límite por conexión;
- `--big`: añade la descarga de 2 GB;
- `--only speed,pause`: solo esas pruebas;
- `--headed`: con ventana visible;
- `--keep`: no borra el perfil temporal.

| Prueba | Qué comprueba |
|---|---|
| `speed` | 6 conexiones contra 1, con el mismo límite por conexión: al menos 4 veces más rápido. Hash correcto. |
| `pause` | Pausa al 30 %: no se descarga nada mientras está en pausa; al reanudar termina con el hash correcto, y el tiempo medido no cuenta la pausa. |
| `restart` | Cerrar Chrome a mitad y volver a abrirlo: continúa desde donde iba y el hash es correcto. |
| `crash` | Igual, pero matando el proceso (sin cierre ordenado). |
| `concurrent` | Dos descargas del mismo servidor: nunca más de 6 conexiones entre las dos y nombres distintos. |
| `norange` | Servidor sin Range: al interceptar la descarga se queda en Chrome; forzada, va con una conexión. |
| `failures` | 1 % de cortes por bloque: termina bien gracias a los reintentos. |
| `etag` | El archivo cambia durante una pausa: se detecta, se reinicia y queda la versión nueva. |
| `cookies` | Descarga que necesita cookie de sesión y Referer. |
| `skip` | Un archivo pequeño, una página HTML, `blob:` y `data:` se quedan en Chrome. |
| `noloop` | Las entregas finales no se vuelven a interceptar. |
| `native-speed` | Con el motor nativo instalado: 16 conexiones nativas frente a las 6 del navegador. Hash correcto. |
| `native-pause` | Pausar y reanudar con el motor nativo. |
| `native-restart` | Cerrar Chrome a mitad: el motor guarda el estado y, al volver, sigue donde iba. |
| `native-cookies` | La cookie de sesión y el Referer llegan al motor nativo. |
| `cleanup` | Al final no quedan reglas de red ni archivos temporales. |

`dev/make-icons.js` regenera los iconos.

## Limitaciones conocidas

- **Máximo 6 conexiones por servidor (motor del navegador).** Es el límite de Chrome para HTTP/1.1 por origen, y lo comparten todas las descargas de ese servidor. TurboDL las reparte por orden de llegada y respeta además el tope global que pongas.
- **Poca o ninguna mejora en servidores HTTP/2 o HTTP/3 con el motor del navegador.** Chrome mete todas las peticiones a un mismo servidor en una sola conexión multiplexada. Si ese servidor limita la velocidad por conexión, abrir varias no ayuda. La mejora se nota en servidores HTTP/1.1 que limitan por conexión.
- **Con el motor del navegador hace falta ~2 veces el tamaño del archivo en disco**: uno para el temporal de OPFS y otro para la copia en Descargas. TurboDL lo comprueba antes de empezar y, si no hay sitio, deja la descarga a Chrome.
- **La copia final no es instantánea**: con archivos de varios GB, pasar de OPFS a Descargas tarda unos segundos (es una copia en disco).
- **Sin soporte de Range no hay reanudación**: con una sola conexión, pausar o reiniciar Chrome hace que vuelva a empezar.
- **Descargas que dependen de un POST** (formularios) no se pueden repetir con GET. TurboDL las detecta (el servidor devuelve HTML o un tamaño distinto) y las deja a Chrome.
- **Archivos comprimidos al vuelo** (`Content-Encoding: gzip`, etc.) no se pueden partir por rangos y se dejan a Chrome.
- Los enlaces firmados que caducan pueden fallar al reanudar mucho después. Vuelve a pulsar el enlace en la web para seguir con uno nuevo; si no, el plan B es **Descargar con Chrome**.
