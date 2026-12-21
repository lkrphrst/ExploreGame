import {
  buildStoryCollageBlob,
  downloadBlobAsFile,
  resolveRouteCityName,
} from "./collage.js";
import { formatPlayDuration } from "./geo.js";
import {
  currentStorageRouteId,
  els,
  isDemoMode,
  pinnedRouteId,
  state,
} from "./state.js";
import { loadAllRoutePhotosFromDb } from "./storage.js";
import { showToast } from "./ui.js";

export function revokeCompletePhotoUrls() {
  state.completePhotos.forEach((item) => {
    if (item && item.objectUrl) URL.revokeObjectURL(item.objectUrl);
  });
  state.completePhotos = [];
}

function renderCompleteCarousel(photos) {
  els.completeCarouselTrack.innerHTML = "";
  els.completeCarouselDots.innerHTML = "";

  if (!photos || photos.length === 0) {
    els.completeCarouselWrap.classList.add("hidden");
    return;
  }

  els.completeCarouselTrack.classList.toggle("single-photo", photos.length === 1);

  photos.forEach((item, idx) => {
    const slide = document.createElement("div");
    slide.className = "polaroid-slide";
    const frame = document.createElement("div");
    frame.className = "polaroid-photo-frame";
    const img = document.createElement("img");
    img.src = item.objectUrl;
    img.alt = item.checkpointTitle ? `Foto bij ${item.checkpointTitle}` : `Teamfoto ${idx + 1}`;
    img.loading = "eager";
    frame.appendChild(img);
    slide.appendChild(frame);
    els.completeCarouselTrack.appendChild(slide);

    if (photos.length > 1) {
      const dot = document.createElement("span");
      dot.className = idx === 0 ? "carousel-dot active" : "carousel-dot";
      els.completeCarouselDots.appendChild(dot);
    }
  });

  els.completeCarouselDots.classList.toggle("hidden", photos.length <= 1);
  els.completeCarouselWrap.classList.remove("hidden");
  els.completeCarouselTrack.scrollLeft = 0;
}

export function syncCarouselActiveDot() {
  const dots = els.completeCarouselDots.querySelectorAll(".carousel-dot");
  const slides = els.completeCarouselTrack.querySelectorAll(".polaroid-slide");
  if (!dots.length || !slides.length) return;
  const trackCenter =
    els.completeCarouselTrack.scrollLeft + els.completeCarouselTrack.clientWidth / 2;
  let closestIdx = 0;
  let closestDist = Infinity;
  slides.forEach((slide, idx) => {
    const dist = Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - trackCenter);
    if (dist < closestDist) {
      closestDist = dist;
      closestIdx = idx;
    }
  });
  dots.forEach((dot, idx) => dot.classList.toggle("active", idx === closestIdx));
}

export async function handleShareCollageClick() {
  if (els.btnShareCollage.disabled) return;
  const origLabel = els.btnShareCollageLabel.textContent;
  els.btnShareCollage.disabled = true;
  els.btnShareCollageLabel.textContent = "Afbeelding maken…";

  try {
    const blob = await buildStoryCollageBlob({
      teamName: state.teamName,
      score: state.score,
      route: state.route,
      photos: state.completePhotos,
      startedAt: state.startedAt,
      completedAt: state.completedAt,
      city: state.routeCity,
      tileUrl: state.mapConfig && state.mapConfig.tileUrl,
    });
    const safeName = (state.teamName || "gps-game")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const filename = `${safeName || "gps-game"}-resultaat.jpg`;
    const file = new File([blob], filename, { type: "image/jpeg" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (err) {
        if (err && err.name !== "AbortError") {
          downloadBlobAsFile(blob, filename);
          showToast("Afbeelding opgeslagen!");
        }
      }
    } else {
      downloadBlobAsFile(blob, filename);
      showToast("Afbeelding opgeslagen!");
    }
  } catch {
    showToast("Delen mislukt. Probeer het opnieuw.");
  } finally {
    els.btnShareCollage.disabled = false;
    els.btnShareCollageLabel.textContent = origLabel;
  }
}

export async function showCompleteScreen({ teardown } = {}) {
  if (teardown) teardown();

  els.completeTeamName.textContent = state.teamName || "Route voltooid!";
  els.completeScoreNumber.textContent = state.score.toLocaleString("nl-NL");
  els.completeRouteName.textContent = (state.route && state.route.title) || "";

  const durationStr = formatPlayDuration(state.startedAt, state.completedAt);
  els.completeDurationSep.classList.toggle("hidden", !durationStr);
  els.completeDurationText.classList.toggle("hidden", !durationStr);
  els.completeDurationText.textContent = durationStr;

  const msg = (state.route && state.route.completionMessage) || "";
  els.completeMessage.textContent = msg;
  els.completeMessage.classList.toggle("hidden", !msg);

  els.completeCarouselWrap.classList.add("hidden");
  state.routeCity = "";
  resolveRouteCityName((state.route && state.route.checkpoints) || []).then((city) => {
    if (city) state.routeCity = city;
  });

  els.btnPlayAgain.classList.toggle("hidden", !isDemoMode);
  els.btnChooseOtherRoute.classList.toggle(
    "hidden",
    !isDemoMode || Boolean(pinnedRouteId) || state.availableRoutes.length <= 1
  );
  els.screenComplete.classList.remove("hidden");

  const stored = await loadAllRoutePhotosFromDb(currentStorageRouteId());
  if (els.screenComplete.classList.contains("hidden")) return;

  state.completePhotos = stored.map((rec) => ({
    blob: rec.blob,
    objectUrl: URL.createObjectURL(rec.blob),
    checkpointTitle: rec.checkpointTitle || "",
    index: rec.index ?? 0,
  }));
  renderCompleteCarousel(state.completePhotos);
}
