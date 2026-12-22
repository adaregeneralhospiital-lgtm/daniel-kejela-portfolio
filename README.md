# Dr. Daniel Mengistu — Portfolio Website

A responsive professional personal website for Dr. Daniel Mengistu, with a localhost-only admin backend for managing selected content.

## Run locally
Install Python 3, then create the local admin account the first time:

```powershell
python server.py --create-admin
```

Choose a unique username and a password of at least 14 characters when prompted. The password is not stored in the project; only a salted PBKDF2 hash is saved in the local SQLite database. Start the website and backend with:

```powershell
python server.py
```

Stop any existing `python -m http.server` process first, since it may already be using port 8000. Open the portfolio at `http://127.0.0.1:8000/` and the admin at `http://127.0.0.1:8000/admin/`. The server binds to localhost only; it is not configured for public deployment. Admin edits are stored in `data/portfolio.sqlite3`.

The Adare General Hospital website concept is available at `http://127.0.0.1:8000/adare-hospital/`. The live hospital site is linked from the portfolio projects section.

Run the backend tests with:

```powershell
python -m unittest discover -s tests
```

## Included
- Personal introduction, professional focus areas, selected work, impact, learning background, and contact
- Responsive layout with mobile navigation and English–Amharic labels
- Scroll progress, active navigation, reveal animations and copy-email interaction
- Admin-managed Latest Updates cards with optional photos
- Portrait extracted from the supplied CV
- Adare General Hospital website concept with responsive layouts and royalty-free remote stock photography
- Local, password-protected admin for profile photo, updates, projects, experience, skills, education, and contact details

Admin photo uploads accept PNG, JPEG, and WebP files up to 5 MB. Images are stored under `assets/uploads/`; these local uploads are excluded from version control.
The admin dashboard includes a password-change form that requires the current password and signs out all admin sessions after a successful change.

## Publish
The portfolio can be published with GitHub Pages as a static website. The hosted version uses the bundled portfolio content; the Python backend, SQLite database, admin, and admin-managed updates/uploads remain local-only. GitHub Pages hides the non-functional admin link and excludes the backend/admin output. The CV PDFs, local database, and uploaded admin photos are excluded from Git.

## Content notes
The website is a curated personal profile, not a CV. Selected career details and reported impact figures use the supplied CV as a source; source documents may remain in the local `documents/` folder but are not linked from the public page or included in Git.
The supporting letter is included as a source document; its scanned Amharic text has not been transcribed into the website.
The hospital website is a design concept. Its sample text, service list, contact/location information, and stock photographs must be verified and approved by Adare General Hospital before publication.
