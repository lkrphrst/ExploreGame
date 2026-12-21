// Pure frontend game logic tests executed via JavaScriptCore (jsc).
// Works both before modularization (extracting pure helpers from public/app.js)
// and after modularization (testing public/js/geo.js, media.js, collage.js directly).

function assert(cond, msg) {
  if (!cond) {
    throw new Error("ASSERTION FAILED: " + msg);
  }
}

function assertApprox(actual, expected, tol, msg) {
  if (Math.abs(actual - expected) > tol) {
    throw new Error(
      "ASSERTION FAILED: " + msg + " (got " + actual + ", expected " + expected + " +/-" + tol + ")"
    );
  }
}

function loadFileSafe(path) {
  try {
    return readFile(path);
  } catch (e) {
    return null;
  }
}

function stripExports(src) {
  return src
    .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/\bexport\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b)/g, "");
}

// Determine whether we are testing the modularized public/js/*.js or legacy public/app.js
const REPO = "/Users/raaphorst/Documents/GitHub/ExploreGame";
const geoSrc = loadFileSafe(REPO + "/public/js/geo.js");
const mediaSrc = loadFileSafe(REPO + "/public/js/media.js");
const collageSrc = loadFileSafe(REPO + "/public/js/collage.js");

let helpers;

if (geoSrc && mediaSrc && collageSrc) {
  // Modular mode: evaluate the pure modules directly (stripping ES import/export syntax for jsc script mode)
  const combined =
    stripExports(geoSrc) +
    "\n" +
    stripExports(mediaSrc) +
    "\n" +
    stripExports(collageSrc) +
    "\nreturn { haversineMeters, getTemperatureScale, calculateExercisePoints, normalizeDutchAnswer, matchesAcceptedKeywords, getPolaroidLayoutSlots, formatPlayDuration, formatDistance, formatClock, latLngToWorldPixel, applyRouteDirection };";
  helpers = new Function(combined)();
  print("Mode: ES Modules (public/js/geo.js, media.js, collage.js)");
} else {
  // Legacy baseline mode: extract the pure functions from public/app.js
  const appSrc = readFile(REPO + "/public/app.js");
  function extractFn(name) {
    const startRe = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
    const m = startRe.exec(appSrc);
    if (!m) throw new Error("Could not find function " + name + " in public/app.js");
    let idx = m.index;
    let depth = 0;
    let started = false;
    for (let i = idx; i < appSrc.length; i++) {
      if (appSrc[i] === "{") {
        depth++;
        started = true;
      } else if (appSrc[i] === "}") {
        depth--;
        if (started && depth === 0) {
          return appSrc.slice(idx, i + 1);
        }
      }
    }
    throw new Error("Unclosed function " + name);
  }
  const bundle = [
    "const POINTS_TEXT_COMPLETE = 25;",
    "const POINTS_CHALLENGE_BASE = 100;",
    "const POINTS_SPEED_BONUS_MAX = 50;",
    "const POINTS_WRONG_PENALTY = 15;",
    "const state = { exercise: { timedOut: false, secondsRemaining: 0, wrongAttempts: 0 } };",
    extractFn("haversineMeters"),
    extractFn("getTemperatureScale"),
    extractFn("calculateExercisePoints"),
    extractFn("normalizeDutchAnswer"),
    extractFn("escapeRegex"),
    extractFn("matchesAcceptedKeywords"),
    extractFn("getPolaroidLayoutSlots"),
    extractFn("formatPlayDuration"),
    extractFn("formatDistance"),
    extractFn("formatClock"),
    extractFn("latLngToWorldPixel"),
    "return { state, haversineMeters, getTemperatureScale, calculateExercisePoints, normalizeDutchAnswer, matchesAcceptedKeywords, getPolaroidLayoutSlots, formatPlayDuration, formatDistance, formatClock, latLngToWorldPixel };",
  ].join("\n");
  const raw = new Function(bundle)();
  helpers = Object.assign({}, raw, {
    calculateExercisePoints(cp, exState) {
      if (exState) {
        raw.state.exercise.timedOut = Boolean(exState.timedOut);
        raw.state.exercise.secondsRemaining = Number(exState.secondsRemaining) || 0;
        raw.state.exercise.wrongAttempts = Number(exState.wrongAttempts) || 0;
      }
      return raw.calculateExercisePoints(cp);
    },
  });
  print("Mode: Legacy monolith (public/app.js)");
}

// --- 1. Haversine distance ---
const dZero = helpers.haversineMeters(51.871, 5.406, 51.871, 5.406);
assertApprox(dZero, 0, 0.01, "Zero distance");
// Known distance in Tiel-Passewaaij (~284m)
const dTiel = helpers.haversineMeters(51.871296, 5.406679, 51.86931, 5.404088);
assertApprox(dTiel, 284, 5, "Tiel Klaproos -> Akelei distance");

// --- 2. Formatting ---
assert(helpers.formatDistance(42) === "42 m", "formatDistance meters");
assert(helpers.formatDistance(1550) === "1,55 km", "formatDistance km Dutch comma");
assert(helpers.formatClock(65) === "01:05", "formatClock 65s");
assert(helpers.formatPlayDuration(1000000, 1000000 + 95 * 60000) === "1u 35m", "formatPlayDuration 95m");

// --- 3. Scoring rules ---
assert(
  helpers.calculateExercisePoints({ exerciseType: "text", timed: false }, { timedOut: false }) === 25,
  "Text exercise awards 25 points"
);
assert(
  helpers.calculateExercisePoints({ exerciseType: "multiple_choice", timed: false }, { timedOut: false }) === 100,
  "Untimed MC awards 100 points"
);
assert(
  helpers.calculateExercisePoints(
    { exerciseType: "multiple_choice", timed: true, timeLimitSeconds: 60 },
    { timedOut: false, secondsRemaining: 30, wrongAttempts: 0 }
  ) === 125,
  "Timed MC at 50% time awards 125 points"
);
assert(
  helpers.calculateExercisePoints(
    { exerciseType: "multiple_choice", timed: true, timeLimitSeconds: 60 },
    { timedOut: false, secondsRemaining: 30, wrongAttempts: 1 }
  ) === 110,
  "Timed MC with 1 wrong attempt deducts 15 from speed bonus"
);
assert(
  helpers.calculateExercisePoints(
    { exerciseType: "multiple_choice", timed: true, timeLimitSeconds: 60 },
    { timedOut: false, secondsRemaining: 30, wrongAttempts: 5 }
  ) === 100,
  "Wrong attempts never drop MC below 100 base points"
);
assert(
  helpers.calculateExercisePoints(
    { exerciseType: "audio", audioValidationMode: "speech", timed: true, timeLimitSeconds: 60 },
    { timedOut: false, secondsRemaining: 55, wrongAttempts: 0 }
  ) === 100,
  "Speech audio is strict pass/fail (100, no speed bonus)"
);
assert(
  helpers.calculateExercisePoints(
    { exerciseType: "multiple_choice", timed: true, timeLimitSeconds: 60 },
    { timedOut: true, secondsRemaining: 0, wrongAttempts: 0 }
  ) === 0,
  "Timed out exercise awards 0 points"
);

// --- 4. Relative Warm/Cold Temperature Scale (40m, 100m, 340m) ---
// 100m target, radius 10m (span=90m)
assert(helpers.getTemperatureScale(8, 10, 100).cls === "found", "<=10m is found");
assert(helpers.getTemperatureScale(22, 10, 100).cls === "temp-hot", "13% on 100m is Heel warm (<=15%)");
assert(helpers.getTemperatureScale(28, 10, 100).cls === "temp-warm", "20% on 100m is Warm (>15%)");
assert(helpers.getTemperatureScale(88, 10, 100).cls === "temp-lukewarm", "12m closer on 100m jumps to Lauw");
assert(helpers.getTemperatureScale(100, 10, 100).cls === "temp-cold", "At start point is Koud");
assert(helpers.getTemperatureScale(125, 10, 100).cls === "temp-freezing", "Wrong direction is IJskoud");
// 340m long canal target (Inundatiekanaal!)
assert(helpers.getTemperatureScale(325, 10, 340).cls === "temp-lukewarm", "15m toward 340m target is already Lauw");
assert(helpers.getTemperatureScale(55, 10, 340).cls === "temp-hot", "13.6% on 340m is Heel warm");
assert(helpers.getTemperatureScale(375, 10, 340).cls === "temp-freezing", "35m wrong way on 340m is IJskoud");

// --- 5. Dutch Speech & Synonym matching ---
assert(helpers.normalizeDutchAnswer("De Café-Molen!") === "de cafe molen", "normalizeDutchAnswer strips accents & punct");
assert(helpers.matchesAcceptedKeywords("Ik denk een korenmolen!", ["molen", "korenmolen"]), "Matches synonym in sentence");
assert(!helpers.matchesAcceptedKeywords("kasteel", ["as"]), "Short keyword does not falsely match substring inside word");
assert(helpers.matchesAcceptedKeywords("De Wijnkers", ["kers", "wijnkers"]), "Case-insensitive keyword match");

// --- 6. Polaroid 9:16 Layout bounds (1..6 photos) ---
for (let n = 1; n <= 6; n++) {
  const slots = helpers.getPolaroidLayoutSlots(n);
  assert(slots.length === n, "Polaroid slot count matches n=" + n);
  slots.forEach((s) => {
    const rad = (Math.abs(s.angle) * Math.PI) / 180;
    const bw = (s.w * Math.cos(rad) + s.h * Math.sin(rad)) / 2;
    const bh = (s.h * Math.cos(rad) + s.w * Math.sin(rad)) / 2;
    assert(s.cx - bw >= 30 && s.cx + bw <= 1050, "Polaroid X within 1080 bounds for n=" + n);
    assert(s.cy - bh >= 430 && s.cy + bh <= 1670, "Polaroid Y within stage bounds for n=" + n);
  });
}

// --- 7. Reverse route direction ---
const origStops = [{ id: "a" }, { id: "b" }, { id: "c" }];
const fwdStops = helpers.applyRouteDirection(origStops, false);
const revStops = helpers.applyRouteDirection(origStops, true);
assert(fwdStops.map((s) => s.id).join(",") === "a,b,c", "Forward route preserves order");
assert(revStops.map((s) => s.id).join(",") === "c,b,a", "Reverse route starts at last stop");
assert(origStops.map((s) => s.id).join(",") === "a,b,c", "applyRouteDirection does not mutate original array");

print("ALL FRONTEND LOGIC TESTS PASSED");
