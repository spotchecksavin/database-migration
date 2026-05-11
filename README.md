# DB Migration Pro

Professional-grade database migration tool for PostgreSQL and MySQL.

## Features
- **High Performance**: Batch processing (1000 rows/batch) handles millions of rows without timeouts.
- **Cross-Database**: Migrates between Postgres and MySQL in any combination.
- **Secure**: Sensitive connection strings are treated with care (Encryption logic included).
- **Real-time Monitoring**: Live progress tracking and activity logs.
- **Responsive UI**: Polished dashboard built with React, Tailwind, and Framer Motion.

## Environment Variables
Create a `.env` file with:
```env
# Shared AI Studio Key
GEMINI_API_KEY="..."

# Encryption secret for connection strings
ENCRYPTION_KEY="your-secure-random-string"

# App URL (handled by platform)
APP_URL="..."
```

## Setup & Run
1. Re-install dependencies if needed: `npm install`
2. Start the development server (Frontend + Backend):
   - Frontend: `npm run dev`
   - Backend: `npx tsx server.ts`

## Migration Logic
The tool uses a non-blocking background worker pattern:
1. **Connectivity Check**: Validates source and target reachability.
2. **Metadata Fetching**: Calculates total row counts for progress tracking.
3. **Chunked Extraction**: Reads data in batches to keep memory usage low.
4. **Resilient Insertion**: Uses `ON CONFLICT DO NOTHING` (Postgres) or `INSERT IGNORE` (MySQL) to prevent duplicates during retries.
