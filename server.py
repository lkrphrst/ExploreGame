#!/usr/bin/env python3
"""
Lightweight zero-dependency server for the GPS Explore Game POC.

Serves:
  - /                       -> User Frontend (public/) — embeddable in WordPress via iframe
  - /api/routes             -> Public list of available routes in routes/
  - /api/route[?route=id]   -> Public read-only route configuration
  - /admin                  -> Separate Admin Panel (admin/) — password protected, not frameable
  - /api/admin/*            -> Authenticated admin endpoints for managing routes/*.json
"""

import hmac
import json
import mimetypes
import os
import re
import secrets
import sys
import tempfile
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
ADMIN_DIR = BASE_DIR / "admin"

BUNDLED_ROUTES_DIR = BASE_DIR / "routes"
BUNDLED_MEDIA_DIR = BASE_DIR / "media"
BUNDLED_LEGACY_FILE = BASE_DIR / "data" / "route.json"

if "DATA_DIR" in os.environ:
    DATA_DIR = Path(os.environ["DATA_DIR"])
    ROUTES_DIR = Path(os.environ.get("ROUTES_DIR", str(DATA_DIR / "routes")))
    MEDIA_DIR = Path(os.environ.get("MEDIA_DIR", str(DATA_DIR / "media")))
else:
    DATA_DIR = BASE_DIR / "data"
    ROUTES_DIR = Path(os.environ.get("ROUTES_DIR", str(BUNDLED_ROUTES_DIR)))
    MEDIA_DIR = Path(os.environ.get("MEDIA_DIR", str(BUNDLED_MEDIA_DIR)))

ACTIVE_ROUTE_FILE = DATA_DIR / "active-route.json"
ROUTE_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")
ALLOWED_EXERCISE_TYPES = ("text", "multiple_choice", "picture", "audio", "location")
ALLOWED_MEDIA_TYPES = ("none", "image", "audio")
ALLOWED_AUDIO_MODES = ("sound", "speech")
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".ogg", ".webm", ".aac"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB

DEFAULT_HOST = (
    "0.0.0.0"
    if ("PORT" in os.environ or "RENDER" in os.environ or "RAILWAY_ENVIRONMENT" in os.environ)
    else "127.0.0.1"
)
HOST = os.environ.get("HOST", DEFAULT_HOST)
PORT = int(os.environ.get("PORT", "8000"))
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD") or "admin123"
MAPTILER_KEY = os.environ.get("MAPTILER_KEY", "").strip()
MAPTILER_STYLE = os.environ.get("MAPTILER_STYLE", "openstreetmap").strip() or "openstreetmap"
SESSION_COOKIE_NAME = "explore_admin_session"
SESSION_TTL_SECONDS = 60 * 60 * 12  # 12 hours

# In-memory session store: token -> expiry unix timestamp
SESSIONS = {}


def prune_sessions():
    now = time.time()
    expired = [tok for tok, exp in SESSIONS.items() if exp < now]
    for tok in expired:
        SESSIONS.pop(tok, None)


def create_session() -> str:
    prune_sessions()
    token = secrets.token_urlsafe(32)
    SESSIONS[token] = time.time() + SESSION_TTL_SECONDS
    return token


def is_valid_session(token: str) -> bool:
    if not token:
        return False
    exp = SESSIONS.get(token)
    if not exp:
        return False
    if exp < time.time():
        SESSIONS.pop(token, None)
        return False
    return True


def is_valid_route_id(route_id: str) -> bool:
    return bool(route_id and ROUTE_ID_RE.match(route_id))


def build_map_config() -> dict:
    if MAPTILER_KEY:
        return {
            "provider": "maptiler",
            "style": MAPTILER_STYLE,
            "tileUrl": (
                f"https://api.maptiler.com/maps/{MAPTILER_STYLE}/256/{{z}}/{{x}}/{{y}}@2x.jpg"
                f"?key={MAPTILER_KEY}"
            ),
            "tileAttribution": (
                '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">MapTiler</a> '
                '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
            ),
            "maxZoom": 20,
        }
    return {
        "provider": "osm",
        "style": "osm-standard",
        "tileUrl": "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        "tileAttribution": "&copy; OpenStreetMap contributors",
        "maxZoom": 19,
    }


def ensure_routes_seeded() -> None:
    ROUTES_DIR.mkdir(parents=True, exist_ok=True)
    # If using a mounted persistent ROUTES_DIR, seed bundled routes if empty
    existing = list(ROUTES_DIR.glob("*.json"))
    if not existing and BUNDLED_ROUTES_DIR.exists() and ROUTES_DIR.resolve() != BUNDLED_ROUTES_DIR.resolve():
        for src in sorted(BUNDLED_ROUTES_DIR.glob("*.json")):
            if is_valid_route_id(src.stem):
                (ROUTES_DIR / src.name).write_bytes(src.read_bytes())
        existing = list(ROUTES_DIR.glob("*.json"))

    # Fallback: seed from legacy data/route.json if routes/ is still empty
    if not existing and BUNDLED_LEGACY_FILE.exists():
        (ROUTES_DIR / "default.json").write_bytes(BUNDLED_LEGACY_FILE.read_bytes())


def list_route_ids() -> list:
    ensure_routes_seeded()
    ids = []
    for path in sorted(ROUTES_DIR.glob("*.json")):
        if is_valid_route_id(path.stem):
            ids.append(path.stem)
    return ids


def get_route_file(route_id: str) -> Path:
    if not is_valid_route_id(route_id):
        raise ValueError("Invalid route ID. Use letters, numbers, hyphens, or underscores.")
    return ROUTES_DIR / f"{route_id}.json"


def get_default_route_id() -> str:
    ids = list_route_ids()
    if ACTIVE_ROUTE_FILE.exists():
        try:
            data = json.loads(ACTIVE_ROUTE_FILE.read_text(encoding="utf-8"))
            chosen = str(data.get("defaultRoute", "")).strip()
            if chosen in ids:
                return chosen
        except Exception:
            pass
    return ids[0] if ids else "default"


def set_default_route_id(route_id: str) -> str:
    if not is_valid_route_id(route_id) or not get_route_file(route_id).exists():
        raise ValueError(f"Route '{route_id}' does not exist.")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    atomic_write_json(ACTIVE_ROUTE_FILE, {"defaultRoute": route_id})
    return route_id


def atomic_write_json(target: Path, payload: dict) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=str(target.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp_path, target)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise


def list_routes_summary(published_only: bool = False) -> dict:
    ids = list_route_ids()
    default_id = get_default_route_id()
    summaries = []
    for rid in ids:
        fpath = get_route_file(rid)
        title = rid
        cp_count = 0
        published = False
        try:
            data = json.loads(fpath.read_text(encoding="utf-8"))
            title = str(data.get("title") or rid)
            cp_count = len(data.get("checkpoints") or [])
            published = bool(data.get("published", False))
        except Exception:
            pass
        if published_only and not published:
            continue
        summaries.append(
            {
                "id": rid,
                "title": title,
                "checkpointCount": cp_count,
                "isDefault": rid == default_id,
                "published": published,
            }
        )
    return {"defaultRoute": default_id, "routes": summaries}


def load_route(route_id: str = "") -> dict:
    ensure_routes_seeded()
    rid = route_id.strip() if route_id else get_default_route_id()
    fpath = get_route_file(rid)
    if not fpath.exists():
        raise FileNotFoundError(f"Route '{rid}' not found.")
    with fpath.open("r", encoding="utf-8") as f:
        data = json.load(f)
    data["id"] = rid
    data["published"] = bool(data.get("published", False))
    return data


def validate_media_url(url: str) -> str:
    clean = str(url or "").strip()[:2000]
    if not clean:
        return ""
    if clean.startswith("/media/") or clean.startswith("https://") or clean.startswith("http://"):
        return clean
    raise ValueError("Media URL must start with https://, http://, or /media/.")


def validate_and_normalize_route(payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Payload must be a JSON object.")

    title = str(payload.get("title", "")).strip()
    if not title:
        raise ValueError("Route title is required.")
    if len(title) > 160:
        raise ValueError("Route title must be 160 characters or fewer.")

    description = str(payload.get("description", "")).strip()[:1000]
    completion_message = str(
        payload.get("completionMessage", "Goed gedaan! Je hebt de hele route voltooid.")
    ).strip()[:1000]

    raw_checkpoints = payload.get("checkpoints")
    if not isinstance(raw_checkpoints, list):
        raise ValueError("checkpoints must be a list.")

    checkpoints = []
    for idx, cp in enumerate(raw_checkpoints):
        if not isinstance(cp, dict):
            raise ValueError(f"Checkpoint #{idx + 1} must be an object.")
        cp_title = str(cp.get("title", "")).strip()
        if not cp_title:
            raise ValueError(f"Checkpoint #{idx + 1} needs a title.")

        try:
            lat = float(cp.get("lat"))
            lng = float(cp.get("lng"))
        except (TypeError, ValueError):
            raise ValueError(f"Checkpoint #{idx + 1} has invalid coordinates.")

        if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
            raise ValueError(f"Checkpoint #{idx + 1} coordinates are out of range.")

        try:
            radius = int(round(float(cp.get("radius", 25))))
        except (TypeError, ValueError):
            raise ValueError(f"Checkpoint #{idx + 1} has an invalid trigger radius.")

        if not (5 <= radius <= 5000):
            raise ValueError(
                f"Checkpoint #{idx + 1} trigger radius must be between 5 and 5000 meters."
            )

        cp_id = str(cp.get("id", "")).strip() or f"cp-{idx + 1}-{secrets.token_hex(3)}"
        exercise = str(cp.get("exercise", "")).strip()[:2000]

        exercise_type = str(cp.get("exerciseType", "text") or "text").strip().lower()
        if exercise_type not in ALLOWED_EXERCISE_TYPES:
            raise ValueError(f"Checkpoint #{idx + 1} has an unsupported exercise type.")

        timed = False if exercise_type == "text" else bool(cp.get("timed", False))
        try:
            time_limit = int(round(float(cp.get("timeLimitSeconds", 60))))
        except (TypeError, ValueError):
            time_limit = 60
        time_limit = max(5, min(3600, time_limit))

        media_type = str(cp.get("mediaType", "none") or "none").strip().lower()
        if media_type not in ALLOWED_MEDIA_TYPES:
            media_type = "none"
        media_url = validate_media_url(cp.get("mediaUrl", ""))
        if not media_url:
            media_type = "none"
        elif media_type == "none":
            media_type = "image"

        normalized_cp = {
            "id": cp_id,
            "title": cp_title[:160],
            "exercise": exercise,
            "exerciseType": exercise_type,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "radius": radius,
            "timed": timed,
            "timeLimitSeconds": time_limit,
            "mediaType": media_type,
            "mediaUrl": media_url,
        }

        if exercise_type == "multiple_choice":
            raw_opts = cp.get("options")
            if not isinstance(raw_opts, list):
                raise ValueError(f"Checkpoint #{idx + 1} multiple choice requires options.")
            clean_opts = [str(o).strip()[:300] for o in raw_opts if str(o).strip()]
            if len(clean_opts) < 2:
                raise ValueError(
                    f"Checkpoint #{idx + 1} multiple choice needs at least 2 answer options."
                )
            clean_opts = clean_opts[:8]
            try:
                correct_idx = int(cp.get("correctOptionIndex", 0))
            except (TypeError, ValueError):
                correct_idx = 0
            if not (0 <= correct_idx < len(clean_opts)):
                correct_idx = 0
            normalized_cp["options"] = clean_opts
            normalized_cp["correctOptionIndex"] = correct_idx

        if exercise_type == "audio":
            audio_mode = str(cp.get("audioValidationMode", "sound") or "sound").strip().lower()
            if audio_mode not in ALLOWED_AUDIO_MODES:
                audio_mode = "sound"
            try:
                min_sound_secs = int(round(float(cp.get("minSoundSeconds", 3))))
            except (TypeError, ValueError):
                min_sound_secs = 3
            min_sound_secs = max(1, min(30, min_sound_secs))

            raw_keywords = cp.get("acceptedKeywords")
            clean_keywords = []
            seen_lower = set()
            if isinstance(raw_keywords, list):
                for kw in raw_keywords:
                    text = " ".join(str(kw or "").strip().split())[:120]
                    key = text.lower()
                    if text and key not in seen_lower:
                        seen_lower.add(key)
                        clean_keywords.append(text)
            elif isinstance(raw_keywords, str):
                for part in re.split(r"[,\n;]+", raw_keywords):
                    text = " ".join(part.strip().split())[:120]
                    key = text.lower()
                    if text and key not in seen_lower:
                        seen_lower.add(key)
                        clean_keywords.append(text)

            if audio_mode == "speech" and len(clean_keywords) == 0:
                raise ValueError(
                    f"Checkpoint #{idx + 1} speech recognition requires at least 1 accepted keyword."
                )

            normalized_cp["audioValidationMode"] = audio_mode
            normalized_cp["minSoundSeconds"] = min_sound_secs
            normalized_cp["acceptedKeywords"] = clean_keywords[:200]

        if exercise_type == "location":
            raw_tlat = cp.get("targetLocationLat")
            raw_tlng = cp.get("targetLocationLng")
            try:
                tlat = float(lat if raw_tlat in (None, "") else raw_tlat)
                tlng = float(lng if raw_tlng in (None, "") else raw_tlng)
            except (TypeError, ValueError):
                raise ValueError(f"Checkpoint #{idx + 1} has invalid photo spot coordinates.")
            if not (-90.0 <= tlat <= 90.0) or not (-180.0 <= tlng <= 180.0):
                raise ValueError(f"Checkpoint #{idx + 1} photo spot coordinates are out of range.")
            try:
                tradius = int(round(float(cp.get("targetLocationRadius", 10))))
            except (TypeError, ValueError):
                tradius = 10
            tradius = max(3, min(500, tradius))
            normalized_cp["targetLocationLat"] = round(tlat, 6)
            normalized_cp["targetLocationLng"] = round(tlng, 6)
            normalized_cp["targetLocationRadius"] = tradius

        checkpoints.append(normalized_cp)

    published = bool(payload.get("published", False))
    if published and len(checkpoints) == 0:
        raise ValueError("Add at least 1 checkpoint before publishing this route to checkout.")

    return {
        "title": title,
        "description": description,
        "completionMessage": completion_message or "Route voltooid!",
        "published": published,
        "checkpoints": checkpoints,
    }


def save_route(route_id: str, route_data: dict) -> dict:
    fpath = get_route_file(route_id)
    atomic_write_json(fpath, route_data)
    out = dict(route_data)
    out["id"] = route_id
    return out


def delete_route(route_id: str) -> None:
    ids = list_route_ids()
    if route_id not in ids:
        raise FileNotFoundError(f"Route '{route_id}' not found.")
    if len(ids) <= 1:
        raise ValueError("Cannot delete the last remaining route.")
    get_route_file(route_id).unlink()
    if get_default_route_id() == route_id:
        remaining = [r for r in ids if r != route_id]
        if remaining:
            set_default_route_id(remaining[0])


def safe_resolve(base: Path, rel_path: str):
    rel_clean = rel_path.lstrip("/")
    candidate = (base / rel_clean).resolve()
    try:
        candidate.relative_to(base.resolve())
    except ValueError:
        return None
    if candidate.is_file():
        return candidate
    return None


class ExploreHandler(BaseHTTPRequestHandler):
    server_version = "ExploreGamePOC/1.1"

    def log_message(self, format, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), format % args))

    def _get_session_token(self) -> str:
        cookie_header = self.headers.get("Cookie", "")
        if not cookie_header:
            return ""
        cookie = SimpleCookie()
        try:
            cookie.load(cookie_header)
        except Exception:
            return ""
        morsel = cookie.get(SESSION_COOKIE_NAME)
        return morsel.value if morsel else ""

    def _is_authenticated(self) -> bool:
        return is_valid_session(self._get_session_token())

    def _read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValueError("Invalid Content-Length.")
        if length <= 0 or length > 1_000_000:
            raise ValueError("Request body empty or too large.")
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            raise ValueError("Invalid JSON body.")

    def _send_json(self, status: int, data: dict, extra_headers=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, file_path: Path, frameable: bool = True):
        ctype, _ = mimetypes.guess_type(str(file_path))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype = f"{ctype}; charset=utf-8"

        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        if frameable:
            self.send_header(
                "Permissions-Policy",
                "geolocation=*, fullscreen=*, camera=*, microphone=*, accelerometer=*, gyroscope=*, magnetometer=*",
            )
        else:
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def _query_route_id(self, parsed) -> str:
        qs = parse_qs(parsed.query)
        vals = qs.get("route", [])
        return vals[0].strip() if vals else ""

    def do_OPTIONS(self):
        parsed = urlparse(self.path)
        if parsed.path in ("/api/route", "/api/routes", "/api/config"):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            return
        self.send_response(404)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        # --- Health Check (Render / Railway) ---
        if path == "/health":
            self._send_json(200, {"ok": True})
            return

        # --- Public APIs ---
        if path == "/api/config":
            self._send_json(
                200,
                build_map_config(),
                extra_headers=[("Access-Control-Allow-Origin", "*")],
            )
            return

        if path == "/api/routes":
            try:
                qs = parse_qs(parsed.query)
                pub_only = (qs.get("published", [""])[0] or "").lower() in ("1", "true")
                self._send_json(
                    200,
                    list_routes_summary(published_only=pub_only),
                    extra_headers=[("Access-Control-Allow-Origin", "*")],
                )
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to list routes: {exc}"})
            return

        if path == "/api/route":
            rid = self._query_route_id(parsed)
            try:
                route = load_route(rid)
                self._send_json(
                    200,
                    route,
                    extra_headers=[("Access-Control-Allow-Origin", "*")],
                )
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except FileNotFoundError as exc:
                self._send_json(404, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to load route: {exc}"})
            return

        # --- Admin APIs ---
        if path == "/api/admin/session":
            self._send_json(200, {"authenticated": self._is_authenticated()})
            return

        if path == "/api/admin/routes":
            if not self._is_authenticated():
                self._send_json(401, {"error": "Authentication required."})
                return
            try:
                self._send_json(200, list_routes_summary())
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to list routes: {exc}"})
            return

        if path == "/api/admin/route":
            if not self._is_authenticated():
                self._send_json(401, {"error": "Authentication required."})
                return
            rid = self._query_route_id(parsed)
            try:
                self._send_json(200, load_route(rid))
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except FileNotFoundError as exc:
                self._send_json(404, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to load route: {exc}"})
            return

        # --- Uploaded Media Files ---
        if path.startswith("/media/"):
            rel = path[len("/media/") :]
            file_path = safe_resolve(MEDIA_DIR, rel)
            if not file_path and BUNDLED_MEDIA_DIR.exists():
                file_path = safe_resolve(BUNDLED_MEDIA_DIR, rel)
            if file_path:
                self._send_file(file_path, frameable=True)
                return
            self._send_json(404, {"error": "Media file not found."})
            return

        # --- Admin Static Files ---
        if path == "/admin" or path == "/admin/":
            file_path = ADMIN_DIR / "index.html"
            if file_path.is_file():
                self._send_file(file_path, frameable=False)
                return
        if path.startswith("/admin/"):
            rel = path[len("/admin/") :]
            file_path = safe_resolve(ADMIN_DIR, rel)
            if file_path:
                self._send_file(file_path, frameable=False)
                return
            self._send_json(404, {"error": "Admin resource not found."})
            return

        # --- User Frontend Static Files ---
        if path == "/" or path == "/index.html":
            file_path = PUBLIC_DIR / "index.html"
            if file_path.is_file():
                self._send_file(file_path, frameable=True)
                return

        file_path = safe_resolve(PUBLIC_DIR, path)
        if file_path:
            self._send_file(file_path, frameable=True)
            return

        self._send_json(404, {"error": "Not found."})

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/admin/login":
            try:
                body = self._read_json_body()
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
                return

            password = str(body.get("password", ""))
            if not hmac.compare_digest(password, ADMIN_PASSWORD):
                self._send_json(401, {"error": "Incorrect admin password."})
                return

            token = create_session()
            is_https = self.headers.get("X-Forwarded-Proto", "").lower() == "https"
            secure_attr = "; Secure" if is_https else ""
            cookie_val = (
                f"{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict"
                f"{secure_attr}; Max-Age={SESSION_TTL_SECONDS}"
            )
            self._send_json(
                200,
                {"authenticated": True},
                extra_headers=[("Set-Cookie", cookie_val)],
            )
            return

        if path == "/api/admin/logout":
            token = self._get_session_token()
            if token:
                SESSIONS.pop(token, None)
            is_https = self.headers.get("X-Forwarded-Proto", "").lower() == "https"
            secure_attr = "; Secure" if is_https else ""
            cookie_val = (
                f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict{secure_attr}; Max-Age=0"
            )
            self._send_json(
                200,
                {"authenticated": False},
                extra_headers=[("Set-Cookie", cookie_val)],
            )
            return

        if path == "/api/admin/upload":
            if not self._is_authenticated():
                self._send_json(401, {"error": "Authentication required."})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(400, {"error": "Invalid Content-Length."})
                return
            if length <= 0 or length > MAX_UPLOAD_BYTES:
                self._send_json(400, {"error": "File is empty or exceeds the 10 MB limit."})
                return

            orig_name = Path(unquote(self.headers.get("X-Filename", "upload"))).name
            ext = Path(orig_name).suffix.lower()
            if ext in ALLOWED_IMAGE_EXTS:
                media_kind = "image"
            elif ext in ALLOWED_AUDIO_EXTS:
                media_kind = "audio"
            else:
                self._send_json(
                    400,
                    {
                        "error": "Unsupported file type. Upload JPG, PNG, WebP, GIF, MP3, WAV, M4A, OGG, or WebM."
                    },
                )
                return

            raw_bytes = self.rfile.read(length)
            MEDIA_DIR.mkdir(parents=True, exist_ok=True)
            safe_name = f"{int(time.time())}-{secrets.token_hex(6)}{ext}"
            target = MEDIA_DIR / safe_name
            target.write_bytes(raw_bytes)
            self._send_json(
                200,
                {
                    "url": f"/media/{safe_name}",
                    "mediaType": media_kind,
                    "filename": safe_name,
                },
            )
            return

        if path == "/api/admin/default-route":
            if not self._is_authenticated():
                self._send_json(401, {"error": "Authentication required."})
                return
            try:
                body = self._read_json_body()
                rid = str(body.get("route", "")).strip()
                set_default_route_id(rid)
                self._send_json(200, list_routes_summary())
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to set default route: {exc}"})
            return

        self._send_json(404, {"error": "Not found."})

    def do_PUT(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/admin/route":
            if not self._is_authenticated():
                self._send_json(401, {"error": "Authentication required."})
                return
            rid = self._query_route_id(parsed) or get_default_route_id()
            try:
                body = self._read_json_body()
                normalized = validate_and_normalize_route(body)
                saved = save_route(rid, normalized)
                self._send_json(200, saved)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to save route: {exc}"})
            return

        self._send_json(404, {"error": "Not found."})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/admin/route":
            if not self._is_authenticated():
                self._send_json(401, {"error": "Authentication required."})
                return
            rid = self._query_route_id(parsed)
            try:
                delete_route(rid)
                self._send_json(200, list_routes_summary())
            except FileNotFoundError as exc:
                self._send_json(404, {"error": str(exc)})
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to delete route: {exc}"})
            return

        self._send_json(404, {"error": "Not found."})


def main():
    ensure_routes_seeded()
    server = ThreadingHTTPServer((HOST, PORT), ExploreHandler)
    routes = list_route_ids()
    print(f"Explore Game POC running at http://{HOST}:{PORT}")
    print(f"  Loaded routes ({len(routes)}):         {', '.join(routes)}")
    print(f"  Default route:                   {get_default_route_id()}")
    print(f"  User frontend (WordPress embed): http://{HOST}:{PORT}/")
    print(f"  User frontend (desk test mode):  http://{HOST}:{PORT}/?demo=1")
    print(f"  Admin panel (separate):          http://{HOST}:{PORT}/admin")
    print(
        f"  Admin password:                  "
        f"{'(from ADMIN_PASSWORD env)' if 'ADMIN_PASSWORD' in os.environ else ADMIN_PASSWORD}"
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
        server.server_close()


if __name__ == "__main__":
    main()
