// Turns Markdown files into PDFs next to them: markdown -> HTML (marked) -> PDF (Chromium).
// Usage: node convert.mjs <docs folder> FILE.md [FILE.md ...]
import fs from "node:fs";
import path from "node:path";
import { Marked } from "marked";
import { gfmHeadingId } from "marked-gfm-heading-id";
import { markedHighlight } from "marked-highlight";
import hljs from "highlight.js";
import { chromium } from "playwright";

const [docsDir, ...files] = process.argv.slice(2);
const css = fs.readFileSync("/tool/style.css", "utf8");
const codeCss = fs.readFileSync(
  "/tool/node_modules/highlight.js/styles/github.css",
  "utf8",
);

function toHtml(markdown, title) {
  // a fresh parser per file, so heading ids don't carry over between files
  const marked = new Marked(
    gfmHeadingId(), // headings get GitHub-style ids, so links like (#2-architecture) work
    markedHighlight({
      langPrefix: "hljs language-",
      highlight(code, lang) {
        const language = hljs.getLanguage(lang) ? lang : "plaintext";
        return hljs.highlight(code, { language }).value;
      },
    }),
  );
  let body = marked.parse(markdown);
  // code blocks that draw boxes must not wrap, or the boxes break apart
  body = body.replace(
    /<pre>(<code[^>]*>[^]*?<\/code>)<\/pre>/g,
    (block, code) =>
      /[─│┌┐└┘├┤┬┴┼]/.test(code) ? `<pre class="diagram">${code}</pre>` : block,
  );
  // a PDF can't be clicked, so print every "Answers" block opened
  body = body.replaceAll("<details>", "<details open>");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>
<style>${codeCss}${css}</style></head><body>${body}</body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();

for (const file of files) {
  const name = path.basename(file, ".md");
  const html = toHtml(fs.readFileSync(path.join(docsDir, file), "utf8"), name);
  await page.setContent(html, { waitUntil: "load" });
  await page.pdf({
    path: path.join(docsDir, `${name}.pdf`),
    format: "A4",
    margin: { top: "18mm", bottom: "18mm", left: "16mm", right: "16mm" },
    printBackground: true,
    outline: true, // headings become PDF bookmarks
    tagged: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#888">
      ${name.replaceAll("_", " ")} · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
  });
  console.log(`  made ${name}.pdf`);
}

await browser.close();
