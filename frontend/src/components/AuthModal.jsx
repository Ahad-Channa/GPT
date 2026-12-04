import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { normalizeChatLang } from '../utils/chatLanguage';
import '../styles/landing.css';

const Icons = {
  mark: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="m8 12 3 3 5-6" />
    </svg>
  ),
  x: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  user: (
    <svg className="tma-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  ),
  mail: (
    <svg className="tma-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  ),
  lock: (
    <svg className="tma-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="10" width="16" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  ),
  eye: (
    <>
      <svg className="on" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      <svg className="off" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17.6 17.6 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      </svg>
    </>
  ),
  tick: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12 5 5 9-10" />
    </svg>
  ),
  key: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" />
      <path d="m10.8 12.2 8.7-8.7M17 6l2.5 2.5M14.5 8.5 17 11" />
    </svg>
  ),
  user2: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10" cy="8" r="4" />
      <path d="M3 21a7 7 0 0 1 14 0M19 8v6M16 11h6" />
    </svg>
  ),
  send: (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
      <circle cx="19" cy="6" r="3.2" fill="currentColor" stroke="none" />
    </svg>
  ),
  google: (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  ),
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function AuthModal({ isOpen, onClose, initialTab = 'login' }) {
  const { isDarkMode } = useTheme();
  const { t, i18n } = useTranslation();
  const { loginWithGoogle, loginWithEmail, registerWithEmail, resetPassword } = useAuth();
  const navigate = useNavigate();
  const isUr = normalizeChatLang(i18n.language) === 'ur';

  const [tab, setTab] = useState(initialTab); // 'login' | 'register' | 'forgot' | 'sent'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [sentEmail, setSentEmail] = useState('');
  const [resentActive, setResentActive] = useState(false);

  const cardRef = useRef(null);
  const resentTimerRef = useRef(0);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setEmail('');
      setPassword('');
      setUsername('');
      setShowPassword(false);
      setAgreeTerms(true);
      setErrors({});
      setResentActive(false);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    document.documentElement.classList.add('tma-lock');
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.classList.remove('tma-lock');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => () => clearTimeout(resentTimerRef.current), []);

  const handleClose = () => {
    if (/^#(login|register|forgot)$/.test(window.location.hash)) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    onClose();
  };

  const switchView = (nextTab) => {
    setErrors({});
    setShowPassword(false);
    setTab(nextTab);
    if (cardRef.current) cardRef.current.scrollTop = 0;
  };

  const clearFieldError = (field) => {
    if (!errors[field]) return;
    setErrors((prev) => ({ ...prev, [field]: false }));
  };

  const validate = (kind) => {
    const next = {};
    if (kind === 'register' && !/^.{3,20}$/.test(username.trim())) {
      next.username = true;
    }
    if (!EMAIL_RE.test(email.trim())) {
      next.email = true;
    }
    if (kind === 'login' && !password) {
      next.password = true;
    }
    if (kind === 'register') {
      if (password.length < 8) next.password = true;
      if (!agreeTerms) next.terms = true;
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    const tid = toast.loading(t('auth.signingInGoogle', 'Signing in with Google...'));
    try {
      await loginWithGoogle();
      toast.success(t('auth.signedInSuccess', 'Signed in successfully!'), { id: tid });
      handleClose();
      navigate('/dashboard');
    } catch (err) {
      if (err.isBanned) {
        handleClose();
        return;
      }
      if (err.isFraudBlocked || /vpn|proxy|tor|access denied/i.test(err.message || '')) {
        toast.error(err.message || 'Access denied. VPN, proxy, or TOR connections are not allowed on this platform.', { id: tid });
      } else {
        toast.error(err.message || t('auth.googleSignInFailed', 'Google sign-in failed.'), { id: tid });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (targetEmail, isResend = false) => {
    setLoading(true);
    const tid = toast.loading(t('auth.sendingResetEmail', 'Sending password reset email...'));
    try {
      await resetPassword(targetEmail);
      toast.success(t('auth.resetSent', 'Password reset link sent! Check your inbox.'), { id: tid });
      setSentEmail(targetEmail);
      if (isResend) {
        setResentActive(true);
        clearTimeout(resentTimerRef.current);
        resentTimerRef.current = setTimeout(() => setResentActive(false), 4000);
      } else {
        switchView('sent');
      }
    } catch (err) {
      if (err.code === 'auth/user-not-found') {
        toast.error(t('auth.noAccountFound', 'No account found with this email.'), { id: tid });
      } else {
        toast.error(err.message || t('auth.failedToSendReset', 'Failed to send reset link.'), { id: tid });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e, kind) => {
    e.preventDefault();
    if (!validate(kind)) return;

    const trimmedEmail = email.trim();

    if (kind === 'forgot') {
      await handleResetSubmit(trimmedEmail, false);
      return;
    }

    if (kind === 'register') {
      setLoading(true);
      const tid = toast.loading(t('auth.creatingAccount', 'Creating your account...'));
      try {
        await registerWithEmail(trimmedEmail, password, username.trim());
        toast.success(t('auth.accountCreated', 'Account created! Welcome to TaskMint.'), { id: tid });
        handleClose();
        navigate('/dashboard');
      } catch (err) {
        if (err.isBanned) {
          handleClose();
          return;
        }
        if (err.isFraudBlocked || /vpn|proxy|tor|access denied/i.test(err.message || '')) {
          toast.error(err.message || 'Access denied. VPN, proxy, or TOR connections are not allowed on this platform.', { id: tid });
        } else if (err.code === 'auth/email-already-in-use') {
          toast.error(t('auth.emailInUse', 'Email is already registered. Please login.'), { id: tid });
        } else if (err.code === 'auth/weak-password') {
          toast.error(t('auth.passwordWeak', 'Password is too weak.'), { id: tid });
        } else {
          toast.error(err.message || t('auth.registrationFailed', 'Registration failed.'), { id: tid });
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    // Login
    setLoading(true);
    const tid = toast.loading(t('auth.loggingIn', 'Logging in...'));
    try {
      await loginWithEmail(trimmedEmail, password);
      toast.success(t('auth.welcomeBack', 'Welcome back!'), { id: tid });
      handleClose();
      navigate('/dashboard');
    } catch (err) {
      if (err.isBanned) {
        handleClose();
        return;
      }
      if (err.isFraudBlocked || /vpn|proxy|tor|access denied/i.test(err.message || '')) {
        toast.error(err.message || 'Access denied. VPN, proxy, or TOR connections are not allowed on this platform.', { id: tid });
      } else if (['auth/wrong-password', 'auth/user-not-found', 'auth/invalid-credential'].includes(err.code)) {
        toast.error(t('auth.invalidCredentials', 'Invalid email or password.'), { id: tid });
      } else {
        toast.error(err.message || t('auth.loginFailed', 'Login failed.'), { id: tid });
      }
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="tma" data-open="on" data-theme={isDarkMode ? 'dark' : 'light'} dir={isUr ? 'rtl' : 'ltr'}>
      <div className="tma-shade" onClick={handleClose} />
      <div ref={cardRef} className="tma-card" role="dialog" aria-modal="true" aria-labelledby={`tma-t-${tab}`}>
        <div className="tma-grab" aria-hidden="true" />
        <button className="tma-x" type="button" onClick={handleClose} aria-label={t('authPopup.close')}>
          {Icons.x}
        </button>

        {/* LOGIN VIEW */}
        <section className="tma-view" data-view="login" data-on={tab === 'login' ? 'on' : 'off'}>
          <div className="tma-mark" aria-hidden="true">{Icons.mark}</div>
          <h2 className="tma-h" id="tma-t-login">{t('authPopup.loginTitle')}</h2>
          <p className="tma-sub">{t('authPopup.loginSub')}</p>

          <form className="tma-form" onSubmit={(e) => handleSubmit(e, 'login')} noValidate>
            <div className="tma-f" data-f="email" data-err={errors.email ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-l-email">{t('authPopup.email')}</label>
              <div className="tma-in">
                <input
                  id="tma-l-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder={t('authPopup.emailPh')}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); clearFieldError('email'); }}
                  disabled={loading}
                  required
                />
                {Icons.mail}
              </div>
              <div className="tma-e" role="alert">{t('authPopup.errEmail')}</div>
            </div>

            <div className="tma-f" data-f="password" data-err={errors.password ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-l-pass">{t('authPopup.password')}</label>
              <div className="tma-in">
                <input
                  id="tma-l-pass"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="has-eye"
                  placeholder={t('authPopup.passwordPh')}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); clearFieldError('password'); }}
                  disabled={loading}
                  required
                />
                {Icons.lock}
                <button
                  type="button"
                  className="tma-eye"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? t('authPopup.hide') : t('authPopup.show')}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {Icons.eye}
                </button>
              </div>
              <div className="tma-e" role="alert">{t('authPopup.errPassword')}</div>
            </div>

            <div className="tma-row">
              <label className="tma-chk">
                <input
                  type="checkbox"
                  name="remember"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <i>{Icons.tick}</i>
                {t('authPopup.remember')}
              </label>
              <button type="button" className="tma-link" onClick={() => switchView('forgot')}>
                {t('authPopup.forgot')}
              </button>
            </div>

            <button className="tma-btn" type="submit" data-busy={loading ? 'on' : 'off'} disabled={loading}>
              <span>{t('authPopup.login')}</span>
              <i className="tma-spin" aria-hidden="true" />
            </button>

            <div className="tma-or">{t('authPopup.or')}</div>

            <button type="button" className="tma-alt" onClick={handleGoogleLogin} disabled={loading}>
              {Icons.google}
              {t('authPopup.googleLogin')}
            </button>
          </form>

          <p className="tma-foot">
            {t('authPopup.noAccount')}{' '}
            <button type="button" className="tma-link" onClick={() => switchView('register')}>
              {t('authPopup.registerNow')}
            </button>
          </p>
        </section>

        {/* REGISTER VIEW */}
        <section className="tma-view" data-view="register" data-on={tab === 'register' ? 'on' : 'off'}>
          <div className="tma-mark" aria-hidden="true">{Icons.user2}</div>
          <h2 className="tma-h" id="tma-t-register">{t('authPopup.registerTitle')}</h2>
          <p className="tma-sub">{t('authPopup.registerSub')}</p>

          <form className="tma-form" onSubmit={(e) => handleSubmit(e, 'register')} noValidate>
            <div className="tma-f" data-f="username" data-err={errors.username ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-r-user">{t('authPopup.username')}</label>
              <div className="tma-in">
                <input
                  id="tma-r-user"
                  name="username"
                  type="text"
                  autoComplete="username"
                  placeholder={t('authPopup.usernamePh')}
                  value={username}
                  onChange={(e) => { setUsername(e.target.value); clearFieldError('username'); }}
                  disabled={loading}
                  required
                />
                {Icons.user}
              </div>
              <div className="tma-e" role="alert">{t('authPopup.errUsername')}</div>
            </div>

            <div className="tma-f" data-f="email" data-err={errors.email ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-r-email">{t('authPopup.email')}</label>
              <div className="tma-in">
                <input
                  id="tma-r-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder={t('authPopup.emailPh')}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); clearFieldError('email'); }}
                  disabled={loading}
                  required
                />
                {Icons.mail}
              </div>
              <div className="tma-e" role="alert">{t('authPopup.errEmail')}</div>
            </div>

            <div className="tma-f" data-f="password" data-err={errors.password ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-r-pass">{t('authPopup.password')}</label>
              <div className="tma-in">
                <input
                  id="tma-r-pass"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="has-eye"
                  placeholder={t('authPopup.newPasswordPh')}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); clearFieldError('password'); }}
                  disabled={loading}
                  required
                />
                {Icons.lock}
                <button
                  type="button"
                  className="tma-eye"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? t('authPopup.hide') : t('authPopup.show')}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {Icons.eye}
                </button>
              </div>
              <div className="tma-e" role="alert">{t('authPopup.errNewPassword')}</div>
            </div>

            <div className="tma-f" data-f="terms" data-err={errors.terms ? 'on' : 'off'}>
              <label className="tma-chk" data-err={errors.terms ? 'on' : 'off'}>
                <input
                  type="checkbox"
                  name="terms"
                  checked={agreeTerms}
                  onChange={(e) => { setAgreeTerms(e.target.checked); clearFieldError('terms'); }}
                />
                <i>{Icons.tick}</i>
                <span>
                  {t('authPopup.termsPrefix')}
                  <a href="/terms-of-use" target="_blank" rel="noopener noreferrer">
                    {t('authPopup.termsLink')}
                  </a>
                  {t('authPopup.termsAnd')}
                  <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">
                    {t('authPopup.privacyLink')}
                  </a>
                  {t('authPopup.termsSuffix')}
                </span>
              </label>
              <div className="tma-e" role="alert">{t('authPopup.errTerms')}</div>
            </div>

            <button className="tma-btn" type="submit" data-busy={loading ? 'on' : 'off'} disabled={loading}>
              <span>{t('authPopup.register')}</span>
              <i className="tma-spin" aria-hidden="true" />
            </button>

            <div className="tma-or">{t('authPopup.or')}</div>

            <button type="button" className="tma-alt" onClick={handleGoogleLogin} disabled={loading}>
              {Icons.google}
              {t('authPopup.googleRegister')}
            </button>
          </form>

          <p className="tma-foot">
            {t('authPopup.haveAccount')}{' '}
            <button type="button" className="tma-link" onClick={() => switchView('login')}>
              {t('authPopup.loginNow')}
            </button>
          </p>
        </section>

        {/* FORGOT PASSWORD VIEW */}
        <section className="tma-view" data-view="forgot" data-on={tab === 'forgot' ? 'on' : 'off'}>
          <div className="tma-mark" aria-hidden="true">{Icons.key}</div>
          <h2 className="tma-h" id="tma-t-forgot">{t('authPopup.forgotTitle')}</h2>
          <p className="tma-sub">{t('authPopup.forgotSub')}</p>

          <form className="tma-form" onSubmit={(e) => handleSubmit(e, 'forgot')} noValidate>
            <div className="tma-f" data-f="email" data-err={errors.email ? 'on' : 'off'}>
              <label className="tma-l" htmlFor="tma-f-email">{t('authPopup.email')}</label>
              <div className="tma-in">
                <input
                  id="tma-f-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder={t('authPopup.emailPh')}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); clearFieldError('email'); }}
                  disabled={loading}
                  required
                />
                {Icons.mail}
              </div>
              <div className="tma-e" role="alert">{t('authPopup.errEmail')}</div>
            </div>

            <button className="tma-btn" type="submit" data-busy={loading ? 'on' : 'off'} disabled={loading}>
              <span>{t('authPopup.sendLink')}</span>
              <i className="tma-spin" aria-hidden="true" />
            </button>
          </form>

          <p className="tma-foot">
            {t('authPopup.rememberPw')}{' '}
            <button type="button" className="tma-link" onClick={() => switchView('login')}>
              {t('authPopup.backLogin')}
            </button>
          </p>
        </section>

        {/* CHECK YOUR EMAIL VIEW */}
        <section className="tma-view tma-done" data-view="sent" data-on={tab === 'sent' ? 'on' : 'off'}>
          <div className="tma-mark" aria-hidden="true">{Icons.send}</div>
          <h2 className="tma-h" id="tma-t-sent">{t('authPopup.doneTitle')}</h2>
          <p className="tma-sub">
            {t('authPopup.doneSub')}
            <br />
            <span className="tma-mail">{sentEmail}</span>
          </p>
          <div className="tma-form">
            <button className="tma-btn" type="button" onClick={() => switchView('login')}>
              <span>{t('authPopup.backLogin')}</span>
            </button>
          </div>
          <p className="tma-foot">
            {t('authPopup.doneHint')}{' '}
            <button
              type="button"
              className="tma-link"
              disabled={loading || resentActive}
              onClick={() => handleResetSubmit(sentEmail, true)}
            >
              {resentActive ? t('authPopup.resent') : t('authPopup.resend')}
            </button>
            {isUr ? '۔' : '.'}
          </p>
        </section>
      </div>
    </div>
  );
}
