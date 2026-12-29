# Helping with Wall Planner

**Found a bug?** Open an issue with the bug form. The most useful details are your tablet, the browser or kiosk app, your Yuvomi version and a screenshot. Please hide names, addresses and appointments in screenshots.

**An idea?** Open an issue with the idea form and describe the situation at home that it would solve. Not everything will be built: the planner should stay readable from two metres and usable by children.

**A code change?** Open an issue first, so nobody works for nothing. Then:

- Plain JavaScript and CSS in `wall-planner/`, no build step, no external servers, no `innerHTML`.
- Every visible text goes into `locales/en.json` and `locales/de.json`. If you do not speak German, copy the English text and say so.
- Run `python3 dev/lint.py` and `python3 dev/check.py`. `python3 dev/serve.py` opens the planner with invented data, without Yuvomi.
- Use invented names and appointments in tests and pictures.

English and German are both fine in issues. By contributing you agree that your change is published under the MIT license.
