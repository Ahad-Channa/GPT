export const CHAT_LANG_KEY = 'chatLang';
export const CHAT_LANG_COOKIE_MAX_AGE = 365 * 24 * 60 * 60; // 1 year in seconds

export const LANGUAGES = [
  { code: 'en', label: 'English', flag: '/coins/EN.png', alt: 'English Flag', triggerAlt: 'EN Flag' },
  { code: 'de', label: 'Deutsch', flag: '/coins/DE.svg', alt: 'German Flag', triggerAlt: 'DE Flag' },
  { code: 'fr', label: 'Français', flag: '/coins/FR.svg', alt: 'French Flag', triggerAlt: 'FR Flag' },
  { code: 'es', label: 'Español', flag: '/coins/ES.svg', alt: 'Spanish Flag', triggerAlt: 'ES Flag' },
  { code: 'pt', label: 'Português', flag: '/coins/PT.svg', alt: 'Portuguese Flag', triggerAlt: 'PT Flag' },
  { code: 'it', label: 'Italiano', flag: '/coins/IT.svg', alt: 'Italian Flag', triggerAlt: 'IT Flag' },
  { code: 'tr', label: 'Türkçe', flag: '/coins/TR.svg', alt: 'Turkish Flag', triggerAlt: 'TR Flag' },
  { code: 'pl', label: 'Polski', flag: '/coins/PL.svg', alt: 'Polish Flag', triggerAlt: 'PL Flag' },
  { code: 'ru', label: 'Русский', flag: '/coins/RU.svg', alt: 'Russian Flag', triggerAlt: 'RU Flag' },
  { code: 'ur', label: 'Urdu (اردو)', flag: '/coins/PK.svg', alt: 'Urdu Flag', triggerAlt: 'UR Flag' },
];

const SUPPORTED_CODES = new Set(LANGUAGES.map((l) => l.code));

const DATE_LOCALES = {
  en: 'en-US',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  pt: 'pt-PT',
  it: 'it-IT',
  tr: 'tr-TR',
  pl: 'pl-PL',
  ru: 'ru-RU',
  ur: 'ur-PK',
};

export const normalizeChatLang = (lang) => {
  if (typeof lang !== 'string') return 'en';
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_CODES.has(base) ? base : 'en';
};

export const getChatDateLocale = (lang) => DATE_LOCALES[normalizeChatLang(lang)] || 'en-US';

const readCookieValue = (name) => {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
};

export const getStoredChatLang = (hasFunctionalConsent) => {
  if (typeof window === 'undefined' || !hasFunctionalConsent) return 'en';
  const fromCookie = readCookieValue(CHAT_LANG_KEY);
  const fromStorage = localStorage.getItem(CHAT_LANG_KEY);
  return normalizeChatLang(fromCookie || fromStorage || 'en');
};

export const persistChatLang = (lang) => {
  const normalized = normalizeChatLang(lang);
  if (typeof window === 'undefined') return normalized;
  window.__taskmintChatLang = normalized;
  localStorage.setItem(CHAT_LANG_KEY, normalized);
  document.cookie = `${CHAT_LANG_KEY}=${normalized}; max-age=${CHAT_LANG_COOKIE_MAX_AGE}; path=/; SameSite=Lax`;
  return normalized;
};

export const clearChatLang = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(CHAT_LANG_KEY);
  document.cookie = `${CHAT_LANG_KEY}=; max-age=0; path=/; SameSite=Lax`;
};
