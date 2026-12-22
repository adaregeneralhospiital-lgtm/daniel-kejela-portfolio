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
The full portfolio is designed to run on Cloudflare Workers with static assets, D1 for content and admin sessions, and R2 for admin image uploads. Workers and D1 use their Free plans. R2 is usage-billed after its included monthly allowance and must be activated separately. Deployment steps are below. The source repository is public; private CV PDFs, the local SQLite database, and local uploaded images are excluded from source control and Cloudflare static assets.

GitHub Pages can host only the static frontend; it cannot run the Python backend or manage cloud content. Use Cloudflare for the full-stack site.

## Deploy to Cloudflare Workers

The Cloudflare deployment uses only the included Free-tier services. It does not import the local SQLite database, local admin account, PDFs, or local uploads. The Worker initializes its content from `cloudflare/default-content.json`.

1. Install Node.js 20 or newer, then install the project tools and authenticate:

   ```powershell
   npm install
   npx wrangler login
   ```

2. Create the Free-tier D1 database:

   ```powershell
   npx wrangler d1 create daniel-kejela-portfolio
   ```

   Copy the D1 database ID from the first command into `database_id` in `cloudflare/wrangler.jsonc`. Do not replace it with an account token or other secret.

3. R2 must be activated in **Storage & databases > R2** before the bucket can be created. Cloudflare's checkout lists a $0/month base fee, but requires a payment method and bills usage above the free allowance. The included allowance is shared across the account. Do not continue unless you accept those terms; if activated, create the bucket:

   ```powershell
   npx wrangler r2 bucket create daniel-kejela-portfolio-uploads
   ```

4. Apply the D1 schema and deploy:

   ```powershell
   npx wrangler d1 migrations apply daniel-kejela-portfolio --remote --config cloudflare/wrangler.jsonc
   npx wrangler deploy --config cloudflare/wrangler.jsonc
   ```

   Wrangler prints the public `workers.dev` URL. No custom domain or paid plan is required.

5. Configure the one-time admin bootstrap secret using a password manager to generate a random 32-byte value. Set it in Cloudflare (never commit it):

   ```powershell
   npx wrangler secret put ADMIN_BOOTSTRAP_KEY --config cloudflare/wrangler.jsonc
   ```

   Then open `<your-workers.dev-url>/admin/`, enter that bootstrap key, and use **Generate secure access key** to create the admin credential. Save the generated key in a password manager before creating the account. The bootstrap key is only used for first-time setup; it cannot create another admin after the first account exists.

The Cloudflare Free Worker CPU limit is 10 ms per request. To stay within that limit, the cloud admin uses a generated 43-character, 256-bit access key with a random salt; the local Python backend retains its existing PBKDF2 password flow. This app caps cloud images at 5 MB each, 9 GiB total, and 10,000 objects. Worker Free also limits requests to 100,000 per day, keeping this app's R2 reads below the 10-million monthly allowance. R2 usage from other account resources shares the same allowance and can still cause overage charges. D1/R2 usage must remain within their included monthly/daily quotas. Do not upgrade Workers to Paid or exceed any included R2/D1 allowance.

For local development, continue using `python server.py` and `python -m unittest discover -s tests`. Cloudflare Worker unit tests run with `npm run test:worker`; use `npm run dev` for a local Worker preview after creating the D1/R2 resources and configuring Wrangler.

## Content notes
The website is a curated personal profile, not a CV. Selected career details and reported impact figures use the supplied CV as a source; source documents may remain in the local `documents/` folder but are not linked from the public page or included in Git.
The supporting letter is included as a source document; its scanned Amharic text has not been transcribed into the website.
The hospital website is a design concept. Its sample text, service list, contact/location information, and stock photographs must be verified and approved by Adare General Hospital before publication.
