import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  handleAuthConfig,
  handleAuthLogin,
  handleAuthSession,
  handleHealth,
} from './src/server/authHelpers.js';
import { handleChatRequest } from './src/server/chatHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (req, res) => {
    handleHealth(req, res);
  });

  app.get('/api/auth/config', (req, res) => {
    handleAuthConfig(req, res);
  });

  app.post('/api/auth/login', async (req, res) => {
    await handleAuthLogin(req, res);
  });

  app.get('/api/auth/session', (req, res) => {
    handleAuthSession(req, res);
  });

  app.post('/api/chat', async (req, res) => {
    await handleChatRequest(req, res);
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      })
    );

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  httpServer.on('error', (err) => {
    console.error('Server listen error:', err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
