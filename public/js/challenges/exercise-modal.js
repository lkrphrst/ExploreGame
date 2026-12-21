import { calculateExercisePoints, escapeHtml, formatClock } from "../geo.js";
import { renderHud, resetDriftTimers, syncDemoButtons } from "../gps.js";
import { fitTargetAndUser } from "../map.js";
import {
  currentCheckpoint,
  currentRouteId,
  currentStorageRouteId,
  els,
  lockPendingExercisePoints,
  persistProgress,
  resetExerciseStateFields,
  sessionToken,
  state,
} from "../state.js";
import { enqueueProgressSync, loadPhotoFromDb } from "../storage.js";
import { addScore, showToast } from "../ui.js";
import { renderSoundAudioUI, stopAudioRecording } from "./audio-sound.js";
import { renderSpeechAudioUI, stopSpeechRecognition } from "./audio-speech.js";
import {
  markLocationChallengeFound,
  renderLocationChallengeUI,
  renderMultipleChoiceUI,
  renderPictureChallengeUI,
  updateLocationChallengeDistance,
} from "./interactive.js";

let onRouteCompleteCallback = null;

export function setOnRouteComplete(fn) {
  onRouteCompleteCallback = fn || null;
}

export function stopExerciseTimer() {
  if (state.exercise.timerInterval) {
    clearInterval(state.exercise.timerInterval);
    state.exercise.timerInterval = null;
  }
}

export function resetExerciseState() {
  stopExerciseTimer();
  stopSpeechRecognition();
  stopAudioRecording(true);
  resetExerciseStateFields();
}

export function setExerciseFeedback(text, kind) {
  if (!text) {
    els.exerciseFeedback.className = "exercise-feedback hidden";
    els.exerciseFeedback.textContent = "";
    return;
  }
  els.exerciseFeedback.textContent = text;
  els.exerciseFeedback.className = `exercise-feedback ${kind || "success"}`;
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
  if (secs <= 10) els.exerciseTimerPill.classList.add("danger");
  else if (secs <= 20) els.exerciseTimerPill.classList.add("warning");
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
      stopSpeechRecognition();
      stopAudioRecording(true);
      state.exercise.timedOut = true;
      state.exercise.pointsAwarded = 0;
      els.exerciseTimeoutBox.classList.remove("hidden");
      els.exerciseInteractive.classList.add("hidden");
      setExerciseFeedback("", "");
      updateCompleteButtonState();
      if (els.modalExercise.classList.contains("hidden")) {
        els.modalExercise.classList.remove("hidden");
      }
    }
  }, 1000);
}

export function updateCompleteButtonState() {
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
  els.btnSkipExercise.classList.toggle(
    "hidden",
    !canSkip || !els.skipConfirmBox.classList.contains("hidden")
  );
  if (!canSkip) els.skipConfirmBox.classList.add("hidden");

  if (type === "text") {
    els.btnCompleteExercise.disabled = false;
    els.btnCompleteExercise.textContent = "Voltooien";
  } else if (type === "multiple_choice") {
    els.btnCompleteExercise.disabled = !state.exercise.solved;
    els.btnCompleteExercise.textContent = state.exercise.solved
      ? "Volgende locatie"
      : "Kies eerst het juiste antwoord";
  } else if (type === "picture") {
    els.btnCompleteExercise.disabled = !state.exercise.solved;
    els.btnCompleteExercise.textContent = state.exercise.solved ? "Voltooien" : "Maak eerst een foto";
  } else if (type === "audio") {
    const mode = cp.audioValidationMode === "speech" ? "speech" : "sound";
    els.btnCompleteExercise.disabled = !state.exercise.solved;
    els.btnCompleteExercise.textContent = state.exercise.solved
      ? "Voltooien"
      : mode === "speech"
      ? "Geef eerst het juiste antwoord"
      : "Neem eerst audio op";
  } else if (type === "location") {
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
    cp.exerciseType === "picture" || cp.exerciseType === "text"
      ? "image"
      : cp.exerciseType === "audio"
      ? "audio"
      : cp.mediaType;

  els.exerciseMedia.classList.remove("hidden");
  els.exerciseMedia.innerHTML =
    kind === "audio"
      ? `<audio controls src="${escapeHtml(cp.mediaUrl)}"></audio>`
      : `<img src="${escapeHtml(cp.mediaUrl)}" alt="Opdrachtafbeelding" />`;
}

function renderAudioChallengeUI() {
  const cp = currentCheckpoint();
  els.exerciseInteractive.innerHTML = "";
  const box = document.createElement("div");
  box.className = "capture-box";

  if (cp && cp.audioValidationMode === "speech") {
    renderSpeechAudioUI(box, challengeCtx);
  } else {
    renderSoundAudioUI(box, cp, challengeCtx);
  }

  els.exerciseInteractive.appendChild(box);
  els.exerciseInteractive.classList.remove("hidden");
}

const challengeCtx = {
  stopExerciseTimer,
  setExerciseFeedback,
  updateCompleteButtonState,
  renderAudioUI: renderAudioChallengeUI,
  openExerciseModal: (forceReset) => openExerciseModal(forceReset),
};

export function refreshLocationChallengeDistance() {
  updateLocationChallengeDistance(challengeCtx);
}

export function triggerManualLocationFound() {
  const cp = currentCheckpoint();
  if (markLocationChallengeFound(cp, challengeCtx)) {
    updateLocationChallengeDistance(challengeCtx);
    if (els.modalExercise.classList.contains("hidden")) openExerciseModal(false);
  }
}

export function openExerciseModal(forceReset = false) {
  const target = currentCheckpoint();
  if (!target) return;
  const type = target.exerciseType || "text";

  const isFreshOpen = forceReset || state.exercise.index !== state.currentIndex;
  if (isFreshOpen) {
    resetExerciseState();
    state.exercise.index = state.currentIndex;
    if (type === "text") state.exercise.solved = true;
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
    if (!state.exercise.timedOut) renderMultipleChoiceUI(target, challengeCtx);
    else els.exerciseInteractive.classList.add("hidden");
  } else if (type === "picture") {
    if (!state.exercise.timedOut) {
      renderPictureChallengeUI(challengeCtx);
      if (isFreshOpen && !state.exercise.photoObjectUrl) {
        const expectedIndex = state.currentIndex;
        loadPhotoFromDb(currentStorageRouteId(), target.id).then((stored) => {
          if (
            !stored ||
            !stored.blob ||
            state.currentIndex !== expectedIndex ||
            state.exercise.index !== expectedIndex ||
            state.exercise.photoObjectUrl
          ) {
            return;
          }
          state.exercise.photoObjectUrl = URL.createObjectURL(stored.blob);
          state.exercise.solved = true;
          stopExerciseTimer();
          lockPendingExercisePoints(target);
          setExerciseFeedback("Opgeslagen foto hersteld!", "success");
          renderPictureChallengeUI(challengeCtx);
          updateCompleteButtonState();
        });
      }
    } else {
      els.exerciseInteractive.classList.add("hidden");
    }
  } else if (type === "audio") {
    if (!state.exercise.timedOut) renderAudioChallengeUI();
    else els.exerciseInteractive.classList.add("hidden");
  } else if (type === "location") {
    if (!state.exercise.timedOut || state.exercise.locationFound) {
      renderLocationChallengeUI(challengeCtx);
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

export function closeExerciseModal() {
  stopSpeechRecognition();
  els.modalExercise.classList.add("hidden");
}

export function completeCurrentCheckpoint(skipped = false) {
  const target = currentCheckpoint();
  let earnedPoints = 0;
  if (!skipped && target) {
    earnedPoints =
      state.exercise.pointsAwarded !== null
        ? state.exercise.pointsAwarded
        : calculateExercisePoints(target, state.exercise);
  }

  closeExerciseModal();
  resetExerciseState();
  if (earnedPoints > 0) addScore(earnedPoints);
  const total = state.route.checkpoints.length;

  if (state.currentIndex + 1 >= total) {
    state.currentIndex = total;
    state.completed = true;
    state.completedAt = Date.now();
    resetDriftTimers();
    persistProgress();
    enqueueProgressSync(sessionToken, currentRouteId(), state.teamName, {
      currentIndex: state.currentIndex,
      completed: true,
      score: state.score,
    });
    if (onRouteCompleteCallback) onRouteCompleteCallback();
    return;
  }

  state.currentIndex += 1;
  state.arrivedForIndex = null;
  state.exerciseStartedForIndex = null;
  resetDriftTimers();
  persistProgress();
  enqueueProgressSync(sessionToken, currentRouteId(), state.teamName, {
    currentIndex: state.currentIndex,
    completed: false,
    score: state.score,
  });
  renderHud();
  fitTargetAndUser();
  showToast(`Volgend GPS-punt ontgrendeld! (${state.currentIndex + 1} van ${total})`);
}
