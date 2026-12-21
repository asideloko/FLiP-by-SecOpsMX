<div align="center">

<img src="assets/FLiP.png" alt="FLiP - Identidad visual" width="220">

# FLiP

### Lector interactivo de documentos PDF para Android

Por una lectura fluida 

[Descargar FLiP](https://github.com/asideloko/FLiP-by-SecOpsMX/releases/latest)
·
[Consultar el código fuente](https://github.com/asideloko/FLiP-by-SecOpsMX)
·
[Política de privacidad](docs/PRIVACY_POLICY.md)

</div>

---

## Acerca del proyecto

**FLiP** es una aplicación para Android desarrollada por **SecOpsMx - G.C.M.**, enfocada en ofrecer una forma visual, interactiva, local, sin límites para PDF.

Ofrece una sencilla, pero moderna experiencia de interactuar con archivos PDF desde tu almacenamiento, disfrutar un buen libro o un artículo de cualquier tipo. 

La aplicación integra una interfaz web dentro de un entorno Android nativo, combinando las capacidades de Android con herramientas para interpretar y mostrar documentos PDF.

FLiP tiene un propósito concreto: abrir, visualizar y recorrer documentos PDF, de manera interactiva integrando animaciones de lectura.

## Características

- Apertura de documentos PDF mediante el selector de archivos de Android.
- Visualización de documentos dentro de la aplicación.
- Navegación entre páginas.
- Transición animada de cambio de página con hoja curva tipo revista
  (curvatura, brillo y sombras), sin dependencias adicionales.
- Arrastre de la hoja con el dedo: se despega, sigue al dedo y se
  completa o se cancela al soltar.
- Libro abierto en horizontal (el reverso de la hoja muestra la página real)
  y una página en vertical.
- Controles de ampliación y reducción.
- Ampliación de 1× a 4×.
- Gestos táctiles para interactuar con el documento.

## Arquitectura y tecnologías

| Tecnología | Función |
|---|---|
| Kotlin | Desarrollo de la aplicación Android. |
| Android SDK | Integración con el sistema operativo. |
| Android WebView | Presentación de la interfaz de lectura. |
| JavaScript y CSS | Interfaz y comportamiento visual. |
| PDF.js | Interpretación y representación de documentos PDF. |
| Vite | Construcción de los recursos web. |
| Gradle | Automatización de la construcción Android. |

### Organización del proyecto

- `android/` — Aplicación Android y recursos nativos.
- `web/` — Interfaz de lectura y recursos web.
- `docs/` — Documentación del proyecto.
- `.github/workflows/` — Automatización de construcción y publicación.
- `BRAND.md` — Identidad y uso de marca.
- `THIRD_PARTY_NOTICES.md` — Avisos de componentes de terceros.

## Requisitos

### Para utilizar la aplicación

- Android 6.0 (API 23) o posterior.

### Para construir desde el código fuente

- JDK 17.
- Node.js y npm.
- Android SDK.
- Android SDK Platform 35.
- Android Build Tools 35.0.0.

## Instalación

Descarga la versión publicada desde:

[GitHub Releases](https://github.com/asideloko/FLiP-by-SecOpsMX/releases/latest)

Descarga el archivo APK correspondiente e instálalo en un dispositivo Android compatible.

## Construcción desde el código fuente

Clona el repositorio:

```bash
git clone https://github.com/asideloko/FLiP-by-SecOpsMX.git
cd FLiP-by-SecOpsMX
```

Construye la aplicación:

```bash
cd android
./gradlew assembleDebug
```

El APK de depuración se genera en:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Consulta la [guía de construcción](docs/BUILD.md) para conocer los procedimientos y requisitos adicionales.

## Privacidad

FLiP utiliza el selector de documentos de Android para que el usuario elija el archivo PDF que desea abrir.

La interpretación y representación de los documentos se realiza mediante PDF.js, integrado en la interfaz de lectura.

Consulta la [Política de privacidad](docs/PRIVACY_POLICY.md).

## Licencias y atribuciones

El proyecto distingue entre el código fuente, la documentación, los componentes de terceros y la identidad visual.

- **Código fuente:** MIT — `LICENSE`.
- **Documentación:** Creative Commons Attribution 4.0 International — `docs/LICENSE`.
- **Componentes de terceros:** `THIRD_PARTY_NOTICES.md`.
- **Identidad y marca:** `BRAND.md`.

Los componentes de terceros conservan sus respectivas licencias y condiciones de distribución.

La licencia del código fuente no concede derechos de uso sobre el nombre, logotipo ni identidad visual de FLiP.

## Preparación de distribución en F-Droid

Los textos de la ficha de tienda en español se encuentran en
`fastlane/metadata/android/es-ES/`. El borrador de metadatos y el registro
de tareas pendientes para F-Droid están en `fdroid/`.

**Estado:** versión fuente preparada como `1.3.5` para revisión y publicación.
La compilación específica de F-Droid aún requiere validación con `fdroidserver`;
consulta `fdroid/README.md` antes de presentar una solicitud.

## Información del proyecto

| Campo | Información |
|---|---|
| Nombre | FLiP |
| Identificador Android | `com.secopsmx.flip` |
| Versión de la aplicación | `1.3.5` |
| Publicación | `v1.3.5` |
| Plataforma | Android |
| Desarrollo | Kotlin y tecnologías web |
| Titular | SecOpsMx - G.C.M. |

## Estado del proyecto

La versión fuente preparada actualmente es `1.3.5`. Su publicación oficial requiere crear el tag y el GitHub Release correspondientes.

El repositorio mantiene el código fuente, la documentación y los procedimientos necesarios para continuar su desarrollo.

---

<div align="center">

**FLiP**

Desarrollado por **SecOpsMx - G.C.M.**

[Repositorio oficial](https://github.com/asideloko/FLiP-by-SecOpsMX)

</div>
