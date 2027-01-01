// All payout options of the user's country at once (Tremendous). The server decides what is shown and checks every value again.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { FiX, FiAlertCircle, FiLoader, FiBook } from 'react-icons/fi';
import { FaPaypal, FaUniversity, FaCreditCard, FaGift, FaCoins } from 'react-icons/fa';
import { SiLitecoin, SiBitcoin, SiEthereum, SiTether, SiDogecoin, SiSolana } from 'react-icons/si';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { formatCoins } from '../../config/platform';
import { payoutBreakdown, minCoinsFor, cryptoBreakdown, minCoinsForCrypto } from '../../utils/payoutMath';
import { BookOrderFlow } from './MyBooksSection';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const HEADING = { fontFamily: '"Bricolage Grotesque", sans-serif' };
const BODY = { fontFamily: '"Poppins", sans-serif' };
const ICONS = { book: FiBook, paypal: FaPaypal, bank: FaUniversity, visa: FaCreditCard, giftcard: FaGift, litecoin: SiLitecoin };
const ICON_COLORS = { paypal: '#00457C', bank: '#24324D', visa: '#1A1F71', giftcard: '#7C3AED', litecoin: '#345D9D' };
// One icon per crypto coin (ids as in backend/services/payouts/cryptoCoins.js).
// The Tron mark (red circle, white facets). react-icons has none; the shape is the TRX icon of the CC0 cryptocurrency-icons set.
const TronIcon = ({ size = 34, style }) => (
  <svg viewBox="0 0 32 32" width={size} height={size} style={style} aria-hidden="true">
    <circle cx="16" cy="16" r="16" fill="#EF0027" />
    <path fill="#FFF" d="M21.932 9.913L7.5 7.257l7.595 19.112 10.583-12.894-3.746-3.562zm-.232 1.17l2.208 2.099-6.038 1.093 3.83-3.192zm-5.142 2.973l-6.364-5.278 10.402 1.914-4.038 3.364zm-.453.934l-1.038 8.58L9.472 9.487l6.633 5.502zm.96.455l6.687-1.21-7.67 9.343.983-8.133z" />
  </svg>
);

// USDC: blue circle with a dollar sign (no USDC mark in react-icons).
const UsdcIcon = ({ size = 34, style }) => (
  <svg viewBox="0 0 64 64" width={size} height={size} style={style} aria-hidden="true">
    <circle cx="32" cy="32" r="30" fill="currentColor" />
    <text x="32" y="43" textAnchor="middle" fontSize="34" fontWeight="700" fontFamily="Arial, sans-serif" fill="#fff">$</text>
  </svg>
);

const COIN_ICONS = { ltc: SiLitecoin, btc: SiBitcoin, eth: SiEthereum, usdttrc20: SiTether, doge: SiDogecoin, trx: TronIcon, sol: SiSolana, usdcsol: UsdcIcon };
const COIN_COLORS = { ltc: '#345D9D', btc: '#F7931A', eth: '#627EEA', usdttrc20: '#26A17B', doge: '#C2A633', trx: '#E50914', sol: '#9945FF', usdcsol: '#2775CA' };

const money = (value, currency) => `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;

const OptionIcon = ({ option }) => {
  const [broken, setBroken] = useState(false);
  if (option.kind === 'crypto') {
    const CoinIcon = COIN_ICONS[option.coin.id] || FaCoins;
    return <CoinIcon size={34} style={{ color: COIN_COLORS[option.coin.id] }} />;
  }
  const Icon = ICONS[option.kind] || FaGift;
  if (option.image && !broken) {
    return <img src={option.image} alt="" onError={() => setBroken(true)} className="max-w-full max-h-full object-contain" />;
  }
  return <Icon size={34} style={{ color: ICON_COLORS[option.kind] }} />;
};

// Gift cards carry their country (Harun: VPN users), unless the name already ends with it.
// Same rule as the backend feed label: a name with a domain (Amazon.de) or the country already in it is shown as is.
const titleOf = (option) => {
  if (option.kind !== 'giftcard') return option.name;
  const name = String(option.name || '');
  if (name.includes('.') || name.toUpperCase().endsWith(` ${String(option.country).toUpperCase()}`)) return name;
  return `${name} · ${option.country}`;
};

const PayoutModal = ({ option, payout, balance, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { isDarkMode } = useTheme();
  const [step, setStep] = useState(1); // 1 = details, 2 = confirm, 3 = done
  const [coins, setCoins] = useState('');
  const [value, setValue] = useState(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  const rules = { coinsPerUSD: payout.coinsPerUSD, feePercent: payout.fees[option.kind] ?? 0, minUSD: payout.minUSD };
  const q = payoutBreakdown(option, { coins: Number(coins), value }, rules);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const enough = q ? q.total <= balance : true;
  const ready = Boolean(q?.ok) && enough && emailOk;

  const text = isDarkMode ? 'text-white' : 'text-black';
  const soft = isDarkMode ? 'bg-[rgba(23,26,29,1)]' : 'bg-[#F8F5EF]';
  const pill = `w-full h-[58px] rounded-full px-6 border-none outline-none ${isDarkMode ? 'bg-[rgba(34,39,48,1)] text-white placeholder:text-white/40' : 'bg-[#EFEFEF] text-black placeholder:text-black/50'}`;
  const button = 'w-full h-[55px] rounded-[30px] border-none bg-[#24324D] text-white font-medium text-[16px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2';

  const row = (label, content) => (
    <div className="flex justify-between items-center gap-3 px-3.5 py-2">
      <span className={`text-[14px] font-medium ${text}`} style={BODY}>{label}</span>
      <span className={`text-[15px] font-bold text-right break-all ${text}`} style={BODY}>{content}</span>
    </div>
  );

  const submit = async () => {
    setSubmitting(true);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/wallet/withdraw`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: option.id,
          payoutDestination: email.trim(),
          ...(option.fixed ? { value } : { amount: Number(coins) }),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || t('withdraw.poFailed', 'Withdrawal failed. Please try again.'));
        setSubmitting(false);
        return;
      }
      setCompleted(data.transaction.status === 'completed');
      setStep(3);
      onSuccess(data.newBalance);
      toast.success(t('withdrawal.submittedSuccess', { amount: formatCoins(q.total), defaultValue: `Withdrawal of ${formatCoins(q.total)} submitted!` }));
    } catch {
      setError(t('withdraw.poFailed', 'Withdrawal failed. Please try again.'));
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 overflow-y-auto"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className={`relative w-full max-w-[626px] my-auto rounded-[30px] p-[10px] flex flex-col gap-3 shadow-2xl ${isDarkMode ? 'bg-black' : 'bg-white'}`}
      >
        <div className={`relative rounded-[20px] p-4 sm:p-5 ${soft}`}>
          <button type="button" onClick={onClose} title={t('withdraw.poClose', 'Close')} className={`absolute top-4 right-4 w-[24px] h-[24px] rounded-full border-none flex items-center justify-center cursor-pointer ${isDarkMode ? 'bg-white text-black' : 'bg-black text-white'}`}>
            <FiX size={13} strokeWidth={2.5} />
          </button>
          <h2 className={`text-[23px] sm:text-[30px] font-bold m-0 pr-8 ${text}`} style={HEADING}>{titleOf(option)}</h2>
        </div>

        {step === 1 && (
          <div className="flex flex-col gap-3 px-1 pb-1">
            {option.fixed ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {option.fixed.map((v) => {
                  const fixed = payoutBreakdown(option, { value: v }, rules);
                  const selected = value === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => { setValue(v); setError(''); }}
                      className={`h-[68px] rounded-[12px] px-3.5 flex flex-col items-start justify-center cursor-pointer border ${selected ? 'border-[#24324D]' : isDarkMode ? 'border-transparent' : 'border-[#E8E8E8]'} ${selected ? soft : isDarkMode ? 'bg-[rgba(23,26,29,0.6)]' : 'bg-white'}`}
                    >
                      <span className={`text-[17px] font-bold ${text}`} style={BODY}>{money(v, option.currency)}</span>
                      <span className="text-[12px] font-bold text-[#E9B300]" style={BODY}>{formatCoins(fixed.total)} {t('withdraw.coins', 'Coins')}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <label className={`text-[16px] font-medium ${text}`} style={BODY}>{t('withdraw.enterAmount', 'Enter amount')} ({t('withdraw.coins', 'Coins')})</label>
                <input type="number" step="1" min="0" value={coins} onChange={(e) => { setCoins(e.target.value); setError(''); }} placeholder={formatCoins(minCoinsFor(option, rules))} className={pill} />
                <span className={`text-[12px] px-2 ${isDarkMode ? 'text-white/60' : 'text-black/50'}`} style={BODY}>
                  {t('withdraw.poLimits', { min: money(option.range.min, option.currency), max: money(option.range.max, option.currency), coins: formatCoins(minCoinsFor(option, rules)), defaultValue: 'From {{min}} to {{max}} (at least {{coins}} coins)' })}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <label className={`text-[16px] font-medium ${text}`} style={BODY}>{option.kind === 'paypal' ? t('withdraw.paypalEmail', 'PayPal Email') : t('withdraw.emailAddress', 'Email Address')}</label>
              <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }} placeholder={t('withdraw.enterEmailPlaceholder', 'Enter your email address')} className={pill} />
              <p className="text-[11px] sm:text-[12px] text-[#E50914] font-medium m-0 px-2" style={BODY}>
                {t('withdraw.poEmailNote', 'The payout link is sent to this address. Please check it carefully: a sent payout cannot be undone.')}
              </p>
            </div>

            {rules.feePercent > 0 && (
              <p className={`text-[12px] font-medium m-0 px-2 ${isDarkMode ? 'text-white/70' : 'text-black/60'}`} style={BODY}>
                {t('withdraw.poFeeNote', { percent: rules.feePercent, defaultValue: '{{percent}}% fee' })}
              </p>
            )}

            {q && (
              <div className={`rounded-[16px] py-2 ${soft}`}>
                {row(t('withdraw.amountYouReceive', 'Amount You Receive'), money(q.value, option.currency))}
                {q.fee > 0 && row(t('withdraw.poFee', 'Fee'), `${formatCoins(q.fee)} (${rules.feePercent}%)`)}
                {row(t('withdraw.totalDeducted', 'Total Deducted From Balance'), formatCoins(q.total))}
              </div>
            )}
            {q && !enough && (
              <p className="text-red-500 text-xs m-0 px-2" style={BODY}>{t('withdraw.insufficientBalance', { needed: formatCoins(q.total), defaultValue: `Insufficient balance (need ${formatCoins(q.total)} including fee)` })}</p>
            )}

            <button type="button" disabled={!ready} onClick={() => setStep(2)} className={button} style={BODY}>
              {t('withdraw.reviewWithdrawal', 'Review Withdrawal')}
            </button>
          </div>
        )}

        {step === 2 && q && (
          <div className="flex flex-col gap-3 px-1 pb-1">
            <div className={`rounded-[16px] py-2 ${soft}`}>
              {row(t('withdraw.amountYouReceive', 'Amount You Receive'), money(q.value, option.currency))}
              {row(t('withdraw.emailAddress', 'Email Address'), email.trim())}
              {q.fee > 0 && row(t('withdraw.poFee', 'Fee'), `${formatCoins(q.fee)} (${rules.feePercent}%)`)}
              {row(t('withdraw.totalDeducted', 'Total Deducted From Balance'), formatCoins(q.total))}
            </div>
            {error && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200">
                <FiAlertCircle className="text-red-500 text-sm mt-0.5 shrink-0" />
                <p className="text-red-600 text-xs m-0">{error}</p>
              </div>
            )}
            <button type="button" disabled={submitting} onClick={submit} className={button} style={BODY}>
              {submitting && <FiLoader className="animate-spin" />}
              {t('withdraw.modalTitleStep3Confirm', 'Confirm Withdrawal')}
            </button>
            <button type="button" disabled={submitting} onClick={() => { setStep(1); setError(''); }} className={`bg-transparent border-none cursor-pointer text-[14px] ${text}`} style={BODY}>
              {t('withdraw.poBack', 'Back')}
            </button>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-3 px-3 pb-2 text-center">
            <p className={`text-[16px] m-0 py-4 ${text}`} style={BODY}>
              {completed
                ? t('withdraw.poSent', 'Your payout was sent. Check your email.')
                : t('withdraw.poPending', 'Your request was received and will be checked. You get an email once it is sent.')}
            </p>
            <button type="button" onClick={onClose} className={button} style={BODY}>{t('withdraw.poClose', 'Close')}</button>
          </div>
        )}
      </motion.div>
    </div>
  );
};

// A crypto coin the admin switched on: coin amount in platform coins and the user's wallet address.
// The server checks the coin, the address, the minimum and the fee again; nothing is sent from here.
const CryptoPayoutModal = ({ coin, crypto, balance, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { isDarkMode } = useTheme();
  const [step, setStep] = useState(1); // 1 = details, 2 = confirm, 3 = done
  const [coins, setCoins] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const rules = { coinsPerUSD: crypto.coinsPerUSD };
  const q = cryptoBreakdown(coin, Number(coins), rules);
  const minCoins = minCoinsForCrypto(coin, rules);
  const addressOk = address.trim().length >= 20;
  const enough = q ? q.total <= balance : true;
  const ready = Boolean(q?.ok) && enough && addressOk;

  const text = isDarkMode ? 'text-white' : 'text-black';
  const soft = isDarkMode ? 'bg-[rgba(23,26,29,1)]' : 'bg-[#F8F5EF]';
  const pill = `w-full h-[58px] rounded-full px-6 border-none outline-none ${isDarkMode ? 'bg-[rgba(34,39,48,1)] text-white placeholder:text-white/40' : 'bg-[#EFEFEF] text-black placeholder:text-black/50'}`;
  const button = 'w-full h-[55px] rounded-[30px] border-none bg-[#24324D] text-white font-medium text-[16px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2';
  const usd = (value) => `$${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const row = (label, content) => (
    <div className="flex justify-between items-center gap-3 px-3.5 py-2">
      <span className={`text-[14px] font-medium ${text}`} style={BODY}>{label}</span>
      <span className={`text-[15px] font-bold text-right break-all ${text}`} style={BODY}>{content}</span>
    </div>
  );

  const submit = async () => {
    setSubmitting(true);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/wallet/withdraw`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ coin: coin.id, amount: Number(coins), payoutDestination: address.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || t('withdraw.poFailed', 'Withdrawal failed. Please try again.'));
        setSubmitting(false);
        return;
      }
      setStep(3);
      onSuccess(data.newBalance);
      toast.success(t('withdrawal.submittedSuccess', { amount: formatCoins(q.total), defaultValue: `Withdrawal of ${formatCoins(q.total)} submitted!` }));
    } catch {
      setError(t('withdraw.poFailed', 'Withdrawal failed. Please try again.'));
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 overflow-y-auto"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className={`relative w-full max-w-[626px] my-auto rounded-[30px] p-[10px] flex flex-col gap-3 shadow-2xl ${isDarkMode ? 'bg-black' : 'bg-white'}`}
      >
        <div className={`relative rounded-[20px] p-4 sm:p-5 ${soft}`}>
          <button type="button" onClick={onClose} title={t('withdraw.poClose', 'Close')} className={`absolute top-4 right-4 w-[24px] h-[24px] rounded-full border-none flex items-center justify-center cursor-pointer ${isDarkMode ? 'bg-white text-black' : 'bg-black text-white'}`}>
            <FiX size={13} strokeWidth={2.5} />
          </button>
          <h2 className={`text-[23px] sm:text-[30px] font-bold m-0 pr-8 ${text}`} style={HEADING}>{coin.label}</h2>
        </div>

        {step === 1 && (
          <div className="flex flex-col gap-3 px-1 pb-1">
            <div className="flex flex-col gap-2">
              <label className={`text-[16px] font-medium ${text}`} style={BODY}>{t('withdraw.enterAmount', 'Enter amount')} ({t('withdraw.coins', 'Coins')})</label>
              <input type="number" step="1" min="0" value={coins} onChange={(e) => { setCoins(e.target.value); setError(''); }} placeholder={formatCoins(minCoins)} className={pill} />
              <span className={`text-[12px] px-2 ${isDarkMode ? 'text-white/60' : 'text-black/50'}`} style={BODY}>
                {t('withdraw.poCryptoMin', { coins: formatCoins(minCoins), defaultValue: 'At least {{coins}} coins' })}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <label className={`text-[16px] font-medium ${text}`} style={BODY}>{t('withdraw.poCryptoAddress', { coin: coin.label, defaultValue: '{{coin}} wallet address' })}</label>
              <input type="text" value={address} onChange={(e) => { setAddress(e.target.value); setError(''); }} maxLength={128} autoComplete="off" spellCheck={false} className={pill} />
              <p className="text-[11px] sm:text-[12px] text-[#E50914] font-medium m-0 px-2" style={BODY}>
                {t('withdraw.poCryptoAddressNote', 'Please check the address carefully. A sent payout cannot be undone or refunded.')}
              </p>
            </div>

            {coin.feePercent > 0 && (
              <p className={`text-[12px] font-medium m-0 px-2 ${isDarkMode ? 'text-white/70' : 'text-black/60'}`} style={BODY}>
                {t('withdraw.poFeeNote', { percent: coin.feePercent, defaultValue: '{{percent}}% fee' })}
              </p>
            )}

            {q && (
              <div className={`rounded-[16px] py-2 ${soft}`}>
                {row(t('withdraw.poCryptoValue', 'Value of your payout'), usd(q.usd))}
                {q.fee > 0 && row(t('withdraw.poFee', 'Fee'), `${formatCoins(q.fee)} (${coin.feePercent}%)`)}
                {row(t('withdraw.totalDeducted', 'Total Deducted From Balance'), formatCoins(q.total))}
              </div>
            )}
            {q && !enough && (
              <p className="text-red-500 text-xs m-0 px-2" style={BODY}>{t('withdraw.insufficientBalance', { needed: formatCoins(q.total), defaultValue: `Insufficient balance (need ${formatCoins(q.total)} including fee)` })}</p>
            )}

            <button type="button" disabled={!ready} onClick={() => setStep(2)} className={button} style={BODY}>
              {t('withdraw.reviewWithdrawal', 'Review Withdrawal')}
            </button>
          </div>
        )}

        {step === 2 && q && (
          <div className="flex flex-col gap-3 px-1 pb-1">
            <div className={`rounded-[16px] py-2 ${soft}`}>
              {row(t('withdraw.poCryptoValue', 'Value of your payout'), usd(q.usd))}
              {row(t('withdraw.poCryptoAddress', { coin: coin.label, defaultValue: '{{coin}} wallet address' }), address.trim())}
              {q.fee > 0 && row(t('withdraw.poFee', 'Fee'), `${formatCoins(q.fee)} (${coin.feePercent}%)`)}
              {row(t('withdraw.totalDeducted', 'Total Deducted From Balance'), formatCoins(q.total))}
            </div>
            <p className="text-[12px] text-[#E50914] font-medium m-0 px-2" style={BODY}>
              {t('withdraw.poCryptoAddressNote', 'Please check the address carefully. A sent payout cannot be undone or refunded.')}
            </p>
            {error && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200">
                <FiAlertCircle className="text-red-500 text-sm mt-0.5 shrink-0" />
                <p className="text-red-600 text-xs m-0">{error}</p>
              </div>
            )}
            <button type="button" disabled={submitting} onClick={submit} className={button} style={BODY}>
              {submitting && <FiLoader className="animate-spin" />}
              {t('withdraw.modalTitleStep3Confirm', 'Confirm Withdrawal')}
            </button>
            <button type="button" disabled={submitting} onClick={() => { setStep(1); setError(''); }} className={`bg-transparent border-none cursor-pointer text-[14px] ${text}`} style={BODY}>
              {t('withdraw.poBack', 'Back')}
            </button>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-3 px-3 pb-2 text-center">
            <p className={`text-[16px] m-0 py-4 ${text}`} style={BODY}>
              {t('withdraw.poCryptoPending', 'Your request was received and will be checked. The coins are sent to your wallet address once it is approved.')}
            </p>
            <button type="button" onClick={onClose} className={button} style={BODY}>{t('withdraw.poClose', 'Close')}</button>
          </div>
        )}
      </motion.div>
    </div>
  );
};

const BACKEND = API.replace(/\/api\/?$/, '');
const coverUrl = (url) => (!url || url.startsWith('data:') || url.startsWith('http') ? url : `${BACKEND}${url}`);

const PayoutOptions = ({ payout, litecoin, crypto, books = [], balance, onLitecoin, onSuccess, onBookOrdered }) => {
  const { t } = useTranslation();
  const { isDarkMode } = useTheme();
  const [selected, setSelected] = useState(null);
  const [bookId, setBookId] = useState(null);
  const [cryptoCoin, setCryptoCoin] = useState(null);
  const book = books.find((b) => b._id === bookId);

  const payTiles = [
    ...payout.options.filter((o) => o.kind !== 'giftcard' && o.kind !== 'visa').map((o) => ({ ...o, title: titleOf(o) })),
  ];
  // Crypto switched on in the admin: one tile per coin (max 4). Otherwise the single Litecoin tile as before.
  const cryptoTiles = crypto?.coins?.length
    ? crypto.coins.map((c) => ({ id: `coin-${c.id}`, kind: 'crypto', coin: c, title: c.label }))
    : (litecoin ? [{ id: 'litecoin', kind: 'litecoin', title: 'Litecoin' }] : []);
  // Virtual Visa has no fee at Tremendous, so it sits with the gift cards (no cash-out feel).
  const giftTiles = payout.options.filter((o) => o.kind === 'giftcard' || o.kind === 'visa').map((o) => ({ ...o, title: titleOf(o) }));
  const bookTiles = books.map((b) => ({ id: `book-${b._id}`, kind: 'book', title: b.title, image: coverUrl(b.coverImage), bookId: b._id }));

  const open = (tile) => {
    if (tile.kind === 'litecoin') onLitecoin();
    else if (tile.kind === 'crypto') setCryptoCoin(tile.coin);
    else if (tile.kind === 'book') setBookId(tile.bookId);
    else setSelected(tile);
  };

  const [giftQuery, setGiftQuery] = useState('');
  const giftShown = giftTiles.filter((x) => x.title.toLowerCase().includes(giftQuery.trim().toLowerCase()));
  const section = (key, label, list) => list.length === 0 ? null : (
    <section key={key} className="mb-6">
      <h3 className={`text-[18px] sm:text-[20px] font-bold m-0 mb-3 ${isDarkMode ? 'text-white' : 'text-[#0E0F0C]'}`} style={HEADING}>{label}</h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {list.map((tile) => {
          const fee = tile.kind === 'crypto' ? tile.coin.feePercent : (payout.fees[tile.kind] ?? 0);
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => open(tile)}
              className={`flex flex-col items-center gap-2.5 p-3 rounded-[20px] border-none cursor-pointer transition-transform hover:-translate-y-0.5 ${isDarkMode ? 'bg-[rgba(34,39,48,1)] text-white' : 'bg-[#F9F7F1] text-[#0E0F0C]'}`}
            >
              <span className="w-full h-[88px] rounded-[14px] bg-white flex items-center justify-center p-3 box-border">
                <OptionIcon option={tile} />
              </span>
              <span className="text-[15px] font-bold leading-tight text-center" style={HEADING}>{tile.title}</span>
              {fee > 0 && tile.kind !== 'giftcard' && (
                <span className={`text-[12px] ${isDarkMode ? 'text-white/60' : 'text-black/50'}`} style={BODY}>{t('withdraw.poFeeNote', { percent: fee, defaultValue: '{{percent}}% fee' })}</span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );

  const empty = payTiles.length + cryptoTiles.length + giftTiles.length + bookTiles.length === 0;

  return (
    <div className="w-full">
      {empty ? (
        <p className={`text-center text-[15px] ${isDarkMode ? 'text-white/70' : 'text-black/60'}`} style={BODY}>
          {t('withdraw.poNone', 'There are no payout options for your country yet.')}
        </p>
      ) : (
        <>
          {section('pay', t('withdraw.poSecPay', 'Cash'), payTiles)}
          {section('crypto', t('withdraw.poSecCrypto', 'Crypto'), cryptoTiles)}
          {section('books', t('withdraw.poSecBooks', 'Books'), bookTiles)}
          {giftTiles.length > 0 && (
            <input
              type="search"
              value={giftQuery}
              onChange={(e) => setGiftQuery(e.target.value)}
              placeholder={t('withdraw.poSearch', 'Search gift cards')}
              className="w-full mb-4 rounded-[14px] px-4 py-3 text-[15px] outline-none border"
              style={{ ...BODY, background: isDarkMode ? '#171A1D' : '#FFFFFF', color: isDarkMode ? '#FFFFFF' : '#0E0F0C', borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(14,15,12,0.14)' }}
            />
          )}
          {section('gift', t('withdraw.poSecGift', 'Gift cards'), giftShown)}
        </>
      )}

      {book && (
        <BookOrderFlow book={book} balance={balance} onClose={() => setBookId(null)} onOrdered={onBookOrdered} />
      )}

      {cryptoCoin && crypto && (
        <CryptoPayoutModal coin={cryptoCoin} crypto={crypto} balance={balance} onClose={() => setCryptoCoin(null)} onSuccess={onSuccess} />
      )}

      {selected && (
        <PayoutModal option={selected} payout={payout} balance={balance} onClose={() => setSelected(null)} onSuccess={onSuccess} />
      )}
    </div>
  );
};

export default PayoutOptions;
