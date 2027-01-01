# A small image that turns Markdown into PDF: Chromium (from Playwright) + fonts + the Markdown tools.
# Built once by scripts/make-pdfs.sh, then reused.
FROM mcr.microsoft.com/playwright:v1.65.2-noble

# DejaVu Sans Mono draws the box diagrams (┌─┐ ▶) with every character the same width
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*

WORKDIR /tool
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY convert.mjs style.css ./

ENTRYPOINT ["node", "/tool/convert.mjs"]
