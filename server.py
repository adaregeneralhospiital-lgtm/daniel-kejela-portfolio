import argparse
import getpass
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import threading
import time
from collections import defaultdict, deque
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse, urlsplit


ROOT = Path(__file__).resolve().parent
DATABASE = Path(os.environ.get("PORTFOLIO_DATABASE", ROOT / "data" / "portfolio.sqlite3"))
PORT = int(os.environ.get("PORTFOLIO_PORT", "8000"))
SESSION_TTL = 60 * 60
PASSWORD_ITERATIONS = 310_000
MAX_REQUEST_BYTES = 1_000_000
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
UPLOAD_DIRECTORY = ROOT / "assets" / "uploads"
ALLOWED_IMAGE_TYPES = {
    "image/jpeg": (".jpg", lambda data: data.startswith(b"\xff\xd8\xff")),
    "image/png": (".png", lambda data: data.startswith(b"\x89PNG\r\n\x1a\n")),
    "image/webp": (
        ".webp",
        lambda data: len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
    ),
}
SESSION_LOCK = threading.Lock()
SESSIONS = {}
LOGIN_FAILURES = defaultdict(deque)
LOGIN_LOCK = threading.Lock()

DEFAULT_CONTENT = {
    "projects": [
        {
            "id": "budget-optimization",
            "category": "01 / FINANCIAL INTELLIGENCE",
            "title": "AI-Powered Budget Optimization Tool",
            "description": "Python and machine learning applied to budget optimization and surplus inventory cost reduction.",
            "tags": ["Python", "Machine Learning", "Budgeting"],
            "visual": "budget",
            "url": "",
            "conceptUrl": "",
        },
        {
            "id": "hospital-billing",
            "category": "02 / HEALTHCARE TECHNOLOGY",
            "title": "Hospital Billing Mobile App",
            "description": "An Android/Kotlin billing solution designed to reduce manual errors and accelerate revenue collection.",
            "tags": ["Android", "Kotlin", "Mobile development"],
            "visual": "billing",
            "url": "",
            "conceptUrl": "",
        },
        {
            "id": "regional-training",
            "category": "03 / CAPACITY BUILDING",
            "title": "Regional Digital & Financial Literacy",
            "description": "Training and mentoring for rural healthcare workers in financial and digital tools.",
            "tags": ["Training", "Digital literacy", "Healthcare"],
            "visual": "training",
            "url": "",
            "conceptUrl": "",
        },
        {
            "id": "adare-website",
            "category": "04 / HEALTHCARE WEB DESIGN",
            "title": "Adare General Hospital Website",
            "description": "Explore the live hospital website and this portfolio’s responsive design concept for patient and service information.",
            "tags": ["Web design", "Healthcare", "Responsive"],
            "visual": "hospital",
            "url": "https://adaregeneralhospital.com/",
            "conceptUrl": "adare-hospital/index.html",
        },
    ],
    "experience": [
        {
            "id": "finance-officer",
            "date": "SEPT 2015 — PRESENT",
            "role": "Finance Officer",
            "tag": "Healthcare finance",
            "organization": "Adare General Hospital · Hawassa",
            "description": "Leading and strengthening financial processes in a public healthcare environment, with a focus on compliance, operational efficiency, and digital enablement.",
            "highlights": [
                "Achieved 100% IFRS compliance and reduced financial discrepancies by 25% through strengthened internal audit systems.",
                "Built advanced Excel and Power BI models, reducing reconciliation time by 30%.",
                "Introduced AI-powered forecasting, improving budget accuracy by 20%.",
                "Led development of an Android hospital billing app, reducing manual errors by 40% and accelerating revenue collection.",
                "Managed an annual operating budget of ETB 180 million and implemented cost-containment strategies that reduced operating expenses by 15%.",
                "Trained and mentored 50+ finance and pharmacy staff on IFRS, APTS, and digital tools across Sidama.",
            ],
        },
        {
            "id": "financial-trainer",
            "date": "2017 — 2023",
            "role": "Financial Expert & Trainer",
            "tag": "Consultancy",
            "organization": "South Ethiopia Region Government · Health Bureau",
            "description": "Contributed to regional pharmaceutical finance capability and accountability through technical support and professional training.",
            "highlights": [
                "Key member of the regional APTS rollout team; trained 200+ auditors, accountants, and pharmacy professionals.",
                "Simplified pharmaceutical finance concepts to improve audit compliance and accountability.",
                "Received formal commendation for technical and training contributions.",
            ],
        },
    ],
    "skills": [
        {
            "id": "finance-governance",
            "icon": "₣",
            "title": "Finance & Governance",
            "description": "Strong financial controls and accountable healthcare operations.",
            "tags": ["Financial management", "IFRS & APTS", "Budgeting", "Internal auditing", "Risk management"],
        },
        {
            "id": "data-intelligence",
            "icon": "⌘",
            "title": "Data & Intelligence",
            "description": "Turning complex data into practical decisions and forecasts.",
            "tags": ["Python", "Power BI", "Tableau", "SQL", "Advanced Excel", "Predictive modeling"],
        },
        {
            "id": "ai-development",
            "icon": "✳",
            "title": "AI & Development",
            "description": "Building and applying technology to simplify workflows.",
            "tags": ["TensorFlow", "Scikit-learn", "Android / Kotlin", "Firebase", "REST APIs", "Prompt engineering"],
        },
        {
            "id": "leadership",
            "icon": "◎",
            "title": "Leadership & Enablement",
            "description": "Helping teams adopt better systems, skills, and standards.",
            "tags": ["Training of Trainers", "SOP development", "Team leadership", "Capacity building", "Workflow optimization"],
        },
    ],
    "education": [
        {
            "id": "phd",
            "year": "IN PROGRESS",
            "title": "PhD in Community Development",
            "institution": "Leadstar Christian University",
            "details": "Thesis: Patient Satisfaction and Perceptions of Community Pharmacy Services in Sidama Region",
        },
        {
            "id": "mba",
            "year": "DEC 2020",
            "title": "Master of Business Administration",
            "institution": "Pharma College, Hawassa",
            "details": "GPA: 3.55 / 4.0",
        },
        {
            "id": "ba",
            "year": "JUL 2015",
            "title": "BA in Accounting and Finance",
            "institution": "Hawassa University",
            "details": "",
        },
    ],
    "contact": {
        "email": "danimengistu@gmail.com",
        "phone": "+251 916 41 17 02",
        "location": "Hawassa, Ethiopia",
    },
    "profile": {
        "portrait": "assets/portrait.png",
    },
    "updates": [],
}

FIELDS = {
    "projects": {
        "strings": ["id", "category", "title", "description", "visual", "url", "conceptUrl"],
        "lists": ["tags"],
    },
    "experience": {
        "strings": ["id", "date", "role", "tag", "organization", "description"],
        "lists": ["highlights"],
    },
    "skills": {
        "strings": ["id", "icon", "title", "description"],
        "lists": ["tags"],
    },
    "education": {
        "strings": ["id", "year", "title", "institution", "details"],
        "lists": [],
    },
    "contact": {
        "strings": ["email", "phone", "location"],
        "lists": [],
    },
    "profile": {
        "strings": ["portrait"],
        "lists": [],
    },
    "updates": {
        "strings": ["id", "title", "date", "category", "summary", "image"],
        "lists": [],
    },
}


def connect_db():
    connection = sqlite3.connect(DATABASE, timeout=10)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_db():
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    connection = connect_db()
    try:
        connection.execute(
            "CREATE TABLE IF NOT EXISTS admins ("
            "username TEXT PRIMARY KEY, salt BLOB NOT NULL, password_hash BLOB NOT NULL)"
        )
        connection.execute(
            "CREATE TABLE IF NOT EXISTS site_content ("
            "section TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL "
            "DEFAULT CURRENT_TIMESTAMP)"
        )
        for section, payload in DEFAULT_CONTENT.items():
            connection.execute(
                "INSERT OR IGNORE INTO site_content (section, payload) VALUES (?, ?)",
                (section, json.dumps(payload, ensure_ascii=False)),
            )
        connection.commit()
    finally:
        connection.close()


def create_admin():
    connection = connect_db()
    try:
        existing = connection.execute("SELECT COUNT(*) FROM admins").fetchone()[0]
    finally:
        connection.close()
    if existing:
        print("An admin account already exists. Account reset is not available from this command.")
        return 1

    username = input("Admin username (3-32 letters, numbers, . _ -): ").strip()
    if not re.fullmatch(r"[A-Za-z0-9._-]{3,32}", username):
        print("Username must be 3-32 characters and use only letters, numbers, . _ or -.")
        return 1
    password = getpass.getpass("Admin password (at least 14 characters): ")
    confirmation = getpass.getpass("Confirm admin password: ")
    if len(password) < 14 or len(password) > 128:
        print("Password must contain between 14 and 128 characters.")
        return 1
    if password != confirmation:
        print("Passwords do not match.")
        return 1

    salt = secrets.token_bytes(16)
    password_hash = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )
    connection = connect_db()
    try:
        connection.execute(
            "INSERT INTO admins (username, salt, password_hash) VALUES (?, ?, ?)",
            (username, salt, password_hash),
        )
        connection.commit()
    finally:
        connection.close()
    print("Admin account created. Start the server with: python server.py")
    return 0


def valid_url(value):
    if not value:
        return True
    parsed = urlparse(value)
    if parsed.scheme:
        return parsed.scheme == "https" and bool(parsed.netloc)
    return not value.startswith("//") and ".." not in value.split("/") and not any(
        character in value for character in ("\r", "\n", "\\")
    )


def valid_image_path(value, required=False):
    if not value:
        return not required
    return value == "assets/portrait.png" or bool(
        re.fullmatch(r"assets/uploads/[a-f0-9]{32}\.(?:jpg|png|webp)", value)
    )


def validate_content(section, value):
    if section not in FIELDS:
        raise ValueError("Unknown content section.")
    schema = FIELDS[section]
    if section == "profile":
        if not isinstance(value, dict) or set(value) != {"portrait"}:
            raise ValueError("Profile details must include a portrait image path.")
        if not isinstance(value["portrait"], str) or not valid_image_path(
            value["portrait"], required=True
        ):
            raise ValueError("Choose the bundled portrait or upload a supported image.")
        return {"portrait": value["portrait"]}
    if section == "contact":
        if not isinstance(value, dict) or set(value) != set(schema["strings"]):
            raise ValueError("Contact details must include email, phone, and location.")
        result = {}
        for field in schema["strings"]:
            entry = value[field]
            if not isinstance(entry, str) or not entry.strip() or len(entry) > 200:
                raise ValueError("Contact fields must be non-empty text under 200 characters.")
            result[field] = entry.strip()
        if "@" not in result["email"] or any(character in result["email"] for character in "\r\n"):
            raise ValueError("Enter a valid contact email address.")
        return result

    if not isinstance(value, list) or len(value) > 40:
        raise ValueError("Section content must be a list of at most 40 entries.")
    result = []
    seen_ids = set()
    for item in value:
        expected = set(schema["strings"] + schema["lists"])
        if not isinstance(item, dict) or set(item) != expected:
            raise ValueError("Each item must contain exactly the expected fields.")
        cleaned = {}
        for field in schema["strings"]:
            entry = item[field]
            limit = 5000 if field in ("description", "details") else 500
            if not isinstance(entry, str) or len(entry) > limit:
                raise ValueError("Text fields must be strings within the allowed length.")
            cleaned[field] = entry.strip()
        for field in schema["lists"]:
            entries = item[field]
            if not isinstance(entries, list) or len(entries) > 50:
                raise ValueError("List fields must contain at most 50 text items.")
            if any(not isinstance(entry, str) or len(entry) > 500 for entry in entries):
                raise ValueError("List items must be text under 500 characters.")
            cleaned[field] = [entry.strip() for entry in entries if entry.strip()]
        if not cleaned["id"] or len(cleaned["id"]) > 80 or cleaned["id"] in seen_ids:
            raise ValueError("Every item must have a unique ID.")
        seen_ids.add(cleaned["id"])
        if section == "projects":
            if cleaned["visual"] not in ("budget", "billing", "training", "hospital", "generic"):
                raise ValueError("Choose a supported project visual type.")
            if not valid_url(cleaned["url"]) or not valid_url(cleaned["conceptUrl"]):
                raise ValueError("Project links must use HTTPS or a safe relative path.")
        if section == "updates" and not valid_image_path(cleaned["image"]):
            raise ValueError("Update images must be uploaded through the admin.")
        result.append(cleaned)
    return result


def read_content(section=None):
    connection = connect_db()
    try:
        if section:
            row = connection.execute(
                "SELECT payload FROM site_content WHERE section = ?", (section,)
            ).fetchone()
            return json.loads(row["payload"]) if row else None
        rows = connection.execute("SELECT section, payload FROM site_content").fetchall()
        return {row["section"]: json.loads(row["payload"]) for row in rows}
    finally:
        connection.close()


def write_content(section, payload):
    connection = connect_db()
    try:
        connection.execute(
            "INSERT INTO site_content (section, payload, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) "
            "ON CONFLICT(section) DO UPDATE SET payload=excluded.payload, updated_at=CURRENT_TIMESTAMP",
            (section, json.dumps(payload, ensure_ascii=False)),
        )
        connection.commit()
    finally:
        connection.close()


class PortfolioHandler(BaseHTTPRequestHandler):
    server_version = "PortfolioAdmin/1.0"

    def log_message(self, format_string, *args):
        if self.path.startswith("/api/"):
            super().log_message(format_string, *args)

    def send_headers(self, content_type=None, length=None):
        if content_type:
            self.send_header("Content-Type", content_type)
        if length is not None:
            self.send_header("Content-Length", str(length))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; img-src 'self' https://images.unsplash.com; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; "
            "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
        )

    def send_json(self, status, payload, extra_headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_headers("application/json; charset=utf-8", len(body))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for name, value in extra_headers:
                self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, status, message):
        self.send_json(status, {"error": message})

    def read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error_json(400, "Invalid request length.")
            return None
        if length < 1 or length > MAX_REQUEST_BYTES:
            self.send_error_json(413, "Request body is missing or too large.")
            return None
        try:
            return json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_error_json(400, "Request body must be valid JSON.")
            return None

    def local_host_allowed(self):
        host = self.headers.get("Host", "").lower()
        return host in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def same_origin(self):
        origin = self.headers.get("Origin")
        expected = f"http://{self.headers.get('Host', '')}"
        if not self.local_host_allowed() or origin != expected:
            self.send_error_json(403, "Request origin was not accepted.")
            return False
        return True

    def session(self):
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except CookieError:
            return None
        morsel = cookie.get("portfolio_admin")
        if not morsel:
            return None
        token = morsel.value
        now = time.time()
        with SESSION_LOCK:
            session = SESSIONS.get(token)
            if not session:
                return None
            if session["expires"] < now:
                SESSIONS.pop(token, None)
                return None
            session["expires"] = now + SESSION_TTL
            return session

    def require_session(self, check_csrf=False):
        session = self.session()
        if not session:
            self.send_error_json(401, "Please sign in again.")
            return None
        if check_csrf:
            provided = self.headers.get("X-CSRF-Token", "")
            if not hmac.compare_digest(provided, session["csrf"]):
                self.send_error_json(403, "Security token is missing or expired.")
                return None
        return session

    def static_file(self, path):
        requested = unquote(path.lstrip("/")) or "index.html"
        resolved = (ROOT / requested).resolve()
        try:
            relative = resolved.relative_to(ROOT)
        except ValueError:
            self.send_error(404)
            return
        allowed_roots = {
            "index.html", "styles.css", "script.js", "content.js",
            "assets", "documents", "adare-hospital", "admin",
        }
        if (
            not relative.parts
            or relative.parts[0] not in allowed_roots
            or any(part.startswith(".") for part in relative.parts)
        ):
            self.send_error(404)
            return
        if resolved.is_dir():
            resolved = resolved / "index.html"
        if not resolved.is_file():
            self.send_error(404)
            return
        content_type = mimetypes.guess_type(str(resolved))[0] or "application/octet-stream"
        body = resolved.read_bytes()
        self.send_response(200)
        self.send_headers(content_type, len(body))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/public/content":
            self.send_json(200, read_content())
            return
        if path == "/api/admin/session":
            session = self.session()
            if session:
                self.send_json(200, {"authenticated": True, "csrf": session["csrf"]})
            else:
                self.send_json(200, {"authenticated": False})
            return
        if path.startswith("/api/admin/content/"):
            if not self.require_session():
                return
            section = path.rsplit("/", 1)[-1]
            if section not in FIELDS:
                self.send_error_json(404, "Unknown content section.")
                return
            self.send_json(200, read_content(section))
            return
        if path == "/admin":
            self.send_response(301)
            self.send_header("Location", "/admin/")
            self.end_headers()
            return
        self.static_file(path)

    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in (
            "/api/admin/login",
            "/api/admin/logout",
            "/api/admin/password",
            "/api/admin/upload",
        ):
            self.send_error_json(404, "Unknown endpoint.")
            return
        if not self.same_origin():
            return
        if path == "/api/admin/login":
            self.login()
        elif path == "/api/admin/logout":
            self.logout()
        elif path == "/api/admin/password":
            self.change_password()
        else:
            self.upload_image()

    def login(self):
        now = time.time()
        client = self.client_address[0]
        with LOGIN_LOCK:
            attempts = LOGIN_FAILURES[client]
            while attempts and attempts[0] < now - 900:
                attempts.popleft()
            if len(attempts) >= 5:
                self.send_error_json(429, "Too many sign-in attempts. Try again in 15 minutes.")
                return

        payload = self.read_json_body()
        if payload is None:
            return
        username = payload.get("username") if isinstance(payload, dict) else None
        password = payload.get("password") if isinstance(payload, dict) else None
        if not isinstance(username, str) or not isinstance(password, str):
            self.send_error_json(400, "Enter a username and password.")
            return
        connection = connect_db()
        try:
            row = connection.execute(
                "SELECT username, salt, password_hash FROM admins WHERE username = ?",
                (username.strip(),),
            ).fetchone()
        finally:
            connection.close()
        valid = False
        if row and len(password) <= 128:
            candidate = hashlib.pbkdf2_hmac(
                "sha256", password.encode("utf-8"), row["salt"], PASSWORD_ITERATIONS
            )
            valid = hmac.compare_digest(candidate, row["password_hash"])
        if not valid:
            with LOGIN_LOCK:
                LOGIN_FAILURES[client].append(now)
            self.send_error_json(401, "Username or password is incorrect.")
            return

        with LOGIN_LOCK:
            LOGIN_FAILURES.pop(client, None)
        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(32)
        with SESSION_LOCK:
            for existing_token in [
                key for key, value in SESSIONS.items() if value["expires"] < now
            ]:
                SESSIONS.pop(existing_token, None)
            SESSIONS[token] = {"username": row["username"], "csrf": csrf, "expires": now + SESSION_TTL}
        cookie = (
            f"portfolio_admin={token}; Path=/; Max-Age={SESSION_TTL}; HttpOnly; "
            "SameSite=Strict"
        )
        self.send_json(200, {"authenticated": True, "csrf": csrf}, [("Set-Cookie", cookie)])

    def logout(self):
        session = self.require_session(check_csrf=True)
        if not session:
            return
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except CookieError:
            cookie = SimpleCookie()
        morsel = cookie.get("portfolio_admin")
        if morsel:
            with SESSION_LOCK:
                SESSIONS.pop(morsel.value, None)
        self.send_json(
            200,
            {"authenticated": False},
            [("Set-Cookie", "portfolio_admin=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict")],
        )

    def change_password(self):
        session = self.require_session(check_csrf=True)
        if not session:
            return
        payload = self.read_json_body()
        if payload is None:
            return
        if (
            not isinstance(payload, dict)
            or set(payload) != {"currentPassword", "newPassword"}
            or not isinstance(payload["currentPassword"], str)
            or not isinstance(payload["newPassword"], str)
        ):
            self.send_error_json(400, "Enter your current password and a new password.")
            return
        current_password = payload["currentPassword"]
        new_password = payload["newPassword"]
        if not current_password or len(current_password) > 128:
            self.send_error_json(400, "Enter a valid current password.")
            return
        if len(new_password) < 14 or len(new_password) > 128:
            self.send_error_json(400, "Your new password must be between 14 and 128 characters.")
            return
        if hmac.compare_digest(
            current_password.encode("utf-8"), new_password.encode("utf-8")
        ):
            self.send_error_json(400, "Choose a new password different from your current one.")
            return

        connection = connect_db()
        try:
            row = connection.execute(
                "SELECT salt, password_hash FROM admins WHERE username = ?",
                (session["username"],),
            ).fetchone()
            if not row:
                self.send_error_json(401, "The admin account no longer exists. Sign in again.")
                return
            current_hash = hashlib.pbkdf2_hmac(
                "sha256", current_password.encode("utf-8"), row["salt"], PASSWORD_ITERATIONS
            )
            if not hmac.compare_digest(current_hash, row["password_hash"]):
                self.send_error_json(400, "Current password is incorrect.")
                return
            salt = secrets.token_bytes(16)
            password_hash = hashlib.pbkdf2_hmac(
                "sha256", new_password.encode("utf-8"), salt, PASSWORD_ITERATIONS
            )
            connection.execute(
                "UPDATE admins SET salt = ?, password_hash = ? WHERE username = ?",
                (salt, password_hash, session["username"]),
            )
            connection.commit()
        finally:
            connection.close()

        with SESSION_LOCK:
            for token, value in list(SESSIONS.items()):
                if value["username"] == session["username"]:
                    SESSIONS.pop(token, None)
        self.send_json(
            200,
            {"changed": True},
            [("Set-Cookie", "portfolio_admin=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict")],
        )

    def upload_image(self):
        if not self.require_session(check_csrf=True):
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error_json(400, "Invalid upload length.")
            return
        if length < 1:
            self.send_error_json(400, "Choose an image to upload.")
            return
        if length > MAX_UPLOAD_BYTES:
            self.send_error_json(413, "Images must be 5 MB or smaller.")
            return
        content_type = self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        image_type = ALLOWED_IMAGE_TYPES.get(content_type)
        if not image_type:
            self.send_error_json(415, "Upload a PNG, JPEG, or WebP image.")
            return
        image_data = self.rfile.read(length)
        if len(image_data) != length:
            self.send_error_json(400, "The image upload was incomplete.")
            return
        extension, signature_check = image_type
        if not signature_check(image_data):
            self.send_error_json(400, "The image contents do not match the selected image type.")
            return
        filename = f"{secrets.token_hex(16)}{extension}"
        destination = UPLOAD_DIRECTORY / filename
        try:
            UPLOAD_DIRECTORY.mkdir(parents=True, exist_ok=True)
            with destination.open("xb") as uploaded_file:
                uploaded_file.write(image_data)
        except OSError:
            self.send_error_json(500, "The image could not be saved. Check local disk space and permissions.")
            return
        self.send_json(201, {"path": f"assets/uploads/{filename}"})

    def do_PUT(self):
        path = urlsplit(self.path).path
        if not path.startswith("/api/admin/content/"):
            self.send_error_json(404, "Unknown endpoint.")
            return
        if not self.same_origin():
            return
        if not self.require_session(check_csrf=True):
            return
        section = path.rsplit("/", 1)[-1]
        if section not in FIELDS:
            self.send_error_json(404, "Unknown content section.")
            return
        payload = self.read_json_body()
        if payload is None:
            return
        try:
            cleaned = validate_content(section, payload)
        except ValueError as error:
            self.send_error_json(400, str(error))
            return
        write_content(section, cleaned)
        self.send_json(200, {"saved": True, "content": cleaned})

    def do_HEAD(self):
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            self.send_response(405)
            self.send_headers("application/json; charset=utf-8", 0)
            self.end_headers()
            return
        requested = unquote(path.lstrip("/")) or "index.html"
        resolved = (ROOT / requested).resolve()
        try:
            relative = resolved.relative_to(ROOT)
        except ValueError:
            self.send_error(404)
            return
        allowed_roots = {
            "index.html", "styles.css", "script.js", "content.js",
            "assets", "documents", "adare-hospital", "admin",
        }
        if (
            not relative.parts
            or relative.parts[0] not in allowed_roots
            or any(part.startswith(".") for part in relative.parts)
        ):
            self.send_error(404)
            return
        if resolved.is_dir():
            resolved = resolved / "index.html"
        if not resolved.is_file():
            self.send_error(404)
            return
        content_type = mimetypes.guess_type(str(resolved))[0] or "application/octet-stream"
        self.send_response(200)
        self.send_headers(content_type, resolved.stat().st_size)
        self.end_headers()


def main():
    parser = argparse.ArgumentParser(description="Run the local portfolio and admin backend.")
    parser.add_argument("--create-admin", action="store_true", help="Create the first admin account.")
    args = parser.parse_args()
    initialize_db()
    if args.create_admin:
        return create_admin()
    connection = connect_db()
    try:
        admin_exists = connection.execute("SELECT 1 FROM admins LIMIT 1").fetchone()
    finally:
        connection.close()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), PortfolioHandler)
    print(f"Portfolio: http://127.0.0.1:{PORT}/")
    print(f"Admin:     http://127.0.0.1:{PORT}/admin/")
    if not admin_exists:
        print("No admin account exists. Create one with: python server.py --create-admin")
    print("Localhost-only server. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping portfolio server.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
