// 9:16 Stories Polaroid collage generator with subtle map overlay and Web Share support.

import { formatPlayDuration, latLngToWorldPixel } from "./geo.js";

export const COLLAGE_THEMES = [
  {
    top: "#f43f5e",
    bottom: "#9f1239",
    glowA: "rgba(253, 186, 116, 0.36)",
    glowB: "rgba(136, 19, 55, 0.45)",
    accent: "#be123c",
  },
  {
    top: "#f59e0b",
    bottom: "#c2410c",
    glowA: "rgba(254, 240, 138, 0.36)",
    glowB: "rgba(154, 52, 18, 0.42)",
    accent: "#c2410c",
  },
  {
    top: "#4f46e5",
    bottom: "#6d28d9",
    glowA: "rgba(125, 211, 252, 0.34)",
    glowB: "rgba(76, 29, 149, 0.45)",
    accent: "#4f46e5",
  },
  {
    top: "#10b981",
    bottom: "#0f766e",
    glowA: "rgba(167, 243, 208, 0.34)",
    glowB: "rgba(17, 94, 89, 0.44)",
    accent: "#0f766e",
  },
  {
    top: "#0ea5e9",
    bottom: "#1d4ed8",
    glowA: "rgba(186, 230, 253, 0.36)",
    glowB: "rgba(30, 58, 138, 0.44)",
    accent: "#1d4ed8",
  },
];

export function getPolaroidLayoutSlots(count) {
  if (count === 1) {
    return [{ cx: 540, cy: 1030, w: 780, h: 860, angle: -1.8 }];
  }
  if (count === 2) {
    return [
      { cx: 470, cy: 765, w: 580, h: 560, angle: -3.0 },
      { cx: 610, cy: 1325, w: 580, h: 560, angle: 2.8 },
    ];
  }
  if (count === 3) {
    return [
      { cx: 540, cy: 745, w: 620, h: 530, angle: -1.8 },
      { cx: 305, cy: 1320, w: 455, h: 490, angle: -3.0 },
      { cx: 775, cy: 1335, w: 455, h: 490, angle: 2.8 },
    ];
  }
  if (count === 4) {
    return [
      { cx: 305, cy: 765, w: 455, h: 505, angle: -2.6 },
      { cx: 775, cy: 780, w: 455, h: 505, angle: 2.4 },
      { cx: 305, cy: 1325, w: 455, h: 505, angle: 2.2 },
      { cx: 775, cy: 1315, w: 455, h: 505, angle: -2.5 },
    ];
  }
  if (count === 5) {
    return [
      { cx: 310, cy: 775, w: 445, h: 485, angle: -2.6 },
      { cx: 770, cy: 785, w: 445, h: 485, angle: 2.4 },
      { cx: 210, cy: 1315, w: 315, h: 390, angle: -2.8 },
      { cx: 540, cy: 1335, w: 315, h: 390, angle: 1.2 },
      { cx: 870, cy: 1315, w: 315, h: 390, angle: 2.8 },
    ];
  }
  return [
    { cx: 310, cy: 655, w: 430, h: 365, angle: -2.2 },
    { cx: 770, cy: 665, w: 430, h: 365, angle: 2.0 },
    { cx: 310, cy: 1045, w: 430, h: 365, angle: 1.8 },
    { cx: 770, cy: 1040, w: 430, h: 365, angle: -2.2 },
    { cx: 310, cy: 1435, w: 430, h: 365, angle: -2.0 },
    { cx: 770, cy: 1430, w: 430, h: 365, angle: 2.2 },
  ];
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Afbeelding laden mislukt"));
    img.src = src;
  });
}

function loadCorsTileImage(url, timeoutMs = 2600) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (img) => {
      if (settled) return;
      settled = true;
      resolve(img);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      clearTimeout(timer);
      done(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    img.src = url;
  });
}

export async function resolveRouteCityName(checkpoints) {
  if (!Array.isArray(checkpoints) || !checkpoints.length || navigator.onLine === false) return "";
  const first = checkpoints[0];
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
      first.lat
    )}&lon=${encodeURIComponent(first.lng)}&zoom=10&addressdetails=1`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return "";
    const data = await res.json();
    const addr = (data && data.address) || {};
    return String(
      addr.city || addr.town || addr.village || addr.municipality || addr.hamlet || ""
    ).trim();
  } catch {
    return "";
  }
}

async function drawSubtleRouteMapOverlay(ctx, W, H, checkpoints, tileUrl) {
  if (!Array.isArray(checkpoints) || !checkpoints.length || navigator.onLine === false) return;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  checkpoints.forEach((cp) => {
    if (typeof cp.lat === "number" && typeof cp.lng === "number") {
      if (cp.lat < minLat) minLat = cp.lat;
      if (cp.lat > maxLat) maxLat = cp.lat;
      if (cp.lng < minLng) minLng = cp.lng;
      if (cp.lng > maxLng) maxLng = cp.lng;
    }
  });
  if (!Number.isFinite(minLat)) return;

  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;

  let zoom = 15;
  for (let z = 16; z >= 12; z--) {
    const p1 = latLngToWorldPixel(maxLat, minLng, z);
    const p2 = latLngToWorldPixel(minLat, maxLng, z);
    if (Math.abs(p2.x - p1.x) <= W * 0.72 && Math.abs(p2.y - p1.y) <= H * 0.62) {
      zoom = z;
      break;
    }
  }

  const tileRenderSize = 320;
  const tileScale = tileRenderSize / 256;
  const centerPx = latLngToWorldPixel(centerLat, centerLng, zoom);
  const originWorldX = centerPx.x - W / (2 * tileScale);
  const originWorldY = centerPx.y - H / (2 * tileScale);

  const minTileX = Math.floor(originWorldX / 256);
  const maxTileX = Math.floor((originWorldX + W / tileScale) / 256);
  const minTileY = Math.floor(originWorldY / 256);
  const maxTileY = Math.floor((originWorldY + H / tileScale) / 256);

  const tileTemplate = tileUrl || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const maxTiles = Math.pow(2, zoom);
  const subdomains = ["a", "b", "c"];

  const jobs = [];
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      if (ty < 0 || ty >= maxTiles) continue;
      const wrappedX = ((tx % maxTiles) + maxTiles) % maxTiles;
      const sub = subdomains[Math.abs(tx + ty) % subdomains.length];
      const url = tileTemplate
        .replace("{s}", sub)
        .replace("{z}", String(zoom))
        .replace("{x}", String(wrappedX))
        .replace("{y}", String(ty));
      const dx = (tx * 256 - originWorldX) * tileScale;
      const dy = (ty * 256 - originWorldY) * tileScale;
      jobs.push(loadCorsTileImage(url).then((img) => ({ img, dx, dy })));
    }
  }

  const validTiles = (await Promise.all(jobs)).filter((t) => t.img);
  if (!validTiles.length) return;

  const mapCanvas = document.createElement("canvas");
  mapCanvas.width = W;
  mapCanvas.height = H;
  const mctx = mapCanvas.getContext("2d");
  validTiles.forEach(({ img, dx, dy }) => {
    mctx.drawImage(img, dx, dy, tileRenderSize + 1, tileRenderSize + 1);
  });

  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.globalCompositeOperation = "soft-light";
  ctx.drawImage(mapCanvas, 0, 0);
  ctx.globalAlpha = 0.1;
  ctx.globalCompositeOperation = "luminosity";
  ctx.drawImage(mapCanvas, 0, 0);
  ctx.restore();
}

function drawPolaroidFrame(ctx, img, slot) {
  const { cx, cy, w, h, angle } = slot;
  const pad = Math.round(w * 0.055);
  const bottomPad = Math.round(w * 0.175);
  const photoX = -w / 2 + pad;
  const photoY = -h / 2 + pad;
  const photoW = w - pad * 2;
  const photoH = h - pad - bottomPad;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angle * Math.PI) / 180);

  ctx.shadowColor = "rgba(15, 23, 42, 0.30)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 16;
  drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, 14);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  ctx.save();
  drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, 6);
  ctx.clip();
  const imgW = img.naturalWidth || img.width || 1;
  const imgH = img.naturalHeight || img.height || 1;
  const scale = Math.max(photoW / imgW, photoH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  ctx.drawImage(img, photoX + (photoW - drawW) / 2, photoY + (photoH - drawH) / 2, drawW, drawH);
  ctx.restore();

  drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, 6);
  ctx.strokeStyle = "rgba(15, 23, 42, 0.08)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function fitCenteredText(ctx, text, x, y, maxWidth, startSize, minSize, weight = 800) {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  ctx.font = `${weight} ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.fillText(text, x, y, maxWidth);
}

export async function buildStoryCollageBlob(opts) {
  const { teamName, score, route, photos, startedAt, completedAt, city, tileUrl } = opts;
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const theme = COLLAGE_THEMES[Math.floor(Math.random() * COLLAGE_THEMES.length)];

  const bgGrad = ctx.createLinearGradient(0, 0, W * 0.45, H);
  bgGrad.addColorStop(0, theme.top);
  bgGrad.addColorStop(1, theme.bottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  await drawSubtleRouteMapOverlay(ctx, W, H, (route && route.checkpoints) || [], tileUrl);

  const glowA = ctx.createRadialGradient(W * 0.85, H * 0.14, 20, W * 0.85, H * 0.14, 620);
  glowA.addColorStop(0, theme.glowA);
  glowA.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, W, H);

  const glowB = ctx.createRadialGradient(W * 0.12, H * 0.86, 20, W * 0.12, H * 0.86, 660);
  glowB.addColorStop(0, theme.glowB);
  glowB.addColorStop(1, "rgba(15, 23, 42, 0)");
  ctx.fillStyle = glowB;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
  ctx.font = '700 28px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText("GPS GAME", W / 2, 102);

  // Hierarchy #1: Team Name + Score
  ctx.fillStyle = "#ffffff";
  fitCenteredText(ctx, (teamName || "Ons Team").trim(), W / 2, 192, 940, 92, 48, 800);

  const scoreText = `${Number(score || 0).toLocaleString("nl-NL")} punten`;
  ctx.font = '800 54px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const pillW = Math.min(820, Math.max(380, ctx.measureText(scoreText).width + 112));
  const pillH = 104;
  const pillX = (W - pillW) / 2;
  const pillY = 268;

  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 999);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = theme.accent;
  fitCenteredText(ctx, scoreText, W / 2, pillY + pillH / 2 + 2, pillW - 60, 54, 34, 800);

  // Hierarchy #2: Polaroid Photos (1..6)
  const rawPhotos = (photos || []).slice(0, 6);
  const loadedImgs = [];
  for (let i = 0; i < rawPhotos.length; i++) {
    try {
      loadedImgs.push(await loadImageElement(rawPhotos[i].objectUrl));
    } catch {
      // Skip broken image
    }
  }

  if (loadedImgs.length > 0) {
    const slots = getPolaroidLayoutSlots(loadedImgs.length);
    loadedImgs.forEach((img, idx) => {
      if (slots[idx]) drawPolaroidFrame(ctx, img, slots[idx]);
    });
  } else {
    ctx.save();
    drawRoundedRectPath(ctx, 140, 640, 800, 640, 36);
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = '800 130px "Plus Jakarta Sans", sans-serif';
    ctx.fillText("🏆", W / 2, 875);
    fitCenteredText(ctx, "Route voltooid!", W / 2, 1065, 700, 64, 38, 800);
    const dur = formatPlayDuration(startedAt, completedAt);
    if (dur) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
      fitCenteredText(ctx, `Speeltijd: ${dur}`, W / 2, 1155, 700, 36, 26, 600);
    }
    ctx.restore();
  }

  // Hierarchy #3: Route Name + speeltijd · GPS Game · Stad
  ctx.fillStyle = "#ffffff";
  fitCenteredText(ctx, (route && route.title) || "GPS Ontdekkingstocht", W / 2, 1736, 940, 54, 32, 800);

  const playDur = formatPlayDuration(startedAt, completedAt);
  const resolvedCity = city || (await resolveRouteCityName((route && route.checkpoints) || []));
  const footerParts = [];
  if (playDur) footerParts.push(playDur);
  footerParts.push("GPS Game");
  if (resolvedCity) footerParts.push(resolvedCity);

  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  fitCenteredText(ctx, footerParts.join("  ·  "), W / 2, 1812, 920, 28, 20, 600);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Collage kon niet worden gemaakt."));
      },
      "image/jpeg",
      0.92
    );
  });
}

export function downloadBlobAsFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
