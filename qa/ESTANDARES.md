# Estándares de calidad

Lo que tiene que cumplir cualquier herramienta de este repo antes de publicarse. Cada
punto dice cómo se comprueba: **[auto]** lo mira el QA (`.\qa\qa.ps1`), **[mano]** hay que
mirarlo a ojo. Un fallo grave impide publicar.

## 1. Los datos del usuario son sagrados

El orden de prioridades es: no perder datos, no romper Windows y, después, todo lo demás.

| # | Regla | |
|---|---|---|
| D1 | Una versión nueva lee **todo** lo que guardaron las anteriores. `formatos.mjs` mira el historial entero: un campo que se guardó alguna vez no puede dejar de leerse. Además, en `qa/datos/` hay bóvedas y chats hechos con el código de las versiones publicadas, y las pruebas `TestPublishedFormats` los abren y comprueban que está todo. Esas muestras no se borran ni se rehacen nunca: al cambiar un formato se añade otra. | [auto] |
| D2 | Se guarda siempre con `guardado.go` (el mismo archivo en todas): se escribe a un temporal, se fuerza al disco y se cambia de golpe. Si se va la luz, queda entero lo de antes o lo de ahora, nunca medio archivo. | [auto] |
| D3 | Un archivo **dañado** se aparta (`….dañado-fecha`), no se borra ni se pisa, y se recupera la copia anterior (`.bak`) si vale. | [auto] |
| D4 | Un archivo que **ahora no se puede leer** (antivirus, OneDrive, otro proceso) no está vacío: no se guarda encima. | [auto] |
| D5 | Una línea o una ficha que no se entiende no hace perder las demás. | [auto] |
| D6 | Si algo no se ha podido guardar, se dice. Nunca «Guardado» si no lo está. | [auto] |
| D7 | Actualizar o desinstalar no borra los datos sin preguntar. | [auto] |
| D8 | Las carpetas, los identificadores de las extensiones y los formatos con nombre antiguo no se cambian. | [auto] |
| D9 | Borrar algo que no se puede recuperar pide confirmación y dice qué se va a borrar. | [mano] |

## 2. Todo lo que se ve funciona

| # | Regla | |
|---|---|---|
| F1 | Todo botón hace algo que se nota: cambia la pantalla, avisa o abre algo. | [auto] |
| F2 | Ningún error de JavaScript ni promesa sin atender, tampoco cuando lo que hay detrás falla. | [auto] |
| F2b | Pulsar algo nada más abrir, antes de que lleguen los datos, no da error: espera a que lleguen. | [auto] |
| F3 | Si una acción falla, se dice en español qué ha pasado. La ventana no se queda cargando para siempre. Si se vuelve a pulsar y vuelve a fallar, se vuelve a decir. | [auto] |
| F4 | Cada función que llama la interfaz existe en Go y recibe los datos que espera. | [auto] |
| F5 | Sin datos (recién instalado) y con muchísimos datos se ve bien. | [auto] |
| F6 | Las listas que Go manda a la ventana van vacías (`[]`), nunca `null`: con `null` la pantalla se queda en blanco. | [auto donde se usa el Go de verdad] |

## 3. Nada tapado, cortado ni fuera de sitio

Se mira en el tamaño mínimo de la ventana, en el normal y en grande.

| # | Regla | |
|---|---|---|
| V1 | Nada tapa a un botón: un clic en su centro le llega a él. | [auto] |
| V2 | Nada queda fuera de la ventana ni en una zona a la que no se puede llegar con la rueda. | [auto] |
| V3 | Los menús y avisos salen enteros aunque se abran junto a un borde. | [auto] |
| V4 | Los textos no se salen, no se montan unos sobre otros y, si se cortan con «…», el texto entero sale al pasar el ratón. | [auto] |
| V5 | No aparece `undefined`, `null`, `NaN` ni `[object Object]`. | [auto] |

## 4. Se puede usar cómodamente

| # | Regla | |
|---|---|---|
| U1 | Lo que se pulsa mide al menos 24 × 24 píxeles (o tiene ese hueco alrededor). | [auto] |
| U2 | Los botones que son solo un icono tienen nombre (`title` o `aria-label`). | [auto] |
| U3 | El texto se lee: contraste mínimo de 4,5 (3 en letra grande). | [auto] |
| U4 | Escape cierra lo que se haya abierto encima. | [auto] |
| U5 | Todo en español. | [mano] |

## 5. Seguras y ligeras

| # | Regla | |
|---|---|---|
| S1 | `go vet` y todas las pruebas pasan. | [auto] |
| S2 | Lo que escribe otra persona (nombres, mensajes, títulos de mods) nunca se ejecuta como HTML. | [auto] |
| S3 | Ningún secreto en claro en disco ni en los registros. | [auto en TurboVAULT y TurboGAMES] |
| S4 | El `.exe` arranca, enseña la ventana y al cerrarla no deja procesos. | [mano: sale en la pantalla] |

## 6. El QA no molesta

| # | Regla |
|---|---|
| Q1 | No abre ventanas en la pantalla, ni mueve el ratón, ni pulsa teclas, ni suena, ni toca el portapapeles. |
| Q2 | No lee ni escribe los datos reales: todo va a una carpeta temporal que se borra al acabar. |
| Q3 | No sale a Internet ni cambia Windows (registro, tareas, Steam, energía). Los servidores de prueba escuchan solo en 127.0.0.1: si no, sale el aviso del cortafuegos. |
| Q4 | Usa un tercio de los hilos, para no quitarle rendimiento a lo que se esté haciendo. No va con prioridad baja: Windows la arrincona en los núcleos pequeños y las pruebas se quedan paradas. Tampoco usa la tarjeta gráfica: ni se la quita a un juego o a un render, ni se queda esperándola. |
| Q5 | Lo que no ha podido mirar lo dice (`sin-mirar`): no lo da por bueno. Cada ventana empieza sin nada guardado, para que dos pasadas miren lo mismo. |
