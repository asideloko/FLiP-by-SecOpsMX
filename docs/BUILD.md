# Construcción de FLiP

Esta guía describe el procedimiento para construir FLiP desde el código fuente.

## Requisitos

- JDK 17.
- Node.js y npm.
- Android SDK correctamente configurado.
- Android SDK Platform 35.
- Herramientas de compilación Android compatibles con la configuración Gradle del proyecto.

Comprueba las herramientas disponibles:

    java -version
    node --version
    npm --version

## Construcción del APK Debug

Desde la raíz del repositorio:

    cd android
    ./gradlew assembleDebug

Gradle ejecuta automáticamente las tareas configuradas en el proyecto:

1. Instala las dependencias web mediante `npm ci`.
2. Construye la interfaz web mediante Vite.
3. Sincroniza el contenido de `web/dist/` con los recursos Android.
4. Construye la aplicación Android.

El APK resultante se encuentra en:

    android/app/build/outputs/apk/debug/app-debug.apk

## Construcción web independiente

Para generar únicamente los recursos web:

    cd web
    npm ci
    npm run build

Los archivos generados se encuentran en `web/dist/`.

## Construcción Release

Desde el directorio raíz:

    cd android
    ./gradlew assembleRelease

El APK generado por la configuración actual se encuentra en:

    android/app/build/outputs/apk/release/app-release-unsigned.apk

Este APK no está firmado y no debe considerarse listo para distribución pública.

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

Los documentos legales originales de los recursos web se mantienen en `web/public/legal/`. La tarea Gradle de sincronización integra los recursos generados en `android/app/src/main/assets/`.
