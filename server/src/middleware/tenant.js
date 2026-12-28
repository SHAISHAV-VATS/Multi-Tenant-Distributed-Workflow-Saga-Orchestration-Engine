import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { ApiKey } from '../models.js';

const demoKey = process.env.DEMO_API_KEY || ''; 
const jwtSecret = process.env.JWT_SECRET || 'development_only_change_this_secret_before_deploying_please';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

export async function tenantAuth(req, res, next) {
  const authorization = req.header('authorization') || '';
  if (authorization.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(authorization.slice(7), jwtSecret);
      if (!payload.sub || !payload.tenantId) return res.status(401).json({ message: 'Invalid authentication token' });
      req.userId = payload.sub; req.tenantId = payload.tenantId; return next();
    } catch { return res.status(401).json({ message: 'Session expired or invalid. Please log in again.' }); }
  }
  const apiKey = req.header('x-api-key') || '';
  const tenantId = String(req.header('x-tenant-id') || '').trim();
  if (!apiKey || !tenantId || tenantId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(tenantId)) return res.status(401).json({ message: 'Authentication required. Provide a valid API key.' });
  try {
    if (demoKey && crypto.timingSafeEqual(Buffer.from(hash(apiKey)), Buffer.from(hash(demoKey)))) { req.tenantId = tenantId; return next(); }
    const record = await ApiKey.findOne({ keyHash: hash(apiKey), tenantId, revokedAt: null });
    if (!record) return res.status(401).json({ message: 'Invalid or revoked API key' });
    req.tenantId = tenantId;
    ApiKey.updateOne({ _id: record._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
    return next();
  } catch (error) { return next(error); }
}

export const tenantLimiter = rateLimit({ windowMs: 60_000, limit: Number(process.env.TENANT_REQUESTS_PER_MINUTE || 120), keyGenerator: (req) => req.tenantId || req.ip, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Tenant rate limit exceeded. Try again in a minute.' } });
