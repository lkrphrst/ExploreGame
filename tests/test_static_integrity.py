import re
import subprocess
import unittest
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent.parent
JSC_BIN = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"


class TestStaticIntegrity(unittest.TestCase):
    def _player_js_files(self):
        js_dir = REPO_DIR / "public" / "js"
        if js_dir.exists():
            return sorted(js_dir.rglob("*.js"))
        return [REPO_DIR / "public" / "app.js"]

    def test_es_module_imports_resolve_and_no_cycles(self):
        js_files = self._player_js_files()
        exports_by_file = {}
        imports_by_file = {}

        for js_file in js_files:
            src = js_file.read_text(encoding="utf-8")
            exported = set(
                re.findall(r"^\s*export\s+(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)", src, re.M)
            )
            for grp in re.findall(r"^\s*export\s*\{([^}]+)\}", src, re.M):
                for part in grp.split(","):
                    part = part.strip()
                    if not part:
                        continue
                    alias = part.split(" as ")[-1].strip()
                    exported.add(alias)
            exports_by_file[js_file.resolve()] = exported

            deps = []
            for match in re.finditer(r"^\s*import\s*\{([^}]+)\}\s*from\s*[\"']([^\"']+)[\"']", src, re.M):
                names_raw, rel = match.group(1), match.group(2)
                target = (js_file.parent / rel).resolve()
                self.assertTrue(
                    target.exists(),
                    f"Broken import in {js_file.relative_to(REPO_DIR)}: {rel}",
                )
                names = [
                    p.strip().split(" as ")[0].strip()
                    for p in names_raw.split(",")
                    if p.strip()
                ]
                deps.append((target, names))
            imports_by_file[js_file.resolve()] = deps

        for js_file, deps in imports_by_file.items():
            for target, names in deps:
                target_exports = exports_by_file.get(target, set())
                for sym in names:
                    self.assertIn(
                        sym,
                        target_exports,
                        f"{js_file.relative_to(REPO_DIR)} imports missing symbol '{sym}' from {target.relative_to(REPO_DIR)}",
                    )

        # Cycle detection (DFS)
        visiting = set()
        visited = set()

        def dfs(node, trail):
            if node in visiting:
                cycle = " -> ".join(str(p.relative_to(REPO_DIR)) for p in trail + [node])
                self.fail(f"Circular ES module import detected: {cycle}")
            if node in visited:
                return
            visiting.add(node)
            for target, _ in imports_by_file.get(node, []):
                dfs(target, trail + [node])
            visiting.remove(node)
            visited.add(node)

        for node in imports_by_file:
            dfs(node, [])

    def test_player_modules_stay_under_500_lines(self):
        for js_file in self._player_js_files():
            line_count = len(js_file.read_text(encoding="utf-8").splitlines())
            self.assertLessEqual(
                line_count,
                500,
                f"{js_file.relative_to(REPO_DIR)} has {line_count} lines (limit 500)",
            )

    def test_python_syntax_clean(self):
        proc = subprocess.run(
            ["python3", "-m", "py_compile", str(REPO_DIR / "server.py")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_javascript_syntax_clean(self):
        js_files = self._player_js_files() + [REPO_DIR / "admin" / "admin.js"]
        for js_file in js_files:
            with self.subTest(file=str(js_file.relative_to(REPO_DIR))):
                src = js_file.read_text(encoding="utf-8")
                is_module = bool(re.search(r"^\s*(?:import|export)\s+", src, re.M))
                if is_module:
                    # Strip import/export keywords for script-mode parse check in jsc
                    check_code = (
                        'const raw = readFile("' + str(js_file) + '");'
                        'const stripped = raw.replace(/^\\s*import\\s+[\\s\\S]*?from\\s+["\'][^"\']+["\'];?\\s*$/gm, "")'
                        '.replace(/\\bexport\\s+(?=(?:async\\s+)?function\\b|const\\b|let\\b|var\\b)/g, "");'
                        'new Function(stripped);'
                    )
                else:
                    check_code = 'new Function(readFile("' + str(js_file) + '"));'
                proc = subprocess.run([JSC_BIN, "-e", check_code], capture_output=True, text=True)
                self.assertEqual(proc.returncode, 0, f"{js_file}: {proc.stderr}")

    def test_frontend_logic_suite_passes(self):
        proc = subprocess.run(
            [JSC_BIN, str(REPO_DIR / "tests" / "test_logic.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("ALL FRONTEND LOGIC TESTS PASSED", proc.stdout)

    def test_all_static_dom_ids_exist_in_html(self):
        # Dynamic IDs created inside JS innerHTML templates are allowed
        dynamic_ids = {
            "audio-level-fill",
            "audio-progress-fill",
            "audio-active-counter",
            "audio-meter-status",
            "rec-elapsed",
            "speech-heard-live",
            "explore-game-wrap",
            "explore-game-frame",
        }
        pub_html = (REPO_DIR / "public" / "index.html").read_text(encoding="utf-8")
        pub_js = "\n".join(f.read_text(encoding="utf-8") for f in self._player_js_files())
        for el_id in set(re.findall(r'getElementById\("([^"]+)"\)', pub_js)):
            if el_id in dynamic_ids:
                continue
            self.assertIn(f'id="{el_id}"', pub_html, f"Missing public HTML id: {el_id}")

        adm_html = (REPO_DIR / "admin" / "index.html").read_text(encoding="utf-8")
        adm_js = (REPO_DIR / "admin" / "admin.js").read_text(encoding="utf-8")
        for el_id in set(re.findall(r'getElementById\("([^"]+)"\)', adm_js)):
            if el_id in dynamic_ids:
                continue
            self.assertIn(f'id="{el_id}"', adm_html, f"Missing admin HTML id: {el_id}")

    def test_no_dead_css_classes(self):
        dynamic_theme_classes = {
            "theme-multiple_choice",
            "theme-picture",
            "theme-audio",
            "theme-location",
        }
        pub_css = (REPO_DIR / "public" / "styles.css").read_text(encoding="utf-8")
        pub_refs = (REPO_DIR / "public" / "index.html").read_text(encoding="utf-8") + "\n" + "\n".join(
            f.read_text(encoding="utf-8") for f in self._player_js_files()
        )
        dead_pub = [
            c
            for c in sorted(set(re.findall(r"\.([a-zA-Z][a-zA-Z0-9_-]*)", pub_css)))
            if not c.startswith("leaflet-")
            and c not in dynamic_theme_classes
            and not re.search(r"\b" + re.escape(c) + r"\b", pub_refs)
        ]
        self.assertEqual(dead_pub, [], f"Unused CSS classes in public/styles.css: {dead_pub}")

        adm_css = (REPO_DIR / "admin" / "styles.css").read_text(encoding="utf-8")
        adm_refs = (
            (REPO_DIR / "admin" / "index.html").read_text(encoding="utf-8")
            + "\n"
            + (REPO_DIR / "admin" / "admin.js").read_text(encoding="utf-8")
        )
        dead_adm = [
            c
            for c in sorted(set(re.findall(r"\.([a-zA-Z][a-zA-Z0-9_-]*)", adm_css)))
            if not c.startswith("leaflet-") and not re.search(r"\b" + re.escape(c) + r"\b", adm_refs)
        ]
        self.assertEqual(dead_adm, [], f"Unused CSS classes in admin/styles.css: {dead_adm}")


if __name__ == "__main__":
    unittest.main()
