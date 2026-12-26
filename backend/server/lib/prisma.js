// File: server/lib/prisma.js
import { PrismaClient } from '@prisma/client';

const isDev = process.env.NODE_ENV === 'development';
const logLevels = isDev && process.env.PRISMA_LOG_QUERIES === 'true'
  ? ['query', 'warn', 'error']
  : ['warn', 'error'];

const prisma = new PrismaClient({
  log: logLevels,
});

export default prisma;
