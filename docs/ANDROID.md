# StudioWav para Android

StudioWav 0.9 incorpora una aplicación Android instalable y sin conexión. Incluye el editor React del proyecto y el motor Web Audio con AudioWorklet dentro de Android System WebView, servido desde los recursos de la APK mediante WebViewAssetLoader. No necesita un servidor ni cuenta.

## Uso

Instala la APK desde la [versión publicada](https://github.com/Lumarri/StudioWav/releases/tag/v0.9.0). Requiere Android 8.0 (API 26) o posterior y Android System WebView actualizado. Elige la APK sin `debug` para uso normal. Android puede pedir autorización al instalador para instalar aplicaciones descargadas.

En teléfonos hay un editor completo por pantalla: Playlist, Secuenciador, Piano roll o Mezclador. Las pestañas cambian de editor. Los iconos de carpeta y ajustes abren los paneles laterales; vuelve a tocarlos para cerrarlos. Los pasos, notas y faders se editan mediante puntero táctil; las cuadrículas conservan desplazamiento donde no se está dibujando. Puedes girar el dispositivo sin perder el proyecto.

ARCHIVO permite abrir y guardar `.studiowav`, importar audio y MIDI y exportar WAV o MIDI. Android muestra su selector de documentos para elegir el destino. Solo se confirma un guardado después de que el proveedor de documentos termina de escribir; cancelar conserva el proyecto. El autoguardado utiliza un archivo privado escrito de forma atómica, independiente del límite de localStorage. Desinstalar la app elimina ese autoguardado: guarda un archivo para conservar tus canciones.

AÑADIR → Instrumento ofrece Piano, Kick, Triple, FM y Pluck con los mismos 40 presets originales del banco de StudioWav para Windows. Se portaron los algoritmos propios a un AudioWorklet; no se ejecutan DLL. Los estados JUCE de estos instrumentos pueden leerse y escribirse en proyectos `.studiowav`, incluyendo el preset y valores manuales. En Ajustes → Efectos VST3 puedes cambiar el preset y nivel del instrumento incluido. EQ, compresor, automatización, rutas, buses, muestras y herramientas de notas usan el motor compartido.

## Alcance de esta versión

| Función | Android |
| --- | --- |
| Secuenciador, piano roll, Playlist, mezclador | Incluidos, con disposición táctil |
| Cinco instrumentos / 40 presets StudioWav | DSP portado; no requiere los VST3 de Windows |
| Proyectos con instrumentos StudioWav de Windows | Se conservan estados y parámetros; el procesamiento de plataforma puede producir diferencias de audio |
| Plugins VST3 externos y DLL de FL Studio | No compatibles; desactívalos en el proyecto o ábrelo en Windows |
| Importación y exportación MIDI de archivos | Incluida |
| Grabación de micrófono y MIDI USB/Bluetooth en vivo | Pendiente; disponibles en la edición Windows |
| ASIO/WASAPI y elección de tamaño de búfer | Exclusivos de Windows; Android gestiona su dispositivo y latencia |
| Reproducción en segundo plano | Se detiene y autoguarda al salir o perder el foco de audio |
| Exportación WAV | Estéreo PCM16 / 44,1 kHz, con 1,5 segundos de cola; hasta 3 minutos por archivo para limitar memoria |

La frecuencia, estabilidad y latencia real dependen del dispositivo, de su salida de audio y de WebView. La prueba en emulador no sustituye una medición de latencia en un teléfono físico. Los formatos de audio importables dependen de los decodificadores que WebView exponga en ese dispositivo.

## Compilar

Requiere Node 24+, JDK 17+, Android SDK Platform 36 y Build Tools 36.0.0. Define `ANDROID_HOME` o `ANDROID_SDK_ROOT` y `JAVA_HOME`; también puedes usar `android/local.properties` con `sdk.dir`, que no se publica. Gradle Wrapper fija Gradle 9.1.0 y el plugin Android 9.0.1.

```sh
npm ci --ignore-scripts
npm test
npm run android:build
```

Genera `release/0.9.0/android/StudioWav-0.9.0-android-debug.apk` y su SHA-256, con paquete `dev.studiowav.android.debug`. El proceso compila la interfaz, sincroniza recursos y ejemplos y ejecuta Android Lint. No necesita compilar JUCE, los VST3 ni Electron.

Para distribuir, configura un almacén de firma privado y ejecuta:

```sh
# Estas variables se proporcionan desde el entorno, nunca se guardan en Git.
# STUDIOWAV_ANDROID_KEYSTORE: ruta absoluta al .jks
# STUDIOWAV_ANDROID_STORE_PASSWORD
# STUDIOWAV_ANDROID_KEY_ALIAS: studiowav (predeterminado)
# STUDIOWAV_ANDROID_KEY_PASSWORD
npm run android:release
```

Genera una APK firmada con paquete `dev.studiowav.android`. Conserva el almacén y sus contraseñas fuera del repositorio para poder firmar futuras actualizaciones. La compilación de distribución desactiva la depuración WebView. El manifiesto no solicita acceso a Internet ni permisos de almacenamiento global: importa documentos elegidos por el usuario y escribe en destinos concedidos por el selector Android.

## Comprobación

`npm test` verifica el formato de estado JUCE y renderiza los 40 programas: muestras finitas, señal audible, audio distinto y finalización de cada voz. `npm run test:e2e` incluye regresiones del editor de escritorio y una prueba de tamaño de teléfono, edición táctil, síntesis y persistencia. Android Lint revisa manifiesto y llamadas de plataforma. El informe de la versión publicada describe por separado las comprobaciones realizadas con la APK y el emulador.

Referencias de plataforma: [contenido local seguro en WebView](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content), [compatibilidad de AGP 9.0.1](https://developer.android.com/build/releases/agp-9-0-0-release-notes), [foco de audio](https://developer.android.com/reference/android/media/AudioFocusRequest).
