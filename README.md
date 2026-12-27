# HEMO

HEMO is a frontend/backend monorepo.

- `frontend/`: React + Vite application (deploy on Vercel; Root Directory: `frontend`)
- `backend/`: Express + Socket.IO API (deploy as a persistent Node.js service; Root Directory: `backend`)
- `backend/migrations/`: ordered SQL migrations for a new cloud MySQL database

## Security
Never commit `.env` files, credentials, database dumps, or real donor/patient data.
Configure secrets in the hosting provider's environment-variable settings.
Do not run `npm run migrate:fresh` on a database with data.
