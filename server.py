#!/usr/bin/env python3
"""Local server for Hint. Serves the app and calls the Playtika FAL proxy
when the user asks for a collectible or a preview. Nothing is sent to Monday."""

import json
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
THUMBS_DIR = PUBLIC / "thumbs"
CDN_BASE = "https://raw.githubusercontent.com/sharonaplaytika/hint-app/main/public/thumbs"
GRID = ROOT / "data" / "grid.json"
SUGGESTIONS = ROOT / "data" / "suggestions.json"
STUDIO_FILE = Path.home() / ".cursor" / "fal-ai-proxy-state" / "default-studio.txt"
PROXY = (
    "http://creative-popup-generation.prodva2-ml.svc.headless.k8s.ml-prod.va2:8080"
    "/api/v2/fal-ai/proxy"
)
MODEL = "google/nano-banana-2.1"


def studio_name():
    if not STUDIO_FILE.exists():
        raise RuntimeError("No saved studio code on this computer.")
    name = STUDIO_FILE.read_text(encoding="utf-8").strip()
    if not name:
        raise RuntimeError("The saved studio code is empty.")
    return name


def build_prompt(payload):
    kind = payload.get("kind") or "collectible"
    theme = (payload.get("theme") or "event").strip()
    content = (payload.get("content") or "promotion").strip()
    title = (payload.get("title") or "").strip()
    elements = [e.strip() for e in payload.get("elements") or [] if str(e).strip()]
    avoid = [a.strip() for a in payload.get("avoid") or [] if str(a).strip()]
    element_line = ", ".join(elements) if elements else "motifs that clearly belong to the theme"
    avoid_line = "; ".join(avoid) if avoid else "any collectible already used in this theme"
    if kind == "preview":
        return (
            "A polished casual mobile-game popup, portrait, for the "
            f"{content} format. Event theme: {theme}. "
            f"Title mood: {title or theme}. Visual motifs: {element_line}. "
            "Bright, readable at phone size, one clear hero object, "
            "no letters, no numbers, no watermark, no logo text. "
            f"Do not resemble: {avoid_line}."
        )
    return (
        "One collectible token icon for a casual mobile game, square, "
        f"used as the currency of {content} during a {theme} event. "
        f"Motifs: {element_line}. A single bold object, centered, "
        "simple background, readable at a very small size, "
        "no letters, no numbers, no watermark. "
        f"Must not look like any of these: {avoid_line}."
    )


def call_fal(prompt):
    body = json.dumps({
        "studioName": studio_name(),
        "model": MODEL,
        "arguments": {"prompt": prompt, "num_images": 1},
    }).encode("utf-8")
    request = urllib.request.Request(
        PROXY,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=180) as response:
        return json.loads(response.read().decode("utf-8"))


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def translate_path(self, path):
        local_target = Path(super().translate_path(path))
        if not local_target.exists() and "/thumbs/" in path:
            filename = path.split("/thumbs/")[-1].split("?")[0]
            cached_file = THUMBS_DIR / filename
            if cached_file.exists():
                return str(cached_file)
            try:
                THUMBS_DIR.mkdir(parents=True, exist_ok=True)
                remote_url = f"{CDN_BASE}/{filename}"
                req = urllib.request.Request(remote_url, headers={"User-Agent": "Hint"})
                with urllib.request.urlopen(req, timeout=10) as resp:
                    if resp.status == 200:
                        cached_file.write_bytes(resp.read())
                        return str(cached_file)
            except Exception as e:
                print(f"[Hint Server] Failed to fetch remote thumb {filename}: {e}")
        return str(local_target)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/grid":
            self._send_json(200, json.loads(GRID.read_text(encoding="utf-8")))
            return
        if path == "/api/suggestions":
            if not SUGGESTIONS.exists():
                SUGGESTIONS.parent.mkdir(parents=True, exist_ok=True)
                SUGGESTIONS.write_text("[]", encoding="utf-8")
            self._send_json(200, json.loads(SUGGESTIONS.read_text(encoding="utf-8") or "[]"))
            return
        if path == "/api/health":
            try:
                self._send_json(200, {"fal": True, "studio": studio_name(), "model": MODEL})
            except Exception as error:
                self._send_json(200, {"fal": False, "error": str(error)})
            return
        super().do_GET()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        length = int(self.headers.get("Content-Length", "0"))
        body_bytes = self.rfile.read(length) if length > 0 else b"{}"

        if path == "/api/suggestions":
            try:
                payload = json.loads(body_bytes.decode("utf-8") or "{}")
                if not SUGGESTIONS.exists():
                    SUGGESTIONS.parent.mkdir(parents=True, exist_ok=True)
                    SUGGESTIONS.write_text("[]", encoding="utf-8")
                suggs = json.loads(SUGGESTIONS.read_text(encoding="utf-8") or "[]")
                import time
                new_item = {
                    "id": f"sugg-{int(time.time() * 1000)}",
                    "title": (payload.get("title") or "").strip(),
                    "description": (payload.get("description") or "").strip(),
                    "status": payload.get("status") or "new",
                    "author": (payload.get("author") or "Team member").strip(),
                    "createdAt": payload.get("createdAt") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "comments": []
                }
                if not new_item["title"]:
                    self._send_json(400, {"error": "Title is required"})
                    return
                suggs.insert(0, new_item)
                SUGGESTIONS.write_text(json.dumps(suggs, ensure_ascii=False, indent=2), encoding="utf-8")
                self._send_json(201, new_item)
            except Exception as err:
                self._send_json(500, {"error": str(err)})
            return

        if path == "/api/suggestions/comment":
            try:
                payload = json.loads(body_bytes.decode("utf-8") or "{}")
                sugg_id = payload.get("suggestionId")
                text = (payload.get("text") or "").strip()
                author = (payload.get("author") or "Team member").strip()
                if not sugg_id or not text:
                    self._send_json(400, {"error": "suggestionId and text are required"})
                    return
                suggs = json.loads(SUGGESTIONS.read_text(encoding="utf-8") or "[]")
                target = next((s for s in suggs if s.get("id") == sugg_id), None)
                if not target:
                    self._send_json(404, {"error": "Suggestion not found"})
                    return
                import time
                comment = {
                    "id": f"c-{int(time.time() * 1000)}",
                    "author": author,
                    "text": text,
                    "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                }
                if "comments" not in target:
                    target["comments"] = []
                target["comments"].append(comment)
                SUGGESTIONS.write_text(json.dumps(suggs, ensure_ascii=False, indent=2), encoding="utf-8")
                self._send_json(200, target)
            except Exception as err:
                self._send_json(500, {"error": str(err)})
            return

        if path == "/api/suggestions/status":
            try:
                payload = json.loads(body_bytes.decode("utf-8") or "{}")
                sugg_id = payload.get("suggestionId")
                status = payload.get("status")
                if not sugg_id or status not in ["new", "in_progress", "done"]:
                    self._send_json(400, {"error": "Valid suggestionId and status are required"})
                    return
                suggs = json.loads(SUGGESTIONS.read_text(encoding="utf-8") or "[]")
                target = next((s for s in suggs if s.get("id") == sugg_id), None)
                if not target:
                    self._send_json(404, {"error": "Suggestion not found"})
                    return
                target["status"] = status
                SUGGESTIONS.write_text(json.dumps(suggs, ensure_ascii=False, indent=2), encoding="utf-8")
                self._send_json(200, target)
            except Exception as err:
                self._send_json(500, {"error": str(err)})
            return

        if path == "/api/suggestions/delete":
            try:
                payload = json.loads(body_bytes.decode("utf-8") or "{}")
                sugg_id = payload.get("suggestionId")
                if not sugg_id:
                    self._send_json(400, {"error": "suggestionId is required"})
                    return
                suggs = json.loads(SUGGESTIONS.read_text(encoding="utf-8") or "[]")
                suggs = [s for s in suggs if s.get("id") != sugg_id]
                SUGGESTIONS.write_text(json.dumps(suggs, ensure_ascii=False, indent=2), encoding="utf-8")
                self._send_json(200, {"success": True, "deletedId": sugg_id})
            except Exception as err:
                self._send_json(500, {"error": str(err)})
            return

        if path != "/api/generate":
            self.send_error(404)
            return
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
            prompt = build_prompt(payload)
            result = call_fal(prompt)
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")[:500]
            self._send_json(502, {"error": f"FAL proxy returned {error.code}", "detail": detail})
            return
        except Exception as error:
            self._send_json(502, {"error": str(error)})
            return
        images = result.get("images") or []
        if not images:
            self._send_json(502, {"error": "FAL returned no image", "raw": result})
            return
        image = images[0]
        self._send_json(200, {
            "url": image.get("url"),
            "path": image.get("path"),
            "prompt": prompt,
        })

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print(fmt % args)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
    print("Hint is running at http://127.0.0.1:8765")
    server.serve_forever()
