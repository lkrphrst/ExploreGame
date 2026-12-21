import { calculateExercisePoints } from "./geo.js";
import { saveProgress } from "./storage.js";

export const START_PROXIMITY_WARN_METERS = 500;
export const GPS_DRIFT_FAILSAFE_MS = 90 * 1000;
export const GPS_DRIFT_CHECKPOINT_MAX_METERS = 60;
export const GPS_DRIFT_LOCATION_MAX_METERS = 35;
export const HEADING_SMOOTHING_ALPHA = 0.25;

const urlParams = new URLSearchParams(window.location.search);
export const isDemoMode = urlParams.get("demo") === "1";
export const isReverseMode = ["1", "true"].includes(
  (urlParams.get("reverse") || "").trim().toLowerCase()
);
export const pinnedRouteId = (urlParams.get("route") || "").trim();
export const sessionToken = (urlParams.get("session") || "").trim();

export const state = {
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
  startedAt: null,
  completedAt: null,
  started: false,
  completed: false,
  completePhotos: [],
  routeCity: "",
  userPos: null,
  watchId: null,
  heading: null,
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
  exerciseStartedForIndex: null,
  hasAutoFittedInitial: false,

  exercise: {
    index: -1,
    solved: false,
    pointsAwarded: null,
    wrongAttempts: 0,
    photoObjectUrl: null,
    photoProcessing: false,
    audioObjectUrl: null,
    locationFound: false,
    timerInterval: null,
    secondsRemaining: 0,
    timedOut: false,
    audioRecording: false,
    audioError: null,
    audioErrorDetail: "",
    mediaRecorder: null,
    recordingStream: null,
    recordingChunks: [],
    recordingSeconds: 0,
    recordingTimer: null,
    audioContext: null,
    audioAnalyser: null,
    audioSampleInterval: null,
    activeSoundSeconds: 0,
    currentVolumeLevel: 0,
    speechRecognition: null,
    speechListening: false,
    speechAttempts: 0,
    speechLastHeard: "",
    speechTypingOpen: false,
    speechTypedValue: "",
    speechUnsupported: false,
  },
};

export const els = {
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
  completeTeamName: document.getElementById("complete-team-name"),
  completeScoreNumber: document.getElementById("complete-score-number"),
  completeRouteName: document.getElementById("complete-route-name"),
  completeDurationSep: document.getElementById("complete-duration-sep"),
  completeDurationText: document.getElementById("complete-duration-text"),
  completeMessage: document.getElementById("complete-message"),
  completeCarouselWrap: document.getElementById("complete-carousel-wrap"),
  completeCarouselTrack: document.getElementById("complete-carousel-track"),
  completeCarouselDots: document.getElementById("complete-carousel-dots"),
  btnShareCollage: document.getElementById("btn-share-collage"),
  btnShareCollageLabel: document.getElementById("btn-share-collage-label"),
  btnPlayAgain: document.getElementById("btn-play-again"),
  btnChooseOtherRoute: document.getElementById("btn-choose-other-route"),
};

export function currentRouteId() {
  return (state.route && state.route.id) || state.routeId || "default";
}

export function currentStorageRouteId() {
  const base = currentRouteId();
  return isReverseMode ? `${base}:reverse` : base;
}

export function currentCheckpoint() {
  if (!state.route || !state.route.checkpoints.length) return null;
  return state.route.checkpoints[state.currentIndex] || null;
}

export function persistProgress() {
  saveProgress(state.route, currentStorageRouteId(), {
    currentIndex: state.currentIndex,
    completed: state.completed,
    score: state.score,
    teamName: state.teamName,
    startedAt: state.startedAt,
    completedAt: state.completedAt,
  });
}

export function lockPendingExercisePoints(cp) {
  if (state.exercise.pointsAwarded !== null) return;
  state.exercise.pointsAwarded = calculateExercisePoints(cp, state.exercise);
}

export function resetExerciseStateFields() {
  if (state.exercise.photoObjectUrl) {
    URL.revokeObjectURL(state.exercise.photoObjectUrl);
    state.exercise.photoObjectUrl = null;
  }
  if (state.exercise.audioObjectUrl) {
    URL.revokeObjectURL(state.exercise.audioObjectUrl);
    state.exercise.audioObjectUrl = null;
  }
  Object.assign(state.exercise, {
    index: -1,
    solved: false,
    pointsAwarded: null,
    wrongAttempts: 0,
    photoProcessing: false,
    locationFound: false,
    secondsRemaining: 0,
    timedOut: false,
    audioRecording: false,
    audioError: null,
    audioErrorDetail: "",
    recordingChunks: [],
    recordingSeconds: 0,
    activeSoundSeconds: 0,
    currentVolumeLevel: 0,
    speechListening: false,
    speechAttempts: 0,
    speechLastHeard: "",
    speechTypingOpen: false,
    speechTypedValue: "",
    speechUnsupported: false,
  });
}
