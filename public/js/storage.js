// Local persistence: localStorage progress, offline sync queue, and IndexedDB photos.

const STORAGE_PREFIX = "explore_game_progress_v1:";
const SYNC_QUEUE_KEY = "explore_game_sync_queue_v1";
const MEDIA_DB_NAME = "explore_game_media_v1";
const MEDIA_DB_STORE = "photos";

export function routeSignature(route) {
  return ((route && route.checkpoints) || []).map((c) => c.id).join("|");
}

function storageKeyFor(routeId) {
  return `${STORAGE_PREFIX}${routeId || "default"}`;
}

export function loadProgress(route, fallbackRouteId = "") {
  const empty = {
    currentIndex: 0,
    completed: false,
    score: 0,
    teamName: "",
    startedAt: null,
    completedAt: null,
  };
  try {
    const raw = localStorage.getItem(storageKeyFor((route && route.id) || fallbackRouteId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (parsed.signature !== routeSignature(route)) return empty;

    const total = route.checkpoints.length;
    const score = Math.max(0, Number(parsed.score) || 0);
    const teamName = typeof parsed.teamName === "string" ? parsed.teamName.trim() : "";
    const startedAt = Number.isFinite(Number(parsed.startedAt)) ? Number(parsed.startedAt) : null;
    const completedAt = Number.isFinite(Number(parsed.completedAt))
      ? Number(parsed.completedAt)
      : null;

    if (parsed.completed) {
      return { currentIndex: total, completed: true, score, teamName, startedAt, completedAt };
    }
    const idx = Math.max(0, Math.min(Number(parsed.currentIndex) || 0, total - 1));
    return { currentIndex: idx, completed: false, score, teamName, startedAt, completedAt };
  } catch {
    return empty;
  }
}

export function saveProgress(route, fallbackRouteId, progress) {
  if (!route) return;
  try {
    localStorage.setItem(
      storageKeyFor(route.id || fallbackRouteId),
      JSON.stringify({
        signature: routeSignature(route),
        currentIndex: progress.currentIndex,
        completed: Boolean(progress.completed),
        score: progress.score,
        teamName: progress.teamName,
        startedAt: progress.startedAt,
        completedAt: progress.completedAt,
      })
    );
  } catch {
    // Ignore storage errors inside restricted contexts
  }
}

export function clearProgress(routeId) {
  try {
    localStorage.removeItem(storageKeyFor(routeId));
  } catch {
    // Ignore
  }
}

// --- Offline / 4G Progress Sync Queue (activates with server sessions in Step 2.2) ---

function readSyncQueue() {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSyncQueue(items) {
  try {
    if (!items.length) {
      localStorage.removeItem(SYNC_QUEUE_KEY);
    } else {
      localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(items.slice(-25)));
    }
  } catch {
    // Ignore storage errors
  }
}

export function enqueueProgressSync(sessionToken, routeId, teamName, payload) {
  if (!sessionToken) return;
  const queue = readSyncQueue();
  queue.push({
    sessionToken,
    routeId,
    currentIndex: payload.currentIndex,
    completed: Boolean(payload.completed),
    score: payload.score,
    teamName,
    timestamp: Date.now(),
  });
  writeSyncQueue(queue);
  flushPendingSync(sessionToken);
}

export async function flushPendingSync(sessionToken) {
  if (!sessionToken || !navigator.onLine) return;
  const queue = readSyncQueue();
  if (!queue.length) return;

  const remaining = [];
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      const res = await fetch("/api/session/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
      });
      if (res.status === 404 || res.status === 405) return;
      if (!res.ok && res.status >= 500) remaining.push(item);
    } catch {
      remaining.push(...queue.slice(i));
      break;
    }
  }
  writeSyncQueue(remaining);
}

// --- IndexedDB Photo Storage (survives refreshes, powers 9:16 Polaroid collage) ---

function openMediaDb() {
  if (typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(MEDIA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MEDIA_DB_STORE)) {
          const store = db.createObjectStore(MEDIA_DB_STORE, { keyPath: "key" });
          store.createIndex("routeId", "routeId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function photoDbKey(routeId, checkpointId) {
  return `${routeId || "default"}::${checkpointId || "cp"}`;
}

async function runRoutePhotoCursor(routeId, mode, onRecord) {
  const db = await openMediaDb();
  if (!db) return;
  const rid = routeId || "default";
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_DB_STORE, mode);
      const req = tx.objectStore(MEDIA_DB_STORE).index("routeId").openCursor(IDBKeyRange.only(rid));
      req.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          onRecord(cursor);
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function savePhotoToDb(routeId, cp, index, blob) {
  const db = await openMediaDb();
  if (!db || !cp || !blob) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_DB_STORE, "readwrite");
      tx.objectStore(MEDIA_DB_STORE).put({
        key: photoDbKey(routeId, cp.id),
        routeId: routeId || "default",
        checkpointId: cp.id,
        checkpointTitle: cp.title || "",
        index,
        blob,
        mimeType: blob.type || "image/jpeg",
        timestamp: Date.now(),
      });
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadPhotoFromDb(routeId, checkpointId) {
  const db = await openMediaDb();
  if (!db || !checkpointId) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_DB_STORE, "readonly");
      const req = tx.objectStore(MEDIA_DB_STORE).get(photoDbKey(routeId, checkpointId));
      req.onsuccess = () => {
        db.close();
        resolve(req.result || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function loadAllRoutePhotosFromDb(routeId) {
  const items = [];
  await runRoutePhotoCursor(routeId, "readonly", (cursor) => {
    if (cursor.value && cursor.value.blob) items.push(cursor.value);
  });
  items.sort((a, b) => (a.index ?? 0) - (b.index ?? 0) || (a.timestamp ?? 0) - (b.timestamp ?? 0));
  return items;
}

export async function clearRoutePhotosFromDb(routeId) {
  await runRoutePhotoCursor(routeId, "readwrite", (cursor) => {
    cursor.delete();
  });
}
