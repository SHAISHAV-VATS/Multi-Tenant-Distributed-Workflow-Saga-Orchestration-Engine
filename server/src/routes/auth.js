import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { User } from '../models.js';

const router = Router();
const secret = process.env.JWT_SECRET || 'development_only_change_this_secret_before_deploying_please';
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Too many attempts. Please try again later.' } });
const publicUser = (user) => ({ id: String(user._id), name: user.name, email: user.email, tenantId: user.tenantId, role: user.role });
const issueToken = (user) => jwt.sign({ sub: String(user._id), tenantId: user.tenantId, role: user.role }, secret, { expiresIn: '8h' });
const makeTenantId = (workspace) => `${workspace.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 35) || 'workspace'}-${Math.random().toString(36).slice(2, 8)}`;

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const workspace = String(req.body?.workspace || '').trim();
    if (name.length < 2 || name.length > 80) return res.status(400).json({ message: 'Name must be between 2 and 80 characters.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ message: 'Enter a valid email address.' });
    if (password.length < 8 || password.length > 72) return res.status(400).json({ message: 'Password must be at least 8 characters.' });
    if (workspace.length < 2 || workspace.length > 60) return res.status(400).json({ message: 'Workspace name must be between 2 and 60 characters.' });
    if (await User.exists({ email })) return res.status(409).json({ message: 'An account with this email already exists.' });
    const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12), tenantId: makeTenantId(workspace) });
    res.status(201).json({ token: issueToken(user), user: publicUser(user) });
  } catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'This email is already registered.' }); next(error); }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: 'Email or password is incorrect.' });
    res.json({ token: issueToken(user), user: publicUser(user) });
  } catch (error) { next(error); }
});

router.get('/me', async (req, res, next) => {
  try {
    const authorization = req.header('authorization') || '';
    if (!authorization.startsWith('Bearer ')) return res.status(401).json({ message: 'Authentication required.' });
    const payload = jwt.verify(authorization.slice(7), secret);
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ message: 'Account no longer exists.' });
    res.json({ user: publicUser(user) });
  } catch (error) { res.status(401).json({ message: 'Session expired. Please log in again.' }); }
});
export default router;
