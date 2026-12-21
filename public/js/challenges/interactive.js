import {
  escapeHtml,
  getCheckpointToTargetDistance,
  getDistanceToPhotoSpot,
  getTemperatureScale,
} from "../geo.js";
import { evaluateDriftFailsafes, syncDemoButtons } from "../gps.js";
import { downscaleImageSourceToJpegBlob } from "../media.js";
import {
  currentCheckpoint,
  currentStorageRouteId,
  els,
  lockPendingExercisePoints,
  state,
} from "../state.js";
import { savePhotoToDb } from "../storage.js";

export function renderMultipleChoiceUI(cp, ctx) {
  const options = Array.isArray(cp.options) ? cp.options : [];
  const letters = "ABCDEFGH";
  const list = document.createElement("div");
  list.className = "mc-list";

  options.forEach((optText, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mc-choice-btn";
    if (state.exercise.solved && idx === cp.correctOptionIndex) btn.classList.add("correct");
    btn.innerHTML = `<span class="mc-letter">${letters[idx] || idx + 1}</span><span>${escapeHtml(optText)}</span>`;

    btn.addEventListener("click", () => {
      if (state.exercise.solved || state.exercise.timedOut) return;
      list.querySelectorAll(".mc-choice-btn").forEach((b) => b.classList.remove("wrong", "correct"));

      if (idx === cp.correctOptionIndex) {
        btn.classList.add("correct");
        state.exercise.solved = true;
        ctx.stopExerciseTimer();
        lockPendingExercisePoints(cp);
        ctx.setExerciseFeedback("Goed antwoord! 🎉", "success");
      } else {
        btn.classList.add("wrong", "wrong-used");
        btn.disabled = true;
        state.exercise.wrongAttempts += 1;
        ctx.setExerciseFeedback("Helaas, probeer het opnieuw.", "error");
      }
      ctx.updateCompleteButtonState();
    });

    list.appendChild(btn);
  });

  els.exerciseInteractive.innerHTML = "";
  els.exerciseInteractive.appendChild(list);
  els.exerciseInteractive.classList.remove("hidden");
}

async function acceptCapturedPhotoBlob(blob, ctx) {
  const cp = currentCheckpoint();
  if (!cp || !blob) return;

  if (state.exercise.photoObjectUrl) URL.revokeObjectURL(state.exercise.photoObjectUrl);
  state.exercise.photoObjectUrl = URL.createObjectURL(blob);
  state.exercise.solved = true;
  state.exercise.photoProcessing = false;
  ctx.stopExerciseTimer();
  lockPendingExercisePoints(cp);
  ctx.setExerciseFeedback("Foto vastgelegd!", "success");

  await savePhotoToDb(currentStorageRouteId(), cp, state.currentIndex, blob);
  renderPictureChallengeUI(ctx);
  ctx.updateCompleteButtonState();
}

async function processNativeCameraPhoto(file, ctx) {
  ctx.setExerciseFeedback("", "");
  state.exercise.photoProcessing = true;
  renderPictureChallengeUI(ctx);

  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Foto kon niet worden gelezen."));
      el.src = tempUrl;
    });
    const blob = await downscaleImageSourceToJpegBlob(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height
    );
    await acceptCapturedPhotoBlob(blob, ctx);
  } catch (err) {
    state.exercise.photoProcessing = false;
    ctx.setExerciseFeedback(
      err && err.message === "DARK_FRAME"
        ? "De foto is helemaal donker of afgedekt. Haal je vinger van de lens en maak een nieuwe foto."
        : "Foto verwerken mislukt. Probeer het opnieuw.",
      "error"
    );
    renderPictureChallengeUI(ctx);
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

export function renderPictureChallengeUI(ctx) {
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

  if (state.exercise.photoProcessing) {
    const busyBtn = document.createElement("button");
    busyBtn.type = "button";
    busyBtn.className = "btn btn-primary btn-block";
    busyBtn.disabled = true;
    busyBtn.textContent = "📷 Foto verwerken…";
    box.appendChild(busyBtn);
  } else {
    const label = document.createElement("label");
    label.className = "btn btn-primary btn-block";
    label.innerHTML = `<span>${
      state.exercise.photoObjectUrl ? "📷 Nieuwe foto maken" : "📷 Maak een foto"
    }</span>`;

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "user");
    input.hidden = true;
    input.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      processNativeCameraPhoto(file, ctx);
      e.target.value = "";
    });
    label.appendChild(input);
    box.appendChild(label);
  }

  els.exerciseInteractive.appendChild(box);
  els.exerciseInteractive.classList.remove("hidden");
}

export function markLocationChallengeFound(cp, ctx) {
  if (!cp || state.exercise.locationFound || state.exercise.timedOut) return false;
  state.exercise.locationFound = true;
  state.exercise.solved = true;
  state.locationDriftStartMs = null;
  state.locationDriftUnlocked = false;
  if (els.btnLocationDriftFound) els.btnLocationDriftFound.classList.add("hidden");
  ctx.stopExerciseTimer();
  lockPendingExercisePoints(cp);
  ctx.setExerciseFeedback("", "");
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

export function updateLocationChallengeDistance(ctx) {
  const cp = currentCheckpoint();
  if (!cp || cp.exerciseType !== "location" || state.arrivedForIndex !== state.currentIndex) return;
  if (state.exercise.timedOut && !state.exercise.locationFound) return;

  const targetRadius = cp.targetLocationRadius || 10;
  const dist = getDistanceToPhotoSpot(cp, state.userPos);

  let justFound = false;
  if (dist != null && dist <= targetRadius && !state.exercise.locationFound) {
    justFound = markLocationChallengeFound(cp, ctx);
  }

  const radarBox = els.exerciseInteractive.querySelector(".location-radar-box");
  const radarDistEl = els.exerciseInteractive.querySelector(".radar-distance");
  const radarLabelEl = els.exerciseInteractive.querySelector(".radar-label");
  const radarDriftBtn = els.exerciseInteractive.querySelector(".radar-drift-btn");

  if (radarBox && radarDistEl && radarLabelEl) {
    radarBox.classList.remove(
      "temp-freezing",
      "temp-cold",
      "temp-lukewarm",
      "temp-warm",
      "temp-hot",
      "found"
    );
    if (state.exercise.locationFound) {
      radarBox.classList.add("found");
      radarLabelEl.classList.add("hidden");
      radarDistEl.textContent = "Gevonden! 🎯";
      if (radarDriftBtn) radarDriftBtn.classList.add("hidden");
    } else {
      const temp = getTemperatureScale(dist, targetRadius, getCheckpointToTargetDistance(cp));
      radarLabelEl.classList.remove("hidden");
      radarLabelEl.textContent = "Warm / koud";
      if (temp) {
        radarBox.classList.add(temp.cls);
        radarDistEl.textContent = temp.badge;
      } else {
        radarDistEl.textContent = "Zoeken…";
      }
      if (radarDriftBtn) radarDriftBtn.classList.toggle("hidden", !state.locationDriftUnlocked);
    }
  }

  ctx.updateCompleteButtonState();
  evaluateDriftFailsafes();

  if (justFound && els.modalExercise.classList.contains("hidden")) {
    ctx.openExerciseModal(false);
  }
}

export function renderLocationChallengeUI(ctx) {
  els.exerciseInteractive.innerHTML = `
    <div class="location-radar-box">
      <div class="radar-row">
        <span class="radar-label">Warm / koud</span>
        <span class="radar-distance">Zoeken…</span>
      </div>
      <button type="button" class="radar-drift-btn ${
        state.locationDriftUnlocked && !state.exercise.locationFound ? "" : "hidden"
      }">GPS blijft hangen? Ik sta op de plek</button>
    </div>
  `;
  const driftBtn = els.exerciseInteractive.querySelector(".radar-drift-btn");
  if (driftBtn) {
    driftBtn.addEventListener("click", () => {
      const cp = currentCheckpoint();
      if (markLocationChallengeFound(cp, ctx)) updateLocationChallengeDistance(ctx);
    });
  }
  els.exerciseInteractive.classList.remove("hidden");
  updateLocationChallengeDistance(ctx);
}
