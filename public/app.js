(() => {
  "use strict";

  const STORAGE_PREFIX = "explore_game_progress_v1:";
  const urlParams = new URLSearchParams(window.location.search);
  const isDemoMode = urlParams.get("demo") === "1";
  const pinnedRouteId = (urlParams.get("route") || "").trim();

  const state = {
    availableRoutes: [],
    routeId: pinnedRouteId,
    route: null,
    currentIndex: 0,
    started: false,
    completed: false,
    userPos: null, // { lat, lng, accuracy }
    watchId: null,
    arrivedForIndex: null,
    autoOpenedForIndex: null,
    hasAutoFittedInitial: false,
  };

  // DOM references
  const els = {
    hudTop: document.getElementById("hud-top"),
    hudStepLabel: document.getElementById("hud-step-label"),
    hudGpsStatus: document.getElementById("hud-gps-status"),
    hudProgressFill: document.getElementById("hud-progress-fill"),
    btnFullscreenTop: document.getElementById("btn-fullscreen-top"),
    btnFullscreenStart: document.getElementById("btn-fullscreen-start"),
    btnResetTop: document.getElementById("btn-reset-top"),
    demoBar: document.getElementById("demo-bar"),
    btnDemoArrive: document.getElementById("btn-demo-arrive"),
    mapControls: document.getElementById("map-controls"),
    btnCenterUser: document.getElementById("btn-center-user"),
    btnCenterTarget: document.getElementById("btn-center-target"),
    gpsErrorBanner: document.getElementById("gps-error-banner"),
    gpsErrorTitle: document.getElementById("gps-error-title"),
    gpsErrorMessage: document.getElementById("gps-error-message"),
    btnRetryGps: document.getElementById("btn-retry-gps"),
    hudBottom: document.getElementById("hud-bottom"),
    targetCard: document.getElementById("target-card"),
    targetTitle: document.getElementById("target-title"),
    distancePill: document.getElementById("distance-pill"),
    targetHint: document.getElementById("target-hint"),
    btnOpenExercise: document.getElementById("btn-open-exercise"),
    toast: document.getElementById("toast"),
    screenStart: document.getElementById("screen-start"),
    startStopsBadge: document.getElementById("start-stops-badge"),
    startTitle: document.getElementById("start-title"),
    startDescription: document.getElementById("start-description"),
    routePickerWrap: document.getElementById("route-picker-wrap"),
    routePicker: document.getElementById("route-picker"),
    startEmpty: document.getElementById("start-empty"),
    startActions: document.getElementById("start-actions"),
    btnStart: document.getElementById("btn-start"),
    btnResume: document.getElementById("btn-resume"),
    btnRestartFromStart: document.getElementById("btn-restart-from-start"),
    modalExercise: document.getElementById("modal-exercise"),
    exerciseBadge: document.getElementById("exercise-badge"),
    exerciseTitle: document.getElementById("exercise-title"),
    exerciseBody: document.getElementById("exercise-body"),
    btnCloseExercise: document.getElementById("btn-close-exercise"),
    btnCompleteExercise: document.getElementById("btn-complete-exercise"),
    screenComplete: document.getElementById("screen-complete"),
    completeMessage: document.getElementById("complete-message"),
    completeList: document.getElementById("complete-list"),
    btnPlayAgain: document.getElementById("btn-play-again"),
    btnChooseOtherRoute: document.getElementById("btn-choose-other-route"),
  };

  // Leaflet map & layers
  let map = null;
  let userMarker = null;
  let userAccuracyCircle = null;
  let targetMarker = null;
  let targetRadiusCircle = null;
  let completedLayerGroup = null;
  let toastTimer = null;

  // --- Utilities ---

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function formatDistance(meters) {
    if (meters == null || Number.isNaN(meters)) return "-- m";
    if (meters < 1000) return `${Math.round(meters)} m`;
    return `${(meters / 1000).toFixed(2)} km`;
  }

  function routeSignature(route) {
    return (route.checkpoints || []).map((c) => c.id).join("|");
  }

  function storageKeyFor(routeId) {
    return `${STORAGE_PREFIX}${routeId || "default"}`;
  }

  function loadProgress(route) {
    try {
      const raw = localStorage.getItem(storageKeyFor(route.id || state.routeId));
      if (!raw) return { currentIndex: 0, completed: false };
      const parsed = JSON.parse(raw);
      if (parsed.signature !== routeSignature(route)) {
        return { currentIndex: 0, completed: false };
      }
      const total = route.checkpoints.length;
      if (parsed.completed) {
        return { currentIndex: total, completed: true };
      }
      const idx = Math.max(0, Math.min(Number(parsed.currentIndex) || 0, total - 1));
      return { currentIndex: idx, completed: false };
    } catch {
      return { currentIndex: 0, completed: false };
    }
  }

  function saveProgress() {
    if (!state.route) return;
    try {
      localStorage.setItem(
        storageKeyFor(state.route.id || state.routeId),
        JSON.stringify({
          signature: routeSignature(state.route),
          currentIndex: state.currentIndex,
          completed: state.completed,
        })
      );
    } catch {
      // Ignore storage errors inside restricted iframes
    }
  }

  function clearProgress() {
    try {
      localStorage.removeItem(storageKeyFor(state.route ? state.route.id : state.routeId));
    } catch {
      // Ignore
    }
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 2800);
  }

  function currentCheckpoint() {
    if (!state.route || !state.route.checkpoints.length) return null;
    return state.route.checkpoints[state.currentIndex] || null;
  }

  // --- Map Initialization & Rendering ---

  function initMap(initialLat, initialLng) {
    map = L.map("map", {
      zoomControl: false,
      attributionControl: true,
    }).setView([initialLat, initialLng], 15);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    completedLayerGroup = L.layerGroup().addTo(map);

    if (isDemoMode) {
      map.on("click", (e) => {
        if (!state.started || state.completed) return;
        updateUserPosition(e.latlng.lat, e.latlng.lng, 5);
      });
    }
  }

  function renderCheckpointsOnMap() {
    if (!map || !state.route) return;

    completedLayerGroup.clearLayers();
    if (targetMarker) {
      map.removeLayer(targetMarker);
      targetMarker = null;
    }
    if (targetRadiusCircle) {
      map.removeLayer(targetRadiusCircle);
      targetRadiusCircle = null;
    }

    // Show completed stops in green
    for (let i = 0; i < state.currentIndex; i++) {
      const cp = state.route.checkpoints[i];
      if (!cp) continue;
      const doneIcon = L.divIcon({
        className: "",
        html: `<div class="done-pin" title="${escapeHtml(cp.title)}">&#10003;</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([cp.lat, cp.lng], { icon: doneIcon, interactive: false }).addTo(completedLayerGroup);
    }

    // Show ONLY the current target checkpoint
    const target = currentCheckpoint();
    if (!target || state.completed) return;

    const isArrived = state.arrivedForIndex === state.currentIndex;
    const pinIcon = L.divIcon({
      className: "",
      html: `<div class="target-pin ${isArrived ? "arrived" : ""}"><span>${state.currentIndex + 1}</span></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 34],
    });

    targetMarker = L.marker([target.lat, target.lng], { icon: pinIcon }).addTo(map);
    targetRadiusCircle = L.circle([target.lat, target.lng], {
      radius: target.radius,
      color: isArrived ? "#16a34a" : "#ef4444",
      weight: 2,
      dashArray: isArrived ? null : "6 6",
      fillColor: isArrived ? "#22c55e" : "#ef4444",
      fillOpacity: 0.14,
    }).addTo(map);
  }

  function renderUserOnMap() {
    if (!map || !state.userPos) return;
    const { lat, lng, accuracy } = state.userPos;

    if (!userMarker) {
      const userIcon = L.divIcon({
        className: "",
        html: `<div class="user-dot-wrap"><div class="user-dot-pulse"></div><div class="user-dot-core"></div></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      userMarker = L.marker([lat, lng], { icon: userIcon, zIndexOffset: 1000 }).addTo(map);
    } else {
      userMarker.setLatLng([lat, lng]);
    }

    const clampedAccuracy = Math.min(Math.max(accuracy || 15, 5), 120);
    if (!userAccuracyCircle) {
      userAccuracyCircle = L.circle([lat, lng], {
        radius: clampedAccuracy,
        color: "#2563eb",
        weight: 1,
        fillColor: "#3b82f6",
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(map);
    } else {
      userAccuracyCircle.setLatLng([lat, lng]);
      userAccuracyCircle.setRadius(clampedAccuracy);
    }
  }

  function fitTargetAndUser() {
    const target = currentCheckpoint();
    if (!map || !target) return;

    if (state.userPos) {
      const bounds = L.latLngBounds(
        [state.userPos.lat, state.userPos.lng],
        [target.lat, target.lng]
      );
      map.fitBounds(bounds.pad(0.32), { maxZoom: 17, animate: true });
    } else {
      map.setView([target.lat, target.lng], 16, { animate: true });
    }
  }

  // --- Geolocation & Arrival Logic ---

  function startGpsTracking() {
    hideGpsError();

    if (isDemoMode) {
      els.demoBar.classList.remove("hidden");
      els.hudGpsStatus.textContent = "Simulated GPS";
      els.hudGpsStatus.className = "gps-badge demo";

      // Place initial simulated user ~120m south of first checkpoint
      const target = currentCheckpoint();
      if (target && !state.userPos) {
        updateUserPosition(target.lat - 0.0011, target.lng - 0.0005, 5);
        fitTargetAndUser();
      }
      return;
    }

    if (!("geolocation" in navigator)) {
      showGpsError(
        "GPS not supported",
        "Your browser does not support location services. Please try a modern mobile browser."
      );
      return;
    }

    stopGpsTracking();
    els.hudGpsStatus.textContent = "Locating…";
    els.hudGpsStatus.className = "gps-badge";

    state.watchId = navigator.geolocation.watchPosition(
      (position) => {
        hideGpsError();
        els.hudGpsStatus.textContent = "GPS Live";
        els.hudGpsStatus.className = "gps-badge live";
        updateUserPosition(
          position.coords.latitude,
          position.coords.longitude,
          position.coords.accuracy
        );
      },
      (err) => {
        let title = "Location error";
        let msg = "Unable to determine your GPS location. Please try again.";
        if (err.code === err.PERMISSION_DENIED) {
          title = "Location permission blocked";
          msg =
            "Allow location access in your browser settings and ensure this page is loaded over HTTPS (and embedded with allow=\"geolocation\").";
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          title = "GPS signal unavailable";
          msg = "Move to an area with clearer sky view or enable location services on your device.";
        } else if (err.code === err.TIMEOUT) {
          title = "Location request timed out";
          msg = "Taking longer than expected to find your GPS signal. Tap Retry.";
        }
        els.hudGpsStatus.textContent = "GPS Off";
        els.hudGpsStatus.className = "gps-badge";
        showGpsError(title, msg);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      }
    );
  }

  function stopGpsTracking() {
    if (state.watchId !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(state.watchId);
      state.watchId = null;
    }
  }

  function updateUserPosition(lat, lng, accuracy) {
    state.userPos = { lat, lng, accuracy };
    renderUserOnMap();

    if (!state.hasAutoFittedInitial) {
      state.hasAutoFittedInitial = true;
      fitTargetAndUser();
    }

    evaluateArrival();
  }

  function evaluateArrival() {
    const target = currentCheckpoint();
    if (!target || state.completed || !state.started) return;

    if (!state.userPos) {
      els.distancePill.textContent = "-- m";
      return;
    }

    const distance = haversineMeters(
      state.userPos.lat,
      state.userPos.lng,
      target.lat,
      target.lng
    );
    const insideZone = distance <= target.radius;

    if (insideZone) {
      const newlyArrived = state.arrivedForIndex !== state.currentIndex;
      state.arrivedForIndex = state.currentIndex;

      els.distancePill.textContent = "Arrived!";
      els.targetCard.classList.add("arrived");
      els.targetHint.textContent = "You are inside the checkpoint zone. Complete the exercise to continue.";
      els.btnOpenExercise.classList.remove("hidden");

      if (newlyArrived) {
        renderCheckpointsOnMap();
        if (navigator.vibrate) {
          try {
            navigator.vibrate([120, 60, 120]);
          } catch {
            // Ignore
          }
        }
      }

      if (state.autoOpenedForIndex !== state.currentIndex) {
        state.autoOpenedForIndex = state.currentIndex;
        openExerciseModal();
      }
    } else {
      els.distancePill.textContent = `${formatDistance(distance)} away`;
      if (state.arrivedForIndex === state.currentIndex) {
        // Keep exercise unlocked once they've reached this stop, or show live distance
        els.targetHint.textContent = "You unlocked this stop's exercise. Tap below whenever you're ready.";
      } else {
        els.targetCard.classList.remove("arrived");
        els.targetHint.textContent = `Walk within ${target.radius} m of the marked zone to unlock the exercise.`;
        els.btnOpenExercise.classList.add("hidden");
      }
    }
  }

  // --- UI Flow Transitions ---

  function showGpsError(title, message) {
    els.gpsErrorTitle.textContent = title;
    els.gpsErrorMessage.textContent = message;
    els.gpsErrorBanner.classList.remove("hidden");
  }

  function hideGpsError() {
    els.gpsErrorBanner.classList.add("hidden");
  }

  function renderHud() {
    const total = state.route.checkpoints.length;
    const target = currentCheckpoint();
    if (!target) return;

    els.hudStepLabel.textContent = `Stop ${state.currentIndex + 1} of ${total}`;
    const pct = Math.round((state.currentIndex / total) * 100);
    els.hudProgressFill.style.width = `${pct}%`;

    els.targetTitle.textContent = target.title;
    els.targetCard.classList.toggle("arrived", state.arrivedForIndex === state.currentIndex);
    els.btnOpenExercise.classList.toggle("hidden", state.arrivedForIndex !== state.currentIndex);

    renderCheckpointsOnMap();
    evaluateArrival();
  }

  function enterActiveNavigation() {
    state.started = true;
    els.screenStart.classList.add("hidden");
    els.screenComplete.classList.add("hidden");
    els.hudTop.classList.remove("hidden");
    els.hudBottom.classList.remove("hidden");
    els.mapControls.classList.remove("hidden");

    renderHud();
    startGpsTracking();

    // Ensure Leaflet recalculates size cleanly inside iframes
    setTimeout(() => {
      if (map) {
        map.invalidateSize();
        fitTargetAndUser();
      }
    }, 100);
  }

  function openExerciseModal() {
    const target = currentCheckpoint();
    if (!target) return;
    const total = state.route.checkpoints.length;

    els.exerciseBadge.textContent = `Arrived · Stop ${state.currentIndex + 1} of ${total}`;
    els.exerciseTitle.textContent = target.title;
    els.exerciseBody.textContent =
      target.exercise || "You arrived at this location! Tap Complete to receive the next GPS point.";
    els.modalExercise.classList.remove("hidden");
  }

  function closeExerciseModal() {
    els.modalExercise.classList.add("hidden");
  }

  function completeCurrentCheckpoint() {
    closeExerciseModal();
    const total = state.route.checkpoints.length;

    if (state.currentIndex + 1 >= total) {
      state.currentIndex = total;
      state.completed = true;
      saveProgress();
      showCompleteScreen();
      return;
    }

    state.currentIndex += 1;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    saveProgress();
    renderHud();
    fitTargetAndUser();
    showToast(`Next GPS point unlocked (${state.currentIndex + 1} of ${total})`);
  }

  function showCompleteScreen() {
    stopGpsTracking();
    els.hudTop.classList.add("hidden");
    els.hudBottom.classList.add("hidden");
    els.mapControls.classList.add("hidden");
    els.demoBar.classList.add("hidden");
    hideGpsError();

    els.completeMessage.textContent =
      state.route.completionMessage || "You visited every checkpoint and completed the route.";
    els.completeList.innerHTML = "";

    state.route.checkpoints.forEach((cp) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="check-dot">&#10003;</span><span>${escapeHtml(cp.title)}</span>`;
      els.completeList.appendChild(li);
    });

    els.btnChooseOtherRoute.classList.toggle(
      "hidden",
      Boolean(pinnedRouteId) || state.availableRoutes.length <= 1
    );
    els.screenComplete.classList.remove("hidden");
  }

  function returnToStartScreen() {
    stopGpsTracking();
    state.started = false;
    state.completed = false;
    state.userPos = null;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    state.hasAutoFittedInitial = false;
    if (userMarker && map) {
      map.removeLayer(userMarker);
      userMarker = null;
    }
    if (userAccuracyCircle && map) {
      map.removeLayer(userAccuracyCircle);
      userAccuracyCircle = null;
    }
    els.hudTop.classList.add("hidden");
    els.hudBottom.classList.add("hidden");
    els.mapControls.classList.add("hidden");
    els.demoBar.classList.add("hidden");
    els.screenComplete.classList.add("hidden");
    els.screenStart.classList.remove("hidden");
    loadSelectedRoute(state.routeId, { showCompleteIfDone: false });
  }

  function restartRoute() {
    clearProgress();
    state.currentIndex = 0;
    state.completed = false;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    state.hasAutoFittedInitial = false;
    closeExerciseModal();
    enterActiveNavigation();
    showToast("Route restarted");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // --- Fullscreen (Native API + WordPress Parent Fallback for iOS Safari) ---

  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  let parentFullscreenActive = false;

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

  function syncFullscreenButtons() {
    const active = isAnyFullscreen();
    [els.btnFullscreenTop, els.btnFullscreenStart].forEach((btn) => {
      if (!btn) return;
      const expandIcon = btn.querySelector(".icon-expand");
      const compressIcon = btn.querySelector(".icon-compress");
      if (expandIcon) expandIcon.classList.toggle("hidden", active);
      if (compressIcon) compressIcon.classList.toggle("hidden", !active);
      btn.title = active ? "Exit fullscreen" : "Enter fullscreen";
      btn.setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
    });

    if (map) {
      setTimeout(() => map.invalidateSize(), 120);
    }
  }

  function initFullscreenControls() {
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
      if (map) map.invalidateSize();
    });
  }

  async function toggleFullscreen() {
    // If parent CSS-fullscreen is currently active, ask parent to exit
    if (parentFullscreenActive) {
      window.parent.postMessage({ type: "explore-toggle-fullscreen", active: false }, "*");
      return;
    }

    // If native fullscreen is active, exit it
    if (isNativeFullscreen()) {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      } catch {
        // Ignore exit errors
      }
      return;
    }

    // Try native Fullscreen API first (works on Desktop + Android Chrome)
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
        // Fall through to parent CSS-fullscreen fallback
      }
    }

    // Fallback for iOS Safari / restricted iframes: ask WordPress embed wrapper to expand
    if (isInIframe) {
      window.parent.postMessage({ type: "explore-toggle-fullscreen", active: true }, "*");
    }
  }

  // --- Bootstrap & Route Loading ---

  function formatRouteOptionLabel(item) {
    const cleanId = item.id.replace(/^route[-_]/i, "").replace(/[-_]+/g, " ");
    const prettyId = cleanId.charAt(0).toUpperCase() + cleanId.slice(1);
    const stops = `${item.checkpointCount} ${item.checkpointCount === 1 ? "stop" : "stops"}`;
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
      state.route = await res.json();
      state.routeId = state.route.id || routeId;
    } catch {
      els.startTitle.textContent = "Unable to load route";
      els.startDescription.textContent = "Please refresh the page or check your connection.";
      els.startActions.classList.add("hidden");
      return;
    }

    const checkpoints = state.route.checkpoints || [];
    els.startTitle.textContent = state.route.title || "GPS Route";
    els.startDescription.textContent = state.route.description || "";
    els.startStopsBadge.textContent = `${checkpoints.length} GPS ${
      checkpoints.length === 1 ? "Stop" : "Stops"
    }`;

    if (checkpoints.length === 0) {
      els.startEmpty.classList.remove("hidden");
      els.startActions.classList.add("hidden");
      if (!map) initMap(52.3702, 4.8952);
      return;
    }

    els.startEmpty.classList.add("hidden");
    if (!map) {
      initMap(checkpoints[0].lat, checkpoints[0].lng);
    } else {
      map.setView([checkpoints[0].lat, checkpoints[0].lng], 15);
    }

    const saved = loadProgress(state.route);
    state.currentIndex = saved.currentIndex;
    state.completed = saved.completed;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    state.hasAutoFittedInitial = false;

    els.startActions.classList.remove("hidden");
    els.btnStart.classList.remove("hidden");
    els.btnResume.classList.add("hidden");
    els.btnRestartFromStart.classList.add("hidden");

    if (saved.completed) {
      if (options.showCompleteIfDone) {
        showCompleteScreen();
        return;
      }
      els.btnStart.textContent = "Play Route Again";
    } else if (saved.currentIndex > 0) {
      els.btnStart.classList.add("hidden");
      els.btnResume.textContent = `Continue (Stop ${saved.currentIndex + 1} of ${checkpoints.length})`;
      els.btnResume.classList.remove("hidden");
      els.btnRestartFromStart.classList.remove("hidden");
    } else {
      els.btnStart.textContent = "Start Route";
    }
  }

  async function bootstrap() {
    if (!pinnedRouteId) {
      try {
        const listRes = await fetch("/api/routes", { cache: "no-store" });
        if (listRes.ok) {
          const summary = await listRes.json();
          state.availableRoutes = summary.routes || [];
          state.routeId = summary.defaultRoute || (state.availableRoutes[0] && state.availableRoutes[0].id) || "";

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

  // --- Event Listeners ---

  els.routePicker.addEventListener("change", () => {
    loadSelectedRoute(els.routePicker.value, { showCompleteIfDone: false });
  });

  els.btnStart.addEventListener("click", () => {
    if (state.completed) {
      restartRoute();
      return;
    }
    enterActiveNavigation();
  });

  els.btnResume.addEventListener("click", () => {
    enterActiveNavigation();
  });

  els.btnRestartFromStart.addEventListener("click", () => {
    restartRoute();
  });

  els.btnRetryGps.addEventListener("click", () => {
    startGpsTracking();
  });

  els.btnCenterUser.addEventListener("click", () => {
    if (state.userPos && map) {
      map.setView([state.userPos.lat, state.userPos.lng], 17, { animate: true });
    } else {
      showToast("Waiting for your GPS position…");
    }
  });

  els.btnCenterTarget.addEventListener("click", () => {
    fitTargetAndUser();
  });

  els.btnOpenExercise.addEventListener("click", () => {
    openExerciseModal();
  });

  els.btnCloseExercise.addEventListener("click", () => {
    closeExerciseModal();
  });

  els.btnCompleteExercise.addEventListener("click", () => {
    completeCurrentCheckpoint();
  });

  els.btnFullscreenTop.addEventListener("click", toggleFullscreen);
  els.btnFullscreenStart.addEventListener("click", toggleFullscreen);

  els.btnResetTop.addEventListener("click", () => {
    if (window.confirm("Restart the route from Stop 1?")) {
      restartRoute();
    }
  });

  els.btnPlayAgain.addEventListener("click", () => {
    restartRoute();
  });

  els.btnChooseOtherRoute.addEventListener("click", () => {
    returnToStartScreen();
  });

  els.btnDemoArrive.addEventListener("click", () => {
    const target = currentCheckpoint();
    if (!target) return;
    updateUserPosition(target.lat, target.lng, 5);
    map.setView([target.lat, target.lng], 17, { animate: true });
  });

  initFullscreenControls();
  bootstrap();
})();
