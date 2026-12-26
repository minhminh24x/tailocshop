// File: backend/server/lib/corsConfig.js
// Shared strict CORS origin allowlist for Express and Socket.io

const DEFAULT_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  'https://tailocshop.onrender.com',
  'https://tailocshop.vercel.app',
  'https://shop.minhminh24x.me',
  'https://api.minhminh24x.me',
];

export const getAllowedOrigins = () => {
  const extraOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return Array.from(
    new Set([
      ...DEFAULT_ORIGINS,
      ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL.trim()] : []),
      ...extraOrigins,
    ])
  );
};

export const isOriginAllowed = (origin) => {
  if (!origin) return true;
  const allowed = getAllowedOrigins();
  return allowed.includes(origin);
};

export default { getAllowedOrigins, isOriginAllowed };
