import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../components/layout/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import WithdrawalModal from '../components/wallet/WithdrawalModal';
import PayoutOptions from '../components/wallet/PayoutOptions';
import MyBooksSection from '../components/wallet/MyBooksSection';
import CoinDisplay from '../components/CoinDisplay';
import { FiCheck, FiFeather, FiTruck } from 'react-icons/fi';
import { FaPaypal } from 'react-icons/fa';
import { SiLitecoin, SiNetflix, SiGoogleplay } from 'react-icons/si';

const container = { hidden: {}, show: { transition: { staggerChildren: 0.07 } } };
const item = { hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: { duration: 0.38 } } };

const PromoCodeRedeem = ({ onSuccess }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { isDarkMode } = useTheme();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [popup, setPopup] = useState(null); // { type: 'success'|'error', text: '' }

  // Lock scroll when popup is open
  useEffect(() => {
    if (!popup) return;
    document.body.style.overflow = 'hidden';
    document.body.style.overflowY = 'hidden';
    document.documentElement.style.overflowY = 'hidden';
    return () => {
      document.body.style.overflow = '';
      document.body.style.overflowY = '';
      document.documentElement.style.overflowY = '';
    };
  }, [popup]);

  const handleRedeem = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;

    setLoading(true);
    setPopup(null);

    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/wallet/redeem-promo`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ code })
      });
      const data = await res.json();

      if (data.success) {
        setPopup({ type: 'success', coins: data.coinsEarned, newBalance: data.newBalance });
        setCode('');
        if (onSuccess) onSuccess(data.newBalance);
      } else {
        const errorMsg = (data.error || '').trim();
        let translatedError = errorMsg;
        if (/^Invalid code/i.test(errorMsg)) {
          translatedError = t('withdraw.invalidCode', 'Invalid code');
        } else if (/^Code expired/i.test(errorMsg)) {
          translatedError = t('withdraw.codeExpired', 'Code expired');
        } else if (/^Already redeemed/i.test(errorMsg)) {
          translatedError = t('withdraw.alreadyRedeemed', 'Already redeemed');
        } else if (/^Code fully used/i.test(errorMsg)) {
          translatedError = t('withdraw.codeFullyUsed', 'Code fully used');
        } else if (/^Code is required/i.test(errorMsg)) {
          translatedError = t('withdraw.codeRequired', 'Code is required');
        } else if (/^User not found/i.test(errorMsg)) {
          translatedError = t('withdraw.userNotFound', 'User not found');
        } else if (data.errorType === 'min_earnings' || /You need to earn/i.test(errorMsg)) {
          const m = errorMsg.match(/You need to earn (\d+) coins in the last 7 days to use this code\. You have earned (\d+) so far\./i);
          if (m) {
            translatedError = t('withdraw.minEarningsRequired', {
              required: m[1],
              earned: m[2],
              defaultValue: errorMsg
            });
          }
        }
        setPopup({ type: 'error', text: translatedError || t('withdraw.redemptionFailed', 'Failed to redeem code') });
      }
    } catch (err) {
      setPopup({ type: 'error', text: t('withdraw.networkError', 'Network error. Try again later.') });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <motion.div
        variants={item}
        className="w-full flex flex-col justify-between shrink-0 shadow-sm p-4 sm:pt-[36px] sm:pr-[28px] sm:pb-[39px] sm:pl-[30px] gap-4 sm:gap-[25px]"
        style={{
          width: '100%',
          maxWidth: '1328px',
          minHeight: '212px',
          borderRadius: '30px',
          background: isDarkMode ? 'rgba(34, 39, 48, 1)' : 'rgba(249, 247, 241, 1)',
          boxSizing: 'border-box',
          opacity: 1,
        }}
      >
        <div
          className="flex flex-col justify-center h-auto sm:h-[46px] gap-2 sm:gap-[16px]"
          style={{
            width: '100%',
            maxWidth: '100%',
            boxSizing: 'border-box',
            opacity: 1,
          }}
        >
          <h2
            className="h-auto sm:h-[20px] text-[24px] sm:text-[30px] leading-[1.2] sm:leading-[20px]"
            style={{
              fontFamily: '"Bricolage Grotesque", sans-serif',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: isDarkMode ? '#FFFFFF' : '#000000',
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              margin: 0,
              padding: 0,
              opacity: 1,
            }}
          >
            {t('withdraw.promoTitle', 'Redeem Promo Code')}
          </h2>
          <p
            className="whitespace-normal sm:whitespace-nowrap h-auto sm:h-[10px] leading-[22px] sm:leading-[10px] block sm:flex"
            style={{
              fontFamily: '"Poppins", sans-serif',
              fontWeight: 500,
              fontSize: '14px',
              letterSpacing: '0%',
              color: isDarkMode ? 'rgba(255, 255, 255, 0.7)' : '#000000',
              width: '100%',
              alignItems: 'center',
              margin: 0,
              padding: 0,
              opacity: 1,
            }}
          >
            {t('withdraw.promoSubtitle', 'Have a code? Enter it below to claim free coins.')}
          </p>
        </div>

        <form
          onSubmit={handleRedeem}
          className="w-full flex items-center justify-between shadow-none border-none outline-none pl-3.5 sm:pl-[25px] pr-1.5 sm:pr-[10px]"
          style={{
            width: '100%',
            maxWidth: '1270px',
            height: '66px',
            borderRadius: '50px',
            background: isDarkMode ? 'rgba(12, 14, 17, 0.5)' : 'rgba(255, 255, 255, 1)',
            justifyContent: 'space-between',
            boxSizing: 'border-box',
            opacity: 1,
          }}
        >
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={t('withdraw.promoPlaceholder', 'Enter code here')}
            className={`w-full min-w-0 bg-transparent border-none outline-none p-0 uppercase text-[12.5px] sm:text-[14px] placeholder:text-[11.5px] sm:placeholder:text-[14px] ${isDarkMode ? 'placeholder:text-white/40' : 'placeholder:text-black/56'}`}
            style={{
              fontFamily: '"Poppins", sans-serif',
              fontWeight: 400,
              lineHeight: '20px',
              letterSpacing: '0%',
              color: isDarkMode ? '#94A3B8' : 'rgba(0, 0, 0, 1)',
            }}
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !code.trim()}
            className={`h-[44px] sm:h-[48px] px-5 sm:px-10 rounded-full ${isDarkMode ? 'bg-[rgba(36,50,77,1)] hover:bg-[rgba(45,63,98,1)]' : 'bg-[#1E2538] hover:bg-[#151b29]'} text-white font-semibold text-[14px] sm:text-[15px] flex items-center justify-center shrink-0 transition-all disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shadow-sm ml-2`}
            style={{ fontFamily: '"Poppins", sans-serif' }}
          >
            {loading ? '...' : t('withdraw.promoRedeem', 'Redeem')}
          </button>
        </form>
      </motion.div>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {popup && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
              onClick={() => setPopup(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                onClick={(e) => e.stopPropagation()}
                className={`flex flex-col items-center justify-center w-full max-w-[480px] rounded-[24px] p-8 shadow-2xl relative gap-5 ${isDarkMode ? 'bg-[rgba(34,39,48,1)] border border-white/10 text-white' : 'bg-white border border-gray-100 text-[#0E0F0C]'}`}
              >
                <div
                  className="flex items-center justify-center rounded-full shrink-0"
                  style={{
                    width: 72,
                    height: 72,
                    background: popup.type === 'success' ? 'rgba(73,178,101,0.15)' : 'rgba(239, 68, 68, 0.1)',
                  }}
                >
                  {popup.type === 'success' ? (
                    <FiCheck size={36} className="text-[#49B265]" />
                  ) : (
                    <img src="/coins/war2.png" alt="Error" className="w-[48px] h-[48px] object-contain" />
                  )}
                </div>

                {/* Title */}
                <div className="flex flex-col items-center gap-2 w-full px-4 text-center">
                  <h2
                    className={`m-0 p-0 font-bold text-[26px] ${isDarkMode ? 'text-white' : 'text-[#0E0F0C]'}`}
                    style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                  >
                    {popup.type === 'success' ? t('withdraw.codeRedeemed', 'Code Redeemed!') : t('withdraw.redemptionFailed', 'Redemption Failed')}
                  </h2>
                  <p
                    className={`m-0 p-0 font-medium text-[15px] ${isDarkMode ? 'text-zinc-400' : 'text-[#71717A]'}`}
                    style={{ fontFamily: '"Poppins", sans-serif' }}
                  >
                    {popup.type === 'success'
                      ? <span className="flex items-center justify-center gap-2">+{popup.coins?.toLocaleString('de-DE')} {t('withdraw.coinsAdded', { coins: '', defaultValue: 'added to your wallet!' })}</span>
                      : popup.text}
                  </p>
                </div>

                {/* Close button */}
                <button
                  onClick={() => setPopup(null)}
                  className={`flex items-center justify-center w-full h-[48px] rounded-full ${isDarkMode ? 'bg-[rgba(36,50,77,1)] hover:bg-[rgba(45,63,98,1)]' : 'bg-[#1E2538] hover:bg-[#151b29]'} text-white font-semibold text-[15px] transition-all mt-2 cursor-pointer`}
                  style={{ fontFamily: '"Poppins", sans-serif' }}
                >
                  {popup.type === 'success' ? t('withdraw.awesome', 'Awesome!') : t('withdraw.tryAgain', 'Try Again')}
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

const DEFAULT_WALLET_SETTINGS = {
  coinsPerUSD: 1000,
  withdrawalFeePercent: 0,
  withdrawalMethods: [
    { id: 'paypal', enabled: true, minUSD: 5, feePercent: 0 },
    { id: 'litecoin', enabled: true, minUSD: 5, feePercent: 0 },
    { id: 'giftcard', enabled: true, minUSD: 5, feePercent: 0 },
  ],
};

const Wallet = () => {
  const { t, i18n } = useTranslation();
  const isDe = i18n?.language?.startsWith('de');
  const isUr = i18n?.language === 'ur' || i18n?.language?.startsWith('ur');
  const { currentUser, mongoUser, setMongoUser } = useAuth();
  const { isDarkMode } = useTheme();
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [filterType, setFilterType] = useState(null);
  const [cryptoOptions, setCryptoOptions] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_WALLET_SETTINGS);
  const [txRefresh, setTxRefresh] = useState(0);
  const [settingsLoad, setSettingsLoad] = useState(false);
  const [showBookSelector, setShowBookSelector] = useState(false);
  // Tremendous options of the user's country. null = still asking (show neither, so the old form cannot be
  // opened by mistake), false = switched off or unavailable (the two cards below).
  const [payout, setPayout] = useState(null);
  const [books, setBooks] = useState([]);
  const [booksVisible, setBooksVisible] = useState(false);
  const [booksLoading, setBooksLoading] = useState(true);

  // Load wallet settings (fee %, methods, live rate)
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        setSettingsLoad(true);
        const token = await currentUser.getIdToken();
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/wallet/settings`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (data.success) {
          setSettings(data.settings || data);
        }
      } catch (err) {
        console.error('Failed to load wallet settings:', err);
      } finally {
        setSettingsLoad(false);
      }
    };
    if (currentUser) fetchSettings();
  }, [currentUser]);

  // Crypto coins the admin switched on (null = off: the single Litecoin tile stays).
  useEffect(() => {
    const fetchCryptoOptions = async () => {
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/wallet/crypto-options`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        setCryptoOptions(data.success && data.enabled && data.coins?.length ? data : null);
      } catch (err) {
        console.error('Failed to load crypto options:', err);
        setCryptoOptions(null);
      }
    };
    if (currentUser) fetchCryptoOptions();
  }, [currentUser]);

  useEffect(() => {
    const fetchPayoutOptions = async () => {
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/wallet/payout-options`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        setPayout(data.success && data.enabled ? data : false);
      } catch (err) {
        console.error('Failed to load payout options:', err);
        setPayout(false);
      }
    };
    if (currentUser) fetchPayoutOptions();
  }, [currentUser]);

  // Load books in the background
  useEffect(() => {
    const fetchBooks = async () => {
      try {
        setBooksLoading(true);
        const token = await currentUser.getIdToken();
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/books`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (data.success) {
          setBooks(data.books);
          const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
          // Show books ONLY if: worldwide mode OR backend confirmed real German IP (no VPN)
          const visible = isLocalhost || !data.booksGermanyOnly || data.isGermanIP === true;
          setBooksVisible(visible);
        }
      } catch (err) {
        console.error('Failed to load books:', err);
      } finally {
        setBooksLoading(false);
      }
    };
    if (currentUser) fetchBooks();
  }, [currentUser]);

  // After successful withdrawal, refresh balance in header
  const handleWithdrawSuccess = useCallback((newBalance) => {
    if (setMongoUser) {
      setMongoUser((prev) => ({ ...prev, walletBalance: newBalance }));
    }
    setTxRefresh((n) => n + 1);
  }, [setMongoUser]);

  const balance = mongoUser?.walletBalance ?? 0;

  const handleOpenWithdrawal = (type) => {
    setFilterType(type);
    setShowWithdraw(true);
  };

  return (
    <DashboardLayout showLiveBar={true} fullWidth={true}>
      <div className="w-full min-h-[calc(100vh-200px)] flex flex-col items-center">
        {/* ─── Top Banner Area (Hero: rgba(23, 26, 29, 1) in dark, rgba(249, 247, 241, 1) in light) ─── */}
        <div
          className="w-full flex justify-center items-center transition-colors duration-300"
          style={{
            background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(249, 247, 241, 1)',
            minHeight: '248px',
            opacity: 1,
            transform: 'rotate(0deg)',
          }}
        >
          <div
            className="w-full mx-auto px-4 md:px-0 py-6 sm:py-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-6"
            style={{
              maxWidth: '960px',
              minHeight: '165px',
              boxSizing: 'border-box',
            }}
          >
            {/* Title & Description */}
            <div
              className="flex flex-col justify-center"
              style={{
                width: '100%',
                maxWidth: '354px',
                minHeight: '70px',
                gap: '16px',
                opacity: 1,
                boxSizing: 'border-box',
              }}
            >
              <h1
                style={{
                  fontFamily: '"Bricolage Grotesque", sans-serif',
                  fontWeight: 700,
                  fontSize: '27px',
                  lineHeight: '18px',
                  letterSpacing: '-0.02em',
                  color: isDarkMode ? '#FFFFFF' : '#000000',
                  margin: 0,
                  padding: 0,
                }}
              >
                {t('withdraw.pageTitle', 'Withdraw')}
              </h1>
              <p
                style={{
                  fontFamily: '"Poppins", sans-serif',
                  fontWeight: 500,
                  fontSize: '14px',
                  lineHeight: '26px',
                  letterSpacing: '0%',
                  color: isDarkMode ? 'rgba(255, 255, 255, 0.7)' : '#000000',
                  margin: 0,
                  padding: 0,
                  maxWidth: '354px',
                }}
              >
                {t('withdraw.pageSubtitle', 'Choose your preferred withdrawal method and convert your coins into real rewards.')}
              </p>
            </div>

            {/* Your Balance Card */}
            <motion.div
              variants={item}
              className={`shadow-sm flex flex-col shrink-0 ${isDarkMode ? 'bg-[rgba(34,39,48,1)]' : 'bg-white'}`}
              style={{
                width: '100%',
                maxWidth: '402px',
                height: '165px',
                borderRadius: '20px',
                padding: '5px',
                boxSizing: 'border-box',
                opacity: 1,
              }}
            >
              {/* Header Ribbon / Pill */}
              <div
                className="flex items-center"
                style={{
                  width: '100%',
                  maxWidth: '392px',
                  height: '50px',
                  borderRadius: '14px',
                  background: isDarkMode ? 'rgba(21, 24, 29, 1)' : 'rgba(36, 50, 77, 0.08)',
                  paddingLeft: '16px',
                  gap: '10px',
                  boxSizing: 'border-box',
                  opacity: 1,
                }}
              >
                <span
                  style={{
                    fontFamily: '"Bricolage Grotesque", sans-serif',
                    fontWeight: 700,
                    fontSize: '15px',
                    lineHeight: '10px',
                    letterSpacing: '-0.02em',
                    color: isDarkMode ? '#FFFFFF' : '#24324D',
                    minWidth: '93px',
                    height: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    opacity: 1,
                  }}
                >
                  {t('withdraw.yourBalance', 'Your Balance')}
                </span>
              </div>

              {/* Balance & Rate Details (Vertically Centered in remaining space, slightly above) */}
              <div className="flex-1 flex flex-col items-center justify-center gap-3.5 -translate-y-[4px]">
                <div
                  className="flex items-center justify-center gap-1.5"
                  style={{
                    height: '27px',
                    opacity: 1,
                  }}
                >
                  <img
                    src="/coins/withdraw coin.png"
                    alt="Coin"
                    className="w-[24px] h-[24px] object-contain shrink-0"
                  />
                  <span
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '41px',
                      lineHeight: '27px',
                      letterSpacing: '-0.02em',
                      color: '#D99806',
                      height: '27px',
                      display: 'flex',
                      alignItems: 'center',
                      opacity: 1,
                    }}
                  >
                    {balance.toLocaleString('de-DE')}
                  </span>
                </div>
                <div
                  className="flex items-center justify-center gap-1.5 mt-0.5"
                  style={{
                    minWidth: '103px',
                    opacity: 1,
                  }}
                >
                  <img
                    src="/coins/procoinicon.png"
                    alt="Coin"
                    className="w-[12px] h-[12px] object-contain shrink-0"
                  />
                  <span
                    style={{
                      fontFamily: '"Poppins", sans-serif',
                      fontWeight: 500,
                      fontSize: '16px',
                      lineHeight: '24px',
                      letterSpacing: '0%',
                      color: '#D99806',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {settings?.coinsPerUSD ? settings.coinsPerUSD.toLocaleString('de-DE') : '1.000'}
                    <span style={{ color: isDarkMode ? '#FFFFFF' : '#000000' }}>{t('withdraw.equalOneUsd', '= 1 USD')}</span>
                  </span>
                </div>
              </div>
            </motion.div>
          </div>
        </div>

        {/* ── Main Content Area ───────────────────────────────────────── */}
        <motion.div
          variants={container}
          initial="hidden"
          animate="show"
          className="w-full max-w-[1328px] mx-auto px-2 sm:px-4 md:px-8 lg:px-0 py-8 sm:py-10 flex flex-col gap-8"
        >

          {payout && (
            <motion.div variants={item} className="w-full">
              <PayoutOptions
                payout={payout}
                litecoin={settings.withdrawalMethods?.some((m) => m.id === 'litecoin')}
                crypto={cryptoOptions}
                books={booksVisible ? books : []}
                balance={balance}
                onBookOrdered={(book, newBalance, order) => {
                  setBooks((prev) => prev.map((b) => (b._id === book._id ? { ...b, userOrder: order } : b)));
                  handleWithdrawSuccess(newBalance);
                }}
                onLitecoin={() => handleOpenWithdrawal('litecoin')}
                onSuccess={handleWithdrawSuccess}
              />
            </motion.div>
          )}

          {/* ── Withdrawal Options Cards (3 Columns) ────────────────────── */}
          {payout === false && (
          <motion.div
            variants={item}
            className="flex flex-col lg:flex-row items-center lg:items-stretch justify-center w-full mx-auto"
            style={{
              width: '100%',
              maxWidth: '1327px',
              minHeight: '462px',
              gap: '23px',
              opacity: 1,
            }}
          >
            {/* Card 1: PayPal & Litecoin */}
            <div
              className="flex flex-col justify-between shrink-0 shadow-sm"
              style={{
                width: '100%',
                maxWidth: '427px',
                height: '462px',
                borderRadius: '30px',
                background: isDarkMode ? 'rgba(34, 39, 48, 1)' : 'rgba(249, 247, 241, 1)',
                padding: '6px 6px 20px 6px',
                boxSizing: 'border-box',
                opacity: 1,
              }}
            >
              <div className="flex flex-col">
                {/* Banner Area Image */}
                <div
                  className="w-full flex items-center justify-center overflow-hidden"
                  style={{
                    width: '100%',
                    maxWidth: '416px',
                    height: '252px',
                    borderRadius: '24px',
                    opacity: 1,
                  }}
                >
                  <img
                    src="/coins/paypalbox1.png"
                    alt="PayPal & Litecoin"
                    className="w-full h-full object-contain"
                  />
                </div>

                {/* Content */}
                <div className="px-3.5 mt-3">
                  <h3
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '26px',
                      lineHeight: '17px',
                      letterSpacing: '-0.02em',
                      color: isDarkMode ? '#FFFFFF' : '#0E0F0C',
                      width: '100%',
                      maxWidth: '379px',
                      height: '17px',
                      display: 'flex',
                      alignItems: 'center',
                      margin: 0,
                      padding: 0,
                      opacity: 1,
                    }}
                  >
                    {t('withdraw.cardPaypalTitle', 'PayPal & Litecoin')}
                  </h3>
                  <p
                    style={{
                      fontFamily: '"Poppins", sans-serif',
                      fontWeight: 500,
                      fontSize: '14px',
                      lineHeight: '25px',
                      letterSpacing: '0%',
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#71717A',
                      width: '100%',
                      maxWidth: '296px',
                      minHeight: '35px',
                      margin: 0,
                      padding: 0,
                      marginTop: '12px',
                      opacity: 1,
                    }}
                  >
                    {t('withdraw.cardPaypalDesc', 'Withdraw your earnings to your PayPal account or Litecoin wallet.')}
                  </p>
                </div>
              </div>

              {/* Action Button */}
              <div className="w-full flex justify-center px-3.5">
                <button
                  onClick={() => handleOpenWithdrawal('paypal_litecoin')}
                  disabled={settingsLoad}
                  className={`w-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shadow-none border-none outline-none ${isDarkMode ? 'bg-[rgba(36,50,77,1)] text-white hover:bg-[rgba(45,63,98,1)]' : 'bg-white text-black hover:bg-[#24324D] hover:text-white active:bg-[#24324D] active:text-white'}`}
                  style={{
                    maxWidth: '379px',
                    height: '49px',
                    borderRadius: '80px',
                    padding: '19px 28px',
                    gap: '10px',
                    fontFamily: '"Poppins", sans-serif',
                    fontWeight: 600,
                    fontSize: '15px',
                    boxSizing: 'border-box',
                    opacity: 1,
                  }}
                >
                  {t('withdraw.withdrawNow', 'Withdraw Now')}
                </button>
              </div>
            </div>

            {/* Card 2: Gift Cards */}
            <div
              className="flex flex-col justify-between shrink-0 shadow-sm"
              style={{
                width: '100%',
                maxWidth: '427px',
                height: '462px',
                borderRadius: '30px',
                background: isDarkMode ? 'rgba(34, 39, 48, 1)' : 'rgba(249, 247, 241, 1)',
                padding: '6px 6px 20px 6px',
                boxSizing: 'border-box',
                opacity: 1,
              }}
            >
              <div className="flex flex-col">
                {/* Banner Area Image */}
                <div
                  className="w-full flex items-center justify-center overflow-hidden"
                  style={{
                    width: '100%',
                    maxWidth: '416px',
                    height: '252px',
                    borderRadius: '24px',
                    opacity: 1,
                  }}
                >
                  <img
                    src="/coins/giftcardbox2.png"
                    alt="Gift Cards"
                    className="w-full h-full object-contain"
                  />
                </div>

                {/* Content */}
                <div className="px-3.5 mt-3">
                  <h3
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '26px',
                      lineHeight: '17px',
                      letterSpacing: '-0.02em',
                      color: isDarkMode ? '#FFFFFF' : '#0E0F0C',
                      width: '100%',
                      maxWidth: '379px',
                      height: '17px',
                      display: 'flex',
                      alignItems: 'center',
                      margin: 0,
                      padding: 0,
                      opacity: 1,
                    }}
                  >
                    {t('withdraw.cardGiftcardsTitle', 'Gift Cards')}
                  </h3>
                  <p
                    style={{
                      fontFamily: '"Poppins", sans-serif',
                      fontWeight: 500,
                      fontSize: '14px',
                      lineHeight: '25px',
                      letterSpacing: '0%',
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#71717A',
                      width: '100%',
                      maxWidth: '296px',
                      minHeight: '35px',
                      margin: 0,
                      padding: 0,
                      marginTop: '12px',
                      opacity: 1,
                    }}
                  >
                    {t('withdraw.cardGiftcardsDesc', 'Choose from a variety of popular gift cards and treat yourself.')}
                  </p>
                </div>
              </div>

              {/* Action Button */}
              <div className="w-full flex justify-center px-3.5">
                <button
                  onClick={() => handleOpenWithdrawal('giftcards')}
                  disabled={settingsLoad}
                  className={`w-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shadow-none border-none outline-none ${isDarkMode ? 'bg-[rgba(36,50,77,1)] text-white hover:bg-[rgba(45,63,98,1)]' : 'bg-white text-black hover:bg-[#24324D] hover:text-white active:bg-[#24324D] active:text-white'}`}
                  style={{
                    maxWidth: '379px',
                    height: '49px',
                    borderRadius: '80px',
                    padding: '19px 28px',
                    gap: '10px',
                    fontFamily: '"Poppins", sans-serif',
                    fontWeight: 600,
                    fontSize: '15px',
                    boxSizing: 'border-box',
                    opacity: 1,
                  }}
                >
                  {t('withdraw.withdrawNow', 'Withdraw Now')}
                </button>
              </div>
            </div>

            {/* Card 3: Your Books */}
            <div
              className="flex flex-col justify-between shrink-0 shadow-sm"
              style={{
                width: '100%',
                maxWidth: '427px',
                height: '462px',
                borderRadius: '30px',
                background: isDarkMode ? 'rgba(34, 39, 48, 1)' : 'rgba(249, 247, 241, 1)',
                padding: '6px 6px 20px 6px',
                boxSizing: 'border-box',
                opacity: 1,
              }}
            >
              <div className="flex flex-col">
                {/* Banner Area Image */}
                <div
                  className="relative w-full flex items-center justify-center overflow-hidden"
                  style={{
                    width: '100%',
                    maxWidth: '416px',
                    aspectRatio: '832 / 504',
                    maxHeight: '252px',
                    borderRadius: '24px',
                    opacity: 1,
                  }}
                >
                  <img
                    src="/coins/bookcardbox3_base.png"
                    alt="Your Books"
                    className="w-full h-full object-cover pointer-events-none select-none"
                  />

                  {/* Box 1 & Box 2: Personal Signature & Shipping Germany */}
                  {(() => {
                    const l1 = (t('withdraw.bookCardSignatureLine1', 'Personal signature') || '').length;
                    const l2 = (t('withdraw.bookCardSignatureLine2', 'possible') || '').length;
                    const l3 = (t('withdraw.bookCardShippingLine1', 'Shipping only') || '').length;
                    const l4 = (t('withdraw.bookCardShippingLine2', 'within Germany') || '').length;

                    const getFontSize = (lineLen) => {
                      if (isUr) {
                        return lineLen <= 11
                          ? 'clamp(12px, 3.5vw, 15.5px)'
                          : 'clamp(11px, 3.2vw, 14.5px)';
                      }
                      if (lineLen <= 11) return 'clamp(12px, 3.3vw, 14.5px)';
                      if (lineLen <= 15) return 'clamp(11px, 3.0vw, 13.5px)';
                      if (lineLen <= 19) return 'clamp(9.5px, 2.65vw, 12.5px)';
                      return 'clamp(8.5px, 2.35vw, 11px)';
                    };

                    const fontSizeBox1 = getFontSize(Math.max(l1, l2));
                    const fontSizeBox2 = getFontSize(Math.max(l3, l4));

                    return (
                      <>
                        {/* Box 1: Personal Signature */}
                        <div
                          className="absolute flex flex-col justify-center overflow-hidden pointer-events-auto select-text cursor-text"
                          style={{
                            left: '11.8%',
                            top: '71.8%',
                            width: '36.5%',
                            height: '22.0%',
                            fontFamily: '"Poppins", sans-serif',
                            alignItems: isUr ? 'flex-end' : 'flex-start',
                            textAlign: isUr ? 'right' : 'left',
                          }}
                          dir={isUr ? 'rtl' : 'ltr'}
                        >
                          <span
                            className="font-bold whitespace-nowrap leading-tight tracking-tight w-full"
                            style={{
                              fontSize: fontSizeBox1,
                              color: '#111827',
                              textAlign: isUr ? 'right' : 'left',
                            }}
                          >
                            {t('withdraw.bookCardSignatureLine1', 'Personal signature')}
                          </span>
                          <span
                            className="font-bold whitespace-nowrap leading-tight tracking-tight mt-[1px] w-full"
                            style={{
                              fontSize: fontSizeBox1,
                              color: '#111827',
                              textAlign: isUr ? 'right' : 'left',
                            }}
                          >
                            {t('withdraw.bookCardSignatureLine2', 'possible')}
                          </span>
                        </div>

                        {/* Box 2: Shipping only within Germany */}
                        <div
                          className="absolute flex flex-col justify-center overflow-hidden pointer-events-auto select-text cursor-text"
                          style={{
                            left: '59.5%',
                            top: '71.8%',
                            width: '36.5%',
                            height: '22.0%',
                            fontFamily: '"Poppins", sans-serif',
                            alignItems: isUr ? 'flex-end' : 'flex-start',
                            textAlign: isUr ? 'right' : 'left',
                          }}
                          dir={isUr ? 'rtl' : 'ltr'}
                        >
                          <span
                            className="font-bold whitespace-nowrap leading-tight tracking-tight w-full"
                            style={{
                              fontSize: fontSizeBox2,
                              color: '#111827',
                              textAlign: isUr ? 'right' : 'left',
                            }}
                          >
                            {t('withdraw.bookCardShippingLine1', 'Shipping only')}
                          </span>
                          <span
                            className="font-bold whitespace-nowrap leading-tight tracking-tight mt-[1px] w-full"
                            style={{
                              fontSize: fontSizeBox2,
                              color: '#111827',
                              textAlign: isUr ? 'right' : 'left',
                            }}
                          >
                            {t('withdraw.bookCardShippingLine2', 'within Germany')}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* Content */}
                <div className="px-3.5 mt-3">
                  <h3
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '26px',
                      lineHeight: '17px',
                      letterSpacing: '-0.02em',
                      color: isDarkMode ? '#FFFFFF' : '#0E0F0C',
                      width: '100%',
                      maxWidth: '379px',
                      height: '17px',
                      display: 'flex',
                      alignItems: 'center',
                      margin: 0,
                      padding: 0,
                      opacity: 1,
                    }}
                  >
                    {t('withdraw.cardBooksTitle', 'Your Books')}
                  </h3>
                  <p
                    style={{
                      fontFamily: '"Poppins", sans-serif',
                      fontWeight: 500,
                      fontSize: '14px',
                      lineHeight: '25px',
                      letterSpacing: '0%',
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#71717A',
                      width: '100%',
                      maxWidth: '296px',
                      minHeight: '35px',
                      margin: 0,
                      padding: 0,
                      marginTop: '12px',
                      opacity: 1,
                    }}
                  >
                    {t('withdraw.cardBooksDesc', 'Redeem your coins for my books. Personally signed - only in Germany.')}
                  </p>
                </div>
              </div>

              {/* Action Button */}
              <div className="w-full flex justify-center px-3.5">
                <button
                  onClick={() => setShowBookSelector(true)}
                  className={`w-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shadow-none border-none outline-none ${isDarkMode ? 'bg-[rgba(36,50,77,1)] text-white hover:bg-[rgba(45,63,98,1)]' : 'bg-white text-black hover:bg-[#24324D] hover:text-white active:bg-[#24324D] active:text-white'}`}
                  style={{
                    maxWidth: '379px',
                    height: '49px',
                    borderRadius: '80px',
                    padding: '19px 28px',
                    gap: '10px',
                    fontFamily: '"Poppins", sans-serif',
                    fontWeight: 600,
                    fontSize: '15px',
                    boxSizing: 'border-box',
                    opacity: 1,
                  }}
                >
                  {t('withdraw.withdrawNow', 'Withdraw Now')}
                </button>
              </div>
            </div>
          </motion.div>
          )}

          {/* ── Promo Code Redeemer ─────────────────────────────────────── */}
          <PromoCodeRedeem onSuccess={handleWithdrawSuccess} />
        </motion.div>
      </div>

      {/* ── Withdrawal Modal ────────────────────────────────────────── */}
      <AnimatePresence>
        {showWithdraw && settings && (
          <WithdrawalModal
            settings={settings}
            balance={balance}
            filterType={filterType}
            onClose={() => setShowWithdraw(false)}
            onSuccess={handleWithdrawSuccess}
          />
        )}
      </AnimatePresence>

      {/* ── Select Book Modal ───────────────────────────────────────── */}
      <AnimatePresence>
        {showBookSelector && (
          <MyBooksSection
            balance={balance}
            preFetchedBooks={books}
            preFetchedLoading={booksLoading}
            preFetchedVisible={booksVisible}
            onBooksUpdate={setBooks}
            onClose={() => setShowBookSelector(false)}
            onBalanceUpdate={(newBalance) => {
              if (setMongoUser) setMongoUser(prev => ({ ...prev, walletBalance: newBalance }));
              setTxRefresh(n => n + 1);
            }}
          />
        )}
      </AnimatePresence>
    </DashboardLayout>
  );
};

export default Wallet;
