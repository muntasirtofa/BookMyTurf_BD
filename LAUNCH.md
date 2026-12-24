# Launching the full site again

GitHub Pages shows a preview of the website: only the frontend, with sample turfs and no accounts. The backend, the database files and the Vercel settings are all still in this repository. These steps bring the whole site back.

## 1. Database

1. Create a new, empty project at https://supabase.com, in the Singapore region.
2. Open its **SQL Editor** and bring the data back in one of two ways:
   - **With your private copy:** paste the whole newest file from `database/backups/` and run it once. This brings back everything, including accounts. The folder is only on the owner's computer and is never pushed.
   - **Without it:** run the files in `database/migrations/` in order, then `database/seed.sql`. This gives the 9 turfs and sample content, without accounts.

## 2. Connect the backend

From this folder:

```
.venv\Scripts\python backend/manage.py db-setup
.venv\Scripts\python backend/manage.py check
```

`db-setup` asks for the new project's connection string, saves a login in `.env`, and prints one line of SQL to run in Supabase. If you started without the private copy, also run `create-admin`.

On a new computer, first follow the setup in [backend/README.md](backend/README.md).

## 3. Put it online

1. On https://vercel.com/new import this repository.
2. Set **Application Preset** to **Other**. With "Services" there is no Deploy button.
3. Under **Environment Variables** add `DATABASE_URL` from `.env`. Optional: `SMTP_USER` and `SMTP_PASSWORD` for email, `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` for payments.
4. Press **Deploy**, then open `/api/health` on the new address. It should show `"ok":true`.

## 4. Turn off the preview

In the repository on GitHub, open **Actions > Preview on GitHub Pages** and choose **Disable workflow** from the menu. Then open **Settings > Pages** and unpublish the site.

## Before you take a site down

```
.venv\Scripts\python backend/manage.py backup
```

This saves every table in `database/backups/`. Keep a second copy somewhere private, because it holds names, emails and scrambled passwords.
