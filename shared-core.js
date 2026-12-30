/* ==========================================================================
   AnimeFinder Web Suite — shared-core.js
   Unified storage, IndexedDB cache, GitHub Gist auto-sync with tombstones,
   AniList GraphQL client, 3-layer live-taxonomy Find Vibe, 11-platform
   normalization, multi-source enrichment, and accessible Detail Modal.
   ========================================================================== */

(function (global) {
  'use strict';

  const STATE_KEY = 'animefinder_state_v1';
  const DB_NAME = 'AnimeFinderCacheDB';
  const DB_VERSION = 2;
  const GIST_FILENAME = 'animefinder-sync.json';
  const LEGACY_GIST_FILENAME = 'animefinder-state.json';

  const TTL_DYNAMIC = 20 * 60 * 1000;      // 20 min for live feeds
  const TTL_STABLE = 24 * 60 * 60 * 1000;  // 24 hours for taxonomy & metadata

  const WATCHLIST_STATUSES = [
    'Watching',
    'Plan to Watch',
    'Completed',
    'On Hold',
    'Dropped'
  ];

  const DUB_OPTIONS = ['', 'EN Dub', 'Staggered Dub', 'Simuldub', 'Sub Only'];
  const PRESET_CUSTOM_TAGS = ['3-Ep Test', 'Watch w/ Partner', 'Comfort Rewatch', 'Background Show', 'Peak Fiction', 'Drop Check'];

  // Centralized 11-platform registry resolving Crunchyroll/HIDIVE bias
  // licensedByValues covers exact AniList ExternalLink/licensedBy strings
  const PLATFORM_CONFIG = [
    {
      id: 'crunchyroll',
      name: 'Crunchyroll',
      licensedBy: 'Crunchyroll',
      licensedByValues: ['Crunchyroll', 'Funimation'],
      aliases: ['crunchyroll', 'funimation'],
      domains: ['crunchyroll.com', 'funimation.com'],
      color: '#f97316',
      freeWithAds: false
    },
    {
      id: 'hidive',
      name: 'HIDIVE',
      licensedBy: 'HIDIVE',
      licensedByValues: ['HIDIVE'],
      aliases: ['hidive', 'sentai'],
      domains: ['hidive.com'],
      color: '#38bdf8',
      freeWithAds: false
    },
    {
      id: 'netflix',
      name: 'Netflix',
      licensedBy: 'Netflix',
      licensedByValues: ['Netflix'],
      aliases: ['netflix'],
      domains: ['netflix.com'],
      color: '#ef4444',
      freeWithAds: false
    },
    {
      id: 'prime',
      name: 'Prime Video',
      licensedBy: 'Amazon',
      licensedByValues: ['Amazon', 'Amazon Prime Video'],
      aliases: ['amazon', 'prime video', 'amazon prime video', 'amazon video'],
      domains: ['amazon.com', 'primevideo.com'],
      color: '#60a5fa',
      freeWithAds: false
    },
    {
      id: 'hulu',
      name: 'Hulu',
      licensedBy: 'Hulu',
      licensedByValues: ['Hulu'],
      aliases: ['hulu'],
      domains: ['hulu.com'],
      color: '#34d399',
      freeWithAds: false
    },
    {
      id: 'disney',
      name: 'Disney+',
      licensedBy: 'Disney+',
      licensedByValues: ['Disney+', 'Disney Plus'],
      aliases: ['disney+', 'disney plus', 'disneyplus', 'star+'],
      domains: ['disneyplus.com'],
      color: '#818cf8',
      freeWithAds: false
    },
    {
      id: 'tubi',
      name: 'Tubi',
      licensedBy: 'Tubi TV',
      licensedByValues: ['Tubi TV', 'Tubi'],
      aliases: ['tubi', 'tubi tv'],
      domains: ['tubitv.com'],
      color: '#c084fc',
      freeWithAds: true
    },
    {
      id: 'retrocrush',
      name: 'RetroCrush',
      licensedBy: 'RetroCrush',
      licensedByValues: ['RetroCrush'],
      aliases: ['retrocrush', 'retro crush'],
      domains: ['retrocrush.tv'],
      color: '#fb7185',
      freeWithAds: true
    },
    {
      id: 'pluto',
      name: 'Pluto TV',
      licensedBy: 'Pluto TV',
      licensedByValues: ['Pluto TV'],
      aliases: ['pluto', 'pluto tv'],
      domains: ['pluto.tv'],
      color: '#fbbf24',
      freeWithAds: true
    },
    {
      id: 'youtube',
      name: 'YouTube',
      licensedBy: 'YouTube',
      licensedByValues: ['YouTube'],
      aliases: ['youtube', 'muse asia', 'ani-one', 'gundaminfo'],
      domains: ['youtube.com', 'youtu.be'],
      color: '#f87171',
      freeWithAds: true
    },
    {
      id: 'oceanveil',
      name: 'OceanVeil',
      licensedBy: 'OceanVeil',
      licensedByValues: ['OceanVeil'],
      aliases: ['oceanveil', 'ocean veil'],
      domains: ['oceanveil.net'],
      color: '#2dd4bf',
      freeWithAds: false
    }
  ];

  const PLATFORM_BY_ID = Object.fromEntries(PLATFORM_CONFIG.map(p => [p.id, p]));

  // --------------------------------------------------------------------------
  // Utilities
  // --------------------------------------------------------------------------
  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripHtml(html) {
    if (!html) return '';
    return String(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/__(.*?)__/g, '$1')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/~!([\s\S]*?)!~/g, '$1')
      .replace(/&quot;/g, '"')
      .replace(/&#039;|&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const NON_LATIN_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f]/;
  const ROMAJI_PARTICLE_RE = /\b(no|wa|ga|wo|ni|de|kara|made|desu|masu|shita|suru|naru|san|kun|chan|sama|sensei|sekai|mahou|shoujo|shounen|tensei|isekai|monogatari|gakuen|densetsu|senki|nikki|kibou|yume|koi|kami|maou|yuusha|kishi|majo|hime|ouji|seijo|akuyaku|reijou|boukensha|shoukanshi|meikyuu|danjon|koukou|chuugaku|ni wa|to iu|no tame|no naka|wo|e no|kara hajimeru|wa mou|ga suki)\b|[āīūēōĀĪŪĒŌ]/i;
  const ENGLISH_WORD_RE = /\b(the|of|in|to|and|a|an|for|with|from|my|your|our|is|are|was|were|be|that|this|not|but|by|on|at|as|into|about|after|before|world|story|life|girl|boy|love|hero|magic|demon|knight|witch|king|queen|school|club|chronicle|chronicles|legend|record|tale|tales|sword|dragon|star|moon|night|nights|summer|winter|spring|autumn|day|days|time|soul|heart|shadow|blood|dark|light|blue|red|black|white|golden|silver|flower|sky|sea|city|island|house|room|cafe|dungeon|monster|slime|villainess|saint|princess|prince|guild|academy|diary|diaries|letter|song|melody|dream|memory|memories|secret|hunter|killer|assassin|detective|doctor|sister|brother|friend|daughter|son|wife|husband|god|goddess|angel|devil|ghost|spirit|cat|dog|wolf|fox|season|part|movie|war|battle|game|reincarnated|another|level|skill|cheat|weakest|strongest|return|revenge|journey|adventure|atelier|beyond|zero|heroine|master|lord|empire|kingdom|chronicle)\b/i;

  const translatedTitleMap = new Map(); // animeId -> English translation
  const TTL_TRANSLATION = 7 * 24 * 60 * 60 * 1000;

  function isLikelyEnglishText(str) {
    const s = String(str || '').trim();
    if (s.length < 3 || NON_LATIN_RE.test(s)) return false;
    const hasEn = ENGLISH_WORD_RE.test(s);
    const hasRomaji = ROMAJI_PARTICLE_RE.test(s);
    if (hasEn && !hasRomaji) return true;
    // Allow short English-only titles with spaces if they have multiple English cues
    if (hasEn) {
      const enMatches = (s.match(new RegExp(ENGLISH_WORD_RE.source, 'gi')) || []).length;
      const romajiMatches = (s.match(new RegExp(ROMAJI_PARTICLE_RE.source, 'gi')) || []).length;
      return enMatches > romajiMatches;
    }
    return false;
  }

  function pickEnglishSynonym(anime) {
    const syns = Array.isArray(anime?.synonyms) ? anime.synonyms : [];
    const romajiLow = String(anime?.title?.romaji || '').trim().toLowerCase();
    let best = '';
    let bestScore = 0;
    for (const raw of syns) {
      const s = String(raw || '').trim();
      if (!s || s.length < 4 || NON_LATIN_RE.test(s)) continue;
      if (s.toLowerCase() === romajiLow) continue;
      if (!isLikelyEnglishText(s)) continue;
      // Prefer full multi-word English titles over short acronyms
      const words = s.split(/\s+/).length;
      const score = words * 3 + Math.min(s.length, 40) * 0.1;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  function getTitleInfo(anime) {
    if (!anime) {
      return { display: 'Untitled', subtitle: '', original: '', isTranslated: false, hasOfficialEnglish: false, needsTranslation: false };
    }
    if (typeof anime.title === 'string') {
      const id = Number(anime.id);
      const cached = id ? translatedTitleMap.get(id) : '';
      const raw = anime.title.trim() || 'Untitled';
      if (cached && cached.toLowerCase() !== raw.toLowerCase()) {
        return { display: cached, subtitle: raw, original: raw, isTranslated: true, hasOfficialEnglish: false, needsTranslation: false };
      }
      const needs = NON_LATIN_RE.test(raw) || (!isLikelyEnglishText(raw) && ROMAJI_PARTICLE_RE.test(raw));
      return { display: raw, subtitle: anime.originalTitle && anime.originalTitle !== raw ? anime.originalTitle : '', original: raw, isTranslated: false, hasOfficialEnglish: !needs, needsTranslation: needs };
    }

    const id = Number(anime.id);
    const eng = String(anime.title?.english || '').trim();
    const romaji = String(anime.title?.romaji || '').trim();
    const native = String(anime.title?.native || '').trim();
    const original = romaji || native || eng || 'Untitled';

    // Tier 1: Official English title (must actually be Latin script)
    if (eng && !NON_LATIN_RE.test(eng)) {
      const sub = romaji && romaji.toLowerCase() !== eng.toLowerCase() ? romaji : '';
      return { display: eng, subtitle: sub, original, isTranslated: false, hasOfficialEnglish: true, needsTranslation: false };
    }

    // Tier 2: Verified English synonym from AniList synonyms[]
    const enSyn = pickEnglishSynonym(anime);
    if (enSyn) {
      const sub = romaji && romaji.toLowerCase() !== enSyn.toLowerCase() ? romaji : native;
      return { display: enSyn, subtitle: sub, original, isTranslated: false, hasOfficialEnglish: true, needsTranslation: false };
    }

    // Tier 3: Cached automatic English translation
    const cached = id ? translatedTitleMap.get(id) : '';
    if (cached && cached.toLowerCase() !== original.toLowerCase()) {
      return { display: cached, subtitle: romaji || native, original, isTranslated: true, hasOfficialEnglish: false, needsTranslation: false };
    }

    // Check if the fallback title is already plain English (e.g., "FLCL", "TRIGUN", "Cowboy Bebop")
    const fallback = romaji || native || eng || 'Untitled';
    const isForeign = NON_LATIN_RE.test(fallback) || (!isLikelyEnglishText(fallback) && (Boolean(native) || ROMAJI_PARTICLE_RE.test(fallback)));
    return {
      display: fallback,
      subtitle: (romaji && native && romaji !== native && fallback === romaji) ? '' : '',
      original,
      isTranslated: false,
      hasOfficialEnglish: !isForeign,
      needsTranslation: Boolean(id && isForeign && (native || romaji))
    };
  }

  function getDisplayTitle(anime) {
    return getTitleInfo(anime).display;
  }

  async function translateTextToEnglish(text, sourceLang = 'auto') {
    const clean = String(text || '').trim();
    if (!clean) return '';
    // 1. Primary: Google Translate public client=gtx endpoint (CORS-friendly, strong CJK/JP accuracy)
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=en&dt=t&q=${encodeURIComponent(clean)}`;
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        const translated = Array.isArray(json?.[0])
          ? json[0].map(seg => (Array.isArray(seg) ? seg[0] : '')).join('').trim()
          : '';
        if (translated && !NON_LATIN_RE.test(translated)) {
          return translated.replace(/\s+/g, ' ').trim();
        }
      }
    } catch {}

    // 2. Fallback: MyMemory public translation API
    try {
      const lp = sourceLang === 'auto' ? 'ja' : sourceLang;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent(lp)}|en`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        const translated = String(json?.responseData?.translatedText || '').trim();
        if (translated && !NON_LATIN_RE.test(translated) && !/^MYMEMORY WARNING/i.test(translated)) {
          return translated.replace(/\s+/g, ' ').trim();
        }
      }
    } catch {}
    return '';
  }

  async function translateForeignTitlesBatch(animeList) {
    const list = Array.isArray(animeList) ? animeList : [];
    const seen = new Set();
    const toTranslate = [];
    let changedCount = 0;

    for (const anime of list) {
      if (!anime || typeof anime !== 'object') continue;
      const id = Number(anime.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const info = getTitleInfo(anime);
      if (!info.needsTranslation) continue;

      const cacheKey = `en_title_v1_${id}`;
      const cached = await cacheGet(cacheKey);
      if (cached && typeof cached.en === 'string') {
        if (cached.en) {
          translatedTitleMap.set(id, cached.en);
          changedCount++;
        }
        continue;
      }
      toTranslate.push(anime);
    }

    if (!toTranslate.length) return changedCount;

    const originToLang = { JP: 'ja', CN: 'zh-CN', TW: 'zh-TW', KR: 'ko' };
    const concurrency = 4;
    let cursor = 0;

    async function worker() {
      while (cursor < toTranslate.length) {
        const anime = toTranslate[cursor++];
        const id = Number(anime.id);
        const native = String(anime.title?.native || '').trim();
        const romaji = String(anime.title?.romaji || (typeof anime.title === 'string' ? anime.title : '')).trim();
        const srcText = native || romaji;
        const srcLang = native ? (originToLang[anime.countryOfOrigin] || 'auto') : (originToLang[anime.countryOfOrigin] || 'ja');
        if (!srcText) continue;

        const translated = await translateTextToEnglish(srcText, srcLang);
        if (translated && translated.toLowerCase() !== romaji.toLowerCase() && translated.toLowerCase() !== native.toLowerCase()) {
          translatedTitleMap.set(id, translated);
          await cacheSet(`en_title_v1_${id}`, { en: translated }, TTL_TRANSLATION);
          changedCount++;
        } else {
          // Cache empty result briefly so we don't keep retrying identical proper nouns
          await cacheSet(`en_title_v1_${id}`, { en: '' }, TTL_STABLE);
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, toTranslate.length) }, worker));
    return changedCount;
  }

  // Strict URL scheme sanitizer: blocks javascript:, data:, vbscript:, etc.
  function safeUrl(rawUrl, fallback = '#') {
    if (!rawUrl || typeof rawUrl !== 'string') return fallback;
    const trimmed = rawUrl.trim();
    if (!trimmed) return fallback;
    if (trimmed.startsWith('./') || trimmed.startsWith('/')) return trimmed;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch {}
    return fallback;
  }

  function getCover(anime) {
    if (!anime) return '';
    const raw = typeof anime.cover === 'string'
      ? anime.cover
      : (anime.coverImage?.large || anime.coverImage?.extraLarge || anime.coverImage?.medium || '');
    return safeUrl(raw, '');
  }

  function normalizeStatus(status) {
    if (!status) return 'Plan to Watch';
    const s = String(status).trim();
    if (s.toLowerCase() === 'paused' || s.toLowerCase() === 'on hold') return 'On Hold';
    if (s.toLowerCase() === 'current' || s.toLowerCase() === 'watching' || s.toLowerCase() === 'repeating') return 'Watching';
    if (s.toLowerCase() === 'planning' || s.toLowerCase() === 'plan to watch') return 'Plan to Watch';
    if (s.toLowerCase() === 'completed') return 'Completed';
    if (s.toLowerCase() === 'dropped') return 'Dropped';
    return WATCHLIST_STATUSES.includes(s) ? s : 'Plan to Watch';
  }

  function formatCompactNumber(n) {
    if (!n && n !== 0) return '—';
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }

  function formatRelativeCountdown(unixSec) {
    const diffSec = unixSec - Math.floor(Date.now() / 1000);
    const abs = Math.abs(diffSec);
    const hrs = Math.floor(abs / 3600);
    const mins = Math.floor((abs % 3600) / 60);
    if (diffSec <= 0) {
      if (hrs < 1) return `${Math.max(1, mins)}m ago`;
      if (hrs < 24) return `${hrs}h ago`;
      const days = Math.floor(hrs / 24);
      return `${days}d ${hrs % 24}h ago`;
    }
    if (hrs < 1) return `in ${Math.max(1, mins)}m`;
    if (hrs < 24) return `in ${hrs}h ${mins}m`;
    const days = Math.floor(hrs / 24);
    return `in ${days}d ${hrs % 24}h`;
  }

  function toast(message, type = 'info', duration = 3400) {
    let stack = document.getElementById('af-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'af-toast-stack';
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  // Modern UTF-8 safe Base64 codec (P1: TextEncoder / TextDecoder)
  function encodeBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function decodeBase64Utf8(b64) {
    const binary = atob(b64.trim());
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  // --------------------------------------------------------------------------
  // Shared IndexedDB Cache (AnimeFinderCacheDB v2: apiCache + vectors)
  // --------------------------------------------------------------------------
  let dbPromise = null;

  function openCacheDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!('indexedDB' in global)) {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains('apiCache')) {
            db.createObjectStore('apiCache', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('vectors')) {
            db.createObjectStore('vectors', { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function isEmptyCachePayload(data) {
    if (data == null) return true;
    if (Array.isArray(data) && data.length === 0) return true;
    if (typeof data === 'object' && Object.keys(data).length === 0) return true;
    return false;
  }

  async function cacheGet(key) {
    const db = await openCacheDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('apiCache', 'readonly');
        const req = tx.objectStore('apiCache').get(key);
        req.onsuccess = () => {
          const rec = req.result;
          if (!rec) return resolve(null);
          if (rec.ttl && Date.now() - rec.ts > rec.ttl) {
            return resolve(null);
          }
          resolve(rec.data);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function cacheSet(key, data, ttl = TTL_DYNAMIC) {
    if (isEmptyCachePayload(data)) return false; // Never poison cache with empty/failed responses
    const db = await openCacheDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('apiCache', 'readwrite');
        tx.objectStore('apiCache').put({ key, data, ts: Date.now(), ttl });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function vectorGet(id) {
    const db = await openCacheDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('vectors', 'readonly');
        const req = tx.objectStore('vectors').get(Number(id));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function vectorSet(id, vector, textHash) {
    if (!vector || !vector.length) return false;
    const db = await openCacheDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('vectors', 'readwrite');
        tx.objectStore('vectors').put({
          id: Number(id),
          vector: Array.from(vector),
          textHash: textHash || '',
          ts: Date.now()
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function cacheStats() {
    const db = await openCacheDB();
    if (!db) return { apiCount: 0, vectorCount: 0 };
    const countStore = (name) => new Promise((resolve) => {
      try {
        const tx = db.transaction(name, 'readonly');
        const req = tx.objectStore(name).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      } catch {
        resolve(0);
      }
    });
    const [apiCount, vectorCount] = await Promise.all([countStore('apiCache'), countStore('vectors')]);
    return { apiCount, vectorCount };
  }

  async function cacheClear(clearVectors = false) {
    const db = await openCacheDB();
    if (!db) return;
    const stores = clearVectors ? ['apiCache', 'vectors'] : ['apiCache'];
    await Promise.all(stores.map((name) => new Promise((resolve) => {
      try {
        const tx = db.transaction(name, 'readwrite');
        tx.objectStore(name).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    })));
  }

  // --------------------------------------------------------------------------
  // Shared localStorage State + Non-Destructive Save + Tombstone Conflict Merge
  // --------------------------------------------------------------------------
  const stateListeners = new Set();
  const syncStatusListeners = new Set();
  let currentSyncStatus = { state: 'local', label: 'Local Storage' };
  let gistPushTimer = null;

  function defaultState() {
    return {
      version: 2,
      updatedAt: 0,
      dirtyForGist: false,
      watchlist: {},
      tombstones: {},
      overrides: {},
      tasteFeedback: {
        dismissed: {},
        tagBoosts: {},
        genreBoosts: {},
        studioBoosts: {},
        eraBoosts: {},
        updatedAt: 0
      },
      settings: {
        tmdbKey: '',
        gistToken: '',
        gistId: '',
        gistFilename: GIST_FILENAME,
        gistAutoSync: true,
        lastGistSync: 0,
        anilistUsername: ''
      }
    };
  }

  function readRawState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function sanitizeState(raw) {
    const base = defaultState();
    const out = { ...raw };
    out.version = 2;
    out.updatedAt = Number(raw.updatedAt) || 0;
    out.dirtyForGist = Boolean(raw.dirtyForGist);
    out.watchlist = {};
    if (raw.watchlist && typeof raw.watchlist === 'object') {
      for (const [k, item] of Object.entries(raw.watchlist)) {
        if (!item || typeof item !== 'object') continue;
        const id = Number(item.id || k);
        if (!id) continue;
        const rawEpNotes = (item.episodeNotes && typeof item.episodeNotes === 'object') ? item.episodeNotes : {};
        const cleanEpNotes = {};
        for (const [epKey, en] of Object.entries(rawEpNotes)) {
          const epNum = Number(epKey);
          if (!epNum || !en || typeof en !== 'object') continue;
          const noteStr = typeof en.note === 'string' ? en.note.trim() : '';
          const ratingNum = Math.max(0, Math.min(10, Number(en.rating) || 0));
          if (!noteStr && !ratingNum) continue;
          cleanEpNotes[epNum] = { rating: ratingNum, note: noteStr, updatedAt: Number(en.updatedAt) || out.updatedAt || 0 };
        }
        const cleanCustomTags = Array.isArray(item.customTags)
          ? Array.from(new Set(item.customTags.map(t => String(t || '').trim()).filter(Boolean)))
          : [];
        out.watchlist[id] = {
          id,
          title: item.title || 'Untitled',
          cover: safeUrl(item.cover || '', ''),
          format: item.format || '',
          episodes: item.episodes ?? null,
          duration: item.duration ?? null,
          studio: typeof item.studio === 'string' ? item.studio : '',
          statusAir: typeof item.statusAir === 'string' ? item.statusAir : '',
          latestAiredEp: item.latestAiredEp != null ? Number(item.latestAiredEp) : null,
          averageScore: item.averageScore ?? null,
          popularity: item.popularity ?? null,
          seasonYear: item.seasonYear ?? null,
          source: typeof item.source === 'string' ? item.source : '',
          genres: Array.isArray(item.genres) ? item.genres : [],
          tags: Array.isArray(item.tags) ? item.tags.slice(0, 14) : [],
          staff: Array.isArray(item.staff) ? item.staff.slice(0, 8) : [],
          status: normalizeStatus(item.status),
          rating: Number(item.rating) || 0,
          progress: Math.max(0, Number(item.progress) || 0),
          notes: typeof item.notes === 'string' ? item.notes : '',
          spoilerBlurNotes: Boolean(item.spoilerBlurNotes),
          customTags: cleanCustomTags,
          episodeNotes: cleanEpNotes,
          dubOverride: item.dubOverride || '',
          dubLag: (item.dubLag === '' || item.dubLag == null) ? null : Math.max(0, Number(item.dubLag)),
          dubDay: item.dubDay !== undefined && item.dubDay !== null ? String(item.dubDay) : '',
          customPlatforms: Array.isArray(item.customPlatforms) ? item.customPlatforms : [],
          customFreeWithAds: Boolean(item.customFreeWithAds),
          updatedAt: Number(item.updatedAt) || out.updatedAt || 0
        };
      }
    }
    out.tombstones = (raw.tombstones && typeof raw.tombstones === 'object') ? { ...raw.tombstones } : {};
    out.overrides = {};
    if (raw.overrides && typeof raw.overrides === 'object') {
      for (const [k, ovr] of Object.entries(raw.overrides)) {
        if (!ovr || typeof ovr !== 'object') continue;
        const id = Number(ovr.id || k);
        if (!id) continue;
        out.overrides[id] = {
          ...ovr,
          status: ovr.status ? normalizeStatus(ovr.status) : undefined,
          rating: ovr.rating !== undefined ? (Number(ovr.rating) || 0) : undefined,
          progress: ovr.progress !== undefined ? Math.max(0, Number(ovr.progress) || 0) : undefined,
          notes: typeof ovr.notes === 'string' ? ovr.notes : undefined,
          spoilerBlurNotes: ovr.spoilerBlurNotes !== undefined ? Boolean(ovr.spoilerBlurNotes) : undefined,
          customTags: Array.isArray(ovr.customTags) ? Array.from(new Set(ovr.customTags.map(t => String(t || '').trim()).filter(Boolean))) : undefined,
          episodeNotes: (ovr.episodeNotes && typeof ovr.episodeNotes === 'object') ? ovr.episodeNotes : undefined,
          dubOverride: ovr.dubOverride || '',
          dubLag: (ovr.dubLag === '' || ovr.dubLag == null) ? null : Math.max(0, Number(ovr.dubLag)),
          dubDay: ovr.dubDay !== undefined && ovr.dubDay !== null ? String(ovr.dubDay) : '',
          customPlatforms: Array.isArray(ovr.customPlatforms) ? ovr.customPlatforms : [],
          customFreeWithAds: Boolean(ovr.customFreeWithAds),
          updatedAt: Number(ovr.updatedAt) || out.updatedAt || 0
        };
      }
    }

    const rawTf = (raw.tasteFeedback && typeof raw.tasteFeedback === 'object') ? raw.tasteFeedback : {};
    const cleanDismissed = {};
    if (rawTf.dismissed && typeof rawTf.dismissed === 'object') {
      for (const [k, d] of Object.entries(rawTf.dismissed)) {
        if (!d || typeof d !== 'object') continue;
        const id = Number(d.id || k);
        if (!id) continue;
        cleanDismissed[id] = {
          id,
          title: String(d.title || 'Untitled'),
          genres: Array.isArray(d.genres) ? d.genres : [],
          tags: Array.isArray(d.tags) ? d.tags.slice(0, 12) : [],
          studio: typeof d.studio === 'string' ? d.studio : '',
          staff: Array.isArray(d.staff) ? d.staff.slice(0, 6) : [],
          format: typeof d.format === 'string' ? d.format : '',
          source: typeof d.source === 'string' ? d.source : '',
          seasonYear: d.seasonYear ?? null,
          reason: d.reason === 'seen' ? 'seen' : 'pass',
          updatedAt: Number(d.updatedAt) || Number(rawTf.updatedAt) || out.updatedAt || 0
        };
      }
    }
    const cleanBoostMap = (obj) => {
      const m = {};
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          const n = Number(v);
          if (k && Number.isFinite(n) && n !== 0) m[k] = Math.max(-3, Math.min(3, n));
        }
      }
      return m;
    };
    out.tasteFeedback = {
      dismissed: cleanDismissed,
      tagBoosts: cleanBoostMap(rawTf.tagBoosts),
      genreBoosts: cleanBoostMap(rawTf.genreBoosts),
      studioBoosts: cleanBoostMap(rawTf.studioBoosts),
      eraBoosts: cleanBoostMap(rawTf.eraBoosts),
      updatedAt: Number(rawTf.updatedAt) || 0
    };

    // Harmonize legacy gistConfig / gist shapes if present
    const legacyGist = raw.gistConfig || raw.gist || {};
    out.settings = {
      ...base.settings,
      ...(raw.settings || {}),
      gistToken: (raw.settings?.gistToken ?? legacyGist.token ?? ''),
      gistId: (raw.settings?.gistId ?? legacyGist.gistId ?? legacyGist.id ?? ''),
      gistUser: raw.settings?.gistUser || '',
      gistUrl: safeUrl(raw.settings?.gistUrl || '', ''),
      gistFilename: GIST_FILENAME,
      gistAutoSync: raw.settings?.gistAutoSync !== undefined ? Boolean(raw.settings.gistAutoSync) : true,
      tmdbKey: raw.settings?.tmdbKey ?? raw.tmdbKey ?? '',
      lastGistSync: Number(raw.settings?.lastGistSync || 0),
      anilistUsername: raw.settings?.anilistUsername || ''
    };
    return out;
  }

  function getState() {
    return sanitizeState(readRawState());
  }

  // Non-destructive save: preserves any unknown keys already stored by extensions/tabs
  function saveState(nextState, { triggerGist = false, clearDirty = false, notify = true } = {}) {
    const existingRaw = readRawState();
    const dirtyFlag = clearDirty ? false : (triggerGist ? true : Boolean(nextState.dirtyForGist ?? existingRaw.dirtyForGist));
    const merged = {
      ...existingRaw,
      ...nextState,
      version: 2,
      updatedAt: Date.now(),
      dirtyForGist: dirtyFlag
    };
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(merged));
    } catch (e) {
      console.error('Failed saving state:', e);
      toast('Storage quota exceeded — consider exporting a JSON backup.', 'error');
    }
    const clean = sanitizeState(merged);
    if (notify) {
      stateListeners.forEach(fn => {
        try { fn(clean); } catch (err) { console.error(err); }
      });
    }
    updateNavBadges(clean);
    if (triggerGist) {
      scheduleGistAutoPush();
    }
    return clean;
  }

  function onStateChange(fn) {
    stateListeners.add(fn);
    return () => stateListeners.delete(fn);
  }

  function setSyncStatus(state, label) {
    currentSyncStatus = { state, label };
    syncStatusListeners.forEach(fn => {
      try { fn(currentSyncStatus); } catch {}
    });
    const pill = document.getElementById('af-sync-pill');
    if (pill) {
      pill.dataset.state = state;
      const textEl = pill.querySelector('.sync-label');
      if (textEl) textEl.textContent = label;
    }
  }

  function onSyncStatus(fn) {
    syncStatusListeners.add(fn);
    fn(currentSyncStatus);
    return () => syncStatusListeners.delete(fn);
  }

  // Live cross-tab storage event listener (P0)
  global.addEventListener('storage', (ev) => {
    if (ev.key === STATE_KEY) {
      const clean = getState();
      updateNavBadges(clean);
      stateListeners.forEach(fn => {
        try { fn(clean); } catch (err) { console.error(err); }
      });
    }
  });

  // Watchlist & Override Mutations
  function upsertWatchlistItem(anime, patch = {}) {
    const state = getState();
    const id = Number(anime?.id || patch.id);
    if (!id) return null;
    const prev = state.watchlist[id] || {};
    const prevOvr = state.overrides[id] || {};
    const now = Date.now();
    const detectedLatest = anime?._recentEp
      ?? (anime?.nextAiringEpisode?.episode ? Math.max(0, anime.nextAiringEpisode.episode - 1) : null)
      ?? (anime?.status === 'FINISHED' && anime?.episodes ? anime.episodes : null);
    const detectedStudio = anime?.studios?.nodes?.[0]?.name || anime?.studio || prev.studio || '';
    const nextItem = {
      id,
      title: getDisplayTitle(anime) || prev.title || 'Untitled',
      cover: getCover(anime) || prev.cover || '',
      format: anime?.format || prev.format || '',
      episodes: anime?.episodes ?? prev.episodes ?? null,
      duration: anime?.duration ?? prev.duration ?? null,
      studio: detectedStudio,
      statusAir: (typeof anime?.status === 'string' && ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED', 'CANCELLED', 'HIATUS'].includes(anime.status))
        ? anime.status
        : (anime?.statusAir || prev.statusAir || ''),
      latestAiredEp: patch.latestAiredEp !== undefined ? patch.latestAiredEp : (detectedLatest ?? prev.latestAiredEp ?? null),
      averageScore: anime?.averageScore ?? prev.averageScore ?? null,
      popularity: anime?.popularity ?? prev.popularity ?? null,
      seasonYear: anime?.seasonYear ?? prev.seasonYear ?? null,
      source: anime?.source || prev.source || '',
      genres: Array.isArray(anime?.genres) && anime.genres.length ? anime.genres : (prev.genres || []),
      tags: Array.isArray(anime?.tags) && anime.tags.length
        ? anime.tags.filter(t => t && !t.isMediaSpoiler && !t.isGeneralSpoiler && (t.rank || 0) >= 45).slice(0, 12).map(t => ({ name: t.name, rank: t.rank || 60 }))
        : (prev.tags || []),
      staff: anime?.staff?.edges?.length
        ? getKeyStaff(anime).map(s => s.name)
        : (Array.isArray(anime?.staff) ? anime.staff : (prev.staff || [])),
      status: normalizeStatus(patch.status ?? prev.status ?? 'Plan to Watch'),
      rating: patch.rating !== undefined ? Number(patch.rating) : (prev.rating || 0),
      progress: patch.progress !== undefined ? Math.max(0, Number(patch.progress)) : (prev.progress || 0),
      notes: patch.notes !== undefined ? String(patch.notes) : (prev.notes || ''),
      spoilerBlurNotes: patch.spoilerBlurNotes !== undefined ? Boolean(patch.spoilerBlurNotes) : Boolean(prev.spoilerBlurNotes ?? prevOvr.spoilerBlurNotes),
      customTags: patch.customTags !== undefined
        ? Array.from(new Set((patch.customTags || []).map(t => String(t || '').trim()).filter(Boolean)))
        : (prev.customTags ?? prevOvr.customTags ?? []),
      episodeNotes: patch.episodeNotes !== undefined ? patch.episodeNotes : (prev.episodeNotes ?? prevOvr.episodeNotes ?? {}),
      dubOverride: patch.dubOverride !== undefined ? patch.dubOverride : (prev.dubOverride ?? prevOvr.dubOverride ?? ''),
      dubLag: patch.dubLag !== undefined
        ? ((patch.dubLag === '' || patch.dubLag == null) ? null : Math.max(0, Number(patch.dubLag)))
        : (prev.dubLag ?? prevOvr.dubLag ?? null),
      dubDay: patch.dubDay !== undefined
        ? String(patch.dubDay ?? '')
        : String(prev.dubDay ?? prevOvr.dubDay ?? ''),
      customPlatforms: patch.customPlatforms !== undefined ? patch.customPlatforms : (prev.customPlatforms ?? prevOvr.customPlatforms ?? []),
      customFreeWithAds: patch.customFreeWithAds !== undefined ? Boolean(patch.customFreeWithAds) : Boolean(prev.customFreeWithAds ?? prevOvr.customFreeWithAds),
      updatedAt: now
    };

    state.watchlist[id] = nextItem;
    delete state.tombstones[id]; // Revive if previously tombstoned

    // Mirror overrides cleanly
    state.overrides[id] = {
      status: nextItem.status,
      rating: nextItem.rating,
      progress: nextItem.progress,
      notes: nextItem.notes,
      spoilerBlurNotes: nextItem.spoilerBlurNotes,
      customTags: nextItem.customTags,
      episodeNotes: nextItem.episodeNotes,
      dubOverride: nextItem.dubOverride,
      dubLag: nextItem.dubLag,
      dubDay: nextItem.dubDay,
      customPlatforms: nextItem.customPlatforms,
      customFreeWithAds: nextItem.customFreeWithAds,
      updatedAt: now
    };

    saveState(state, { triggerGist: true });
    return nextItem;
  }

  function removeWatchlistItem(animeId) {
    const state = getState();
    const id = Number(animeId);
    if (!id) return;
    delete state.watchlist[id];
    state.tombstones[id] = Date.now(); // P1 per-record deletion tombstone
    saveState(state, { triggerGist: true });
  }

  // Taste Engine feedback mutators (synced to localStorage + Private Gist)
  function recordTasteDismiss(anime, reason = 'pass') {
    const state = getState();
    const id = Number(anime?.id);
    if (!id) return;
    const now = Date.now();
    const tags = Array.isArray(anime?.tags)
      ? anime.tags.filter(t => t && !t.isMediaSpoiler && !t.isGeneralSpoiler && (t.rank || 0) >= 45).slice(0, 12).map(t => ({ name: t.name || t, rank: t.rank || 60 }))
      : [];
    const staff = anime?.staff?.edges?.length
      ? getKeyStaff(anime).map(s => s.name)
      : (Array.isArray(anime?.staff) ? anime.staff : []);
    state.tasteFeedback.dismissed[id] = {
      id,
      title: getDisplayTitle(anime),
      genres: Array.isArray(anime?.genres) ? anime.genres : [],
      tags,
      studio: anime?.studios?.nodes?.[0]?.name || anime?.studio || '',
      staff,
      format: anime?.format || '',
      source: anime?.source || '',
      seasonYear: anime?.seasonYear ?? null,
      reason: reason === 'seen' ? 'seen' : 'pass',
      updatedAt: now
    };
    state.tasteFeedback.updatedAt = now;
    saveState(state, { triggerGist: true });
  }

  function undoTasteDismiss(animeId) {
    const state = getState();
    const id = Number(animeId);
    if (!id || !state.tasteFeedback?.dismissed?.[id]) return;
    delete state.tasteFeedback.dismissed[id];
    state.tasteFeedback.updatedAt = Date.now();
    saveState(state, { triggerGist: true });
  }

  function setTasteFeatureBoost(kind, key, delta) {
    const state = getState();
    const bucketKey = kind === 'tag' ? 'tagBoosts'
      : kind === 'genre' ? 'genreBoosts'
      : kind === 'studio' ? 'studioBoosts'
      : kind === 'era' ? 'eraBoosts' : null;
    if (!bucketKey || !key) return;
    const n = Number(delta) || 0;
    if (n === 0) {
      delete state.tasteFeedback[bucketKey][key];
    } else {
      state.tasteFeedback[bucketKey][key] = Math.max(-3, Math.min(3, n));
    }
    state.tasteFeedback.updatedAt = Date.now();
    saveState(state, { triggerGist: true });
  }

  function resetTasteOverrides() {
    const state = getState();
    state.tasteFeedback.tagBoosts = {};
    state.tasteFeedback.genreBoosts = {};
    state.tasteFeedback.studioBoosts = {};
    state.tasteFeedback.eraBoosts = {};
    state.tasteFeedback.updatedAt = Date.now();
    saveState(state, { triggerGist: true });
  }

  function updateOverrides(animeId, patch = {}) {
    const state = getState();
    const id = Number(animeId);
    if (!id) return;
    const now = Date.now();
    const prev = state.overrides[id] || {};
    const prevWl = state.watchlist[id] || {};
    const next = {
      status: patch.status !== undefined ? normalizeStatus(patch.status) : (prev.status ?? prevWl.status),
      rating: patch.rating !== undefined ? (Number(patch.rating) || 0) : (prev.rating ?? prevWl.rating),
      progress: patch.progress !== undefined ? Math.max(0, Number(patch.progress) || 0) : (prev.progress ?? prevWl.progress),
      notes: patch.notes !== undefined ? String(patch.notes) : (prev.notes ?? prevWl.notes),
      spoilerBlurNotes: patch.spoilerBlurNotes !== undefined ? Boolean(patch.spoilerBlurNotes) : Boolean(prev.spoilerBlurNotes ?? prevWl.spoilerBlurNotes),
      customTags: patch.customTags !== undefined
        ? Array.from(new Set((patch.customTags || []).map(t => String(t || '').trim()).filter(Boolean)))
        : (prev.customTags ?? prevWl.customTags ?? []),
      episodeNotes: patch.episodeNotes !== undefined ? patch.episodeNotes : (prev.episodeNotes ?? prevWl.episodeNotes ?? {}),
      dubOverride: patch.dubOverride !== undefined ? patch.dubOverride : (prev.dubOverride || ''),
      dubLag: patch.dubLag !== undefined
        ? ((patch.dubLag === '' || patch.dubLag == null) ? null : Math.max(0, Number(patch.dubLag)))
        : (prev.dubLag ?? null),
      dubDay: patch.dubDay !== undefined ? String(patch.dubDay ?? '') : String(prev.dubDay ?? ''),
      customPlatforms: patch.customPlatforms !== undefined ? patch.customPlatforms : (prev.customPlatforms || []),
      customFreeWithAds: patch.customFreeWithAds !== undefined ? Boolean(patch.customFreeWithAds) : Boolean(prev.customFreeWithAds),
      updatedAt: now
    };
    state.overrides[id] = next;
    if (state.watchlist[id]) {
      state.watchlist[id] = {
        ...state.watchlist[id],
        status: next.status ?? state.watchlist[id].status,
        rating: next.rating ?? state.watchlist[id].rating,
        progress: next.progress ?? state.watchlist[id].progress,
        notes: next.notes ?? state.watchlist[id].notes,
        spoilerBlurNotes: next.spoilerBlurNotes,
        customTags: next.customTags,
        episodeNotes: next.episodeNotes,
        dubOverride: next.dubOverride,
        dubLag: next.dubLag,
        dubDay: next.dubDay,
        customPlatforms: next.customPlatforms,
        customFreeWithAds: next.customFreeWithAds,
        updatedAt: now
      };
    }
    saveState(state, { triggerGist: true });
  }

  function updateSettings(patch) {
    const state = getState();
    state.settings = {
      ...state.settings,
      ...patch,
      gistFilename: GIST_FILENAME
    };
    saveState(state, { triggerGist: false });
    if (state.settings.gistToken && state.settings.gistId) {
      setSyncStatus('synced', 'Gist Ready');
    } else {
      setSyncStatus('local', 'Local Storage');
    }
    return state.settings;
  }

  // Conflict-Safe Merge (timestamped items + deletion tombstones)
  function mergeRemotePayload(remoteRaw) {
    const local = getState();
    const remote = sanitizeState(remoteRaw || {});
    const mergedWatchlist = {};
    const mergedTombstones = { ...local.tombstones };

    // Merge tombstones keeping latest deletion timestamp
    for (const [id, ts] of Object.entries(remote.tombstones || {})) {
      const nTs = Number(ts) || 0;
      if (!mergedTombstones[id] || nTs > mergedTombstones[id]) {
        mergedTombstones[id] = nTs;
      }
    }

    const allIds = new Set([
      ...Object.keys(local.watchlist),
      ...Object.keys(remote.watchlist)
    ]);

    for (const id of allIds) {
      const l = local.watchlist[id];
      const r = remote.watchlist[id];
      const tombTs = Number(mergedTombstones[id] || 0);

      let winner = null;
      if (l && r) {
        winner = (Number(r.updatedAt) || 0) > (Number(l.updatedAt) || 0) ? r : l;
      } else {
        winner = l || r;
      }
      const winTs = Number(winner?.updatedAt || 0);
      if (winner && winTs >= tombTs) {
        mergedWatchlist[id] = { ...winner, status: normalizeStatus(winner.status) };
        if (winTs > tombTs) delete mergedTombstones[id];
      }
    }

    // Merge overrides
    const mergedOverrides = { ...local.overrides };
    for (const [id, rOvr] of Object.entries(remote.overrides || {})) {
      const lOvr = mergedOverrides[id];
      if (!lOvr || (Number(rOvr.updatedAt) || 0) > (Number(lOvr.updatedAt) || 0)) {
        mergedOverrides[id] = rOvr;
      }
    }

    // Merge tasteFeedback (dismissed items + manual boosts)
    const lTf = local.tasteFeedback || { dismissed: {}, tagBoosts: {}, genreBoosts: {}, studioBoosts: {}, eraBoosts: {}, updatedAt: 0 };
    const rTf = remote.tasteFeedback || { dismissed: {}, tagBoosts: {}, genreBoosts: {}, studioBoosts: {}, eraBoosts: {}, updatedAt: 0 };
    const mergedDismissed = { ...lTf.dismissed };
    for (const [id, rDis] of Object.entries(rTf.dismissed || {})) {
      const lDis = mergedDismissed[id];
      if (!lDis || (Number(rDis.updatedAt) || 0) > (Number(lDis.updatedAt) || 0)) {
        mergedDismissed[id] = rDis;
      }
    }
    const useRemoteBoosts = (Number(rTf.updatedAt) || 0) > (Number(lTf.updatedAt) || 0);
    local.tasteFeedback = {
      dismissed: mergedDismissed,
      tagBoosts: useRemoteBoosts ? { ...rTf.tagBoosts } : { ...lTf.tagBoosts },
      genreBoosts: useRemoteBoosts ? { ...rTf.genreBoosts } : { ...lTf.genreBoosts },
      studioBoosts: useRemoteBoosts ? { ...rTf.studioBoosts } : { ...lTf.studioBoosts },
      eraBoosts: useRemoteBoosts ? { ...rTf.eraBoosts } : { ...lTf.eraBoosts },
      updatedAt: Math.max(Number(lTf.updatedAt) || 0, Number(rTf.updatedAt) || 0)
    };

    local.watchlist = mergedWatchlist;
    local.tombstones = mergedTombstones;
    local.overrides = mergedOverrides;
    return local;
  }

  // --------------------------------------------------------------------------
  // Unified GitHub Gist Auto-Sync (Boot Auto-Pull + 1.5s Debounced Auto-Push)
  // --------------------------------------------------------------------------
  function buildPortableSyncPayload(state, includeSecrets = false) {
    const payload = {
      version: 2,
      updatedAt: state.updatedAt || Date.now(),
      watchlist: state.watchlist,
      tombstones: state.tombstones,
      overrides: state.overrides,
      tasteFeedback: state.tasteFeedback
    };
    if (includeSecrets) {
      payload.settings = state.settings;
    }
    return payload;
  }

  async function gistPull({ silent = false } = {}) {
    const state = getState();
    const { gistToken, gistId } = state.settings;
    if (!gistToken || !gistId) {
      if (!silent) toast('Configure GitHub PAT & Gist ID first.', 'warn');
      return null;
    }
    const hadUnpushedLocalEdits = Boolean(state.dirtyForGist);
    setSyncStatus('syncing', 'Syncing...');
    try {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
        headers: {
          Authorization: `Bearer ${gistToken}`,
          Accept: 'application/vnd.github+json'
        }
      });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      const gist = await res.json();
      const fileObj = gist.files?.[GIST_FILENAME] || gist.files?.[LEGACY_GIST_FILENAME];
      if (!fileObj || !fileObj.content) {
        setSyncStatus('synced', 'Gist Synced');
        if (hadUnpushedLocalEdits) {
          await gistPush({ silent: true });
        }
        return state;
      }
      const remoteData = JSON.parse(fileObj.content);
      const remoteTs = Number(remoteData?.updatedAt) || 0;
      const localTs = Number(state.updatedAt) || 0;
      const merged = mergeRemotePayload(remoteData);
      merged.settings.lastGistSync = Date.now();
      saveState(merged, { triggerGist: false, clearDirty: !hadUnpushedLocalEdits });
      setSyncStatus('synced', 'Gist Synced');
      if (hadUnpushedLocalEdits || localTs > remoteTs) {
        await gistPush({ silent: true });
      }
      if (!silent) toast(`Pulled ${Object.keys(merged.watchlist).length} watchlist titles from Gist.`, 'success');
      return merged;
    } catch (err) {
      console.error('Gist pull error:', err);
      setSyncStatus('error', 'Sync Error');
      if (!silent) toast(`Gist pull failed: ${err.message}`, 'error');
      return null;
    }
  }

  async function gistPush({ silent = false } = {}) {
    const state = getState();
    const { gistToken, gistId } = state.settings;
    if (!gistToken || !gistId) {
      if (!silent) toast('Configure GitHub PAT & Gist ID first.', 'warn');
      return false;
    }
    setSyncStatus('syncing', 'Pushing...');
    try {
      const body = {
        description: 'AnimeFinder Web Suite — Synced Watchlist & Overrides',
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(buildPortableSyncPayload(state, false), null, 2)
          }
        }
      };
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${gistToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      state.settings.lastGistSync = Date.now();
      saveState(state, { triggerGist: false, clearDirty: true, notify: false });
      setSyncStatus('synced', 'Gist Synced');
      if (!silent) toast('Pushed Watchlist & overrides to Private Gist.', 'success');
      return true;
    } catch (err) {
      console.error('Gist push error:', err);
      setSyncStatus('error', 'Sync Error');
      if (!silent) toast(`Gist push failed: ${err.message}`, 'error');
      return false;
    }
  }

  async function gistCreateNew(token) {
    if (!token) {
      toast('Enter a GitHub Personal Access Token (gist scope) first.', 'warn');
      return null;
    }
    setSyncStatus('syncing', 'Creating Gist...');
    try {
      const state = getState();
      const res = await fetch('https://api.github.com/gists', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          description: 'AnimeFinder Web Suite — Synced Watchlist & Overrides',
          public: false,
          files: {
            [GIST_FILENAME]: {
              content: JSON.stringify(buildPortableSyncPayload(state, false), null, 2)
            }
          }
        })
      });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      const created = await res.json();
      updateSettings({
        gistToken: token,
        gistId: created.id,
        gistUrl: created.html_url || `https://gist.github.com/${created.id}`,
        gistUser: created.owner?.login || state.settings.gistUser || '',
        gistAutoSync: true,
        lastGistSync: Date.now()
      });
      setSyncStatus('synced', 'Gist Synced');
      toast(`Created private Gist (${created.id.slice(0, 8)}...)!`, 'success');
      return created.id;
    } catch (err) {
      setSyncStatus('error', 'Sync Error');
      toast(`Could not create Gist: ${err.message}`, 'error');
      return null;
    }
  }

  // Permanent Remote Storage Wizard: Verify PAT, detect GitHub username,
  // auto-discover an existing animefinder-sync.json Gist, or create one automatically.
  async function gistConnectAndSetup(token, { autoCreate = true } = {}) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) throw new Error('Paste a GitHub Personal Access Token (gist scope) first.');
    setSyncStatus('syncing', 'Verifying GitHub...');

    const headers = {
      Authorization: `Bearer ${cleanToken}`,
      Accept: 'application/vnd.github+json'
    };

    const userRes = await fetch('https://api.github.com/user', { headers });
    if (!userRes.ok) {
      setSyncStatus('error', 'Auth Failed');
      throw new Error(userRes.status === 401 ? 'Invalid or expired GitHub token.' : `GitHub auth error (${userRes.status})`);
    }
    const user = await userRes.json();
    const login = user.login || '';

    // Check existing private/public gists for animefinder-sync.json or legacy animefinder-state.json
    const gistsRes = await fetch('https://api.github.com/gists?per_page=100', { headers });
    let existing = null;
    if (gistsRes.ok) {
      const list = await gistsRes.json();
      if (Array.isArray(list)) {
        existing = list.find(g => g.files?.[GIST_FILENAME] || g.files?.[LEGACY_GIST_FILENAME]);
      }
    }

    if (existing) {
      updateSettings({
        gistToken: cleanToken,
        gistId: existing.id,
        gistUser: login,
        gistUrl: existing.html_url || `https://gist.github.com/${login}/${existing.id}`,
        gistAutoSync: true
      });
      const merged = await gistPull({ silent: true });
      // Also push back if local had newer entries not yet in Gist
      await gistPush({ silent: true });
      return { mode: 'connected_existing', login, gistId: existing.id, htmlUrl: existing.html_url, count: Object.keys(merged?.watchlist || getState().watchlist).length };
    }

    if (!autoCreate) {
      updateSettings({ gistToken: cleanToken, gistUser: login });
      return { mode: 'verified_only', login, gistId: '', htmlUrl: '' };
    }

    const createdId = await gistCreateNew(cleanToken);
    if (!createdId) throw new Error('Token verified, but creating the private Gist failed. Confirm the "gist" scope is checked.');
    updateSettings({ gistUser: login });
    const st = getState();
    return {
      mode: 'created_new',
      login,
      gistId: createdId,
      htmlUrl: st.settings.gistUrl || `https://gist.github.com/${login}/${createdId}`,
      count: Object.keys(st.watchlist || {}).length
    };
  }

  function gistDisconnect() {
    updateSettings({ gistToken: '', gistId: '', gistUser: '', gistUrl: '', lastGistSync: 0 });
    setSyncStatus('local', 'Local Storage');
  }

  function scheduleGistAutoPush() {
    const { gistToken, gistId, gistAutoSync } = getState().settings;
    if (!gistToken || !gistId || !gistAutoSync) return;
    if (gistPushTimer) clearTimeout(gistPushTimer);
    setSyncStatus('syncing', 'Queued...');
    gistPushTimer = setTimeout(() => {
      gistPushTimer = null;
      gistPush({ silent: true });
    }, 600); // Fast 600ms debounced auto-push + dirtyForGist boot recovery
  }

  // Sync Codes & #sync= URL Hash (never exposes PAT or TMDB key)
  function generateSyncCode() {
    const payload = buildPortableSyncPayload(getState(), false);
    return encodeBase64Utf8(JSON.stringify(payload));
  }

  function applySyncCode(code) {
    const decoded = decodeBase64Utf8(code);
    const parsed = JSON.parse(decoded);
    const merged = mergeRemotePayload(parsed);
    saveState(merged, { triggerGist: true });
    return merged;
  }

  function checkHashSyncOnBoot() {
    const hash = global.location.hash || '';
    if (!hash.startsWith('#sync=')) return;
    try {
      const encoded = decodeURIComponent(hash.slice(6));
      if (!encoded) return;
      const merged = applySyncCode(encoded);
      history.replaceState(null, '', global.location.pathname + global.location.search);
      toast(`Merged ${Object.keys(merged.watchlist).length} watchlist entries from #sync link!`, 'success');
    } catch (err) {
      console.error('Invalid #sync hash:', err);
      toast('Could not decode #sync link.', 'error');
    }
  }

  // --------------------------------------------------------------------------
  // 11-Platform Streaming Detection & Dub Classifier
  // --------------------------------------------------------------------------
  function detectPlatforms(anime, extraStreaming = []) {
    const found = new Set();
    const state = getState();
    const id = Number(anime?.id);
    const ovr = (id && (state.overrides[id] || state.watchlist[id])) || null;

    // 1. User overrides
    if (ovr?.customPlatforms?.length) {
      ovr.customPlatforms.forEach(pid => {
        if (PLATFORM_BY_ID[pid]) found.add(pid);
      });
    }

    // 2. AniList externalLinks (inspect ALL links regardless of type enum)
    const links = Array.isArray(anime?.externalLinks) ? anime.externalLinks : [];
    for (const link of links) {
      const site = String(link.site || '').toLowerCase();
      const url = String(link.url || '').toLowerCase();
      for (const p of PLATFORM_CONFIG) {
        if (
          p.aliases.some(a => site.includes(a)) ||
          p.domains.some(d => url.includes(d))
        ) {
          found.add(p.id);
        }
      }
    }

    // 3. Server-side catalog tag if attached by Releases filter
    if (Array.isArray(anime?._matchedPlatforms)) {
      anime._matchedPlatforms.forEach(pid => {
        if (PLATFORM_BY_ID[pid]) found.add(pid);
      });
    }

    // 4. Extra streaming sources (Jikan /streaming, TMDB US Watch Providers)
    for (const name of extraStreaming) {
      const lower = String(name || '').toLowerCase();
      for (const p of PLATFORM_CONFIG) {
        if (p.aliases.some(a => lower.includes(a))) {
          found.add(p.id);
        }
      }
    }

    return Array.from(found).map(pid => PLATFORM_BY_ID[pid]).filter(Boolean);
  }

  function getStreamingLinks(anime, jikanStreaming = []) {
    const out = [];
    const seen = new Set();
    const addLink = (name, url, color) => {
      if (!url || !/^https?:\/\//i.test(url)) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ name, url, color: color || '#38bdf8' });
    };

    for (const link of (anime?.externalLinks || [])) {
      const site = String(link.site || '');
      const lowSite = site.toLowerCase();
      const lowUrl = String(link.url || '').toLowerCase();
      const matched = PLATFORM_CONFIG.find(p =>
        p.aliases.some(a => lowSite.includes(a)) || p.domains.some(d => lowUrl.includes(d))
      );
      if (matched) addLink(matched.name, link.url, matched.color);
    }

    for (const s of (jikanStreaming || [])) {
      const low = String(s.name || '').toLowerCase();
      const matched = PLATFORM_CONFIG.find(p => p.aliases.some(a => low.includes(a)));
      addLink(matched ? matched.name : s.name, s.url, matched?.color);
    }
    return out;
  }

  function isFreeWithAds(anime, platforms) {
    const state = getState();
    const id = Number(anime?.id);
    const ovr = id && (state.overrides[id] || state.watchlist[id]);
    if (ovr?.customFreeWithAds) return true;
    const list = platforms || detectPlatforms(anime);
    return list.some(p => p.freeWithAds);
  }

  // Verified Multi-Language Dub cache (in-memory + 24h IndexedDB).
  // CRITICAL AniList GraphQL quirk: CharacterEdge.voiceActors returns null unless `node { id }` is also selected inside `edges`!
  const verifiedDubMap = new Map();       // animeId -> boolean (EN dub confirmed)
  const verifiedDubLangsMap = new Map();  // animeId -> string[] (e.g. ['EN', 'ES', 'PT', 'FR'])

  const LANG_TO_CODE = {
    english: 'EN',
    spanish: 'ES',
    portuguese: 'PT',
    french: 'FR',
    german: 'DE',
    italian: 'IT',
    korean: 'KO',
    chinese: 'ZH',
    hebrew: 'HE',
    hungarian: 'HU',
    arabic: 'AR',
    russian: 'RU',
    thai: 'TH',
    hindi: 'HI'
  };

  function extractDubLanguages(anime) {
    const edges = anime?.characters?.edges;
    if (!Array.isArray(edges)) return null;
    if (edges.length > 0 && edges.every(e => e?.voiceActors === null)) return null;
    const langs = new Set();
    for (const e of edges) {
      for (const va of (e?.voiceActors || [])) {
        const raw = String(va?.languageV2 || '').trim().toLowerCase();
        if (!raw || raw === 'japanese') continue;
        const code = LANG_TO_CODE[raw] || raw.slice(0, 2).toUpperCase();
        langs.add(code);
      }
    }
    // Keep EN first if present
    return Array.from(langs).sort((a, b) => (a === 'EN' ? -1 : b === 'EN' ? 1 : a.localeCompare(b)));
  }

  function extractHasEnDub(anime) {
    const langs = extractDubLanguages(anime);
    if (langs === null) return null;
    return langs.includes('EN');
  }

  function getDubLanguages(anime) {
    const id = Number(anime?.id);
    if (id && verifiedDubLangsMap.has(id)) return verifiedDubLangsMap.get(id);
    const inline = extractDubLanguages(anime);
    if (inline !== null) {
      if (id) {
        verifiedDubLangsMap.set(id, inline);
        verifiedDubMap.set(id, inline.includes('EN'));
      }
      return inline;
    }
    return [];
  }

  async function verifyDubStatusBatch(animeList) {
    const list = Array.isArray(animeList) ? animeList : [];
    const toFetch = [];

    for (const item of list) {
      const id = Number(item?.id || item);
      if (!id) continue;
      if (typeof item === 'object') {
        const inlineLangs = extractDubLanguages(item);
        if (inlineLangs !== null) {
          verifiedDubLangsMap.set(id, inlineLangs);
          verifiedDubMap.set(id, inlineLangs.includes('EN'));
          continue;
        }
      }
      if (verifiedDubLangsMap.has(id)) continue;
      const cached = await cacheGet(`dub_langs_v4_${id}`);
      if (cached && Array.isArray(cached.langs)) {
        verifiedDubLangsMap.set(id, cached.langs);
        verifiedDubMap.set(id, cached.langs.includes('EN'));
      } else if (!toFetch.includes(id)) {
        toFetch.push(id);
      }
    }
    if (!toFetch.length) return verifiedDubMap;

    const query = `
      query ($ids: [Int]) {
        Page(page: 1, perPage: 50) {
          media(id_in: $ids, type: ANIME) {
            id
            characters(perPage: 5, role: MAIN) {
              edges {
                node { id }
                voiceActors { id languageV2 }
              }
            }
          }
        }
      }
    `;
    for (let start = 0; start < toFetch.length; start += 50) {
      const slice = toFetch.slice(start, start + 50);
      try {
        const data = await anilistQuery(query, { ids: slice });
        for (const m of (data?.Page?.media || [])) {
          if (!m || !m.id) continue;
          const langs = extractDubLanguages(m);
          if (langs !== null) {
            verifiedDubLangsMap.set(m.id, langs);
            verifiedDubMap.set(m.id, langs.includes('EN'));
            await cacheSet(`dub_langs_v4_${m.id}`, { langs }, TTL_STABLE);
          }
        }
      } catch (err) {
        console.warn('Batch dub language verification warning:', err.message);
      }
    }
    return verifiedDubMap;
  }

  // Factual dub classifier: honors user override & dubLag first, then verified EN VA check.
  // Never assumes same-day "Simuldub" on releasing shows unless dubLag === 0 or dubOverride === 'Simuldub'.
  function classifyDub(anime) {
    const state = getState();
    const id = Number(anime?.id);
    const ovr = id && (state.overrides[id] || state.watchlist[id]);
    if (ovr && ovr.dubLag === 0 && ovr.dubOverride !== 'Sub Only') return 'Simuldub';
    if (ovr?.dubOverride) return ovr.dubOverride === 'Dubbed' ? 'EN Dub' : ovr.dubOverride;
    if (ovr && typeof ovr.dubLag === 'number' && ovr.dubLag > 0) return 'Staggered Dub';

    const langs = getDubLanguages(anime);
    const hasEnVa = langs.includes('EN') || (id && verifiedDubMap.get(id) === true);
    if (hasEnVa) {
      return anime?.status === 'RELEASING' ? 'EN Dub (Ongoing)' : 'EN Dub';
    }
    return 'Sub / No EN VA';
  }

  // Computes Dual-Track release metadata (JP Sub vs Delayed/Simul EN Dub + extra dub languages)
  function getDubTrackInfo(anime, currentSubEp = null) {
    const state = getState();
    const id = Number(anime?.id);
    const ovr = (id && (state.overrides[id] || state.watchlist[id])) || {};
    const dub = classifyDub(anime);
    const langs = getDubLanguages(anime);
    const otherLangs = langs.filter(l => l !== 'EN');
    const isSubOnly = dub === 'Sub / No EN VA' || dub === 'Sub Only';
    const isSimuldub = dub === 'Simuldub' || ovr.dubLag === 0;
    const dubLag = (typeof ovr.dubLag === 'number' && !Number.isNaN(ovr.dubLag)) ? ovr.dubLag : null;
    const dubDay = ovr.dubDay !== undefined && ovr.dubDay !== '' ? Number(ovr.dubDay) : null; // 0=Mon..6=Sun

    let dubEp = null;
    if (!isSubOnly && typeof currentSubEp === 'number' && currentSubEp > 0) {
      if (isSimuldub) dubEp = currentSubEp;
      else if (dubLag !== null && currentSubEp - dubLag >= 1) dubEp = currentSubEp - dubLag;
    }

    return {
      dub,
      hasEnDub: !isSubOnly,
      isSimuldub,
      dubLag,
      dubDay,
      dubEp,
      langs,
      otherLangs
    };
  }

  // --------------------------------------------------------------------------
  // AniList GraphQL Client
  // --------------------------------------------------------------------------
  const MEDIA_CARD_FIELDS = `
    id
    idMal
    countryOfOrigin
    source
    title { romaji english native }
    synonyms
    coverImage { large medium color }
    bannerImage
    format
    status
    episodes
    duration
    season
    seasonYear
    startDate { year month day }
    averageScore
    meanScore
    popularity
    favourites
    genres
    isAdult
    description(asHtml: false)
    trailer { id site thumbnail }
    studios(isMain: true) { nodes { id name } }
    tags { name rank isMediaSpoiler isGeneralSpoiler }
    externalLinks { site url type }
    nextAiringEpisode { airingAt timeUntilAiring episode }
    relations {
      edges {
        relationType
        node { id }
      }
    }
    characters(perPage: 4, role: MAIN) {
      edges {
        node { id }
        voiceActors { id languageV2 }
      }
    }
    staff(perPage: 25, sort: RELEVANCE) {
      edges {
        role
        node { id name { full } }
      }
    }
  `;

  function formatSourceLabel(source) {
    const map = {
      ORIGINAL: 'Original',
      MANGA: 'Manga',
      LIGHT_NOVEL: 'Light Novel',
      VISUAL_NOVEL: 'Visual Novel',
      VIDEO_GAME: 'Video Game',
      NOVEL: 'Novel',
      WEB_NOVEL: 'Web Novel',
      DOUJINSHI: 'Doujinshi',
      COMIC: 'Comic',
      GAME: 'Game',
      MULTIMEDIA_PROJECT: 'Multimedia',
      PICTURE_BOOK: 'Picture Book',
      OTHER: 'Other'
    };
    return map[source] || '';
  }

  function getTopSubgenreTags(anime, max = 3) {
    return (anime?.tags || [])
      .filter(t => t && !t.isMediaSpoiler && !t.isGeneralSpoiler && (t.rank || 0) >= 55)
      .sort((a, b) => (b.rank || 0) - (a.rank || 0))
      .slice(0, max)
      .map(t => t.name);
  }

  function getKeyStaff(anime) {
    const edges = anime?.staff?.edges || [];
    const buckets = [
      { key: 'Director', re: /^(chief )?director$/i },
      { key: 'Series Comp', re: /series composition/i },
      { key: 'Char Design', re: /character design/i },
      { key: 'Music', re: /^(music|original music|music composition)$/i }
    ];
    const out = [];
    const seen = new Set();
    for (const b of buckets) {
      for (const e of edges) {
        const name = e?.node?.name?.full;
        if (!name || seen.has(b.key + ':' + name)) continue;
        if (b.re.test(String(e.role || ''))) {
          seen.add(b.key + ':' + name);
          out.push({ role: b.key, name });
          break;
        }
      }
    }
    return out;
  }

  function isSequelOrRecap(anime) {
    const edges = anime?.relations?.edges || [];
    if (edges.some(e => e?.relationType === 'PREQUEL' || e?.relationType === 'SUMMARY' || e?.relationType === 'PARENT')) {
      return true;
    }
    // Safety fallback for newly announced sequels not yet linked on AniList
    const titles = [anime?.title?.english, anime?.title?.romaji, typeof anime?.title === 'string' ? anime.title : ''].filter(Boolean).join(' ');
    return /\b(Season\s*[2-9]|S[2-9]\b|[2-9](?:nd|rd|th)\s+Season|Part\s*[2-9]|Cour\s*[2-9]|Final\s+Season)\b/i.test(titles);
  }

  // Denotes brand-new Series Premieres vs Returning Season Premieres
  function getPremiereInfo(anime, episodeNum = null) {
    if (!anime) return { type: 'none', label: '', shortLabel: '', badgeClass: '', isSeriesPremiere: false, isAnyPremiere: false };
    const isSeq = isSequelOrRecap(anime);
    const isEpisodic = !anime.format || ['TV', 'ONA', 'TV_SHORT'].includes(anime.format);
    const ep = episodeNum ?? (anime._recentEp || (anime.nextAiringEpisode?.episode === 1 ? 1 : null));
    const isEp1 = Number(ep) === 1;

    if (isEp1 && isEpisodic) {
      if (!isSeq) {
        return {
          type: 'series_premiere',
          label: '★ Series Premiere',
          shortLabel: '★ Series Premiere',
          badgeClass: 'badge-premiere',
          isSeriesPremiere: true,
          isAnyPremiere: true
        };
      }
      return {
        type: 'season_premiere',
        label: '🎬 Season Premiere',
        shortLabel: '🎬 Season Premiere',
        badgeClass: 'badge-purple',
        isSeriesPremiere: false,
        isAnyPremiere: true
      };
    }

    if (anime.status === 'NOT_YET_RELEASED' && isEpisodic) {
      if (!isSeq) {
        return {
          type: 'new_series',
          label: '★ Series Premiere',
          shortLabel: '★ New Series',
          badgeClass: 'badge-premiere',
          isSeriesPremiere: true,
          isAnyPremiere: true
        };
      }
      return {
        type: 'sequel_upcoming',
        label: '↩ Returning Season',
        shortLabel: '↩ Sequel',
        badgeClass: 'badge-muted',
        isSeriesPremiere: false,
        isAnyPremiere: false
      };
    }

    return { type: 'none', label: '', shortLabel: '', badgeClass: '', isSeriesPremiere: false, isAnyPremiere: false };
  }

  // Classifies upcoming anime by distance from release:
  // next_week (<=7d), next_month (8-30d), next_quarter (31-95d), this_year (96-365d), tbd_later (>365d or TBA)
  const UPCOMING_BUCKETS = [
    { id: 'next_week', icon: '⚡', label: 'Next Week', desc: 'Premieres within 7 days' },
    { id: 'next_month', icon: '📅', label: 'Next Month', desc: '8 – 30 days away' },
    { id: 'next_quarter', icon: '🗓️', label: 'Next Quarter', desc: '1 – 3 months away' },
    { id: 'this_year', icon: '📆', label: 'This Year', desc: '3 – 12 months away' },
    { id: 'tbd_later', icon: '🔭', label: 'TBD / Later', desc: 'More than a year away or unscheduled' }
  ];

  function classifyUpcomingHorizon(anime, now = new Date()) {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const DAY_MS = 86400000;
    const sd = anime?.startDate || {};
    const seasonMonthMap = { WINTER: 1, SPRING: 4, SUMMER: 7, FALL: 10 };
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    let targetMs = null;
    let precision = 'none';
    let dateLabel = 'TBA';

    if (anime?.nextAiringEpisode?.airingAt && anime.nextAiringEpisode.episode === 1) {
      targetMs = anime.nextAiringEpisode.airingAt * 1000;
      precision = 'exact';
      const d = new Date(targetMs);
      dateLabel = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
    } else if (sd.year && sd.month && sd.day) {
      targetMs = new Date(sd.year, sd.month - 1, sd.day).getTime();
      precision = 'day';
      const d = new Date(targetMs);
      dateLabel = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: sd.year !== now.getFullYear() ? 'numeric' : undefined });
    } else if (sd.year && sd.month) {
      // Mid-month estimate for bucketing, start-of-month if current month
      const isCurrentOrNextMonth = (sd.year === now.getFullYear() && sd.month <= now.getMonth() + 2) || (now.getMonth() === 11 && sd.year === now.getFullYear() + 1 && sd.month === 1);
      targetMs = new Date(sd.year, sd.month - 1, isCurrentOrNextMonth ? 15 : 15).getTime();
      precision = 'month';
      dateLabel = `${monthNames[sd.month - 1]} ${sd.year}`;
    } else if (anime?.season && anime?.seasonYear && seasonMonthMap[anime.season]) {
      const m = seasonMonthMap[anime.season];
      targetMs = new Date(anime.seasonYear, m - 1, 10).getTime();
      precision = 'season';
      const sCap = anime.season.charAt(0) + anime.season.slice(1).toLowerCase();
      dateLabel = `${sCap} ${anime.seasonYear}`;
    } else if (sd.year || anime?.seasonYear) {
      const yr = sd.year || anime.seasonYear;
      precision = 'year';
      dateLabel = String(yr);
      // Year-only date: if it's the current year (or next year when currently Nov/Dec), treat as within the year window
      if (yr === now.getFullYear() || (now.getMonth() >= 10 && yr === now.getFullYear() + 1)) {
        return {
          bucket: 'this_year',
          dateLabel,
          countdownLabel: dateLabel,
          sortDays: 240,
          precision
        };
      }
      return {
        bucket: 'tbd_later',
        dateLabel,
        countdownLabel: dateLabel,
        sortDays: Math.max(400, (yr - now.getFullYear()) * 365),
        precision
      };
    }

    if (targetMs === null) {
      return { bucket: 'tbd_later', dateLabel: 'TBA', countdownLabel: 'TBA', sortDays: 99999, precision: 'none' };
    }

    const daysUntil = Math.ceil((targetMs - startOfToday) / DAY_MS);

    if (daysUntil <= 7 && (precision === 'exact' || precision === 'day')) {
      const cd = daysUntil <= 0 ? 'Today!' : daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil}d`;
      return { bucket: 'next_week', dateLabel, countdownLabel: `${cd} · ${dateLabel}`, sortDays: Math.max(0, daysUntil), precision };
    }
    if (daysUntil <= 30) {
      const cd = precision === 'exact' || precision === 'day'
        ? (daysUntil <= 14 ? `In ${daysUntil}d` : `In ${Math.round(daysUntil / 7)}w`)
        : dateLabel;
      return { bucket: 'next_month', dateLabel, countdownLabel: precision === 'month' || precision === 'season' ? dateLabel : `${cd} · ${dateLabel}`, sortDays: Math.max(8, daysUntil), precision };
    }
    if (daysUntil <= 95) {
      const weeks = Math.max(4, Math.round(daysUntil / 7));
      const cd = precision === 'exact' || precision === 'day' ? `In ~${weeks}w · ${dateLabel}` : dateLabel;
      return { bucket: 'next_quarter', dateLabel, countdownLabel: cd, sortDays: daysUntil, precision };
    }
    if (daysUntil <= 365) {
      return { bucket: 'this_year', dateLabel, countdownLabel: dateLabel, sortDays: daysUntil, precision };
    }
    return { bucket: 'tbd_later', dateLabel, countdownLabel: dateLabel, sortDays: daysUntil, precision };
  }

  // --------------------------------------------------------------------------
  // Watcher QoL Helpers: Runtime/Binge, Behind/Catch-Up, Stats, Franchise, Filler, .ics
  // --------------------------------------------------------------------------
  function formatDurationMinutes(mins) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    if (m <= 0) return '0m';
    if (m < 60) return `${m}m`;
    const hrs = Math.floor(m / 60);
    const remM = m % 60;
    if (hrs < 48) return remM ? `${hrs}h ${remM}m` : `${hrs}h`;
    const days = (m / 1440).toFixed(1);
    return `${days}d (${hrs}h)`;
  }

  function getRuntimeInfo(anime, progress = 0) {
    if (!anime) return { epCount: 0, epDuration: 24, isEstimated: true, totalMinutes: 0, watchedMinutes: 0, remainingMinutes: 0, totalLabel: '', remainingLabel: '', isBingeReady: false, isDubBingeReady: false };
    const format = anime.format || 'TV';
    const defaultDur = format === 'MOVIE' ? 105 : format === 'TV_SHORT' ? 6 : 24;
    const epDuration = Number(anime.duration) > 0 ? Number(anime.duration) : defaultDur;
    const isEstimated = !(Number(anime.duration) > 0);
    const epCount = Number(anime.episodes) > 0 ? Number(anime.episodes) : (format === 'MOVIE' ? 1 : 0);
    const prog = Math.max(0, Number(progress) || 0);
    const totalMinutes = epCount ? epCount * epDuration : 0;
    const watchedMinutes = prog * epDuration;
    const remainingEps = epCount ? Math.max(0, epCount - prog) : 0;
    const remainingMinutes = remainingEps * epDuration;
    const airStatus = anime.statusAir || (['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'].includes(anime.status) ? anime.status : '');
    const isBingeReady = airStatus === 'FINISHED' && epCount > 0;
    const dub = classifyDub(anime);
    const isDubBingeReady = isBingeReady && dub !== 'Sub / No EN VA' && dub !== 'Sub Only';

    return {
      epCount,
      epDuration,
      isEstimated,
      totalMinutes,
      watchedMinutes,
      remainingMinutes,
      totalLabel: totalMinutes ? `${isEstimated ? '~' : ''}${formatDurationMinutes(totalMinutes)}` : '',
      remainingLabel: remainingMinutes ? `${isEstimated ? '~' : ''}${formatDurationMinutes(remainingMinutes)} left` : '',
      isBingeReady,
      isDubBingeReady
    };
  }

  function getCatchUpInfo(anime, wlItem = null, liveMeta = null) {
    const id = Number(anime?.id || wlItem?.id);
    const state = getState();
    const wl = wlItem || (id ? state.watchlist[id] : null);
    const ovr = id ? (state.overrides[id] || wl || {}) : {};
    const progress = Math.max(0, Number(wl?.progress) || 0);
    const src = liveMeta || anime || {};

    let latestSubEp = null;
    if (typeof src._recentEp === 'number' && src._recentEp > 0) {
      latestSubEp = src._recentEp;
    } else if (src.nextAiringEpisode?.episode > 1) {
      latestSubEp = src.nextAiringEpisode.episode - 1;
    } else if ((src.status === 'FINISHED' || src.statusAir === 'FINISHED') && Number(src.episodes) > 0) {
      latestSubEp = Number(src.episodes);
    } else if (typeof wl?.latestAiredEp === 'number' && wl.latestAiredEp > 0) {
      latestSubEp = wl.latestAiredEp;
    }

    const dubLag = (typeof ovr.dubLag === 'number' && !Number.isNaN(ovr.dubLag)) ? ovr.dubLag : null;
    const latestDubEp = (latestSubEp && dubLag !== null) ? Math.max(0, latestSubEp - dubLag) : null;
    const behindSub = latestSubEp !== null ? Math.max(0, latestSubEp - progress) : 0;
    const behindDub = latestDubEp !== null ? Math.max(0, latestDubEp - progress) : null;
    const caughtUp = latestSubEp !== null && progress >= latestSubEp && latestSubEp > 0;

    return {
      progress,
      latestSubEp,
      latestDubEp,
      behindSub,
      behindDub,
      caughtUp,
      label: behindSub > 0 ? `${behindSub} ep${behindSub === 1 ? '' : 's'} behind` : (caughtUp ? 'Caught up ✓' : ''),
      dubLabel: (behindDub !== null && behindDub > 0) ? `${behindDub} dub ep${behindDub === 1 ? '' : 's'} behind` : ''
    };
  }

  function computeWatchStats(watchlistObj, liveMap = null) {
    const items = Object.values(watchlistObj || {});
    let totalEpisodes = 0;
    let totalMinutes = 0;
    let ratedCount = 0;
    let ratingSum = 0;
    let completedCount = 0;
    let watchingCount = 0;
    let dubCount = 0;
    let subCount = 0;
    const genreCounts = new Map();
    const studioCounts = new Map();
    const scoreDist = { 1:0, 2:0, 3:0, 4:0, 5:0, 6:0, 7:0, 8:0, 9:0, 10:0 };

    for (const it of items) {
      const live = liveMap?.get?.(it.id) || null;
      const st = normalizeStatus(it.status);
      if (st === 'Completed') completedCount++;
      if (st === 'Watching') watchingCount++;
      const epsWatched = st === 'Completed' && it.episodes && !it.progress ? Number(it.episodes) : (Number(it.progress) || 0);
      totalEpisodes += epsWatched;
      const dur = Number(live?.duration || it.duration) || (it.format === 'MOVIE' ? 105 : it.format === 'TV_SHORT' ? 6 : 24);
      totalMinutes += epsWatched * dur;

      const r = Math.round(Number(it.rating) || 0);
      if (r >= 1 && r <= 10) {
        ratedCount++;
        ratingSum += r;
        scoreDist[r] = (scoreDist[r] || 0) + 1;
      }

      const dubCls = classifyDub(it);
      if (dubCls === 'Sub / No EN VA' || dubCls === 'Sub Only') subCount++;
      else dubCount++;

      for (const g of (it.genres || [])) {
        genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
      }
      const studio = live?.studios?.nodes?.[0]?.name || it.studio || '';
      if (studio) studioCounts.set(studio, (studioCounts.get(studio) || 0) + 1);
    }

    const totalTitles = items.length;
    const topGenres = Array.from(genreCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const topStudios = Array.from(studioCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);

    return {
      totalTitles,
      totalEpisodes,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      totalDays: Math.round((totalMinutes / 1440) * 10) / 10,
      meanRating: ratedCount ? (ratingSum / ratedCount).toFixed(1) : '—',
      ratedCount,
      completedCount,
      watchingCount,
      completionRate: totalTitles ? Math.round((completedCount / totalTitles) * 100) : 0,
      dubCount,
      subCount,
      topGenres,
      topStudios,
      scoreDist
    };
  }

  async function fetchWatchlistLiveStatus(ids) {
    const cleanIds = Array.from(new Set((ids || []).map(Number).filter(Boolean))).slice(0, 50);
    if (!cleanIds.length) return new Map();
    const cacheKey = `wl_live_v1_${cleanIds.slice().sort((a, b) => a - b).join(',')}`;
    const query = `
      query ($ids: [Int]) {
        Page(page: 1, perPage: 50) {
          media(id_in: $ids, type: ANIME) {
            id
            status
            episodes
            duration
            format
            nextAiringEpisode { episode airingAt }
            studios(isMain: true) { nodes { name } }
          }
        }
      }
    `;
    try {
      const data = await anilistQuery(query, { ids: cleanIds }, { cacheKey, ttl: TTL_DYNAMIC });
      const map = new Map();
      for (const m of (data?.Page?.media || [])) {
        if (m && m.id) map.set(m.id, m);
      }
      return map;
    } catch {
      return new Map();
    }
  }

  async function fetchFranchiseRelations(animeId) {
    const id = Number(animeId);
    if (!id) return [];
    const cacheKey = `franchise_rel_v1_${id}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;

    const query = `
      query ($id: Int) {
        Media(id: $id, type: ANIME) {
          id
          relations {
            edges {
              relationType
              node {
                id
                type
                isAdult
                format
                status
                episodes
                seasonYear
                title { english romaji native }
                synonyms
                coverImage { medium }
              }
            }
          }
        }
      }
    `;
    try {
      const data = await anilistQuery(query, { id }, { cacheKey: null });
      const ALLOWED = new Set(['PREQUEL', 'PARENT', 'SEQUEL', 'SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE', 'SUMMARY']);
      const ORDER = { PREQUEL: 1, PARENT: 2, SEQUEL: 4, SIDE_STORY: 5, SPIN_OFF: 6, ALTERNATIVE: 7, SUMMARY: 8 };
      const edges = (data?.Media?.relations?.edges || [])
        .filter(e => e?.node && e.node.type === 'ANIME' && !e.node.isAdult && ALLOWED.has(e.relationType))
        .map(e => ({
          relationType: e.relationType,
          order: ORDER[e.relationType] || 9,
          anime: e.node
        }))
        .sort((a, b) => (a.order - b.order) || ((a.anime.seasonYear || 9999) - (b.anime.seasonYear || 9999)));

      if (edges.length) await cacheSet(cacheKey, edges, TTL_STABLE);
      return edges;
    } catch {
      return [];
    }
  }

  async function fetchJikanEpisodes(malId, page = 1) {
    const id = Number(malId);
    if (!id) return null;
    const cacheKey = `jikan_eps_v1_${id}_p${page}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;

    const json = await fetchJsonSafe(`https://api.jikan.moe/v4/anime/${id}/episodes?page=${page}`, 7500);
    if (!json || !Array.isArray(json.data)) return null;
    const episodes = json.data.map(ep => ({
      number: Number(ep.mal_id),
      title: ep.title || ep.title_romanji || `Episode ${ep.mal_id}`,
      filler: Boolean(ep.filler),
      recap: Boolean(ep.recap),
      aired: ep.aired ? String(ep.aired).slice(0, 10) : ''
    }));
    const fillerNumbers = episodes.filter(e => e.filler).map(e => e.number);
    const recapNumbers = episodes.filter(e => e.recap).map(e => e.number);
    const result = {
      page,
      episodes,
      hasNextPage: Boolean(json.pagination?.has_next_page),
      fillerCount: fillerNumbers.length,
      recapCount: recapNumbers.length,
      canonCount: episodes.length - fillerNumbers.length - recapNumbers.length,
      fillerNumbers,
      recapNumbers
    };
    await cacheSet(cacheKey, result, TTL_STABLE);
    return result;
  }

  function formatIcsUtc(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return date.getUTCFullYear()
      + pad(date.getUTCMonth() + 1)
      + pad(date.getUTCDate()) + 'T'
      + pad(date.getUTCHours())
      + pad(date.getUTCMinutes())
      + pad(date.getUTCSeconds()) + 'Z';
  }

  function escapeIcsText(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }

  function generateScheduleIcs(entries, calName = 'AnimeFinder Schedule') {
    const nowStamp = formatIcsUtc(new Date());
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//AnimeFinder Web Suite//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(calName)}`
    ];

    for (const s of (entries || [])) {
      const m = s.media;
      if (!m || !s.airingAt) continue;
      const start = new Date(s.airingAt * 1000);
      const durMin = Number(m.duration) > 0 ? Number(m.duration) : 24;
      const end = new Date(start.getTime() + durMin * 60000);
      const title = getDisplayTitle(m);
      const trackTag = s._track === 'dub' ? '[EN DUB]' : s._track === 'simuldub' ? '[SUB+DUB]' : '[SUB]';
      const premTag = s._premiere?.isSeriesPremiere ? ' ★ Series Premiere' : s._premiere?.type === 'season_premiere' ? ' 🎬 Season Premiere' : '';
      const plats = detectPlatforms(m).map(p => p.name).join(', ');
      const desc = `Episode ${s.episode}${plats ? ' — Watch on: ' + plats : ''}\\nAniList: https://anilist.co/anime/${m.id}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:animefinder-${m.id}-${s._track || 'sub'}-ep${s.episode}-${s.airingAt}@animefinder`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART:${formatIcsUtc(start)}`,
        `DTEND:${formatIcsUtc(end)}`,
        `SUMMARY:${escapeIcsText(`${trackTag} ${title} — Ep ${s.episode}${premTag}`)}`,
        `DESCRIPTION:${escapeIcsText(desc)}`,
        `URL:https://anilist.co/anime/${m.id}`,
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Global AniList rate-limit pacer + in-flight deduplication (prevents burst HTTP 429s)
  let anilistQueue = Promise.resolve();
  let anilistNextAllowedAt = 0;
  const anilistInflight = new Map();

  function scheduleAnilistSlot(fn) {
    const run = async () => {
      const wait = anilistNextAllowedAt - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      anilistNextAllowedAt = Date.now() + 850;
      return fn();
    };
    const p = anilistQueue.then(run, run);
    anilistQueue = p.catch(() => {});
    return p;
  }

  async function anilistQuery(query, variables = {}, { cacheKey = null, ttl = TTL_DYNAMIC } = {}) {
    if (cacheKey) {
      const cached = await cacheGet(cacheKey);
      if (cached) return cached;
      if (anilistInflight.has(cacheKey)) return anilistInflight.get(cacheKey);
    }

    const exec = async () => {
      let lastErr = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const outcome = await scheduleAnilistSlot(async () => {
            const res = await fetch('https://graphql.anilist.co', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
              },
              body: JSON.stringify({ query, variables })
            });

            if (res.status === 429) {
              const retrySec = Number(res.headers.get('Retry-After')) || (3 * (attempt + 1));
              const waitMs = Math.min(Math.max(retrySec * 1000, 2500), 15000);
              anilistNextAllowedAt = Math.max(anilistNextAllowedAt, Date.now() + waitMs);
              return { rateLimited: true, retrySec, waitMs };
            }
            const json = await res.json();
            if (!res.ok || json.errors) {
              const msg = json.errors?.[0]?.message || `AniList HTTP ${res.status}`;
              throw new Error(msg);
            }
            return { data: json.data };
          });

          if (outcome.rateLimited) {
            lastErr = new Error(`AniList rate limit reached (HTTP 429). Please wait ~${outcome.retrySec}s and click Retry.`);
            if (attempt < 3) {
              await new Promise(r => setTimeout(r, outcome.waitMs));
              continue;
            }
            throw lastErr;
          }

          if (cacheKey && outcome.data) {
            await cacheSet(cacheKey, outcome.data, ttl);
          }
          return outcome.data;
        } catch (err) {
          lastErr = err;
          // Don't retry GraphQL validation/syntax errors (400)
          if (/complexity|syntax|cannot query|variable/i.test(String(err.message || ''))) break;
          if (attempt < 3) await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
        }
      }
      throw lastErr || new Error('AniList request failed (network or rate limit)');
    };

    const promise = exec();
    if (cacheKey) {
      anilistInflight.set(cacheKey, promise);
      promise.finally(() => anilistInflight.delete(cacheKey));
    }
    return promise;
  }

  async function fetchAnimeById(id) {
    const query = `query ($id: Int) { Media(id: $id, type: ANIME) { ${MEDIA_CARD_FIELDS} } }`;
    const data = await anilistQuery(query, { id: Number(id) }, {
      cacheKey: `anilist_media_v3_${id}`,
      ttl: TTL_STABLE
    });
    return data?.Media || null;
  }

  async function searchAnimeQuick(term, perPage = 10) {
    if (!term || !term.trim()) return [];
    const query = `
      query ($search: String, $perPage: Int) {
        Page(page: 1, perPage: $perPage) {
          media(search: $search, type: ANIME, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
            ${MEDIA_CARD_FIELDS}
          }
        }
      }
    `;
    const data = await anilistQuery(query, { search: term.trim(), perPage }, {
      cacheKey: `anilist_search_${term.trim().toLowerCase()}_${perPage}`,
      ttl: TTL_DYNAMIC
    });
    return data?.Page?.media || [];
  }

  // --------------------------------------------------------------------------
  // Live-Taxonomy Find Vibe (3-Layer Pipeline)
  // --------------------------------------------------------------------------
  const MOOD_LEXICON = {
    cozy: ['Iyashikei', 'Slice of Life', 'Cute Girls Doing Cute Things', 'Rural', 'Food', 'Camping'],
    comfy: ['Iyashikei', 'Slice of Life', 'Food', 'Found Family'],
    wholesome: ['Iyashikei', 'Slice of Life', 'Found Family', 'Coming of Age'],
    bleak: ['Tragedy', 'Psychological', 'Dystopian', 'Post-Apocalyptic', 'Denpa', 'Despair'],
    dark: ['Psychological', 'Tragedy', 'Thriller', 'Gore', 'Noir', 'Dystopian'],
    surreal: ['Surreal Comedy', 'Avant Garde', 'Psychological', 'Meta', 'Philosophy', 'Dream'],
    trippy: ['Avant Garde', 'Psychological', 'Denpa', 'Urban Fantasy'],
    noir: ['Noir', 'Detective', 'Crime', 'Cyberpunk', 'Mystery', 'Psychological'],
    'slow-burn': ['Iyashikei', 'Drama', 'Mystery', 'Philosophy', 'Slice of Life', 'Seinen'],
    'slow burn': ['Iyashikei', 'Drama', 'Mystery', 'Philosophy', 'Seinen'],
    'mind-bending': ['Psychological', 'Time Manipulation', 'Philosophy', 'Mystery', 'Sci-Fi', 'Memory Manipulation'],
    'mind bending': ['Psychological', 'Time Manipulation', 'Philosophy', 'Mystery', 'Sci-Fi'],
    melancholic: ['Drama', 'Tragedy', 'Iyashikei', 'Post-Apocalyptic', 'Coming of Age', 'Ghost'],
    bittersweet: ['Drama', 'Romance', 'Coming of Age', 'Tragedy', 'Slice of Life'],
    cyberpunk: ['Cyberpunk', 'Sci-Fi', 'Dystopian', 'Augmented Reality', 'Artificial Intelligence', 'Noir'],
    gritty: ['Seinen', 'Crime', 'Noir', 'Military', 'Anti-Hero', 'Revenge'],
    dreamy: ['Fantasy', 'Iyashikei', 'Supernatural', 'Philosophy', 'Surreal Comedy'],
    chaotic: ['Slapstick', 'Parody', 'Surreal Comedy', 'Comedy', 'Ensemble Cast'],
    philosophical: ['Philosophy', 'Psychological', 'Existentialism', 'Sci-Fi', 'Cyberpunk'],
    gothic: ['Vampire', 'Horror', 'Supernatural', 'Historical', 'Dark Fantasy'],
    atmospheric: ['Iyashikei', 'Mystery', 'Supernatural', 'Post-Apocalyptic', 'Rural', 'Philosophy'],
    folklore: ['Youkai', 'Mythology', 'Supernatural', 'Historical', 'Rural'],
    nostalgic: ['Coming of Age', 'Rural', 'Slice of Life', 'Historical', 'Classic Literature'],
    epic: ['Adventure', 'Action', 'Fantasy', 'Space Opera', 'Politics', 'War'],
    spooky: ['Horror', 'Ghost', 'Supernatural', 'Mystery', 'Youkai'],
    absurd: ['Surreal Comedy', 'Parody', 'Slapstick', 'Meta', 'Comedy'],
    weird: ['Avant Garde', 'Denpa', 'Surreal Comedy', 'Psychological'],
    chill: ['Iyashikei', 'Slice of Life', 'Travel', 'Outdoor Activities', 'Music'],
    jazzy: ['Music', 'Noir', 'Crime', 'Space', 'Episodic']
  };

  async function getTaxonomy() {
    const cached = await cacheGet('anilist_taxonomy_v1');
    if (cached && cached.genres?.length && cached.tags?.length) return cached;

    const query = `
      query {
        GenreCollection
        MediaTagCollection {
          name
          description
          category
          isAdult
        }
      }
    `;
    const data = await anilistQuery(query, {}, { cacheKey: 'anilist_taxonomy_raw', ttl: TTL_STABLE });
    const genres = (data?.GenreCollection || []).filter(g => g !== 'Hentai');
    const tags = (data?.MediaTagCollection || [])
      .filter(t => !t.isAdult)
      .map(t => ({ name: t.name, description: t.description || '', category: t.category || '' }));

    const taxonomy = { genres, tags };
    await cacheSet('anilist_taxonomy_v1', taxonomy, TTL_STABLE);
    return taxonomy;
  }

  function singularize(word) {
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
    if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
    return word;
  }

  function parseVibePrompt(prompt, taxonomy) {
    const raw = String(prompt || '').trim();
    const lower = raw.toLowerCase();
    const genreMap = new Map(taxonomy.genres.map(g => [g.toLowerCase(), g]));
    const tagMap = new Map(taxonomy.tags.map(t => [t.name.toLowerCase(), t.name]));
    const tagSingularMap = new Map(taxonomy.tags.map(t => [singularize(t.name.toLowerCase()), t.name]));

    const matchedGenres = new Set();
    const matchedTags = new Set();
    const explicitGenres = new Set();
    const explicitTags = new Set();
    const layersUsed = [];
    let decadeRange = null;

    // Decade detection (e.g. 90s, 1980s, 2000s, 00s, 70s)
    const decMatch = lower.match(/\b(19[6-9]0|20[0-2]0|[6-9]0|00|10|20)s\b/);
    if (decMatch) {
      let yr = parseInt(decMatch[1], 10);
      if (yr < 30) yr += 2000;
      else if (yr < 100) yr += 1900;
      decadeRange = { start: yr * 10000, end: (yr + 9) * 10000 + 1231, label: `${yr}s` };
    }

    const cleanWords = lower.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const ngrams = new Set();
    ngrams.add(lower);
    for (let i = 0; i < cleanWords.length; i++) {
      ngrams.add(cleanWords[i]);
      ngrams.add(singularize(cleanWords[i]));
      if (i + 1 < cleanWords.length) {
        const bi = `${cleanWords[i]} ${cleanWords[i + 1]}`;
        ngrams.add(bi);
        ngrams.add(singularize(bi));
      }
      if (i + 2 < cleanWords.length) {
        ngrams.add(`${cleanWords[i]} ${cleanWords[i + 1]} ${cleanWords[i + 2]}`);
      }
    }

    // Layer 1: Canonical & Singular/Plural Matching
    let layer1Hit = false;
    for (const candidate of ngrams) {
      if (genreMap.has(candidate)) {
        const g = genreMap.get(candidate);
        matchedGenres.add(g);
        explicitGenres.add(g);
        layer1Hit = true;
      }
      if (tagMap.has(candidate)) {
        const t = tagMap.get(candidate);
        matchedTags.add(t);
        explicitTags.add(t);
        layer1Hit = true;
      } else if (tagSingularMap.has(candidate) && candidate.length > 3) {
        const t = tagSingularMap.get(candidate);
        matchedTags.add(t);
        explicitTags.add(t);
        layer1Hit = true;
      }
    }
    if (layer1Hit) layersUsed.push('L1:Canonical');

    // Layer 2: Taxonomy-Verified Mood Lexicon
    let layer2Hit = false;
    for (const [mood, expansions] of Object.entries(MOOD_LEXICON)) {
      if (lower.includes(mood)) {
        for (const term of expansions) {
          const tl = term.toLowerCase();
          if (genreMap.has(tl)) {
            matchedGenres.add(genreMap.get(tl));
            layer2Hit = true;
          } else if (tagMap.has(tl)) {
            matchedTags.add(tagMap.get(tl));
            layer2Hit = true;
          }
        }
      }
    }
    if (layer2Hit) layersUsed.push('L2:MoodLexicon');

    // Layer 3: Tag-Description Fallback when no direct tag/mood match
    if (matchedGenres.size === 0 && matchedTags.size === 0 && cleanWords.length > 0) {
      const stop = new Set(['anime', 'show', 'series', 'movie', 'like', 'with', 'about', 'that', 'from', 'very', 'good', 'best', 'vibe', 'mood']);
      const meaningful = cleanWords.filter(w => w.length >= 4 && !stop.has(w));
      const scored = [];
      for (const t of taxonomy.tags) {
        const desc = (t.description + ' ' + t.name).toLowerCase();
        let score = 0;
        for (const w of meaningful) {
          if (desc.includes(w)) score += 1;
        }
        if (score > 0) scored.push({ name: t.name, score });
      }
      scored.sort((a, b) => b.score - a.score);
      scored.slice(0, 4).forEach(s => matchedTags.add(s.name));
      if (matchedTags.size > 0) layersUsed.push('L3:TagDescFallback');
    }

    return {
      raw,
      genres: Array.from(matchedGenres),
      tags: Array.from(matchedTags),
      explicitGenres: Array.from(explicitGenres),
      explicitTags: Array.from(explicitTags),
      decadeRange,
      layersUsed
    };
  }

  async function fetchVibeCandidates(parsed, { limit = 26, maxPopularity = null } = {}) {
    const genres = parsed.genres || [];
    const tags = parsed.tags || [];
    const expTags = parsed.explicitTags?.length ? parsed.explicitTags : tags;
    const expGenres = parsed.explicitGenres?.length ? parsed.explicitGenres : genres;
    const dec = parsed.decadeRange;

    // IMPORTANT: On AniList GraphQL, tag_in & genre_in use AND (intersection) semantics!
    // We batch pairwise intersections + individual tag/genre union aliases in ONE request.
    const buildQuery = (useMinRank) => {
      const parts = [];
      const vars = {};
      const varDefs = [];
      const dateArgs = dec ? `, startDate_greater: ${dec.start}, startDate_lesser: ${dec.end}` : '';
      const popArgs = maxPopularity ? `, popularity_lesser: ${maxPopularity}` : '';
      const minRankArg = useMinRank ? ', minimumTagRank: 55' : '';

      if (expTags.length >= 2) {
        vars.pairTags = expTags.slice(0, 2);
        varDefs.push('$pairTags: [String]');
        parts.push(`pair: Page(page: 1, perPage: 20) { media(type: ANIME, isAdult: false, tag_in: $pairTags${minRankArg}${dateArgs}${popArgs}, sort: [SCORE_DESC, POPULARITY_DESC]) { ${MEDIA_CARD_FIELDS} } }`);
      }

      // Query each primary tag individually for OR union (up to 4 tags)
      const unionTags = [...new Set([...expTags, ...tags])].slice(0, 4);
      unionTags.forEach((tagName, idx) => {
        const vName = `t${idx}`;
        vars[vName] = tagName;
        varDefs.push(`$${vName}: String`);
        parts.push(`tag_${idx}: Page(page: 1, perPage: 16) { media(type: ANIME, isAdult: false, tag: $${vName}${minRankArg}${dateArgs}${popArgs}, sort: [SCORE_DESC, POPULARITY_DESC]) { ${MEDIA_CARD_FIELDS} } }`);
      });

      // Query genres individually only when no explicit tags matched (or as supplemental union when tags are few)
      if (expGenres.length > 0 && expTags.length < 2) {
        expGenres.slice(0, 3).forEach((gName, idx) => {
          const vName = `g${idx}`;
          vars[vName] = gName;
          varDefs.push(`$${vName}: String`);
          parts.push(`gen_${idx}: Page(page: 1, perPage: 16) { media(type: ANIME, isAdult: false, genre: $${vName}${dateArgs}${popArgs}, sort: [SCORE_DESC, POPULARITY_DESC]) { ${MEDIA_CARD_FIELDS} } }`);
        });
      }

      if (parts.length === 0) {
        vars.search = parsed.raw || 'anime';
        varDefs.push('$search: String');
        parts.push(`fallback: Page(page: 1, perPage: 24) { media(type: ANIME, isAdult: false, search: $search${dateArgs}${popArgs}, sort: [SEARCH_MATCH, SCORE_DESC]) { ${MEDIA_CARD_FIELDS} } }`);
      }

      const header = varDefs.length ? `query (${varDefs.join(', ')})` : 'query';
      return { query: `${header} { ${parts.join('\n')} }`, vars };
    };

    const collectUnique = (data) => {
      const map = new Map();
      for (const bucket of Object.values(data || {})) {
        for (const m of (bucket?.media || [])) {
          if (m && m.id && !map.has(m.id)) map.set(m.id, m);
        }
      }
      return Array.from(map.values());
    };

    const cacheId = `vibe_v3_${(parsed.raw || '').toLowerCase()}_${expTags.join(',')}_${tags.join(',')}_${genres.join(',')}_${dec?.label || ''}_${maxPopularity || 'all'}`;
    let { query, vars } = buildQuery(true);
    let data = await anilistQuery(query, vars, { cacheKey: cacheId, ttl: TTL_DYNAMIC });
    let items = collectUnique(data);

    // Automatic retry without minimumTagRank if niche tag yields fewer than 6 titles
    if (items.length < 6 && tags.length > 0) {
      ({ query, vars } = buildQuery(false));
      data = await anilistQuery(query, vars, { cacheKey: cacheId + '_relaxed', ttl: TTL_DYNAMIC });
      items = collectUnique(data);
    }

    // Score & rank by explicit tag coverage + mood tag ranks + genre alignment
    const expTagSet = new Set(expTags.map(t => t.toLowerCase()));
    const moodTagSet = new Set(tags.map(t => t.toLowerCase()));
    const expGenreSet = new Set(expGenres.map(g => g.toLowerCase()));
    const moodGenreSet = new Set(genres.map(g => g.toLowerCase()));

    items.forEach(m => {
      let score = 0;
      let explicitHits = 0;
      for (const t of (m.tags || [])) {
        const tl = t.name.toLowerCase();
        if (expTagSet.has(tl)) {
          score += (t.rank || 55) * 2.4;
          explicitHits++;
        } else if (moodTagSet.has(tl)) {
          score += (t.rank || 50) * 0.9;
        }
      }
      for (const g of (m.genres || [])) {
        const gl = g.toLowerCase();
        if (expGenreSet.has(gl)) {
          score += 65;
          explicitHits++;
        } else if (moodGenreSet.has(gl)) {
          score += 22;
        }
      }
      // Coverage multiplier: hitting multiple explicit concepts dominates single-tag overlap
      if (explicitHits >= 2) score *= (1 + explicitHits * 0.45);
      score += (m.averageScore || 65) * 0.35;
      m._vibeScore = score;
    });

    items.sort((a, b) => (b._vibeScore || 0) - (a._vibeScore || 0));
    return items.slice(0, limit);
  }

  // P2: Read-Only AniList Username Watchlist Importer (MediaListCollection)
  async function importAniListWatchlist(username) {
    const clean = String(username || '').trim();
    if (!clean) throw new Error('Enter an AniList username.');
    const query = `
      query ($userName: String) {
        MediaListCollection(userName: $userName, type: ANIME) {
          lists {
            name
            entries {
              status
              score(format: POINT_10)
              progress
              notes
              updatedAt
              media {
                id
                title { romaji english native }
                coverImage { large medium }
                format
                episodes
                averageScore
                popularity
                seasonYear
                genres
              }
            }
          }
        }
      }
    `;
    const data = await anilistQuery(query, { userName: clean });
    const lists = data?.MediaListCollection?.lists || [];
    const state = getState();
    let importedCount = 0;

    for (const list of lists) {
      for (const entry of (list.entries || [])) {
        const m = entry.media;
        if (!m || !m.id) continue;
        const prev = state.watchlist[m.id] || {};
        state.watchlist[m.id] = {
          id: m.id,
          title: getDisplayTitle(m),
          cover: getCover(m),
          format: m.format || '',
          episodes: m.episodes ?? null,
          averageScore: m.averageScore ?? null,
          popularity: m.popularity ?? null,
          seasonYear: m.seasonYear ?? null,
          genres: m.genres || [],
          status: normalizeStatus(entry.status),
          rating: Math.round(Number(entry.score) || prev.rating || 0),
          progress: Number(entry.progress) || prev.progress || 0,
          notes: entry.notes || prev.notes || '',
          dubOverride: prev.dubOverride || '',
          customPlatforms: prev.customPlatforms || [],
          customFreeWithAds: Boolean(prev.customFreeWithAds),
          updatedAt: Date.now()
        };
        delete state.tombstones[m.id];
        importedCount++;
      }
    }
    state.settings.anilistUsername = clean;
    saveState(state, { triggerGist: true });
    return importedCount;
  }

  // --------------------------------------------------------------------------
  // Multi-Source Detail Enrichment (Jikan, Kitsu, Shikimori, TVMaze, Wiki, TMDB)
  // --------------------------------------------------------------------------
  async function fetchJsonSafe(url, timeoutMs = 6500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function normalizeTitleKey(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/\(.*?\)/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\b(the|a|an|season|part|tv|anime|movie)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function titlesMatch(expectedTitles, candidate) {
    const cand = normalizeTitleKey(candidate);
    if (!cand || cand.length < 2) return false;
    const candWords = new Set(cand.split(' ').filter(w => w.length >= 2));
    for (const rawExp of expectedTitles) {
      const exp = normalizeTitleKey(rawExp);
      if (!exp) continue;
      if (cand === exp || cand.includes(exp) || exp.includes(cand)) return true;
      const expWords = exp.split(' ').filter(w => w.length >= 2);
      if (!expWords.length) continue;
      let hits = 0;
      for (const w of expWords) if (candWords.has(w)) hits++;
      if (hits / Math.max(expWords.length, candWords.size) >= 0.55) return true;
    }
    return false;
  }

  async function fetchWikipediaSummary(title, altTitles = []) {
    if (!title) return null;
    const cacheKey = `wiki_v3_${title.toLowerCase()}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;

    const allTitles = [title, ...altTitles].filter(Boolean);
    const ANIME_CONTEXT_RE = /\b(anime|manga|light novel|japanese animated|animated television series|animated film|original video animation|ova|ona|studio ghibli|kyoto animation|madhouse|mappa|toei animation|shonen|shounen|seinen|shoujo|josei|visual novel)\b/i;

    const trySummary = async (pageTitle) => {
      const data = await fetchJsonSafe(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`);
      if (data && data.extract && data.type !== 'disambiguation') {
        const text = `${data.description || ''} ${data.extract || ''}`;
        if (ANIME_CONTEXT_RE.test(text) && titlesMatch(allTitles, data.title)) {
          return {
            title: data.title,
            extract: data.extract,
            url: data.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(data.title)}`
          };
        }
      }
      return null;
    };

    // Use MediaWiki opensearch (always HTTP 200, zero 404 console errors) and skip "List of..." / "Episodes of..." articles
    const search = await fetchJsonSafe(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(title)}&limit=6&format=json&origin=*`);
    const searchAnime = await fetchJsonSafe(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(title + ' anime')}&limit=4&format=json&origin=*`);
    const rawCandidates = [
      ...(Array.isArray(search?.[1]) ? search[1] : []),
      ...(Array.isArray(searchAnime?.[1]) ? searchAnime[1] : [])
    ].filter(c => c && !/^(list of|episodes of|characters of|music of)\b/i.test(c));

    // Prefer exact title or "(anime)" over "(manga)" or spin-offs
    rawCandidates.sort((a, b) => {
      const score = (s) => {
        const sl = s.toLowerCase();
        if (sl === title.toLowerCase()) return 3;
        if (sl.includes('(anime)')) return 2.5;
        if (sl.includes('(tv series)') || sl.includes('(film)')) return 2;
        return 1;
      };
      return score(b) - score(a);
    });

    const seenWiki = new Set();
    let result = null;
    for (const c of rawCandidates) {
      if (seenWiki.has(c.toLowerCase())) continue;
      seenWiki.add(c.toLowerCase());
      result = await trySummary(c);
      if (result) break;
    }
    if (result) await cacheSet(cacheKey, result, TTL_STABLE);
    return result;
  }

  async function fetchTmdbUsProviders(title, year, tmdbKey) {
    if (!tmdbKey || !title) return null;
    const cacheKey = `tmdb_us_${title.toLowerCase()}_${year || ''}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;

    const search = await fetchJsonSafe(`https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(title)}`);
    const hit = (search?.results || []).find(r => (r.media_type === 'tv' || r.media_type === 'movie') && titlesMatch([title], r.name || r.title || r.original_name || r.original_title));
    if (!hit) return null;

    const prov = await fetchJsonSafe(`https://api.themoviedb.org/3/${hit.media_type}/${hit.id}/watch/providers?api_key=${encodeURIComponent(tmdbKey)}`);
    const us = prov?.results?.US;
    if (!us) return null;

    const collect = (arr) => (arr || []).map(p => p.provider_name);
    const out = {
      tmdbId: hit.id,
      mediaType: hit.media_type,
      link: us.link || '',
      flatrate: collect(us.flatrate),
      ads: collect(us.ads),
      free: collect(us.free),
      rent: collect(us.rent)
    };
    await cacheSet(cacheKey, out, TTL_STABLE);
    return out;
  }

  async function fetchMultiSourceDetails(anime) {
    if (!anime || !anime.id) return {};
    const cacheKey = `multisrc_v2_${anime.id}`;
    const tmdbKey = getState().settings.tmdbKey || '';
    const cached = await cacheGet(cacheKey);
    if (cached && (!tmdbKey || cached.tmdb !== undefined)) return cached;

    const title = getDisplayTitle(anime);
    const altTitles = [anime.title?.english, anime.title?.romaji].filter(Boolean);
    const malId = anime.idMal;

    const jikanTask = malId
      ? (async () => {
          const full = await fetchJsonSafe(`https://api.jikan.moe/v4/anime/${malId}/full`, 7500);
          if (!full?.data) return null;
          const streaming = full.data.streaming || [];
          return {
            score: full.data.score,
            rank: full.data.rank,
            rating: full.data.rating,
            url: full.data.url,
            streaming: streaming.map(s => ({ name: s.name, url: s.url }))
          };
        })()
      : Promise.resolve(null);

    // Kitsu: inspect top 5 and verify title + year match to avoid wrong seasons/unrelated hits
    const kitsuTask = (async () => {
      const data = await fetchJsonSafe(`https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(title)}&page[limit]=5`);
      const items = data?.data || [];
      const best = items.find(item => {
        const a = item.attributes || {};
        const cands = [a.canonicalTitle, a.titles?.en, a.titles?.en_jp].filter(Boolean);
        const yearOk = !anime.seasonYear || !a.startDate || Math.abs(Number(a.startDate.slice(0, 4)) - anime.seasonYear) <= 1;
        return yearOk && cands.some(c => titlesMatch(altTitles, c));
      }) || items.find(item => {
        const a = item.attributes || {};
        return [a.canonicalTitle, a.titles?.en, a.titles?.en_jp].some(c => titlesMatch(altTitles, c));
      });
      if (!best) return null;
      return {
        rating: best.attributes?.averageRating,
        slug: best.attributes?.slug,
        ageRating: best.attributes?.ageRatingGuide,
        url: best.attributes?.slug ? `https://kitsu.app/anime/${best.attributes.slug}` : ''
      };
    })();

    // Shikimori blocks browser CORS from static origins — provide clean direct link instead of firing a failing CORS request
    const shikimoriTask = Promise.resolve(malId ? { url: `https://shikimori.one/animes/${malId}` } : null);

    // TVMaze: use /search/shows and strictly require Animation/Japanese + title match
    const tvmazeTask = (async () => {
      const results = await fetchJsonSafe(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`, 4500);
      if (!Array.isArray(results)) return null;
      const hit = results.map(r => r.show).find(s => {
        if (!s || !s.name) return false;
        const isAnim = s.type === 'Animation' || s.language === 'Japanese' || (s.genres || []).includes('Anime');
        return isAnim && titlesMatch(altTitles, s.name);
      });
      if (!hit) return null;
      return {
        rating: hit.rating?.average,
        network: hit.network?.name || hit.webChannel?.name || '',
        status: hit.status,
        url: hit.url
      };
    })();

    const wikiTask = fetchWikipediaSummary(title, altTitles);
    const tmdbTask = tmdbKey ? fetchTmdbUsProviders(title, anime.seasonYear, tmdbKey) : Promise.resolve(undefined);

    const [jikan, kitsu, shikimori, tvmaze, wikipedia, tmdb] = await Promise.all([
      jikanTask, kitsuTask, shikimoriTask, tvmazeTask, wikiTask, tmdbTask
    ]);

    const bundle = { jikan, kitsu, shikimori, tvmaze, wikipedia, tmdb };
    if (jikan || kitsu || shikimori || tvmaze || wikipedia || tmdb) {
      await cacheSet(cacheKey, bundle, TTL_STABLE);
    }
    return bundle;
  }

  // --------------------------------------------------------------------------
  // Accessible Shared Navigation Bar & Detail Modal
  // --------------------------------------------------------------------------
  function updateNavBadges(state) {
    const badge = document.getElementById('af-nav-wl-count');
    if (badge) {
      badge.textContent = String(Object.keys(state.watchlist || {}).length);
    }
  }

  function mountNav(activePage) {
    const host = document.getElementById('af-nav-host');
    if (!host) return;
    const state = getState();
    const wlCount = Object.keys(state.watchlist || {}).length;
    const hasGist = Boolean(state.settings.gistToken && state.settings.gistId);

    host.innerHTML = `
      <header class="af-nav" role="banner">
        <a class="af-brand" href="./index.html">
          <img src="./icon.svg" alt="" width="30" height="30">
          <span>AnimeFinder</span>
          <span class="af-brand-sub">Suite</span>
        </a>
        <nav class="af-nav-links" aria-label="Primary Suite Navigation">
          <a class="af-nav-link ${activePage === 'hub' ? 'active' : ''}" href="./index.html" ${activePage === 'hub' ? 'aria-current="page"' : ''}>
            Main Hub <span class="badge badge-muted" id="af-nav-wl-count" title="Saved Watchlist">${wlCount}</span>
          </a>
          <a class="af-nav-link ${activePage === 'graph' ? 'active' : ''}" href="./vibe-graph.html" ${activePage === 'graph' ? 'aria-current="page"' : ''}>
            Vibe &amp; Taste Graph
          </a>
          <a class="af-nav-link ${activePage === 'lab' ? 'active' : ''}" href="./eclectic-lab.html" ${activePage === 'lab' ? 'aria-current="page"' : ''}>
            Eclectic Lab
          </a>
          <a class="af-nav-link ${activePage === 'taste' ? 'active' : ''}" href="./taste-engine.html" ${activePage === 'taste' ? 'aria-current="page"' : ''}>
            🎯 Taste Engine
          </a>
        </nav>
        <div class="af-nav-right">
          <a href="./index.html?tab=saved" id="af-sync-pill" class="sync-pill" data-state="${hasGist ? 'synced' : 'local'}" title="Storage &amp; Gist Sync Status">
            <span class="sync-dot" aria-hidden="true"></span>
            <span class="sync-label">${hasGist ? 'Gist Ready' : 'Local Storage'}</span>
          </a>
        </div>
      </header>
    `;

    // Check #sync= hash and run boot-time Gist auto-pull
    checkHashSyncOnBoot();
    if (hasGist && state.settings.gistAutoSync) {
      gistPull({ silent: true });
    }

    // Mount global floating Back-to-Top button for long scrollable views
    if (!document.getElementById('af-back-to-top')) {
      const btn = document.createElement('button');
      btn.id = 'af-back-to-top';
      btn.type = 'button';
      btn.className = 'back-to-top-btn';
      btn.setAttribute('aria-label', 'Back to top and filters');
      btn.innerHTML = '↑ Top';
      btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
      document.body.appendChild(btn);
      const toggleVis = () => btn.classList.toggle('visible', window.scrollY > 420);
      window.addEventListener('scroll', toggleVis, { passive: true });
      toggleVis();
    }
  }

  // Accessible Modal Focus Management (P1)
  let lastFocusedEl = null;
  let activeModalAnime = null;
  let activeModalFlushFn = null;

  global.addEventListener('beforeunload', () => {
    if (typeof activeModalFlushFn === 'function') {
      try { activeModalFlushFn(); } catch {}
    }
  });

  function ensureDetailModal() {
    let backdrop = document.getElementById('af-detail-modal-backdrop');
    if (backdrop) return backdrop;
    backdrop = document.createElement('div');
    backdrop.id = 'af-detail-modal-backdrop';
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="af-modal-title" tabindex="-1">
        <div class="modal-header">
          <h3 id="af-modal-title" style="margin:0;font-size:17px;">Anime Details</h3>
          <button type="button" class="btn btn-sm" id="af-modal-close" aria-label="Close modal">✕ Close <span class="kbd">Esc</span></button>
        </div>
        <div class="modal-body" id="af-modal-body"></div>
        <div class="modal-footer" id="af-modal-footer" hidden></div>
      </div>
    `;
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) closeDetailModal();
    });
    backdrop.querySelector('#af-modal-close').addEventListener('click', closeDetailModal);

    // Focus trap inside open modal
    backdrop.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeDetailModal();
        return;
      }
      if (ev.key !== 'Tab') return;
      const focusables = backdrop.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    });
    return backdrop;
  }

  function closeDetailModal() {
    if (typeof activeModalFlushFn === 'function') {
      try { activeModalFlushFn(); } catch {}
      activeModalFlushFn = null;
    }
    const backdrop = document.getElementById('af-detail-modal-backdrop');
    if (!backdrop || !backdrop.classList.contains('open')) return;
    backdrop.classList.remove('open');
    activeModalAnime = null;
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus();
    }
    lastFocusedEl = null;
  }

  async function openDetailModal(animeOrId) {
    lastFocusedEl = document.activeElement;
    const backdrop = ensureDetailModal();
    const titleEl = backdrop.querySelector('#af-modal-title');
    const bodyEl = backdrop.querySelector('#af-modal-body');
    const footerEl = backdrop.querySelector('#af-modal-footer');
    backdrop.classList.add('open');
    bodyEl.innerHTML = `<div class="empty-state"><span class="spinner"></span> Loading details...</div>`;
    if (footerEl) { footerEl.innerHTML = ''; footerEl.hidden = true; }
    backdrop.querySelector('.modal-dialog').focus();

    let anime = typeof animeOrId === 'object' ? animeOrId : null;
    if (!anime || !anime.description) {
      try {
        const fetched = await fetchAnimeById(typeof animeOrId === 'object' ? animeOrId.id : animeOrId);
        if (fetched) anime = fetched;
      } catch (err) {
        if (!anime) {
          bodyEl.innerHTML = `<div class="empty-state">Failed to load anime details: ${escapeHtml(err.message)}</div>`;
          return;
        }
      }
    }
    activeModalAnime = anime;
    // Always verify factual EN dub status and resolve foreign title English translation in parallel
    await Promise.all([
      verifyDubStatusBatch([anime]),
      translateForeignTitlesBatch([anime])
    ]);

    const state = getState();
    const wl = state.watchlist[anime.id] || null;
    const ovr = state.overrides[anime.id] || wl || {};
    const curStatus = wl?.status || ovr?.status || 'Plan to Watch';
    const curRating = Number(wl?.rating ?? ovr?.rating ?? 0);
    const curProgress = Number(wl?.progress ?? ovr?.progress ?? 0);
    const curNotes = wl?.notes ?? ovr?.notes ?? '';
    const curBlurNotes = Boolean(wl?.spoilerBlurNotes ?? ovr?.spoilerBlurNotes);
    const curCustomTags = Array.isArray(wl?.customTags) ? [...wl.customTags] : (Array.isArray(ovr?.customTags) ? [...ovr.customTags] : []);
    const curEpNotes = { ...(ovr?.episodeNotes || {}), ...(wl?.episodeNotes || {}) };
    const titleInfo = getTitleInfo(anime);
    const title = titleInfo.display;
    const premiereInfo = getPremiereInfo(anime);
    const runtimeInfo = getRuntimeInfo(anime, curProgress);
    const catchUpInfo = getCatchUpInfo(anime, wl);
    const cover = getCover(anime);
    const studioNodes = anime.studios?.nodes || [];
    const studiosHtml = studioNodes.length
      ? studioNodes.map(s => `<a href="./index.html?tab=archives&amp;studio=${encodeURIComponent(s.name)}" style="color:var(--cyan);font-weight:600;">${escapeHtml(s.name)}</a>`).join(', ')
      : 'Unknown Studio';
    const sourceLabel = formatSourceLabel(anime.source);
    const keyStaff = getKeyStaff(anime);
    const topTags = getTopSubgenreTags(anime, 5);
    const platforms = detectPlatforms(anime);
    const dubInfo = getDubTrackInfo(anime, anime.nextAiringEpisode ? Math.max(1, anime.nextAiringEpisode.episode - 1) : null);
    const dubLabel = dubInfo.dub;
    const freeAds = isFreeWithAds(anime, platforms);
    const DAY_OPTS = [
      { v: '', l: 'Same day as Sub' },
      { v: '0', l: 'Monday' }, { v: '1', l: 'Tuesday' }, { v: '2', l: 'Wednesday' },
      { v: '3', l: 'Thursday' }, { v: '4', l: 'Friday' }, { v: '5', l: 'Saturday' }, { v: '6', l: 'Sunday' }
    ];

    titleEl.textContent = title;

    const ytTrailerId = anime.trailer?.site === 'youtube' ? anime.trailer.id : null;
    const justWatchUrl = `https://www.justwatch.com/us/search?q=${encodeURIComponent(title)}`;

    const cleanSynopsis = stripHtml(anime.description || '')
      .replace(/\s*(\(Source:[^)]+\)|\[Written by[^\]]+\])\s*/gi, ' ')
      .trim() || 'No synopsis available.';
    const isLongSynopsis = cleanSynopsis.length > 260;

    bodyEl.innerHTML = `
      <div class="detail-hero">
        <img class="detail-cover" src="${escapeHtml(cover)}" alt="${escapeHtml(title)} cover">
        <div style="display:flex;flex-direction:column;gap:10px;min-width:0;">
          ${titleInfo.subtitle || titleInfo.isTranslated ? `
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--text-muted);">
              ${titleInfo.isTranslated ? `<span class="badge badge-cyan" title="Auto-translated to English from foreign title">🌐 EN Translation</span>` : ''}
              ${titleInfo.subtitle ? `<span>Original: <strong style="color:var(--text);">${escapeHtml(titleInfo.subtitle)}</strong></span>` : ''}
              ${anime.title?.native && anime.title.native !== titleInfo.subtitle ? `<span style="color:var(--text-dim);">(${escapeHtml(anime.title.native)})</span>` : ''}
            </div>
          ` : ''}
          <div class="meta-row">
            ${premiereInfo.label ? `<span class="badge ${premiereInfo.badgeClass}">${escapeHtml(premiereInfo.label)}</span>` : ''}
            ${anime.averageScore ? `<span class="badge badge-emerald">★ ${anime.averageScore}%</span>` : ''}
            ${anime.format ? `<span class="badge badge-accent">${escapeHtml(anime.format)}</span>` : ''}
            ${sourceLabel ? `<span class="badge ${anime.source === 'ORIGINAL' ? 'badge-amber' : 'badge-purple'}">${anime.source === 'ORIGINAL' ? '★ Anime Original' : escapeHtml(sourceLabel)}</span>` : ''}
            ${anime.seasonYear ? `<span class="badge badge-muted">${escapeHtml(anime.season || '')} ${anime.seasonYear}</span>` : ''}
            ${anime.episodes ? `<span class="badge badge-muted">${anime.episodes === 1 ? '1 ep' : anime.episodes + ' eps'}${anime.duration ? ' · ' + anime.duration + 'm' : ''}</span>` : ''}
            ${runtimeInfo.isBingeReady ? `<span class="badge badge-emerald" title="Season complete — ready to binge (${runtimeInfo.totalLabel})">✓ Binge-Ready (${escapeHtml(runtimeInfo.totalLabel)})</span>` : (runtimeInfo.totalLabel ? `<span class="badge badge-muted" title="Estimated total runtime">⏱ ${escapeHtml(runtimeInfo.totalLabel)}</span>` : '')}
            ${runtimeInfo.remainingLabel && curProgress > 0 ? `<span class="badge badge-amber" id="af-modal-rem-badge">${escapeHtml(runtimeInfo.remainingLabel)}</span>` : ''}
            ${catchUpInfo.behindSub > 0 ? `<span class="badge badge-rose" title="Behind latest aired Japanese episode (Ep ${catchUpInfo.latestSubEp})">⚡ ${escapeHtml(catchUpInfo.label)}</span>` : (catchUpInfo.caughtUp ? `<span class="badge badge-emerald">✓ Caught up</span>` : '')}
            <span class="badge badge-cyan" id="af-modal-dub-badge" title="Verified from AniList English voice actors or user override">${escapeHtml(dubLabel)}</span>
            ${freeAds ? `<span class="badge badge-amber">Free w/ Ads</span>` : ''}
            <span class="badge badge-muted">Pop: ${formatCompactNumber(anime.popularity)}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);">
            <strong>Studio:</strong> ${studiosHtml} &nbsp;•&nbsp; <strong>Genres:</strong> ${escapeHtml((anime.genres || []).join(', ') || '—')}
          </div>
          <div class="meta-row" style="gap:5px;">
            <span style="font-size:11.5px;color:var(--text-dim);font-weight:700;">AUDIO TRACKS:</span>
            <span class="badge badge-muted">JP Sub</span>
            ${dubInfo.langs.length
              ? dubInfo.langs.map(l => `<span class="badge ${l === 'EN' ? 'badge-cyan' : 'badge-purple'}">${escapeHtml(l)} Dub</span>`).join('')
              : '<span style="font-size:11.5px;color:var(--text-dim);">No dubbed VAs indexed on AniList</span>'}
          </div>
          ${keyStaff.length ? `
            <div class="meta-row" style="gap:6px;">
              <span style="font-size:11.5px;color:var(--text-dim);font-weight:700;">STAFF:</span>
              ${keyStaff.map(st => `<a class="badge badge-muted" href="./eclectic-lab.html?tab=auteur&amp;staff=${encodeURIComponent(st.name)}" title="Open in Auteur &amp; Staff Tree" style="text-decoration:none;"><strong style="color:var(--accent);">${escapeHtml(st.role)}:</strong>&nbsp;${escapeHtml(st.name)} ↗</a>`).join('')}
            </div>
          ` : ''}
          ${topTags.length ? `
            <div class="meta-row" style="gap:5px;">
              <span style="font-size:11.5px;color:var(--text-dim);font-weight:700;">TAGS:</span>
              ${topTags.map(t => `<a class="badge badge-accent" href="./vibe-graph.html?vibe=${encodeURIComponent(t)}" title="Explore #${escapeHtml(t)} in Taste Graph" style="text-decoration:none;">#${escapeHtml(t)}</a>`).join('')}
            </div>
          ` : ''}
          <p id="af-modal-synopsis" class="${isLongSynopsis ? 'synopsis-clamped' : ''}" style="margin:0;font-size:13px;color:#cbd5e1;white-space:pre-line;line-height:1.55;">
            ${escapeHtml(cleanSynopsis)}
          </p>
          ${isLongSynopsis ? `<button type="button" class="synopsis-toggle" id="af-synopsis-toggle">Read full synopsis ▾</button>` : ''}
          <div class="meta-row" style="margin-top:auto;">
            <a class="btn btn-primary btn-sm" href="./vibe-graph.html?seed=${anime.id}">Explore in Taste Graph</a>
            <a class="btn btn-cyan btn-sm" href="./eclectic-lab.html?tab=arithmetic&seed=${anime.id}">Send to Arithmetic</a>
            ${ytTrailerId ? `<button type="button" class="btn btn-sm" id="af-toggle-trailer">▶ Watch Official Trailer</button>` : ''}
            <a class="btn btn-sm" href="${justWatchUrl}" target="_blank" rel="noopener noreferrer">JustWatch US ↗</a>
            <a class="btn btn-sm" href="https://anilist.co/anime/${encodeURIComponent(anime.id)}" target="_blank" rel="noopener noreferrer">AniList ↗</a>
            ${anime.idMal ? `<a class="btn btn-sm" href="https://myanimelist.net/anime/${encodeURIComponent(anime.idMal)}" target="_blank" rel="noopener noreferrer">MAL ↗</a>` : ''}
          </div>
          <div id="af-trailer-slot"></div>
        </div>
      </div>

      <div class="detail-section">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <h4 style="margin:0;">Watchlist &amp; Personal Tracking</h4>
          <span id="af-autosave-badge" class="badge badge-muted" style="font-size:11px;">Changes auto-save on edit</span>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="af-wl-status">Status</label>
            <select id="af-wl-status" class="select">
              ${WATCHLIST_STATUSES.map(st => `<option value="${st}" ${curStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="af-wl-rating">Rating (0–10)</label>
            <select id="af-wl-rating" class="select">
              <option value="0">Unrated</option>
              ${[10,9,8,7,6,5,4,3,2,1].map(r => `<option value="${r}" ${curRating === r ? 'selected' : ''}>${r} / 10</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="af-wl-progress">Episodes Watched</label>
            <div style="display:flex;gap:6px;">
              <input id="af-wl-progress" type="number" min="0" max="${anime.episodes || 9999}" class="input input-full" value="${curProgress}">
              <button type="button" class="btn btn-sm" id="af-wl-inc" title="Increment episode">+1</button>
            </div>
          </div>
          <div class="form-field">
            <label for="af-wl-dub">Dub Classification Override</label>
            <select id="af-wl-dub" class="select">
              ${DUB_OPTIONS.map(d => `<option value="${d}" ${(ovr.dubOverride || '') === d ? 'selected' : ''}>${d || 'Auto (' + dubLabel + ')'}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="af-wl-dublag">Dub Episode Delay (Lag behind Sub)</label>
            <input id="af-wl-dublag" type="number" min="0" max="1500" class="input input-full" placeholder="Blank=unset, 0=Simuldub, 2=2w lag" value="${ovr.dubLag ?? ''}">
          </div>
          <div class="form-field">
            <label for="af-wl-dubday">Delayed Dub Release Day</label>
            <select id="af-wl-dubday" class="select">
              ${DAY_OPTS.map(o => `<option value="${o.v}" ${String(ovr.dubDay ?? '') === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}
            </select>
          </div>
        </div>
        <div style="font-size:11.5px;color:var(--text-dim);margin-top:6px;">
          Set <strong>Dub Episode Delay</strong> (e.g. <code>2</code> for a 2-week Crunchyroll delay, <code>4</code> for HIDIVE, or <code>0</code> for same-day Simuldub) to display both <strong>Sub Ep N</strong> and <strong>EN Dub Ep (N − lag)</strong> as separate tracks in Releases &amp; the 7-Day Schedule.
        </div>
        <div class="form-field" style="margin-top:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <label for="af-wl-notes" style="margin:0;">Personal Notes</label>
            <button type="button" class="btn btn-xs ${curBlurNotes ? 'btn-primary' : ''}" id="af-toggle-blur-notes" title="Blur personal notes to hide spoilers (hover or click to peek)">${curBlurNotes ? '👁️ Unblur Notes' : '🙈 Blur Spoilers'}</button>
          </div>
          <textarea id="af-wl-notes" class="textarea ${curBlurNotes ? 'spoiler-blurred' : ''}" placeholder="Thoughts, arc reminders, why you added it...">${escapeHtml(curNotes)}</textarea>
        </div>

        <div class="form-field" style="margin-top:10px;">
          <label>Custom Lists &amp; Personal Tags (3-Ep Rule, Watch w/ Partner, etc.)</label>
          <div class="pills-row" id="af-custom-tags-pills" style="margin-bottom:6px;"></div>
          <div style="display:flex;gap:6px;max-width:380px;">
            <input id="af-custom-tag-input" type="text" class="input input-full" style="padding:5px 9px;font-size:12px;" placeholder="Add custom collection tag (press Enter)...">
            <button type="button" class="btn btn-xs btn-cyan" id="af-add-custom-tag-btn">+ Add Tag</button>
          </div>
        </div>

        <div class="form-field" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
          <label>Episode Diary &amp; Mini-Ratings</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <input id="af-ep-diary-num" type="number" min="1" max="${anime.episodes || 9999}" class="input" style="width:74px;padding:5px 8px;font-size:12px;" value="${Math.max(1, curProgress || 1)}" aria-label="Episode number" title="Episode number">
            <select id="af-ep-diary-rating" class="select" style="padding:5px 8px;font-size:12px;" aria-label="Episode rating">
              <option value="0">No ★</option>
              ${[10,9,8,7,6,5,4,3,2,1].map(r => `<option value="${r}">★ ${r}/10</option>`).join('')}
            </select>
            <input id="af-ep-diary-note" type="text" class="input" style="flex:1;min-width:160px;padding:5px 9px;font-size:12px;" placeholder="Episode reaction (e.g. 'Insane sakuga in ep 4')...">
            <button type="button" class="btn btn-xs btn-emerald" id="af-ep-diary-add">+ Log Ep</button>
          </div>
          <div id="af-ep-diary-list" style="display:flex;flex-direction:column;gap:5px;max-height:150px;overflow-y:auto;"></div>
        </div>

        <div class="form-field" style="margin-top:10px;">
          <label>Custom Streaming Platform Overrides (for sparsely indexed services like OceanVeil)</label>
          <div class="pills-row" id="af-custom-platforms">
            ${PLATFORM_CONFIG.map(p => {
              const active = (ovr.customPlatforms || []).includes(p.id);
              return `<button type="button" class="pill ${active ? 'active' : ''}" data-pid="${p.id}">${escapeHtml(p.name)}</button>`;
            }).join('')}
            <button type="button" class="pill ${ovr.customFreeWithAds ? 'active' : ''}" id="af-custom-free-ads">★ Free w/ Ads</button>
          </div>
        </div>
      </div>

      <div class="detail-section" id="af-franchise-section">
        <h4>Franchise &amp; Chronological Watch Order</h4>
        <div id="af-franchise-area" style="font-size:12.5px;color:var(--text-muted);">
          <span class="spinner"></span> Mapping prequels, sequels, movies &amp; spin-offs...
        </div>
      </div>

      <div class="detail-section">
        <h4>Streaming, Filler Guide &amp; Multi-Source Metadata (Jikan · Kitsu · TVMaze · Wikipedia · TMDB US)</h4>
        <div id="af-multisrc-area" style="font-size:13px;color:var(--text-muted);">
          <span class="spinner"></span> Querying Jikan v4, Kitsu, TVMaze, Wikipedia${state.settings.tmdbKey ? ' &amp; TMDB US' : ''}...
        </div>
        ${anime.idMal ? `
          <div id="af-filler-slot" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
            <button type="button" class="btn btn-xs btn-cyan" id="af-load-filler-btn">📋 Load Episode &amp; Filler/Canon Guide (Jikan v4)</button>
          </div>
        ` : ''}
      </div>
    `;

    // Sticky modal footer so Watchlist actions are always 1 click away on laptop viewports
    if (footerEl) {
      footerEl.hidden = false;
      footerEl.innerHTML = `
        <button type="button" class="btn btn-emerald" id="af-wl-save">${wl ? 'Update Watchlist' : '+ Add to Watchlist'}</button>
        <button type="button" class="btn btn-sm" id="af-ovr-only">Save Platform/Dub Overrides Only</button>
        ${wl ? `<button type="button" class="btn btn-danger btn-sm" id="af-wl-remove" style="margin-left:auto;">Remove from Watchlist</button>` : ''}
      `;
    }

    const synToggle = bodyEl.querySelector('#af-synopsis-toggle');
    if (synToggle) {
      synToggle.addEventListener('click', () => {
        const p = bodyEl.querySelector('#af-modal-synopsis');
        const expanded = !p.classList.contains('synopsis-clamped');
        p.classList.toggle('synopsis-clamped', expanded);
        synToggle.textContent = expanded ? 'Read full synopsis ▾' : 'Show less ▴';
      });
    }

    // Wire official trailer toggle if available
    const trailerBtn = bodyEl.querySelector('#af-toggle-trailer');
    if (trailerBtn && ytTrailerId) {
      trailerBtn.addEventListener('click', () => {
        const slot = bodyEl.querySelector('#af-trailer-slot');
        if (slot.innerHTML) {
          slot.innerHTML = '';
          trailerBtn.textContent = '▶ Watch Official Trailer';
        } else {
          slot.innerHTML = `<div class="trailer-embed-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytTrailerId)}?autoplay=1" title="Official Trailer" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`;
          trailerBtn.textContent = '✕ Hide Trailer';
        }
      });
    }

    // Wire custom platform pills, custom tags, episode diary, spoiler blur & instant auto-save
    const customSet = new Set(ovr.customPlatforms || []);
    let customFree = Boolean(ovr.customFreeWithAds);
    let spoilerBlurNotes = curBlurNotes;
    const customTagSet = new Set(curCustomTags);
    const episodeNotesMap = { ...curEpNotes };
    let modalAutoSaveTimer = null;
    let pendingAutoSaveMode = null; // 'watchlist' | 'overrides'

    const readDubScheduleInputs = () => {
      const rawLag = bodyEl.querySelector('#af-wl-dublag')?.value.trim() ?? '';
      return {
        dubOverride: bodyEl.querySelector('#af-wl-dub').value,
        dubLag: rawLag === '' ? null : Math.max(0, Number(rawLag)),
        dubDay: bodyEl.querySelector('#af-wl-dubday')?.value ?? ''
      };
    };

    const readAllModalTrackingFields = () => ({
      status: bodyEl.querySelector('#af-wl-status')?.value || 'Plan to Watch',
      rating: Number(bodyEl.querySelector('#af-wl-rating')?.value) || 0,
      progress: Math.max(0, Number(bodyEl.querySelector('#af-wl-progress')?.value) || 0),
      notes: bodyEl.querySelector('#af-wl-notes')?.value ?? '',
      spoilerBlurNotes,
      customTags: Array.from(customTagSet),
      episodeNotes: { ...episodeNotesMap },
      ...readDubScheduleInputs(),
      customPlatforms: Array.from(customSet),
      customFreeWithAds: customFree
    });

    const markAutoSavedBadge = (labelText = '✓ Auto-saved') => {
      const badge = bodyEl.querySelector('#af-autosave-badge');
      if (badge) {
        badge.className = 'badge badge-emerald';
        badge.textContent = labelText;
      }
      const saveBtn = backdrop.querySelector('#af-wl-save');
      if (saveBtn && getState().watchlist[anime.id]) {
        saveBtn.textContent = '✓ Saved in Watchlist';
      }
    };

    const syncModalHeroDubBadge = () => {
      const heroDubBadge = bodyEl.querySelector('#af-modal-dub-badge');
      if (heroDubBadge) {
        heroDubBadge.textContent = classifyDub(anime);
      }
    };

    const persistModalChangesNow = (mode = 'watchlist') => {
      if (modalAutoSaveTimer) {
        clearTimeout(modalAutoSaveTimer);
        modalAutoSaveTimer = null;
      }
      pendingAutoSaveMode = null;
      if (!bodyEl.querySelector('#af-wl-status')) return;
      const fields = readAllModalTrackingFields();
      const inWl = Boolean(getState().watchlist[anime.id]);
      if (mode === 'watchlist' || inWl) {
        upsertWatchlistItem(anime, fields);
        markAutoSavedBadge('✓ Auto-saved to Watchlist');
      } else {
        updateOverrides(anime.id, fields);
        markAutoSavedBadge('✓ Overrides auto-saved');
      }
      syncModalHeroDubBadge();
    };

    const scheduleModalAutoSave = (mode = 'watchlist', immediate = false) => {
      if (pendingAutoSaveMode !== 'watchlist') {
        pendingAutoSaveMode = mode;
      }
      if (immediate) {
        persistModalChangesNow(pendingAutoSaveMode);
        return;
      }
      const badge = bodyEl.querySelector('#af-autosave-badge');
      if (badge) {
        badge.className = 'badge badge-cyan';
        badge.textContent = 'Saving...';
      }
      if (modalAutoSaveTimer) clearTimeout(modalAutoSaveTimer);
      modalAutoSaveTimer = setTimeout(() => {
        persistModalChangesNow(pendingAutoSaveMode || mode);
      }, 250);
    };

    activeModalFlushFn = () => {
      if (modalAutoSaveTimer || pendingAutoSaveMode) {
        persistModalChangesNow(pendingAutoSaveMode || 'watchlist');
      }
    };

    bodyEl.querySelectorAll('#af-custom-platforms [data-pid]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.pid;
        if (customSet.has(pid)) { customSet.delete(pid); btn.classList.remove('active'); }
        else { customSet.add(pid); btn.classList.add('active'); }
        scheduleModalAutoSave('overrides', true);
      });
    });
    const freeBtn = bodyEl.querySelector('#af-custom-free-ads');
    freeBtn.addEventListener('click', () => {
      customFree = !customFree;
      freeBtn.classList.toggle('active', customFree);
      scheduleModalAutoSave('overrides', true);
    });

    bodyEl.querySelector('#af-wl-inc').addEventListener('click', () => {
      const inp = bodyEl.querySelector('#af-wl-progress');
      inp.value = String((Number(inp.value) || 0) + 1);
      scheduleModalAutoSave('watchlist', true);
    });

    // Attach instant auto-save listeners to all personal tracking & dub/schedule inputs
    ['#af-wl-status', '#af-wl-rating'].forEach(sel => {
      bodyEl.querySelector(sel)?.addEventListener('change', () => scheduleModalAutoSave('watchlist', true));
    });
    const dubSelect = bodyEl.querySelector('#af-wl-dub');
    const lagInput = bodyEl.querySelector('#af-wl-dublag');
    const dubDaySelect = bodyEl.querySelector('#af-wl-dubday');

    if (dubSelect) {
      dubSelect.addEventListener('change', () => {
        if (dubSelect.value === 'Simuldub' && lagInput) {
          lagInput.value = '0';
          if (dubDaySelect) dubDaySelect.value = '';
        } else if (dubSelect.value === 'Sub Only' && lagInput) {
          lagInput.value = '';
          if (dubDaySelect) dubDaySelect.value = '';
        }
        scheduleModalAutoSave('overrides', true);
      });
    }
    if (dubDaySelect) {
      dubDaySelect.addEventListener('change', () => scheduleModalAutoSave('overrides', true));
    }
    const progInput = bodyEl.querySelector('#af-wl-progress');
    if (progInput) {
      progInput.addEventListener('input', () => scheduleModalAutoSave('watchlist', false));
      progInput.addEventListener('change', () => scheduleModalAutoSave('watchlist', true));
    }
    const notesInput = bodyEl.querySelector('#af-wl-notes');
    if (notesInput) {
      notesInput.addEventListener('input', () => scheduleModalAutoSave('watchlist', false));
      notesInput.addEventListener('blur', () => { if (modalAutoSaveTimer) persistModalChangesNow('watchlist'); });
    }
    const blurToggleBtn = bodyEl.querySelector('#af-toggle-blur-notes');
    if (blurToggleBtn && notesInput) {
      blurToggleBtn.addEventListener('click', () => {
        spoilerBlurNotes = !spoilerBlurNotes;
        notesInput.classList.toggle('spoiler-blurred', spoilerBlurNotes);
        blurToggleBtn.classList.toggle('btn-primary', spoilerBlurNotes);
        blurToggleBtn.textContent = spoilerBlurNotes ? '👁️ Unblur Notes' : '🙈 Blur Spoilers';
        scheduleModalAutoSave('watchlist', true);
      });
    }

    // Custom Tags & Collections wiring
    const renderModalCustomTags = () => {
      const host = bodyEl.querySelector('#af-custom-tags-pills');
      if (!host) return;
      const allTags = Array.from(new Set([...PRESET_CUSTOM_TAGS, ...customTagSet]));
      host.innerHTML = allTags.map(t => {
        const act = customTagSet.has(t);
        return `<button type="button" class="pill ${act ? 'active' : ''}" data-ctag="${escapeHtml(t)}">${act ? '✓ ' : '+ '}${escapeHtml(t)}</button>`;
      }).join('');
      host.querySelectorAll('[data-ctag]').forEach(btn => {
        btn.addEventListener('click', () => {
          const tag = btn.dataset.ctag;
          if (customTagSet.has(tag)) customTagSet.delete(tag);
          else customTagSet.add(tag);
          renderModalCustomTags();
          scheduleModalAutoSave('watchlist', true);
        });
      });
    };
    renderModalCustomTags();

    const addCustomTagFromInput = () => {
      const inp = bodyEl.querySelector('#af-custom-tag-input');
      const val = inp?.value.trim();
      if (!val) return;
      customTagSet.add(val);
      inp.value = '';
      renderModalCustomTags();
      scheduleModalAutoSave('watchlist', true);
    };
    bodyEl.querySelector('#af-add-custom-tag-btn')?.addEventListener('click', addCustomTagFromInput);
    bodyEl.querySelector('#af-custom-tag-input')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); addCustomTagFromInput(); }
    });

    // Episode Diary wiring
    const renderModalEpisodeDiary = () => {
      const host = bodyEl.querySelector('#af-ep-diary-list');
      if (!host) return;
      const entries = Object.entries(episodeNotesMap)
        .map(([k, v]) => ({ ep: Number(k), ...v }))
        .filter(e => e.ep > 0)
        .sort((a, b) => b.ep - a.ep);
      if (!entries.length) {
        host.innerHTML = `<div style="font-size:11.5px;color:var(--text-dim);">No episode reactions logged yet. Rate or jot a note for any episode above.</div>`;
        return;
      }
      host.innerHTML = entries.map(e => `
        <div class="ep-diary-row">
          <span class="badge badge-accent">Ep ${e.ep}</span>
          ${e.rating ? `<span class="badge badge-amber">★ ${e.rating}/10</span>` : ''}
          <span style="flex:1;font-size:12px;color:#cbd5e1;min-width:0;">${escapeHtml(e.note || '(Rated)')}</span>
          <button type="button" class="btn btn-xs" data-del-ep="${e.ep}" title="Delete episode log" style="padding:2px 6px;">✕</button>
        </div>
      `).join('');
      host.querySelectorAll('[data-del-ep]').forEach(btn => {
        btn.addEventListener('click', () => {
          delete episodeNotesMap[Number(btn.dataset.delEp)];
          renderModalEpisodeDiary();
          scheduleModalAutoSave('watchlist', true);
        });
      });
    };
    renderModalEpisodeDiary();

    const addEpisodeDiaryEntry = () => {
      const numEl = bodyEl.querySelector('#af-ep-diary-num');
      const ratEl = bodyEl.querySelector('#af-ep-diary-rating');
      const noteEl = bodyEl.querySelector('#af-ep-diary-note');
      const ep = Math.max(1, Number(numEl?.value) || 1);
      const rating = Number(ratEl?.value) || 0;
      const note = (noteEl?.value || '').trim();
      if (!rating && !note) return toast('Enter an episode rating or reaction note first.', 'warn');
      episodeNotesMap[ep] = { rating, note, updatedAt: Date.now() };
      if (noteEl) noteEl.value = '';
      if (ratEl) ratEl.value = '0';
      if (numEl) numEl.value = String(ep + 1);
      renderModalEpisodeDiary();
      scheduleModalAutoSave('watchlist', true);
    };
    bodyEl.querySelector('#af-ep-diary-add')?.addEventListener('click', addEpisodeDiaryEntry);
    bodyEl.querySelector('#af-ep-diary-note')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); addEpisodeDiaryEntry(); }
    });
    if (lagInput) {
      const syncDubClassificationFromLag = (immediate) => {
        const raw = lagInput.value.trim();
        if (raw !== '') {
          const n = Math.max(0, Number(raw));
          if (n === 0) {
            if (dubSelect) dubSelect.value = 'Simuldub';
            if (dubDaySelect) dubDaySelect.value = '';
          } else if (n > 0 && dubSelect && (dubSelect.value === '' || dubSelect.value === 'Simuldub' || dubSelect.value === 'Sub Only')) {
            dubSelect.value = 'Staggered Dub';
          }
        }
        scheduleModalAutoSave('overrides', immediate);
      };
      lagInput.addEventListener('input', () => syncDubClassificationFromLag(false));
      lagInput.addEventListener('change', () => syncDubClassificationFromLag(true));
    }

    backdrop.querySelector('#af-wl-save').addEventListener('click', () => {
      persistModalChangesNow('watchlist');
      toast(`Saved "${title}" to Watchlist.`, 'success');
      closeDetailModal();
    });

    backdrop.querySelector('#af-ovr-only').addEventListener('click', () => {
      persistModalChangesNow('overrides');
      toast(`Saved streaming & dub track overrides for "${title}".`, 'success');
    });

    const remBtn = backdrop.querySelector('#af-wl-remove');
    if (remBtn) {
      remBtn.addEventListener('click', () => {
        if (modalAutoSaveTimer) {
          clearTimeout(modalAutoSaveTimer);
          modalAutoSaveTimer = null;
        }
        pendingAutoSaveMode = null;
        activeModalFlushFn = null;
        removeWatchlistItem(anime.id);
        toast(`Removed "${title}" from Watchlist.`, 'warn');
        closeDetailModal();
      });
    }

    // Load Franchise Timeline, Multi-Source metadata & optional Filler Guide in parallel
    const loadFillerGuide = async (page = 1) => {
      const slot = bodyEl.querySelector('#af-filler-slot');
      if (!slot || !anime.idMal) return;
      slot.innerHTML = `<div style="font-size:12px;color:var(--text-muted);"><span class="spinner"></span> Fetching Jikan v4 episode &amp; filler flags (page ${page})...</div>`;
      const epData = await fetchJikanEpisodes(anime.idMal, page);
      if (!activeModalAnime || activeModalAnime.id !== anime.id) return;
      if (!epData || !epData.episodes.length) {
        slot.innerHTML = `<div style="font-size:12px;color:var(--text-dim);">No episode-level filler metadata indexed on MAL/Jikan for this title yet.</div>`;
        return;
      }
      const skipList = epData.fillerNumbers.length
        ? `<span class="badge badge-amber" title="Non-canon filler episodes on this page">Skip Filler: Ep ${epData.fillerNumbers.slice(0, 14).join(', ')}${epData.fillerNumbers.length > 14 ? '…' : ''}</span>`
        : `<span class="badge badge-emerald">✓ 0 Filler on Page ${page} (All Canon)</span>`;
      slot.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div class="meta-row" style="gap:6px;">
            <strong style="font-size:12px;color:var(--text);">Episode &amp; Filler Guide (Page ${page}):</strong>
            <span class="badge badge-muted">${epData.canonCount} Canon</span>
            ${epData.fillerCount ? `<span class="badge badge-amber">${epData.fillerCount} Filler</span>` : ''}
            ${epData.recapCount ? `<span class="badge badge-purple">${epData.recapCount} Recap</span>` : ''}
            ${skipList}
          </div>
          <div class="meta-row" style="gap:4px;">
            ${page > 1 ? `<button type="button" class="btn btn-xs" id="af-filler-prev">‹ Prev</button>` : ''}
            ${epData.hasNextPage ? `<button type="button" class="btn btn-xs btn-cyan" id="af-filler-next">Next 100 ›</button>` : ''}
          </div>
        </div>
        <div class="filler-ep-list">
          ${epData.episodes.map(e => `
            <div class="filler-ep-row ${e.filler ? 'is-filler' : e.recap ? 'is-recap' : ''}">
              <span class="badge badge-muted" style="min-width:44px;justify-content:center;">Ep ${e.number}</span>
              <span style="flex:1;font-size:12px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${escapeHtml(e.title)}">${escapeHtml(e.title)}</span>
              ${e.filler ? '<span class="badge badge-amber">FILLER</span>' : e.recap ? '<span class="badge badge-purple">RECAP</span>' : '<span class="badge badge-emerald">CANON</span>'}
            </div>
          `).join('')}
        </div>
      `;
      slot.querySelector('#af-filler-prev')?.addEventListener('click', () => loadFillerGuide(page - 1));
      slot.querySelector('#af-filler-next')?.addEventListener('click', () => loadFillerGuide(page + 1));
    };

    bodyEl.querySelector('#af-load-filler-btn')?.addEventListener('click', () => loadFillerGuide(1));
    // Auto-load filler guide for long-running shows (>= 20 eps or ongoing unknown length)
    if (anime.idMal && (anime.episodes == null || anime.episodes >= 20)) {
      loadFillerGuide(1);
    }

    // Load Franchise Watch Order Timeline asynchronously
    fetchFranchiseRelations(anime.id).then(async (rels) => {
      if (!activeModalAnime || activeModalAnime.id !== anime.id) return;
      const host = bodyEl.querySelector('#af-franchise-area');
      const sec = bodyEl.querySelector('#af-franchise-section');
      if (!host) return;
      if (!rels.length) {
        if (sec) sec.hidden = true;
        return;
      }
      await translateForeignTitlesBatch(rels.map(r => r.anime));
      if (!activeModalAnime || activeModalAnime.id !== anime.id) return;
      const wlNow = getState().watchlist;
      const relLabel = {
        PREQUEL: '← Prequel',
        PARENT: '↑ Parent Story',
        SEQUEL: 'Sequel →',
        SIDE_STORY: 'Side Story',
        SPIN_OFF: 'Spin-off',
        ALTERNATIVE: 'Alternative',
        SUMMARY: 'Recap'
      };
      const pre = rels.filter(r => r.relationType === 'PREQUEL' || r.relationType === 'PARENT');
      const post = rels.filter(r => r.relationType !== 'PREQUEL' && r.relationType !== 'PARENT');
      const renderRelCard = (r) => {
        const a = r.anime;
        const st = wlNow[a.id]?.status || '';
        return `
          <button type="button" class="franchise-node" data-rel-id="${a.id}" title="Open ${escapeHtml(getDisplayTitle(a))}">
            <img src="${escapeHtml(getCover(a))}" alt="" loading="lazy">
            <div style="min-width:0;text-align:left;">
              <div style="font-size:10px;font-weight:800;color:var(--cyan);text-transform:uppercase;">${escapeHtml(relLabel[r.relationType] || r.relationType)}</div>
              <div style="font-size:12px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px;">${escapeHtml(getDisplayTitle(a))}</div>
              <div style="font-size:10.5px;color:var(--text-dim);">${escapeHtml(a.format || '')} ${a.seasonYear || ''} ${a.episodes ? '· ' + a.episodes + 'ep' : ''}</div>
              ${st ? `<span class="badge badge-emerald" style="margin-top:3px;font-size:10px;">${escapeHtml(st)}</span>` : ''}
            </div>
          </button>
        `;
      };
      const currentNode = `
        <div class="franchise-node current">
          <img src="${escapeHtml(cover)}" alt="">
          <div style="min-width:0;text-align:left;">
            <div style="font-size:10px;font-weight:800;color:var(--amber);text-transform:uppercase;">★ Viewing Now</div>
            <div style="font-size:12px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px;">${escapeHtml(title)}</div>
            <div style="font-size:10.5px;color:var(--text-dim);">${escapeHtml(anime.format || '')} ${anime.seasonYear || ''}</div>
          </div>
        </div>
      `;
      host.innerHTML = `<div class="franchise-strip">${pre.map(renderRelCard).join('')}${currentNode}${post.map(renderRelCard).join('')}</div>`;
      host.querySelectorAll('[data-rel-id]').forEach(btn => {
        btn.addEventListener('click', () => openDetailModal(Number(btn.dataset.relId)));
      });
    });

    // Load Multi-Source metadata in parallel
    try {
      const multi = await fetchMultiSourceDetails(anime);
      if (!activeModalAnime || activeModalAnime.id !== anime.id) return;
      const area = bodyEl.querySelector('#af-multisrc-area');
      const extraStreamNames = [
        ...(multi.jikan?.streaming || []).map(s => s.name),
        ...(multi.tmdb?.flatrate || []),
        ...(multi.tmdb?.ads || []),
        ...(multi.tmdb?.free || [])
      ];
      const mergedPlatforms = detectPlatforms(anime, extraStreamNames);
      const streamLinks = getStreamingLinks(anime, multi.jikan?.streaming || []);

      area.innerHTML = `
        <div class="meta-row" style="margin-bottom:12px;">
          <strong style="color:var(--text);">Where to Watch:</strong>
          ${streamLinks.length
            ? streamLinks.map(s => `<a class="stream-link-chip" href="${escapeHtml(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer" style="border-color:${s.color};color:${s.color};">${escapeHtml(s.name)} ↗</a>`).join('')
            : mergedPlatforms.length
              ? mergedPlatforms.map(p => `<span class="platform-tag" style="border-color:${p.color};color:${p.color};">${escapeHtml(p.name)}${p.freeWithAds ? ' (Free)' : ''}</span>`).join('')
              : '<span class="badge badge-muted">No direct links listed — check JustWatch US above or set custom overrides</span>'}
        </div>
        <div class="grid-2" style="gap:10px;margin-bottom:12px;">
          <div class="panel" style="padding:10px;">
            <div style="font-size:11px;color:var(--text-dim);text-transform:uppercase;">Jikan (MAL v4)</div>
            <div style="font-weight:700;color:var(--text);margin-top:3px;">
              ${multi.jikan ? `Score ${multi.jikan.score ?? '—'} · Rank #${multi.jikan.rank ?? '—'}` : 'Not indexed / rate-limited'}
            </div>
            ${multi.jikan?.rating ? `<div style="font-size:11.5px;">${escapeHtml(multi.jikan.rating)}</div>` : ''}
          </div>
          <div class="panel" style="padding:10px;">
            <div style="font-size:11px;color:var(--text-dim);text-transform:uppercase;">Verified Cross-DB Scores</div>
            <div style="font-size:12.5px;color:var(--text);margin-top:3px;">
              Kitsu: ${multi.kitsu?.rating ? `<a href="${escapeHtml(safeUrl(multi.kitsu.url))}" target="_blank" rel="noopener noreferrer">${multi.kitsu.rating}%</a>` : '—'} ·
              TVMaze: ${multi.tvmaze?.rating ? `<a href="${escapeHtml(safeUrl(multi.tvmaze.url))}" target="_blank" rel="noopener noreferrer">${multi.tvmaze.rating}</a>` : '—'}
              ${multi.shikimori?.url ? ` · <a href="${escapeHtml(safeUrl(multi.shikimori.url))}" target="_blank" rel="noopener noreferrer">Shikimori ↗</a>` : ''}
            </div>
            ${multi.tvmaze?.network ? `<div style="font-size:11.5px;">Network: ${escapeHtml(multi.tvmaze.network)}</div>` : ''}
          </div>
        </div>
        ${multi.tmdb ? `
          <div class="panel" style="padding:10px;margin-bottom:12px;">
            <div style="font-size:11px;color:var(--cyan);text-transform:uppercase;">TMDB US Watch Providers (JustWatch)</div>
            <div style="font-size:12.5px;color:var(--text);margin-top:4px;">
              <strong>Stream:</strong> ${escapeHtml(multi.tmdb.flatrate.join(', ') || '—')} &nbsp;|&nbsp;
              <strong>Free/Ads:</strong> ${escapeHtml([...multi.tmdb.free, ...multi.tmdb.ads].join(', ') || '—')}
            </div>
          </div>
        ` : ''}
        ${multi.wikipedia ? `
          <div class="panel" style="padding:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <span style="font-size:11px;color:var(--purple);text-transform:uppercase;">Wikipedia Extract</span>
              <a href="${escapeHtml(safeUrl(multi.wikipedia.url))}" target="_blank" rel="noopener noreferrer" style="font-size:11.5px;">Read article ↗</a>
            </div>
            <p style="margin:0;font-size:12.5px;color:#cbd5e1;">${escapeHtml(multi.wikipedia.extract)}</p>
          </div>
        ` : '<div style="font-size:12px;color:var(--text-dim);">No verified English Wikipedia summary matched.</div>'}
      `;
    } catch (err) {
      const area = bodyEl.querySelector('#af-multisrc-area');
      if (area) area.textContent = 'Multi-source enrichment partially unavailable right now.';
    }
  }

  // Export unified API
  global.AnimeFinderCore = {
    STATE_KEY,
    DB_NAME,
    GIST_FILENAME,
    TTL_DYNAMIC,
    TTL_STABLE,
    WATCHLIST_STATUSES,
    DUB_OPTIONS,
    PRESET_CUSTOM_TAGS,
    PLATFORM_CONFIG,
    PLATFORM_BY_ID,
    MEDIA_CARD_FIELDS,
    formatSourceLabel,
    getTopSubgenreTags,
    getKeyStaff,
    isSequelOrRecap,
    getPremiereInfo,
    UPCOMING_BUCKETS,
    classifyUpcomingHorizon,
    formatDurationMinutes,
    getRuntimeInfo,
    getCatchUpInfo,
    computeWatchStats,
    fetchWatchlistLiveStatus,
    fetchFranchiseRelations,
    fetchJikanEpisodes,
    generateScheduleIcs,
    downloadTextFile,
    escapeHtml,
    stripHtml,
    safeUrl,
    getTitleInfo,
    getDisplayTitle,
    translateForeignTitlesBatch,
    getCover,
    normalizeStatus,
    formatCompactNumber,
    formatRelativeCountdown,
    toast,
    encodeBase64Utf8,
    decodeBase64Utf8,
    cacheGet,
    cacheSet,
    vectorGet,
    vectorSet,
    cacheStats,
    cacheClear,
    getState,
    saveState,
    onStateChange,
    onSyncStatus,
    upsertWatchlistItem,
    removeWatchlistItem,
    recordTasteDismiss,
    undoTasteDismiss,
    setTasteFeatureBoost,
    resetTasteOverrides,
    updateOverrides,
    updateSettings,
    mergeRemotePayload,
    buildPortableSyncPayload,
    gistPull,
    gistPush,
    gistCreateNew,
    gistConnectAndSetup,
    gistDisconnect,
    generateSyncCode,
    applySyncCode,
    detectPlatforms,
    getStreamingLinks,
    isFreeWithAds,
    classifyDub,
    getDubLanguages,
    getDubTrackInfo,
    verifyDubStatusBatch,
    anilistQuery,
    fetchAnimeById,
    searchAnimeQuick,
    getTaxonomy,
    parseVibePrompt,
    fetchVibeCandidates,
    importAniListWatchlist,
    fetchWikipediaSummary,
    fetchTmdbUsProviders,
    fetchMultiSourceDetails,
    mountNav,
    openDetailModal,
    closeDetailModal
  };
})(window);
