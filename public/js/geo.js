// Pure geometry, formatting, scoring, and warm/cold scale helpers.
// Shared by both the player frontend (public/js/app.js) and Admin Panel (admin/admin.js).

export const POINTS_TEXT_COMPLETE = 25;
export const POINTS_CHALLENGE_BASE = 100;
export const POINTS_SPEED_BONUS_MAX = 50;
export const POINTS_WRONG_PENALTY = 15;

export const STREET_FACTOR = 1.25;
export const WALK_SPEED_KMH = 3.5;
export const EXERCISE_MINUTES = {
  text: 2.5,
  multiple_choice: 3.5,
  picture: 5.0,
  audio: 4.5,
  location: 6.5,
};

export function haversineMeters(lat1, lng1, lat2, lng2) {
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
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatDistance(meters) {
  if (meters == null || Number.isNaN(meters)) return "-- m";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2).replace(".", ",")} km`;
}

export function formatClock(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatTimeLimitLabel(seconds) {
  const s = Math.max(5, Math.round(Number(seconds) || 60));
  if (s < 60) return `${s} sec`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${mins} min` : `${mins} min ${rem} sec`;
}

export function formatDurationDutch(totalMinutes) {
  const mins = Math.max(5, Math.round(totalMinutes / 5) * 5);
  if (mins < 60) return `~${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `~${h} uur` : `~${h}u ${m}m`;
}

export function formatPlayDuration(startedAt, completedAt) {
  if (!startedAt || !completedAt || completedAt <= startedAt) return "";
  const totalMins = Math.max(1, Math.round((completedAt - startedAt) / 60000));
  if (totalMins < 60) return `${totalMins} min`;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m === 0 ? `${h} uur` : `${h}u ${m}m`;
}

export function computeRouteStats(checkpoints) {
  if (!Array.isArray(checkpoints) || checkpoints.length === 0) {
    return { straightMeters: 0, estKm: 0, totalMinutes: 0 };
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
  return { straightMeters, estKm, totalMinutes: walkMins + taskMins };
}

export function getDistanceToPhotoSpot(cp, userPos) {
  if (
    !cp ||
    !userPos ||
    typeof cp.targetLocationLat !== "number" ||
    typeof cp.targetLocationLng !== "number"
  ) {
    return null;
  }
  return haversineMeters(userPos.lat, userPos.lng, cp.targetLocationLat, cp.targetLocationLng);
}

export function getCheckpointToTargetDistance(cp) {
  if (
    !cp ||
    typeof cp.lat !== "number" ||
    typeof cp.lng !== "number" ||
    typeof cp.targetLocationLat !== "number" ||
    typeof cp.targetLocationLng !== "number"
  ) {
    return null;
  }
  return haversineMeters(cp.lat, cp.lng, cp.targetLocationLat, cp.targetLocationLng);
}

export function getTemperatureScale(dist, targetRadius, baseDist) {
  if (dist == null || Number.isNaN(dist)) return null;
  if (dist <= targetRadius) {
    return { cls: "found", badge: "Gevonden! 🎯" };
  }

  const effectiveBase = Math.max(
    baseDist != null && !Number.isNaN(baseDist) ? baseDist : 100,
    targetRadius + 15
  );
  const span = Math.max(15, effectiveBase - targetRadius);
  const ratio = (dist - targetRadius) / span;
  const wrongWayBuffer = Math.min(25, Math.max(12, span * 0.18));

  if (dist > effectiveBase + wrongWayBuffer) {
    return { cls: "temp-freezing", badge: "IJskoud 🥶" };
  }
  if (ratio <= 0.15 || dist <= targetRadius + 5) {
    return { cls: "temp-hot", badge: "Heel warm 🔥" };
  }
  if (ratio <= 0.55) {
    return { cls: "temp-warm", badge: "Warm ☀️" };
  }
  if (ratio <= 0.9 || dist <= effectiveBase - 12) {
    return { cls: "temp-lukewarm", badge: "Lauw 🌤️" };
  }
  return { cls: "temp-cold", badge: "Koud ❄️" };
}

export function calculateExercisePoints(cp, exState) {
  if (exState && exState.timedOut) return 0;

  const type = (cp && cp.exerciseType) || "text";
  if (type === "text") return POINTS_TEXT_COMPLETE;

  // Audio Speech Recognition is strict pass/fail (no speed bonus, no partial deductions)
  if (type === "audio" && cp && cp.audioValidationMode === "speech") {
    return POINTS_CHALLENGE_BASE;
  }

  let bonus = 0;
  if (cp && cp.timed) {
    const limit = Math.max(5, Number(cp.timeLimitSeconds) || 60);
    const remaining = Math.max(0, (exState && exState.secondsRemaining) || 0);
    const rawSpeedBonus = Math.round((remaining / limit) * POINTS_SPEED_BONUS_MAX);
    const penalty = ((exState && exState.wrongAttempts) || 0) * POINTS_WRONG_PENALTY;
    bonus = Math.max(0, rawSpeedBonus - penalty);
  }
  return POINTS_CHALLENGE_BASE + bonus;
}

export function latLngToWorldPixel(lat, lng, zoom) {
  const scale = 256 * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function applyRouteDirection(checkpoints, reverse = false) {
  const list = Array.isArray(checkpoints) ? checkpoints.slice() : [];
  return reverse ? list.reverse() : list;
}
