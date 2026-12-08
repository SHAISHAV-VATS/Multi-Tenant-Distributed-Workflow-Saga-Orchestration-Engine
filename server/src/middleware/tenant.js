import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';

const demoKey = process.env.DEMO_API_KEY || 'dev_tenant_key_change_me';
const digest = (value) => crypto.createHash('sha256').update(value).digest();

export function tenantAuth(req, res, next) {
  const apiKey = req.header('x-api-key') || '';
  const tenantId = String(req.header('x-tenant-id') || '').trim();
  const valid = crypto.timingSafeEqual(digest(apiKey), digest(demoKey));
  if (!valid) return res.status(401).json({ message: 'Invalid API key' });
  if (!tenantId || tenantId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(tenantId)) {
    return res.status(400).json({ message: 'Provide a valid x-tenant-id (letters, numbers, _ or -)' });
  }
  req.tenantId = tenantId;
  next();
}

export const tenantLimiter = rateLimit({
  windowMs: 60_000, limit: 120,
  keyGenerator: (req) => req.tenantId || req.ip,
  standardHeaders: 'draft-7', legacyHeaders: false,
  message: { message: 'Tenant rate limit exceeded. Try again in a minute.' }
});
