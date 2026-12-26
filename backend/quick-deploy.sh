#!/bin/bash
# ============================================
# TaiLocShop - Initial VPS Provisioning Script
# Prompts/reads secrets from environment (never hardcoded)
# ============================================

set -euo pipefail
echo "🚀 TaiLocShop VPS Provisioning Script"
echo "====================================="

DOMAIN="${DOMAIN:-api.minhminh24x.me}"
FRONTEND_URL="${FRONTEND_URL:-https://shop.minhminh24x.me}"
DB_NAME="${DB_NAME:-tailocshop}"
DB_USER="${DB_USER:-tailocshop_user}"
DB_PASS="${DB_PASS:-$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9!@#%^*' | head -c 24)}"
JWT_SECRET="${JWT_SECRET_KEY:-$(openssl rand -hex 64)}"
EMAIL_USERNAME="${EMAIL_USERNAME:-}"
EMAIL_PASSWORD="${EMAIL_PASSWORD:-}"

if [ -z "$EMAIL_USERNAME" ] || [ -z "$EMAIL_PASSWORD" ]; then
  echo "⚠️  EMAIL_USERNAME / EMAIL_PASSWORD not set in environment."
  read -r -p "Enter EMAIL_USERNAME (SMTP Gmail): " EMAIL_USERNAME
  read -r -s -p "Enter EMAIL_PASSWORD (Gmail App Password): " EMAIL_PASSWORD
  echo ""
fi

echo "[1/7] Installing system packages..."
apt-get update
apt-get install -y curl git nginx certbot python3-certbot-nginx ufw postgresql postgresql-contrib

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

npm install -g pm2

echo "[2/7] Configuring PostgreSQL..."
systemctl start postgresql
systemctl enable postgresql

sudo -u postgres psql -v ON_ERROR_STOP=1 <<EOF
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASS}';
  END IF;
END
\$\$;
SELECT 'CREATE DATABASE ${DB_NAME} OWNER ${DB_USER}'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${DB_NAME}')\gexec
GRANT ALL PRIVILEGES ON DATABASE ${DB_NAME} TO ${DB_USER};
EOF

echo "[3/7] Cloning repository..."
mkdir -p /var/www/tailocshop-backend
cd /var/www/tailocshop-backend
if [ ! -d ".git" ]; then
  git clone https://github.com/minhminh24x/tailocshop.git .
fi

echo "[4/7] Installing backend dependencies..."
cd /var/www/tailocshop-backend/backend
npm ci --omit=dev

echo "[5/7] Writing protected .env file..."
umask 077
cat > .env <<EOF
NODE_ENV=production
PORT=8080
DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@localhost:5432/${DB_NAME}"
JWT_SECRET_KEY="${JWT_SECRET}"
EMAIL_SERVICE="Gmail"
EMAIL_USERNAME="${EMAIL_USERNAME}"
EMAIL_PASSWORD="${EMAIL_PASSWORD}"
FRONTEND_URL="${FRONTEND_URL}"
EOF
chmod 600 .env

echo "[6/7] Applying Prisma migrations..."
npx prisma generate
npx prisma migrate deploy

echo "[7/7] Configuring Nginx, Firewall & PM2..."
cat > /etc/nginx/sites-available/tailocshop <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
    }
}
EOF

ln -sf /etc/nginx/sites-available/tailocshop /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

pm2 start server/index.js --name tailocshop-backend --max-memory-restart 500M
pm2 save
pm2 startup

ufw allow ssh
ufw allow 'Nginx Full'
ufw --force enable

echo "✅ Deployment completed. Run: certbot --nginx -d ${DOMAIN}"
