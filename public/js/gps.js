import {
  formatDistance,
  formatTimeLimitLabel,
  getCheckpointToTargetDistance,
  getDistanceToPhotoSpot,
  getTemperatureScale,
  haversineMeters,
} from "./geo.js";
import {
  fitTargetAndUser,
  renderCheckpointsOnMap,
  renderUserOnMap,
  updateHeading,
} from "./map.js";
import {
  GPS_DRIFT_CHECKPOINT_MAX_METERS,
  GPS_DRIFT_FAILSAFE_MS,
  GPS_DRIFT_LOCATION_MAX_METERS,
  currentCheckpoint,
  els,
  isDemoMode,
  state,
} from "./state.js";
import { hideGpsError, showGpsError } from "./ui.js";

let onPositionUpdateCallback = null;

export function setOnPositionUpdate(fn) {
  onPositionUpdateCallback = fn || null;
}

export function syncDemoButtons() {
  if (!isDemoMode) return;
  const target = currentCheckpoint();
  const showPhotoBtn =
    target &&
    target.exerciseType === "location" &&
    state.arrivedForIndex === state.currentIndex &&
    !state.exercise.locationFound;
  els.btnDemoPhotoSpot.classList.toggle("hidden", !showPhotoBtn);
}

export function resetDriftTimers() {
  state.checkpointDriftStartMs = null;
  state.checkpointDriftUnlocked = false;
  state.locationDriftStartMs = null;
  state.locationDriftUnlocked = false;
  if (els.btnGpsDriftArrive) els.btnGpsDriftArrive.classList.add("hidden");
  if (els.btnLocationDriftFound) els.btnLocationDriftFound.classList.add("hidden");
}

export function stopDriftMonitor() {
  if (state.driftInterval) {
    clearInterval(state.driftInterval);
    state.driftInterval = null;
  }
}

export function startDriftMonitor() {
  stopDriftMonitor();
  state.driftInterval = setInterval(evaluateDriftFailsafes, 1000);
}

export function evaluateDriftFailsafes() {
  const target = currentCheckpoint();
  if (!target || !state.started || state.completed || !state.userPos) {
    resetDriftTimers();
    return;
  }

  const now = Date.now();
  const triggerRadius = target.radius || 25;
  const distToCp = haversineMeters(state.userPos.lat, state.userPos.lng, target.lat, target.lng);
  const cpDriftCap = Math.max(GPS_DRIFT_CHECKPOINT_MAX_METERS, triggerRadius + 35);

  if (state.arrivedForIndex !== state.currentIndex && distToCp > triggerRadius && distToCp <= cpDriftCap) {
    if (!state.checkpointDriftStartMs) state.checkpointDriftStartMs = now;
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

  const isActiveLocation =
    target.exerciseType === "location" &&
    state.arrivedForIndex === state.currentIndex &&
    state.exerciseStartedForIndex === state.currentIndex &&
    !state.exercise.locationFound &&
    !state.exercise.timedOut;

  if (isActiveLocation) {
    const targetRadius = target.targetLocationRadius || 10;
    const spotDist = getDistanceToPhotoSpot(target, state.userPos);
    const locDriftCap = Math.max(GPS_DRIFT_LOCATION_MAX_METERS, targetRadius + 25);
    if (spotDist != null && spotDist > targetRadius && spotDist <= locDriftCap) {
      if (!state.locationDriftStartMs) state.locationDriftStartMs = now;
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

  const showLocDrift = Boolean(state.locationDriftUnlocked && isActiveLocation);
  if (els.btnLocationDriftFound) {
    els.btnLocationDriftFound.classList.toggle("hidden", !showLocDrift);
  }
  const radarDriftBtn = els.exerciseInteractive.querySelector(".radar-drift-btn");
  if (radarDriftBtn) radarDriftBtn.classList.toggle("hidden", !showLocDrift);
}

export function renderArrivedCardState(target) {
  const hasStarted = state.exerciseStartedForIndex === state.currentIndex;
  const isTimed = Boolean(target.timed) && (target.exerciseType || "text") !== "text";

  if (hasStarted) {
    els.targetTimerNotice.classList.add("hidden");
    if (target.exerciseType === "location" && !state.exercise.locationFound) {
      const spotDist = getDistanceToPhotoSpot(target, state.userPos);
      const baseDist = getCheckpointToTargetDistance(target);
      const temp = getTemperatureScale(spotDist, target.targetLocationRadius || 10, baseDist);
      els.targetHint.textContent = temp ? temp.badge : "Zoeken…";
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
}

export function evaluateArrival() {
  const target = currentCheckpoint();
  if (!target || state.completed || !state.started) return;

  if (!state.userPos) {
    els.distancePill.textContent = "-- m";
    return;
  }

  const triggerRadius = target.radius || 25;
  const distance = haversineMeters(state.userPos.lat, state.userPos.lng, target.lat, target.lng);
  const insideZone = distance <= triggerRadius;

  if (insideZone) {
    const newlyArrived = state.arrivedForIndex !== state.currentIndex;
    state.arrivedForIndex = state.currentIndex;
    els.distancePill.textContent = "Aangekomen!";
    els.targetCard.classList.add("arrived");
    renderArrivedCardState(target);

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
      renderArrivedCardState(target);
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

export function renderHud() {
  const total = state.route.checkpoints.length;
  const target = currentCheckpoint();
  if (!target) return;

  els.hudStepLabel.textContent = `Punt ${state.currentIndex + 1} van ${total}`;
  els.hudProgressFill.style.width = `${Math.round((state.currentIndex / total) * 100)}%`;

  els.targetStepPill.textContent = `${state.currentIndex + 1}/${total}`;
  els.targetTitle.textContent = target.title;
  els.targetCard.classList.toggle("arrived", state.arrivedForIndex === state.currentIndex);
  els.targetTimerNotice.classList.add("hidden");
  els.btnOpenExercise.classList.toggle("hidden", state.arrivedForIndex !== state.currentIndex);

  renderCheckpointsOnMap();
  evaluateArrival();
}

export function triggerManualCheckpointArrival() {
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

export function updateUserPosition(lat, lng, accuracy) {
  state.userPos = { lat, lng, accuracy };
  renderUserOnMap();
  if (!state.hasAutoFittedInitial) {
    state.hasAutoFittedInitial = true;
    fitTargetAndUser();
  }
  evaluateArrival();
  if (onPositionUpdateCallback) onPositionUpdateCallback();
}

export function stopGpsTracking() {
  if (state.watchId !== null && "geolocation" in navigator) {
    navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
  }
}

export function startGpsTracking() {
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
        msg = "Geef toestemming voor je locatie in de browserinstellingen zodat we je kunnen begeleiden.";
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
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
  );
}
