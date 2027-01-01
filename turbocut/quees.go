package main

import (
	"errors"
	"strings"
)

// «¿Qué es esto?»: las carpetas de Windows y de los programas más corrientes, explicadas. Solo
// están las que son lo mismo en cualquier PC: se reconocen por su sitio exacto, no por parecerse.

type Known struct {
	Title string `json:"title"`
	What  string `json:"what"`            // qué es
	Del   string `json:"del"`             // "no", "ojo" o "si": si se puede borrar
	How   string `json:"how,omitempty"`   // cómo hacerlo bien, o qué hacer en su lugar
	Clean string `json:"clean,omitempty"` // grupo de Limpieza que la vacía bien
	Tab   string `json:"tab,omitempty"`   // o la pestaña donde se hace
	Bin   bool   `json:"bin,omitempty"`   // o vaciar la papelera
}

type knownPlace struct {
	key   string
	paths []string // rutas en minúsculas; «*» vale por un nivel
	ends  []string // o cómo termina la ruta, esté donde esté
	file  bool
	info  Known
}

func knownPlaces() []knownPlace {
	local, roaming, home := env("LOCALAPPDATA"), env("APPDATA"), env("USERPROFILE")
	win, pdata, pf, pf86 := env("SystemRoot"), env("ProgramData"), env("ProgramFiles"), env("ProgramFiles(x86)")
	if win == "" {
		win = `c:\windows`
	}
	sys := strings.TrimRight(volumePrefix(), `\`) // «c:»
	users := parentOf(home)
	docs := home + `\documents`
	if d := knownFolder("docs"); d != "" {
		docs = strings.ToLower(d)
	}
	const uninstall = "Quita los programas que no uses desde la pestaña «Programas»: así no quedan restos ni se rompe nada."
	return []knownPlace{
		{key: "windows", paths: []string{win}, info: Known{Title: "Windows", Del: "no",
			What: "Es Windows. Sin esta carpeta el ordenador no arranca.", How: "Lo que sí se puede limpiar de dentro sale en «Limpieza»."}},
		{key: "system32", paths: []string{win + `\system32`, win + `\syswow64`}, info: Known{Title: "Las piezas de Windows", Del: "no",
			What: "Los programas y las piezas que usa Windows para todo."}},
		{key: "winsxs", paths: []string{win + `\winsxs`}, info: Known{Title: "Piezas de Windows de repuesto", Del: "no",
			What: "Las versiones de cada pieza de Windows, para poder actualizarlo y repararlo. Parece enorme, pero casi todo son otros nombres de archivos que ya están en System32.",
			How:  "Windows quita lo que sobra él solo."}},
		{key: "installer", paths: []string{win + `\installer`}, info: Known{Title: "Instaladores guardados", Del: "no",
			What: "Lo que Windows necesita para actualizar, reparar o quitar los programas que ya tienes.", How: "Si se borra, esos programas ya no se pueden desinstalar bien. " + uninstall, Tab: "programas"}},
		{key: "softwaredistribution", paths: []string{win + `\softwaredistribution`}, info: Known{Title: "Descargas de Windows Update", Del: "ojo",
			What: "Las actualizaciones que se ha bajado Windows y el apunte de las que ya ha instalado.", How: "Las descargas ya instaladas se pueden borrar desde «Limpieza». El resto, mejor dejarlo.", Clean: "updates"}},
		{key: "wintemp", paths: []string{win + `\temp`, local + `\temp`, env("TEMP")}, info: Known{Title: "Archivos temporales", Del: "si",
			What: "Lo que dejan los programas mientras trabajan o se instalan.", How: "Hazlo desde «Limpieza»: deja lo de los dos últimos días y lo que esté en uso.", Clean: "temp"}},
		{key: "prefetch", paths: []string{win + `\prefetch`}, info: Known{Title: "Apuntes para arrancar antes", Del: "no",
			What: "Windows apunta aquí qué usa cada programa para abrirlo más deprisa. Ocupa muy poco.", How: "Si se borra, los programas tardan más en abrirse unos días."}},
		{key: "fonts", paths: []string{win + `\fonts`}, info: Known{Title: "Tipos de letra", Del: "no",
			What: "Las letras que usan Windows y tus programas.", How: "Para quitar alguna: Configuración de Windows → Personalización → Fuentes."}},
		{key: "driverstore", paths: []string{win + `\system32\driverstore`, win + `\system32\driverstore\filerepository`}, info: Known{Title: "Controladores", Del: "no",
			What: "Copias de los controladores (los programas que hacen funcionar la gráfica, la impresora, el sonido…).", How: "Las versiones viejas las quita el Liberador de espacio de Windows, en «Limpiar archivos del sistema»."}},
		{key: "dumps", paths: []string{win + `\minidump`, win + `\livekernelreports`, local + `\crashdumps`, pdata + `\microsoft\windows\wer`, local + `\microsoft\windows\wer`}, info: Known{Title: "Informes de errores", Del: "si",
			What: "Lo que guarda Windows cuando algo se cuelga. Solo le sirve a quien vaya a investigar el fallo.", Clean: "volcados"}},
		{key: "memorydmp", file: true, paths: []string{win + `\memory.dmp`}, info: Known{Title: "Informe de un pantallazo azul", Del: "si",
			What: "Una foto de la memoria en el momento en que Windows se cayó. Solo le sirve a quien vaya a investigar el fallo.", How: "Si nadie lo va a mirar, se puede borrar sin más."}},
		{key: "hiberfil", file: true, paths: []string{`*\hiberfil.sys`}, info: Known{Title: "Archivo de hibernación", Del: "no",
			What: "Aquí se guarda la memoria al hibernar y con el inicio rápido de Windows.", How: "No se puede borrar a mano. Si no hibernas nunca, abre una terminal como administrador y escribe: powercfg /h off"}},
		{key: "pagefile", file: true, paths: []string{`*\pagefile.sys`, `*\swapfile.sys`}, info: Known{Title: "Memoria de reserva", Del: "no",
			What: "Windows lo usa cuando la memoria del ordenador se queda corta. Su tamaño lo decide él solo.", How: "No se puede borrar a mano, y sin él los juegos y los programas grandes pueden cerrarse solos."}},
		{key: "programfiles", paths: []string{pf, pf86}, info: Known{Title: "Programas instalados", Del: "no",
			What: "Cada carpeta de aquí es un programa.", How: uninstall, Tab: "programas"}},
		{key: "commonfiles", paths: []string{pf + `\common files`, pf86 + `\common files`}, info: Known{Title: "Piezas que comparten los programas", Del: "no",
			What: "Las usan varios programas a la vez."}},
		{key: "windowsapps", paths: []string{pf + `\windowsapps`, `*\windowsapps`}, info: Known{Title: "Aplicaciones de la tienda de Microsoft", Del: "no",
			What: "Los programas y juegos que se instalan desde la tienda de Microsoft.", How: "Se quitan desde Configuración de Windows → Aplicaciones."}},
		{key: "xboxgames", paths: []string{`*\xboxgames`}, info: Known{Title: "Juegos de Xbox y Game Pass", Del: "ojo",
			What: "Los juegos instalados con la aplicación de Xbox.", How: "Desinstálalos desde la aplicación de Xbox: borrados a mano, los sigue dando por instalados."}},
		{key: "programdata", paths: []string{pdata}, info: Known{Title: "Datos de los programas", Del: "no",
			What: "Lo que guardan los programas para todos los usuarios del ordenador: licencias, configuración, bases de datos…"}},
		{key: "packagecache", paths: []string{pdata + `\package cache`}, info: Known{Title: "Instaladores guardados", Del: "no",
			What: "Los instaladores de programas como Visual Studio o los paquetes de Visual C++.", How: "Si se borra, esos programas ya no se pueden reparar ni desinstalar bien."}},
		{key: "users", paths: []string{users}, info: Known{Title: "Las carpetas de cada usuario", Del: "no",
			What: "Los documentos, las fotos, el escritorio y la configuración de todos los que usan este ordenador."}},
		{key: "home", paths: []string{home}, info: Known{Title: "Tu carpeta", Del: "no",
			What: "Todo lo tuyo: documentos, fotos, escritorio, descargas y la configuración de tus programas."}},
		{key: "recycle", paths: []string{`*\$recycle.bin`}, info: Known{Title: "La papelera", Del: "si",
			What: "Lo que has tirado y todavía no se ha borrado del todo.", How: "Vacíala: borrar la carpeta a mano no es lo mismo.", Bin: true}},
		{key: "sysvolume", paths: []string{`*\system volume information`}, info: Known{Title: "Puntos de restauración", Del: "no",
			What: "Copias que hace Windows para poder volver atrás si algo sale mal, y sus índices de búsqueda.", How: "Lo que ocupan se cambia en Windows: busca «Crear un punto de restauración» y pulsa «Configurar»."}},
		{key: "recovery", paths: []string{sys + `\recovery`, sys + `\$winreagent`}, info: Known{Title: "Recuperación de Windows", Del: "no",
			What: "Lo que usa Windows para repararse si no arranca o si una actualización falla."}},
		{key: "windowsold", paths: []string{sys + `\windows.old`}, info: Known{Title: "Tu Windows de antes", Del: "ojo",
			What: "La instalación anterior, guardada al cambiar de versión para poder volver atrás. Dentro puede haber documentos de entonces.", How: "Windows la suele quitar solo a los diez días. Si todo va bien y no echas nada en falta, puedes adelantarte.", Clean: "windowsold"}},
		{key: "windowsbt", paths: []string{sys + `\$windows.~bt`, sys + `\$windows.~ws`}, info: Known{Title: "Preparativos de una versión nueva de Windows", Del: "ojo",
			What: "Lo que se baja Windows para pasar a otra versión.", How: "Quítala con el Liberador de espacio de Windows, en «Limpiar archivos del sistema»."}},
		{key: "perflogs", paths: []string{sys + `\perflogs`}, info: Known{Title: "Registros de rendimiento", Del: "no",
			What: "La crea Windows y casi siempre está vacía. No molesta."}},
		{key: "msocache", paths: []string{`*\msocache`}, info: Known{Title: "Instaladores de Office", Del: "no",
			What: "Los guardan las versiones antiguas de Office para repararse.", How: "Si se borra, Office puede pedir el disco al repararlo o al actualizarlo."}},
		{key: "gpudrivers", paths: []string{sys + `\nvidia`, sys + `\amd`}, info: Known{Title: "Instaladores de la tarjeta gráfica", Del: "si",
			What: "Lo que descomprime el instalador del controlador de la gráfica antes de instalarlo.", How: "Con el controlador ya instalado no hace falta."}},

		{key: "appdata", paths: []string{home + `\appdata`}, info: Known{Title: "Lo que guardan tus programas", Del: "no",
			What: "La configuración y los datos de todos tus programas: cuentas, partidas, perfiles del navegador…", How: "Entra a ver cuál ocupa más. Lo que sobra sin riesgo ya sale en «Limpieza»."}},
		{key: "applocal", paths: []string{local, roaming, home + `\appdata\locallow`}, info: Known{Title: "Lo que guardan tus programas", Del: "no",
			What: "Cada carpeta es de un programa: su configuración, sus datos y, a veces, el programa entero."}},
		{key: "localprograms", paths: []string{local + `\programs`}, info: Known{Title: "Programas instalados solo para ti", Del: "no",
			What: "Cada carpeta de aquí es un programa.", How: uninstall, Tab: "programas"}},
		{key: "packages", paths: []string{local + `\packages`, local + `\packages\*`}, info: Known{Title: "Datos de aplicaciones de la tienda", Del: "no",
			What: "Lo que guarda cada aplicación de la tienda de Microsoft, y los Linux que se instalan desde ella.", How: "Para vaciar una: Configuración de Windows → Aplicaciones → la aplicación → Opciones avanzadas → Restablecer."}},
		{key: "inetcache", paths: []string{local + `\microsoft\windows\inetcache`}, info: Known{Title: "Copias de páginas de internet", Del: "si",
			What: "Las guardan Windows y algunos programas para no bajarlas dos veces.", Clean: "apps"}},
		{key: "shaders", paths: []string{local + `\d3dscache`, local + `\nvidia\dxcache`, local + `\nvidia\glcache`, local + `\amd\dxcache`, local + `\amd\dxccache`, local + `\amd\glcache`}, ends: []string{`steamapps\shadercache`}, info: Known{Title: "Gráficos ya preparados", Del: "si",
			What: "Lo que la tarjeta gráfica deja preparado para que los juegos no den tirones.", How: "Se vuelve a crear solo; la primera vez, los juegos pueden ir algo peor.", Clean: "shaders"}},
		{key: "browser", paths: []string{local + `\google\chrome\user data`, local + `\microsoft\edge\user data`, local + `\bravesoftware\brave-browser\user data`, roaming + `\mozilla\firefox\profiles`, local + `\vivaldi\user data`}, info: Known{Title: "Tu perfil del navegador", Del: "no",
			What: "Contraseñas, marcadores, historial, extensiones y pestañas.", How: "Las copias de páginas que lleva dentro sí se pueden borrar, desde «Limpieza».", Clean: "navegador"}},
		{key: "iphone", paths: []string{roaming + `\apple computer\mobilesync\backup`, home + `\apple\mobilesync\backup`, roaming + `\apple computer\mobilesync`, home + `\apple\mobilesync`}, info: Known{Title: "Copias de seguridad de tu iPhone o iPad", Del: "ojo",
			What: "Las copias enteras del móvil que se hacen desde el ordenador.", How: "Bórralas desde iTunes o Dispositivos Apple, y solo si tienes otra."}},
		{key: "savedgames", paths: []string{home + `\saved games`, docs + `\my games`}, info: Known{Title: "Partidas guardadas", Del: "no",
			What: "Las partidas y los ajustes de muchos juegos. Suele ocupar poco y no se puede recuperar."}},
		{key: "onedrive", paths: []string{env("OneDrive"), home + `\onedrive`}, info: Known{Title: "Tu OneDrive", Del: "ojo",
			What: "Archivos que también están en la nube.", How: "Si los borras aquí se borran también en la nube. Para que no ocupen: botón derecho sobre ellos en el Explorador → «Liberar espacio»."}},

		{key: "steamapps", ends: []string{`\steamapps`, `steamapps\common`}, info: Known{Title: "Juegos de Steam", Del: "ojo",
			What: "Los juegos que tienes instalados con Steam.", How: "Desinstálalos desde la pestaña «Programas» o desde Steam: borrados a mano, Steam los sigue dando por instalados.", Tab: "programas"}},
		{key: "workshop", ends: []string{`steamapps\workshop`}, info: Known{Title: "Mods de Steam", Del: "ojo",
			What: "Los mods de la Workshop a los que estás suscrito.", How: "Quita la suscripción en Steam: si solo borras la carpeta, los vuelve a bajar."}},
		{key: "nodemodules", ends: []string{`\node_modules`}, info: Known{Title: "Piezas de un proyecto de programación", Del: "ojo",
			What: "Código de otros que usa un proyecto de JavaScript.", How: "Si el proyecto es tuyo, se recuperan con «npm install». Si están dentro de un programa instalado, déjalas: son parte de él."}},
		{key: "git", ends: []string{`\.git`}, info: Known{Title: "El historial de un proyecto", Del: "no",
			What: "Todas las versiones guardadas de un proyecto de programación (Git).", How: "Si se borra, solo queda la versión de ahora."}},
		{key: "vscode", paths: []string{home + `\.vscode`, home + `\.vscode\extensions`}, info: Known{Title: "Extensiones de VS Code", Del: "no",
			What: "Lo que le has añadido a Visual Studio Code.", How: "Se quitan desde el propio programa, en «Extensiones»."}},
		{key: "npm", paths: []string{local + `\npm-cache`, local + `\pip`, local + `\pip\cache`, local + `\go-build`, local + `\yarn\cache`}, info: Known{Title: "Descargas de programación", Del: "si",
			What: "Paquetes que ya se han bajado npm, pip, Go o Yarn, por si vuelven a hacer falta.", How: "Se vuelven a bajar solos.", Clean: "dev"}},
		{key: "nuget", paths: []string{home + `\.nuget`, home + `\.nuget\packages`}, info: Known{Title: "Paquetes de .NET", Del: "si",
			What: "Los paquetes que usan tus proyectos de .NET.", How: "Se vuelven a bajar al compilar."}},
		{key: "gradle", paths: []string{home + `\.gradle`, home + `\.gradle\caches`}, info: Known{Title: "Descargas de Gradle", Del: "ojo",
			What: "Lo que se baja Gradle para compilar proyectos de Android y Java, y sus ajustes.", How: "Las descargas se borran desde «Limpieza» y se vuelven a bajar solas. El resto, déjalo: ahí se suelen guardar las claves con las que firmas tus aplicaciones.", Clean: "dev"}},
		{key: "maven", paths: []string{home + `\.m2\repository`}, info: Known{Title: "Paquetes de Maven", Del: "ojo",
			What: "Las piezas que usan tus proyectos de Java.", How: "Casi todas se vuelven a bajar al compilar. Las que hayas instalado tú a mano, no."}},
		{key: "cargo", paths: []string{home + `\.cargo`}, info: Known{Title: "Rust: descargas y programas", Del: "ojo",
			What: "Los paquetes que se ha bajado Rust y los programas que hayas instalado con él.", How: "Las descargas se borran desde «Limpieza»; el resto, déjalo.", Clean: "dev"}},
		{key: "rustup", paths: []string{home + `\.rustup`}, info: Known{Title: "Rust", Del: "no",
			What: "El compilador de Rust, con cada versión que tengas instalada.", How: "Las versiones viejas se quitan con «rustup toolchain uninstall»."}},
		{key: "androidsdk", paths: []string{local + `\android\sdk`}, info: Known{Title: "Herramientas de Android", Del: "no",
			What: "Lo que necesita Android Studio para compilar y probar aplicaciones.", How: "Las versiones que no uses se quitan en Android Studio → SDK Manager."}},
		{key: "avd", paths: []string{home + `\.android\avd`}, info: Known{Title: "Móviles Android de mentira", Del: "ojo",
			What: "Los emuladores que has creado en Android Studio, con todo lo que tengan dentro.", How: "Bórralos en Android Studio → Device Manager."}},
		{key: "docker", paths: []string{local + `\docker`, local + `\docker\wsl`}, info: Known{Title: "Docker", Del: "no",
			What: "Las imágenes, los contenedores y los datos de Docker, todo en un archivo muy grande.", How: "Para hacer sitio, borra en Docker Desktop las imágenes y los contenedores que no uses."}},
		{key: "ollama", paths: []string{home + `\.ollama`, home + `\.ollama\models`}, info: Known{Title: "Modelos de IA de Ollama", Del: "ojo",
			What: "Los modelos que te has bajado con Ollama.", How: "Quita los que no uses con «ollama rm» y el nombre del modelo."}},
		{key: "huggingface", paths: []string{home + `\.cache\huggingface`}, info: Known{Title: "Modelos de IA descargados", Del: "ojo",
			What: "Los modelos y datos que han bajado los programas de IA desde Hugging Face.", How: "El programa que los use los volverá a bajar enteros, y puede pedirte otra vez tu clave de Hugging Face."}},
	}
}

func parentOf(p string) string {
	if i := strings.LastIndexByte(p, '\\'); i > 2 {
		return p[:i]
	}
	return ""
}

// knownFinder busca carpetas en la lista (se prepara una vez por carpeta que se enseña).
type knownFinder struct {
	exact map[string]string
	wild  [][2]string
	ends  [][2]string
}

func newKnownFinder() *knownFinder {
	k := &knownFinder{exact: map[string]string{}}
	for _, p := range knownPlaces() {
		kind := "d:"
		if p.file {
			kind = "f:"
		}
		for _, x := range p.paths {
			switch {
			case x == "" || strings.HasPrefix(x, `\`): // en este PC no existe esa variable
			case strings.Contains(x, "*"):
				k.wild = append(k.wild, [2]string{kind + x, p.key})
			case k.exact[kind+x] == "":
				k.exact[kind+x] = p.key
			}
		}
		for _, x := range p.ends {
			k.ends = append(k.ends, [2]string{x, p.key})
		}
	}
	return k
}

// of dice la clave de una ruta en minúsculas («» si no se sabe qué es).
func (k *knownFinder) of(path string, dir bool) string {
	full := "f:" + path
	if dir {
		full = "d:" + path
	}
	if key := k.exact[full]; key != "" {
		return key
	}
	if dir {
		for _, e := range k.ends {
			if strings.HasSuffix(path, e[0]) && (e[0][0] == '\\' || strings.HasSuffix(path, `\`+e[0])) {
				return e[1]
			}
		}
	}
	for _, w := range k.wild {
		if matchPath(full, w[0]) {
			return w[1]
		}
	}
	return ""
}

// WhatIs explica una carpeta conocida.
func (a *App) WhatIs(key string) (*Known, error) {
	for _, p := range knownPlaces() {
		if p.key == key {
			return &p.info, nil
		}
	}
	return nil, errors.New("No se sabe qué es")
}
