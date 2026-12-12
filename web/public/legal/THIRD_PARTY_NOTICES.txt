# FLiP - Third-Party Notices

Copyright (c) 2026 SecOpsMx - G.C.M.

This document identifies third-party components and resources
redistributed with FLiP. Each component remains subject to its
respective license.

## 1. Distributed web components

| Component | Version | License | Distribution |
|---|---:|---|---|
| PDF.js (pdfjs-dist) | 4.10.38 | Apache-2.0 | Bundled JavaScript |
| PDF.js worker | 4.10.38 | Apache-2.0 | Distributed worker file |

The complete Apache License 2.0 text applicable to PDF.js is
provided in PDFJS_LICENSE.txt.

## 2. Android runtime dependencies

Direct dependencies identified in the project include:

| Component | Version | License |
|---|---:|---|
| AndroidX WebKit | 1.12.1 | Apache-2.0 |
| AndroidX Activity KTX | 1.10.0 | Apache-2.0 |
| Kotlin | 2.0.21 | Apache-2.0 |

The Android runtime dependency tree also contains transitive
components. Their complete redistribution notices and license
texts require further verification.

## 3. Build-time tools

Vite, esbuild, Rollup and other npm development dependencies
are used to build the web application. They are not identified
here as components bundled into the Android APK.

Their licenses remain applicable to the corresponding packages
when those packages are obtained or redistributed separately.

## 4. Other PDF.js resources

The installed PDF.js package contains additional license files
for CMaps and standard fonts.

The current inspected web distribution and APK inventory do not
show those resources as separately distributed. Their notices
must be reassessed if those resources are added to a future build.

## 5. License obligations

Third-party components are not relicensed under FLiP's MIT License.

Their applicable copyright notices, license terms and required
attributions must be preserved when redistributing them.

## 6. Audit status

This inventory reflects the inspected distribution files.
It is not a complete audit of all transitive dependencies,
build-time materials or future releases.

Before publishing a release, verify the final APK contents,
all redistributed dependency notices and applicable license texts.

This document is not legal certification.
