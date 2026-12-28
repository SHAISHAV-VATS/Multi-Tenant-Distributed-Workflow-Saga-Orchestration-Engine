import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import cors from 'cors';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import api from './routes/api.js';
import authRoutes from './routes/auth.js';
import jwt from 'jsonwebtoken';
import { tenantAuth, tenantLimiter } from './middleware/tenant.js';
import { attachSocket } from './services/runner.js';
import { startChangeStreamConsumer, stopChangeStreamConsumer } from './services/change-streams.js';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', methods: ['GET', 'POST'] } });
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'saga-orchestrator' }));
app.use('/api/auth', authRoutes);
app.use('/api', tenantAuth, tenantLimiter, api);
io.use((socket, next) => {
  const token = socket.handshake.auth?.token || '';
  try {
    if (token) {
      const payload = jwt.verify(token, process.env.JWT_SECRET || 'development_only_change_this_secret_before_deploying_please');
      if (!payload.tenantId) return next(new Error('Unauthorized socket'));
      socket.data.tenantId = payload.tenantId;
      return next();
    }
    // Legacy API-key socket support for local demo clients.
    const tenantId = String(socket.handshake.auth?.tenantId || '').trim();
    const key = socket.handshake.auth?.apiKey || '';
    if (!process.env.DEMO_API_KEY || !tenantId || key !== process.env.DEMO_API_KEY) return next(new Error('Unauthorized socket'));
    socket.data.tenantId = tenantId; next();
  } catch { next(new Error('Unauthorized socket')); }
});
io.on('connection', (socket) => { socket.join(`tenant:${socket.data.tenantId}`); });
attachSocket(io);
app.use((err, _req, res, _next) => { console.error(err); res.status(err.status || 500).json({ message: err.message || 'Internal server error' }); });
const port = Number(process.env.PORT || 5000);
const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/saga_orchestrator';
mongoose.connect(mongoUri).then(() => {
  server.listen(port, () => { console.log(`API listening on http://localhost:${port}`); startChangeStreamConsumer(); });
}).catch((error) => { console.error('MongoDB connection failed:', error.message); process.exit(1); });
 
process.on('SIGINT', async () => {
  await stopChangeStreamConsumer();
  await mongoose.disconnect();
  server.close(() => process.exit(0));
});
process.on('SIGTERM', async () => {
  await stopChangeStreamConsumer();
  await mongoose.disconnect();
  server.close(() => process.exit(0));
});
