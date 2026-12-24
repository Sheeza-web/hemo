# Deploying HEMO on Railway

Academic MVP only: do not collect real patient data.

## 1. Put this folder on GitHub
Create a **private** repository and upload the contents of this folder (`backend`, `frontend`, `.gitignore`).

## 2. Database
On railway.com: New Project → Deploy MySQL. Keep the service name `MySQL`.

## 3. Backend
Add → GitHub repo → your repository. In Settings:
- Root Directory: `/backend`
- Pre-deploy command: `npm run migrate`
- Start command: `npm start`
- Networking: Generate Domain (note the URL)

Variables:

    NODE_ENV=production
    DB_HOST=${{MySQL.MYSQLHOST}}
    DB_PORT=${{MySQL.MYSQLPORT}}
    DB_USER=${{MySQL.MYSQLUSER}}
    DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
    DB_NAME=${{MySQL.MYSQLDATABASE}}
    JWT_SECRET=<a new random string, 32+ characters>
    FRONTEND_URL=<frontend URL from step 4>

## 4. Frontend
Add the same repository again as a second service.
- Root Directory: `/frontend`
- Networking: Generate Domain

Variables (no trailing slash), set both:

    VITE_API_URL=https://<backend domain>
    VITE_API_BASE_URL=https://<backend domain>

Then put this frontend URL into the backend's `FRONTEND_URL` and redeploy both.

## 5. Check
- `https://<backend domain>/api/health/db` reports a successful MySQL connection.
- Open the frontend and register an account.

## 6. First admin
Register normally, then run on the MySQL database:

    UPDATE users SET is_admin = 1 WHERE email = 'you@example.com';

Log out and in again. Do not run `npm run seed` on the live database.
