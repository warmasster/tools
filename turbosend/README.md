# TurboSEND

Envía y recibe archivos y carpetas de cualquier tamaño desde tu PC, en chats. Quien está al otro lado solo abre un enlace en el navegador: no instala nada.

- **Cada enlace es un chat**, para una persona o un grupo. Quien entra pone su nombre y podéis escribiros y mandaros archivos en los dos sentidos.
- **«Invitar» enseña también un código QR** de cada enlace: se apunta con el móvil y listo. Si el enlace temporal ha cambiado desde la última vez, el chat lo avisa arriba con «Copiar el nuevo».
- **Se puede quedar junto al reloj**: la primera vez que cierras la ventana te pregunta si seguir ahí o cerrarse del todo (se cambia en Ajustes). Cuando te mandan algo, avisa Windows, con «Descargar» y «Rechazar» en el propio aviso. En Ajustes está también «Abrir con Windows». Las dos cosas vienen apagadas. Si se actualiza mientras está ahí, la versión nueva entra cuando lo cierras del todo y lo vuelves a abrir (Ajustes lo dice): así no cambia el enlace con gente dentro.
- **Tres formas de llegar a tu PC**:
  - **⚡ Directo** (`http://TU-IP:47831/...`): abre el puerto en el router por UPnP y lo cierra al salir. Es lo más rápido, pero no funciona si tu operadora usa CG-NAT.
  - **☁️ Cloudflare** (`https://xxxx.trycloudflare.com/...`): va por HTTPS y funciona siempre, sin abrir puertos. La dirección cambia cada vez que abres la app, salvo que pongas un dominio propio.
  - **🏠 Red local**: para quien esté en tu misma red. Se puede quitar en Ajustes: sin red local, sin UPnP y sin directo forzado, TurboSEND solo escucha en tu PC y todo pasa por Cloudflare.
- **Tu IP no se enseña por defecto**: quien entra por Cloudflare ya no ve el botón para pasarse al enlace directo (que lleva tu IP pública) salvo que lo actives en Ajustes → Más opciones. Si actualizas desde una versión anterior, este ajuste vuelve a estar apagado una vez.
- **Lo que tú envías**:
  - Arrastra archivos o carpetas al chat abierto, o encima de cualquier chat de la lista (sobre «+», a uno nuevo); elígelos con el clip, o pega su ruta (clip → «Por su ruta»). Se mandan desde donde están, sin copiarlos, pesen lo que pesen. En el mensaje ves la ruta; los demás no.
  - **Ctrl+V** pega capturas y archivos copiados en el Explorador; se quedan encima del campo hasta que pulsas «Enviar». Las capturas se guardan en la carpeta de TurboSEND y se borran al retirar el envío. En la página del otro lado funciona igual.
  - Al pulsar «2 descargas» se ve **a quién se le ha enviado** ya, quién va a medias y quién falta. Es lo que ha salido de tu PC: si luego lo guardó bien, no se puede saber.
  - En Chrome/Edge va en **modo turbo**: varias conexiones a la vez y cada bloque verificado con CRC32. Si se corta, sigue solo en cuanto vuelve la conexión.
  - Va siempre **lo que haya en el disco en ese momento**: si cambias un archivo después de mandarlo, llega la versión nueva; si borras uno de una carpeta, llega el resto y se dice cuál falta.
  - Las carpetas se guardan con su estructura (en turbo) o se descargan como un ZIP generado al vuelo.
- **Lo que te envían**:
  - Aparece en el chat y tú pulsas **Descargar**. La autodescarga se activa en Ajustes (con límite de tamaño opcional) o en cada chat desde el menú ⋯.
  - La subida va en bloques de 16 MB con CRC32, con varias conexiones a la vez; si se corta la conexión, sigue sola al volver.
  - Se guarda en `Descargas\TurboSEND\<chat>\`, marcada como descargada de Internet. «Abrir» solo abre directamente fotos, vídeo, audio, documentos y comprimidos; lo demás (programas, scripts…) lo enseña en su carpeta.
  - Quien envía tiene que tener el chat abierto. Si recarga la página, se le pide volver a elegir los archivos y continúa donde se quedó.
  - Aceptar un envío de miles de archivos es inmediato: cada archivo se crea en el disco cuando llega su primer trozo.
- **Fotos y vídeos con miniatura**, en los dos lados: hasta cuatro por envío, y al pulsar se ven en grande. Las hace el PC (o el navegador) de quien envía, pesan unos pocos KB y solo se piden las que se ven; con el ahorro de datos del móvil puesto, ninguna. Se quitan en Ajustes. Los formatos que Windows no sabe abrir (HEIC o RAW sin su complemento) se quedan con su icono.
- **«Ver los 340 archivos»** abre la lista de un envío, con buscador, para bajar solo los que marques; buscando, «Marcar estos» marca los que salen.
- **Quién puede entrar** (menú ⋯, o pulsando las caras de arriba): quitar a alguien (se queda fuera al momento), cambiar el enlace, pedir una clave o ponerle al chat un día de cierre. La clave no viaja ni se guarda; por el enlace directo y el de red local, que van sin cifrar, no protege igual, y TurboSEND lo avisa.
- **Con el teclado**: Ctrl+N chat nuevo, Ctrl+F buscar (en los nombres, en todos los mensajes y en los archivos, con o sin tildes), flechas e Intro en la lista, Ctrl+Tab al siguiente sin leer.
- **Chats largos**: quien entra recibe los últimos 150 mensajes y puede pedir los anteriores con «Ver mensajes anteriores».
- **Si la app se cierra de golpe, el puerto del router no se queda abierto para siempre**: TurboSEND apunta el puerto que abrió y lo quita al volver a abrirse (o al desactivar UPnP).
- **Dominio propio (opcional)**: en Ajustes → Más opciones pones la dirección (`enviar.tudominio.com`) y el token del túnel. Dentro de la app están los pasos. Si falla, se usa el enlace temporal y se vuelve a probar solo cada pocos minutos.
- **Sin ventanas de terminal**: `cloudflared` se ejecuta oculto y se cierra con la app. Si no lo tienes, TurboSEND lo descarga de GitHub (el oficial; comprueba que quien lo firma sea Cloudflare, no solo que lleve un certificado suyo).

Velocidad medida por Cloudflare: unos 40–60 MB/s de bajada y unos 8–20 MB/s de subida. Para subidas grandes conviene el enlace directo ⚡.

## Instalar

Con [TurboSETUP](../installer/), o descargando `TurboSEND.exe` de la [Release](https://github.com/warmasster/tools/releases/tag/apps): es un único ejecutable y no necesita instalar nada.

La primera vez, el firewall de Windows pedirá permiso: pulsa *Permitir*, hace falta para el enlace directo.

Los chats y ajustes se guardan en `%APPDATA%\EnviadorV2` (nombre heredado de cuando la app se llamaba Enviador). Si activaste «Abrir con Windows», apágalo antes de borrar el programa.

## Compilar

Necesita [Go](https://go.dev) y [Wails v2](https://wails.io):

```powershell
.\build.ps1
```

| Archivo | Qué hace |
|---|---|
| `main.go`, `app.go` | Ventana (Wails), estado y acciones de la interfaz |
| `rooms.go` | Chats, mensajes, miembros y envíos entrantes (en `rooms/<id>.json`) |
| `hub.go` | Tiempo real por long-polling (Cloudflare retiene SSE), presencia y «escribiendo…» |
| `roomapi.go` | API pública del chat: unirse, mensajes, ofertas, subida de bloques |
| `upload.go` | Aceptar, recibir, verificar y guardar lo que te envían |
| `server.go` | Servidor público: páginas, descargas con Range, turbo y ZIP |
| `zipstream.go` | ZIP sin compresión al vuelo, con el tamaño exacto conocido de antemano (ZIP64) |
| `tunnel.go` | `cloudflared` (túnel temporal o con dominio propio) |
| `upnp.go`, `direct.go` | UPnP, detección de CG-NAT y enlace directo |
| `transfers.go`, `shares.go` | Seguimiento de envíos y velocidades |
| `tray.go`, `avisos.go`, `arranque.go` | Icono junto al reloj, avisos de Windows, «Abrir con Windows» y sitio de la ventana |
| `accesos.go`, `entregas.go` | Quién puede entrar (enlace, clave, día de cierre) y a quién le ha llegado cada cosa |
| `partes.go`, `minis.go`, `pegar.go`, `qr.go` | Listas de archivos y buscador, miniaturas, Ctrl+V y código QR |
| `frontend/` | Ventana de escritorio |
| `web/` | Página del chat en el navegador (turbo, subidas, CRC32) |
