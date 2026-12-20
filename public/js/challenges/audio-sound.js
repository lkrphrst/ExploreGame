import { escapeHtml, formatClock } from "../geo.js";
import {
  AUDIO_RMS_THRESHOLD,
  AUDIO_SAMPLE_INTERVAL_MS,
  pickSupportedAudioMimeType,
} from "../media.js";
import {
  currentCheckpoint,
  els,
  isDemoMode,
  lockPendingExercisePoints,
  state,
} from "../state.js";

export function stopAudioAnalysis() {
  if (state.exercise.audioSampleInterval) {
    clearInterval(state.exercise.audioSampleInterval);
    state.exercise.audioSampleInterval = null;
  }
  if (state.exercise.audioContext) {
    try {
      state.exercise.audioContext.close();
    } catch {
      // Ignore
    }
    state.exercise.audioContext = null;
  }
  state.exercise.audioAnalyser = null;
  state.exercise.currentVolumeLevel = 0;
}

export function stopAudioRecording(discard = false) {
  if (state.exercise.recordingTimer) {
    clearInterval(state.exercise.recordingTimer);
    state.exercise.recordingTimer = null;
  }
  stopAudioAnalysis();
  const activeRecorder = state.exercise.mediaRecorder;
  if (activeRecorder) {
    if (discard) activeRecorder.onstop = null;
    if (activeRecorder.state !== "inactive") {
      try {
        activeRecorder.stop();
      } catch {
        // Ignore
      }
    }
  }
  if (state.exercise.recordingStream) {
    state.exercise.recordingStream.getTracks().forEach((t) => t.stop());
    state.exercise.recordingStream = null;
  }
  state.exercise.mediaRecorder = null;
  state.exercise.audioRecording = false;
}

function finalizeSoundRecordingAttempt(ctx) {
  const cp = currentCheckpoint();
  const requiredSecs = Math.max(1, Number(cp && cp.minSoundSeconds) || 3);
  const activeSecs = state.exercise.activeSoundSeconds || 0;

  if (activeSecs >= requiredSecs) {
    state.exercise.solved = true;
    ctx.stopExerciseTimer();
    lockPendingExercisePoints(cp);
    ctx.setExerciseFeedback("Geluid goedgekeurd! 🎙️", "success");
  } else {
    const heardLabel = activeSecs.toFixed(1).replace(".", ",");
    ctx.setExerciseFeedback(
      `Te weinig actief geluid gehoord (${heardLabel} van ${requiredSecs} sec). Praat of zing duidelijker en probeer het nog eens.`,
      "error"
    );
  }
  ctx.renderAudioUI();
  ctx.updateCompleteButtonState();
}

function stopAndValidateSoundRecording(ctx) {
  const activeRecorder = state.exercise.mediaRecorder;
  if (state.exercise.recordingTimer) {
    clearInterval(state.exercise.recordingTimer);
    state.exercise.recordingTimer = null;
  }
  stopAudioAnalysis();
  state.exercise.audioRecording = false;

  if (activeRecorder && activeRecorder.state !== "inactive") {
    try {
      activeRecorder.stop();
      return;
    } catch {
      // Fall through
    }
  }

  if (state.exercise.recordingStream) {
    state.exercise.recordingStream.getTracks().forEach((t) => t.stop());
    state.exercise.recordingStream = null;
  }
  state.exercise.mediaRecorder = null;
  finalizeSoundRecordingAttempt(ctx);
}

async function startMicrophoneRecording(ctx) {
  ctx.setExerciseFeedback("", "");
  state.exercise.audioError = null;
  state.exercise.audioErrorDetail = "";

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    state.exercise.audioError = "unsupported";
    state.exercise.audioErrorDetail = window.isSecureContext
      ? "getUserMedia niet beschikbaar"
      : "HTTPS vereist voor microfoon";
    ctx.renderAudioUI();
    return;
  }

  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = (err && err.name) || "Error";
    const msg = (err && err.message) || "";
    state.exercise.audioErrorDetail = msg ? `${name}: ${msg}` : name;
    state.exercise.audioError =
      name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError"
        ? "denied"
        : "error";
    ctx.renderAudioUI();
    return;
  }

  if (els.modalExercise.classList.contains("hidden") || state.exercise.timedOut) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  if (AudioCtx) {
    try {
      audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") await audioCtx.resume();
    } catch {
      audioCtx = null;
    }
  }

  state.exercise.recordingStream = stream;
  state.exercise.recordingChunks = [];
  state.exercise.recordingSeconds = 0;
  state.exercise.activeSoundSeconds = 0;
  state.exercise.currentVolumeLevel = 0;
  state.exercise.audioRecording = true;

  if (audioCtx) {
    try {
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);
      state.exercise.audioContext = audioCtx;
      state.exercise.audioAnalyser = analyser;

      const timeData = new Uint8Array(analyser.fftSize);
      const cp = currentCheckpoint();
      const requiredSecs = Math.max(1, Number(cp && cp.minSoundSeconds) || 3);

      state.exercise.audioSampleInterval = setInterval(() => {
        if (!state.exercise.audioRecording || !state.exercise.audioAnalyser) return;
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const isActiveSound = rms >= AUDIO_RMS_THRESHOLD;
        if (isActiveSound) state.exercise.activeSoundSeconds += AUDIO_SAMPLE_INTERVAL_MS / 1000;

        const levelPct = Math.min(100, Math.round((rms / 0.16) * 100));
        state.exercise.currentVolumeLevel = levelPct;

        const levelEl = document.getElementById("audio-level-fill");
        const progEl = document.getElementById("audio-progress-fill");
        const counterEl = document.getElementById("audio-active-counter");
        const statusEl = document.getElementById("audio-meter-status");

        if (levelEl) {
          levelEl.style.width = `${levelPct}%`;
          levelEl.classList.toggle("active", isActiveSound);
        }
        const progressPct = Math.min(
          100,
          Math.round((state.exercise.activeSoundSeconds / requiredSecs) * 100)
        );
        const reached = state.exercise.activeSoundSeconds >= requiredSecs;
        if (progEl) {
          progEl.style.width = `${progressPct}%`;
          progEl.classList.toggle("ready", reached);
        }
        if (counterEl) {
          const shown = Math.min(requiredSecs, state.exercise.activeSoundSeconds)
            .toFixed(1)
            .replace(".", ",");
          counterEl.textContent = `${shown} / ${requiredSecs} sec geluid`;
        }
        if (statusEl) {
          statusEl.textContent = reached
            ? "✓ Voldoende geluid! Tik op Opname stoppen als jullie klaar zijn."
            : isActiveSound
            ? "Geluid gehoord — ga door!"
            : "Stilte telt niet mee — praat, zing of maak geluid.";
        }
      }, AUDIO_SAMPLE_INTERVAL_MS);
    } catch {
      // Fallback if Web Audio API fails
    }
  }

  if (typeof window.MediaRecorder !== "undefined") {
    try {
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      state.exercise.mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) state.exercise.recordingChunks.push(ev.data);
      };

      recorder.onstop = () => {
        if (state.exercise.recordingStream) {
          state.exercise.recordingStream.getTracks().forEach((t) => t.stop());
          state.exercise.recordingStream = null;
        }
        state.exercise.mediaRecorder = null;
        state.exercise.audioRecording = false;

        if (state.exercise.recordingChunks.length > 0) {
          const blob = new Blob(state.exercise.recordingChunks, {
            type: recorder.mimeType || mimeType || "audio/mp4",
          });
          if (state.exercise.audioObjectUrl) URL.revokeObjectURL(state.exercise.audioObjectUrl);
          state.exercise.audioObjectUrl = URL.createObjectURL(blob);
        }
        finalizeSoundRecordingAttempt(ctx);
      };

      recorder.start(250);
    } catch {
      state.exercise.mediaRecorder = null;
    }
  }

  ctx.renderAudioUI();
  state.exercise.recordingTimer = setInterval(() => {
    state.exercise.recordingSeconds += 1;
    const el = document.getElementById("rec-elapsed");
    if (el) el.textContent = `Opnemen… ${formatClock(state.exercise.recordingSeconds)}`;
  }, 1000);
}

export function renderSoundAudioUI(box, cp, ctx) {
  const requiredSecs = Math.max(1, Number(cp && cp.minSoundSeconds) || 3);
  const isRecording = Boolean(state.exercise.audioRecording);

  if (state.exercise.audioObjectUrl && !isRecording) {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = state.exercise.audioObjectUrl;
    box.appendChild(audio);
  }

  if (isRecording) {
    const rec = document.createElement("div");
    rec.className = "rec-indicator";
    rec.innerHTML = `<span class="rec-dot"></span><span id="rec-elapsed">Opnemen… ${formatClock(
      state.exercise.recordingSeconds
    )}</span>`;
    box.appendChild(rec);

    const meter = document.createElement("div");
    meter.className = "audio-meter-panel";
    const shown = Math.min(requiredSecs, state.exercise.activeSoundSeconds || 0)
      .toFixed(1)
      .replace(".", ",");
    const progPct = Math.min(
      100,
      Math.round(((state.exercise.activeSoundSeconds || 0) / requiredSecs) * 100)
    );
    const reached = (state.exercise.activeSoundSeconds || 0) >= requiredSecs;
    meter.innerHTML = `
      <div class="audio-meter-header">
        <span>Geluidsniveau</span>
        <span id="audio-active-counter">${shown} / ${requiredSecs} sec geluid</span>
      </div>
      <div class="audio-level-track"><div id="audio-level-fill" class="audio-level-fill" style="width:${
        state.exercise.currentVolumeLevel || 0
      }%"></div></div>
      <div class="audio-progress-track"><div id="audio-progress-fill" class="audio-progress-fill ${
        reached ? "ready" : ""
      }" style="width:${progPct}%"></div></div>
      <p id="audio-meter-status" class="audio-meter-status">${
        reached
          ? "✓ Voldoende geluid! Tik op Opname stoppen als jullie klaar zijn."
          : "Stilte telt niet mee — praat, zing of maak geluid."
      }</p>
    `;
    box.appendChild(meter);

    const stopBtn = document.createElement("button");
    stopBtn.type = "button";
    stopBtn.className = "btn btn-danger btn-block";
    stopBtn.textContent = "Opname stoppen";
    stopBtn.addEventListener("click", () => stopAndValidateSoundRecording(ctx));
    box.appendChild(stopBtn);
    return;
  }

  if (state.exercise.audioError === "denied") {
    const permBox = document.createElement("div");
    permBox.className = "camera-permission-box";
    const detailLine = state.exercise.audioErrorDetail
      ? `<p class="camera-permission-hint">(${escapeHtml(state.exercise.audioErrorDetail)})</p>`
      : "";
    permBox.innerHTML = `
      <p><strong>Microfoontoegang geblokkeerd</strong><br />De browser weigerde toegang zonder pop-up. Zet Microfoon aan via het instellingen-icoon in je adresbalk (of via Telefooninstellingen → Browser → Microfoon) en probeer opnieuw.</p>
      ${detailLine}
    `;
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn btn-primary btn-block";
    retryBtn.textContent = "🎙️ Opnieuw proberen";
    retryBtn.addEventListener("click", () => startMicrophoneRecording(ctx));
    permBox.appendChild(retryBtn);
    box.appendChild(permBox);
  } else if (state.exercise.audioError === "unsupported" || state.exercise.audioError === "error") {
    const errNote = document.createElement("p");
    errNote.className = "audio-meter-status";
    errNote.textContent = state.exercise.audioErrorDetail
      ? `De microfoon kon niet worden geopend (${state.exercise.audioErrorDetail}). Controleer of je in Safari of Chrome zit en probeer het nog eens.`
      : "De microfoon kon niet worden geopend op dit toestel. Controleer of je in Safari of Chrome zit en probeer het nog eens.";
    box.appendChild(errNote);

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn btn-primary btn-block";
    retryBtn.textContent = "🎙️ Opnieuw proberen";
    retryBtn.addEventListener("click", () => startMicrophoneRecording(ctx));
    box.appendChild(retryBtn);
  } else {
    const hint = document.createElement("p");
    hint.className = "audio-meter-status";
    hint.textContent = `Neem minimaal ${requiredSecs} ${
      requiredSecs === 1 ? "seconde" : "seconden"
    } actief geluid op (stilte telt niet mee).`;
    box.appendChild(hint);

    const startBtn = document.createElement("button");
    startBtn.type = "button";
    startBtn.className = "btn btn-primary btn-block";
    startBtn.textContent = state.exercise.solved ? "🎙️ Opnieuw opnemen" : "🎙️ Start opname";
    startBtn.addEventListener("click", () => startMicrophoneRecording(ctx));
    box.appendChild(startBtn);
  }

  if (isDemoMode) {
    const fallbackLabel = document.createElement("label");
    fallbackLabel.className = "btn btn-ghost btn-sm";
    fallbackLabel.innerHTML = "<span>[Demo] Kies audiobestand</span>";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "audio/*";
    fileInput.hidden = true;
    fileInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (state.exercise.audioObjectUrl) URL.revokeObjectURL(state.exercise.audioObjectUrl);
      state.exercise.audioObjectUrl = URL.createObjectURL(file);
      state.exercise.solved = true;
      ctx.stopExerciseTimer();
      lockPendingExercisePoints(currentCheckpoint());
      ctx.setExerciseFeedback("Audio toegevoegd!", "success");
      ctx.renderAudioUI();
      ctx.updateCompleteButtonState();
    });
    fallbackLabel.appendChild(fileInput);
    box.appendChild(fallbackLabel);
  }
}
