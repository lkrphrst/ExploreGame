# GPS Explore Route — Proof of Concept

A zero-dependency proof of concept for an embeddable WordPress GPS location game with a strictly separate admin panel.

## Project Structure

- `server.py` — Lightweight Python 3 web server (standard library only, no install needed).
- `data/route.json` — Persisted route settings and ordered GPS checkpoints.
- `public/` — **User Frontend** (`/`). Designed to be embedded inside WordPress via `<iframe>`. Contains **no** admin code or controls.
- `admin/` — **Separate Admin Panel** (`/admin`). Password-protected, blocks iframe embedding (`X-Frame-Options: DENY`), and lets you click on a map to create/drag/reorder GPS checkpoints.

## Quick Start (Easiest Way on Mac)

1. Double-click **`Start Explore Game.command`** in Finder.
2. A Terminal window will open and automatically launch both the **Admin Panel** and **Test Player** in your browser.
3. Keep the Terminal window open while testing. Close it when you're done.
4. *(Optional)* Double-click **`WordPress Embed Preview.html`** to see how the app looks embedded inside a mock WordPress page.

### Manual Start (Terminal)

```bash
python3 server.py
```

Optional environment variables:

```bash
ADMIN_PASSWORD="your-strong-password" PORT=8000 HOST=127.0.0.1 python3 server.py
```

Once running:
- **User Frontend (WordPress embed target):** `http://127.0.0.1:8000/`
- **Desk Test Mode (click map to simulate GPS):** `http://127.0.0.1:8000/?demo=1`
- **Admin Panel:** `http://127.0.0.1:8000/admin` (default password: `admin123`)

## Embedding in WordPress

1. Host this app on an **HTTPS** URL (mobile browsers require HTTPS for GPS; e.g., Render, Railway, Fly.io, or a VPS — or use an HTTPS tunnel like `cloudflared` / `ngrok` for quick field testing).
2. In WordPress, add a **Custom HTML** block to your page and paste:

```html
<div id="explore-game-wrap" style="position:relative;width:100%;">
  <iframe
    id="explore-game-frame"
    src="https://your-https-app-url.example"
    allow="geolocation; fullscreen"
    allowfullscreen
    style="width:100%;height:78vh;min-height:540px;border:0;border-radius:14px;overflow:hidden;display:block;"
    loading="lazy"
    title="GPS Explore Route"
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
</script>
```

> **Important:** Keep `allow="geolocation; fullscreen"` and the helper script—this enables GPS inside the iframe and ensures the fullscreen toggle works on Desktop, Android, and iPhone Safari.

## How the Flow Works

1. **Admin (`/admin`)** sets route details and places/reorders GPS checkpoints on the map (with trigger radius in meters and exercise prompt), then clicks **Save Changes**.
2. **User (`/`)** taps **Start Route** → grants GPS permission → sees only the current destination on the map with live distance.
3. Entering the checkpoint's radius unlocks the exercise modal.
4. Tapping **Complete** saves progress in `localStorage` and reveals the next GPS checkpoint until the route is finished.
