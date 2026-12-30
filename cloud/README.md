# Jarvis Cloud Worker (Cloudflare Workers + Hono + D1)

## Setup & Deployment

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure Database ID:**
   Update `wrangler.jsonc` with your Cloudflare D1 database ID:
   ```json
   "database_id": "<SEU_DATABASE_ID>"
   ```

3. **Run Local Migrations:**
   ```bash
   npm run db:migrate:local
   ```

4. **Set API Token Secret:**
   ```bash
   npx wrangler secret put JARVIS_API_TOKEN
   ```

5. **Run Local Development Server:**
   ```bash
   npm run dev
   ```

6. **Deploy to Cloudflare:**
   ```bash
   npm run deploy
   npm run db:migrate:remote
   ```
