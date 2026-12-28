import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { createAiRouter } from './server/aiRoutes';

const PORT = Number(process.env.PORT ?? 3000);
async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.use('/api/ai', createAiRouter());

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'المسار غير موجود.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    if (status === 413) {
      res.status(413).json({ error: 'حجم الطلب كبير جداً.' });
      return;
    }
    if (status === 400) {
      res.status(400).json({ error: 'تعذّر قراءة بيانات الطلب (صيغة JSON غير صالحة).' });
      return;
    }
    console.error('API error:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'qayyed-disable-hmr-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.endsWith('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in preview runtime */',
                )
                .replace('throw new Error("send was called before connect");', 'return;');
            }
            return null;
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      const indexHtml = resolve(distDir, 'index.html');
      if (existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Qayyed server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
