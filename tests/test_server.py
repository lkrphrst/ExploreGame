import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_DIR))

import server  # noqa: E402


class TestRouteValidation(unittest.TestCase):
    def test_validates_all_five_exercise_types(self):
        payload = {
            "title": "Complete Test Route",
            "description": "Test description",
            "completionMessage": "Done!",
            "published": True,
            "checkpoints": [
                {
                    "title": "Stop 1 Text with Image",
                    "lat": 51.871,
                    "lng": 5.406,
                    "radius": 25,
                    "exerciseType": "text",
                    "exercise": "Kort feitje.",
                    "timed": True,  # Must be forced False for text
                    "mediaType": "image",
                    "mediaUrl": "/media/test.png",
                },
                {
                    "title": "Stop 2 Multiple Choice",
                    "lat": 51.872,
                    "lng": 5.405,
                    "radius": 30,
                    "exerciseType": "multiple_choice",
                    "exercise": "Kies het juiste antwoord",
                    "timed": True,
                    "timeLimitSeconds": 45,
                    "options": ["Optie A", "Optie B", "Optie C"],
                    "correctOptionIndex": 1,
                },
                {
                    "title": "Stop 3 Picture",
                    "lat": 51.873,
                    "lng": 5.404,
                    "radius": 25,
                    "exerciseType": "picture",
                    "exercise": "Maak een selfie",
                    "timed": False,
                },
                {
                    "title": "Stop 4 Audio Sound",
                    "lat": 51.874,
                    "lng": 5.403,
                    "radius": 25,
                    "exerciseType": "audio",
                    "exercise": "Zing een liedje",
                    "audioValidationMode": "sound",
                    "minSoundSeconds": 5,
                },
                {
                    "title": "Stop 5 Audio Speech",
                    "lat": 51.875,
                    "lng": 5.402,
                    "radius": 25,
                    "exerciseType": "audio",
                    "exercise": "Spreek het antwoord in",
                    "audioValidationMode": "speech",
                    "acceptedKeywords": ["Molen", "korenmolen", "molen", "windmolen"],
                },
                {
                    "title": "Stop 6 Location",
                    "lat": 51.876,
                    "lng": 5.401,
                    "radius": 25,
                    "exerciseType": "location",
                    "exercise": "Zoek de plek",
                    "targetLocationLat": 51.8765,
                    "targetLocationLng": 5.4015,
                    "targetLocationRadius": 15,
                },
            ],
        }
        out = server.validate_and_normalize_route(payload)
        self.assertTrue(out["published"])
        self.assertEqual(len(out["checkpoints"]), 6)

        cp_text = out["checkpoints"][0]
        self.assertFalse(cp_text["timed"])
        self.assertEqual(cp_text["mediaType"], "image")
        self.assertEqual(cp_text["mediaUrl"], "/media/test.png")

        cp_sound = out["checkpoints"][3]
        self.assertEqual(cp_sound["audioValidationMode"], "sound")
        self.assertEqual(cp_sound["minSoundSeconds"], 5)

        cp_speech = out["checkpoints"][4]
        self.assertEqual(cp_speech["audioValidationMode"], "speech")
        self.assertEqual(cp_speech["acceptedKeywords"], ["Molen", "korenmolen", "windmolen"])

        cp_loc = out["checkpoints"][5]
        self.assertEqual(cp_loc["targetLocationRadius"], 15)

    def test_rejects_speech_without_keywords(self):
        with self.assertRaises(ValueError):
            server.validate_and_normalize_route(
                {
                    "title": "Bad Speech",
                    "checkpoints": [
                        {
                            "title": "Empty",
                            "lat": 52.0,
                            "lng": 5.0,
                            "exerciseType": "audio",
                            "audioValidationMode": "speech",
                            "acceptedKeywords": [],
                        }
                    ],
                }
            )

    def test_rejects_published_empty_route(self):
        with self.assertRaises(ValueError):
            server.validate_and_normalize_route(
                {"title": "Empty Published", "published": True, "checkpoints": []}
            )

    def test_rejects_invalid_media_url(self):
        with self.assertRaises(ValueError):
            server.validate_media_url("javascript:alert(1)")

    def test_all_bundled_routes_are_valid(self):
        routes_dir = REPO_DIR / "routes"
        files = sorted(routes_dir.glob("*.json"))
        self.assertGreater(len(files), 0, "Expected at least one route JSON in routes/")
        for fpath in files:
            with self.subTest(route=fpath.name):
                data = json.loads(fpath.read_text(encoding="utf-8"))
                out = server.validate_and_normalize_route(data)
                self.assertTrue(out["title"])


class TestServerHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_routes_dir = server.ROUTES_DIR
        cls._orig_media_dir = server.MEDIA_DIR
        cls._orig_active_file = server.ACTIVE_ROUTE_FILE
        cls._orig_password = server.ADMIN_PASSWORD
        cls._orig_mt_key = server.MAPTILER_KEY
        cls._orig_mt_style = server.MAPTILER_STYLE

        cls._tmpdir = tempfile.TemporaryDirectory()
        tmp = Path(cls._tmpdir.name)
        server.ROUTES_DIR = tmp / "routes"
        server.MEDIA_DIR = tmp / "media"
        server.ACTIVE_ROUTE_FILE = tmp / "active-route.json"
        server.ADMIN_PASSWORD = "test-secret-password"
        server.SESSIONS.clear()

        server.ROUTES_DIR.mkdir(parents=True, exist_ok=True)
        server.MEDIA_DIR.mkdir(parents=True, exist_ok=True)

        # Seed one draft and one published route in isolated temp dir
        (server.ROUTES_DIR / "draft-route.json").write_text(
            json.dumps(
                {
                    "title": "Draft Route",
                    "published": False,
                    "checkpoints": [
                        {"id": "d1", "title": "Stop D1", "lat": 52.37, "lng": 4.89, "radius": 25}
                    ],
                }
            ),
            encoding="utf-8",
        )
        (server.ROUTES_DIR / "live-route.json").write_text(
            json.dumps(
                {
                    "title": "Live Route",
                    "published": True,
                    "checkpoints": [
                        {"id": "l1", "title": "Stop L1", "lat": 51.87, "lng": 5.40, "radius": 25}
                    ],
                }
            ),
            encoding="utf-8",
        )

        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.ExploreHandler)
        cls.port = cls.httpd.server_address[1]
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls._tmpdir.cleanup()
        server.ROUTES_DIR = cls._orig_routes_dir
        server.MEDIA_DIR = cls._orig_media_dir
        server.ACTIVE_ROUTE_FILE = cls._orig_active_file
        server.ADMIN_PASSWORD = cls._orig_password
        server.MAPTILER_KEY = cls._orig_mt_key
        server.MAPTILER_STYLE = cls._orig_mt_style
        server.SESSIONS.clear()

    def _request(self, path, method="GET", body=None, headers=None):
        hdrs = dict(headers or {})
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(self.base + path, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, dict(resp.headers.items()), resp.read()
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers.items()), err.read()

    def test_health_and_security_headers(self):
        status, _, raw = self._request("/health")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw), {"ok": True})

        status, hdrs, _ = self._request("/")
        self.assertEqual(status, 200)
        pp = hdrs.get("Permissions-Policy", "")
        for directive in ("geolocation=*", "accelerometer=*", "gyroscope=*", "magnetometer=*"):
            self.assertIn(directive, pp)

        status, hdrs, _ = self._request("/admin")
        self.assertEqual(status, 200)
        self.assertEqual(hdrs.get("X-Frame-Options"), "DENY")

        # Verify every player ES module (including nested subfolders) + admin.js serves with JS MIME type
        js_dir = REPO_DIR / "public" / "js"
        mod_paths = [
            "/" + str(p.relative_to(REPO_DIR / "public")).replace("\\", "/")
            for p in sorted(js_dir.rglob("*.js"))
        ] + ["/admin/admin.js"]
        for mod_path in mod_paths:
            status, hdrs, _ = self._request(mod_path)
            self.assertEqual(status, 200, f"Failed to serve {mod_path}")
            self.assertIn("javascript", hdrs.get("Content-Type", "").lower(), mod_path)

    def test_map_config_fallback_and_maptiler(self):
        server.MAPTILER_KEY = ""
        status, _, raw = self._request("/api/config")
        self.assertEqual(status, 200)
        cfg = json.loads(raw)
        self.assertEqual(cfg["provider"], "osm")
        self.assertEqual(cfg["maxZoom"], 19)

        server.MAPTILER_KEY = "unit_test_key"
        server.MAPTILER_STYLE = "openstreetmap"
        status, _, raw = self._request("/api/config")
        self.assertEqual(status, 200)
        cfg = json.loads(raw)
        self.assertEqual(cfg["provider"], "maptiler")
        self.assertIn("openstreetmap", cfg["tileUrl"])
        self.assertIn("unit_test_key", cfg["tileUrl"])
        self.assertEqual(cfg["maxZoom"], 20)

    def test_public_routes_and_published_filter(self):
        status, _, raw = self._request("/api/routes")
        self.assertEqual(status, 200)
        all_ids = [r["id"] for r in json.loads(raw)["routes"]]
        self.assertEqual(sorted(all_ids), ["draft-route", "live-route"])

        status, _, raw = self._request("/api/routes?published=1")
        self.assertEqual(status, 200)
        pub_ids = [r["id"] for r in json.loads(raw)["routes"]]
        self.assertEqual(pub_ids, ["live-route"])

        status, _, raw = self._request("/api/route?route=live-route")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["title"], "Live Route")

    def test_admin_auth_and_crud_flow(self):
        # Unauthenticated must get 401
        status, _, _ = self._request("/api/admin/routes")
        self.assertEqual(status, 401)

        # Wrong password -> 401
        status, _, _ = self._request("/api/admin/login", "POST", {"password": "wrong"})
        self.assertEqual(status, 401)

        # Correct password -> 200 + session cookie
        status, hdrs, _ = self._request(
            "/api/admin/login", "POST", {"password": "test-secret-password"}
        )
        self.assertEqual(status, 200)
        cookie_hdr = hdrs.get("Set-Cookie", "")
        self.assertIn("explore_admin_session=", cookie_hdr)
        cookie_pair = cookie_hdr.split(";", 1)[0]

        # Authenticated list works
        status, _, raw = self._request("/api/admin/routes", headers={"Cookie": cookie_pair})
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(raw)["routes"]), 2)

        # Save updated route works
        status, _, raw = self._request(
            "/api/admin/route?route=draft-route",
            "PUT",
            {
                "title": "Updated Draft",
                "published": False,
                "checkpoints": [
                    {
                        "id": "d1",
                        "title": "Stop D1",
                        "lat": 52.37,
                        "lng": 4.89,
                        "radius": 25,
                        "exerciseType": "text",
                        "exercise": "Hallo",
                    }
                ],
            },
            headers={"Cookie": cookie_pair},
        )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["title"], "Updated Draft")

        # Path traversal attempt rejected
        status, _, _ = self._request("/../server.py")
        self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main()
