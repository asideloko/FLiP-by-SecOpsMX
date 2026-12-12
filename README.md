# FLiP

**Lector de archivos PDF para Android con una experiencia visual interactiva y animada.**

Copyright (c) 2026 SecOpsMx - G.C.M.

FLiP es una aplicación Android sencilla cuyo propósito es ofrecer una experiencia visual interactiva de lectura de archivos PDF mediante un efecto animado de pasar páginas.

## Características

- Apertura de archivos PDF mediante el selector de documentos de Android.
- Visualización de páginas PDF.
- Navegación entre páginas.
- Efecto animado de pasar páginas.
- Controles de ampliación y reducción.
- Zoom de 1× a 4×.
- Gestos táctiles para ampliar, desplazar y navegar.
- Interfaz integrada en una aplicación Android.

FLiP está enfocada exclusivamente en la lectura visual de documentos PDF. No es un editor ni un gestor avanzado de documentos.

## Requisitos

- Android 6.0 (API 23) o posterior.
- Android WebView disponible en el dispositivo.

## Construcción

El proyecto combina Android/Kotlin, WebView, JavaScript, PDF.js, Vite y Gradle.

Para construir la aplicación desde la raíz del repositorio:

    cd android
    ./gradlew assembleDebug

La construcción ejecuta las tareas de instalación de dependencias web, generación de la interfaz mediante Vite e integración de los recursos en Android.

El APK de depuración se genera en:

    android/app/build/outputs/apk/debug/app-debug.apk

Consulta [docs/BUILD.md](docs/BUILD.md) para conocer el procedimiento completo.

El desarrollo y la construcción también pueden realizarse desde Termux con las herramientas y el SDK de Android correctamente configurados.

## Uso

1. Instala FLiP en un dispositivo Android compatible.
2. Abre la aplicación.
3. Selecciona la opción para abrir un PDF.
4. Elige un documento mediante el selector de Android.
5. Navega por sus páginas y utiliza los controles y gestos disponibles.

## Arquitectura

- **Android/Kotlin:** aplicación nativa e integración con Android.
- **Android WebView:** presentación de la interfaz.
- **JavaScript y CSS:** interfaz y comportamiento del lector.
- **PDF.js:** interpretación y renderizado de documentos PDF.
- **Vite:** construcción de los recursos web.
- **Gradle:** construcción de la aplicación Android.

## Privacidad

El usuario selecciona los documentos mediante el selector de Android. El procesamiento del PDF se realiza en el dispositivo mediante el visor integrado.

Consulta [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md) para conocer el alcance de la política de privacidad.

## Licencias y atribución

- Código original: MIT. Consulta [LICENSE](LICENSE).
- Documentación: Creative Commons Attribution 4.0 International. Consulta [docs/LICENSE](docs/LICENSE).
- Componentes de terceros: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Identidad y marca: [BRAND.md](BRAND.md).

La licencia del código no concede derechos de uso sobre el nombre, logotipo, icono ni identidad visual de FLiP.

## Identidad del proyecto

- Nombre: FLiP.
- Identificador Android: `com.secopsmx.flip`.
- Versión: `0.1.0`.
- Titular: SecOpsMx - G.C.M.

## Estado

Versión inicial en desarrollo.
