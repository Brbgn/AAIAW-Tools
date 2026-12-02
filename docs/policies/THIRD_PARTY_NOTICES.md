# Third-party notices

The Excel Difference Detective and Performance Management Studio HTML applications, and Core engineering preview include third-party software whose license terms are separate from the MIT license for the original AAIAW code.

- **JSZip v3.10.1**: Copyright (c) 2009-2016 Stuart Knightley. Dual-licensed under MIT or GPLv3. Source and license: https://github.com/Stuk/jszip/blob/main/LICENSE.markdown
- **pako** (bundled by JSZip): MIT license. Source and license: https://github.com/nodeca/pako/blob/master/LICENSE

The JSZip attribution header, which also refers to pako, is retained within `03-Excel-Difference-Detective/index.html`. Core extracts this same bundled script, including its attribution, at build time for the Studio. The exact embedded pako version remains unverified.
