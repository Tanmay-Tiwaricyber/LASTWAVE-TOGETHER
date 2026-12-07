import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import together from './api/together.mjs';

export function createApp() {
  const app = express();
  // Render terminates TLS at its proxy. Do not use this configuration behind
  // an untrusted direct connection to this Node server.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.get('/health', (_req, res) => res.status(200).json({ok:true, service:'lastwave-together', status:'prototype'}));
  // This in-process/IP limiter is supplementary and is not distributed across
  // instances or durable across restarts. Use a shared limiter before release.
  app.use('/api', rateLimit({windowMs:60_000, limit:120, standardHeaders:'draft-7', legacyHeaders:false}));
  app.use(express.json({limit:'128kb', strict:true}));
  app.post('/api/together', together);
  app.use((_req,res) => res.status(404).json({error:'Not found'}));
  app.use((err,_req,res,_next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({error:'Request too large'});
    if (err.type === 'entity.parse.failed') return res.status(400).json({error:'Invalid JSON'});
    return res.status(500).json({error:'Service unavailable'});
  });
  return app;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  createApp().listen(port, '0.0.0.0', () => console.log(`LastWave Together prototype listening on port ${port}`));
}
