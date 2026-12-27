// 100% On-Device (In-Browser) ID Photo Compression, Quality Gate & MRZ/UAE-ID Check.
// Zero third-party AI APIs. Any OCR text stays strictly in temporary browser memory
// to return a simple clear/warning status, then is immediately discarded.

export type IdSlotKind = 'emirates_id_front' | 'emirates_id_back' | 'passport';

export interface IdCheckResult {
  compressedDataUrl: string;
  status: 'clear' | 'warning';
  reason?: string;
}

const MAX_DIM = 1600;
const JPEG_QUALITY = 0.84;
const OCR_TIMEOUT_MS = 6500;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image. Please try another photo.'));
    };
    img.src = url;
  });
}

function drawCompressed(img: HTMLImageElement): {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  width: number;
  height: number;
} {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_DIM / Math.max(natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return { canvas, dataUrl, width, height };
}

function analyzeImageQuality(sourceCanvas: HTMLCanvasElement): {
  ok: boolean;
  reason?: string;
} {
  // Downsample to max 320px wide for fast brightness & Laplacian blur estimation
  const sampleScale = Math.min(1, 320 / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(16, Math.round(sourceCanvas.width * sampleScale));
  const h = Math.max(16, Math.round(sourceCanvas.height * sampleScale));

  const sample = document.createElement('canvas');
  sample.width = w;
  sample.height = h;
  const ctx = sample.getContext('2d');
  if (!ctx) return { ok: true };

  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const gray = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = lum;
    sum += lum;
  }

  const meanBrightness = sum / (w * h);
  if (meanBrightness < 32) {
    return {
      ok: false,
      reason: 'This photo looks too dark. Please retake it in brighter lighting.',
    };
  }
  if (meanBrightness > 242) {
    return {
      ok: false,
      reason: 'This photo looks washed out or has heavy glare. Please retake it away from direct light.',
    };
  }

  // Discrete 3x3 Laplacian variance for sharpness
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap =
        gray[idx - w] +
        gray[idx + w] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }
  const lapMean = count > 0 ? lapSum / count : 0;
  const variance = count > 0 ? lapSqSum / count - lapMean * lapMean : 100;

  if (variance < 35) {
    return {
      ok: false,
      reason: 'This photo looks blurry. Hold your phone steady and retake a sharper photo.',
    };
  }

  return { ok: true };
}

function buildCropCanvas(
  sourceCanvas: HTMLCanvasElement,
  topFraction: number,
  heightFraction: number
): HTMLCanvasElement {
  const sy = Math.round(sourceCanvas.height * topFraction);
  const sh = Math.max(1, Math.round(sourceCanvas.height * heightFraction));
  const sw = sourceCanvas.width;

  const crop = document.createElement('canvas');
  crop.width = sw;
  crop.height = sh;
  const ctx = crop.getContext('2d');
  if (!ctx) return crop;

  ctx.drawImage(sourceCanvas, 0, sy, sw, sh, 0, 0, sw, sh);

  // Convert to high-contrast grayscale to boost MRZ/card OCR accuracy on-device
  const imgData = ctx.getImageData(0, 0, sw, sh);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const boosted = lum < 128 ? Math.max(0, lum * 0.72) : Math.min(255, lum * 1.18 + 12);
    d[i] = boosted;
    d[i + 1] = boosted;
    d[i + 2] = boosted;
  }
  ctx.putImageData(imgData, 0, 0);
  return crop;
}

function matchesExpectedDocument(slot: IdSlotKind, rawText: string): boolean {
  const normalized = rawText.toUpperCase().replace(/[^A-Z0-9<]/g, '');

  if (slot === 'emirates_id_back') {
    const hasTd1Prefix = /ID[A-Z]{2,3}|ILARE|1DARE|I[DO]A[R8]E/.test(normalized);
    const chevronCount = (normalized.match(/</g) ?? []).length;
    const digitCount = (normalized.match(/\d/g) ?? []).length;
    return hasTd1Prefix || (chevronCount >= 6 && digitCount >= 8);
  }

  if (slot === 'passport') {
    const hasPassportPrefix = /P<[A-Z]{2,3}|P[0-9<][A-Z]{3}/.test(normalized);
    const chevronCount = (normalized.match(/</g) ?? []).length;
    const digitCount = (normalized.match(/\d/g) ?? []).length;
    return hasPassportPrefix || (chevronCount >= 8 && digitCount >= 8);
  }

  // emirates_id_front
  const hasUaeIdNumber = /784\d{3,}/.test(normalized);
  const hasKeywords =
    /EMIRATES|IDENTITY|UNITEDARAB|RESIDENT|ARABEMIRATES|UAE|IDNUMBER|CARDNUMBER/.test(
      normalized
    );
  return hasUaeIdNumber || hasKeywords;
}

async function runOnDeviceOcrCheck(
  sourceCanvas: HTMLCanvasElement,
  slot: IdSlotKind
): Promise<{ matched: boolean; timedOut: boolean }> {
  const crop =
    slot === 'emirates_id_back'
      ? buildCropCanvas(sourceCanvas, 0.56, 0.44)
      : slot === 'passport'
        ? buildCropCanvas(sourceCanvas, 0.62, 0.38)
        : buildCropCanvas(sourceCanvas, 0, 1);

  const ocrTask = (async (): Promise<boolean> => {
    const Tesseract = await import('tesseract.js');
    const worker = await Tesseract.createWorker('eng');
    try {
      await worker.setParameters({
        tessedit_char_whitelist:
          slot === 'emirates_id_front'
            ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- '
            : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      });
      const result = await worker.recognize(crop);
      // Extract only a boolean match and immediately drop the text
      const matched = matchesExpectedDocument(slot, result?.data?.text ?? '');
      return matched;
    } finally {
      await worker.terminate();
    }
  })();

  let timeoutId: number | undefined;
  const timeoutPromise = new Promise<'TIMEOUT'>((resolve) => {
    timeoutId = window.setTimeout(() => resolve('TIMEOUT'), OCR_TIMEOUT_MS);
  });

  try {
    const outcome = await Promise.race([ocrTask, timeoutPromise]);
    if (outcome === 'TIMEOUT') {
      return { matched: false, timedOut: true };
    }
    return { matched: outcome, timedOut: false };
  } catch {
    return { matched: false, timedOut: true };
  } finally {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
    }
  }
}

export async function verifyAndCompressIdImage(
  file: File,
  slot: IdSlotKind
): Promise<IdCheckResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPEG, PNG, or WebP).');
  }

  const img = await loadImage(file);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  const { canvas, dataUrl } = drawCompressed(img);

  // Instant resolution gate
  const minSide = Math.min(natW, natH);
  const maxSide = Math.max(natW, natH);
  if (maxSide < 500 || minSide < 300) {
    return {
      compressedDataUrl: dataUrl,
      status: 'warning',
      reason: 'This photo resolution is too small. Please take a closer, clearer photo of your ID.',
    };
  }

  // Instant brightness & blur gate
  const quality = analyzeImageQuality(canvas);
  if (!quality.ok) {
    return {
      compressedDataUrl: dataUrl,
      status: 'warning',
      reason: quality.reason,
    };
  }

  // Lazy-loaded 100% on-device OCR check (zero external AI APIs, zero OCR data stored)
  const ocr = await runOnDeviceOcrCheck(canvas, slot);
  if (ocr.timedOut) {
    // Do not penalize slow phones if basic image quality already passed
    return { compressedDataUrl: dataUrl, status: 'clear' };
  }

  if (!ocr.matched) {
    const docLabel =
      slot === 'emirates_id_front'
        ? 'the FRONT side of a UAE Emirates ID'
        : slot === 'emirates_id_back'
          ? 'the BACK side of a UAE Emirates ID (with the bottom code lines)'
          : 'a Passport photo page (with the bottom code lines)';
    return {
      compressedDataUrl: dataUrl,
      status: 'warning',
      reason: `We couldn't confirm this shows ${docLabel}. Make sure all 4 corners are visible with no glare, or retake the photo.`,
    };
  }

  return { compressedDataUrl: dataUrl, status: 'clear' };
}
