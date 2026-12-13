# FLiP — Controles de hardening implementados

Este archivo registra cambios de hardening aplicados al código fuente. No representa una certificación SOC 2 ni ISO/IEC 27001.

## Cambios incluidos

- WebView: allowlist de origen HTTPS local y ruta `/assets/`; bloqueo de solicitudes fuera del origen permitido y de recursos locales inexistentes.
- WebView: acceso a archivos y contenido desactivado; acceso universal/file URL desactivado; DOM storage desactivado; Safe Browsing habilitado cuando la versión instalada de WebView lo soporta.
- WebView: JavaScript se conserva porque es requisito funcional de la interfaz/PDF.js; no se habilitan puentes JavaScript-nativo.
- Privacidad: se eliminó el registro de URI seleccionada y la transferencia de mensajes de consola WebView a logcat.
- PDF: límite inicial de 50 MiB, validación del encabezado `%PDF-` dentro de los primeros 1024 bytes, máximo de 3000 páginas y opciones PDF.js para deshabilitar evaluación de JavaScript y XFA.
- Errores: mensajes de error de lectura y carga de documentos legales saneados.
- CSP: política restrictiva para scripts, workers, fuentes, imágenes, conexiones y objetos; Vite no inyecta el polyfill inline de modulepreload.
- Release: R8/minificación y shrinking habilitados para release.
- CI/CD: permisos mínimos de workflow, acciones de terceros fijadas a SHA completo donde se usan, credenciales de checkout no persistidas, secretos limitados a pasos que los requieren, auditoría npm, SBOM CycloneDX web, verificación de firma y SHA-256 del APK.
- Dependencias: Dependabot semanal para npm, Gradle y GitHub Actions.
- Vite: versión mínima fijada en `^6.4.6`, que incorpora la corrección del aviso crítico GHSA-p4f5-76q4-ffq7; el servidor de desarrollo y preview escucha solo en `127.0.0.1`.
- CI: el workflow de seguridad ejecuta auditoría y build web, además de una compilación Android Debug que fuerza el empaquetado de los recursos web.
- CI/CD: las acciones del workflow de APK Debug quedan fijadas a commits SHA completos.

## Verificaciones obligatorias antes de publicar

1. Ejecutar `cd web && npm ci && npm audit --audit-level=high && npm run build`.
2. Ejecutar `cd android && ./gradlew --no-daemon clean assembleDebug`.
3. Ejecutar `cd android && ./gradlew --no-daemon clean assembleRelease` con un keystore de pruebas controlado.
4. Verificar firma con `apksigner verify --verbose`.
5. Probar en Android API 23 y en versiones Android actuales:
   - abrir PDFs pequeños, cercanos al límite y superiores al límite;
   - PDFs corruptos, cifrados, multipágina y con páginas de dimensiones extremas;
   - cancelar y volver a seleccionar archivos;
   - rotación, destrucción/recreación de Activity y memoria;
   - navegación externa y carga de recursos HTTP/HTTPS no permitidos;
   - renderizado de fuentes, imágenes, worker PDF.js y documentos legales.
6. Confirmar que R8 no rompe la ejecución y lectura en dispositivos objetivo.
7. Revisar la política CSP con la versión empaquetada final de Vite/PDF.js.
8. Confirmar que el workflow puede instalar Android SDK y que el runner soporta `npm sbom --sbom-format=cyclonedx`.
9. Configurar protección de rama/tags y revisión obligatoria desde los ajustes del repositorio GitHub; esto no puede establecerse desde el código.
10. Revisar y aprobar el tratamiento de riesgos residuales.

## Riesgos y límites pendientes

- El límite de 50 MiB y 3000 páginas es una barrera inicial; requiere pruebas en dispositivos de gama baja y puede necesitar ajustes.
- El encabezado PDF y MIME no demuestran que un PDF sea benigno; PDF.js y el sistema operativo siguen siendo parte de la superficie de ataque.
- La configuración de Safe Browsing depende de compatibilidad del proveedor Android System WebView.
- R8/minificación queda pendiente de validación funcional en dispositivos.
- El análisis `npm audit` no sustituye SCA completa de Gradle/Android ni análisis SAST.
- El SBOM generado cubre dependencias npm; no cubre por sí solo dependencias Gradle, SDK Android, toolchain ni acciones de GitHub.
- No se modifican permisos/settings remotos de GitHub, secretos, branch protection ni reglas de tags.
- No se ha realizado prueba dinámica, pentest, auditoría de controles ni certificación.

## Referencias de configuración

- Android WebView security: https://developer.android.com/privacy-and-security/risks/webview-unsafe-file-inclusion
- GitHub Actions secure use: https://docs.github.com/en/actions/reference/security/secure-use
- ISO/IEC 27001:2022: https://www.iso.org/standard/27001
- AICPA SOC 2: https://www.aicpa-cima.com/resources/download/get-description-criteria-for-your-organizations-soc-2-r-report
