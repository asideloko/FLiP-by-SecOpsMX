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
| Three.js | 0.187.0 | MIT | Bundled WebGL 2 renderer and page-turn geometry |

The complete Apache License 2.0 text applicable to PDF.js is
provided in PDFJS_LICENSE.txt.

The complete MIT License text applicable to Three.js is
provided in THREEJS_LICENSE.txt. Three.js is included as a local npm
dependency; no CDN or remote runtime service is used.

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

## 7. Three.js MIT License

The following is the complete license text for the bundled Three.js dependency (0.187.0):

The MIT License (MIT)

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
