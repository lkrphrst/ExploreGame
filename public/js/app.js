import {
  closeExerciseModal,
  completeCurrentCheckpoint,
  openExerciseModal,
  refreshLocationChallengeDistance,
  resetExerciseState,
  setOnRouteComplete,
  triggerManualLocationFound,
  updateCompleteButtonState,
} from "./challenges/exercise-modal.js";
import {
  handleShareCollageClick,
  revokeCompletePhotoUrls,
  showCompleteScreen,
  syncCarouselActiveDot,
} from "./complete.js";
import {
  applyRouteDirection,
  computeRouteStats,
  formatDistance,
  formatDurationDutch,
  haversineMeters,
} from "./geo.js";
import {
  evaluateDriftFailsafes,
  renderHud,
  resetDriftTimers,
  setOnPositionUpdate,
  startDriftMonitor,
  startGpsTracking,
  stopDriftMonitor,
  stopGpsTracking,
  triggerManualCheckpointArrival,
  updateUserPosition,
} from "./gps.js";
import {
  clearUserLayers,
  fitTargetAndUser,
  getMap,
  initMap,
  invalidateMapSize,
  requestCompassPermissionIfNeeded,
  setMapView,
  startCompassTracking,
  stopCompassTracking,
} from "./map.js";
import {
  START_PROXIMITY_WARN_METERS,
  currentCheckpoint,
  currentStorageRouteId,
  els,
  isDemoMode,
  isReverseMode,
  persistProgress,
  pinnedRouteId,
  state,
} from "./state.js";
import {
  clearProgress,
  clearRoutePhotosFromDb,
  loadProgress,
} from "./storage.js";
import {
  detectInAppBrowser,
  enterFullscreenIfSupported,
  hideGpsError,
  initFullscreenControls,
  initOfflineBuffer,
  renderScoreHud,
  showToast,
  toggleFullscreen,
} from "./ui.js";

function teardownActiveSession() {
  stopGpsTracking();
  stopCompassTracking();
  stopDriftMonitor();
  resetDriftTimers();
  resetExerciseState();
  revokeCompletePhotoUrls();
  els.hudTop.classList.add("hidden");
  els.hudBottom.classList.add("hidden");
  els.mapControls.classList.add("hidden");
  els.demoBar.classList.add("hidden");
  hideGpsError();
}

function openCompleteView() {
  showCompleteScreen({ teardown: teardownActiveSession });
}

function enterActiveNavigation() {
  state.started = true;
  if (!state.startedAt) {
    state.startedAt = Date.now();
    persistProgress();
  }
  els.screenStart.classList.add("hidden");
  els.screenComplete.classList.add("hidden");
  els.hudTop.classList.remove("hidden");
  els.btnResetTop.classList.toggle("hidden", !isDemoMode);
  els.hudBottom.classList.remove("hidden");
  els.mapControls.classList.remove("hidden");

  renderScoreHud(false);
  resetDriftTimers();
  renderHud();
  startGpsTracking();
  startCompassTracking();
  startDriftMonitor();

  setTimeout(() => {
    invalidateMapSize();
    fitTargetAndUser();
  }, 100);
}

function returnToStartScreen() {
  teardownActiveSession();
  state.started = false;
  state.completed = false;
  state.userPos = null;
  state.arrivedForIndex = null;
  state.hasAutoFittedInitial = false;
  clearUserLayers();
  els.screenComplete.classList.add("hidden");
  els.screenStart.classList.remove("hidden");
  loadSelectedRoute(state.routeId, { showCompleteIfDone: false });
}

function restartRoute() {
  if (!isDemoMode) return;
  const rid = currentStorageRouteId();
  clearProgress(rid);
  clearRoutePhotosFromDb(rid);
  revokeCompletePhotoUrls();
  resetExerciseState();
  state.currentIndex = 0;
  state.score = 0;
  state.startedAt = Date.now();
  state.completedAt = null;
  state.completed = false;
  state.arrivedForIndex = null;
  state.exerciseStartedForIndex = null;
  state.hasAutoFittedInitial = false;
  closeExerciseModal();
  enterActiveNavigation();
  showToast("Route opnieuw gestart");
}

function renderStartStats(checkpoints) {
  if (!checkpoints || checkpoints.length === 0) {
    els.startStats.classList.add("hidden");
    return;
  }
  const { estKm, totalMinutes } = computeRouteStats(checkpoints);
  els.statDistance.textContent =
    estKm < 0.1 ? "<0,1 km" : `~${estKm.toFixed(1).replace(".", ",")} km`;
  els.statDuration.textContent = formatDurationDutch(totalMinutes);
  els.statStops.textContent = String(checkpoints.length);
  els.startStats.classList.remove("hidden");
}

function validateTeamName() {
  const name = (els.teamNameInput.value || "").trim();
  if (!name) {
    els.teamNameError.classList.remove("hidden");
    els.teamNameInput.focus();
    return false;
  }
  els.teamNameError.classList.add("hidden");
  state.teamName = name;
  persistProgress();
  return true;
}

function handleStartRouteClick(isResume = false) {
  if (!validateTeamName()) return;
  enterFullscreenIfSupported();
  requestCompassPermissionIfNeeded();
  els.startFarConfirm.classList.add("hidden");

  const firstStop = state.route && state.route.checkpoints && state.route.checkpoints[0];
  if (isResume || isDemoMode || !firstStop || !("geolocation" in navigator)) {
    enterActiveNavigation();
    return;
  }

  const origLabel = els.btnStart.textContent;
  els.btnStart.disabled = true;
  els.btnStart.textContent = "Locatie controleren…";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      els.btnStart.disabled = false;
      els.btnStart.textContent = origLabel;
      const dist = haversineMeters(
        pos.coords.latitude,
        pos.coords.longitude,
        firstStop.lat,
        firstStop.lng
      );
      state.userPos = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      };
      if (dist > START_PROXIMITY_WARN_METERS) {
        els.startFarMessage.textContent = `Je bent nog ${formatDistance(
          dist
        )} van het startpunt (${firstStop.title}). Weet je zeker dat je de route nu al wilt starten?`;
        els.startFarConfirm.classList.remove("hidden");
        return;
      }
      enterActiveNavigation();
    },
    () => {
      els.btnStart.disabled = false;
      els.btnStart.textContent = origLabel;
      enterActiveNavigation();
    },
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 }
  );
}

function formatRouteOptionLabel(item) {
  const cleanId = item.id.replace(/^route[-_]/i, "").replace(/[-_]+/g, " ");
  const prettyId = cleanId.charAt(0).toUpperCase() + cleanId.slice(1);
  const stops = `${item.checkpointCount} ${item.checkpointCount === 1 ? "punt" : "punten"}`;
  if (item.title && item.title.toLowerCase() !== prettyId.toLowerCase()) {
    return `${prettyId} — ${item.title} (${stops})`;
  }
  return `${prettyId} (${stops})`;
}

async function loadSelectedRoute(routeId, options = { showCompleteIfDone: true }) {
  const query = routeId ? `?route=${encodeURIComponent(routeId)}` : "";
  try {
    const res = await fetch(`/api/route${query}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const loadedRoute = await res.json();
    loadedRoute.checkpoints = applyRouteDirection(loadedRoute.checkpoints, isReverseMode);
    state.route = loadedRoute;
    state.routeId = state.route.id || routeId;
  } catch {
    els.startTitle.textContent = "Route laden mislukt";
    els.startDescription.textContent = "Vernieuw de pagina of controleer je internetverbinding.";
    els.startFormBody.classList.add("hidden");
    els.startStats.classList.add("hidden");
    return;
  }

  const checkpoints = state.route.checkpoints || [];
  els.startTitle.textContent = state.route.title || "GPS-route";
  els.startDescription.textContent = state.route.description || "";
  renderStartStats(checkpoints);
  els.startFarConfirm.classList.add("hidden");
  els.teamNameError.classList.add("hidden");

  const demoClickHandler = (lat, lng) => updateUserPosition(lat, lng, 5);
  if (checkpoints.length === 0) {
    els.startEmpty.classList.remove("hidden");
    els.startFormBody.classList.add("hidden");
    if (!getMap()) initMap(52.3702, 4.8952, { onDemoMapClick: demoClickHandler });
    return;
  }

  els.startEmpty.classList.add("hidden");
  if (!getMap()) initMap(checkpoints[0].lat, checkpoints[0].lng, { onDemoMapClick: demoClickHandler });
  else setMapView(checkpoints[0].lat, checkpoints[0].lng, 15);

  const saved = loadProgress(state.route, currentStorageRouteId());
  state.currentIndex = saved.currentIndex;
  state.completed = saved.completed;
  state.score = saved.score;
  state.teamName = saved.teamName || "";
  state.startedAt = saved.startedAt || null;
  state.completedAt = saved.completedAt || null;
  els.teamNameInput.value = state.teamName;
  state.arrivedForIndex = null;
  state.exerciseStartedForIndex = null;
  state.hasAutoFittedInitial = false;
  renderScoreHud(false);

  els.startFormBody.classList.remove("hidden");
  els.btnStart.classList.remove("hidden");
  els.btnResume.classList.add("hidden");
  els.btnRestartFromStart.classList.add("hidden");

  if (saved.completed) {
    if (options.showCompleteIfDone) {
      openCompleteView();
      return;
    }
    els.btnStart.textContent = isDemoMode ? "Route opnieuw spelen" : "Bekijk resultaat";
  } else if (saved.currentIndex > 0) {
    els.btnStart.classList.add("hidden");
    els.btnResume.textContent = `Verdergaan (Punt ${saved.currentIndex + 1} van ${checkpoints.length})`;
    els.btnResume.classList.remove("hidden");
    els.btnRestartFromStart.classList.toggle("hidden", !isDemoMode);
  } else {
    els.btnStart.textContent = "Start route";
  }
}

async function fetchMapConfig() {
  try {
    const res = await fetch("/api/config", { cache: "no-store" });
    if (!res.ok) return;
    const cfg = await res.json();
    if (cfg && cfg.tileUrl) state.mapConfig = cfg;
  } catch {
    // Keep OSM fallback
  }
}

async function bootstrap() {
  await fetchMapConfig();

  if (isDemoMode && !pinnedRouteId) {
    try {
      const listRes = await fetch("/api/routes", { cache: "no-store" });
      if (listRes.ok) {
        const summary = await listRes.json();
        state.availableRoutes = summary.routes || [];
        state.routeId =
          summary.defaultRoute || (state.availableRoutes[0] && state.availableRoutes[0].id) || "";

        if (state.availableRoutes.length > 1) {
          els.routePicker.innerHTML = "";
          state.availableRoutes.forEach((item) => {
            const opt = document.createElement("option");
            opt.value = item.id;
            opt.textContent = formatRouteOptionLabel(item);
            if (item.id === state.routeId) opt.selected = true;
            els.routePicker.appendChild(opt);
          });
          els.routePickerWrap.classList.remove("hidden");
        }
      }
    } catch {
      // Fall back to /api/route default
    }
  }

  await loadSelectedRoute(state.routeId, { showCompleteIfDone: true });
}

function wireEventListeners() {
  els.routePicker.addEventListener("change", () => {
    loadSelectedRoute(els.routePicker.value, { showCompleteIfDone: false });
  });

  els.teamNameInput.addEventListener("input", () => {
    if (els.teamNameInput.value.trim()) els.teamNameError.classList.add("hidden");
  });

  els.btnStartFarCancel.addEventListener("click", () => els.startFarConfirm.classList.add("hidden"));

  els.btnStartFarConfirm.addEventListener("click", () => {
    els.startFarConfirm.classList.add("hidden");
    enterFullscreenIfSupported();
    requestCompassPermissionIfNeeded();
    enterActiveNavigation();
  });

  els.btnStart.addEventListener("click", () => {
    if (state.completed) {
      if (isDemoMode) restartRoute();
      else {
        els.screenStart.classList.add("hidden");
        openCompleteView();
      }
      return;
    }
    handleStartRouteClick(false);
  });

  els.btnResume.addEventListener("click", () => handleStartRouteClick(true));
  els.btnRestartFromStart.addEventListener("click", restartRoute);
  els.btnRetryGps.addEventListener("click", startGpsTracking);

  els.btnCenterUser.addEventListener("click", () => {
    if (state.userPos && getMap()) setMapView(state.userPos.lat, state.userPos.lng, 17, true);
    else showToast("Wachten op je GPS-locatie…");
  });

  els.btnCenterTarget.addEventListener("click", fitTargetAndUser);

  els.btnOpenExercise.addEventListener("click", () => {
    state.exerciseStartedForIndex = state.currentIndex;
    els.targetTimerNotice.classList.add("hidden");
    els.btnOpenExercise.textContent = "Opdracht openen";
    openExerciseModal(false);
    evaluateDriftFailsafes();
  });

  if (els.btnGpsDriftArrive) {
    els.btnGpsDriftArrive.addEventListener("click", triggerManualCheckpointArrival);
  }
  if (els.btnLocationDriftFound) {
    els.btnLocationDriftFound.addEventListener("click", triggerManualLocationFound);
  }

  els.btnCloseExercise.addEventListener("click", closeExerciseModal);
  els.btnPeekMap.addEventListener("click", closeExerciseModal);
  els.btnCompleteExercise.addEventListener("click", () => completeCurrentCheckpoint(false));

  els.btnSkipExercise.addEventListener("click", () => {
    els.btnSkipExercise.classList.add("hidden");
    els.skipConfirmBox.classList.remove("hidden");
  });

  els.btnSkipCancel.addEventListener("click", () => {
    els.skipConfirmBox.classList.add("hidden");
    updateCompleteButtonState();
  });

  els.btnSkipConfirm.addEventListener("click", () => {
    els.skipConfirmBox.classList.add("hidden");
    completeCurrentCheckpoint(true);
  });

  els.btnSkipAfterTimeout.addEventListener("click", () => completeCurrentCheckpoint(true));
  els.btnFullscreenTop.addEventListener("click", toggleFullscreen);
  els.btnFullscreenStart.addEventListener("click", toggleFullscreen);

  els.btnResetTop.addEventListener("click", () => {
    if (window.confirm("Weet je zeker dat je de route vanaf punt 1 opnieuw wilt starten?")) {
      restartRoute();
    }
  });

  els.btnPlayAgain.addEventListener("click", restartRoute);
  els.btnChooseOtherRoute.addEventListener("click", returnToStartScreen);
  if (els.btnShareCollage) els.btnShareCollage.addEventListener("click", handleShareCollageClick);
  if (els.completeCarouselTrack) {
    els.completeCarouselTrack.addEventListener("scroll", syncCarouselActiveDot, { passive: true });
  }

  els.btnDemoArrive.addEventListener("click", () => {
    const target = currentCheckpoint();
    if (!target) return;
    updateUserPosition(target.lat, target.lng, 5);
    setMapView(target.lat, target.lng, 17, true);
  });

  els.btnDemoPhotoSpot.addEventListener("click", () => {
    const target = currentCheckpoint();
    if (
      !target ||
      typeof target.targetLocationLat !== "number" ||
      typeof target.targetLocationLng !== "number"
    ) {
      return;
    }
    updateUserPosition(target.targetLocationLat, target.targetLocationLng, 3);
    setMapView(target.targetLocationLat, target.targetLocationLng, 18, true);
  });
}

setOnPositionUpdate(refreshLocationChallengeDistance);
setOnRouteComplete(openCompleteView);
detectInAppBrowser();
initFullscreenControls({ onResize: invalidateMapSize });
initOfflineBuffer();
wireEventListeners();
bootstrap();
