# TaiLocShop Backend - VPS Deployment Guide

## Thông tin hạ tầng
- **VPS Host:** `<YOUR_VPS_IP>`
- **Domain API:** `api.minhminh24x.me`
- **Frontend:** `shop.minhminh24x.me` (Vercel)

> **Lưu ý bảo mật:** Không bao giờ lưu mật khẩu SSH, `DATABASE_URL`, `JWT_SECRET_KEY`, hoặc App Password trong tài liệu hay repository Git. Sử dụng SSH key và biến môi trường trực tiếp trên máy chủ.

---

## Hướng dẫn Deploy (Step-by-step)

### Bước 1: SSH vào VPS (khuyến nghị SSH Key)
```bash
ssh <YOUR_USER>@<YOUR_VPS_IP>
```

### Bước 2: Cài đặt dependencies hệ thống
```bash
apt update && apt upgrade -y

# Cài đặt Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs nginx certbot python3-certbot-nginx git ufw

# Cài PM2
npm install -g pm2

node -v
```

### Bước 3: Clone repository
```bash
mkdir -p /var/www/tailocshop-backend
cd /var/www/tailocshop-backend
git clone https://github.com/minhminh24x/tailocshop.git .
```

### Bước 4: Cấu hình môi trường (`.env`)
```bash
cd /var/www/tailocshop-backend/backend
npm ci --omit=dev
cp .env.example .env
chmod 600 .env
nano .env
```

Điền đầy đủ biến môi trường:
- `NODE_ENV=production`
- `PORT=8080`
- `DATABASE_URL="postgresql://<DB_USER>:<DB_PASSWORD>@<DB_HOST>:5432/<DB_NAME>"`
- `JWT_SECRET_KEY` (tạo bằng `openssl rand -hex 64`)
- `EMAIL_SERVICE="Gmail"`, `EMAIL_USERNAME`, `EMAIL_PASSWORD` (App Password)
- `FRONTEND_URL="https://shop.minhminh24x.me"`

### Bước 5: Backup & Migration Database an toàn
```bash
# Luôn sao lưu trước khi migrate
pg_dump "$DATABASE_URL" > "/var/backups/tailocshop_$(date +%Y%m%d_%H%M%S).sql"

npx prisma generate
npx prisma migrate deploy
```

> Không chạy `prisma db push --accept-data-loss` hoặc `prisma db seed` trên môi trường production.

### Bước 6: Cấu hình Nginx Reverse Proxy (hỗ trợ WebSocket / Socket.io)
```nginx
server {
    listen 80;
    server_name api.minhminh24x.me;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
ln -sf /etc/nginx/sites-available/tailocshop-backend /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
```

### Bước 7: Khởi động với PM2
```bash
pm2 start server/index.js --name tailocshop-backend --max-memory-restart 500M
pm2 save
pm2 startup
```

### Bước 8: Cài SSL (HTTPS)
```bash
certbot --nginx -d api.minhminh24x.me
```

---

## Kiểm tra & Rollback

1. **Health Check:**
   ```bash
   curl -fsS https://api.minhminh24x.me/api/health
   ```
2. **Xem logs:**
   ```bash
   pm2 logs tailocshop-backend --lines 100
   ```
3. **Rollback code & DB khi cần:**
   ```bash
   git checkout <PREVIOUS_COMMIT_SHA>
   npm ci --omit=dev
   npx prisma generate
   pm2 reload tailocshop-backend
   # Nếu cần khôi phục DB từ bản backup:
   # psql "$DATABASE_URL" < /var/backups/tailocshop_<TIMESTAMP>.sql
   ```
