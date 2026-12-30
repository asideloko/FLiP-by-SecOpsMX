# FLiP — Estado de hardening y controles de distribución

Este documento registra controles observables en el código y en los workflows. No representa una certificación SOC 2, ISO/IEC 27001 ni una prueba de penetración.

## Controles presentes en el código fuente

- WebView: allowlist de origen HTTPS local y ruta `/assets/`; bloqueo de solicitudes fuera del origen permitido y de recursos locales inexistentes.
- WebView: acceso a archivos y contenido desactivado; acceso universal/file URL desactivado; DOM Storage habilitado para preferencias locales de interfaz; Safe Browsing habilitado cuando la versión instalada de WebView lo soporta.
- WebView: JavaScript se conserva porque es requisito funcional de la interfaz/PDF.js. Para guardar copias anotadas se utiliza `WebMessageListener` de AndroidX WebKit, limitado al origen HTTPS local y al frame principal; no se expone `addJavascriptInterface` ni un puente global a orígenes externos.
- Privacidad: no se registra URI seleccionada ni se transfieren mensajes de consola WebView a logcat.
- PDF.js: lectura local por rangos; se valida que el archivo no esté vacío y que el encabezado `%PDF-` aparezca dentro de los primeros 1024 bytes; se configura `isEvalSupported: false`, `enableXfa: false`, `stopAtErrors: true`, `disableStream: true` y `disableAutoFetch: true`.
- No se impone un límite rígido de tamaño ni de número de páginas. La aplicación debe conservar compatibilidad con documentos extensos; el consumo de recursos se controla mediante renderizado y caché acotados, sin presentar esos controles como una garantía contra todo PDF malicioso.
- CSP: política restrictiva para scripts, workers, fuentes, imágenes, conexiones y objetos; Vite no inyecta el polyfill inline de modulepreload.
- Release: R8/minificación y shrinking habilitados para release.
- CI/CD: permisos mínimos en workflows, acciones de terceros fijadas a SHA completo donde se usan, credenciales de checkout no persistidas, auditoría npm, SBOM CycloneDX de dependencias web en el workflow de release, verificación de firma APK y SHA-256.
- Dependencias: Dependabot semanal para npm, Gradle y GitHub Actions.
- Vite: versión declarada en `web/package.json` y lockfile; servidor de desarrollo y preview escucha solo en `127.0.0.1`.
- CI: workflow de seguridad ejecuta auditoría npm, prueba de coherencia de metadatos, pruebas Node y compilación web; también compila Android Debug y genera el grafo de dependencias Android resueltas.

## Controles añadidos en esta revisión

- La herramienta de resaltado registra trazos como anotaciones `Ink` de PDF.js, conserva la rotación de página y genera una copia independiente mediante `PDFDocumentProxy.saveDocument()`; el PDF fuente seleccionado no se sobrescribe. En Android, la copia se escribe por bloques mediante el selector SAF y un `WebMessageListener` restringido al origen local.
- El guardado Android rechaza sesiones simultáneas mientras el selector SAF está abierto. Si la sesión expira o se cancela antes de elegir destino, una respuesta tardía del selector no se asocia a otra sesión y se intenta eliminar el documento vacío que pudiera haberse creado.

- `scripts/check-release-metadata.mjs` comprueba que `versionName` y `versionCode` de Gradle coincidan con `web/package.json`, `web/package-lock.json`, la versión mostrada en la interfaz y los metadatos actuales de F-Droid.
- La comprobación anterior se ejecuta en CI y cuenta con una prueba Node automatizada.
- La auditoría npm falla a partir de vulnerabilidades de severidad moderada (`npm audit --audit-level=moderate`).
- El workflow de seguridad resuelve y publica en los logs el grafo de dependencias `debugRuntimeClasspath` de Android. Esto aporta trazabilidad, pero no equivale a un escáner SCA de Gradle.
- Se sincronizaron los metadatos de versión existentes con Android `1.3.7` / `versionCode 9`. No se incrementó la versión de lanzamiento.

## Verificaciones antes de publicar

1. `cd web && npm ci && npm audit --audit-level=moderate && npm test && npm run check:release && npm run build`.
2. `cd android && ./gradlew --no-daemon clean assembleDebug`.
3. `cd android && ./gradlew --no-daemon clean assembleRelease` con un keystore de pruebas controlado.
4. Verificar firma con `apksigner verify --verbose` y comparar el certificado esperado, no solo la validez criptográfica de la firma.
5. Probar en Android API 23 y versiones actuales: carga de documentos grandes y complejos, PDFs corruptos/cifrados, cancelación de selección, rotación, ciclo de vida, memoria, navegación externa y bloqueo de recursos no permitidos.
6. Confirmar que R8 no rompe lectura ni animaciones en dispositivos objetivo.
7. Revisar CSP y recursos web dentro del APK final.
8. Revisar el SBOM web y completar un inventario/SCA de Gradle, Android SDK, toolchain y GitHub Actions antes de afirmar cobertura integral.
9. Configurar protección de ramas, tags y reglas de publicación en GitHub. Estos ajustes remotos no se pueden establecer desde los archivos del repositorio.

## Riesgos y límites pendientes

- La validación de encabezado no demuestra que un PDF sea benigno; PDF.js y Android System WebView siguen formando parte de la superficie de ataque.
- No hay límite rígido de tamaño/páginas; la compatibilidad con documentos grandes debe comprobarse en dispositivos de distintas capacidades.
- Safe Browsing depende de la compatibilidad del proveedor Android System WebView.
- R8/minificación requiere validación funcional en dispositivos.
- `npm audit` no sustituye SCA completa de Gradle/Android ni SAST.
- El SBOM actual cubre dependencias npm; no cubre por sí solo dependencias Gradle, SDK Android, toolchain ni acciones de GitHub.
- No se modifican secretos, branch protection, reglas de tags ni ajustes remotos del repositorio.
- No se ha realizado prueba dinámica, pentest ni certificación.

## Referencias de configuración

- Android WebView security: https://developer.android.com/privacy-and-security/risks/webview-unsafe-file-inclusion
- GitHub Actions secure use: https://docs.github.com/en/actions/reference/security/secure-use
- ISO/IEC 27001:2022: https://www.iso.org/standard/27001
- AICPA SOC 2: https://www.aicpa-cima.com/resources/download/get-description-criteria-for-your-organizations-soc-2-r-report


### Edición de trazos

El resaltador incluye un modo borrador independiente. El borrador selecciona el trazo más cercano dentro de un radio de tolerancia en pantalla, elimina ese trazo de la vista y retira su registro correspondiente de `annotationStorage`; no modifica el PDF original.
