# Construcción de FLiP

Esta guía describe cómo construir FLiP desde el código fuente.

## Requisitos

- JDK 17.
- Node.js y npm.
- Android SDK.
- Android SDK Platform 35.
- Android Build Tools 35.0.0.

Comprueba las herramientas disponibles:

    java -version
    node --version
    npm --version

## Construcción del APK Debug

Desde la raíz del repositorio:

    cd android
    ./gradlew assembleDebug

Gradle ejecuta automáticamente:

1. Instala las dependencias web mediante `npm ci`.
2. Construye la interfaz web mediante Vite.
3. Sincroniza `web/dist/` con los recursos Android.
4. Construye la aplicación Android.

El APK resultante se encuentra en:

    android/app/build/outputs/apk/debug/app-debug.apk

## Construcción web independiente

Desde la raíz del repositorio:

    cd web
    npm ci
    npm run build

Los archivos generados se encuentran en `web/dist/`.

## Construcción Release local

Desde la raíz del repositorio:

    cd android
    ./gradlew assembleRelease

Sin las variables de firma configuradas, Gradle genera un APK sin firmar. Este archivo no debe distribuirse como versión oficial.

Para firmar localmente se deben proporcionar las siguientes variables de entorno:

- `FLIP_KEYSTORE_PATH`
- `FLIP_KEYSTORE_PASSWORD`
- `FLIP_KEY_ALIAS`
- `FLIP_KEY_PASSWORD`

La keystore y sus contraseñas deben mantenerse fuera del repositorio.

## Publicación oficial

Las versiones oficiales se construyen mediante GitHub Actions al publicar un tag `v*`.

El flujo de publicación requiere estos GitHub Actions Secrets:

- `FLIP_KEYSTORE_BASE64`
- `FLIP_KEYSTORE_PASSWORD`
- `FLIP_KEY_ALIAS`
- `FLIP_KEY_PASSWORD`

La acción comprueba la firma del APK antes de adjuntarlo al GitHub Release.

La keystore privada nunca debe incorporarse al repositorio.

## Construcción desde Termux

También es posible desarrollar y construir FLiP desde Termux, siempre que JDK, Node.js, Android SDK y las herramientas necesarias estén correctamente configurados.

La configuración concreta del SDK depende del entorno Android utilizado.

## Archivos generados

Los siguientes directorios se generan durante el desarrollo y la construcción:

- `web/node_modules/`
- `web/dist/`
- `android/.gradle/`
- `android/.kotlin/`
- `android/app/build/`

No es necesario incluirlos en el repositorio.

Los documentos legales originales de los recursos web se mantienen en `web/public/legal/`. La tarea Gradle de sincronización integra los recursos generados en los recursos Android.
