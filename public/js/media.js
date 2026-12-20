// Photo processing (1200px downscale + anti-black-frame check) and audio/speech helpers.

export const PHOTO_MAX_DIMENSION = 1200;
export const PHOTO_JPEG_QUALITY = 0.82;
export const AUDIO_RMS_THRESHOLD = 0.022;
export const AUDIO_SAMPLE_INTERVAL_MS = 50;

export function isFrameTooDarkOrBlank(canvas) {
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    const sampleW = Math.min(160, canvas.width);
    const sampleH = Math.min(120, canvas.height);
    const probe = document.createElement("canvas");
    probe.width = sampleW;
    probe.height = sampleH;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    pctx.drawImage(canvas, 0, 0, sampleW, sampleH);
    const data = pctx.getImageData(0, 0, sampleW, sampleH).data;

    let count = 0;
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < data.length; i += 16) {
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += luma;
      sumSq += luma * luma;
      count += 1;
    }
    if (!count) return false;
    const mean = sum / count;
    const variance = Math.max(0, sumSq / count - mean * mean);
    return mean < 14 && Math.sqrt(variance) < 9;
  } catch {
    return false;
  }
}

export function downscaleImageSourceToJpegBlob(source, srcWidth, srcHeight) {
  return new Promise((resolve, reject) => {
    if (!srcWidth || !srcHeight) {
      reject(new Error("Ongeldig beeldformaat."));
      return;
    }
    const scale = Math.min(1, PHOTO_MAX_DIMENSION / Math.max(srcWidth, srcHeight));
    const targetW = Math.max(1, Math.round(srcWidth * scale));
    const targetH = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    canvas.getContext("2d").drawImage(source, 0, 0, targetW, targetH);

    if (isFrameTooDarkOrBlank(canvas)) {
      reject(new Error("DARK_FRAME"));
      return;
    }

    if (canvas.toBlob) {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Foto kon niet worden opgeslagen."));
        },
        "image/jpeg",
        PHOTO_JPEG_QUALITY
      );
      return;
    }

    try {
      const dataUrl = canvas.toDataURL("image/jpeg", PHOTO_JPEG_QUALITY);
      const byteString = atob(dataUrl.split(",")[1]);
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
      resolve(new Blob([ab], { type: "image/jpeg" }));
    } catch (err) {
      reject(err);
    }
  });
}

export function normalizeDutchAnswer(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function matchesAcceptedKeywords(transcript, keywords) {
  const normInput = normalizeDutchAnswer(transcript);
  if (!normInput || !Array.isArray(keywords) || keywords.length === 0) return false;
  for (let i = 0; i < keywords.length; i++) {
    const normKw = normalizeDutchAnswer(keywords[i]);
    if (!normKw) continue;
    if (normInput === normKw) return true;
    const re = new RegExp(`(^|\\s)${escapeRegex(normKw)}($|\\s)`);
    if (re.test(normInput)) return true;
  }
  return false;
}

export function pickSupportedAudioMimeType() {
  if (typeof window.MediaRecorder === "undefined" || !window.MediaRecorder.isTypeSupported) {
    return "";
  }
  const candidates = [
    "audio/mp4",
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
  ];
  for (let i = 0; i < candidates.length; i++) {
    try {
      if (window.MediaRecorder.isTypeSupported(candidates[i])) {
        return candidates[i];
      }
    } catch {
      // Ignore
    }
  }
  return "";
}
