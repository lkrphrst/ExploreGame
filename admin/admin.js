(() => {
  "use strict";

  const state = {
    routesSummary: [],
    defaultRouteId: "",
    currentRouteId: "",
    route: {
      title: "",
      description: "",
      completionMessage: "",
      checkpoints: [],
    },
    selectedIndex: -1,
    addMode: true,
    dirty: false,
  };

  let map = null;
  let markersLayer = null;
  let routePolyline = null;
  let toastTimer = null;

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
    defaultRouteBadge: document.getElementById("default-route-badge"),
    btnNewRoute: document.getElementById("btn-new-route"),
    btnSetDefaultRoute: document.getElementById("btn-set-default-route"),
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
    cpExercise: document.getElementById("cp-exercise"),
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
    embedUrlInput: document.getElementById("embed-url-input"),
    embedPinRoute: document.getElementById("embed-pin-route"),
    embedPinRouteName: document.getElementById("embed-pin-route-name"),
    btnEmbedFull: document.getElementById("btn-embed-full"),
    btnEmbedSimple: document.getElementById("btn-embed-simple"),
    embedSnippet: document.getElementById("embed-snippet"),
    btnCopyEmbed: document.getElementById("btn-copy-embed"),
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

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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

  async function showDashboard() {
    els.loginScreen.classList.add("hidden");
    els.adminApp.classList.remove("hidden");

    if (!map) {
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
      const star = item.id === state.defaultRouteId ? " ★" : "";
      opt.textContent = `${item.id} (${item.checkpointCount} stops)${star}`;
      if (item.id === state.currentRouteId) opt.selected = true;
      els.adminRouteSelect.appendChild(opt);
    });

    const isDefault = state.currentRouteId === state.defaultRouteId;
    els.defaultRouteBadge.classList.toggle("hidden", !isDefault);
    els.btnSetDefaultRoute.disabled = isDefault || !state.currentRouteId;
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
    state.selectedIndex = state.route.checkpoints.length > 0 ? 0 : -1;
    setDirty(false);
    renderRouteSwitcher();
    renderAll();
    fitAllCheckpoints();
  }

  async function saveRouteToServer() {
    els.btnSave.disabled = true;
    els.btnSave.textContent = "Saving…";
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
      setDirty(false);
      await fetchRoutesList();
      renderAll();
      showToast(`Saved routes/${state.currentRouteId}.json!`);
    } catch {
      showToast("Network error while saving");
    } finally {
      els.btnSave.disabled = false;
      els.btnSave.textContent = "Save Changes";
    }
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
      description: "Follow the map to each GPS checkpoint to unlock exercises.",
      completionMessage: "Great job! You completed every checkpoint on this route.",
      checkpoints: [
        {
          id: generateId(),
          title: "Stop 1",
          exercise: "Welcome! Complete this exercise and tap Complete to unlock the next GPS point.",
          lat: Number(center.lat.toFixed(6)),
          lng: Number(center.lng.toFixed(6)),
          radius: 30,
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

  async function setCurrentRouteAsDefault() {
    if (!state.currentRouteId) return;
    const res = await fetch("/api/admin/default-route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ route: state.currentRouteId }),
    });
    if (!res.ok) {
      showToast("Could not update default route");
      return;
    }
    await fetchRoutesList();
    showToast(`'${state.currentRouteId}' is now the default route.`);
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
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    markersLayer = L.layerGroup().addTo(map);
    updateAddModeUI();

    map.on("click", (e) => {
      if (!state.addMode) return;
      addCheckpointAt(e.latlng.lat, e.latlng.lng);
    });
  }

  function updateAddModeUI() {
    els.btnToggleAddMode.classList.toggle("active", state.addMode);
    els.btnToggleAddMode.textContent = state.addMode
      ? "+ Click Map to Add: ON"
      : "+ Click Map to Add: OFF";
    els.adminMap.classList.toggle("add-mode-cursor", state.addMode);
    els.mapHint.textContent = state.addMode
      ? "Click anywhere on the map to place a new GPS checkpoint. Drag pins to fine-tune positions."
      : "Drag pins to adjust positions, or enable 'Click Map to Add' to place new checkpoints.";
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

  function renderAll() {
    els.routeTitle.value = state.route.title || "";
    els.routeDescription.value = state.route.description || "";
    els.routeCompletion.value = state.route.completionMessage || "";

    renderCheckpointList();
    renderEditor();
    renderMap();
  }

  function renderCheckpointList() {
    const cps = state.route.checkpoints;
    els.checkpointCount.textContent = String(cps.length);
    els.checkpointList.innerHTML = "";
    els.checkpointEmpty.classList.toggle("hidden", cps.length > 0);

    cps.forEach((cp, index) => {
      const item = document.createElement("div");
      item.className = `cp-item ${index === state.selectedIndex ? "selected" : ""}`;
      item.innerHTML = `
        <span class="cp-num">${index + 1}</span>
        <div class="cp-info">
          <div class="cp-name">${escapeHtml(cp.title || `Stop ${index + 1}`)}</div>
          <div class="cp-coords">${cp.lat.toFixed(5)}, ${cp.lng.toFixed(5)} · ${cp.radius}m</div>
        </div>
        <div class="cp-order-btns">
          <button class="mini-btn" data-action="up" title="Move up" ${index === 0 ? "disabled" : ""}>&uarr;</button>
          <button class="mini-btn" data-action="down" title="Move down" ${index === cps.length - 1 ? "disabled" : ""}>&darr;</button>
        </div>
      `;

      item.addEventListener("click", (e) => {
        const actionBtn = e.target.closest("button[data-action]");
        if (actionBtn) {
          e.stopPropagation();
          moveCheckpoint(index, actionBtn.dataset.action === "up" ? -1 : 1);
          return;
        }
        selectCheckpoint(index, true);
      });

      els.checkpointList.appendChild(item);
    });
  }

  function renderEditor() {
    const cp = state.route.checkpoints[state.selectedIndex];
    if (!cp) {
      els.editorSection.classList.add("hidden");
      return;
    }

    els.editorSection.classList.remove("hidden");
    els.editorHeading.textContent = `Edit Stop #${state.selectedIndex + 1}`;
    els.cpTitle.value = cp.title;
    els.cpExercise.value = cp.exercise;
    els.cpLat.value = cp.lat;
    els.cpLng.value = cp.lng;
    els.cpRadiusDisplay.textContent = `${cp.radius} m`;
    els.cpRadiusRange.value = String(Math.min(200, Math.max(10, cp.radius)));
    els.cpRadiusNumber.value = String(cp.radius);
  }

  // --- Checkpoint Mutations ---

  function selectCheckpoint(index, panMap = false) {
    state.selectedIndex = index;
    renderCheckpointList();
    renderEditor();
    renderMap();
    if (panMap && map && state.route.checkpoints[index]) {
      const cp = state.route.checkpoints[index];
      map.panTo([cp.lat, cp.lng], { animate: true });
    }
  }

  function addCheckpointAt(lat, lng) {
    const nextNum = state.route.checkpoints.length + 1;
    state.route.checkpoints.push({
      id: generateId(),
      title: `Stop ${nextNum}`,
      exercise: `You reached Stop ${nextNum}. Complete this exercise and tap Complete to continue.`,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      radius: 30,
    });
    state.selectedIndex = state.route.checkpoints.length - 1;
    setDirty(true);
    renderAll();
    els.cpTitle.focus();
    els.cpTitle.select();
  }

  function moveCheckpoint(index, delta) {
    const targetIndex = index + delta;
    const cps = state.route.checkpoints;
    if (targetIndex < 0 || targetIndex >= cps.length) return;
    [cps[index], cps[targetIndex]] = [cps[targetIndex], cps[index]];
    if (state.selectedIndex === index) {
      state.selectedIndex = targetIndex;
    } else if (state.selectedIndex === targetIndex) {
      state.selectedIndex = index;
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
  allow="geolocation; fullscreen"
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
    allow="geolocation; fullscreen"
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
      ["route", "demo", "session"].forEach(function(k) {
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

  els.btnSave.addEventListener("click", saveRouteToServer);

  els.adminRouteSelect.addEventListener("change", () => {
    const nextId = els.adminRouteSelect.value;
    if (state.dirty && !window.confirm("Switch routes and discard unsaved changes?")) {
      els.adminRouteSelect.value = state.currentRouteId;
      return;
    }
    fetchAdminRoute(nextId);
  });

  els.btnNewRoute.addEventListener("click", createNewRoute);
  els.btnSetDefaultRoute.addEventListener("click", setCurrentRouteAsDefault);
  els.btnDeleteRoute.addEventListener("click", deleteCurrentRoute);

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

  els.cpExercise.addEventListener("input", () => {
    updateSelectedCheckpoint({ exercise: els.cpExercise.value });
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
    const parsed = Math.max(5, Math.min(5000, Math.round(Number(rawVal) || 30)));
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

  checkSession();
})();
