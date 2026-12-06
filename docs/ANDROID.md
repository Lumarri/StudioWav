# StudioWav para Android

La aplicación conserva la interfaz y las herramientas de StudioWav, adaptadas a pantalla horizontal. La interfaz React se ejecuta en el WebView de Android y se comunica con el motor de audio C++ mediante un puente nativo. JUCE y Oboe conectan el motor con el dispositivo de audio.

Requiere Android 8.0 o posterior. La versión incluye compilaciones para arm64-v8a y x86_64, los cinco instrumentos originales Piano, Kick, Triple, FM y Pluck y sus 40 presets. El rack, piano roll, playlist, mezclador, editor de muestras, MIDI, automatización y proyectos comparten el código del escritorio.

Los instrumentos integrados usan el mismo estado que sus versiones de Windows. Los VST3 externos de Windows y los plugins de Image-Line no se ejecutan en Android. La latencia y la estabilidad dependen del teléfono y de la salida de audio.

Los proyectos y archivos se importan y exportan con el selector de Android. El autoguardado permanece en el almacenamiento privado de la aplicación; exporta tus proyectos antes de desinstalarla. El motor libera el dispositivo de audio cuando la aplicación pasa a segundo plano.

## Compilación

Se necesitan Node.js 24 o posterior, Python 3, JDK 17 o 21, Android SDK 36, Build Tools 36.0.0, NDK 28.2.13676358 y CMake 3.22.1. Configura `ANDROID_HOME` para apuntar al SDK y ejecuta:

```sh
npm ci
npm run android:build
```

El script prepara JUCE, compila la interfaz y el motor, ejecuta lint y copia la APK de depuración a `release/0.10.0/android/`. Para limitar las arquitecturas se puede configurar `STUDIOWAV_ANDROID_ABIS`, por ejemplo `arm64-v8a`.

Para una versión firmada, configura `STUDIOWAV_ANDROID_KEYSTORE`, `STUDIOWAV_ANDROID_STORE_PASSWORD`, `STUDIOWAV_ANDROID_KEY_ALIAS` y `STUDIOWAV_ANDROID_KEY_PASSWORD` y ejecuta `npm run android:release`. No incluyas la clave ni las contraseñas en el repositorio.

La versión exacta de JUCE está fijada mediante SHA-256 en `scripts/setup-juce.py`. Consulta las licencias en [avisos de terceros](../THIRD_PARTY_NOTICES.md).
