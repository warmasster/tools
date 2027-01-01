# QA de las herramientas

Comprueba todas las herramientas de una vez **sin tocar la pantalla, el ratón, el teclado,
el sonido, el portapapeles ni los datos de verdad**. Se puede seguir usando el PC: gasta
como mucho un tercio del procesador, más o menos.

Qué se exige está en [ESTANDARES.md](ESTANDARES.md).

## Usarlo

```powershell
.\qa\qa.ps1                      # todo
.\qa\qa.ps1 turbocut turbosend   # solo esas
.\qa\qa.ps1 -Rapido              # sin textos largos, sin datos ni «todo falla»
.\qa\qa.ps1 -SinGo               # solo ventanas, extensiones y páginas
.\qa\qa.ps1 -Abrir               # al acabar abre el informe en el navegador
```

Hacen falta Go, Node 22 o posterior y Chrome. El informe queda en `qa\informe\index.html`,
con una foto de cada fallo. Acaba con error si algo falla, así que vale para no publicar.

## Qué hace

| Parte | Qué mira |
|---|---|
| `estatico.mjs` | Que cada función que llama una ventana exista en Go con los mismos datos, que todo se guarde con `guardado.go`, que no cambien nombres de carpetas ni identificadores, y que ninguna prueba escuche fuera de 127.0.0.1. |
| `formatos.mjs` | Recorre el historial entero: todo lo que guardó alguna versión se tiene que seguir leyendo. |
| `datos/` | Bóvedas y chats hechos con el código de versiones publicadas (contraseña y contenido de muestra). Los abren las pruebas `TestPublishedFormats`. **No se borran ni se rehacen.** |
| `interfaz.mjs` | Abre cada ventana en un Chrome invisible y **pulsa todo** lo que encuentra, con clics de verdad, en tres tamaños y con datos normales, textos larguísimos, sin datos y con todo fallando. |
| `extensiones.mjs` | Lo mismo con las extensiones de TurboDL, TurboBLOCK y TurboVAULT, con un programa de mentira detrás. |
| `moviles.mjs` | Lo mismo con las páginas que se abren en el móvil o en otro PC: el chat de TurboSEND, la cámara de TurboCAM y el QR de TurboMENU. |
| `aspectos.mjs` | Pone cada estilo de TurboSETUP, y dos difíciles a propósito, en todas las ventanas y extensiones, y mide que cada texto se lea. |
| `botones/` | Una prueba por botón: lo pulsa y comprueba que hace lo que dice. También arrastra, suelta archivos y usa el teclado. |
| `autoprueba.mjs` | Una página con fallos puestos a propósito: si el QA deja de ver alguno, lo dice. |
| Pruebas de Go | `go vet` y `go test -short` de cada carpeta. |

Los fallos son **graves** (algo no funciona, está tapado o no se puede alcanzar), **medios**
(se corta, no se lee, falla callado, no se ha podido mirar) o **leves**. Solo los graves dan el QA por malo.

## Cómo está hecho

- `lib/navegador.mjs` abre Chrome sin ventana, mudo, sin red, sin tarjeta gráfica (`$env:QA_GPU = "1"`
  la usa) y con un perfil temporal.
- `lib/pagina.js` va dentro de cada página: mide, busca tapados y cortados y apunta errores.
- `lib/explorar.mjs` recorre las pantallas como lo haría alguien que lo pulsa todo.
- `lib/puente.mjs` y `puente/` ponen detrás de la ventana el Go de verdad (TurboSEND y
  TurboCUT) con una carpeta de datos temporal y sin las órdenes que tocarían Windows. Las
  demás usan los datos de muestra que ya lleva su interfaz.
- `herramientas.mjs` dice de cada una sus tamaños, qué estados abrir, qué no pulsar y qué
  excepciones tiene, con el porqué al lado. Las vistas que el programa recuerda (lista, cuadrícula…)
  se abren con `guardado`: si no, solo se mira la primera.

Para ver paso a paso qué pulsa: `$env:QA_VER = "1"` antes de `node qa\interfaz.mjs turbocut`.
Un solo grupo de botones: `node qa\botones\turbosetup-aspecto.mjs --solo=Deshacer`. Para mirar a fondo una ventana
con un estilo: `node qa\interfaz.mjs turbocut --rapido --aspecto=papel`.
Con `--nulos` cambia además cada lista por `null`, para buscar ventanas que no lo aguanten.

## Herramienta nueva

Añadirla en `herramientas.mjs` (y en `GO` dentro de `qa.mjs`), copiar en ella `guardado.go`,
`aspecto.go`, `aspecto_ventana.go`, `frontend/comun.js`, `frontend/aspecto.css`, `frontend/tinta.css`
(los colores y la letra de todas) y `frontend/hanken.woff2` de cualquiera de las otras, y ponerla en
`NOMBRES` de `installer/frontend/aspecto-editor.js`; y si guarda algo que no se pueda perder,
dejar una muestra en `datos/` con cada versión que cambie el formato.

## Lo que no hace

Las pruebas `TURBO…_REAL` y abrir los `.exe` de verdad se ven en la pantalla: quedan aparte
y se lanzan a mano.
