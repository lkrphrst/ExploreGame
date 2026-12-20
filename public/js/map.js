import { escapeHtml } from "./geo.js";
import {
  HEADING_SMOOTHING_ALPHA,
  currentCheckpoint,
  isDemoMode,
  state,
} from "./state.js";

let map = null;
let userMarker = null;
let userAccuracyCircle = null;
let targetMarker = null;
let targetRadiusCircle = null;
let completedLayerGroup = null;

export function getMap() {
  return map;
}

export function initMap(initialLat, initialLng, { onDemoMapClick } = {}) {
  map = L.map("map", { zoomControl: false, attributionControl: true }).setView(
    [initialLat, initialLng],
    15
  );

  L.tileLayer(state.mapConfig.tileUrl, {
    maxZoom: state.mapConfig.maxZoom || 19,
    attribution: state.mapConfig.tileAttribution || "&copy; OpenStreetMap contributors",
  }).addTo(map);

  completedLayerGroup = L.layerGroup().addTo(map);

  if (isDemoMode && onDemoMapClick) {
    map.on("click", (e) => {
      if (!state.started || state.completed) return;
      onDemoMapClick(e.latlng.lat, e.latlng.lng);
    });
  }
}

export function setMapView(lat, lng, zoom = 15, animate = false) {
  if (!map) return;
  map.setView([lat, lng], zoom, animate ? { animate: true } : undefined);
}

export function invalidateMapSize() {
  if (map) map.invalidateSize();
}

export function clearUserLayers() {
  if (userMarker && map) {
    map.removeLayer(userMarker);
    userMarker = null;
  }
  if (userAccuracyCircle && map) {
    map.removeLayer(userAccuracyCircle);
    userAccuracyCircle = null;
  }
}

export function renderCheckpointsOnMap() {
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
  const cone = markerEl && markerEl.querySelector(".user-heading-cone");
  if (!cone) return;
  if (state.heading === null || Number.isNaN(state.heading)) {
    cone.classList.add("hidden");
    return;
  }
  cone.classList.remove("hidden");
  cone.style.setProperty("--heading", `${state.heading.toFixed(1)}deg`);
}

export function updateHeading(rawDeg) {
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
  return typeof window.orientation === "number" ? window.orientation : 0;
}

function handleDeviceOrientation(event) {
  if (!state.started || state.completed || isDemoMode) return;

  if (typeof event.webkitCompassHeading === "number" && !Number.isNaN(event.webkitCompassHeading)) {
    if (typeof event.webkitCompassAccuracy === "number" && event.webkitCompassAccuracy < 0) return;
    state.hasAbsoluteCompass = true;
    state.hasCompassReading = true;
    updateHeading(event.webkitCompassHeading + getScreenOrientationAngle());
    return;
  }

  if (typeof event.alpha === "number" && !Number.isNaN(event.alpha)) {
    const isAbsolute = event.type === "deviceorientationabsolute" || event.absolute === true;
    if (isAbsolute) {
      state.hasAbsoluteCompass = true;
    } else {
      return;
    }
    state.hasCompassReading = true;
    updateHeading(360 - event.alpha + getScreenOrientationAngle());
  }
}

export function startCompassTracking() {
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

export function stopCompassTracking() {
  if (!state.compassListening) return;
  state.compassListening = false;
  window.removeEventListener("deviceorientationabsolute", handleDeviceOrientation, true);
  window.removeEventListener("deviceorientation", handleDeviceOrientation, true);
}

export function requestCompassPermissionIfNeeded() {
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
        .then((res) => {
          if (res === "granted") startCompassTracking();
        })
        .catch(() => {});
    } catch {
      // Ignore
    }
  } else {
    startCompassTracking();
  }
}

export function renderUserOnMap() {
  if (!map || !state.userPos) return;
  const { lat, lng, accuracy } = state.userPos;

  if (!userMarker) {
    const coneHiddenClass = state.heading === null ? "hidden" : "";
    const coneStyle = state.heading !== null ? `style="--heading:${state.heading.toFixed(1)}deg"` : "";
    const userIcon = L.divIcon({
      className: "",
      html: `<div class="user-dot-wrap">
        <div class="user-heading-cone ${coneHiddenClass}" ${coneStyle}>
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

export function fitTargetAndUser() {
  const target = currentCheckpoint();
  if (!map || !target) return;
  if (state.userPos) {
    const bounds = L.latLngBounds([state.userPos.lat, state.userPos.lng], [target.lat, target.lng]);
    map.fitBounds(bounds.pad(0.32), { maxZoom: 17, animate: true });
  } else {
    map.setView([target.lat, target.lng], 16, { animate: true });
  }
}
