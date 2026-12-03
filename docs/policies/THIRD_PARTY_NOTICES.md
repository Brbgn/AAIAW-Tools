# Third-party notices

The Excel Difference Detective and Performance Management Studio HTML applications, and Core engineering preview include third-party software whose license terms are separate from the MIT license for the original AAIAW code.

- **JSZip v3.10.1**: Copyright (c) 2009–2016 Stuart Knightley. Dual-licensed under MIT or GPLv3. [Source and license](https://github.com/Stuk/jszip/blob/v3.10.1/LICENSE.markdown).
- **pako v1.0.5** (bundled by JSZip): MIT license. [Source and license](https://github.com/nodeca/pako/blob/1.0.5/LICENSE).

The attribution header is retained in the standalone applications. Core copies the original script from `03-Excel-Difference-Detective/index.html` at build time. Packaging verifies the original script and the compiled Studio against the pinned checksum in the [runtime vendor manifest](../../development/config/vendor-runtime.json). These checks work offline and do not replace dependency advisory review.

## Verification record

Both HTML applications contain the exact minified JSZip script from the [JSZip 3.10.1 npm distribution](https://www.npmjs.com/package/jszip/v/3.10.1). The SHA-256 of `dist/jszip.min.js`, excluding surrounding whitespace, is `acc7e41455a80765b5fd9c7ee1b8078a6d160bbbca455aeae854de65c947d59e`. The [release lockfile](https://github.com/Stuk/jszip/blob/0f2f1e4d0509514417db83fe5b86bde90e0ffe8d/package-lock.json) pins direct pako to 1.0.5 and UglifyJS to 3.6.0. Independently, all 16 pako module bodies from the unminified JSZip browser distribution matched the corresponding files in the [pako 1.0.5 npm package](https://www.npmjs.com/package/pako/v/1.0.5), ignoring only module-boundary whitespace. Minifying that JSZip source with UglifyJS 3.6.0 and retaining the original banner reproduced the shipped minified script byte for byte.
