export type OcrTable = { header: string[]; rows: string[][] };
export type OcrReview = {
  text: string;
  confidence: number;
  confirmable: boolean;
  table: OcrTable;
};

type WorkerLike = {
  recognize(source: unknown): Promise<{ data: { text?: string; confidence?: number } }>;
  terminate(): Promise<unknown>;
};

type WorkerFactory = (
  languages: string[],
  oem?: number,
  options?: Record<string, unknown>,
) => Promise<WorkerLike>;

function tableFromWhitespace(text: string): OcrTable {
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const matrix = lines.map(line => line.split(/\t| {2,}/u).map(cell => cell.trim()));
  return {
    header: matrix[0] ?? [],
    rows: matrix.slice(1),
  };
}

function tableFromText(text: string): OcrTable {
  const first = text.split(/\r?\n/u)[0] ?? '';
  const delimiter = [',', ';', '\t'].find(candidate => first.includes(candidate));
  if (delimiter) {
    const matrix = text.split(/\r?\n/u)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => line.split(delimiter).map(cell => cell.trim()));
    return { header: matrix[0] ?? [], rows: matrix.slice(1) };
  }
  return tableFromWhitespace(text);
}

export function ocrReviewPlan(
  recognition: { text?: string; confidence?: number },
  threshold = 70,
): OcrReview {
  const text = String(recognition.text ?? '').trim();
  const confidence = Number(recognition.confidence ?? 0);
  const table = tableFromText(text);
  return {
    text,
    confidence,
    confirmable: text.length > 0
      && table.header.length > 0
      && table.rows.length > 0
      && confidence >= threshold,
    table,
  };
}

export async function recognizeImportImage(
  source: unknown,
  options: {
    languages?: string[];
    threshold?: number;
    createWorker?: WorkerFactory;
    workerPath?: string;
    langPath?: string;
    corePath?: string;
  } = {},
): Promise<OcrReview> {
  const languages = options.languages?.length ? options.languages : ['eng'];
  const factory = options.createWorker ?? (await import('tesseract.js')).createWorker as WorkerFactory;
  const worker = await factory(languages, 1, {
    workerPath: options.workerPath ?? '/ocr/worker.min.js',
    langPath: options.langPath ?? '/ocr',
    corePath: options.corePath ?? '/ocr/core',
  });
  try {
    const result = await worker.recognize(source);
    return ocrReviewPlan(result.data, options.threshold ?? 70);
  } finally {
    await worker.terminate();
  }
}
