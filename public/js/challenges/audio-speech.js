import { matchesAcceptedKeywords } from "../media.js";
import {
  currentCheckpoint,
  els,
  lockPendingExercisePoints,
  state,
} from "../state.js";

export function stopSpeechRecognition() {
  if (state.exercise.speechRecognition) {
    try {
      state.exercise.speechRecognition.onresult = null;
      state.exercise.speechRecognition.onerror = null;
      state.exercise.speechRecognition.onend = null;
      state.exercise.speechRecognition.abort();
    } catch {
      // Ignore
    }
    state.exercise.speechRecognition = null;
  }
  state.exercise.speechListening = false;
}

function handleSpeechCandidateAnswer(candidates, fromTyping, ctx) {
  const cp = currentCheckpoint();
  if (!cp || state.exercise.solved || state.exercise.timedOut) return;
  const keywords = Array.isArray(cp.acceptedKeywords) ? cp.acceptedKeywords : [];
  const list = Array.isArray(candidates) ? candidates : [candidates];

  if (list.some((text) => matchesAcceptedKeywords(text, keywords))) {
    state.exercise.solved = true;
    stopSpeechRecognition();
    ctx.stopExerciseTimer();
    lockPendingExercisePoints(cp);
    ctx.setExerciseFeedback("Goed antwoord! 🎉", "success");
    ctx.renderAudioUI();
    ctx.updateCompleteButtonState();
    return;
  }

  if (fromTyping) {
    ctx.setExerciseFeedback("Helaas, probeer het opnieuw.", "error");
    return;
  }

  state.exercise.speechAttempts += 1;
  const heard = (list[0] || "").trim();
  state.exercise.speechLastHeard = heard;
  if (state.exercise.speechAttempts >= 2) {
    state.exercise.speechTypingOpen = true;
    ctx.setExerciseFeedback(
      heard
        ? `Gehoord: “${heard}” — niet herkend. Typ het antwoord hieronder.`
        : "Spraak niet goed herkend. Typ het antwoord hieronder.",
      "error"
    );
  } else {
    ctx.setExerciseFeedback(
      heard
        ? `Gehoord: “${heard}” — niet herkend. Probeer nog eens duidelijk te spreken.`
        : "Niets gehoord. Probeer nog eens duidelijk te spreken.",
      "error"
    );
  }
  ctx.renderAudioUI();
}

function startDutchSpeechRecognition(ctx) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    state.exercise.speechUnsupported = true;
    state.exercise.speechTypingOpen = true;
    ctx.renderAudioUI();
    return;
  }

  stopSpeechRecognition();
  ctx.setExerciseFeedback("", "");
  state.exercise.audioError = null;
  state.exercise.speechLastHeard = "";

  try {
    const rec = new SpeechRec();
    rec.lang = "nl-NL";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 5;

    let gotFinalResult = false;
    let hadError = false;

    rec.onresult = (event) => {
      const result = event.results[event.results.length - 1];
      if (!result) return;
      const primaryText = (result[0] && result[0].transcript) || "";
      state.exercise.speechLastHeard = primaryText;

      const heardEl = document.getElementById("speech-heard-live");
      if (heardEl && primaryText) {
        heardEl.textContent = `Gehoord: “${primaryText}”`;
        heardEl.classList.remove("hidden");
      }

      if (result.isFinal) {
        gotFinalResult = true;
        const alts = [];
        for (let i = 0; i < result.length; i++) {
          if (result[i] && result[i].transcript) alts.push(result[i].transcript);
        }
        state.exercise.speechListening = false;
        state.exercise.speechRecognition = null;
        handleSpeechCandidateAnswer(alts, false, ctx);
      }
    };

    rec.onerror = (event) => {
      hadError = true;
      const code = (event && event.error) || "";
      state.exercise.speechListening = false;
      state.exercise.speechRecognition = null;

      if (code === "not-allowed" || code === "service-not-allowed") {
        state.exercise.audioError = "denied";
        state.exercise.audioErrorDetail = code;
        state.exercise.speechTypingOpen = true;
        ctx.setExerciseFeedback(
          code === "service-not-allowed"
            ? "Spraakherkenning staat uit op dit toestel (controleer 'Dicteren' in je instellingen). Typ het antwoord hieronder."
            : "Microfoontoegang geweigerd. Sta microfoon toe in je browserinstellingen of typ het antwoord hieronder.",
          "error"
        );
        ctx.renderAudioUI();
        return;
      }
      if (code !== "aborted") handleSpeechCandidateAnswer([""], false, ctx);
    };

    rec.onend = () => {
      const wasListening = state.exercise.speechListening;
      state.exercise.speechListening = false;
      state.exercise.speechRecognition = null;
      if (wasListening && !gotFinalResult && !hadError && !state.exercise.solved) {
        handleSpeechCandidateAnswer([state.exercise.speechLastHeard || ""], false, ctx);
      } else {
        ctx.renderAudioUI();
      }
    };

    state.exercise.speechRecognition = rec;
    state.exercise.speechListening = true;
    ctx.renderAudioUI();
    rec.start();
  } catch {
    state.exercise.speechListening = false;
    state.exercise.speechTypingOpen = true;
    ctx.setExerciseFeedback("Spraakherkenning kon niet starten. Typ het antwoord hieronder.", "error");
    ctx.renderAudioUI();
  }
}

export function renderSpeechAudioUI(box, ctx) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec && !state.exercise.speechUnsupported) {
    state.exercise.speechUnsupported = true;
    state.exercise.speechTypingOpen = true;
  }

  if (state.exercise.solved) {
    const doneNote = document.createElement("p");
    doneNote.className = "audio-meter-status";
    doneNote.textContent = "Antwoord goedgekeurd! Tik op Voltooien om verder te gaan.";
    box.appendChild(doneNote);
    return;
  }

  if (!state.exercise.speechUnsupported) {
    if (state.exercise.speechListening) {
      const rec = document.createElement("div");
      rec.className = "rec-indicator";
      rec.innerHTML = `<span class="rec-dot"></span><span>Luisteren… spreek duidelijk</span>`;
      box.appendChild(rec);

      const heardLive = document.createElement("div");
      heardLive.id = "speech-heard-live";
      heardLive.className = state.exercise.speechLastHeard
        ? "speech-heard-box"
        : "speech-heard-box hidden";
      heardLive.textContent = state.exercise.speechLastHeard
        ? `Gehoord: “${state.exercise.speechLastHeard}”`
        : "";
      box.appendChild(heardLive);

      const stopBtn = document.createElement("button");
      stopBtn.type = "button";
      stopBtn.className = "btn btn-danger btn-block";
      stopBtn.textContent = "Stop met luisteren";
      stopBtn.addEventListener("click", () => {
        if (state.exercise.speechRecognition) {
          try {
            state.exercise.speechRecognition.stop();
          } catch {
            stopSpeechRecognition();
            ctx.renderAudioUI();
          }
        }
      });
      box.appendChild(stopBtn);
    } else {
      const speakBtn = document.createElement("button");
      speakBtn.type = "button";
      speakBtn.className = "btn btn-primary btn-block";
      speakBtn.textContent =
        state.exercise.audioError === "denied"
          ? "🎙️ Toch microfoon toestaan"
          : state.exercise.speechAttempts > 0
          ? "🎙️ Nog eens inspreken"
          : "🎙️ Spreek antwoord in";
      speakBtn.addEventListener("click", () => startDutchSpeechRecognition(ctx));
      box.appendChild(speakBtn);
    }
  } else {
    const note = document.createElement("p");
    note.className = "audio-meter-status";
    note.textContent = "Spraakherkenning wordt niet ondersteund in deze browser — typ je antwoord hieronder.";
    box.appendChild(note);
  }

  if (state.exercise.speechTypingOpen) {
    const form = document.createElement("form");
    form.className = "speech-typing-row";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "speech-typing-input";
    input.placeholder = "Typ je antwoord…";
    input.autocomplete = "off";
    input.value = state.exercise.speechTypedValue || "";
    input.addEventListener("input", () => {
      state.exercise.speechTypedValue = input.value;
    });

    const checkBtn = document.createElement("button");
    checkBtn.type = "submit";
    checkBtn.className = "btn btn-primary btn-sm";
    checkBtn.textContent = "Controleer";

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = (input.value || "").trim();
      if (!val) {
        input.focus();
        return;
      }
      handleSpeechCandidateAnswer([val], true, ctx);
    });

    form.appendChild(input);
    form.appendChild(checkBtn);
    box.appendChild(form);
  } else if (!state.exercise.speechListening) {
    const toggleLink = document.createElement("button");
    toggleLink.type = "button";
    toggleLink.className = "speech-toggle-link";
    toggleLink.textContent = "Liever typen?";
    toggleLink.addEventListener("click", () => {
      state.exercise.speechTypingOpen = true;
      ctx.renderAudioUI();
      const input = els.exerciseInteractive.querySelector(".speech-typing-input");
      if (input) input.focus();
    });
    box.appendChild(toggleLink);
  }
}
