# Demo site

Two static pages (`index.html`, `pricing.html`) that load nothing from other
sites, for trying Eaglediff or its agent skill without touching a real site.
The server has no dependencies. Clone the repository and serve a copy of the site:

```bash
git clone https://github.com/GiorgosK/EagleDiff.git
cd EagleDiff
cp -r examples/demo-site /tmp/eaglediff-demo
node examples/demo-site/serve.js /tmp/eaglediff-demo
# Demo site: http://127.0.0.1:4321
```

Then, in another terminal, start Claude Code or Codex in an empty folder and use
these prompts in order:

1. **"Set up Eaglediff visual regression tests for http://127.0.0.1:4321 in this
   folder and take the reference screenshots."**
   Expected: the agent runs `eaglediff config --ref=http://127.0.0.1:4321`,
   which finds two pages (`/` and `/pricing.html`) at three screen sizes, then
   `eaglediff reference`, which saves 6 screenshots.
2. **"Calibrate the tests to check they are stable."**
   Expected: `eaglediff calibrate` passes with 6 of 6 screenshots unchanged.
3. **"I changed the site. Edit /tmp/eaglediff-demo/style.css so the
   `.button` background is #c0392b, then compare the site with the references
   and tell me what changed. Do not approve anything."**
   Expected: `eaglediff test` exits with code 1; the 3 home page screenshots
   changed (the "See plans" button) and the 3 pricing page screenshots passed.
   The agent points to the report (`eaglediff report`) and does not run
   `eaglediff approve`.

`tests/demo-site.test.js` runs the same steps automatically.
