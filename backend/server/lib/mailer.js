// File: backend/server/lib/mailer.js
// Unified Nodemailer transporter & origin/config helpers
import nodemailer from 'nodemailer';

let cachedTransporter = null;

export const getEmailConfig = () => {
  const user = process.env.EMAIL_USERNAME || process.env.EMAIL_USER || '';
  const pass = process.env.EMAIL_PASSWORD || process.env.EMAIL_PASS || '';
  const service = process.env.EMAIL_SERVICE || 'gmail';
  return { user, pass, service };
};

export const getFromAddress = () => {
  const { user } = getEmailConfig();
  return user ? `"Tài Lộc Shop" <${user}>` : '"Tài Lộc Shop" <noreply@tailocshop.local>';
};

export const getMailerTransporter = () => {
  if (cachedTransporter) return cachedTransporter;

  const { user, pass } = getEmailConfig();
  if (!user || !pass) {
    console.warn('[Mailer] Missing EMAIL_USERNAME or EMAIL_PASSWORD in environment.');
  }

  cachedTransporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
  });

  return cachedTransporter;
};

export default {
  getEmailConfig,
  getFromAddress,
  getMailerTransporter,
};
