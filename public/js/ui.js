import { els, persistProgress, sessionToken, state } from "./state.js";
import { flushPendingSync } from "./storage.js";

let toastTimer = null;
let onResizeCallback = null;

const isInIframe = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();
let parentFullscreenActive = false;

export function renderScoreHud(animate = false) {
  els.hudScoreValue.textContent = `${state.score} pnt`;
  if (animate) {
    els.hudScorePill.classList.remove("bump");
    void els.hudScorePill.offsetWidth;
    els.hudScorePill.classList.add("bump");
    setTimeout(() => els.hudScorePill.classList.remove("bump"), 260);
  }
}

export function spawnPointsPopup(points) {
  if (!els.pointsFloatLayer || points <= 0) return;
  const pop = document.createElement("div");
  pop.className = "points-float-pop";
  pop.textContent = `+${points}`;
  els.pointsFloatLayer.appendChild(pop);
  setTimeout(() => pop.remove(), 1250);
}

export function addScore(points) {
  const amount = Math.max(0, Math.round(Number(points) || 0));
  if (amount <= 0) return;
  state.score += amount;
  persistProgress();
  renderScoreHud(true);
  spawnPointsPopup(amount);
}

export function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2800);
}

export function showGpsError(title, message) {
  els.gpsErrorTitle.textContent = title;
  els.gpsErrorMessage.textContent = message;
  els.gpsErrorBanner.classList.remove("hidden");
}

export function hideGpsError() {
  els.gpsErrorBanner.classList.add("hidden");
}

export function updateOfflineBanner() {
  const isOffline = navigator.onLine === false;
  if (els.offlineBanner) els.offlineBanner.classList.toggle("hidden", !isOffline);
  if (isOffline) {
    state.wasOffline = true;
  } else if (state.wasOffline) {
    state.wasOffline = false;
    showToast("Verbinding hersteld");
    flushPendingSync(sessionToken);
  }
}

export function initOfflineBuffer() {
  updateOfflineBanner();
  window.addEventListener("online", updateOfflineBanner);
  window.addEventListener("offline", updateOfflineBanner);
}

export function detectInAppBrowser() {
  const ua = navigator.userAgent || "";
  const isKnownInApp = /WhatsApp|FBAN|FBAV|Instagram|Line\/|LinkedInApp|Snapchat|GSA\/|Outlook/i.test(
    ua
  );
  const isIosWebView = /iPhone|iPad|iPod/i.test(ua) && !/Safari/i.test(ua);
  if (els.inappBanner) {
    els.inappBanner.classList.toggle("hidden", !(isKnownInApp || isIosWebView));
  }
}

function supportsNativeFullscreen() {
  const el = document.documentElement;
  return Boolean(
    (document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
      (el.requestFullscreen || el.webkitRequestFullscreen)
  );
}

function isNativeFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function isAnyFullscreen() {
  return isNativeFullscreen() || parentFullscreenActive;
}

export function enterFullscreenIfSupported() {
  if (isAnyFullscreen()) return;
  if (supportsNativeFullscreen()) {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {});
        return;
      }
      if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Ignore
    }
  }
  if (isInIframe) {
    window.parent.postMessage({ type: "explore-toggle-fullscreen", active: true }, "*");
  }
}

function syncFullscreenButtons() {
  const active = isAnyFullscreen();
  [els.btnFullscreenTop, els.btnFullscreenStart].forEach((btn) => {
    if (!btn) return;
    const expandIcon = btn.querySelector(".icon-expand");
    const compressIcon = btn.querySelector(".icon-compress");
    if (expandIcon) expandIcon.classList.toggle("hidden", active);
    if (compressIcon) compressIcon.classList.toggle("hidden", !active);
    btn.title = active ? "Volledig scherm sluiten" : "Volledig scherm";
    btn.setAttribute("aria-label", btn.title);
  });
  if (onResizeCallback) setTimeout(onResizeCallback, 120);
}

export function initFullscreenControls({ onResize } = {}) {
  onResizeCallback = onResize || null;
  if (supportsNativeFullscreen() || isInIframe) {
    els.btnFullscreenTop.classList.remove("hidden");
    els.btnFullscreenStart.classList.remove("hidden");
  }
  document.addEventListener("fullscreenchange", syncFullscreenButtons);
  document.addEventListener("webkitfullscreenchange", syncFullscreenButtons);
  window.addEventListener("message", (event) => {
    if (!event.data || event.data.type !== "explore-fullscreen-state") return;
    parentFullscreenActive = Boolean(event.data.active);
    syncFullscreenButtons();
  });
  window.addEventListener("resize", () => {
    if (onResizeCallback) onResizeCallback();
  });
}

export async function toggleFullscreen() {
  if (parentFullscreenActive) {
    window.parent.postMessage({ type: "explore-toggle-fullscreen", active: false }, "*");
    return;
  }
  if (isNativeFullscreen()) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch {
      // Ignore
    }
    return;
  }
  if (supportsNativeFullscreen()) {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        return;
      }
      if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Fall through
    }
  }
  if (isInIframe) {
    window.parent.postMessage({ type: "explore-toggle-fullscreen", active: true }, "*");
  }
}
