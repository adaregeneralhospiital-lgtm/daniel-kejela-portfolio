import base64
import hashlib
import http.cookiejar
import json
import secrets
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import server


class AdminServerTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_database = server.DATABASE
        self.original_port = server.PORT
        self.original_upload_directory = server.UPLOAD_DIRECTORY
        server.DATABASE = Path(self.temp_dir.name) / "portfolio.sqlite3"
        server.UPLOAD_DIRECTORY = Path(self.temp_dir.name) / "uploads"
        server.initialize_db()

        salt = secrets.token_bytes(16)
        password_hash = hashlib.pbkdf2_hmac(
            "sha256", b"Admin-Test-Password-2026!", salt, server.PASSWORD_ITERATIONS
        )
        connection = server.connect_db()
        connection.execute(
            "INSERT INTO admins (username, salt, password_hash) VALUES (?, ?, ?)",
            ("test-admin", salt, password_hash),
        )
        connection.commit()
        connection.close()

        server.SESSIONS.clear()
        server.LOGIN_FAILURES.clear()
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.PortfolioHandler)
        server.PORT = self.httpd.server_address[1]
        self.base = f"http://127.0.0.1:{server.PORT}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.cookies = http.cookiejar.CookieJar()
        self.client = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cookies)
        )

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=3)
        server.SESSIONS.clear()
        server.LOGIN_FAILURES.clear()
        server.DATABASE = self.original_database
        server.PORT = self.original_port
        server.UPLOAD_DIRECTORY = self.original_upload_directory
        self.temp_dir.cleanup()

    def request(self, path, method="GET", payload=None, headers=None, client=None):
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request_headers = {"Origin": self.base, "Accept": "application/json"}
        if body is not None:
            request_headers["Content-Type"] = "application/json"
        if headers:
            request_headers.update(headers)
        request = urllib.request.Request(
            self.base + path, data=body, headers=request_headers, method=method
        )
        try:
            with (client or self.client).open(request, timeout=5) as response:
                body = response.read()
                try:
                    return response.status, json.loads(body)
                except (json.JSONDecodeError, UnicodeDecodeError):
                    return response.status, body
        except urllib.error.HTTPError as error:
            body = error.read()
            error.close()
            try:
                payload = json.loads(body)
            except (json.JSONDecodeError, UnicodeDecodeError):
                payload = body
            return error.code, payload

    def request_raw(self, path, body, content_type, headers=None, client=None):
        request_headers = {
            "Origin": self.base,
            "Accept": "application/json",
            "Content-Type": content_type,
        }
        if headers:
            request_headers.update(headers)
        request = urllib.request.Request(
            self.base + path, data=body, headers=request_headers, method="POST"
        )
        try:
            with (client or self.client).open(request, timeout=5) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            body = error.read()
            error.close()
            try:
                payload = json.loads(body)
            except (json.JSONDecodeError, UnicodeDecodeError):
                payload = body
            return error.code, payload

    def login(self):
        status, payload = self.request(
            "/api/admin/login",
            "POST",
            {"username": "test-admin", "password": "Admin-Test-Password-2026!"},
        )
        self.assertEqual(status, 200)
        return payload["csrf"]

    def test_authenticated_content_edits_are_saved_and_session_can_logout(self):
        status, session = self.request("/api/admin/session")
        self.assertEqual(status, 200)
        self.assertFalse(session["authenticated"])
        self.assertEqual(self.request("/api/admin/content/projects")[0], 401)

        csrf = self.login()
        status, projects = self.request("/api/admin/content/projects")
        self.assertEqual(status, 200)
        projects[0]["title"] = "Updated from admin"

        status, _ = self.request(
            "/api/admin/content/projects",
            "PUT",
            projects,
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 200)
        public = self.request("/api/public/content")[1]
        self.assertEqual(public["projects"][0]["title"], "Updated from admin")
        self.assertEqual(server.read_content("projects")[0]["title"], "Updated from admin")

        status, _ = self.request(
            "/api/admin/logout",
            "POST",
            {},
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 200)
        self.assertFalse(self.request("/api/admin/session")[1]["authenticated"])

    def test_origin_csrf_urls_and_private_files_are_restricted(self):
        status, _ = self.request(
            "/api/admin/login",
            "POST",
            {"username": "test-admin", "password": "Admin-Test-Password-2026!"},
            {"Origin": "https://example.invalid"},
            client=urllib.request.build_opener(),
        )
        self.assertEqual(status, 403)

        csrf = self.login()
        projects = self.request("/api/admin/content/projects")[1]
        projects[0]["url"] = "javascript:alert(1)"
        status, _ = self.request(
            "/api/admin/content/projects",
            "PUT",
            projects,
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.request("/server.py")[0], 404)
        self.assertEqual(self.request("/data/portfolio.sqlite3")[0], 404)

    def test_profile_updates_and_protected_image_uploads(self):
        png = base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
        )
        status, _ = self.request_raw(
            "/api/admin/upload", png, "image/png", client=urllib.request.build_opener()
        )
        self.assertEqual(status, 401)

        csrf = self.login()
        status, _ = self.request_raw("/api/admin/upload", png, "image/png")
        self.assertEqual(status, 403)
        status, _ = self.request_raw(
            "/api/admin/upload",
            b"not a png",
            "image/png",
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 400)

        status, uploaded = self.request_raw(
            "/api/admin/upload",
            png,
            "image/png",
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 201)
        self.assertRegex(uploaded["path"], r"^assets/uploads/[a-f0-9]{32}\.png$")
        self.assertEqual(
            (server.UPLOAD_DIRECTORY / Path(uploaded["path"]).name).read_bytes(), png
        )

        profile = {"portrait": uploaded["path"]}
        status, _ = self.request(
            "/api/admin/content/profile",
            "PUT",
            profile,
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 200)
        self.assertEqual(self.request("/api/public/content")[1]["profile"], profile)

        update = {
            "id": "test-update",
            "title": "New milestone",
            "date": "December 2026",
            "category": "Project",
            "summary": "A concise update for the portfolio.",
            "image": uploaded["path"],
        }
        status, _ = self.request(
            "/api/admin/content/updates",
            "PUT",
            [update],
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 200)
        self.assertEqual(self.request("/api/public/content")[1]["updates"], [update])

        self.assertFalse(server.valid_image_path("assets/uploads/../../server.py"))
        with self.assertRaises(ValueError):
            server.validate_content("updates", [{**update, "image": "https://example.invalid/photo.png"}])

    def test_password_change_requires_csrf_and_invalidates_admin_sessions(self):
        csrf = self.login()
        second_client = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        status, _ = self.request(
            "/api/admin/login",
            "POST",
            {"username": "test-admin", "password": "Admin-Test-Password-2026!"},
            client=second_client,
        )
        self.assertEqual(status, 200)

        payload = {
            "currentPassword": "Admin-Test-Password-2026!",
            "newPassword": "New-Strong-Admin-Pass-2026!",
        }
        status, _ = self.request(
            "/api/admin/password",
            "POST",
            payload,
        )
        self.assertEqual(status, 403)

        status, _ = self.request(
            "/api/admin/password",
            "POST",
            {**payload, "currentPassword": "wrong-current-password"},
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 400)
        status, _ = self.request(
            "/api/admin/password",
            "POST",
            {**payload, "newPassword": "short"},
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 400)

        status, result = self.request(
            "/api/admin/password",
            "POST",
            payload,
            {"X-CSRF-Token": csrf},
        )
        self.assertEqual(status, 200)
        self.assertTrue(result["changed"])
        self.assertFalse(self.request("/api/admin/session")[1]["authenticated"])
        self.assertFalse(self.request("/api/admin/session", client=second_client)[1]["authenticated"])

        fresh_client = urllib.request.build_opener()
        status, _ = self.request(
            "/api/admin/login",
            "POST",
            {"username": "test-admin", "password": "Admin-Test-Password-2026!"},
            client=fresh_client,
        )
        self.assertEqual(status, 401)
        status, _ = self.request(
            "/api/admin/login",
            "POST",
            {"username": "test-admin", "password": payload["newPassword"]},
            client=fresh_client,
        )
        self.assertEqual(status, 200)


if __name__ == "__main__":
    unittest.main()
