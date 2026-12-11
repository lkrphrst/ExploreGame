# Deploying to Render & Embedding in WordPress.com

This guide walks you step by step from your Mac to a live **HTTPS** app embedded inside **WordPress.com**.

---

## Important Note About WordPress.com Plans

Before embedding, check which WordPress.com plan you have:
- **WordPress.com Business / Commerce (plugin-enabled):** Supports `<iframe>` and `<script>` inside a **Custom HTML** block — full embed + fullscreen works directly inside your page.
- **WordPress.com Free / Personal / Premium:** WordPress.com automatically strips `<iframe>` and `<script>` tags for security. You can still deploy to Render and link a WordPress **Button** block straight to your live HTTPS app URL to test everything on your phone, and embed it later when on a Business or self-hosted WordPress plan.

---

## Step 1: Put This Project on GitHub

1. Create a free account at [github.com](https://github.com) if you don't have one.
2. Click **New Repository**, name it `gps-explore-game`, set it to **Private**, and click **Create repository**.
3. Upload the files in `/Users/raaphorst/Documents/Explore Game`:
   - **Easiest way (no terminal):** On the new repo page, click **uploading an existing file**, drag in all files and folders (`server.py`, `render.yaml`, `Procfile`, `requirements.txt`, `public/`, `admin/`, `data/`), and click **Commit changes**.
   - **Or via Terminal:**
     ```bash
     cd "/Users/raaphorst/Documents/Explore Game"
     git init
     git add .
     git commit -m "Initial GPS Explore Game POC"
     git branch -M main
     git remote add origin https://github.com/YOUR_USERNAME/gps-explore-game.git
     git push -u origin main
     ```

---

## Step 2: Deploy Free on Render (Permanent HTTPS URL)

1. Go to [render.com](https://render.com) and sign in with your GitHub account.
2. Click **New +** → **Blueprint**.
3. Select your `gps-explore-game` repository and click **Connect**.
4. Render automatically detects `render.yaml` and asks for one setting:
   - **`ADMIN_PASSWORD`**: Type a secret password you want to use for your Admin Panel.
5. Click **Apply**.
6. Wait ~1 minute until the status turns **Live**. Render will show your permanent HTTPS URL at the top, e.g.:
   ```text
   https://gps-explore-game.onrender.com
   ```

*(Alternatively, on [railway.app](https://railway.app), click **New Project → Deploy from GitHub repo**, select this repo, add an `ADMIN_PASSWORD` variable, and click **Generate Domain**.)*

---

## Step 3: Add Your GPS Points & Copy the WordPress Snippet

1. Open your live Admin Panel:
   `https://YOUR-APP-URL.onrender.com/admin`
2. Sign in with the `ADMIN_PASSWORD` you chose in Step 2.
3. Search your city/address, click the map to place 2–3 test checkpoints right outside your door, and click **Save Changes**.
4. Click **WordPress Embed** in the top bar:
   - Your live HTTPS URL is automatically filled in.
   - Click **Copy Embed Code**.

---

## Step 4: Embed in WordPress.com

1. Open the page/post in your **WordPress.com** editor.
2. Click **+** to add a new block and choose **Custom HTML**.
3. Paste the embed code you copied from the Admin Panel.
4. Click **Save / Publish**, then open that WordPress page on your **smartphone**.
5. Tap **Start Route** → tap **Allow** when your phone asks for location access → test the **Fullscreen** button in the top-right corner!

> **Tip:** If WordPress.com strips the `<script>` tag from the embed snippet, go back to the Admin Panel's **WordPress Embed** modal, click **Simple Iframe Only (No `<script>`)**, and paste that version instead.

---

## Good to Know About Render's Free Tier

- **Wake-up delay:** Render's free tier puts the server to sleep after 15 minutes of inactivity. The first visit after sleeping takes ~20–30 seconds to wake up.
- **Saving route edits permanently on the free tier:** Render's free tier resets local disk files whenever the server restarts. For a free POC, after editing your checkpoints in `/admin`, click **Export** to download `route.json` and replace `data/route.json` in your GitHub repo — that locks in your checkpoints permanently.
- **Upgrading later:** When you're ready for production (or checkout sessions), attach a persistent disk on Render/Railway and set the environment variable `DATA_DIR=/data` — `server.py` already supports it automatically!
