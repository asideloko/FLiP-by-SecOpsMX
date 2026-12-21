# FLiP - Third-Party Notices

Copyright (c) 2026 SecOpsMx - G.C.M.

This document identifies third-party components declared by the project
and relevant to its distributed application. Each component remains
subject to its own license.

## 1. Distributed web component

| Component | Version | License | Use |
|---|---:|---|---|
| PDF.js (`pdfjs-dist`) | 6.5.438 | Apache-2.0 | PDF parsing and rendering; worker bundled by the web build |

The Apache License 2.0 text for PDF.js is provided in
`web/public/legal/PDFJS_LICENSE.txt` and is copied into the Android assets
by the web build.

## 2. Android runtime dependencies

Direct dependencies declared by the Android application include:

| Component | Version | License |
|---|---:|---|
| AndroidX WebKit | 1.12.1 | Apache-2.0 |
| AndroidX Activity KTX | 1.10.0 | Apache-2.0 |
| Kotlin Android plugin | 2.0.21 | Apache-2.0 |

The Android runtime dependency graph also contains transitive components.
Their complete notices and license texts must be verified against the
resolved Gradle dependency graph before distribution.

## 3. Build-time tools

Vite and its transitive npm dependencies are used to build the web
application. Their licenses must be checked against the resolved npm lockfile
when preparing source and build materials. They are not asserted here as
runtime components of the APK.

## 4. License obligations and audit status

Third-party components are not relicensed under FLiP's MIT License.
Applicable copyright notices, license terms and required attributions must
be preserved when redistributing them.

This inventory corrects the PDF.js version to the version declared in
`web/package-lock.json` and removes the former Three.js entry: the current
source and npm lockfile do not declare Three.js, and no corresponding
Three.js license file is present in this project archive.

This is an inventory, not a complete audit or legal certification. Before
publication, inspect the final APK, resolved Gradle/npm dependency graphs,
all redistributed notices, and the build output.
