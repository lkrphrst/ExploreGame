import {
  EXERCISE_MINUTES,
  STREET_FACTOR,
  WALK_SPEED_KMH,
  escapeHtml,
  haversineMeters,
} from "/js/geo.js";

(() => {
  "use strict";

  const DEFAULT_RADIUS = 25;
  const EXERCISE_TYPE_LABELS = {
    text: "Text",
    multiple_choice: "Multiple Choice",
    picture: "Picture",
    audio: "Audio",
    location: "Location",
  };

  const EXERCISE_TYPE_TIPS = {
    text:
      "<strong>Text Exercise</strong><br /><em>Richtlijn:</em> 1× per route · Timer: uit<br /><em>Inhoud:</em> Kort lokaal feitje of korte energieke actie (max. 3–4 zinnen).<br /><em>Tip:</em> Moet los van de volgorde werken in een lus.",
    multiple_choice:
      "<strong>Multiple Choice</strong><br /><em>Richtlijn:</em> 3–4× per route · Timer: 45–90s (audio +45s)<br /><em>Inhoud:</em> 3–4 opties die ter plekke zichtbaar of af te leiden zijn (niet te Googlen).<br /><em>Tip:</em> Sterk in combi met ingezoomde foto of korte audio (15–30s).",
    picture:
      "<strong>Picture Challenge</strong><br /><em>Richtlijn:</em> 3–4× per route · Timer: 90–120s (optioneel)<br /><em>Inhoud:</em> Groepsfoto of selfie met het team in beeld voor de 2×2 eindcollage.<br /><em>Tip:</em> Laat een voorbijganger de foto maken of geef een concrete pose mee.",
    audio:
      "<strong>Audio Challenge</strong><br /><em>Richtlijn:</em> 1–2× per route · Timer: 60–90s (optioneel)<br /><em>Inhoud:</em> Korte energieke opname (bijv. straat-jingle) of simpel NL trefwoord.<br /><em>Tip:</em> Kies een rustige plek zonder zwaar verkeer.",
    location:
      "<strong>Location Challenge</strong><br /><em>Richtlijn:</em> 2× per route (max. 3×) · Timer: meestal uit<br /><em>Inhoud:</em> Verborgen 10m-doelplek met foto, tekstraadsel of audio-aanwijzing.<br /><em>Tip:</em> Zet de paarse 🎯 pin op 30–120 m in open lucht (goede GPS).",
  };

  const state = {
    routesSummary: [],
    defaultRouteId: "",
    currentRouteId: "",
    savedPublished: false,
    latestHealthSnapshot: null,
    route: {
      title: "",
      description: "",
      completionMessage: "",
      published: false,
      checkpoints: [],
    },
    selectedIndex: -1,
    addMode: true,
    pickingPhotoSpot: false,
    dirty: false,
  };

  let map = null;
  let mapConfig = {
    tileUrl: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    tileAttribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  };
  let markersLayer = null;
  let routePolyline = null;
  let toastTimer = null;
  let draggedCheckpointIndex = -1;

  const els = {
    loginScreen: document.getElementById("login-screen"),
    loginForm: document.getElementById("login-form"),
    loginPassword: document.getElementById("login-password"),
    loginError: document.getElementById("login-error"),
    adminApp: document.getElementById("admin-app"),
    saveStatus: document.getElementById("save-status"),
    btnSave: document.getElementById("btn-save"),
    btnLogout: document.getElementById("btn-logout"),
    btnEmbedCode: document.getElementById("btn-embed-code"),
    linkTestPlayer: document.getElementById("link-test-player"),
    btnExportJson: document.getElementById("btn-export-json"),
    inputImportJson: document.getElementById("input-import-json"),
    adminRouteSelect: document.getElementById("admin-route-select"),
    publishStatusBadge: document.getElementById("publish-status-badge"),
    routePublished: document.getElementById("route-published"),
    publishHelpText: document.getElementById("publish-help-text"),
    healthSummaryPill: document.getElementById("health-summary-pill"),
    metricDistance: document.getElementById("metric-distance"),
    metricDistanceVal: document.getElementById("metric-distance-val"),
    metricDistanceSub: document.getElementById("metric-distance-sub"),
    metricDuration: document.getElementById("metric-duration"),
    metricDurationVal: document.getElementById("metric-duration-val"),
    metricDurationSub: document.getElementById("metric-duration-sub"),
    metricStops: document.getElementById("metric-stops"),
    metricStopsVal: document.getElementById("metric-stops-val"),
    metricStopsSub: document.getElementById("metric-stops-sub"),
    healthMixRow: document.getElementById("health-mix-row"),
    healthTipsList: document.getElementById("health-tips-list"),
    btnNewRoute: document.getElementById("btn-new-route"),
    btnDeleteRoute: document.getElementById("btn-delete-route"),
    routeTitle: document.getElementById("route-title"),
    routeDescription: document.getElementById("route-description"),
    routeCompletion: document.getElementById("route-completion"),
    checkpointCount: document.getElementById("checkpoint-count"),
    checkpointList: document.getElementById("checkpoint-list"),
    checkpointEmpty: document.getElementById("checkpoint-empty"),
    btnAddCenter: document.getElementById("btn-add-center"),
    editorSection: document.getElementById("editor-section"),
    editorHeading: document.getElementById("editor-heading"),
    btnDeleteSelected: document.getElementById("btn-delete-selected"),
    cpTitle: document.getElementById("cp-title"),
    cpExerciseType: document.getElementById("cp-exercise-type"),
    cpExerciseTipBox: document.getElementById("cp-exercise-tip-box"),
    cpExerciseLabel: document.getElementById("cp-exercise-label"),
    cpExercise: document.getElementById("cp-exercise"),
    cpMediaPanel: document.getElementById("cp-media-panel"),
    cpMediaHeading: document.getElementById("cp-media-heading"),
    cpMediaTypeWrap: document.getElementById("cp-media-type-wrap"),
    cpMediaType: document.getElementById("cp-media-type"),
    cpMediaInputWrap: document.getElementById("cp-media-input-wrap"),
    cpMediaUrlLabel: document.getElementById("cp-media-url-label"),
    cpMediaUrl: document.getElementById("cp-media-url"),
    cpMediaUploadLabel: document.getElementById("cp-media-upload-label"),
    cpMediaFile: document.getElementById("cp-media-file"),
    btnClearMedia: document.getElementById("btn-clear-media"),
    cpMediaStatus: document.getElementById("cp-media-status"),
    cpMediaPreview: document.getElementById("cp-media-preview"),
    cpMcPanel: document.getElementById("cp-mc-panel"),
    btnAddMcOption: document.getElementById("btn-add-mc-option"),
    mcOptionsList: document.getElementById("mc-options-list"),
    cpAudioPanel: document.getElementById("cp-audio-panel"),
    cpAudioMode: document.getElementById("cp-audio-mode"),
    cpAudioSoundSettings: document.getElementById("cp-audio-sound-settings"),
    cpAudioMinSeconds: document.getElementById("cp-audio-min-seconds"),
    cpAudioSpeechSettings: document.getElementById("cp-audio-speech-settings"),
    cpAudioKeywordsCount: document.getElementById("cp-audio-keywords-count"),
    cpAudioKeywordInput: document.getElementById("cp-audio-keyword-input"),
    btnAddAudioKeyword: document.getElementById("btn-add-audio-keyword"),
    cpAudioKeywordsList: document.getElementById("cp-audio-keywords-list"),
    cpLocationPanel: document.getElementById("cp-location-panel"),
    btnPickPhotoSpot: document.getElementById("btn-pick-photo-spot"),
    cpTargetLat: document.getElementById("cp-target-lat"),
    cpTargetLng: document.getElementById("cp-target-lng"),
    cpTargetRadiusDisplay: document.getElementById("cp-target-radius-display"),
    cpTargetRadius: document.getElementById("cp-target-radius"),
    cpTimedPanel: document.getElementById("cp-timed-panel"),
    cpTimed: document.getElementById("cp-timed"),
    cpTimedSettings: document.getElementById("cp-timed-settings"),
    cpTimeLimit: document.getElementById("cp-time-limit"),
    cpLat: document.getElementById("cp-lat"),
    cpLng: document.getElementById("cp-lng"),
    cpRadiusDisplay: document.getElementById("cp-radius-display"),
    cpRadiusRange: document.getElementById("cp-radius-range"),
    cpRadiusNumber: document.getElementById("cp-radius-number"),
    searchForm: document.getElementById("search-form"),
    searchInput: document.getElementById("search-input"),
    btnToggleAddMode: document.getElementById("btn-toggle-add-mode"),
    btnMyLocation: document.getElementById("btn-my-location"),
    btnFitAll: document.getElementById("btn-fit-all"),
    adminMap: document.getElementById("admin-map"),
    mapHint: document.getElementById("map-hint"),
    modalEmbed: document.getElementById("modal-embed"),
    btnCloseEmbed: document.getElementById("btn-close-embed"),
    embedUrlLabel: document.getElementById("embed-url-label"),
    embedUrlInput: document.getElementById("embed-url-input"),
    embedPinRoute: document.getElementById("embed-pin-route"),
    embedPinRouteName: document.getElementById("embed-pin-route-name"),
    btnEmbedFull: document.getElementById("btn-embed-full"),
    btnEmbedSimple: document.getElementById("btn-embed-simple"),
    embedSnippet: document.getElementById("embed-snippet"),
    btnCopyEmbed: document.getElementById("btn-copy-embed"),
    modalPublishConfirm: document.getElementById("modal-publish-confirm"),
    publishConfirmRouteName: document.getElementById("publish-confirm-route-name"),
    publishConfirmSummary: document.getElementById("publish-confirm-summary"),
    publishConfirmWarnings: document.getElementById("publish-confirm-warnings"),
    btnCancelPublishX: document.getElementById("btn-cancel-publish-x"),
    btnCancelPublish: document.getElementById("btn-cancel-publish"),
    btnConfirmPublish: document.getElementById("btn-confirm-publish"),
    toast: document.getElementById("admin-toast"),
  };

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2600);
  }

  function setDirty(isDirty) {
    state.dirty = isDirty;
    els.saveStatus.textContent = isDirty ? "Unsaved changes" : "All changes saved";
    els.saveStatus.className = `status-pill ${isDirty ? "dirty" : "saved"}`;
  }

  function generateId() {
    return `cp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function formatDurationMinutes(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes));
    if (mins < 60) return `~${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m === 0 ? `~${h}h` : `~${h}h ${m}m`;
  }

  // --- Auth ---

  async function checkSession() {
    try {
      const res = await fetch("/api/admin/session", { cache: "no-store" });
      const data = await res.json();
      if (data.authenticated) {
        showDashboard();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  function showLogin() {
    els.adminApp.classList.add("hidden");
    els.loginScreen.classList.remove("hidden");
    els.loginPassword.focus();
  }

  async function fetchMapConfig() {
    try {
      const res = await fetch("/api/config", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.tileUrl) {
        mapConfig = data;
      }
    } catch {
      // Fall back to default OSM tiles
    }
  }

  async function showDashboard() {
    els.loginScreen.classList.add("hidden");
    els.adminApp.classList.remove("hidden");

    if (!map) {
      await fetchMapConfig();
      initMap();
    }
    await fetchRoutesList();
    await fetchAdminRoute(state.currentRouteId || state.defaultRouteId);
    setTimeout(() => map.invalidateSize(), 100);
  }

  async function fetchRoutesList() {
    const res = await fetch("/api/admin/routes", { cache: "no-store" });
    if (res.status === 401) {
      showLogin();
      return;
    }
    if (!res.ok) return;
    const summary = await res.json();
    state.routesSummary = summary.routes || [];
    state.defaultRouteId = summary.defaultRoute || "";
    if (
      !state.currentRouteId ||
      !state.routesSummary.some((r) => r.id === state.currentRouteId)
    ) {
      state.currentRouteId = state.defaultRouteId || (state.routesSummary[0] && state.routesSummary[0].id) || "";
    }
    renderRouteSwitcher();
  }

  function renderRouteSwitcher() {
    els.adminRouteSelect.innerHTML = "";
    state.routesSummary.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.id;
      const pubTag = item.published ? " · Live" : " · Draft";
      opt.textContent = `${item.id} (${item.checkpointCount})${pubTag}`;
      if (item.id === state.currentRouteId) opt.selected = true;
      els.adminRouteSelect.appendChild(opt);
    });

    els.btnDeleteRoute.disabled = state.routesSummary.length <= 1;

    if (state.currentRouteId) {
      els.linkTestPlayer.href = `/?route=${encodeURIComponent(state.currentRouteId)}&demo=1`;
    } else {
      els.linkTestPlayer.href = "/?demo=1";
    }
  }

  async function fetchAdminRoute(routeId) {
    const query = routeId ? `?route=${encodeURIComponent(routeId)}` : "";
    const res = await fetch(`/api/admin/route${query}`, { cache: "no-store" });
    if (res.status === 401) {
      showLogin();
      return;
    }
    if (!res.ok) {
      showToast("Failed to load route data");
      return;
    }
    state.route = await res.json();
    state.currentRouteId = state.route.id || routeId;
    state.savedPublished = Boolean(state.route.published);
    state.selectedIndex = state.route.checkpoints.length > 0 ? 0 : -1;
    setDirty(false);
    renderRouteSwitcher();
    renderAll();
    fitAllCheckpoints();
  }

  function isPendingPublish() {
    return Boolean(state.route.published) && !state.savedPublished;
  }

  function syncPrimarySaveButton() {
    if (isPendingPublish()) {
      els.btnSave.textContent = "Publish";
      els.btnSave.className = "btn btn-success";
    } else {
      els.btnSave.textContent = "Save Changes";
      els.btnSave.className = "btn btn-primary";
    }
  }

  async function saveRouteToServer() {
    const publishingNow = isPendingPublish();
    els.btnSave.disabled = true;
    els.btnSave.textContent = publishingNow ? "Publishing…" : "Saving…";
    const query = state.currentRouteId ? `?route=${encodeURIComponent(state.currentRouteId)}` : "";
    try {
      const res = await fetch(`/api/admin/route${query}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.route),
      });
      if (res.status === 401) {
        showLogin();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Could not save route");
        return;
      }
      state.route = data;
      state.currentRouteId = data.id || state.currentRouteId;
      state.savedPublished = Boolean(data.published);
      setDirty(false);
      await fetchRoutesList();
      renderAll();
      showToast(
        publishingNow
          ? `Published '${state.currentRouteId}' to checkout!`
          : `Saved routes/${state.currentRouteId}.json!`
      );
    } catch {
      showToast("Network error while saving");
    } finally {
      els.btnSave.disabled = false;
      syncPrimarySaveButton();
    }
  }

  function openPublishConfirmModal() {
    const title = state.route.title || state.currentRouteId;
    els.publishConfirmRouteName.textContent = `${title} (${state.currentRouteId})`;

    const snap = state.latestHealthSnapshot;
    if (snap) {
      els.publishConfirmSummary.textContent = `~${snap.estWalkKm.toFixed(1)} km · ${formatDurationMinutes(
        snap.totalMinutes
      )} · ${snap.stopCount} stops · ${snap.photoCount} photo ${
        snap.photoCount === 1 ? "challenge" : "challenges"
      }`;
      els.publishConfirmWarnings.innerHTML = "";
      snap.warnings.forEach((w) => {
        const li = document.createElement("li");
        li.className = `health-tip-item ${w.level}`;
        li.textContent = w.text;
        els.publishConfirmWarnings.appendChild(li);
      });
    } else {
      els.publishConfirmSummary.textContent = `${state.route.checkpoints.length} stops`;
      els.publishConfirmWarnings.innerHTML = "";
    }

    els.modalPublishConfirm.classList.remove("hidden");
  }

  function closePublishConfirmModal() {
    els.modalPublishConfirm.classList.add("hidden");
  }

  async function createNewRoute() {
    if (state.dirty && !window.confirm("You have unsaved changes. Continue and discard them?")) {
      return;
    }
    const raw = window.prompt(
      "Enter a filename/ID for the new route (letters, numbers, hyphens — e.g. route-amsterdam):"
    );
    if (!raw) return;
    const slug = raw
      .trim()
      .toLowerCase()
      .replace(/\.json$/i, "")
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!slug) {
      showToast("Please use letters, numbers, or hyphens.");
      return;
    }
    if (state.routesSummary.some((r) => r.id === slug)) {
      showToast(`Route '${slug}' already exists.`);
      return;
    }

    const center = map ? map.getCenter() : { lat: 52.3728, lng: 4.8936 };
    const starter = {
      title: slug.replace(/^route[-_]/i, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      description: "Volg de kaart naar elk GPS-punt om de opdrachten te ontgrendelen.",
      completionMessage: "Goed gedaan! Je hebt alle punten van deze route voltooid.",
      published: false,
      checkpoints: [
        {
          id: generateId(),
          title: "Nieuw Punt",
          exercise: "Welkom! Voer deze opdracht uit en tik op Voltooien voor het volgende punt.",
          exerciseType: "text",
          lat: Number(center.lat.toFixed(6)),
          lng: Number(center.lng.toFixed(6)),
          radius: DEFAULT_RADIUS,
          timed: false,
          timeLimitSeconds: 60,
          mediaType: "none",
          mediaUrl: "",
        },
      ],
    };

    const res = await fetch(`/api/admin/route?route=${encodeURIComponent(slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(starter),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || "Could not create route");
      return;
    }
    state.currentRouteId = slug;
    await fetchRoutesList();
    await fetchAdminRoute(slug);
    showToast(`Created routes/${slug}.json`);
  }

  async function deleteCurrentRoute() {
    if (!state.currentRouteId || state.routesSummary.length <= 1) return;
    if (!window.confirm(`Delete route '${state.currentRouteId}' permanently?`)) return;

    const res = await fetch(`/api/admin/route?route=${encodeURIComponent(state.currentRouteId)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || "Could not delete route");
      return;
    }
    state.currentRouteId = "";
    await fetchRoutesList();
    await fetchAdminRoute(state.currentRouteId);
    showToast("Route deleted.");
  }

  // --- Map ---

  function initMap() {
    map = L.map("admin-map").setView([52.3728, 4.8936], 14);
    L.tileLayer(mapConfig.tileUrl, {
      maxZoom: mapConfig.maxZoom || 19,
      attribution: mapConfig.tileAttribution || "&copy; OpenStreetMap contributors",
    }).addTo(map);

    markersLayer = L.layerGroup().addTo(map);
    updateAddModeUI();

    map.on("click", (e) => {
      if (state.pickingPhotoSpot) {
        const cp = state.route.checkpoints[state.selectedIndex];
        if (cp) {
          cp.targetLocationLat = Number(e.latlng.lat.toFixed(6));
          cp.targetLocationLng = Number(e.latlng.lng.toFixed(6));
          state.pickingPhotoSpot = false;
          setDirty(true);
          updateAddModeUI();
          renderEditor();
          renderMap();
          showToast("Target location updated!");
        }
        return;
      }
      if (!state.addMode) return;
      addCheckpointAt(e.latlng.lat, e.latlng.lng);
    });
  }

  function updateAddModeUI() {
    els.btnToggleAddMode.classList.toggle("active", state.addMode && !state.pickingPhotoSpot);
    els.btnToggleAddMode.textContent = state.addMode
      ? "+ Click Map to Add: ON"
      : "+ Click Map to Add: OFF";
    els.adminMap.classList.toggle("add-mode-cursor", state.addMode || state.pickingPhotoSpot);
    if (els.btnPickPhotoSpot) {
      els.btnPickPhotoSpot.classList.toggle("btn-pick-active", state.pickingPhotoSpot);
      els.btnPickPhotoSpot.textContent = state.pickingPhotoSpot
        ? "Click Map Now… (Cancel)"
        : "Pick Target on Map";
    }
    if (state.pickingPhotoSpot) {
      els.mapHint.textContent =
        "Click the exact hidden target location on the map for this Location Challenge.";
    } else {
      els.mapHint.textContent = state.addMode
        ? "Click anywhere on the map to place a new GPS checkpoint. Drag pins to fine-tune positions."
        : "Drag pins to adjust positions, or enable 'Click Map to Add' to place new checkpoints.";
    }
  }

  function renderMap() {
    if (!map) return;
    markersLayer.clearLayers();
    if (routePolyline) {
      map.removeLayer(routePolyline);
      routePolyline = null;
    }

    const cps = state.route.checkpoints;
    if (cps.length > 1) {
      routePolyline = L.polyline(
        cps.map((cp) => [cp.lat, cp.lng]),
        {
          color: "#2563eb",
          weight: 3,
          opacity: 0.6,
          dashArray: "7 7",
        }
      ).addTo(map);
    }

    cps.forEach((cp, index) => {
      const isSelected = index === state.selectedIndex;

      L.circle([cp.lat, cp.lng], {
        radius: cp.radius,
        color: isSelected ? "#ef4444" : "#2563eb",
        weight: 2,
        fillColor: isSelected ? "#ef4444" : "#3b82f6",
        fillOpacity: isSelected ? 0.18 : 0.1,
        interactive: false,
      }).addTo(markersLayer);

      const icon = L.divIcon({
        className: "",
        html: `<div class="admin-pin ${isSelected ? "selected" : ""}">${index + 1}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const marker = L.marker([cp.lat, cp.lng], {
        icon,
        draggable: true,
        zIndexOffset: isSelected ? 500 : 100,
      }).addTo(markersLayer);

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        selectCheckpoint(index);
      });

      marker.on("dragend", (e) => {
        const pos = e.target.getLatLng();
        cp.lat = Number(pos.lat.toFixed(6));
        cp.lng = Number(pos.lng.toFixed(6));
        state.selectedIndex = index;
        setDirty(true);
        renderAll();
      });

      // Render secondary photo spot pin for Location Challenge checkpoints
      if (
        cp.exerciseType === "location" &&
        typeof cp.targetLocationLat === "number" &&
        typeof cp.targetLocationLng === "number"
      ) {
        const tRadius = cp.targetLocationRadius || 10;
        L.polyline(
          [
            [cp.lat, cp.lng],
            [cp.targetLocationLat, cp.targetLocationLng],
          ],
          {
            color: "#7c3aed",
            weight: 2,
            dashArray: "4 6",
            opacity: isSelected ? 0.85 : 0.4,
            interactive: false,
          }
        ).addTo(markersLayer);

        L.circle([cp.targetLocationLat, cp.targetLocationLng], {
          radius: tRadius,
          color: "#7c3aed",
          weight: 2,
          fillColor: "#8b5cf6",
          fillOpacity: isSelected ? 0.22 : 0.1,
          interactive: false,
        }).addTo(markersLayer);

        const spotIcon = L.divIcon({
          className: "",
          html: `<div class="photo-spot-pin" title="Target location for Stop ${index + 1}">&#127919;</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });

        const spotMarker = L.marker([cp.targetLocationLat, cp.targetLocationLng], {
          icon: spotIcon,
          draggable: true,
          zIndexOffset: isSelected ? 600 : 120,
        }).addTo(markersLayer);

        spotMarker.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          selectCheckpoint(index);
        });

        spotMarker.on("dragend", (e) => {
          const pos = e.target.getLatLng();
          cp.targetLocationLat = Number(pos.lat.toFixed(6));
          cp.targetLocationLng = Number(pos.lng.toFixed(6));
          state.selectedIndex = index;
          setDirty(true);
          renderAll();
        });
      }
    });
  }

  function fitAllCheckpoints() {
    if (!map) return;
    const cps = state.route.checkpoints;
    if (cps.length === 0) return;
    if (cps.length === 1) {
      map.setView([cps[0].lat, cps[0].lng], 16);
      return;
    }
    const bounds = L.latLngBounds(cps.map((c) => [c.lat, c.lng]));
    map.fitBounds(bounds.pad(0.25), { maxZoom: 17 });
  }

  // --- Rendering Sidebar ---

  function renderPublishState() {
    const isPub = Boolean(state.route.published);
    els.routePublished.checked = isPub;
    if (isPub && !state.savedPublished) {
      els.publishStatusBadge.textContent = "Ready to Publish";
      els.publishStatusBadge.className = "publish-badge live";
      els.publishHelpText.textContent = "Click Publish in the top bar to make this route live";
    } else if (isPub) {
      els.publishStatusBadge.textContent = "Live in Checkout";
      els.publishStatusBadge.className = "publish-badge live";
      els.publishHelpText.textContent = "Live — visible to buyers on the checkout city selector";
    } else {
      els.publishStatusBadge.textContent = "Draft";
      els.publishStatusBadge.className = "publish-badge draft";
      els.publishHelpText.textContent = "Draft — hidden from buyers until ready";
    }
    syncPrimarySaveButton();
  }

  function renderRouteHealth() {
    const cps = state.route.checkpoints || [];
    const n = cps.length;

    // 1. Distances between consecutive stops (+ loop closure gap)
    let straightMeters = 0;
    const segments = [];
    for (let i = 0; i < n - 1; i++) {
      const dist = haversineMeters(cps[i].lat, cps[i].lng, cps[i + 1].lat, cps[i + 1].lng);
      straightMeters += dist;
      segments.push({ from: i, to: i + 1, meters: dist });
    }
    const loopGapMeters =
      n >= 3 ? haversineMeters(cps[n - 1].lat, cps[n - 1].lng, cps[0].lat, cps[0].lng) : 0;

    const estWalkKm = (straightMeters * STREET_FACTOR) / 1000;
    const walkMinutes = (estWalkKm / WALK_SPEED_KMH) * 60;

    // 2. Exercise mix & estimated task time
    const counts = { text: 0, multiple_choice: 0, picture: 0, audio: 0, location: 0 };
    let timedCount = 0;
    let exerciseMinutes = 0;
    cps.forEach((cp) => {
      const t = cp.exerciseType || "text";
      if (counts[t] !== undefined) counts[t] += 1;
      exerciseMinutes += EXERCISE_MINUTES[t] || 3.5;
      if (cp.timed && t !== "text") timedCount += 1;
    });
    const totalMinutes = walkMinutes + exerciseMinutes;
    const timedPct = n > 0 ? Math.round((timedCount / n) * 100) : 0;

    // 3. Metric tiles
    els.metricDistanceVal.textContent = `~${estWalkKm.toFixed(1)} km`;
    if (n < 2) {
      els.metricDistance.className = "metric-tile";
      els.metricDistanceSub.textContent = "Target 2–3 km";
    } else if (estWalkKm < 1.8) {
      els.metricDistance.className = "metric-tile warn";
      els.metricDistanceSub.textContent = "Short (< 2 km)";
    } else if (estWalkKm <= 3.2) {
      els.metricDistance.className = "metric-tile ok";
      els.metricDistanceSub.textContent = "Ideal (2–3 km)";
    } else {
      els.metricDistance.className = "metric-tile bad";
      els.metricDistanceSub.textContent = "Long (> 3.2 km)";
    }

    els.metricDurationVal.textContent = n === 0 ? "0m" : formatDurationMinutes(totalMinutes);
    if (n === 0) {
      els.metricDuration.className = "metric-tile";
      els.metricDurationSub.textContent = "Max 2h";
    } else if (totalMinutes < 60) {
      els.metricDuration.className = "metric-tile warn";
      els.metricDurationSub.textContent = "Short (< 1h)";
    } else if (totalMinutes <= 120) {
      els.metricDuration.className = "metric-tile ok";
      els.metricDurationSub.textContent = "Ideal (≤ 2h)";
    } else {
      els.metricDuration.className = "metric-tile bad";
      els.metricDurationSub.textContent = "Over 2 hours";
    }

    els.metricStopsVal.textContent = String(n);
    if (n === 0) {
      els.metricStops.className = "metric-tile";
      els.metricStopsSub.textContent = "Ideal 10–14";
    } else if (n < 8) {
      els.metricStops.className = "metric-tile warn";
      els.metricStopsSub.textContent = "Few (< 8)";
    } else if (n <= 15) {
      els.metricStops.className = "metric-tile ok";
      els.metricStopsSub.textContent = "Ideal 10–14";
    } else {
      els.metricStops.className = "metric-tile warn";
      els.metricStopsSub.textContent = "Many (> 15)";
    }

    // 4. Exercise mix pills
    const photoPillClass = counts.picture >= 3 ? "good" : n >= 4 ? "warn" : "";
    const timerPillClass = timedPct > 55 ? "warn" : timedPct >= 25 && timedPct <= 45 ? "good" : "";
    els.healthMixRow.innerHTML = `
      <span class="mix-pill">Txt ${counts.text}</span>
      <span class="mix-pill">MC ${counts.multiple_choice}</span>
      <span class="mix-pill ${photoPillClass}">Photo ${counts.picture}</span>
      <span class="mix-pill">Aud ${counts.audio}</span>
      <span class="mix-pill">Loc ${counts.location}</span>
      <span class="mix-pill ${timerPillClass}">&#9201; ${timedPct}%</span>
    `;

    // 5. Actionable coach tips
    const tips = [];

    if (n < 2) {
      tips.push({
        level: "warn",
        text: "Add checkpoints on the map to see distance, duration, and rhythm feedback.",
      });
    } else {
      if (estWalkKm < 1.8) {
        tips.push({
          level: "warn",
          text: `Route is short (~${estWalkKm.toFixed(1)} km). Target 2.3–2.8 km for a 1.5–2h city game.`,
        });
      } else if (estWalkKm > 3.2) {
        tips.push({
          level: "bad",
          text: `Route is quite long (~${estWalkKm.toFixed(1)} km) — may exceed 2 hours in group pace.`,
        });
      }

      if (totalMinutes > 120) {
        tips.push({
          level: "bad",
          text: `Estimated time (${formatDurationMinutes(totalMinutes)}) exceeds the 2-hour max. Trim stops or heavy tasks.`,
        });
      }

      const farSegments = segments.filter((s) => s.meters > 400);
      farSegments.slice(0, 2).forEach((s) => {
        tips.push({
          level: "warn",
          text: `Stop ${s.from + 1} → ${s.to + 1} is ${Math.round(s.meters)} m apart (aim for 180–250 m). Click to inspect.`,
          focusSegment: s,
        });
      });

      const closeSegments = segments.filter((s) => s.meters < 60);
      closeSegments.slice(0, 1).forEach((s) => {
        tips.push({
          level: "warn",
          text: `Stop ${s.from + 1} → ${s.to + 1} is only ${Math.round(s.meters)} m apart (may overlap triggers). Click to inspect.`,
          focusSegment: s,
        });
      });

      if (counts.picture < 3) {
        tips.push({
          level: "warn",
          text: `Only ${counts.picture} Picture ${counts.picture === 1 ? "challenge" : "challenges"} — add 3–4 to fill the 2×2 end collage.`,
        });
      }

      if (counts.location > 3) {
        tips.push({
          level: "warn",
          text: `${counts.location} Location challenges may slow down the pace (recommended: 2–3 max).`,
        });
      }

      if (timedPct > 55) {
        tips.push({
          level: "warn",
          text: `${timedPct}% of stops are timed — keep timers to 30–40% so the walk stays relaxed.`,
        });
      }

      if (loopGapMeters > 500) {
        tips.push({
          level: "warn",
          text: `Loop gap: Stop ${n} is ${Math.round(loopGapMeters)} m from Stop 1. Closing the loop helps B2B group rotation.`,
        });
      }

      if (tips.length === 0) {
        const avgSpacing = Math.round(straightMeters / segments.length);
        tips.push({
          level: "ok",
          text: `Well-balanced route! Avg spacing ~${avgSpacing} m, ${counts.picture} collage photos, and within the 2h target.`,
        });
      }
    }

    const warnings = tips.filter((t) => t.level === "warn" || t.level === "bad");
    const hasBad = warnings.some((t) => t.level === "bad");
    state.latestHealthSnapshot = {
      estWalkKm,
      totalMinutes,
      stopCount: n,
      photoCount: counts.picture,
      warnings,
    };

    if (els.healthSummaryPill) {
      if (n < 2) {
        els.healthSummaryPill.textContent = `${n} ${n === 1 ? "stop" : "stops"}`;
        els.healthSummaryPill.className = "health-summary-pill";
      } else if (hasBad) {
        els.healthSummaryPill.textContent = `${warnings.length} alert${warnings.length === 1 ? "" : "s"}`;
        els.healthSummaryPill.className = "health-summary-pill bad";
      } else if (warnings.length > 0) {
        els.healthSummaryPill.textContent = `${warnings.length} tip${warnings.length === 1 ? "" : "s"}`;
        els.healthSummaryPill.className = "health-summary-pill warn";
      } else {
        els.healthSummaryPill.textContent = "Balanced";
        els.healthSummaryPill.className = "health-summary-pill ok";
      }
    }

    els.healthTipsList.innerHTML = "";
    tips.slice(0, 5).forEach((tip) => {
      const li = document.createElement("li");
      li.className = `health-tip-item ${tip.level}${tip.focusSegment ? " clickable" : ""}`;
      li.textContent = tip.text;
      if (tip.focusSegment) {
        li.addEventListener("click", () => {
          const { from, to } = tip.focusSegment;
          selectCheckpoint(from, false);
          if (map && cps[from] && cps[to]) {
            const bounds = L.latLngBounds(
              [cps[from].lat, cps[from].lng],
              [cps[to].lat, cps[to].lng]
            );
            map.fitBounds(bounds.pad(0.4), { maxZoom: 17, animate: true });
          }
        });
      }
      els.healthTipsList.appendChild(li);
    });
  }

  function renderAll() {
    els.routeTitle.value = state.route.title || "";
    els.routeDescription.value = state.route.description || "";
    els.routeCompletion.value = state.route.completionMessage || "";

    renderPublishState();
    renderRouteHealth();
    renderCheckpointList();
    renderEditor();
    renderMap();
  }

  function clearDragIndicators() {
    els.checkpointList
      .querySelectorAll(".cp-item.dragging, .cp-item.drag-over-before, .cp-item.drag-over-after")
      .forEach((el) => el.classList.remove("dragging", "drag-over-before", "drag-over-after"));
  }

  function renderCheckpointList() {
    const cps = state.route.checkpoints;
    els.checkpointCount.textContent = String(cps.length);
    els.checkpointList.innerHTML = "";
    els.checkpointEmpty.classList.toggle("hidden", cps.length > 0);

    cps.forEach((cp, index) => {
      const typeKey = cp.exerciseType || "text";
      const typeLabel = EXERCISE_TYPE_LABELS[typeKey] || "Text";
      const timedTag = cp.timed
        ? `<span class="cp-type-tag timed">&#9201; ${cp.timeLimitSeconds || 60}s</span>`
        : "";
      const item = document.createElement("div");
      item.className = `cp-item ${index === state.selectedIndex ? "selected" : ""}`;
      item.draggable = cps.length > 1;
      item.dataset.index = String(index);
      item.innerHTML = `
        <span class="cp-drag-handle" title="Drag to reorder" aria-hidden="true">
          <svg viewBox="0 0 12 18" width="10" height="15" fill="currentColor">
            <circle cx="3" cy="3" r="1.4" />
            <circle cx="9" cy="3" r="1.4" />
            <circle cx="3" cy="9" r="1.4" />
            <circle cx="9" cy="9" r="1.4" />
            <circle cx="3" cy="15" r="1.4" />
            <circle cx="9" cy="15" r="1.4" />
          </svg>
        </span>
        <span class="cp-num">${index + 1}</span>
        <div class="cp-info">
          <div class="cp-name">${escapeHtml(cp.title || "Nieuw Punt")}</div>
          <div class="cp-meta-badges">
            <span class="cp-type-tag">${escapeHtml(typeLabel)}</span>
            <span class="cp-type-tag">${cp.radius}m</span>
            ${timedTag}
          </div>
        </div>
      `;

      item.addEventListener("click", () => {
        selectCheckpoint(index, true);
      });

      item.addEventListener("dragstart", (e) => {
        draggedCheckpointIndex = index;
        item.classList.add("dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(index));
        }
      });

      item.addEventListener("dragover", (e) => {
        if (draggedCheckpointIndex < 0 || draggedCheckpointIndex === index) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        const rect = item.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        els.checkpointList
          .querySelectorAll(".cp-item.drag-over-before, .cp-item.drag-over-after")
          .forEach((el) => {
            if (el !== item) el.classList.remove("drag-over-before", "drag-over-after");
          });
        item.classList.toggle("drag-over-before", !isAfter);
        item.classList.toggle("drag-over-after", isAfter);
      });

      item.addEventListener("dragleave", (e) => {
        if (!item.contains(e.relatedTarget)) {
          item.classList.remove("drag-over-before", "drag-over-after");
        }
      });

      item.addEventListener("drop", (e) => {
        e.preventDefault();
        const fromIndex = draggedCheckpointIndex;
        if (fromIndex < 0 || fromIndex === index) {
          clearDragIndicators();
          draggedCheckpointIndex = -1;
          return;
        }
        const rect = item.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        let toIndex = isAfter ? index + 1 : index;
        if (fromIndex < toIndex) toIndex -= 1;
        clearDragIndicators();
        draggedCheckpointIndex = -1;
        reorderCheckpoint(fromIndex, toIndex);
      });

      item.addEventListener("dragend", () => {
        clearDragIndicators();
        draggedCheckpointIndex = -1;
      });

      els.checkpointList.appendChild(item);
    });
  }

  function ensureCheckpointDefaults(cp) {
    if (!cp.exerciseType) cp.exerciseType = "text";
    if (typeof cp.timed !== "boolean") cp.timed = false;
    if (!cp.timeLimitSeconds) cp.timeLimitSeconds = 60;
    if (!cp.mediaType) cp.mediaType = cp.mediaUrl ? "image" : "none";
    if (typeof cp.mediaUrl !== "string") cp.mediaUrl = "";

    if (cp.exerciseType === "multiple_choice") {
      if (!Array.isArray(cp.options) || cp.options.length < 2) {
        cp.options = ["Optie A", "Optie B", "Optie C"];
      }
      if (
        typeof cp.correctOptionIndex !== "number" ||
        cp.correctOptionIndex < 0 ||
        cp.correctOptionIndex >= cp.options.length
      ) {
        cp.correctOptionIndex = 0;
      }
    }

    if (cp.exerciseType === "audio") {
      if (cp.audioValidationMode !== "sound" && cp.audioValidationMode !== "speech") {
        cp.audioValidationMode = "sound";
      }
      const secs = Math.round(Number(cp.minSoundSeconds));
      cp.minSoundSeconds = Number.isFinite(secs) ? Math.max(1, Math.min(30, secs)) : 3;
      if (!Array.isArray(cp.acceptedKeywords)) {
        cp.acceptedKeywords = [];
      }
    }

    if (cp.exerciseType === "location") {
      if (typeof cp.targetLocationLat !== "number" || Number.isNaN(cp.targetLocationLat)) {
        cp.targetLocationLat = Number((cp.lat + 0.00018).toFixed(6));
      }
      if (typeof cp.targetLocationLng !== "number" || Number.isNaN(cp.targetLocationLng)) {
        cp.targetLocationLng = Number((cp.lng + 0.00018).toFixed(6));
      }
      if (!cp.targetLocationRadius) cp.targetLocationRadius = 10;
    }
  }

  function renderMcOptions(cp) {
    els.mcOptionsList.innerHTML = "";
    const letters = "ABCDEFGH";
    (cp.options || []).forEach((optText, idx) => {
      const row = document.createElement("div");
      row.className = "mc-option-row";
      row.innerHTML = `
        <input type="radio" name="mc-correct" value="${idx}" ${cp.correctOptionIndex === idx ? "checked" : ""} title="Mark as correct answer" />
        <span class="mc-option-letter">${letters[idx] || idx + 1}</span>
        <input type="text" class="mc-opt-input" value="${escapeHtml(optText)}" placeholder="Answer option ${letters[idx] || idx + 1}" />
        <button type="button" class="mini-btn mc-opt-del" title="Remove option" ${cp.options.length <= 2 ? "disabled" : ""}>&times;</button>
      `;

      row.querySelector('input[type="radio"]').addEventListener("change", () => {
        cp.correctOptionIndex = idx;
        setDirty(true);
      });

      row.querySelector(".mc-opt-input").addEventListener("input", (e) => {
        cp.options[idx] = e.target.value;
        setDirty(true);
      });

      row.querySelector(".mc-opt-del").addEventListener("click", () => {
        if (cp.options.length <= 2) return;
        cp.options.splice(idx, 1);
        if (cp.correctOptionIndex >= cp.options.length) {
          cp.correctOptionIndex = cp.options.length - 1;
        }
        setDirty(true);
        renderMcOptions(cp);
      });

      els.mcOptionsList.appendChild(row);
    });
    els.btnAddMcOption.disabled = (cp.options || []).length >= 8;
  }

  function renderAudioSettings(cp) {
    const mode = cp.audioValidationMode === "speech" ? "speech" : "sound";
    els.cpAudioMode.value = mode;
    els.cpAudioSoundSettings.classList.toggle("hidden", mode !== "sound");
    els.cpAudioSpeechSettings.classList.toggle("hidden", mode !== "speech");
    els.cpAudioMinSeconds.value = String(cp.minSoundSeconds || 3);

    const keywords = Array.isArray(cp.acceptedKeywords) ? cp.acceptedKeywords : [];
    els.cpAudioKeywordsCount.textContent = `${keywords.length} ${
      keywords.length === 1 ? "word" : "words"
    }`;
    els.cpAudioKeywordsList.innerHTML = "";

    if (keywords.length === 0) {
      els.cpAudioKeywordsList.innerHTML =
        '<span class="keywords-empty-hint">No keywords added yet — add at least 1 word to accept.</span>';
      return;
    }

    keywords.forEach((word, idx) => {
      const chip = document.createElement("span");
      chip.className = "keyword-chip";
      chip.innerHTML = `<span>${escapeHtml(word)}</span><button type="button" class="keyword-chip-del" title="Remove word" aria-label="Remove ${escapeHtml(
        word
      )}">&times;</button>`;
      chip.querySelector(".keyword-chip-del").addEventListener("click", () => {
        cp.acceptedKeywords.splice(idx, 1);
        setDirty(true);
        renderAudioSettings(cp);
      });
      els.cpAudioKeywordsList.appendChild(chip);
    });
  }

  function addAudioKeywordsFromInput() {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp || cp.exerciseType !== "audio") return;
    const raw = (els.cpAudioKeywordInput.value || "").trim();
    if (!raw) return;
    if (!Array.isArray(cp.acceptedKeywords)) cp.acceptedKeywords = [];

    const existingLower = new Set(cp.acceptedKeywords.map((k) => k.toLowerCase()));
    const parts = raw
      .split(/[,;\n]+/)
      .map((p) => p.trim().replace(/\s+/g, " ").slice(0, 120))
      .filter(Boolean);

    let added = 0;
    parts.forEach((word) => {
      const key = word.toLowerCase();
      if (!existingLower.has(key) && cp.acceptedKeywords.length < 200) {
        existingLower.add(key);
        cp.acceptedKeywords.push(word);
        added += 1;
      }
    });

    els.cpAudioKeywordInput.value = "";
    if (added > 0) {
      setDirty(true);
      renderAudioSettings(cp);
    }
    els.cpAudioKeywordInput.focus();
  }

  function renderMediaPanel(cp) {
    const type = cp.exerciseType || "text";

    els.cpMediaPanel.classList.remove("hidden");
    els.cpMediaStatus.textContent = "";

    if (type === "multiple_choice" || type === "location") {
      els.cpMediaHeading.textContent =
        type === "location" ? "Optional Clue Media (Image or Audio)" : "Optional Question Media";
      els.cpMediaTypeWrap.classList.remove("hidden");
      els.cpMediaType.value = cp.mediaType || "none";
      const showInput = cp.mediaType === "image" || cp.mediaType === "audio";
      els.cpMediaInputWrap.classList.toggle("hidden", !showInput);
      els.cpMediaUrlLabel.textContent = cp.mediaType === "audio" ? "Audio URL" : "Image URL";
      els.cpMediaUploadLabel.textContent = cp.mediaType === "audio" ? "Upload Audio" : "Upload Image";
      els.cpMediaFile.accept = cp.mediaType === "audio" ? "audio/*" : "image/*";
    } else if (type === "text") {
      els.cpMediaHeading.textContent = "Optional Image";
      els.cpMediaTypeWrap.classList.add("hidden");
      els.cpMediaInputWrap.classList.remove("hidden");
      els.cpMediaUrlLabel.textContent = "Image URL (optional)";
      els.cpMediaUploadLabel.textContent = "Upload Image";
      els.cpMediaFile.accept = "image/*";
    } else if (type === "picture") {
      els.cpMediaHeading.textContent = "Optional Example Image";
      els.cpMediaTypeWrap.classList.add("hidden");
      els.cpMediaInputWrap.classList.remove("hidden");
      els.cpMediaUrlLabel.textContent = "Example Image URL (optional)";
      els.cpMediaUploadLabel.textContent = "Upload Image";
      els.cpMediaFile.accept = "image/*";
    } else if (type === "audio") {
      els.cpMediaHeading.textContent = "Optional Prompt Audio Clip";
      els.cpMediaTypeWrap.classList.add("hidden");
      els.cpMediaInputWrap.classList.remove("hidden");
      els.cpMediaUrlLabel.textContent = "Prompt Audio URL (optional)";
      els.cpMediaUploadLabel.textContent = "Upload Audio";
      els.cpMediaFile.accept = "audio/*";
    }

    els.cpMediaUrl.value = cp.mediaUrl || "";
    els.btnClearMedia.classList.toggle("hidden", !cp.mediaUrl);

    if (cp.mediaUrl) {
      const effectiveKind =
        type === "audio"
          ? "audio"
          : type === "picture" || type === "text"
          ? "image"
          : cp.mediaType;
      els.cpMediaPreview.classList.remove("hidden");
      if (effectiveKind === "audio") {
        els.cpMediaPreview.innerHTML = `<audio controls src="${escapeHtml(cp.mediaUrl)}"></audio>`;
      } else {
        els.cpMediaPreview.innerHTML = `<img src="${escapeHtml(cp.mediaUrl)}" alt="Media preview" />`;
      }
    } else {
      els.cpMediaPreview.classList.add("hidden");
      els.cpMediaPreview.innerHTML = "";
    }
  }

  function renderEditor() {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) {
      els.editorSection.classList.add("hidden");
      return;
    }

    ensureCheckpointDefaults(cp);

    els.editorSection.classList.remove("hidden");
    els.editorHeading.textContent = `Edit Stop #${state.selectedIndex + 1}`;
    els.cpTitle.value = cp.title;
    els.cpExerciseType.value = cp.exerciseType;
    els.cpExercise.value = cp.exercise;

    const promptLabels = {
      text: "Exercise Prompt (shown on arrival)",
      multiple_choice: "Question Text",
      picture: "Picture Challenge Instructions",
      audio: "Audio Challenge Instructions",
      location: "Location Challenge Instructions",
    };
    els.cpExerciseLabel.textContent = promptLabels[cp.exerciseType] || promptLabels.text;
    if (els.cpExerciseTipBox) {
      els.cpExerciseTipBox.innerHTML =
        EXERCISE_TYPE_TIPS[cp.exerciseType] || EXERCISE_TYPE_TIPS.text;
    }

    renderMediaPanel(cp);

    // Multiple Choice panel
    const isMc = cp.exerciseType === "multiple_choice";
    els.cpMcPanel.classList.toggle("hidden", !isMc);
    if (isMc) renderMcOptions(cp);

    // Audio Verification panel
    const isAudio = cp.exerciseType === "audio";
    els.cpAudioPanel.classList.toggle("hidden", !isAudio);
    if (isAudio) renderAudioSettings(cp);

    // Location Challenge panel
    const isLoc = cp.exerciseType === "location";
    els.cpLocationPanel.classList.toggle("hidden", !isLoc);
    if (isLoc) {
      els.cpTargetLat.value = cp.targetLocationLat;
      els.cpTargetLng.value = cp.targetLocationLng;
      els.cpTargetRadius.value = String(cp.targetLocationRadius || 10);
      els.cpTargetRadiusDisplay.textContent = `${cp.targetLocationRadius || 10} m`;
    } else if (state.pickingPhotoSpot) {
      state.pickingPhotoSpot = false;
      updateAddModeUI();
    }

    // Timed Challenge settings (hidden for plain text exercises)
    const isText = cp.exerciseType === "text";
    if (isText) {
      cp.timed = false;
    }
    els.cpTimedPanel.classList.toggle("hidden", isText);
    els.cpTimed.checked = Boolean(cp.timed);
    els.cpTimedSettings.classList.toggle("hidden", isText || !cp.timed);
    els.cpTimeLimit.value = String(cp.timeLimitSeconds || 60);

    els.cpLat.value = cp.lat;
    els.cpLng.value = cp.lng;
    els.cpRadiusDisplay.textContent = `${cp.radius} m`;
    els.cpRadiusRange.value = String(Math.min(200, Math.max(10, cp.radius)));
    els.cpRadiusNumber.value = String(cp.radius);
  }

  // --- Checkpoint Mutations ---

  function selectCheckpoint(index, panMap = false) {
    state.selectedIndex = index;
    state.pickingPhotoSpot = false;
    updateAddModeUI();
    renderCheckpointList();
    renderEditor();
    renderMap();
    if (panMap && map && state.route.checkpoints[index]) {
      const cp = state.route.checkpoints[index];
      map.panTo([cp.lat, cp.lng], { animate: true });
    }
  }

  function addCheckpointAt(lat, lng) {
    state.route.checkpoints.push({
      id: generateId(),
      title: "Nieuw Punt",
      exercise: "Je hebt dit punt bereikt. Voltooi deze opdracht om verder te gaan.",
      exerciseType: "text",
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      radius: DEFAULT_RADIUS,
      timed: false,
      timeLimitSeconds: 60,
      mediaType: "none",
      mediaUrl: "",
    });
    state.selectedIndex = state.route.checkpoints.length - 1;
    setDirty(true);
    renderAll();
    els.cpTitle.focus();
    els.cpTitle.select();
  }

  function reorderCheckpoint(fromIndex, toIndex) {
    const cps = state.route.checkpoints;
    if (
      fromIndex < 0 ||
      fromIndex >= cps.length ||
      toIndex < 0 ||
      toIndex >= cps.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const [moved] = cps.splice(fromIndex, 1);
    cps.splice(toIndex, 0, moved);

    if (state.selectedIndex === fromIndex) {
      state.selectedIndex = toIndex;
    } else if (fromIndex < state.selectedIndex && toIndex >= state.selectedIndex) {
      state.selectedIndex -= 1;
    } else if (fromIndex > state.selectedIndex && toIndex <= state.selectedIndex) {
      state.selectedIndex += 1;
    }

    setDirty(true);
    renderAll();
  }

  function deleteSelectedCheckpoint() {
    if (state.selectedIndex < 0) return;
    state.route.checkpoints.splice(state.selectedIndex, 1);
    if (state.route.checkpoints.length === 0) {
      state.selectedIndex = -1;
    } else {
      state.selectedIndex = Math.min(state.selectedIndex, state.route.checkpoints.length - 1);
    }
    setDirty(true);
    renderAll();
  }

  function updateSelectedCheckpoint(patch) {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    Object.assign(cp, patch);
    setDirty(true);
    renderRouteHealth();
    renderCheckpointList();
    renderMap();
  }

  // --- Embed Snippet Modal ---

  let embedMode = "full";

  function updateEmbedSnippet() {
    const baseUrl = (els.embedUrlInput.value || window.location.origin).trim().replace(/\/+$/, "");
    const pinRoute = els.embedPinRoute && els.embedPinRoute.checked && state.currentRouteId;
    const url = pinRoute
      ? `${baseUrl}/?route=${encodeURIComponent(state.currentRouteId)}`
      : `${baseUrl}/`;
    const title = escapeHtml(state.route.title || "GPS Explore Route");

    els.btnEmbedFull.className = `btn btn-sm ${embedMode === "full" ? "btn-primary" : "btn-secondary"}`;
    els.btnEmbedSimple.className = `btn btn-sm ${embedMode === "simple" ? "btn-primary" : "btn-secondary"}`;

    if (embedMode === "simple") {
      els.embedSnippet.textContent = `<iframe
  src="${url}"
  allow="geolocation; fullscreen; camera; microphone; accelerometer; gyroscope; magnetometer"
  allowfullscreen
  style="width:100%;height:78vh;min-height:540px;border:0;border-radius:14px;overflow:hidden;display:block;"
  loading="lazy"
  title="${title}"
></iframe>`;
      return;
    }

    els.embedSnippet.textContent = `<div id="explore-game-wrap" style="position:relative;width:100%;">
  <iframe
    id="explore-game-frame"
    src="${url}"
    allow="geolocation; fullscreen; camera; microphone; accelerometer; gyroscope; magnetometer"
    allowfullscreen
    style="width:100%;height:78vh;min-height:540px;border:0;border-radius:14px;overflow:hidden;display:block;"
    loading="lazy"
    title="${title}"
  ></iframe>
</div>
<style>
  #explore-game-wrap.explore-fs {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    z-index: 999999 !important;
    background: #0f172a !important;
  }
  #explore-game-wrap.explore-fs #explore-game-frame {
    width: 100% !important;
    height: 100% !important;
    min-height: 100% !important;
    border-radius: 0 !important;
  }
</style>
<script>
(function(){
  var wrap = document.getElementById("explore-game-wrap");
  var frame = document.getElementById("explore-game-frame");
  if (frame && window.location.search) {
    try {
      var pageParams = new URLSearchParams(window.location.search);
      var target = new URL(frame.src);
      ["route", "demo", "session", "reverse"].forEach(function(k) {
        if (pageParams.has(k)) target.searchParams.set(k, pageParams.get(k));
      });
      if (target.toString() !== frame.src) frame.src = target.toString();
    } catch (err) {}
  }
  function setFs(on) {
    wrap.classList.toggle("explore-fs", on);
    document.documentElement.style.overflow = on ? "hidden" : "";
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ type: "explore-fullscreen-state", active: on }, "*");
    }
  }
  window.addEventListener("message", function(e) {
    if (!e.data || e.data.type !== "explore-toggle-fullscreen") return;
    if (frame && e.source !== frame.contentWindow) return;
    setFs(typeof e.data.active === "boolean" ? e.data.active : !wrap.classList.contains("explore-fs"));
  });
  window.addEventListener("keydown", function(e) {
    if (e.key === "Escape" && wrap.classList.contains("explore-fs")) setFs(false);
  });
})();
</script>`;
  }

  // --- Events ---

  els.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.loginError.classList.add("hidden");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: els.loginPassword.value }),
      });
      const data = await res.json();
      if (!res.ok) {
        els.loginError.textContent = data.error || "Login failed";
        els.loginError.classList.remove("hidden");
        return;
      }
      els.loginPassword.value = "";
      showDashboard();
    } catch {
      els.loginError.textContent = "Unable to connect to server.";
      els.loginError.classList.remove("hidden");
    }
  });

  els.btnLogout.addEventListener("click", async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    showLogin();
  });

  els.btnSave.addEventListener("click", () => {
    if (isPendingPublish()) {
      openPublishConfirmModal();
      return;
    }
    saveRouteToServer();
  });

  els.btnCancelPublish.addEventListener("click", closePublishConfirmModal);
  els.btnCancelPublishX.addEventListener("click", closePublishConfirmModal);
  els.btnConfirmPublish.addEventListener("click", async () => {
    closePublishConfirmModal();
    await saveRouteToServer();
  });

  els.adminRouteSelect.addEventListener("change", () => {
    const nextId = els.adminRouteSelect.value;
    if (state.dirty && !window.confirm("Switch routes and discard unsaved changes?")) {
      els.adminRouteSelect.value = state.currentRouteId;
      return;
    }
    fetchAdminRoute(nextId);
  });

  els.btnNewRoute.addEventListener("click", createNewRoute);
  els.btnDeleteRoute.addEventListener("click", deleteCurrentRoute);

  els.routePublished.addEventListener("change", () => {
    const wantsPublished = els.routePublished.checked;
    if (wantsPublished && (!state.route.checkpoints || state.route.checkpoints.length === 0)) {
      els.routePublished.checked = false;
      showToast("Add at least 1 checkpoint before publishing to checkout.");
      return;
    }
    state.route.published = wantsPublished;
    setDirty(true);
    renderPublishState();
  });

  els.routeTitle.addEventListener("input", () => {
    state.route.title = els.routeTitle.value;
    setDirty(true);
  });

  els.routeDescription.addEventListener("input", () => {
    state.route.description = els.routeDescription.value;
    setDirty(true);
  });

  els.routeCompletion.addEventListener("input", () => {
    state.route.completionMessage = els.routeCompletion.value;
    setDirty(true);
  });

  els.cpTitle.addEventListener("input", () => {
    updateSelectedCheckpoint({ title: els.cpTitle.value });
  });

  els.cpExerciseType.addEventListener("change", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    cp.exerciseType = els.cpExerciseType.value;

    if (cp.exerciseType === "location") {
      if (!cp.mediaUrl) cp.mediaType = "none";
    } else if (cp.exerciseType === "picture") {
      cp.mediaType = cp.mediaUrl ? "image" : "none";
    } else if (cp.exerciseType === "audio") {
      cp.mediaType = cp.mediaUrl ? "audio" : "none";
    } else if (cp.exerciseType === "text") {
      if (cp.mediaType === "audio") {
        cp.mediaType = "none";
        cp.mediaUrl = "";
      } else {
        cp.mediaType = cp.mediaUrl ? "image" : "none";
      }
      cp.timed = false;
    }
    ensureCheckpointDefaults(cp);
    setDirty(true);
    renderRouteHealth();
    renderCheckpointList();
    renderEditor();
    renderMap();
  });

  els.cpExercise.addEventListener("input", () => {
    updateSelectedCheckpoint({ exercise: els.cpExercise.value });
  });

  els.cpMediaType.addEventListener("change", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    cp.mediaType = els.cpMediaType.value;
    if (cp.mediaType === "none") {
      cp.mediaUrl = "";
    }
    setDirty(true);
    renderMediaPanel(cp);
  });

  els.cpMediaUrl.addEventListener("input", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    const val = els.cpMediaUrl.value.trim();
    cp.mediaUrl = val;
    if (!val) {
      if (cp.exerciseType !== "multiple_choice" && cp.exerciseType !== "location") {
        cp.mediaType = "none";
      }
    } else if (cp.exerciseType === "picture" || cp.exerciseType === "text") {
      cp.mediaType = "image";
    } else if (cp.exerciseType === "audio") {
      cp.mediaType = "audio";
    } else if (cp.mediaType === "none") {
      cp.mediaType = "image";
    }
    setDirty(true);
    renderMediaPanel(cp);
  });

  els.btnClearMedia.addEventListener("click", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    cp.mediaUrl = "";
    if (cp.exerciseType !== "multiple_choice" && cp.exerciseType !== "location") {
      cp.mediaType = "none";
    }
    setDirty(true);
    renderMediaPanel(cp);
  });

  els.cpMediaFile.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!file || !cp) return;
    els.cpMediaStatus.textContent = "Uploading…";
    try {
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-Filename": encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Upload failed");
        els.cpMediaStatus.textContent = "";
        return;
      }
      cp.mediaUrl = data.url;
      cp.mediaType = data.mediaType;
      setDirty(true);
      renderMediaPanel(cp);
      showToast("Media uploaded!");
    } catch {
      showToast("Upload failed");
      els.cpMediaStatus.textContent = "";
    } finally {
      e.target.value = "";
    }
  });

  els.btnAddMcOption.addEventListener("click", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    if (!Array.isArray(cp.options)) cp.options = [];
    if (cp.options.length >= 8) return;
    const letters = "ABCDEFGH";
    cp.options.push(`Optie ${letters[cp.options.length] || cp.options.length + 1}`);
    setDirty(true);
    renderMcOptions(cp);
  });

  els.cpAudioMode.addEventListener("change", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp || cp.exerciseType !== "audio") return;
    cp.audioValidationMode = els.cpAudioMode.value === "speech" ? "speech" : "sound";
    setDirty(true);
    renderAudioSettings(cp);
  });

  els.cpAudioMinSeconds.addEventListener("change", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp || cp.exerciseType !== "audio") return;
    const val = Math.max(1, Math.min(30, Math.round(Number(els.cpAudioMinSeconds.value) || 3)));
    els.cpAudioMinSeconds.value = String(val);
    cp.minSoundSeconds = val;
    setDirty(true);
  });

  document.querySelectorAll(".audio-sec-presets .mini-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cp = state.route.checkpoints[state.selectedIndex];
      if (!cp || cp.exerciseType !== "audio") return;
      const secs = Math.max(1, Math.min(30, Number(btn.dataset.soundSeconds) || 3));
      cp.minSoundSeconds = secs;
      els.cpAudioMinSeconds.value = String(secs);
      setDirty(true);
    });
  });

  els.btnAddAudioKeyword.addEventListener("click", addAudioKeywordsFromInput);

  els.cpAudioKeywordInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addAudioKeywordsFromInput();
    }
  });

  els.btnPickPhotoSpot.addEventListener("click", () => {
    state.pickingPhotoSpot = !state.pickingPhotoSpot;
    updateAddModeUI();
  });

  els.cpTargetLat.addEventListener("change", () => {
    const val = parseFloat(els.cpTargetLat.value);
    if (!Number.isNaN(val) && val >= -90 && val <= 90) {
      updateSelectedCheckpoint({ targetLocationLat: Number(val.toFixed(6)) });
    }
  });

  els.cpTargetLng.addEventListener("change", () => {
    const val = parseFloat(els.cpTargetLng.value);
    if (!Number.isNaN(val) && val >= -180 && val <= 180) {
      updateSelectedCheckpoint({ targetLocationLng: Number(val.toFixed(6)) });
    }
  });

  els.cpTargetRadius.addEventListener("change", () => {
    const val = Math.max(3, Math.min(500, Math.round(Number(els.cpTargetRadius.value) || 10)));
    els.cpTargetRadius.value = String(val);
    els.cpTargetRadiusDisplay.textContent = `${val} m`;
    updateSelectedCheckpoint({ targetLocationRadius: val });
  });

  els.cpTimed.addEventListener("change", () => {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) return;
    cp.timed = els.cpTimed.checked;
    if (!cp.timeLimitSeconds) cp.timeLimitSeconds = 60;
    els.cpTimedSettings.classList.toggle("hidden", !cp.timed);
    setDirty(true);
    renderRouteHealth();
    renderCheckpointList();
  });

  els.cpTimeLimit.addEventListener("change", () => {
    const val = Math.max(5, Math.min(3600, Math.round(Number(els.cpTimeLimit.value) || 60)));
    els.cpTimeLimit.value = String(val);
    updateSelectedCheckpoint({ timeLimitSeconds: val });
  });

  document.querySelectorAll(".preset-pills .mini-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const secs = Number(btn.dataset.seconds) || 60;
      els.cpTimeLimit.value = String(secs);
      updateSelectedCheckpoint({ timeLimitSeconds: secs });
    });
  });

  els.cpLat.addEventListener("change", () => {
    const val = parseFloat(els.cpLat.value);
    if (!Number.isNaN(val) && val >= -90 && val <= 90) {
      updateSelectedCheckpoint({ lat: Number(val.toFixed(6)) });
    }
  });

  els.cpLng.addEventListener("change", () => {
    const val = parseFloat(els.cpLng.value);
    if (!Number.isNaN(val) && val >= -180 && val <= 180) {
      updateSelectedCheckpoint({ lng: Number(val.toFixed(6)) });
    }
  });

  function handleRadiusChange(rawVal) {
    const parsed = Math.max(5, Math.min(5000, Math.round(Number(rawVal) || DEFAULT_RADIUS)));
    els.cpRadiusDisplay.textContent = `${parsed} m`;
    els.cpRadiusNumber.value = String(parsed);
    els.cpRadiusRange.value = String(Math.min(200, Math.max(10, parsed)));
    updateSelectedCheckpoint({ radius: parsed });
  }

  els.cpRadiusRange.addEventListener("input", () => handleRadiusChange(els.cpRadiusRange.value));
  els.cpRadiusNumber.addEventListener("change", () => handleRadiusChange(els.cpRadiusNumber.value));

  els.btnDeleteSelected.addEventListener("click", deleteSelectedCheckpoint);

  els.btnAddCenter.addEventListener("click", () => {
    if (!map) return;
    const c = map.getCenter();
    addCheckpointAt(c.lat, c.lng);
  });

  els.btnToggleAddMode.addEventListener("click", () => {
    state.addMode = !state.addMode;
    updateAddModeUI();
  });

  els.btnFitAll.addEventListener("click", fitAllCheckpoints);

  els.btnMyLocation.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      showToast("Geolocation is not supported in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        map.setView([pos.coords.latitude, pos.coords.longitude], 16, { animate: true });
        showToast("Centered on your current location");
      },
      () => showToast("Could not get your location (check browser permissions).")
    );
  });

  els.searchForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const query = els.searchInput.value.trim();
    if (!query) return;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
        query
      )}`;
      const res = await fetch(url);
      const results = await res.json();
      if (!results.length) {
        showToast("Location not found");
        return;
      }
      const { lat, lon } = results[0];
      map.setView([parseFloat(lat), parseFloat(lon)], 16, { animate: true });
    } catch {
      showToast("Location search failed");
    }
  });

  // Export / Import JSON
  els.btnExportJson.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.route, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.currentRouteId || "route"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  els.inputImportJson.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.checkpoints)) {
        throw new Error("Missing checkpoints array");
      }
      state.route = {
        title: parsed.title || "Imported Route",
        description: parsed.description || "",
        completionMessage: parsed.completionMessage || "Route complete!",
        published: Boolean(parsed.published),
        checkpoints: parsed.checkpoints,
      };
      state.selectedIndex = state.route.checkpoints.length > 0 ? 0 : -1;
      setDirty(true);
      renderAll();
      fitAllCheckpoints();
      showToast("Imported JSON — click Save Changes to publish.");
    } catch {
      showToast("Invalid route JSON file.");
    } finally {
      e.target.value = "";
    }
  });

  // WordPress Embed Modal
  els.btnEmbedCode.addEventListener("click", () => {
    const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
    els.embedUrlLabel.textContent = isLocal
      ? "Public App URL (replace localhost with your live Render URL before pasting into WordPress)"
      : "Public App URL (auto-detected — ready to copy)";
    els.embedUrlInput.value = window.location.origin;
    els.embedPinRouteName.textContent = state.currentRouteId || "default";
    updateEmbedSnippet();
    els.modalEmbed.classList.remove("hidden");
  });

  els.embedUrlInput.addEventListener("input", updateEmbedSnippet);
  els.embedPinRoute.addEventListener("change", updateEmbedSnippet);

  els.btnEmbedFull.addEventListener("click", () => {
    embedMode = "full";
    updateEmbedSnippet();
  });

  els.btnEmbedSimple.addEventListener("click", () => {
    embedMode = "simple";
    updateEmbedSnippet();
  });

  els.btnCloseEmbed.addEventListener("click", () => {
    els.modalEmbed.classList.add("hidden");
  });

  els.btnCopyEmbed.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(els.embedSnippet.textContent);
      showToast("WordPress embed code copied!");
    } catch {
      showToast("Select and copy the snippet manually.");
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (state.dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // Clickable help tooltips (in addition to hover/focus)
  document.querySelectorAll(".help-tip-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const wrap = btn.closest(".help-tip");
      const wasOpen = wrap.classList.contains("open");
      document.querySelectorAll(".help-tip.open").forEach((el) => el.classList.remove("open"));
      if (!wasOpen) wrap.classList.add("open");
    });
  });

  document.addEventListener("click", () => {
    document.querySelectorAll(".help-tip.open").forEach((el) => el.classList.remove("open"));
  });

  checkSession();
})();
