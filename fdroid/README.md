# Preparación de FLiP para F-Droid

Este directorio contiene los metadatos descriptivos preliminares de FLiP para
`fdroiddata/metadata/com.secopsmx.flip.yml`. La versión fuente configurada es
`1.4.0` (`versionCode` `10`).

## Recursos y compilación

El repositorio incorpora los recursos web compilados y revisados en
`android/app/src/main/assets/`. La opción Gradle
`-Pflip.useBundledWebAssets=true` evita ejecutar `npm`, `npm ci` o Vite durante
la compilación Android y falla explícitamente si falta `index.html`.

La compilación local de referencia es:

```sh
cd android
./gradlew --no-daemon -Pflip.useBundledWebAssets=true assembleRelease
```

El APK upstream de esta compilación queda sin firmar si no se configuran claves
locales. Esto es esperado para el flujo F-Droid: F-Droid realiza su propia firma.
Nunca se deben incluir claves privadas ni contraseñas en el repositorio.

## Validaciones pendientes antes de enviar la ficha

La preparación de fuentes y metadatos no equivale a una inclusión aprobada ni
a una compilación F-Droid validada. Antes de presentar un Merge Request: 

1. Confirmar que el tag `v1.4.0` y el commit completo publicados existen y
   corresponden exactamente a este árbol de fuentes.
2. Ejecutar `fdroid readmeta` y `fdroid lint` con una versión compatible de
   `fdroidserver`.
3. Probar `fdroid build com.secopsmx.flip --vercode 10` en un entorno de
   construcción F-Droid limpio y sin red durante las fases de build.
4. Revisar las políticas vigentes sobre recursos web generados e incluidos,
   y comprobar la trazabilidad de las fuentes y licencias de PDF.js/Vite.
5. Verificar el APK resultante y probarlo en Android.
6. Solo después de esas comprobaciones, añadir al YAML el bloque `Builds` con
   el SHA completo del commit publicado. No inventar ni usar un nombre de tag
   como sustituto del SHA.

## Identificadores

- Application ID: `com.secopsmx.flip`
- Versión: `1.4.0`
- Version code: `10` (siguiente entero respecto al `6` de la fuente base recibida;
  confirmar que no se haya publicado otro código superior en otro canal).
- Repositorio: `https://github.com/asideloko/FLiP-by-SecOpsMX`

## Importante

Este YAML es un archivo de trabajo del proyecto, no una ficha ya aceptada por
F-Droid. La ficha oficial debe presentarse en el repositorio `fdroiddata`.
