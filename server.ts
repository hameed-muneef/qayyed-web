import { GoogleGenAI } from '@google/genai';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 3000);
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const MAX_BASE64_LENGTH = 8 * 1024 * 1024; // ~6MB image
const BASE64_PATTERN = /^[A-Za-z0-9+/=\s]+$/;

// Lightweight per-IP sliding-window rate limiter for /api/ocr/receipt (20 requests per minute).
const OCR_RATE_WINDOW_MS = 60_000;
const OCR_RATE_LIMIT = 20;
const ocrHitsByIp = new Map<string, number[]>();

function checkOcrRateLimit(
  ip: string,
  now = Date.now(),
): { readonly allowed: boolean; readonly retryAfterSec: number } {
  const cutoff = now - OCR_RATE_WINDOW_MS;
  const recent = (ocrHitsByIp.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= OCR_RATE_LIMIT) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + OCR_RATE_WINDOW_MS - now) / 1000));
    ocrHitsByIp.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  ocrHitsByIp.set(ip, recent);
  // Periodically prune stale IP entries to keep memory bounded.
  if (ocrHitsByIp.size > 500) {
    for (const [key, timestamps] of ocrHitsByIp) {
      if (timestamps.every((ts) => ts <= cutoff)) ocrHitsByIp.delete(key);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/ocr/receipt', async (req: Request, res: Response) => {
    const clientIp = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const rate = checkOcrRateLimit(clientIp);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: 'تم تجاوز الحد المسموح لطلبات قراءة الفواتير. يرجى المحاولة بعد دقيقة.',
      });
      return;
    }

    if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'صيغة الطلب غير صالحة.' });
      return;
    }

    const body = req.body as {
      readonly imageBase64?: unknown;
      readonly mimeType?: unknown;
      readonly defaultCurrency?: unknown;
      readonly categories?: unknown;
    };

    if (typeof body.imageBase64 !== 'string') {
      res.status(400).json({ error: 'يرجى إرسال صورة فاتورة صالحة.' });
      return;
    }

    const rawBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '').trim();
    if (rawBase64.length < 32 || !BASE64_PATTERN.test(rawBase64)) {
      res.status(400).json({ error: 'يرجى إرسال صورة فاتورة صالحة.' });
      return;
    }
    if (rawBase64.length > MAX_BASE64_LENGTH) {
      res.status(413).json({ error: 'حجم الصورة كبير جداً. يرجى اختيار صورة أصغر.' });
      return;
    }
    const cleanBase64 = rawBase64.replace(/\s+/g, '');

    const mimeType =
      typeof body.mimeType === 'string' && ALLOWED_MIMES.has(body.mimeType) ? body.mimeType : 'image/jpeg';

    const defaultCurrency =
      typeof body.defaultCurrency === 'string' && /^[A-Z]{3}$/.test(body.defaultCurrency)
        ? body.defaultCurrency
        : 'YER';

    const categoriesHint = Array.isArray(body.categories)
      ? body.categories
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .slice(0, 20)
          .map((c) =>
            c
              .replace(/[\r\n]+/g, ' ')
              .trim()
              .slice(0, 40),
          )
          .filter((c) => c.length > 0)
          .join('، ')
      : '';

    const ai = getGeminiClient();
    if (ai === null) {
      res.status(503).json({ error: 'خدمة قراءة الفواتير غير مفعّلة حالياً (مفتاح الخدمة غير مضبوط).' });
      return;
    }

    try {
      const prompt = [
        'استخرج بيانات هذه الفاتورة أو الإيصال بدقة بصيغة JSON فقط.',
        `العملة الافتراضية إن لم تذكر في الفاتورة: ${defaultCurrency}.`,
        categoriesHint !== '' ? `فضّل اختيار التصنيف الأقرب من هذه القائمة إن انطبق: ${categoriesHint}.` : '',
        'اجعل الحقول: amount (رقم صافي بدون فواصل كسلسلة نصية مثل "12500" أو "45.50" أو "" إن لم يظهر)،',
        'dateIso (بصيغة YYYY-MM-DD أو "" إن لم يظهر)،',
        'currency (رمز ISO من 3 أحرف مثل YER أو SAR أو USD أو AED أو EGP)،',
        'kind ("EXPENSE" للمشتريات والفواتير أو "INCOME" لسند قبض/مبيعات)،',
        'category (تصنيف عربي قصير من كلمة أو كلمتين)،',
        'merchant (اسم المتجر أو الطرف إن وجد)،',
        'note (وصف عربي مختصر جداً لأهم بنود الفاتورة).',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction:
          'أنت محلل فواتير وإيصالات عربية وإنجليزية دقيق. استخرج الإجمالي النهائي والتاريخ والعملة والتصنيف بدقة ولا تخمّن أرقاماً غير موجودة في الصورة.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              amount: {
                type: 'string',
                description: 'Final total amount as plain numeric string, or empty.',
              },
              dateIso: { type: 'string', description: 'Date formatted as YYYY-MM-DD, or empty.' },
              currency: { type: 'string', description: '3-letter ISO currency code.' },
              kind: { type: 'string', enum: ['EXPENSE', 'INCOME'] },
              category: { type: 'string', description: 'Short Arabic category label.' },
              merchant: { type: 'string', description: 'Merchant or party name if shown.' },
              note: { type: 'string', description: 'Concise Arabic summary of the receipt.' },
            },
            required: ['amount', 'dateIso', 'currency', 'kind', 'category', 'merchant', 'note'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() ?? '';
      if (rawText === '') {
        res.status(502).json({ error: 'لم يتمكن النظام من قراءة النص من هذه الصورة.' });
        return;
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      res.json({
        ok: true,
        data: {
          amount:
            typeof parsed.amount === 'number'
              ? String(parsed.amount)
              : typeof parsed.amount === 'string'
                ? parsed.amount.replace(/[^\d.]/g, '')
                : '',
          dateIso:
            typeof parsed.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dateIso)
              ? parsed.dateIso
              : '',
          currency:
            typeof parsed.currency === 'string' && /^[A-Z]{3}$/.test(parsed.currency.toUpperCase())
              ? parsed.currency.toUpperCase()
              : defaultCurrency,
          kind: parsed.kind === 'INCOME' ? 'INCOME' : 'EXPENSE',
          category: typeof parsed.category === 'string' ? parsed.category.trim().slice(0, 40) : '',
          merchant: typeof parsed.merchant === 'string' ? parsed.merchant.trim().slice(0, 60) : '',
          note: typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 120) : '',
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'OCR failed';
      console.error('Receipt OCR error:', message);
      res.status(502).json({ error: 'تعذّر تحليل صورة الفاتورة حالياً. يمكنك إدخال البيانات يدوياً.' });
    }
  });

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
