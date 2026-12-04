import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { normalizeChatLang } from '../utils/chatLanguage';
import '../styles/landing.css';

const ShieldIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const LogOutIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);

const TwoFactorOverlay = () => {
  const { t, i18n } = useTranslation();
  const { isDarkMode } = useTheme();
  const { verify2FA, logout, mongoUser } = useAuth();

  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const isUr = normalizeChatLang(i18n.language) === 'ur';

  useEffect(() => {
    document.documentElement.classList.add('tma-lock');
    return () => {
      document.documentElement.classList.remove('tma-lock');
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (code.length !== 6 || isNaN(code)) {
      const msg = t('auth.enterValid2FACode', 'Please enter a valid 6-digit code.');
      setHasError(true);
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);
    setHasError(false);
    const result = await verify2FA(code);
    setLoading(false);

    if (result.success) {
      toast.success(t('auth.authenticatedSuccess', 'Authenticated successfully!'));
    } else {
      const msg = result.error || t('auth.invalid2FACode', 'Invalid 2FA code.');
      setHasError(true);
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      window.location.href = '/';
    } catch (_) {
      toast.error(t('auth.failedToLogout', 'Failed to log out.'));
    }
  };

  return (
    <div
      className="tma tma-2fa"
      data-open="on"
      data-theme={isDarkMode ? 'dark' : 'light'}
      dir={isUr ? 'rtl' : 'ltr'}
    >
      <div className="tma-shade" />
      <div className="tma-card" role="dialog" aria-modal="true" aria-labelledby="tma-t-2fa">
        <div className="tma-grab" aria-hidden="true" />

        <section className="tma-view" data-view="2fa" data-on="on">
          <div className="tma-mark" aria-hidden="true">
            <ShieldIcon />
          </div>
          <h2 className="tma-h" id="tma-t-2fa">
            {t('twoFactor.title', '2-Factor Verification')}
          </h2>
          <p className="tma-sub">
            {t('twoFactor.subtitle', 'Enter the 6-digit code from your authenticator app to access your account')}
            {mongoUser?.displayName ? ` (${mongoUser.displayName})` : ''}.
          </p>

          <form className="tma-form" onSubmit={handleSubmit} noValidate>
            <div className="tma-f" data-f="code" data-err={hasError ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-2fa-code">
                {t('twoFactor.codeLabel', 'Authentication code')}
              </label>
              <div className="tma-in">
                <input
                  id="tma-2fa-code"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="tma-otp"
                  placeholder="000000"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, ''));
                    if (hasError) setHasError(false);
                  }}
                  disabled={loading}
                  autoFocus
                  required
                />
              </div>
              <div className="tma-e" role="alert">
                {errorMessage || t('auth.enterValid2FACode', 'Please enter a valid 6-digit code.')}
              </div>
            </div>

            <button className="tma-btn" type="submit" data-busy={loading ? 'on' : 'off'} disabled={loading}>
              <span>{t('twoFactor.verifyContinue', 'Verify & Continue')}</span>
              <i className="tma-spin" aria-hidden="true" />
            </button>
          </form>

          <p className="tma-foot">
            <button type="button" onClick={handleLogout} className="tma-logout-btn">
              <LogOutIcon />
              <span>{t('nav.logout', 'Log Out')}</span>
            </button>
          </p>
        </section>
      </div>
    </div>
  );
};

export default TwoFactorOverlay;
