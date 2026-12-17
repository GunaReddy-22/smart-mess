import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createRequire } from 'module';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const backendNodeModules = path.join(rootDir, 'backend', 'node_modules');
const frontendNodeModules = path.join(rootDir, 'frontend', 'node_modules');

// Load Prisma from backend and React/QRCodeSVG from frontend
const dotenv = require(path.join(backendNodeModules, 'dotenv'));
dotenv.config({ path: path.join(rootDir, 'backend', '.env') });

const { PrismaClient } = require(path.join(backendNodeModules, '@prisma', 'client'));
const React = require(path.join(frontendNodeModules, 'react'));
const ReactDOMServer = require(path.join(frontendNodeModules, 'react-dom', 'server'));
const { QRCodeSVG } = require(path.join(frontendNodeModules, 'qrcode.react'));

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

function findBrowserExe() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPassCardMarkup(student, qrSvg) {
  const isMessA = student.allottedMess === 'MESS_A';
  const messLabel = isMessA ? 'Mess A' : 'Mess B';
  const headerBg = isMessA ? '#0D7377' : '#6B2D5C';
  const badgeBg = isMessA ? '#E3F4F4' : '#F5E6F1';
  const badgeFg = isMessA ? '#095C5B' : '#632251';
  const statusBg =
    student.status === 'ACTIVE'
      ? '#E6F6EC'
      : student.status === 'REBATE'
      ? '#FEF3C7'
      : '#FEE2E2';
  const statusFg =
    student.status === 'ACTIVE'
      ? '#166534'
      : student.status === 'REBATE'
      ? '#92400E'
      : '#991B1B';

  return `
  <div class="card">
    <div class="card-header" style="background:${headerBg};">
      <div class="mess-title">${messLabel}</div>
      <div class="header-meta">
        <div><strong>Mess pass</strong></div>
        <div>Active semester</div>
      </div>
    </div>
    <div class="card-body">
      <div class="badges">
        <span class="pill" style="background:${badgeBg};color:${badgeFg};">${messLabel}</span>
        <span class="pill" style="background:${statusBg};color:${statusFg};">${student.status}</span>
      </div>
      <div class="qr-box">${qrSvg}</div>
      <div class="student-name">${escapeHtml(student.name)}</div>
      <div class="student-roll">${escapeHtml(student.rollNumber)}</div>
    </div>
    <div class="card-footer">
      One entry per meal. Anyone else using this pass blocks your meal.
    </div>
  </div>`;
}

function wrapSinglePassHtml(cardMarkup) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 400px;
    height: 510px;
    background: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .card {
    width: 376px;
    border-radius: 14px;
    overflow: hidden;
    border: 2px solid #0F172A;
    background: #FFFFFF;
  }
  .card-header {
    padding: 16px 20px;
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .mess-title { font-size: 26px; font-weight: 800; line-height: 1; letter-spacing: -0.02em; }
  .header-meta { text-align: right; font-size: 12px; line-height: 1.3; opacity: 0.95; }
  .card-body { padding: 18px 28px 22px; display: flex; flex-direction: column; align-items: center; }
  .badges { width: 100%; display: flex; justify-content: space-between; margin-bottom: 10px; }
  .pill { font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px; }
  .qr-box { background: #FFFFFF; padding: 8px; }
  .student-name { margin-top: 12px; font-size: 20px; font-weight: 700; color: #0F172A; text-align: center; }
  .student-roll { margin-top: 4px; font-size: 15px; color: #475569; font-variant-numeric: tabular-nums; }
  .card-footer {
    border-top: 1px dashed #CBD5E1;
    padding: 12px 20px;
    text-align: center;
    font-size: 12px;
    color: #475569;
  }
</style>
</head>
<body>${cardMarkup}</body>
</html>`;
}

function wrapGalleryHtml(items) {
  const cards = items
    .map(
      ({ student, cardMarkup }) => `
      <div class="gallery-item">
        ${cardMarkup}
        <div class="gallery-actions">
          <a href="./MessPass_${encodeURIComponent(student.rollNumber)}.png" download="MessPass_${escapeHtml(student.rollNumber)}.png">
            Download MessPass_${escapeHtml(student.rollNumber)}.png
          </a>
        </div>
      </div>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Mess Pass — Student QR Passes (Assets)</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #F4F6F9;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #0F172A;
    padding: 28px;
  }
  header { max-width: 1280px; margin: 0 auto 24px; }
  h1 { font-size: 26px; font-weight: 800; margin-bottom: 6px; }
  p { color: #475569; font-size: 14px; }
  .grid {
    max-width: 1280px;
    margin: 0 auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
    gap: 24px;
  }
  .gallery-item { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .card {
    width: 100%;
    max-width: 360px;
    border-radius: 14px;
    overflow: hidden;
    border: 2px solid #0F172A;
    background: #FFFFFF;
  }
  .card-header {
    padding: 16px 20px;
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .mess-title { font-size: 24px; font-weight: 800; line-height: 1; }
  .header-meta { text-align: right; font-size: 12px; line-height: 1.3; opacity: 0.95; }
  .card-body { padding: 18px 24px 20px; display: flex; flex-direction: column; align-items: center; }
  .badges { width: 100%; display: flex; justify-content: space-between; margin-bottom: 10px; }
  .pill { font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px; }
  .qr-box { background: #FFFFFF; padding: 8px; }
  .student-name { margin-top: 10px; font-size: 19px; font-weight: 700; text-align: center; }
  .student-roll { margin-top: 4px; font-size: 14px; color: #475569; font-variant-numeric: tabular-nums; }
  .card-footer {
    border-top: 1px dashed #CBD5E1;
    padding: 12px 18px;
    text-align: center;
    font-size: 12px;
    color: #475569;
  }
  .gallery-actions a { font-size: 13px; font-weight: 600; color: #0D7377; text-decoration: none; }
  .gallery-actions a:hover { text-decoration: underline; }
</style>
</head>
<body>
  <header>
    <h1>Mess Pass — Exported Student Passes (${items.length})</h1>
    <p>Each QR encodes only the student's live <code>qrToken</code> UUID. Scan directly with the Vendor Scanner.</p>
  </header>
  <div class="grid">${cards}</div>
</body>
</html>`;
}

async function main() {
  const prisma = new PrismaClient();
  const browserExe = findBrowserExe();
  if (!browserExe) {
    throw new Error('Could not find Chrome or Edge executable to render PNG passes.');
  }

  const outDir = path.join(rootDir, 'assets', 'passes');
  fs.mkdirSync(outDir, { recursive: true });

  const students = await prisma.student.findMany({
    orderBy: [{ status: 'asc' }, { rollNumber: 'asc' }],
    select: {
      rollNumber: true,
      name: true,
      collegeEmail: true,
      allottedMess: true,
      status: true,
      qrToken: true,
    },
  });

  await prisma.$disconnect();

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'messpass-export-'));
  const items = students.map((student) => {
    const qrSvg = ReactDOMServer.renderToStaticMarkup(
      React.createElement(QRCodeSVG, {
        value: student.qrToken,
        size: 220,
        level: 'H',
        includeMargin: true,
        bgColor: '#FFFFFF',
        fgColor: '#000000',
      })
    );
    const cardMarkup = buildPassCardMarkup(student, qrSvg);
    return { student, cardMarkup };
  });

  // Write index.html gallery and manifest.json
  fs.writeFileSync(path.join(outDir, 'index.html'), wrapGalleryHtml(items), 'utf8');
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(
      items.map(({ student }) => ({
        rollNumber: student.rollNumber,
        name: student.name,
        collegeEmail: student.collegeEmail,
        allottedMess: student.allottedMess,
        status: student.status,
        qrToken: student.qrToken,
        pngFile: `MessPass_${student.rollNumber}.png`,
      })),
      null,
      2
    ),
    'utf8'
  );

  // Render crisp PNG cards in small parallel batches
  const batchSize = 5;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async ({ student, cardMarkup }, idx) => {
        const htmlFile = path.join(tempDir, `${student.rollNumber}.html`);
        const pngFile = path.join(outDir, `MessPass_${student.rollNumber}.png`);
        const userDataDir = path.join(tempDir, `profile_${i + idx}`);
        fs.writeFileSync(htmlFile, wrapSinglePassHtml(cardMarkup), 'utf8');
        await execFileAsync(browserExe, [
          '--headless=new',
          '--disable-gpu',
          '--hide-scrollbars',
          `--user-data-dir=${userDataDir}`,
          '--window-size=400,510',
          '--force-device-scale-factor=2',
          `--screenshot=${pngFile}`,
          `file:///${htmlFile.replace(/\\/g, '/')}`,
        ]);
      })
    );
  }

  fs.rmSync(tempDir, { recursive: true, force: true });
  console.log(`Exported ${items.length} Mess Pass PNGs + index.html to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
