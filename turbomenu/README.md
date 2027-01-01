# TurboMENU

Añade una entrada **Turbo** al clic derecho del Explorador con acciones rápidas. Cada una se abre en una ventanita junto al cursor, con la misma estética que el resto de herramientas Turbo, y sin abrir otros programas delante.

Solo salen las opciones que tienen sentido para lo que has pulsado:

| Dónde pulsas | Opciones |
|---|---|
| Un archivo | Reducir tamaño · Convertir (si se puede) · Copiar el texto (imágenes y PDF) · Enviar con TurboSEND · Pasar al móvil · ¿Es seguro? · ¿Qué lo bloquea? · ¿De dónde salió? · Cambiar nombres · Nueva carpeta con esto |
| Una carpeta | Reducir tamaño (ZIP) · Enviar con TurboSEND · Pasar al móvil · ¿Qué lo bloquea? · Cambiar nombres · Nueva carpeta con esto |
| Un hueco de una carpeta o del escritorio | Pegar como archivo · Recibir del móvil |
| Una unidad | ¿Qué lo bloquea? (para expulsar) si se puede quitar; en las demás, ¿Qué lo está usando? |

**Tu menú**, en la ventana de inicio, deja apagar las que no uses y ponerlas en tu orden (arrastrando o con las flechas). El menú de siempre y el nuevo de Windows 11 salen de la misma lista y cambian al momento.

Con varios archivos seleccionados, todos llegan a la misma ventana. También se pueden soltar archivos encima de una ventana de TurboMENU, la de inicio incluida: enseña solo lo que se puede hacer con ellos. Y al revés: en el inicio se pulsa una acción y pide el archivo.

Mientras reduce o convierte, **«Seguir en segundo plano»** esconde la ventana: el icono de la barra de tareas enseña el avance y al acabar sale un aviso de Windows que, al pulsarlo, abre el resultado. Si pones otro trabajo a la vez, espera en cola a que acabe el primero. Cerrar a mitad de un trabajo o de una descarga del móvil pregunta antes. Si cancelas un lote con archivos ya hechos, eliges si te los quedas.

## Qué hace cada opción

- **Reducir tamaño**: de dos formas, según lo que necesites.
  - **Hasta un peso**: Discord (10 MB), WhatsApp (16 MB), correo (25 MB), tus propios tamaños («Uno tuyo»: un nombre y un peso, o un ancho en píxeles) o el peso que escribas en KB o MB. Vale para vídeo, audio, imágenes, PDF, Word/Excel/PowerPoint, carpetas y varios archivos a la vez (el peso puede ser para cada uno o para todos juntos). Nunca se pasa del peso pedido; si no se puede llegar, dice hasta dónde y lo ofrece.
  - **Cambiar de formato si así queda mejor**: prueba otros formatos y enseña hasta cuatro formas de llegar, con el peso de cada una y cómo queda: «Se ve igual», «Casi igual», «Se nota». No se supone: las imágenes se comparan con el original (también las letras y los bordes) y de los vídeos se codifican trocitos y se comparan. Si cabe sin perder nada (PNG mejor comprimido, WEBP sin pérdida, FLAC…), esa va primera. Avisa de lo que hay que saber: que no lo abre todo, o que se pierde el fondo transparente.
  - **Por calidad**: vídeo y audio en alta, media o baja con el peso estimado; imágenes con una barra y vista previa antes/después (se arrastra la línea del medio), y también más pequeñas; PDF para pantalla o para imprimir. Si así no iba a pesar menos, no deja hacerlo y propone la calidad que sí ahorra.
  - **Usar solo un trozo** (vídeo; también al convertir): dos tiradores sobre los fotogramas, y el peso se recalcula.
  - **Carpetas**: un ZIP. Si no cabe en el peso, ofrece varios ZIP que se abren cada uno por su cuenta, o uno solo con las fotos, vídeos y audios de dentro más ligeros (lo demás va tal cual). Si algún archivo no se puede leer (lo tiene otro programa) o es un acceso a otra carpeta, dice cuáles faltan; los dañados van tal cual. Lo que ya es un ZIP no se vuelve a comprimir: lo dice.
  - Lo que perdería algo al reducirlo no se toca y dice por qué: un TIFF con varias páginas, una pegatina WEBP que se mueve. Un vídeo con varios idiomas o subtítulos avisa antes de que solo queda el primero.
  - **Datos de las fotos**: enseña si la foto dice dónde se hizo, la fecha y la cámara, y los quita si quieres, al reducir o en una copia igual de buena.
  - Se abre como la última vez («Lo último») e Intro lo repite. Usa la tarjeta gráfica si la hay (NVIDIA, Intel o AMD).
  - Si no los quitas, las fotos conservan la fecha en que se hicieron, la cámara y el lugar; el archivo conserva también su fecha.
  - Al terminar: «45 MB → 8,7 MB (−81 %)», con Abrir, Mostrar en la carpeta, Enviar con TurboSEND y Pasar al móvil. El original no se toca, salvo que marques «Reemplazar el original» (entonces va a la papelera). En un USB o una carpeta de red no hay papelera, así que ahí no se reemplaza: se guarda al lado.
- **Convertir**: solo los formatos posibles, cada uno con una frase que dice para qué sirve; los que usas a menudo salen arriba y el último sale elegido. Vídeo → MP4, WEBM, MKV, MOV, AVI, GIF o solo el audio; audio entre MP3, M4A, OGG, Opus, FLAC y WAV; imágenes entre JPG, PNG, WEBP, AVIF, GIF, BMP, TIFF, ICO y PDF; varias imágenes → un PDF; PDF → imágenes; Word, Excel y PowerPoint → PDF. Si mezclas tipos (fotos y vídeos), pregunta con cuál empezar; los que ya están en el formato elegido se dejan como están.
- **Enviar con TurboSEND**: eliges el chat (o uno nuevo) en la propia ventanita y te da el enlace con un botón grande para copiarlo. TurboSEND trabaja por detrás, minimizado. Si es muy grande, te ofrece reducirlo antes.
- **Pasar al móvil**: un QR grande; lo escaneas con la cámara y se descarga, sin instalar nada. Va por internet: con «Funciona siempre» pasa por Cloudflare; con «Más rápido» va directo a tu PC por tu IP, con el puerto abierto en el router por UPnP. Al cerrar la ventana se apaga todo y se libera el puerto.
  - Al tocar «Descargar», la página del móvil enseña el progreso real («Descargando 45 % · 8 MB/s · quedan 20 s»), no deja empezar la misma descarga dos veces y al acabar dice dónde ha quedado el archivo. En el PC sale una fila por descarga.
  - También pasa **textos y enlaces**, en los dos sentidos: lo que escribes en el PC aparece en la página del móvil, y en «Recibir del móvil» hay un cuadro para pegar un texto. Los enlaces no se abren solos nunca. Si se corta la conexión, lo escrito se queda en el móvil y se manda al volver.
- **Recibir del móvil**: lo mismo al revés; desde el móvil eliges fotos o archivos y se guardan en esa carpeta. Van por trozos: si se corta la conexión, reintenta solo, y si recargas la página y vuelves a elegir el mismo archivo, sigue por donde iba. Mientras llega, el archivo a medias está oculto, y al terminar queda marcado como descargado de Internet. Con cada uno: abrirlo, verlo en su carpeta o copiarlo.
- **¿Es seguro?**: veredicto claro (🟢 limpio, 🟡 sospechoso, 🔴 peligroso), por qué en un par de frases («No está firmado y llegó de internet ayer») y lo que lo justifica: Microsoft Defender, la firma digital (quién lo firma y si es válida), de dónde se descargó y, con una clave gratuita de VirusTotal, cuántos de unos 70 antivirus lo detectan (se consulta la huella, el archivo no se sube). Si nadie lo ha visto antes, pregunta si quieres enviarlo a analizar (y avisa de que VirusTotal comparte los archivos subidos).
  - Con varios archivos los comprueba todos, con el peor arriba; al pulsar en uno se ve su detalle.
  - Preguntar a CIRCL si el archivo es conocido (se manda su huella) solo se hace si lo aceptas la primera vez («Consultar siempre» o «No, gracias»); se puede cambiar luego en la ventana de inicio.
  - La clave de VirusTotal se guarda cifrada (solo tu usuario de Windows en este PC puede leerla).
- **¿Qué lo bloquea?**: qué programas están usando el archivo, la carpeta o el USB. «Liberar» cierra el programa como al pulsar la X. Si no se cierra (tiene cambios sin guardar, por ejemplo), lo dice y ofrece dos salidas, las dos preguntando antes: quitarle solo ese archivo sin cerrarlo, o forzar el cierre. Al Explorador y a Windows nunca los cierra: solo les quita ese archivo. También «Liberar y borrar», «Liberar y mover» y, en unidades que se pueden quitar, «Liberar y expulsar» (en el disco de Windows, los discos internos y las unidades de red no sale). Si al expulsar Windows dice que no, vuelve a mirar y enseña qué queda usándola.
- **¿De dónde salió?**: la web desde la que se descargó, el enlace exacto y la fecha, con botones para abrirla o copiar el enlace (también se copia con un clic sobre el propio enlace). En «¿Es seguro?», la línea «De dónde viene» enseña la página y el enlace del archivo, y un clic los copia. Si no viene de internet, lo dice. Con varios archivos sale la lista con el origen de cada uno. No pide nada a ningún servicio de fuera (tampoco el icono de la web). Quitar la marca de internet se puede deshacer.
- **Copiar el texto**: lee lo que pone en una foto, una captura o un PDF escaneado y te lo enseña para repasarlo, con Copiar y Guardar como TXT. Lo hace el lector de Windows, en tu PC y sin internet; si a tu Windows le falta el de tu idioma, explica cómo añadirlo.
- **Cambiar nombres**: cambia un texto por otro, numera («Boda 01», «Boda 02»…) o pone la fecha (en las fotos, la del día en que se hicieron). Enseña cómo queda cada uno antes de tocar nada y nunca pisa otro archivo. Se puede deshacer, también otro día: al volver a «Cambiar nombres» en esa carpeta.
- **Nueva carpeta con esto**: mete la selección en una carpeta nueva con un nombre sugerido por lo que tienen en común («Vacaciones playa», «Fotos agosto 2026»…). Si ya hay una con ese nombre, avisa mientras escribes de que se añadirán a ella y te propone otro libre. Se puede deshacer.
- **Pegar como archivo**: lo copiado se guarda como archivo en esa carpeta (captura → PNG, texto → TXT, enlace → acceso directo) con un nombre con la fecha, y queda listo para cambiarle el nombre. No abre ventanas.

## Lo que usa por detrás

Si falta algo que hace falta para una opción, la ventana lo dice y no deja usarla hasta que esté:

- **FFmpeg** (vídeo y audio): se descarga una vez, con un clic, de su build oficial (unos 87 MB; se comprueba su SHA-256). Si ya lo tienes instalado, se usa ese (el de `C:\ffmpeg`, solo si nadie más del PC puede cambiarlo: en la raíz de C: cualquier usuario puede crear carpetas y, por defecto, cambiar lo que hay dentro).
- **TurboSEND**: para «Enviar con TurboSEND». Si no está, la opción no sale en el menú y la ventana ofrece instalarlo con TurboSETUP.
- **Microsoft Office o LibreOffice**: para pasar documentos a PDF.
- **Cloudflare Tunnel** (`cloudflared`): para el QR; reutiliza el de TurboSEND o se descarga solo (comprueba que esté firmado por Cloudflare).
- **Clave de VirusTotal** (opcional, gratuita): se pega una vez en «¿Es seguro?».

## Rapidez

- La primera ventana tarda menos de un segundo. Al cerrarla, TurboMENU se queda preparado (oculto) 15 minutos (5, 15, 30 o 60, a elegir en la ventana de inicio) y las siguientes se abren en unos 40 ms.
- Con cientos de archivos seleccionados, el Explorador lanza un proceso por archivo: la primera ventana sigue recogiendo rutas mientras sigan llegando, así que todo entra en una sola ventana. Los procesos se hablan por tuberías que solo tu usuario de Windows puede abrir, y cada lado comprueba que el otro es tuyo.
- En la ventana de inicio (abrir `TurboMENU.exe` sin nada) se puede activar «Abrir al instante», que lo deja preparado desde que inicias sesión.

## Instalar

Con [TurboSETUP](../installer/). En Windows 11 la entrada sale en «Mostrar más opciones» (o con Mayús + clic derecho).

También se puede abrir `TurboMENU.exe` suelto y pulsar «Añadir». Todo va en `HKCU` (no necesita administrador). Ajustes en `%APPDATA%\TurboMENU`; motores descargados y caché en `%LOCALAPPDATA%\TurboMENU`.

## Compilar

```powershell
.\build.ps1
```

| Archivo | Qué hace |
|---|---|
| `main.go`, `launch.go` | Arranque, reparto de la selección múltiple entre procesos y reutilización de la ventana preparada (tuberías con nombre) |
| `app.go`, `winapi.go` | Ventana: tamaño según el contenido, junto al cursor, foco |
| `acciones.go` | La lista de acciones: de aquí salen los dos menús, «Tu menú» y lo que se ofrece al soltar archivos |
| `menu.go`, `modern.go`, `menuicons/` | Entradas del registro, menú nuevo de Windows 11 e iconos |
| `jobs.go`, `zip.go`, `docsbridge.go` | Reducir y convertir: qué opciones enseñar y ejecutar con el motor que toque |
| `objetivo.go`, `carpeta.go` | «Hasta un peso»: tamaños propios, lo último, probar formatos por detrás y repartir el peso en una carpeta |
| `fondo.go` | Segundo plano: cola de trabajos, avance en la barra de tareas y aviso de Windows |
| `renombrar.go`, `texto.go` | Cambiar nombres y Copiar el texto |
| `qr.go`, `qrtexto.go`, `web/`, `tunnel.go`, `upnp.go`, `direct.go`, `zipstream.go` | Pasar al móvil / recibir (red copiada de TurboSEND) |
| `send.go` | Habla con TurboSEND por su vía de control local |
| `safeui.go`, `lockui.go`, `folder.go`, `paste.go`, `home.go` | El resto de acciones |
| `internal/media` | FFmpeg: descarga, análisis, reducir, convertir y probar trocitos (`prueba.go`) |
| `internal/docs` | Imágenes, PDF y documentos de Office; comparar con el original (`calidad.go`), llegar a un peso (`objetivo.go`, `pesodoc.go`) y datos de las fotos (`privados.go`) |
| `internal/ocr` | El lector de textos de Windows |
| `internal/win11menu` | Las entradas del menú nuevo de Windows 11 |
| `internal/safe` | Firma, Defender, VirusTotal, origen |
| `internal/lock` | Quién bloquea un archivo, liberar, papelera, expulsar |
| `internal/shellx` | Miniaturas e iconos del Explorador |
| `frontend/` | Interfaz (HTML, CSS y JS a mano) |
| `dev/icons/` | Genera los iconos (`node dev/icons/make-sheet.js`, Chrome sin ventana y `go run dev/icons/gen.go`) |

Pruebas con archivos reales: `$env:TURBOMENU_VIDEO = "C:\...\video.mp4"; go test -run VideoReal -v .`. Con `$env:TURBOMENU_TEST = "1"` la ventana se pinta detrás de todo y sin quitar el foco, y apunta los tiempos de apertura en `%TEMP%\TurboMENU-test.log`.
