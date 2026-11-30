const CHAT_LANGUAGES = ['en', 'de', 'fr', 'es', 'pt', 'it', 'tr', 'pl', 'ru', 'ur'];

const normalizeChatLanguage = (lang) => {
  if (typeof lang !== 'string') return 'en';
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return CHAT_LANGUAGES.includes(base) ? base : 'en';
};

const getChatRoomName = (lang) => `chat:${normalizeChatLanguage(lang)}`;

const buildChatLanguageFilter = (lang) => {
  const normalized = normalizeChatLanguage(lang);
  if (normalized === 'en') {
    return {
      $or: [
        { language: 'en' },
        { language: { $exists: false } },
        { language: null },
      ],
    };
  }
  return { language: normalized };
};

module.exports = {
  CHAT_LANGUAGES,
  normalizeChatLanguage,
  getChatRoomName,
  buildChatLanguageFilter,
};
