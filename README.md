# Turbo tools

Programas para Windows hechos a medida: rápidos, en un solo `.exe` y con una interfaz cuidada.

## Descargar

**[⬇ TurboSETUP.exe](https://github.com/warmasster/tools/releases/download/apps/TurboSETUP.exe)**: ábrelo, elige qué herramientas quieres y las instala. También se encarga de las actualizaciones. Lo que trae cada versión está en [Releases](https://github.com/warmasster/tools/releases).

> Windows puede avisar de que el programa no está firmado: *Más información → Ejecutar de todas formas*.

## Herramientas

| | Qué hace |
|---|---|
| [**TurboSEND**](turbosend/README.md) | Envía y recibe archivos de cualquier tamaño en chats. El otro lado solo necesita el navegador; va por Cloudflare o directo por tu IP. Se invita con un enlace o un código QR, sigue junto al reloj al cerrar la ventana y avisa cuando llega algo. |
| [**TurboCUT**](turbocut/README.md) | Analiza el disco en segundos (lee la MFT de NTFS) y te enseña qué ocupa más. Busca cualquier archivo al instante mientras escribes, encuentra duplicados y ayuda a liberar espacio: temporales, cachés, papelera, descargas viejas y programas que no usas. Con «Necesito espacio» le dices cuánto y te propone por dónde empezar, y lo que va a la papelera se puede deshacer. |
| [**TurboDL**](turbodl/README.md) | Extensión de Chrome que descarga por partes en paralelo, pausa, reanuda y sobrevive a cerrar el navegador. Con motor nativo, hasta 64 conexiones, una carpeta para cada tipo de archivo y muchos enlaces de golpe. |
| [**TurboBLOCK**](turboblock/README.md) | Bloqueador de anuncios, rastreadores, malware y ventanas emergentes para Chrome. El filtrado lo hace Chrome por dentro y las listas se actualizan solas. Rechaza los avisos de cookies y, si quieres, salta los patrocinios de YouTube. |
| [**TurboMENU**](turbomenu/README.md) | Añade «Turbo» al clic derecho: reducir al peso que le digas (vídeos, fotos, audios, PDF, Word o carpetas enteras), convertir a cualquier formato, pasar al móvil con un QR, copiar el texto de una foto, cambiar nombres a muchos a la vez, ver si un archivo es seguro, qué programa lo bloquea, de dónde se descargó y más. Todo en ventanitas, sin abrir otros programas. |
| [**TurboGAMES**](turbogames/README.md) | Todas tus cuentas de Steam a un clic, sin el límite del selector de Steam: cambia de cuenta solo, avisa de cuáles piden contraseña y guarda las contraseñas en una bóveda cifrada con contraseña maestra. También enseña tus juegos con sus portadas, quién ha jugado a cada uno y cuánto, y los abre con la cuenta que toque, con tus etiquetas, tus colecciones de Steam y los más jugados. Y los mods del Workshop: suscribirte o quitarlos desde aquí, buscar nuevos y presets que se activan de golpe y se mandan por un chat. |
| [**TurboVAULT**](turbovault/README.md) | Gestor de contraseñas con todo cifrado en tu PC (AES-256 y Argon2id) y extensión para Chrome que rellena y guarda al iniciar sesión. Códigos 2FA, generador, salud de tus contraseñas, aviso de filtraciones, copias automáticas en un USB y un buscador que sale con un atajo desde cualquier programa. La bóveda se cierra sola a los pocos minutos y al bloquear el PC. |
| [**TurboCAM**](turbocam/README.md) | El móvil (o varios) como webcam del PC, sin instalar nada en el móvil: escaneas un QR y sale como cámara en Discord, Meet, Zoom u OBS. Funciona por wifi o desde cualquier sitio, con modo negro para gastar poco, escenas (móvil sobre la pantalla), foto y congelar con atajo, y perfiles que se ponen solos según la app. |
| [**TurboMON**](turbomon/README.md) 🧪 | FPS, sensores y overlay para jugar que se pone y se quita con un clic, y apenas gasta. Apunta solo cada partida y dice qué te limita, revisa que el PC rinda lo que debe (XMP, hercios, cable en la gráfica…) y te dice en lenguaje normal **por qué** te va mal: qué programa o driver mete los tirones, por qué se cierra el juego, quién te saca de la partida o qué te sube el ping. Compara partidas, deshace lo que cambie en Windows y trae un laboratorio que prueba a ciegas si un ajuste da FPS de verdad. |
| [**TurboSETUP**](installer/README.md) | El instalador: descarga las herramientas de este repo, las mantiene al día y cambia cómo se ven (colores, letra, tamaño…). |

🧪 = experimental: funciona, pero aún puede cambiar.

## Compilar

Cada carpeta tiene su `build.ps1`. Hace falta [Go](https://go.dev) y, para las apps con ventana, [Wails v2](https://wails.io).

Para comprobar que todo funciona sin que nada salga en la pantalla: `.\qa\qa.ps1` ([cómo va](qa/README.md) y [qué se exige](qa/ESTANDARES.md)).

La letra es [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), con licencia [OFL](licencias/hanken-grotesk-OFL.txt).

Las versiones se publican solas: al subir el número de versión de un programa y hacer push, GitHub Actions lo compila y lo sube a la Release. Más detalles en [TurboSETUP](installer/README.md#cómo-se-publica-una-versión).
