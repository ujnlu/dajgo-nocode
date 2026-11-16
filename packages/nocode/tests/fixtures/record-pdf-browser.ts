import { PDFDocument } from 'pdf-lib';
import { recordPdf } from '../../template-fragment/structures/record-pdf';
import { canvasRecords } from './record-pdf-inputs.mjs';

const output = document.querySelector('pre')!;
for (const [name, input] of Object.entries(canvasRecords)) {
  const button = document.createElement('button');
  button.textContent = name;
  button.addEventListener('click', async () => {
    button.disabled = true;
    output.textContent = `Creating ${name}…`;
    try {
      const bytes = await recordPdf(input);
      const pdf = await PDFDocument.load(bytes);
      const pages = pdf.getPageCount();
      if (name === 'unicode-short' ? pages !== 1 : pages <= 1) throw new Error(`Unexpected page count: ${pages}`);
      const response = await fetch(`/artifacts/${name}.pdf`, { method: 'POST', body: new Blob([new Uint8Array(bytes).buffer], { type: 'application/pdf' }) });
      if (!response.ok) throw new Error(`Artifact save failed: ${response.status}`);
      output.textContent = `${name}: PASS; ${pages} pages; ${bytes.byteLength} bytes; real PDF reopened and saved`;
    } catch (error) {
      output.textContent = `${name}: FAIL; ${error}`;
    } finally {
      button.disabled = false;
    }
  });
  document.body.append(button);
}
