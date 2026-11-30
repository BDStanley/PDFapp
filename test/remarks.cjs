// Comments made in other apps: an Acrobat "replace text" (a caret holding the comment, with a strike-out
// grouped with it) and an underline with a comment. PDFapp shows them read-only, puts them in the notes,
// cannot delete them, and keeps them in the file when it saves.
const { _electron: electron } = require('playwright');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
const pdf = path.join(out, 'remarks.pdf');

async function makePdf() {
  const { PDFDocument, PDFName, PDFHexString, PDFString } = await import('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(path.join(__dirname, 'sample.pdf')));
  const page = doc.getPage(0);
  const { height } = page.getSize();
  const ctx = doc.context;
  const y1 = height - 60, y0 = height - 160; // a wide band near the top of the page, so some text is struck out
  const caret = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Caret', Rect: [300, y0, 312, y0 + 10], C: [0, 0, 1], F: 4,
    Subj: 'Wstawiony tekst', IT: 'Replace',
  }));
  const cd = ctx.lookup(caret);
  cd.set(PDFName.of('Contents'), PDFHexString.fromText('tutaj brakuje nazwiska — proszę uzupełnić'));
  cd.set(PDFName.of('T'), PDFHexString.fromText('askrzyp5'));
  cd.set(PDFName.of('M'), PDFString.of("D:20261129191228+01'00'"));
  const strike = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'StrikeOut', Rect: [20, y0, 600, y1], C: [0, 0, 1], F: 4,
    QuadPoints: [20, y1, 600, y1, 20, y0, 600, y0], IRT: caret, RT: 'Group', IT: 'StrikeOutTextEdit',
  }));
  const under = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Underline', Rect: [20, 100, 300, 120], C: [1, 0, 0], F: 4,
    QuadPoints: [20, 120, 300, 120, 20, 100, 300, 100],
  }));
  ctx.lookup(under).set(PDFName.of('Contents'), PDFHexString.fromText('Source?'));
  page.node.set(PDFName.of('Annots'), ctx.obj([strike, caret, under]));
  fs.writeFileSync(pdf, await doc.save());
}

(async () => {
  await makePdf();
  const app = await electron.launch({
    executablePath: require(path.join(root, 'node_modules', 'electron')),
    args: ['--no-sandbox', root, pdf],
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
  });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await win.setViewportSize({ width: 1400, height: 900 }).catch(() => {});
  await win.waitForFunction(() => window.__pdfapp?.S.pdf && document.querySelector('.page[data-idx="0"] canvas.pc'), null, { timeout: 20000 });

  const remarks = () => win.evaluate(() => window.__pdfapp.S.model.pages[0].annots.filter((a) => a.type === 'remark').map((a) => ({ kind: a.kind, author: a.author, contents: a.contents })));
  const found = await remarks();
  console.log('remarks:', JSON.stringify(found));
  if (found.length !== 2) throw new Error('expected two comments, one for the replace pair and one for the underline');
  const rep = found.find((r) => r.kind === 'Replace');
  if (!rep || rep.author !== 'askrzyp5' || !rep.contents.startsWith('tutaj brakuje nazwiska')) throw new Error('replace comment not read');
  if (!found.some((r) => r.kind === 'Underline' && r.contents === 'Source?')) throw new Error('underline comment not read');

  // Clicking the marker opens the comment, with the struck-out text.
  await win.waitForSelector('.page[data-idx="0"] .ann-remark');
  await win.click('.page[data-idx="0"] .ann-remark >> nth=0');
  await win.waitForSelector('.remark-pop');
  await win.waitForFunction(() => !document.querySelector('.remark-pop .rq').hidden, null, { timeout: 5000 }).catch(() => {});
  const pop = await win.evaluate(() => ({ head: document.querySelector('.remark-pop .nh span').textContent, quote: document.querySelector('.remark-pop .rq').textContent, body: document.querySelector('.remark-pop .rb').textContent }));
  console.log('popup:', JSON.stringify(pop));
  await win.screenshot({ path: path.join(out, 'remarks.png') });
  if (!pop.head.includes('askrzyp5') || !pop.head.includes('Replace')) throw new Error('popup header wrong');
  if (!pop.body.startsWith('tutaj brakuje')) throw new Error('popup body wrong');
  if (!pop.quote.startsWith('Struck out: “')) throw new Error('struck-out text not shown');
  await win.keyboard.press('Escape');
  if (await win.$('.remark-pop')) throw new Error('Escape did not close the comment');

  // Delete does nothing to them.
  await win.evaluate(() => {
    const { S } = window.__pdfapp;
    S.sel = { page: 0, id: S.model.pages[0].annots.find((a) => a.type === 'remark').id };
  });
  await win.keyboard.press('Delete');
  if ((await remarks()).length !== 2) throw new Error('a read-only comment was deleted');

  // They are in the notes.
  await win.click('.tab[data-tab=comment]');
  await win.click('.panel.active [data-cmd=copyNotes]');
  await win.waitForTimeout(300);
  const clip = await app.evaluate(({ clipboard }) => clipboard.readText());
  console.log('--- notes ---\n' + clip + '-------------');
  for (const want of ['**Comment (askrzyp5, replace):** tutaj brakuje nazwiska', '**Comment (underline):** Source?', '> '])
    if (!clip.includes(want)) throw new Error('missing from notes: ' + want);

  // Saving keeps the original markup, and reopening reads the comments again, once each.
  await win.evaluate(() => window.__pdfapp.save(false));
  await win.evaluate(() => window.__pdfapp.closeTab());
  await win.evaluate((p) => window.__pdfapp.openPath(p), pdf);
  await win.waitForFunction(() => window.__pdfapp.S.pdf);
  const again = await remarks();
  console.log('after saving:', JSON.stringify(again));
  if (again.length !== 2) throw new Error('comments lost or doubled on save');
  const { PDFDocument, PDFName, PDFArray, PDFDict } = await import('pdf-lib');
  const sdoc = await PDFDocument.load(fs.readFileSync(pdf));
  const subs = sdoc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).asArray()
    .map((r) => sdoc.context.lookup(r, PDFDict).get(PDFName.of('Subtype')).toString());
  console.log('saved annotations:', subs.join(' '));
  for (const s of ['/Caret', '/StrikeOut', '/Underline']) if (!subs.includes(s)) throw new Error('original markup not kept: ' + s);

  console.log('ERRORS:', errors.join('\n'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].destroy());
  await app.close().catch(() => {});
  if (errors.length) process.exit(1);
  console.log('remarks test passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
