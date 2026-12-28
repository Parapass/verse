# Code from others

## Kawarp

The Kawarp background is [@kawarp/core](https://github.com/better-lyrics/kawarp) 1.4.0, in `vendor/kawarp.js`.

```text
MIT License

Copyright (c) 2026 Better Lyrics

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## lamejs

M4A uploads use the MP3 encoder [@breezystack/lamejs](https://www.npmjs.com/package/@breezystack/lamejs) 1.2.7, a translation of LAME, under the GNU Lesser General Public License 3.0. It is unchanged and bundled into `dist/verse.js`. To use another version of it, change it in `package.json` and run `npm run build`. The license is at <https://www.gnu.org/licenses/lgpl-3.0.html>, and extends the [GPL 3.0](https://www.gnu.org/licenses/gpl-3.0.html). Its own notice:

```text
Can I use LAME in my commercial program?

Yes, you can, under the restrictions of the LGPL.  The easiest
way to do this is to:

1. Link to LAME as separate jar (lame.min.js or lame.all.js)

2. Fully acknowledge that you are using LAME, and give a link
   to our web site, lame.sourceforge.net

3. If you make modifications to LAME, you *must* release these
   these modifications back to the LAME project, under the LGPL.
```
