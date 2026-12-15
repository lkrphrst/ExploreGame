(() => {
  "use strict";

  const STORAGE_PREFIX = "explore_game_progress_v1:";
  const SYNC_QUEUE_KEY = "explore_game_sync_queue_v1";
  const POINTS_TEXT_COMPLETE = 25;
  const POINTS_CHALLENGE_BASE = 100;
  const POINTS_SPEED_BONUS_MAX = 50;
  const POINTS_WRONG_PENALTY = 15;
  const START_PROXIMITY_WARN_METERS = 500;
  const GPS_DRIFT_FAILSAFE_MS = 90 * 1000;
  const GPS_DRIFT_CHECKPOINT_MAX_METERS = 60;
  const GPS_DRIFT_LOCATION_MAX_METERS = 35;
  const HEADING_SMOOTHING_ALPHA = 0.25;
  const STREET_FACTOR = 1.25;
  const WALK_SPEED_KMH = 3.5;
  const EXERCISE_MINUTES = {
    text: 2.5,
    multiple_choice: 3.5,
    picture: 5.0,
    audio: 4.5,
    location: 6.5,
  };

  const urlParams = new URLSearchParams(window.location.search);
  const isDemoMode = urlParams.get("demo") === "1";
  const pinnedRouteId = (urlParams.get("route") || "").trim();
  const sessionToken = (urlParams.get("session") || "").trim();

  const state = {
    mapConfig: {
      provider: "osm",
      tileUrl: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      tileAttribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    },
    availableRoutes: [],
    routeId: pinnedRouteId,
    route: null,
    teamName: "",
    currentIndex: 0,
    score: 0,
    started: false,
    completed: false,
    userPos: null, // { lat, lng, accuracy }
    watchId: null,
    heading: null, // Smoothed degrees clockwise from North (0..360)
    hasAbsoluteCompass: false,
    hasCompassReading: false,
    compassListening: false,
    compassPermissionRequested: false,
    checkpointDriftStartMs: null,
    checkpointDriftUnlocked: false,
    locationDriftStartMs: null,
    locationDriftUnlocked: false,
    driftInterval: null,
    wasOffline: false,
    arrivedForIndex: null,
    autoOpenedForIndex: null,
    exerciseStartedForIndex: null,
    hasAutoFittedInitial: false,

    // Per-exercise interactive state
    exercise: {
      index: -1,
      solved: false,
      pointsAwarded: null,
      mcSelected: -1,
      wrongAttempts: 0,
      photoObjectUrl: null,
      audioObjectUrl: null,
      locationFound: false,
      timerInterval: null,
      secondsRemaining: 0,
      timedOut: false,
      mediaRecorder: null,
      recordingStream: null,
      recordingChunks: [],
      recordingSeconds: 0,
      recordingTimer: null,
    },
  };

  // DOM references
  const els = {
    hudTop: document.getElementById("hud-top"),
    hudStepLabel: document.getElementById("hud-step-label"),
    hudGpsStatus: document.getElementById("hud-gps-status"),
    hudProgressFill: document.getElementById("hud-progress-fill"),
    hudScorePill: document.getElementById("hud-score-pill"),
    hudScoreValue: document.getElementById("hud-score-value"),
    btnFullscreenTop: document.getElementById("btn-fullscreen-top"),
    btnFullscreenStart: document.getElementById("btn-fullscreen-start"),
    btnResetTop: document.getElementById("btn-reset-top"),
    demoBar: document.getElementById("demo-bar"),
    btnDemoArrive: document.getElementById("btn-demo-arrive"),
    btnDemoPhotoSpot: document.getElementById("btn-demo-photo-spot"),
    mapControls: document.getElementById("map-controls"),
    btnCenterUser: document.getElementById("btn-center-user"),
    btnCenterTarget: document.getElementById("btn-center-target"),
    offlineBanner: document.getElementById("offline-banner"),
    gpsErrorBanner: document.getElementById("gps-error-banner"),
    gpsErrorTitle: document.getElementById("gps-error-title"),
    gpsErrorMessage: document.getElementById("gps-error-message"),
    btnRetryGps: document.getElementById("btn-retry-gps"),
    hudBottom: document.getElementById("hud-bottom"),
    targetCard: document.getElementById("target-card"),
    targetStepPill: document.getElementById("target-step-pill"),
    targetTitle: document.getElementById("target-title"),
    distancePill: document.getElementById("distance-pill"),
    targetHint: document.getElementById("target-hint"),
    targetTimerNotice: document.getElementById("target-timer-notice"),
    btnOpenExercise: document.getElementById("btn-open-exercise"),
    btnGpsDriftArrive: document.getElementById("btn-gps-drift-arrive"),
    btnLocationDriftFound: document.getElementById("btn-location-drift-found"),
    toast: document.getElementById("toast"),
    pointsFloatLayer: document.getElementById("points-float-layer"),
    screenStart: document.getElementById("screen-start"),
    inappBanner: document.getElementById("inapp-banner"),
    startTitle: document.getElementById("start-title"),
    startDescription: document.getElementById("start-description"),
    startStats: document.getElementById("start-stats"),
    statDistance: document.getElementById("stat-distance"),
    statDuration: document.getElementById("stat-duration"),
    statStops: document.getElementById("stat-stops"),
    routePickerWrap: document.getElementById("route-picker-wrap"),
    routePicker: document.getElementById("route-picker"),
    startEmpty: document.getElementById("start-empty"),
    startFormBody: document.getElementById("start-form-body"),
    teamNameInput: document.getElementById("team-name-input"),
    teamNameError: document.getElementById("team-name-error"),
    startFarConfirm: document.getElementById("start-far-confirm"),
    startFarMessage: document.getElementById("start-far-message"),
    btnStartFarCancel: document.getElementById("btn-start-far-cancel"),
    btnStartFarConfirm: document.getElementById("btn-start-far-confirm"),
    startActions: document.getElementById("start-actions"),
    btnStart: document.getElementById("btn-start"),
    btnResume: document.getElementById("btn-resume"),
    btnRestartFromStart: document.getElementById("btn-restart-from-start"),
    modalExercise: document.getElementById("modal-exercise"),
    exerciseCard: document.querySelector("#modal-exercise .exercise-card"),
    exerciseMetaRow: document.getElementById("exercise-meta-row"),
    exerciseTypePill: document.getElementById("exercise-type-pill"),
    exerciseTimerPill: document.getElementById("exercise-timer-pill"),
    exerciseTitle: document.getElementById("exercise-title"),
    exerciseMedia: document.getElementById("exercise-media"),
    exerciseBody: document.getElementById("exercise-body"),
    exerciseTimeoutBox: document.getElementById("exercise-timeout-box"),
    btnSkipAfterTimeout: document.getElementById("btn-skip-after-timeout"),
    exerciseInteractive: document.getElementById("exercise-interactive"),
    exerciseFeedback: document.getElementById("exercise-feedback"),
    btnCloseExercise: document.getElementById("btn-close-exercise"),
    btnCompleteExercise: document.getElementById("btn-complete-exercise"),
    btnPeekMap: document.getElementById("btn-peek-map"),
    btnSkipExercise: document.getElementById("btn-skip-exercise"),
    skipConfirmBox: document.getElementById("skip-confirm-box"),
    btnSkipCancel: document.getElementById("btn-skip-cancel"),
    btnSkipConfirm: document.getElementById("btn-skip-confirm"),
    screenComplete: document.getElementById("screen-complete"),
    completeScoreText: document.getElementById("complete-score-text"),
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
    return `${(meters / 1000).toFixed(2).replace(".", ",")} km`;
  }

  function formatClock(totalSeconds) {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function routeSignature(route) {
    return (route.checkpoints || []).map((c) => c.id).join("|");
  }

  function storageKeyFor(routeId) {
    return `${STORAGE_PREFIX}${routeId || "default"}`;
  }

  function loadProgress(route) {
    const empty = { currentIndex: 0, completed: false, score: 0, teamName: "" };
    try {
      const raw = localStorage.getItem(storageKeyFor(route.id || state.routeId));
      if (!raw) return empty;
      const parsed = JSON.parse(raw);
      if (parsed.signature !== routeSignature(route)) {
        return empty;
      }
      const total = route.checkpoints.length;
      const score = Math.max(0, Number(parsed.score) || 0);
      const teamName = typeof parsed.teamName === "string" ? parsed.teamName.trim() : "";
      if (parsed.completed) {
        return { currentIndex: total, completed: true, score, teamName };
      }
      const idx = Math.max(0, Math.min(Number(parsed.currentIndex) || 0, total - 1));
      return { currentIndex: idx, completed: false, score, teamName };
    } catch {
      return empty;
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
          score: state.score,
          teamName: state.teamName,
        })
      );
    } catch {
      // Ignore storage errors inside restricted iframes
    }
  }

  function renderScoreHud(animate = false) {
    els.hudScoreValue.textContent = `${state.score} pnt`;
    if (animate) {
      els.hudScorePill.classList.remove("bump");
      void els.hudScorePill.offsetWidth;
      els.hudScorePill.classList.add("bump");
      setTimeout(() => els.hudScorePill.classList.remove("bump"), 260);
    }
  }

  function spawnPointsPopup(points) {
    if (!els.pointsFloatLayer || points <= 0) return;
    const pop = document.createElement("div");
    pop.className = "points-float-pop";
    pop.textContent = `+${points}`;
    els.pointsFloatLayer.appendChild(pop);
    setTimeout(() => {
      pop.remove();
    }, 1250);
  }

  function addScore(points) {
    const amount = Math.max(0, Math.round(Number(points) || 0));
    if (amount <= 0) return;
    state.score += amount;
    saveProgress();
    renderScoreHud(true);
    spawnPointsPopup(amount);
  }

  function calculateExercisePoints(cp) {
    if (state.exercise.timedOut) {
      return 0;
    }

    const type = (cp && cp.exerciseType) || "text";
    if (type === "text") {
      return POINTS_TEXT_COMPLETE;
    }

    let bonus = 0;
    if (cp && cp.timed) {
      const limit = Math.max(5, Number(cp.timeLimitSeconds) || 60);
      const remaining = Math.max(0, state.exercise.secondsRemaining);
      const rawSpeedBonus = Math.round((remaining / limit) * POINTS_SPEED_BONUS_MAX);
      const penalty = (state.exercise.wrongAttempts || 0) * POINTS_WRONG_PENALTY;
      bonus = Math.max(0, rawSpeedBonus - penalty);
    }
    return POINTS_CHALLENGE_BASE + bonus;
  }

  function lockPendingExercisePoints(cp) {
    if (state.exercise.pointsAwarded !== null) return;
    state.exercise.pointsAwarded = calculateExercisePoints(cp);
  }

  function formatPointsSuffix(total, bonus) {
    if (total <= 0) return "";
    if (bonus > 0) {
      return ` (+${total} punten, incl. +${bonus} snelheidsbonus)`;
    }
    return ` (+${total} punten)`;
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

    L.tileLayer(state.mapConfig.tileUrl, {
      maxZoom: state.mapConfig.maxZoom || 19,
      attribution: state.mapConfig.tileAttribution || "&copy; OpenStreetMap contributors",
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
      radius: target.radius || 25,
      color: isArrived ? "#16a34a" : "#ef4444",
      weight: 2,
      dashArray: isArrived ? null : "6 6",
      fillColor: isArrived ? "#22c55e" : "#ef4444",
      fillOpacity: 0.14,
    }).addTo(map);
  }

  function applyUserHeadingTransform() {
    if (!userMarker) return;
    const markerEl = userMarker.getElement();
    if (!markerEl) return;
    const cone = markerEl.querySelector(".user-heading-cone");
    if (!cone) return;
    if (state.heading === null || Number.isNaN(state.heading)) {
      cone.classList.add("hidden");
      return;
    }
    cone.classList.remove("hidden");
    cone.style.setProperty("--heading", `${state.heading.toFixed(1)}deg`);
  }

  function updateHeading(rawDeg) {
    if (rawDeg == null || Number.isNaN(rawDeg)) return;
    const normalized = ((rawDeg % 360) + 360) % 360;
    if (state.heading === null) {
      state.heading = normalized;
    } else {
      let delta = normalized - state.heading;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      state.heading = (((state.heading + delta * HEADING_SMOOTHING_ALPHA) % 360) + 360) % 360;
    }
    applyUserHeadingTransform();
  }

  function getScreenOrientationAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === "number") {
      return window.screen.orientation.angle;
    }
    if (typeof window.orientation === "number") {
      return window.orientation;
    }
    return 0;
  }

  function handleDeviceOrientation(event) {
    if (!state.started || state.completed || isDemoMode) return;

    // iOS Safari provides magnetic/true heading clockwise from North
    if (typeof event.webkitCompassHeading === "number" && !Number.isNaN(event.webkitCompassHeading)) {
      if (typeof event.webkitCompassAccuracy === "number" && event.webkitCompassAccuracy < 0) {
        return;
      }
      state.hasAbsoluteCompass = true;
      state.hasCompassReading = true;
      updateHeading(event.webkitCompassHeading + getScreenOrientationAngle());
      return;
    }

    // Android Chrome / standard absolute orientation
    if (typeof event.alpha === "number" && !Number.isNaN(event.alpha)) {
      const isAbsoluteEvent =
        event.type === "deviceorientationabsolute" || event.absolute === true;
      if (isAbsoluteEvent) {
        state.hasAbsoluteCompass = true;
      } else if (state.hasAbsoluteCompass) {
        // Ignore relative readings once absolute compass is active
        return;
      } else {
        // Skip uncalibrated relative orientation; rely on GPS course when moving
        return;
      }
      state.hasCompassReading = true;
      const heading = 360 - event.alpha + getScreenOrientationAngle();
      updateHeading(heading);
    }
  }

  function startCompassTracking() {
    if (isDemoMode) {
      state.heading = 0;
      applyUserHeadingTransform();
      return;
    }
    if (state.compassListening) return;
    state.compassListening = true;
    window.addEventListener("deviceorientationabsolute", handleDeviceOrientation, true);
    window.addEventListener("deviceorientation", handleDeviceOrientation, true);
  }

  function stopCompassTracking() {
    if (!state.compassListening) return;
    state.compassListening = false;
    window.removeEventListener("deviceorientationabsolute", handleDeviceOrientation, true);
    window.removeEventListener("deviceorientation", handleDeviceOrientation, true);
  }

  function requestCompassPermissionIfNeeded() {
    if (isDemoMode) {
      state.heading = 0;
      return;
    }
    if (state.compassPermissionRequested) return;
    if (
      typeof window.DeviceOrientationEvent !== "undefined" &&
      typeof window.DeviceOrientationEvent.requestPermission === "function"
    ) {
      state.compassPermissionRequested = true;
      try {
        window.DeviceOrientationEvent.requestPermission()
          .then((result) => {
            if (result === "granted") {
              startCompassTracking();
            }
          })
          .catch(() => {
            // Permission denied or unavailable; GPS heading fallback still works
          });
      } catch {
        // Ignore
      }
    } else {
      startCompassTracking();
    }
  }

  function renderUserOnMap() {
    if (!map || !state.userPos) return;
    const { lat, lng, accuracy } = state.userPos;

    if (!userMarker) {
      const coneHiddenClass = state.heading === null ? "hidden" : "";
      const coneHeadingStyle =
        state.heading !== null ? `style="--heading:${state.heading.toFixed(1)}deg"` : "";
      const userIcon = L.divIcon({
        className: "",
        html: `<div class="user-dot-wrap">
          <div class="user-heading-cone ${coneHiddenClass}" ${coneHeadingStyle}>
            <svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true">
              <defs>
                <radialGradient id="headingConeGrad" cx="50%" cy="50%" r="50%">
                  <stop offset="12%" stop-color="#2563eb" stop-opacity="0.44" />
                  <stop offset="65%" stop-color="#3b82f6" stop-opacity="0.18" />
                  <stop offset="100%" stop-color="#3b82f6" stop-opacity="0" />
                </radialGradient>
              </defs>
              <path d="M48,48 L22.6,7.3 A48,48 0 0,1 73.4,7.3 Z" fill="url(#headingConeGrad)" />
            </svg>
          </div>
          <div class="user-dot-pulse"></div>
          <div class="user-dot-core"></div>
        </div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      userMarker = L.marker([lat, lng], { icon: userIcon, zIndexOffset: 1000 }).addTo(map);
      applyUserHeadingTransform();
    } else {
      userMarker.setLatLng([lat, lng]);
      applyUserHeadingTransform();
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
      els.hudGpsStatus.textContent = "Test-GPS";
      els.hudGpsStatus.className = "gps-badge demo";

      const target = currentCheckpoint();
      if (target && !state.userPos) {
        updateUserPosition(target.lat - 0.0011, target.lng - 0.0005, 5);
        fitTargetAndUser();
      }
      return;
    }

    if (!("geolocation" in navigator)) {
      showGpsError(
        "GPS niet ondersteund",
        "Je browser ondersteunt geen locatiediensten. Probeer een moderne mobiele browser."
      );
      return;
    }

    stopGpsTracking();
    els.hudGpsStatus.textContent = "Zoeken…";
    els.hudGpsStatus.className = "gps-badge";

    state.watchId = navigator.geolocation.watchPosition(
      (position) => {
        hideGpsError();
        els.hudGpsStatus.textContent = "GPS actief";
        els.hudGpsStatus.className = "gps-badge live";
        // Fallback to GPS movement course when compass sensor is unavailable
        if (
          !state.hasCompassReading &&
          typeof position.coords.heading === "number" &&
          !Number.isNaN(position.coords.heading) &&
          (position.coords.speed || 0) > 0.5
        ) {
          updateHeading(position.coords.heading);
        }
        updateUserPosition(
          position.coords.latitude,
          position.coords.longitude,
          position.coords.accuracy
        );
      },
      (err) => {
        let title = "Locatiefout";
        let msg = "We konden je GPS-locatie niet bepalen. Probeer het opnieuw.";
        if (err.code === err.PERMISSION_DENIED) {
          title = "Locatie geblokkeerd";
          msg =
            "Geef toestemming voor je locatie in de browserinstellingen zodat we je kunnen begeleiden.";
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          title = "Geen GPS-signaal";
          msg = "Ga naar een plek met beter zicht op de lucht of zet locatievoorzieningen aan.";
        } else if (err.code === err.TIMEOUT) {
          title = "Locatieverzoek verlopen";
          msg = "Het vinden van je GPS-signaal duurt langer dan verwacht. Tik op Opnieuw.";
        }
        els.hudGpsStatus.textContent = "GPS uit";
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
    updateLocationChallengeDistance();
  }

  function evaluateArrival() {
    const target = currentCheckpoint();
    if (!target || state.completed || !state.started) return;

    if (!state.userPos) {
      els.distancePill.textContent = "-- m";
      return;
    }

    const triggerRadius = target.radius || 25;
    const distance = haversineMeters(
      state.userPos.lat,
      state.userPos.lng,
      target.lat,
      target.lng
    );
    const insideZone = distance <= triggerRadius;

    const hasStartedExercise = state.exerciseStartedForIndex === state.currentIndex;
    const isTimed = Boolean(target.timed) && (target.exerciseType || "text") !== "text";

    if (insideZone) {
      const newlyArrived = state.arrivedForIndex !== state.currentIndex;
      state.arrivedForIndex = state.currentIndex;

      els.distancePill.textContent = "Aangekomen!";
      els.targetCard.classList.add("arrived");

      if (hasStartedExercise) {
        els.targetTimerNotice.classList.add("hidden");
        if (target.exerciseType === "location" && !state.exercise.locationFound) {
          const spotDist = getDistanceToPhotoSpot(target);
          const temp = getTemperatureScale(spotDist, target.targetLocationRadius || 10);
          els.targetHint.textContent = temp
            ? `${temp.badge} — ${temp.hint}`
            : "Zoek de juiste plek in de buurt.";
        } else {
          els.targetHint.textContent = "Je opdracht staat open.";
        }
        els.btnOpenExercise.textContent = "Opdracht openen";
      } else {
        els.targetHint.textContent = "Is jullie groepje compleet?";
        if (isTimed) {
          els.targetTimerNotice.textContent = `⏱️ Getimede opdracht · ${formatTimeLimitLabel(
            target.timeLimitSeconds || 60
          )}`;
          els.targetTimerNotice.classList.remove("hidden");
        } else {
          els.targetTimerNotice.classList.add("hidden");
        }
        els.btnOpenExercise.textContent = "Ja, toon opdracht";
      }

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
    } else {
      els.distancePill.textContent = formatDistance(distance);
      if (state.arrivedForIndex === state.currentIndex) {
        if (hasStartedExercise) {
          els.targetTimerNotice.classList.add("hidden");
          if (target.exerciseType === "location" && !state.exercise.locationFound) {
            const spotDist = getDistanceToPhotoSpot(target);
            const temp = getTemperatureScale(spotDist, target.targetLocationRadius || 10);
            els.targetHint.textContent = temp
              ? `${temp.badge} — ${temp.hint}`
              : "Zoek de juiste plek in de buurt.";
          } else {
            els.targetHint.textContent = "Je opdracht staat open.";
          }
          els.btnOpenExercise.textContent = "Opdracht openen";
        } else {
          els.targetHint.textContent = "Is jullie groepje compleet?";
          if (isTimed) {
            els.targetTimerNotice.textContent = `⏱️ Getimede opdracht · ${formatTimeLimitLabel(
              target.timeLimitSeconds || 60
            )}`;
            els.targetTimerNotice.classList.remove("hidden");
          } else {
            els.targetTimerNotice.classList.add("hidden");
          }
          els.btnOpenExercise.textContent = "Ja, toon opdracht";
        }
        els.btnOpenExercise.classList.remove("hidden");
      } else {
        els.targetCard.classList.remove("arrived");
        els.targetTimerNotice.classList.add("hidden");
        els.targetHint.textContent = `Loop binnen ${triggerRadius} m van de gemarkeerde zone om de opdracht te openen.`;
        els.btnOpenExercise.classList.add("hidden");
      }
    }

    syncDemoButtons();
    evaluateDriftFailsafes();
  }

  // --- 90-Second GPS-Drift Failsafe (Normal Checkpoints & Location Challenges) ---

  function resetDriftTimers() {
    state.checkpointDriftStartMs = null;
    state.checkpointDriftUnlocked = false;
    state.locationDriftStartMs = null;
    state.locationDriftUnlocked = false;
    if (els.btnGpsDriftArrive) els.btnGpsDriftArrive.classList.add("hidden");
    if (els.btnLocationDriftFound) els.btnLocationDriftFound.classList.add("hidden");
  }

  function startDriftMonitor() {
    stopDriftMonitor();
    state.driftInterval = setInterval(() => {
      evaluateDriftFailsafes();
    }, 1000);
  }

  function stopDriftMonitor() {
    if (state.driftInterval) {
      clearInterval(state.driftInterval);
      state.driftInterval = null;
    }
  }

  function evaluateDriftFailsafes() {
    const target = currentCheckpoint();
    if (!target || !state.started || state.completed || !state.userPos) {
      resetDriftTimers();
      return;
    }

    const now = Date.now();
    const triggerRadius = target.radius || 25;
    const distToCheckpoint = haversineMeters(
      state.userPos.lat,
      state.userPos.lng,
      target.lat,
      target.lng
    );

    // 1. Normal checkpoint GPS-drift failsafe (within 60m outside trigger zone for 90s)
    const checkpointDriftCap = Math.max(GPS_DRIFT_CHECKPOINT_MAX_METERS, triggerRadius + 35);
    const inCheckpointDriftZone =
      state.arrivedForIndex !== state.currentIndex &&
      distToCheckpoint > triggerRadius &&
      distToCheckpoint <= checkpointDriftCap;

    if (inCheckpointDriftZone) {
      if (!state.checkpointDriftStartMs) {
        state.checkpointDriftStartMs = now;
      }
      if (now - state.checkpointDriftStartMs >= GPS_DRIFT_FAILSAFE_MS) {
        state.checkpointDriftUnlocked = true;
      }
    } else {
      state.checkpointDriftStartMs = null;
      state.checkpointDriftUnlocked = false;
    }

    if (els.btnGpsDriftArrive) {
      els.btnGpsDriftArrive.classList.toggle(
        "hidden",
        !(state.checkpointDriftUnlocked && state.arrivedForIndex !== state.currentIndex)
      );
    }

    // 2. Location Challenge (10m hidden target) GPS-drift failsafe (within 35m for 90s)
    const isActiveLocationChallenge =
      target.exerciseType === "location" &&
      state.arrivedForIndex === state.currentIndex &&
      state.exerciseStartedForIndex === state.currentIndex &&
      !state.exercise.locationFound &&
      !state.exercise.timedOut;

    if (isActiveLocationChallenge) {
      const targetRadius = target.targetLocationRadius || 10;
      const spotDist = getDistanceToPhotoSpot(target);
      const locationDriftCap = Math.max(GPS_DRIFT_LOCATION_MAX_METERS, targetRadius + 25);
      const inLocationDriftZone =
        spotDist != null && spotDist > targetRadius && spotDist <= locationDriftCap;

      if (inLocationDriftZone) {
        if (!state.locationDriftStartMs) {
          state.locationDriftStartMs = now;
        }
        if (now - state.locationDriftStartMs >= GPS_DRIFT_FAILSAFE_MS) {
          state.locationDriftUnlocked = true;
        }
      } else {
        state.locationDriftStartMs = null;
        state.locationDriftUnlocked = false;
      }
    } else {
      state.locationDriftStartMs = null;
      state.locationDriftUnlocked = false;
    }

    const showLocationDrift = Boolean(state.locationDriftUnlocked && isActiveLocationChallenge);
    if (els.btnLocationDriftFound) {
      els.btnLocationDriftFound.classList.toggle("hidden", !showLocationDrift);
    }
    const radarDriftBtn = els.exerciseInteractive.querySelector(".radar-drift-btn");
    if (radarDriftBtn) {
      radarDriftBtn.classList.toggle("hidden", !showLocationDrift);
    }
  }

  function triggerManualCheckpointArrival() {
    const target = currentCheckpoint();
    if (!target || state.arrivedForIndex === state.currentIndex) return;
    state.arrivedForIndex = state.currentIndex;
    state.checkpointDriftStartMs = null;
    state.checkpointDriftUnlocked = false;
    if (els.btnGpsDriftArrive) els.btnGpsDriftArrive.classList.add("hidden");
    renderCheckpointsOnMap();
    if (navigator.vibrate) {
      try {
        navigator.vibrate([120, 60, 120]);
      } catch {
        // Ignore
      }
    }
    evaluateArrival();
  }

  function markLocationChallengeFound(cp) {
    if (!cp || state.exercise.locationFound || state.exercise.timedOut) return false;
    state.exercise.locationFound = true;
    state.exercise.solved = true;
    state.locationDriftStartMs = null;
    state.locationDriftUnlocked = false;
    if (els.btnLocationDriftFound) els.btnLocationDriftFound.classList.add("hidden");
    stopExerciseTimer();
    lockPendingExercisePoints(cp);
    setExerciseFeedback("", "");
    if (navigator.vibrate) {
      try {
        navigator.vibrate([100, 50, 150]);
      } catch {
        // Ignore
      }
    }
    syncDemoButtons();
    return true;
  }

  // --- Offline / 4G Progress Buffer ---

  function readSyncQueue() {
    try {
      const raw = localStorage.getItem(SYNC_QUEUE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeSyncQueue(items) {
    try {
      if (!items.length) {
        localStorage.removeItem(SYNC_QUEUE_KEY);
      } else {
        localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(items.slice(-25)));
      }
    } catch {
      // Ignore storage errors
    }
  }

  function enqueueProgressSync(payload) {
    if (!sessionToken) return;
    const queue = readSyncQueue();
    queue.push({
      sessionToken,
      routeId: state.route ? state.route.id || state.routeId : state.routeId,
      currentIndex: payload.currentIndex,
      completed: Boolean(payload.completed),
      score: payload.score,
      teamName: state.teamName,
      timestamp: Date.now(),
    });
    writeSyncQueue(queue);
    flushPendingSync();
  }

  async function flushPendingSync() {
    if (!sessionToken || !navigator.onLine) return;
    const queue = readSyncQueue();
    if (!queue.length) return;

    // Server session sync endpoint activates in Step 2.2; retain only on network failure
    const remaining = [];
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      try {
        const res = await fetch("/api/session/progress", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item),
        });
        if (res.status === 404 || res.status === 405) {
          // Endpoint not enabled yet in Phase 1; drop cleanly without console loops
          return;
        }
        if (!res.ok && res.status >= 500) {
          remaining.push(item);
        }
      } catch {
        remaining.push(...queue.slice(i));
        break;
      }
    }
    writeSyncQueue(remaining);
  }

  function updateOfflineBanner() {
    const isOffline = navigator.onLine === false;
    if (els.offlineBanner) {
      els.offlineBanner.classList.toggle("hidden", !isOffline);
    }
    if (isOffline) {
      state.wasOffline = true;
    } else if (state.wasOffline) {
      state.wasOffline = false;
      showToast("Verbinding hersteld");
      flushPendingSync();
    }
  }

  function initOfflineBuffer() {
    updateOfflineBanner();
    window.addEventListener("online", updateOfflineBanner);
    window.addEventListener("offline", updateOfflineBanner);
  }

  function syncDemoButtons() {
    if (!isDemoMode) return;
    const target = currentCheckpoint();
    const showPhotoBtn =
      target &&
      target.exerciseType === "location" &&
      state.arrivedForIndex === state.currentIndex &&
      !state.exercise.locationFound;
    els.btnDemoPhotoSpot.classList.toggle("hidden", !showPhotoBtn);
  }

  // --- Exercise State, Timer & Challenge Renderers ---

  function stopExerciseTimer() {
    if (state.exercise.timerInterval) {
      clearInterval(state.exercise.timerInterval);
      state.exercise.timerInterval = null;
    }
  }

  function stopAudioRecording() {
    if (state.exercise.recordingTimer) {
      clearInterval(state.exercise.recordingTimer);
      state.exercise.recordingTimer = null;
    }
    if (
      state.exercise.mediaRecorder &&
      state.exercise.mediaRecorder.state !== "inactive"
    ) {
      try {
        state.exercise.mediaRecorder.stop();
      } catch {
        // Ignore
      }
    }
    if (state.exercise.recordingStream) {
      state.exercise.recordingStream.getTracks().forEach((t) => t.stop());
      state.exercise.recordingStream = null;
    }
    state.exercise.mediaRecorder = null;
  }

  function resetExerciseState() {
    stopExerciseTimer();
    stopAudioRecording();
    if (state.exercise.photoObjectUrl) {
      URL.revokeObjectURL(state.exercise.photoObjectUrl);
      state.exercise.photoObjectUrl = null;
    }
    if (state.exercise.audioObjectUrl) {
      URL.revokeObjectURL(state.exercise.audioObjectUrl);
      state.exercise.audioObjectUrl = null;
    }
    state.exercise.index = -1;
    state.exercise.solved = false;
    state.exercise.pointsAwarded = null;
    state.exercise.mcSelected = -1;
    state.exercise.wrongAttempts = 0;
    state.exercise.locationFound = false;
    state.exercise.secondsRemaining = 0;
    state.exercise.timedOut = false;
    state.exercise.recordingChunks = [];
    state.exercise.recordingSeconds = 0;
  }

  function setExerciseFeedback(text, kind) {
    if (!text) {
      els.exerciseFeedback.classList.add("hidden");
      els.exerciseFeedback.textContent = "";
      els.exerciseFeedback.className = "exercise-feedback hidden";
      return;
    }
    els.exerciseFeedback.textContent = text;
    els.exerciseFeedback.className = `exercise-feedback ${kind || "success"}`;
    els.exerciseFeedback.classList.remove("hidden");
  }

  function startExerciseTimer(seconds) {
    stopExerciseTimer();
    state.exercise.secondsRemaining = Math.max(5, Number(seconds) || 60);
    state.exercise.timedOut = false;
    els.exerciseTimeoutBox.classList.add("hidden");
    renderTimerPill();

    state.exercise.timerInterval = setInterval(() => {
      if (state.exercise.solved) {
        stopExerciseTimer();
        return;
      }
      state.exercise.secondsRemaining -= 1;
      renderTimerPill();
      if (state.exercise.secondsRemaining <= 0) {
        stopExerciseTimer();
        stopAudioRecording();
        state.exercise.timedOut = true;
        state.exercise.pointsAwarded = 0;
        els.exerciseTimeoutBox.classList.remove("hidden");
        els.exerciseInteractive.classList.add("hidden");
        setExerciseFeedback("", "");
        updateCompleteButtonState();
        // If user was peeking at the map (e.g. location challenge), bring popup back up
        if (els.modalExercise.classList.contains("hidden")) {
          els.modalExercise.classList.remove("hidden");
        }
      }
    }, 1000);
  }

  function renderTimerPill() {
    const cp = currentCheckpoint();
    if (!cp || !cp.timed) {
      els.exerciseTimerPill.classList.add("hidden");
      return;
    }
    const secs = state.exercise.secondsRemaining;
    els.exerciseTimerPill.textContent = `⏱️ ${formatClock(secs)}`;
    els.exerciseTimerPill.className = "timer-pill";
    if (secs <= 10) {
      els.exerciseTimerPill.classList.add("danger");
    } else if (secs <= 20) {
      els.exerciseTimerPill.classList.add("warning");
    }
    els.exerciseTimerPill.classList.remove("hidden");
  }

  function getDistanceToPhotoSpot(cp) {
    if (
      !cp ||
      !state.userPos ||
      typeof cp.targetLocationLat !== "number" ||
      typeof cp.targetLocationLng !== "number"
    ) {
      return null;
    }
    return haversineMeters(
      state.userPos.lat,
      state.userPos.lng,
      cp.targetLocationLat,
      cp.targetLocationLng
    );
  }

  function getTemperatureScale(dist, targetRadius) {
    if (dist == null || Number.isNaN(dist)) return null;
    if (dist <= targetRadius) {
      return {
        cls: "found",
        badge: "Gevonden! 🎯",
        hint: "Top! Tik op Voltooien voor het volgende GPS-punt.",
      };
    }
    if (dist <= targetRadius + 15) {
      return {
        cls: "temp-hot",
        badge: "Heel warm 🔥",
        hint: "Bijna! Kijk goed om je heen.",
      };
    }
    if (dist <= targetRadius + 40) {
      return {
        cls: "temp-warm",
        badge: "Warm ☀️",
        hint: "Goed bezig, je bent al aardig dichtbij!",
      };
    }
    if (dist <= targetRadius + 90) {
      return {
        cls: "temp-lukewarm",
        badge: "Lauw 🌤️",
        hint: "Je komt in de buurt — blijf zoeken!",
      };
    }
    return {
      cls: "temp-cold",
      badge: "Koud ❄️",
      hint: "Je bent nog een eind weg van de juiste plek.",
    };
  }

  function updateLocationChallengeDistance() {
    const cp = currentCheckpoint();
    if (!cp || cp.exerciseType !== "location" || state.arrivedForIndex !== state.currentIndex) {
      return;
    }
    if (state.exercise.timedOut && !state.exercise.locationFound) {
      return;
    }
    const targetRadius = cp.targetLocationRadius || 10;
    const dist = getDistanceToPhotoSpot(cp);

    let justFound = false;
    if (dist != null && dist <= targetRadius && !state.exercise.locationFound) {
      justFound = markLocationChallengeFound(cp);
    }

    const radarBox = els.exerciseInteractive.querySelector(".location-radar-box");
    const radarDistEl = els.exerciseInteractive.querySelector(".radar-distance");
    const radarLabelEl = els.exerciseInteractive.querySelector(".radar-label");
    const radarHintEl = els.exerciseInteractive.querySelector(".radar-hint");
    const radarDriftBtn = els.exerciseInteractive.querySelector(".radar-drift-btn");

    if (radarBox && radarDistEl && radarLabelEl && radarHintEl) {
      radarBox.classList.remove("temp-cold", "temp-lukewarm", "temp-warm", "temp-hot", "found");
      if (state.exercise.locationFound) {
        radarBox.classList.add("found");
        radarLabelEl.classList.add("hidden");
        radarDistEl.textContent = "Gevonden! 🎯";
        radarHintEl.classList.add("hidden");
        if (radarDriftBtn) radarDriftBtn.classList.add("hidden");
      } else {
        const temp = getTemperatureScale(dist, targetRadius);
        radarLabelEl.classList.remove("hidden");
        radarLabelEl.textContent = "Warm / koud";
        radarHintEl.classList.remove("hidden");
        if (temp) {
          radarBox.classList.add(temp.cls);
          radarDistEl.textContent = temp.badge;
          radarHintEl.textContent = temp.hint;
        } else {
          radarDistEl.textContent = "Zoeken…";
          radarHintEl.textContent = "Loop rond om de juiste plek te vinden.";
        }
        if (radarDriftBtn) {
          radarDriftBtn.classList.toggle("hidden", !state.locationDriftUnlocked);
        }
      }
    }

    updateCompleteButtonState();
    evaluateDriftFailsafes();

    // Auto-reopen the full popup if the user was viewing the map when they found the spot
    if (justFound && els.modalExercise.classList.contains("hidden")) {
      openExerciseModal(false);
    }
  }

  function updateCompleteButtonState() {
    const cp = currentCheckpoint();
    if (!cp) return;
    const type = cp.exerciseType || "text";

    if (state.exercise.timedOut && !state.exercise.solved) {
      els.btnCompleteExercise.classList.add("hidden");
      els.btnPeekMap.classList.add("hidden");
      els.btnSkipExercise.classList.add("hidden");
      els.skipConfirmBox.classList.add("hidden");
      return;
    }

    els.btnCompleteExercise.classList.remove("hidden");
    els.btnPeekMap.classList.toggle("hidden", type !== "location" || state.exercise.locationFound);

    const canSkip = type !== "text" && !state.exercise.solved;
    els.btnSkipExercise.classList.toggle("hidden", !canSkip || !els.skipConfirmBox.classList.contains("hidden"));
    if (!canSkip) {
      els.skipConfirmBox.classList.add("hidden");
    }

    if (type === "text") {
      els.btnCompleteExercise.disabled = false;
      els.btnCompleteExercise.textContent = "Voltooien";
      return;
    }

    if (type === "multiple_choice") {
      els.btnCompleteExercise.disabled = !state.exercise.solved;
      els.btnCompleteExercise.textContent = state.exercise.solved
        ? "Volgende locatie"
        : "Kies eerst het juiste antwoord";
      return;
    }

    if (type === "picture") {
      els.btnCompleteExercise.disabled = !state.exercise.solved;
      els.btnCompleteExercise.textContent = state.exercise.solved
        ? "Voltooien"
        : "Maak eerst een foto";
      return;
    }

    if (type === "audio") {
      els.btnCompleteExercise.disabled = !state.exercise.solved;
      els.btnCompleteExercise.textContent = state.exercise.solved
        ? "Voltooien"
        : "Neem eerst audio op";
      return;
    }

    if (type === "location") {
      els.btnCompleteExercise.disabled = !state.exercise.locationFound;
      els.btnCompleteExercise.textContent = state.exercise.locationFound
        ? "Voltooien"
        : "Zoek de juiste plek";
    }
  }

  function renderExerciseMedia(cp) {
    if (!cp.mediaUrl) {
      els.exerciseMedia.classList.add("hidden");
      els.exerciseMedia.innerHTML = "";
      return;
    }
    const kind =
      cp.exerciseType === "picture"
        ? "image"
        : cp.exerciseType === "audio"
        ? "audio"
        : cp.mediaType;

    els.exerciseMedia.classList.remove("hidden");
    if (kind === "audio") {
      els.exerciseMedia.innerHTML = `<audio controls src="${escapeHtml(cp.mediaUrl)}"></audio>`;
    } else {
      els.exerciseMedia.innerHTML = `<img src="${escapeHtml(cp.mediaUrl)}" alt="Opdrachtafbeelding" />`;
    }
  }

  function renderMultipleChoiceUI(cp) {
    const options = Array.isArray(cp.options) ? cp.options : [];
    const letters = "ABCDEFGH";
    const list = document.createElement("div");
    list.className = "mc-list";

    options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mc-choice-btn";
      if (state.exercise.solved && idx === cp.correctOptionIndex) {
        btn.classList.add("correct");
      }
      btn.innerHTML = `<span class="mc-letter">${letters[idx] || idx + 1}</span><span>${escapeHtml(optText)}</span>`;

      btn.addEventListener("click", () => {
        if (state.exercise.solved || state.exercise.timedOut) return;
        state.exercise.mcSelected = idx;
        list.querySelectorAll(".mc-choice-btn").forEach((b) => {
          b.classList.remove("wrong", "selected", "correct");
        });

        if (idx === cp.correctOptionIndex) {
          btn.classList.add("correct");
          state.exercise.solved = true;
          stopExerciseTimer();
          lockPendingExercisePoints(cp);
          setExerciseFeedback("Goed antwoord! 🎉", "success");
        } else {
          btn.classList.add("wrong", "wrong-used");
          btn.disabled = true;
          state.exercise.wrongAttempts += 1;
          setExerciseFeedback("Helaas, probeer het opnieuw.", "error");
        }
        updateCompleteButtonState();
      });

      list.appendChild(btn);
    });

    els.exerciseInteractive.innerHTML = "";
    els.exerciseInteractive.appendChild(list);
    els.exerciseInteractive.classList.remove("hidden");
  }

  function renderPictureChallengeUI() {
    els.exerciseInteractive.innerHTML = "";
    const box = document.createElement("div");
    box.className = "capture-box";

    if (state.exercise.photoObjectUrl) {
      const img = document.createElement("img");
      img.src = state.exercise.photoObjectUrl;
      img.alt = "Gemaakte foto";
      img.className = "capture-preview-img";
      box.appendChild(img);
    }

    const label = document.createElement("label");
    label.className = "btn btn-primary btn-block";
    label.innerHTML = `<span>${state.exercise.photoObjectUrl ? "📷 Nieuwe foto maken" : "📷 Maak een foto"}</span>`;

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.hidden = true;

    input.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (state.exercise.photoObjectUrl) {
        URL.revokeObjectURL(state.exercise.photoObjectUrl);
      }
      state.exercise.photoObjectUrl = URL.createObjectURL(file);
      state.exercise.solved = true;
      stopExerciseTimer();
      lockPendingExercisePoints(currentCheckpoint());
      setExerciseFeedback("Foto vastgelegd!", "success");
      renderPictureChallengeUI();
      updateCompleteButtonState();
    });

    label.appendChild(input);
    box.appendChild(label);
    els.exerciseInteractive.appendChild(box);
    els.exerciseInteractive.classList.remove("hidden");
  }

  function renderAudioChallengeUI() {
    els.exerciseInteractive.innerHTML = "";
    const box = document.createElement("div");
    box.className = "capture-box";

    const isRecording = Boolean(state.exercise.mediaRecorder);

    if (state.exercise.audioObjectUrl && !isRecording) {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.src = state.exercise.audioObjectUrl;
      box.appendChild(audio);
    }

    if (isRecording) {
      const rec = document.createElement("div");
      rec.className = "rec-indicator";
      rec.innerHTML = `<span class="rec-dot"></span><span id="rec-elapsed">Opnemen… ${formatClock(state.exercise.recordingSeconds)}</span>`;
      box.appendChild(rec);

      const stopBtn = document.createElement("button");
      stopBtn.type = "button";
      stopBtn.className = "btn btn-danger btn-block";
      stopBtn.textContent = "Opname stoppen";
      stopBtn.addEventListener("click", () => {
        stopAudioRecording();
      });
      box.appendChild(stopBtn);
    } else {
      const canRecord = Boolean(
        navigator.mediaDevices &&
          navigator.mediaDevices.getUserMedia &&
          typeof window.MediaRecorder !== "undefined"
      );

      if (canRecord) {
        const startBtn = document.createElement("button");
        startBtn.type = "button";
        startBtn.className = "btn btn-primary btn-block";
        startBtn.textContent = state.exercise.audioObjectUrl
          ? "🎙️ Opnieuw opnemen"
          : "🎙️ Start opname";
        startBtn.addEventListener("click", startMicrophoneRecording);
        box.appendChild(startBtn);
      }

      // Fallback file picker in case microphone permission is restricted
      const fallbackLabel = document.createElement("label");
      fallbackLabel.className = "btn btn-ghost btn-sm";
      fallbackLabel.innerHTML = "<span>Of kies een audiobestand</span>";
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "audio/*";
      fileInput.hidden = true;
      fileInput.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (state.exercise.audioObjectUrl) {
          URL.revokeObjectURL(state.exercise.audioObjectUrl);
        }
        state.exercise.audioObjectUrl = URL.createObjectURL(file);
        state.exercise.solved = true;
        stopExerciseTimer();
        lockPendingExercisePoints(currentCheckpoint());
        setExerciseFeedback("Audio toegevoegd!", "success");
        renderAudioChallengeUI();
        updateCompleteButtonState();
      });
      fallbackLabel.appendChild(fileInput);
      box.appendChild(fallbackLabel);
    }

    els.exerciseInteractive.appendChild(box);
    els.exerciseInteractive.classList.remove("hidden");
  }

  async function startMicrophoneRecording() {
    setExerciseFeedback("", "");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.exercise.recordingStream = stream;
      state.exercise.recordingChunks = [];
      state.exercise.recordingSeconds = 0;

      const recorder = new MediaRecorder(stream);
      state.exercise.mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          state.exercise.recordingChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (state.exercise.recordingTimer) {
          clearInterval(state.exercise.recordingTimer);
          state.exercise.recordingTimer = null;
        }
        if (state.exercise.recordingStream) {
          state.exercise.recordingStream.getTracks().forEach((t) => t.stop());
          state.exercise.recordingStream = null;
        }
        state.exercise.mediaRecorder = null;

        if (state.exercise.recordingChunks.length > 0) {
          const blob = new Blob(state.exercise.recordingChunks, {
            type: recorder.mimeType || "audio/webm",
          });
          if (state.exercise.audioObjectUrl) {
            URL.revokeObjectURL(state.exercise.audioObjectUrl);
          }
          state.exercise.audioObjectUrl = URL.createObjectURL(blob);
          state.exercise.solved = true;
          stopExerciseTimer();
          lockPendingExercisePoints(currentCheckpoint());
          setExerciseFeedback("Audio opgenomen!", "success");
        }
        renderAudioChallengeUI();
        updateCompleteButtonState();
      };

      recorder.start();
      renderAudioChallengeUI();

      state.exercise.recordingTimer = setInterval(() => {
        state.exercise.recordingSeconds += 1;
        const el = document.getElementById("rec-elapsed");
        if (el) {
          el.textContent = `Opnemen… ${formatClock(state.exercise.recordingSeconds)}`;
        }
      }, 1000);
    } catch {
      setExerciseFeedback(
        "Microfoontoegang geweigerd of niet beschikbaar. Kies hieronder een audiobestand of sta microfoontoegang toe.",
        "error"
      );
    }
  }

  function renderLocationChallengeUI() {
    els.exerciseInteractive.innerHTML = `
      <div class="location-radar-box">
        <div class="radar-row">
          <span class="radar-label">Warm / koud</span>
          <span class="radar-distance">Zoeken…</span>
        </div>
        <p class="radar-hint">Loop rond om de juiste plek te vinden.</p>
        <button type="button" class="radar-drift-btn ${
          state.locationDriftUnlocked && !state.exercise.locationFound ? "" : "hidden"
        }">GPS blijft hangen? Ik sta op de plek</button>
      </div>
    `;
    const driftBtn = els.exerciseInteractive.querySelector(".radar-drift-btn");
    if (driftBtn) {
      driftBtn.addEventListener("click", () => {
        const cp = currentCheckpoint();
        if (markLocationChallengeFound(cp)) {
          updateLocationChallengeDistance();
        }
      });
    }
    els.exerciseInteractive.classList.remove("hidden");
    updateLocationChallengeDistance();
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

    els.hudStepLabel.textContent = `Punt ${state.currentIndex + 1} van ${total}`;
    const pct = Math.round((state.currentIndex / total) * 100);
    els.hudProgressFill.style.width = `${pct}%`;

    els.targetStepPill.textContent = `${state.currentIndex + 1}/${total}`;
    els.targetTitle.textContent = target.title;
    els.targetCard.classList.toggle("arrived", state.arrivedForIndex === state.currentIndex);
    els.targetTimerNotice.classList.add("hidden");
    els.btnOpenExercise.classList.toggle("hidden", state.arrivedForIndex !== state.currentIndex);

    renderCheckpointsOnMap();
    evaluateArrival();
  }

  function enterActiveNavigation() {
    state.started = true;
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
      if (map) {
        map.invalidateSize();
        fitTargetAndUser();
      }
    }, 100);
  }

  function formatTimeLimitLabel(seconds) {
    const s = Math.max(5, Math.round(Number(seconds) || 60));
    if (s < 60) return `${s} sec`;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return rem === 0 ? `${mins} min` : `${mins} min ${rem} sec`;
  }

  function openExerciseModal(forceReset = false) {
    const target = currentCheckpoint();
    if (!target) return;
    const total = state.route.checkpoints.length;
    const type = target.exerciseType || "text";

    const isFreshOpen = forceReset || state.exercise.index !== state.currentIndex;
    if (isFreshOpen) {
      resetExerciseState();
      state.exercise.index = state.currentIndex;
      if (type === "text") {
        state.exercise.solved = true;
      }
    }

    const typeMeta = {
      text: null,
      multiple_choice: { label: "Meerkeuze", cls: "pill-mc" },
      picture: { label: "📷 Foto-opdracht", cls: "pill-picture" },
      audio: { label: "🎙️ Audio-opdracht", cls: "pill-audio" },
      location: { label: "🧭 Locatie-opdracht", cls: "pill-location" },
    };

    const meta = typeMeta[type];
    const isTimedAllowed = Boolean(target.timed) && type !== "text";

    if (els.exerciseCard) {
      els.exerciseCard.className =
        type === "text"
          ? "card modal-card exercise-card"
          : `card modal-card exercise-card theme-colored theme-${type}`;
    }

    if (meta) {
      els.exerciseTypePill.textContent = meta.label;
      els.exerciseTypePill.className = `soft-pill ${meta.cls}`;
    } else {
      els.exerciseTypePill.className = "soft-pill hidden";
    }

    els.exerciseMetaRow.classList.toggle("hidden", !meta && !isTimedAllowed);

    els.exerciseTitle.textContent = target.title;
    els.exerciseBody.textContent =
      target.exercise ||
      "Je bent aangekomen op deze locatie! Voltooi de opdracht voor het volgende GPS-punt.";

    renderExerciseMedia(target);
    els.exerciseTimeoutBox.classList.toggle("hidden", !state.exercise.timedOut);

    if (isFreshOpen) {
      setExerciseFeedback("", "");
      els.skipConfirmBox.classList.add("hidden");
    }

    els.btnPeekMap.classList.toggle("hidden", type !== "location");

    if (type === "multiple_choice") {
      if (!state.exercise.timedOut) {
        renderMultipleChoiceUI(target);
      } else {
        els.exerciseInteractive.classList.add("hidden");
      }
    } else if (type === "picture") {
      if (!state.exercise.timedOut) {
        renderPictureChallengeUI();
      } else {
        els.exerciseInteractive.classList.add("hidden");
      }
    } else if (type === "audio") {
      if (!state.exercise.timedOut) {
        renderAudioChallengeUI();
      } else {
        els.exerciseInteractive.classList.add("hidden");
      }
    } else if (type === "location") {
      if (!state.exercise.timedOut || state.exercise.locationFound) {
        renderLocationChallengeUI(target);
      } else {
        els.exerciseInteractive.classList.add("hidden");
      }
    } else {
      els.exerciseInteractive.classList.add("hidden");
      els.exerciseInteractive.innerHTML = "";
    }

    if (isTimedAllowed && isFreshOpen) {
      startExerciseTimer(target.timeLimitSeconds || 60);
    } else if (!isTimedAllowed) {
      els.exerciseTimerPill.classList.add("hidden");
    } else {
      renderTimerPill();
    }

    updateCompleteButtonState();
    syncDemoButtons();
    els.modalExercise.classList.remove("hidden");
  }

  function closeExerciseModal() {
    els.modalExercise.classList.add("hidden");
  }

  function completeCurrentCheckpoint(skipped = false) {
    const target = currentCheckpoint();
    let earnedPoints = 0;
    if (!skipped && target) {
      if (state.exercise.pointsAwarded !== null) {
        earnedPoints = state.exercise.pointsAwarded;
      } else {
        earnedPoints = calculateExercisePoints(target);
      }
    }

    closeExerciseModal();
    resetExerciseState();
    if (earnedPoints > 0) {
      addScore(earnedPoints);
    }
    const total = state.route.checkpoints.length;

    if (state.currentIndex + 1 >= total) {
      state.currentIndex = total;
      state.completed = true;
      resetDriftTimers();
      saveProgress();
      enqueueProgressSync({
        currentIndex: state.currentIndex,
        completed: true,
        score: state.score,
      });
      showCompleteScreen();
      return;
    }

    state.currentIndex += 1;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    state.exerciseStartedForIndex = null;
    resetDriftTimers();
    saveProgress();
    enqueueProgressSync({
      currentIndex: state.currentIndex,
      completed: false,
      score: state.score,
    });
    renderHud();
    fitTargetAndUser();
    showToast(`Volgend GPS-punt ontgrendeld! (${state.currentIndex + 1} van ${total})`);
  }

  function showCompleteScreen() {
    stopGpsTracking();
    stopCompassTracking();
    stopDriftMonitor();
    resetDriftTimers();
    resetExerciseState();
    els.hudTop.classList.add("hidden");
    els.hudBottom.classList.add("hidden");
    els.mapControls.classList.add("hidden");
    els.demoBar.classList.add("hidden");
    hideGpsError();

    els.completeScoreText.textContent = state.teamName
      ? `${state.teamName} · ${state.score} punten`
      : `Eindscore: ${state.score} punten`;
    els.completeMessage.textContent =
      state.route.completionMessage ||
      "Goed gedaan! Je hebt alle punten bezocht en de route afgerond.";
    els.completeList.innerHTML = "";

    state.route.checkpoints.forEach((cp) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="check-dot">&#10003;</span><span>${escapeHtml(cp.title)}</span>`;
      els.completeList.appendChild(li);
    });

    els.btnPlayAgain.classList.toggle("hidden", !isDemoMode);
    els.btnChooseOtherRoute.classList.toggle(
      "hidden",
      !isDemoMode || Boolean(pinnedRouteId) || state.availableRoutes.length <= 1
    );
    els.screenComplete.classList.remove("hidden");
  }

  function returnToStartScreen() {
    stopGpsTracking();
    stopCompassTracking();
    stopDriftMonitor();
    resetDriftTimers();
    resetExerciseState();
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
    if (!isDemoMode) return;
    clearProgress();
    resetExerciseState();
    state.currentIndex = 0;
    state.score = 0;
    state.completed = false;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    state.exerciseStartedForIndex = null;
    state.hasAutoFittedInitial = false;
    closeExerciseModal();
    enterActiveNavigation();
    showToast("Route opnieuw gestart");
  }

  // --- Fullscreen (Native API + WordPress Parent Fallback voor iOS Safari) ---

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

  function enterFullscreenIfSupported() {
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
        // Ignore if browser rejects fullscreen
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
      btn.setAttribute("aria-label", active ? "Volledig scherm sluiten" : "Volledig scherm");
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
    if (parentFullscreenActive) {
      window.parent.postMessage({ type: "explore-toggle-fullscreen", active: false }, "*");
      return;
    }

    if (isNativeFullscreen()) {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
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
        // Fall through to parent CSS-fullscreen fallback
      }
    }

    if (isInIframe) {
      window.parent.postMessage({ type: "explore-toggle-fullscreen", active: true }, "*");
    }
  }

  // --- Intro Helpers: In-App Browser, Route Stats, Team Name & Proximity Check ---

  function detectInAppBrowser() {
    const ua = navigator.userAgent || "";
    const isKnownInApp = /WhatsApp|FBAN|FBAV|Instagram|Line\/|LinkedInApp|Snapchat|GSA\/|Outlook/i.test(
      ua
    );
    const isIosWebView = /iPhone|iPad|iPod/i.test(ua) && !/Safari/i.test(ua);
    if (els.inappBanner) {
      els.inappBanner.classList.toggle("hidden", !(isKnownInApp || isIosWebView));
    }
  }

  function formatDurationDutch(totalMinutes) {
    const mins = Math.max(5, Math.round(totalMinutes / 5) * 5);
    if (mins < 60) return `~${mins} min`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m === 0 ? `~${h} uur` : `~${h}u ${m}m`;
  }

  function renderStartStats(checkpoints) {
    if (!checkpoints || checkpoints.length === 0) {
      els.startStats.classList.add("hidden");
      return;
    }
    let straightMeters = 0;
    for (let i = 0; i < checkpoints.length - 1; i++) {
      straightMeters += haversineMeters(
        checkpoints[i].lat,
        checkpoints[i].lng,
        checkpoints[i + 1].lat,
        checkpoints[i + 1].lng
      );
    }
    const estKm = (straightMeters * STREET_FACTOR) / 1000;
    const walkMins = (estKm / WALK_SPEED_KMH) * 60;
    let taskMins = 0;
    checkpoints.forEach((cp) => {
      taskMins += EXERCISE_MINUTES[cp.exerciseType || "text"] || 3.5;
    });

    els.statDistance.textContent =
      estKm < 0.1 ? "<0,1 km" : `~${estKm.toFixed(1).replace(".", ",")} km`;
    els.statDuration.textContent = formatDurationDutch(walkMins + taskMins);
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
    saveProgress();
    return true;
  }

  function handleStartRouteClick(isResume = false) {
    if (!validateTeamName()) return;

    // Request fullscreen and iOS compass permission inside the direct user tap gesture
    enterFullscreenIfSupported();
    requestCompassPermissionIfNeeded();

    els.startFarConfirm.classList.add("hidden");

    const firstStop = state.route && state.route.checkpoints && state.route.checkpoints[0];
    if (isResume || isDemoMode || !firstStop || !("geolocation" in navigator)) {
      enterActiveNavigation();
      return;
    }

    // Fresh real-GPS start: check distance to Stop 1 so players don't accidentally start at home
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

  // --- Bootstrap & Route Loading ---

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
      state.route = await res.json();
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

    if (checkpoints.length === 0) {
      els.startEmpty.classList.remove("hidden");
      els.startFormBody.classList.add("hidden");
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
    state.score = saved.score;
    state.teamName = saved.teamName || "";
    els.teamNameInput.value = state.teamName;
    state.arrivedForIndex = null;
    state.autoOpenedForIndex = null;
    state.exerciseStartedForIndex = null;
    state.hasAutoFittedInitial = false;
    renderScoreHud(false);

    els.startFormBody.classList.remove("hidden");
    els.btnStart.classList.remove("hidden");
    els.btnResume.classList.add("hidden");
    els.btnRestartFromStart.classList.add("hidden");

    if (saved.completed) {
      if (options.showCompleteIfDone) {
        showCompleteScreen();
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
      if (cfg && cfg.tileUrl) {
        state.mapConfig = cfg;
      }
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

  // --- Event Listeners ---

  els.routePicker.addEventListener("change", () => {
    loadSelectedRoute(els.routePicker.value, { showCompleteIfDone: false });
  });

  els.teamNameInput.addEventListener("input", () => {
    if (els.teamNameInput.value.trim()) {
      els.teamNameError.classList.add("hidden");
    }
  });

  els.btnStartFarCancel.addEventListener("click", () => {
    els.startFarConfirm.classList.add("hidden");
  });

  els.btnStartFarConfirm.addEventListener("click", () => {
    els.startFarConfirm.classList.add("hidden");
    enterFullscreenIfSupported();
    requestCompassPermissionIfNeeded();
    enterActiveNavigation();
  });

  els.btnStart.addEventListener("click", () => {
    if (state.completed) {
      if (isDemoMode) {
        restartRoute();
      } else {
        els.screenStart.classList.add("hidden");
        showCompleteScreen();
      }
      return;
    }
    handleStartRouteClick(false);
  });

  els.btnResume.addEventListener("click", () => {
    handleStartRouteClick(true);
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
      showToast("Wachten op je GPS-locatie…");
    }
  });

  els.btnCenterTarget.addEventListener("click", () => {
    fitTargetAndUser();
  });

  els.btnOpenExercise.addEventListener("click", () => {
    state.exerciseStartedForIndex = state.currentIndex;
    els.targetTimerNotice.classList.add("hidden");
    els.btnOpenExercise.textContent = "Opdracht openen";
    openExerciseModal(false);
    evaluateDriftFailsafes();
  });

  if (els.btnGpsDriftArrive) {
    els.btnGpsDriftArrive.addEventListener("click", () => {
      triggerManualCheckpointArrival();
    });
  }

  if (els.btnLocationDriftFound) {
    els.btnLocationDriftFound.addEventListener("click", () => {
      const cp = currentCheckpoint();
      if (markLocationChallengeFound(cp)) {
        updateLocationChallengeDistance();
        if (els.modalExercise.classList.contains("hidden")) {
          openExerciseModal(false);
        }
      }
    });
  }

  els.btnCloseExercise.addEventListener("click", () => {
    closeExerciseModal();
  });

  els.btnPeekMap.addEventListener("click", () => {
    closeExerciseModal();
  });

  els.btnCompleteExercise.addEventListener("click", () => {
    completeCurrentCheckpoint(false);
  });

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

  els.btnSkipAfterTimeout.addEventListener("click", () => {
    completeCurrentCheckpoint(true);
  });

  els.btnFullscreenTop.addEventListener("click", toggleFullscreen);
  els.btnFullscreenStart.addEventListener("click", toggleFullscreen);

  els.btnResetTop.addEventListener("click", () => {
    if (window.confirm("Weet je zeker dat je de route vanaf punt 1 opnieuw wilt starten?")) {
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
    map.setView([target.targetLocationLat, target.targetLocationLng], 18, { animate: true });
  });

  detectInAppBrowser();
  initFullscreenControls();
  initOfflineBuffer();
  bootstrap();
})();
