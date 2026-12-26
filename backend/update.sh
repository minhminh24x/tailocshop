#!/bin/bash
# ============================================
# TaiLocShop - Safe Production Update Script
# ============================================

set -euo pipefail
echo "🔄 TaiLocShop Safe Update Script"
echo "================================="

APP_DIR="${APP_DIR:-/var/www/tailocshop-backend}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/tailocshop}"

cd "$APP_DIR"

echo "📥 Pulling latest code..."
git pull --ff-only origin master

cd "$APP_DIR/backend"

if [ ! -f ".env" ]; then
  echo "❌ Missing .env file in $APP_DIR/backend"
  exit 1
fi

# Load DATABASE_URL safely for pre-migration backup
set -a
source .env
set +a

mkdir -p "$BACKUP_DIR"
BACKUP_FILE="$BACKUP_DIR/pre_update_$(date +%Y%m%d_%H%M%S).sql"
if command -v pg_dump >/dev/null 2>&1 && [ -n "${DATABASE_URL:-}" ]; then
  echo "💾 Creating pre-migration database backup: $BACKUP_FILE"
  pg_dump "$DATABASE_URL" > "$BACKUP_FILE"
else
  echo "⚠️  Skipping automatic pg_dump backup (pg_dump or DATABASE_URL unavailable)."
fi

echo "📦 Installing production dependencies..."
npm ci --omit=dev

echo "🗄️ Generating Prisma client & applying migrations..."
npx prisma generate
npx prisma migrate deploy

echo "🚀 Reloading application..."
pm2 reload tailocshop-backend || pm2 start server/index.js --name tailocshop-backend

echo "🩺 Checking health endpoint..."
sleep 2
curl -fsS http://127.0.0.1:${PORT:-8080}/api/health
echo ""
echo "✅ UPDATE COMPLETE!"
