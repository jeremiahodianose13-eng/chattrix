import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/webm': '.weba',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype] || '.bin';
    const randomId = crypto.randomBytes(12).toString('hex');
    cb(null, `${Date.now()}_${randomId}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB max
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type.'));
    }
  },
});

export interface TrendingReelItem {
  id: string;
  reelKey: string;
  source: 'youtube';
  youtubeId: string;
  title: string;
  creatorName: string;
  viewsLabel: string;
  category: 'gehgeh' | 'comedy' | 'music' | 'lifestyle';
  thumbnailUrl: string;
}

const CATEGORY_QUERIES: Record<string, string> = {
  'for-you': 'Geh Geh funny clips shorts viral Nigerian comedy',
  gehgeh: 'Geh Geh official shorts comedy advice',
  comedy: 'Nigerian comedy skit viral shorts funny',
  music: 'Afrobeats dance challenge viral shorts 2025 2026',
  lifestyle: 'trending viral shorts moments funny lifestyle',
};

// In-memory cache for fetched YouTube reels (10 min TTL)
const reelsCache = new Map<string, { timestamp: number; items: TrendingReelItem[] }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function extractVideosFromYtData(
  ytData: unknown,
  category: 'gehgeh' | 'comedy' | 'music' | 'lifestyle'
): TrendingReelItem[] {
  const results: TrendingReelItem[] = [];
  const seen = new Set<string>();

  function walk(node: unknown) {
    if (!node || typeof node !== 'object' || results.length >= 16) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const record = node as Record<string, unknown>;

    // Standard videoRenderer
    if (record.videoRenderer && typeof record.videoRenderer === 'object') {
      const vr = record.videoRenderer as Record<string, unknown>;
      const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
      if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const titleObj = vr.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
        const title =
          titleObj?.runs?.map((r) => r.text || '').join('') ||
          titleObj?.simpleText ||
          'Trending Video';
        const ownerObj = vr.ownerText as { runs?: Array<{ text?: string }> } | undefined;
        const creatorName = ownerObj?.runs?.[0]?.text || 'Trending Creator';
        const viewsObj = vr.shortViewCountText as { simpleText?: string } | undefined;
        const viewsLabel = viewsObj?.simpleText || 'Trending';

        results.push({
          id: `yt_${videoId}`,
          reelKey: `yt_${videoId}`,
          source: 'youtube',
          youtubeId: videoId,
          title: title.slice(0, 150),
          creatorName: creatorName.slice(0, 60),
          viewsLabel,
          category,
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        });
      }
    }

    // Shorts lockup model (shortsLockupViewModel)
    if (record.shortsLockupViewModel && typeof record.shortsLockupViewModel === 'object') {
      const sm = record.shortsLockupViewModel as Record<string, unknown>;
      const onTap = sm.onTap as { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } } | undefined;
      const videoId = onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || '';
      if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const overlay = sm.overlayMetadata as {
          primaryText?: { content?: string };
          secondaryText?: { content?: string };
        } | undefined;
        const title = overlay?.primaryText?.content || 'Trending Short';
        const viewsLabel = overlay?.secondaryText?.content || 'Trending';

        results.push({
          id: `yt_${videoId}`,
          reelKey: `yt_${videoId}`,
          source: 'youtube',
          youtubeId: videoId,
          title: title.slice(0, 150),
          creatorName: category === 'gehgeh' ? 'Geh Geh Clips' : 'Trending Shorts',
          viewsLabel,
          category,
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        });
      }
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === 'object') {
        walk(val);
      }
    }
  }

  walk(ytData);
  return results;
}

async function fetchYoutubeSearchReels(
  queryText: string,
  category: 'gehgeh' | 'comedy' | 'music' | 'lifestyle'
): Promise<TrendingReelItem[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(queryText)}&sp=EgIQAQ%253D%253D`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return [];
    const html = await response.text();

    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return [];

    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx === -1) return [];

    const rawJson = html.slice(jsonStart, endIdx);
    const parsed = JSON.parse(rawJson);
    return extractVideosFromYtData(parsed, category);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Serve uploaded files safely with no-sniff header
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    },
    express.static(UPLOADS_DIR)
  );

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // File upload endpoint for chat attachments, status photos/videos, and community reels
  app.post('/api/upload', (req, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'File upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file provided.' });
        return;
      }

      const mime = req.file.mimetype;
      let mediaCategory: 'image' | 'video' | 'file' = 'file';
      if (mime.startsWith('image/')) mediaCategory = 'image';
      else if (mime.startsWith('video/')) mediaCategory = 'video';

      const safeOriginalName = req.file.originalname.replace(/[^\w.\-\s()]/g, '').slice(0, 140) || 'shared-file';

      res.json({
        url: `/uploads/${req.file.filename}`,
        fileName: safeOriginalName,
        fileSize: req.file.size,
        mimeType: mime,
        mediaCategory,
      });
    });
  });

  // Live Trending & Geh Geh Reels Feed API
  app.get('/api/reels/trending', async (req, res) => {
    const rawCategory = typeof req.query.category === 'string' ? req.query.category.toLowerCase() : 'for-you';
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';

    const mappedCategory: 'gehgeh' | 'comedy' | 'music' | 'lifestyle' =
      rawCategory === 'gehgeh'
        ? 'gehgeh'
        : rawCategory === 'comedy'
          ? 'comedy'
          : rawCategory === 'music'
            ? 'music'
            : rawCategory === 'lifestyle'
              ? 'lifestyle'
              : 'gehgeh';

    const searchQuery = rawQuery
      ? `${rawQuery} shorts`
      : CATEGORY_QUERIES[rawCategory] || CATEGORY_QUERIES['for-you'];

    const cacheKey = `${rawCategory}::${searchQuery.toLowerCase()}`;
    const cached = reelsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS && cached.items.length > 0) {
      res.json({ items: cached.items, query: searchQuery, live: true });
      return;
    }

    const items = await fetchYoutubeSearchReels(searchQuery, mappedCategory);
    if (items.length > 0) {
      reelsCache.set(cacheKey, { timestamp: Date.now(), items });
      res.json({ items, query: searchQuery, live: true });
      return;
    }

    res.json({ items: [], query: searchQuery, live: false });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chattrix server running at http://localhost:${PORT}`);
  });
}

createServer();
