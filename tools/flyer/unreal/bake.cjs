// node tools/flyer/unreal/bake.cjs <jobs.json> <out folder>, with the Vite dev server on port 3000.
// jobs: [{ mesh, as, passes, size, box: [u0, v0, u1, v1], attribute }]. Writes raw RGBA; pictures.py makes the pictures.
const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const [, , jobs, out] = process.argv;
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.on('pageerror', error => console.log('ERR', error.message));
  page.on('console', message => message.type() === 'error' && console.log(message.text().slice(0, 1500)));
  await page.goto('http://localhost:3000/tools/flyer/unreal/bake.html');
  await page.waitForFunction(() => window.bakeReady, null, { timeout: 120000 });
  for (const { mesh, passes = ['color', 'normal', 'surface'], size, box, attribute, as } of JSON.parse(fs.readFileSync(jobs))) for (const pass of passes) {
    const text = await page.evaluate(a => window.bake(...a), [mesh, pass, size, box, attribute]);
    fs.writeFileSync(`${out}/${as}.${pass}.rgba`, Buffer.from(text, 'base64'));
    console.log(mesh, pass, size);
  }
  await browser.close();
})();
