# TurboSETUP

Instalador de las herramientas Turbo. Enseña la lista: arriba las tuyas, abajo las que puedes añadir, con un botón cada una. Lo demás (qué trae, cómo se usa, reinstalar, volver atrás, desinstalar) está en su menú **⋮**.

- **Descarga de GitHub**: el catálogo está en la Release [`apps`](https://github.com/warmasster/tools/releases/tag/apps) y cada programa sale de la Release de su versión. Antes de instalar comprueba el tamaño y el SHA-256 de cada archivo. Si se corta la conexión, sigue por donde iba.
- **Qué trae cada versión**, en la misma ficha, antes de actualizar.
- **Actualizar las mías** pone al día solo lo que tienes. Si alguna está abierta, pregunta: la cierra (como al pulsar su X, nunca a la fuerza) y la vuelve a abrir, o lo deja para cuando la cierres tú.
- **Instalar todas** las baja primero, instala las que van solas y deja para el final, juntas, las que te piden algo.
- **Avisa de versiones nuevas** sin abrirlo, si quieres: mira una vez al día, al encender el PC, y se cierra. Lo ofrece una vez y se cambia en Ajustes.
- **Volver a la versión anterior** si la nueva no te convence, con una copia de sus ajustes hecha antes (`%APPDATA%\Turbo\copias`).
- **Sin internet** lo dice, enseña lo último que se sabía y desde cuándo, y todo lo instalado se puede abrir y quitar.
- **Las extensiones** (TurboDL, TurboBLOCK, TurboVAULT): mira si están puestas en Chrome, Edge o Brave y, si falta, te lleva paso a paso y pone el tic cuando aparece. Solo mira: ponerla es cosa tuya. Si no lo puede saber, lo dice.
- **Mis Turbo** (en Ajustes): un archivo con las que tienes y sus ajustes, para otro PC. Los chats de TurboSEND y las bóvedas (siempre cifradas) solo van si los marcas. Al traerlo, los chats se añaden a los que haya; los ajustes solo se cambian si lo marcas, con una copia de los de antes, y una bóveda no se cambia nunca. Las claves y las carpetas de copias de cada PC no viajan ni se pierden.
- **Al desinstalar** pregunta si quieres borrar también sus ajustes, con lo que ocupan. Viene sin marcar y van a la papelera.
- **Sin permisos de administrador**: instala en `%LOCALAPPDATA%\Programs\Turbo\<Herramienta>`, con acceso en el menú Inicio y, si quieres, en el escritorio. También sale en Configuración → Aplicaciones.
- **Si falta el programa** de una herramienta (lo borraste a mano o se lo llevó un antivirus) sale **Reparar**, y si se quedó a medio instalar, **Terminar**. Al desinstalarla sin su programa, se vuelve a bajar un momento para que quite todo lo que dejó puesto; sin conexión, quita lo que deja en el registro.
- **Se actualiza a sí mismo** cuando sale una versión nueva de TurboSETUP.

Al instalar la primera herramienta deja una copia de sí mismo en la carpeta de instalación, con su acceso directo en el menú Inicio. Al quitar la última, borra la carpeta entera y deja de avisar.

## Aspecto

La pestaña **Aspecto** cambia cómo se ven todas las Turbo, o solo una:

- **12 estilos hechos** (oscuros, claros, con color y uno de alto contraste) y los tuyos, que se guardan con nombre.
- **Colores** (fondo, botones, letra), contraste, esquinas, líneas, relieve, sombras, tipo de letra (cualquiera de Windows), tamaño y animaciones. Con «Color a color» se cambia cada uno por separado.
- Una **muestra** en pequeño enseña el resultado al momento. Los colores que no eliges se calculan para que todo se lea; si algo cuesta de leer, avisa.
- **Compartir**: un código corto (`TAS1:…`) lleva el aspecto a otro PC o a otra persona.
- Deshacer, rehacer y **Como al principio**, que se ve siempre aunque hayas dejado la letra del color del fondo.

Se guarda solo en `%APPDATA%\Turbo\aspecto.json`. Cada herramienta lo lee al abrirse y al volver a su ventana (el tamaño, solo al abrirse). Las extensiones de Chrome se lo piden a su programa. Se quedan como estaban las páginas que ve otra gente o el móvil (el chat de TurboSEND, la cámara de TurboCAM y el QR de TurboMENU) y el overlay de TurboMON, que tiene sus propios colores.

## Cómo se publica una versión

1. Sube la versión del programa: `productVersion` en su `wails.json` (en TurboDL, `version` en `manifest.json`).
2. Haz push a `main`.

GitHub Actions ([`release.yml`](../.github/workflows/release.yml)) compila solo lo que ha cambiado de versión y le crea su propia Release (`turbocam-v1.0.6`, «TurboCAM 1.0.6») con su `.exe` y sus novedades, que salen de los commits: el cuerpo de los `TurboCAM: …` y las viñetas `- TurboCAM: …` de los que tocan varias herramientas (lo que solo toca pruebas no sale). Esa Release no se cambia nunca, y de ahí baja TurboSETUP 1.0.9 o posterior, así que mientras se publica nunca ve un archivo a medio subir. Después sube el `.exe` con su nombre de siempre a la Release `apps` (para el enlace de esta página y los TurboSETUP de antes) y, lo último, `manifest.json`, que es lo que lee TurboSETUP. En `manifest.json` van también las novedades de las últimas versiones (`novedades`) y la versión de antes de cada una (`anterior`, a la que se puede volver); los TurboSETUP que no conocen esos campos no los miran. Si encuentra Releases que no son de ningún programa, las borra. La lista de herramientas está en [`tools.json`](../tools.json): para añadir una nueva basta con añadirla ahí (`kind: "app"` si se abre con acceso directo, `"setup"` si su `.exe` es su propio instalador, y `"open": true` si además tiene ventana).

Para probar sin subir nada:

```powershell
..\.github\scripts\release.ps1 -OutDir dist        # compila todo en dist\ (y las notas de cada Release en dist\notas\)
python -m http.server 8799 --directory dist
$env:TURBOSETUP_BASE = "http://localhost:8799"; .\TurboSETUP.exe
```

## Compilar

Necesita [Go](https://go.dev) y [Wails v2](https://wails.io):

```powershell
.\build.ps1
```

| Archivo | Qué hace |
|---|---|
| `catalog.go` | Lee `manifest.json` de la Release, lo guarda y lo cruza con lo instalado |
| `descarga.go` | Bajar con reintentos, seguir por donde iba y comprobar la huella |
| `install.go` | Instalar, apuntar en Windows y desinstalar |
| `procesos.go` | Ver qué herramientas están abiertas, pedirles que se cierren y esperar |
| `datos.go`, `papelera.go` | Dónde guarda cada una sus ajustes, copiarlos y mandarlos a la papelera |
| `extensiones.go` | Mirar si la extensión está puesta en cada navegador |
| `avisos.go`, `globo.go` | El aviso de versiones nuevas al encender el PC |
| `novedades.go` | Qué trae cada versión |
| `maleta.go` | El archivo de «Mis Turbo» |
| `preferencias.go` | Lo elegido en TurboSETUP (`%APPDATA%\Turbo\instalador.json`) |
| `registro.go`, `winutil.go`, `errores.go` | Registro, accesos directos, avisos de Windows y errores en español |
| `app.go` | Lo que llama la ventana |
| `aspecto.go` | Lee el aspecto elegido (el mismo archivo en todas las herramientas) |
| `aspecto_ventana.go` | Se lo pone a la ventana (también el mismo en todas) |
| `aspecto_editor.go` | Lo guarda y busca las letras de Windows |
| `frontend/paleta.js` | Calcula todos los colores a partir de lo elegido |
| `frontend/` | Interfaz (HTML, CSS y JS sin dependencias). Abierta en un navegador enseña los datos de muestra de `mock.js` (`?primera`, `?sinred`). |
| `e2e_test.go` | Prueba completa contra un servidor local (`$env:TURBOSETUP_E2E`) |
