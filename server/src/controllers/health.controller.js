import { dbStatus } from '../config/db.js';

export function getHealth(_req, res) {
  const database = dbStatus();
  const ok = database === 'connected';

  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    service: 'TICSTO API',
    database,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}
