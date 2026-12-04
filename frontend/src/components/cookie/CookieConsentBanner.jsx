import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../contexts/ThemeContext';
import { useCookieConsent } from '../../contexts/CookieConsentContext';
import { normalizeChatLang } from '../../utils/chatLanguage';
import '../../styles/landing.css';

const ShieldCheckIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const CookieConsentBanner = () => {
  const { isBannerOpen, acceptAll, rejectNonEssential, openCookieSettings } = useCookieConsent();
  const { isDarkMode } = useTheme();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  if (!isBannerOpen) return null;

  const isUr = normalizeChatLang(i18n.language) === 'ur';

  return (
    <div
      role="region"
      aria-label={t('cookieBanner.ariaLabel')}
      className="tmb"
      data-theme={isDarkMode ? 'dark' : 'light'}
      dir={isUr ? 'rtl' : 'ltr'}
    >
      <div className="tmb-card">
        <div className="tmb-inner">
          <div className="tmb-copy">
            <div className="tmb-head">
              <span className="tmb-mark">
                <ShieldCheckIcon />
              </span>
              <h4 className="tmb-title">{t('cookieBanner.title')}</h4>
            </div>

            <p className="tmb-p">{t('cookieBanner.p1')}</p>
            <p className="tmb-p">{t('cookieBanner.p2')}</p>
            <p className="tmb-p">
              {t('cookieBanner.learnMorePrefix')}
              <button
                type="button"
                onClick={() => navigate('/policies?tab=privacy-policy')}
                className="tmb-link"
              >
                {t('cookieBanner.privacy')}
              </button>
              {t('cookieBanner.and')}
              <button
                type="button"
                onClick={() => navigate('/policies?tab=cookie-policy')}
                className="tmb-link"
              >
                {t('cookieBanner.cookie')}
              </button>
              {t('cookieBanner.suffix')}
            </p>
          </div>

          <div className="tmb-actions">
            <button
              type="button"
              onClick={openCookieSettings}
              className="tmb-btn tmb-btn-out"
            >
              {t('cookieBanner.customize')}
            </button>
            <button
              type="button"
              onClick={rejectNonEssential}
              className="tmb-btn tmb-btn-sec"
            >
              {t('cookieBanner.essential')}
            </button>
            <button
              type="button"
              onClick={acceptAll}
              className="tmb-btn tmb-btn-pri"
            >
              {t('cookieBanner.accept')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
