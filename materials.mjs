const pdfModule = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
export const materialTypes = '.pdf,.docx,.xlsx,.csv,.txt';

export async function readMaterial(file, filename = file.name, onScan = () => {}) {
  const extension = filename.split('.').at(-1).toLowerCase();
  if (!materialTypes.split(',').includes('.' + extension) || file.size > 10 * 1024 * 1024) {
    throw new Error('PDF, DOCX, XLSX, CSV немесе TXT файлын таңдаңыз. Шегі — 10 МБ.');
  }
  let content;
  if (extension === 'pdf') {
    const pdf = await import(pdfModule + 'pdf.min.mjs');
    pdf.GlobalWorkerOptions.workerSrc = pdfModule + 'pdf.worker.min.mjs';
    const loading = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
    let worker;
    try {
      const document = await loading.promise;
      const pages = [];
      for (let page = 1; page <= document.numPages; page++) {
        const sheet = await document.getPage(page);
        const items = await sheet.getTextContent();
        let text = items.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('');
        if (text.match(/[\p{L}\p{N}]/gu)?.length < 25 || !text.match(/[\p{L}\p{N}]/u)) {
          onScan(page, document.numPages);
          if (!worker) {
            const { createWorker } = await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/+esm');
            worker = await createWorker(['kaz', 'rus'], 1, {
              workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',
            });
          }
          const original = sheet.getViewport({ scale: 1 });
          const viewport = sheet.getViewport({ scale: Math.min(3, 2400 / Math.max(original.width, original.height)) });
          const canvas = globalThis.document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          try {
            await sheet.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            const scanned = (await worker.recognize(canvas)).data.text;
            if (scanned.trim().length > text.trim().length) text = scanned;
          } finally {
            canvas.width = canvas.height = 0;
          }
        }
        pages.push({ section: 'Бет ' + page, text });
        sheet.cleanup();
      }
      content = pages;
    } finally {
      try { await worker?.terminate(); }
      finally { await loading.destroy(); }
    }
  } else if (extension === 'docx') {
    const { default: mammoth } = await import('https://esm.sh/mammoth@1.11.0');
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    content = [{ section: 'Құжат', text: result.value }];
  } else if (extension === 'xlsx') {
    const sheet = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const book = sheet.read(await file.arrayBuffer());
    content = book.SheetNames.map(name => ({
      section: name, text: sheet.utils.sheet_to_csv(book.Sheets[name]),
    }));
  } else {
    content = [{ section: 'Құжат', text: await file.text() }];
  }
  if (!content.some(part => part.text.trim())) {
    throw new Error(filename + ': мәтін анықталмады. Анығырақ скан немесе DOCX нұсқасын жүктеңіз.');
  }
  return content;
}

export function relevantMaterial(documents, topic) {
  const terms = [...new Set(topic.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])];
  const chunks = documents.flatMap(({ name, kind, parts }) => parts.flatMap(({ section, text }) => {
    const windows = [];
    for (let offset = 0; offset < text.length; offset += 1500) {
      const excerpt = text.slice(Math.max(0, offset - 500), offset + 2000).trim();
      if (!excerpt) continue;
      const lower = excerpt.toLowerCase();
      const score = terms.filter(term => lower.includes(term)).length + Number(lower.includes(topic.toLowerCase()));
      windows.push({ name, kind, section, excerpt, score });
    }
    return windows;
  }));
  return chunks.sort((a,b) => b.score-a.score || Number(b.kind === 'ktp')-Number(a.kind === 'ktp'))
    .slice(0, 16).map(({ score, ...excerpt }) => excerpt);
}

