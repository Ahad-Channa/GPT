import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  FiX, FiChevronLeft, FiChevronRight, FiAlertTriangle
} from 'react-icons/fi';
import { BsPatchCheckFill } from 'react-icons/bs';
import VipBadge from './VipBadge';
import UserAvatar from './UserAvatar';
import { getLevelFromEarned, getLevelLabel } from '../utils/vipLevels';
import { useTheme } from '../contexts/ThemeContext';
import { getTransactionLines } from '../utils/earningDisplay';
import OfferThumb from './OfferThumb';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const formatCoins = (val) => {
  if (val === undefined || val === null || isNaN(val)) return '0';
  const num = Number(val);
  return num.toLocaleString('de-DE');
};

const formatDate = (dateStr, locale = 'en-US') => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatJoinedDate = (dateStr, locale = 'en-US') => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
};

const TIER_METADATA = {
  Bronze: {
    badge: '/coins/VIPbronze.png',
    sectionBadge: '/coins/BronzeSection.png',
    miniBadge: '/coins/bronze.png',
    pillGradient: 'linear-gradient(180deg, #F3B60A -26.79%, #BE6708 158.93%)',
    borderColor: '#BE6708',
  },
  Silver: {
    badge: '/coins/VIPsilver.png',
    sectionBadge: '/coins/SilverSection.png',
    miniBadge: '/coins/silver.png',
    pillGradient: 'linear-gradient(180deg, #D6D6D6 -26.79%, #929292 158.93%)',
    borderColor: '#929292',
  },
  Gold: {
    badge: '/coins/VIPgold.png',
    sectionBadge: '/coins/Goldsection.png',
    miniBadge: '/coins/gold.png',
    pillGradient: 'linear-gradient(180deg, #FEDD72 -23.08%, #FCBA21 74.64%)',
    borderColor: '#FCBA21',
  },
  Platinum: {
    badge: '/coins/VIPplatinum.png',
    sectionBadge: '/coins/PlatSection.png',
    miniBadge: '/coins/platinum.png',
    pillGradient: 'linear-gradient(180deg, #1FC4DE 0%, #207985 100%)',
    borderColor: '#207985',
  },
  Diamond: {
    badge: '/coins/VIPdimond.png',
    sectionBadge: '/coins/DimSection.png',
    miniBadge: '/coins/dimond.png',
    pillGradient: 'linear-gradient(180deg, #7E83F1 0%, #7941BB 100%)',
    borderColor: '#7941BB',
  },
  Opal: {
    badge: '/coins/VIPopel.png',
    sectionBadge: '/coins/OpalSection.png',
    miniBadge: '/coins/opal.png',
    pillGradient: 'linear-gradient(180deg, #7AA4F4 0%, #4264C0 100%)',
    borderColor: '#7AA4F4',
  },
};

const getTierBorderColor = (tier) => {
  return TIER_METADATA[tier]?.borderColor || TIER_METADATA.Bronze.borderColor;
};

const getTierGradient = (tier) => {
  return TIER_METADATA[tier]?.pillGradient || TIER_METADATA.Bronze.pillGradient;
};

const parseOfferDescription = (offer, t) => {
  const desc = offer.description || '';
  let heading = '';
  let subText = '';

  const cleanPrefix = (str) => (str || '').replace(/^(task|aufgabe|ٹاسک):\s*/i, '');

  if (desc.includes(':')) {
    const parts = desc.split(':');
    const first = parts[0].trim();
    const rest = parts.slice(1).join(':').trim();

    if (/^(reward for custom offer|custom offer)$/i.test(first)) {
      heading = t ? t('publicProfile.rewardCustomOffer', 'Reward for custom offer') : 'Reward for custom offer';
    } else if (/^(reward for completing task|offer reward)$/i.test(first)) {
      heading = t ? t('publicProfile.rewardTask', 'Reward for completing task') : 'Reward for completing task';
    } else {
      heading = first;
    }
    subText = t ? t('publicProfile.taskPrefix', { task: cleanPrefix(rest), defaultValue: `Task: ${cleanPrefix(rest)}` }) : `Task: ${cleanPrefix(rest)}`;
  } else if (offer.transactionType === 'custom_offer_reward') {
    heading = t ? t('publicProfile.rewardCustomOffer', 'Reward for custom offer') : 'Reward for custom offer';
    subText = desc
      ? (t ? t('publicProfile.taskPrefix', { task: cleanPrefix(desc), defaultValue: `Task: ${cleanPrefix(desc)}` }) : `Task: ${cleanPrefix(desc)}`)
      : (t ? t('publicProfile.taskCustomTask', 'Task: custom task') : 'Task: custom task');
  } else if (offer.transactionType === 'offer_reward') {
    heading = t ? t('publicProfile.rewardTask', 'Reward for completing task') : 'Reward for completing task';
    subText = desc
      ? (t ? t('publicProfile.taskPrefix', { task: cleanPrefix(desc), defaultValue: `Task: ${cleanPrefix(desc)}` }) : `Task: ${cleanPrefix(desc)}`)
      : (t ? t('publicProfile.taskOfferwall', 'Task: offerwall task') : 'Task: offerwall task');
  } else if (offer.transactionType === 'withdrawal') {
    heading = t ? t('publicProfile.payoutProcessed', 'Payout processed') : 'Payout processed';
    subText = desc
      ? (t ? t('publicProfile.methodPrefix', { method: desc, defaultValue: `Method: ${desc}` }) : `Method: ${desc}`)
      : (t ? t('publicProfile.withdrawal', 'Withdrawal') : 'Withdrawal');
  } else {
    heading = desc || (t ? t('publicProfile.rewardOffer', 'Reward for completed offer') : 'Reward for completed offer');
    subText = t ? t('publicProfile.taskCompletedText', 'Task: completed') : 'Task: completed';
  }

  return { heading, subText };
};

const ITEMS_PER_PAGE = 5;

/**
 * PublicProfileModal
 * Props:
 *   userId  – MongoDB _id string of the user to show
 *   onClose – callback to close the modal
 */
const PublicProfileModal = ({ userId, onClose }) => {
  const { isDarkMode } = useTheme();
  const { t, i18n } = useTranslation();
  const isEn = (i18n?.language || 'en').startsWith('en');
  const isUr = i18n?.language === 'ur';
  const isFr = i18n?.language === 'fr' || i18n?.language?.startsWith('fr');
  const dateLocale = isEn ? 'en-US' : (isUr ? 'ur-PK' : (isFr ? 'fr-FR' : 'de-DE'));

  const [profile, setProfile] = useState(null);
  const [offerImages, setOfferImages] = useState({});
  const [recentOffers, setRecentOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activityPage, setActivityPage] = useState(1);

  // Close on ESC key
  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  // Prevent body scroll while open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  const fetchProfile = useCallback(async () => {
    if (!userId) return;
    try {
      setLoading(true);
      setError('');
      const res = await fetch(`${API}/public/user/${userId}`);
      const data = await res.json();
      if (data.success) {
        setProfile(data.profile);
        setRecentOffers(data.recentActiveOffers || []);
        setOfferImages(data.offerImages || {});
        setActivityPage(1);
      } else {
        setError(data.error || 'User not found');
      }
    } catch {
      setError('Network error loading profile');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { fetchProfile(); }, [fetchProfile]);

  const vipLevel = profile && typeof profile.totalEarned !== 'undefined'
    ? getLevelFromEarned(profile.totalEarned)
    : null;
  const tierName = vipLevel?.tier || 'Bronze';
  const tierMeta = TIER_METADATA[tierName] || TIER_METADATA.Bronze;
  const tierBorderColor = tierMeta.borderColor || '#BE6708';
  const rankLabel = vipLevel ? getLevelLabel(vipLevel) : 'Bronze I';

  return (
    <AnimatePresence>
      {/* Backdrop */}
      <motion.div
        key="backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
          zIndex: 9000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '6px',
        }}
        className="p-1.5 sm:p-4"
      >
        {/* Main Outer Panel: width up to 440px on mobile, 626px on desktop, background pure white */}
        <motion.div
          key="panel"
          initial={{ opacity: 0, scale: 0.95, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[440px] sm:max-w-[626px]"
          style={{
            background: isDarkMode ? 'rgba(12, 14, 17, 1)' : 'rgba(255, 255, 255, 1)',
            borderRadius: '24px',
            padding: '10px',
            boxShadow: isDarkMode ? '0 20px 50px rgba(0, 0, 0, 0.7)' : '0 20px 50px rgba(0, 0, 0, 0.35)',
            maxHeight: '92vh',
            overflowY: 'auto',
            position: 'relative',
            zIndex: 9001,
            boxSizing: 'border-box',
          }}
        >
          {/* ── Loading State ── */}
          {loading && (
            <div className="flex flex-col justify-center items-center py-24 gap-3">
              <div className="w-10 h-10 rounded-full border-3 border-amber-200 border-t-amber-500 animate-spin" />
              <span className={`text-sm font-medium ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
                {t('publicProfile.loading', 'Loading profile...')}
              </span>
            </div>
          )}

          {/* ── Error State ── */}
          {!loading && (error || !profile) && (
            <div className="flex flex-col items-center justify-center py-16 px-6 text-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-red-100 flex items-center justify-center text-red-500">
                <FiAlertTriangle size={24} />
              </div>
              <div className={`text-lg font-bold ${isDarkMode ? 'text-white' : 'text-black'}`}>
                {t('publicProfile.notFoundTitle', 'Profile Not Found')}
              </div>
              <div className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'} max-w-[280px]`}>
                {error
                  ? (error === 'User not found'
                      ? t('publicProfile.userNotFound', 'User not found')
                      : error === 'Network error loading profile'
                        ? t('publicProfile.networkError', 'Network error loading profile')
                        : error)
                  : t('publicProfile.notFoundDesc', 'This user does not exist or has been removed.')}
              </div>
              <button
                onClick={onClose}
                className="mt-2 px-5 py-2 rounded-xl bg-black text-white font-semibold text-sm hover:bg-neutral-800 transition-colors"
              >
                {t('publicProfile.close', 'Close')}
              </button>
            </div>
          )}

          {/* ── Profile Content ── */}
          {!loading && profile && (
            profile.isPrivate ? (
              /* ── Private Profile View ── */
              <div
                style={{
                  width: '100%',
                  minHeight: '382px',
                  borderRadius: '20px',
                  background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(248, 245, 239, 1)',
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '40px 20px',
                  boxSizing: 'border-box',
                }}
              >
                {/* Bottom Right Corner Rainbow Background Graphic */}
                <img
                  src="/coins/confirmbottom.png"
                  alt=""
                  className="absolute bottom-0 right-0 pointer-events-none z-0 select-none"
                  style={{
                    maxWidth: '240px',
                    objectFit: 'contain',
                  }}
                />

                {/* Close Button Top Right */}
                <button
                  onClick={onClose}
                  aria-label="Close profile popup"
                  className={`absolute top-3.5 right-3.5 w-6 h-6 rounded-full ${isDarkMode ? 'bg-white text-black' : 'bg-black text-white'} flex items-center justify-center cursor-pointer hover:opacity-80 active:scale-95 transition-all z-20 shadow-sm`}
                >
                  <FiX size={14} className={isDarkMode ? 'text-black' : 'text-white'} strokeWidth={3} />
                </button>

                {/* Center White Card */}
                <div
                  style={{
                    background: isDarkMode ? 'rgba(12, 14, 17, 1)' : '#FFFFFF',
                    borderRadius: '24px',
                    padding: '28px 32px 28px 32px',
                    minWidth: '240px',
                    maxWidth: '280px',
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    textAlign: 'center',
                    position: 'relative',
                    zIndex: 10,
                    boxShadow: '0 4px 20px rgba(0, 0, 0, 0.04)',
                    boxSizing: 'border-box',
                  }}
                >
                  {/* Avatar */}
                  <div
                    style={{
                      width: '72px',
                      height: '72px',
                      borderRadius: '50%',
                      overflow: 'hidden',
                      flexShrink: 0,
                      border: `2px solid ${tierBorderColor}`,
                      boxSizing: 'border-box',
                    }}
                    className="bg-neutral-100 shadow-sm flex items-center justify-center"
                  >
                    <UserAvatar
                      user={profile}
                      size="100%"
                      textClassName="text-[28px] font-bold"
                    />
                  </div>

                  {/* Display Name */}
                  <h3
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '24px',
                      lineHeight: '1.2',
                      letterSpacing: '-0.02em',
                      color: isDarkMode ? '#FFFFFF' : '#000000',
                      margin: '14px 0 0 0',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      maxWidth: '100%',
                    }}
                  >
                    {profile.displayName}
                  </h3>

                  {/* Joined Date Pill */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: '8px',
                      marginBottom: '0',
                    }}
                  >
                    <div
                      style={{
                        width: 'auto',
                        minWidth: 'fit-content',
                        height: '21px',
                        gap: '4px',
                        borderRadius: '100px',
                        padding: isEn ? '2px 8px' : '2px 7px',
                        background: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxSizing: 'border-box',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                        opacity: 1,
                        transform: 'rotate(0deg)',
                      }}
                    >
                      <img
                        src="/coins/userprofiledate.png"
                        alt="calendar"
                        style={{
                          width: '13px',
                          height: '13px',
                          objectFit: 'contain',
                          flexShrink: 0,
                          filter: isDarkMode ? 'brightness(0) invert(1)' : 'none',
                        }}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                      <span
                        style={{
                          fontFamily: '"Poppins", sans-serif',
                          fontWeight: 500,
                          fontSize: isEn ? '12px' : '11.5px',
                          lineHeight: '1',
                          letterSpacing: '0%',
                          textAlign: 'center',
                          color: isDarkMode ? '#FFFFFF' : '#1E293B',
                          whiteSpace: 'nowrap',
                          display: 'block',
                        }}
                      >
                        {t('publicProfile.joined', {
                          date: formatJoinedDate(profile.createdAt, dateLocale) || '2026',
                          defaultValue: `Joined ${formatJoinedDate(profile.createdAt, dateLocale) || '2026'}`
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Private Profile Pill Badge Inside Card */}
                  <div
                    style={{
                      marginTop: '16px',
                      background: 'rgba(36, 50, 77, 1)',
                      borderRadius: '100px',
                      padding: '6px 14px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
                    }}
                  >
                    <img
                      src="/coins/privteprfoile.png"
                      alt="private"
                      style={{
                        width: '15px',
                        height: '15px',
                        objectFit: 'contain',
                        flexShrink: 0,
                      }}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                    <span
                      style={{
                        fontFamily: '"Poppins", sans-serif',
                        fontWeight: 500,
                        fontSize: '12px',
                        lineHeight: '1',
                        letterSpacing: '0%',
                        color: '#FFFFFF',
                      }}
                    >
                      {t('publicProfile.privateBadge', 'This profile is private.')}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col w-full">
                {/* Inner Top Card: width 606px, min-height 224px, background rgba(248, 245, 239, 1), border-radius 16px */}
                <div
                  style={{
                    width: '100%',
                    minHeight: '224px',
                    borderRadius: '16px',
                    background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(248, 245, 239, 1)',
                    padding: '16px 6px 6px 6px',
                    position: 'relative',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  {/* Close Button inside top-right of inner card */}
                  <button
                    onClick={onClose}
                    aria-label="Close profile popup"
                    style={{
                      width: '18px',
                      height: '18px',
                      borderRadius: '50%',
                      opacity: 1,
                      transform: 'rotate(0deg)',
                    }}
                    className={`absolute top-3.5 right-3.5 ${isDarkMode ? 'bg-white text-black' : 'bg-black text-white'} flex items-center justify-center cursor-pointer hover:opacity-80 active:scale-95 transition-all z-10 shadow-sm`}
                  >
                    <FiX size={10} className={isDarkMode ? 'text-black' : 'text-white'} strokeWidth={2.5} />
                  </button>

                  {/* Profile Header: height 70px, gap 20px on desktop, tighter gap on mobile */}
                  <div
                    style={{
                      height: '70px',
                      display: 'flex',
                      alignItems: 'center',
                      paddingRight: '36px',
                    }}
                    className="gap-2 sm:gap-[20px] pl-1.5 sm:pl-[10px]"
                  >
                    {/* Avatar: width 70px, height 70px, border-width 2px, color same as rank */}
                    <div
                      style={{
                        width: '70px',
                        height: '70px',
                        borderRadius: '50%',
                        overflow: 'hidden',
                        flexShrink: 0,
                        border: `2px solid ${tierBorderColor}`,
                        boxSizing: 'border-box',
                        opacity: 1,
                        transform: 'rotate(0deg)',
                      }}
                      className="bg-neutral-200 shadow-sm flex items-center justify-center"
                    >
                      <UserAvatar
                        user={profile}
                        size="100%"
                        textClassName="text-[26px] font-bold"
                      />
                    </div>

                    {/* Info Layout */}
                    <div
                      style={{
                        width: 'auto',
                        minWidth: 0,
                        maxWidth: 'calc(100% - 90px)',
                        flex: 1,
                        height: '54px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        opacity: 1,
                      }}
                    >
                      {/* Username Layout */}
                      <div
                        style={{
                          width: '100%',
                          height: '18px',
                          display: 'flex',
                          alignItems: 'center',
                          overflow: 'visible',
                          opacity: 1,
                          transform: 'rotate(0deg)',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: '"Bricolage Grotesque", sans-serif',
                            fontWeight: 700,
                            fontSize: '27px',
                            lineHeight: '1',
                            letterSpacing: '-0.02em',
                            color: isDarkMode ? '#FFFFFF' : '#000000',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            display: 'block',
                          }}
                        >
                          {profile.displayName}
                        </span>
                      </div>

                      {/* Badges Row: auto width, height 21px, gap 5px */}
                      <div
                        style={{
                          width: 'auto',
                          height: '21px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          opacity: 1,
                          transform: 'rotate(0deg)',
                        }}
                      >
                        {/* Joined Date Pill: auto width, height 21px, gap 4px, border-radius 100px, padding: 2px 8px, background: white */}
                        <div
                          style={{
                            width: 'auto',
                            minWidth: 'fit-content',
                            height: '21px',
                            gap: '4px',
                            borderRadius: '100px',
                            padding: isEn ? '2px 8px' : '2px 7px',
                            background: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxSizing: 'border-box',
                            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                            opacity: 1,
                            transform: 'rotate(0deg)',
                          }}
                        >
                          <img
                            src="/coins/userprofiledate.png"
                            alt="calendar"
                            style={{
                              width: '13px',
                              height: '13px',
                              objectFit: 'contain',
                              flexShrink: 0,
                              filter: isDarkMode ? 'brightness(0) invert(1)' : 'none',
                            }}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                          <span
                            style={{
                              fontFamily: '"Poppins", sans-serif',
                              fontWeight: 500,
                              fontSize: isEn ? '12px' : '11.5px',
                              lineHeight: '1',
                              letterSpacing: '0%',
                              textAlign: 'center',
                              color: isDarkMode ? '#FFFFFF' : '#1E293B',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.joined', {
                              date: formatJoinedDate(profile.createdAt, dateLocale) || '2026',
                              defaultValue: `Joined ${formatJoinedDate(profile.createdAt, dateLocale) || '2026'}`
                            })}
                          </span>
                        </div>

                        {/* VIP Tier Rank Badge: width auto, height 21px, border-radius 100px */}
                        <div
                          style={{
                            minWidth: '60px',
                            width: 'auto',
                            height: '21px',
                            borderRadius: '100px',
                            paddingTop: '2px',
                            paddingRight: '10px',
                            paddingBottom: '2px',
                            paddingLeft: '10px',
                            background: tierMeta.pillGradient,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxSizing: 'border-box',
                            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                            opacity: 1,
                            transform: 'rotate(0deg)',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Poppins", sans-serif',
                              fontWeight: 600,
                              fontSize: '12px',
                              lineHeight: '1',
                              letterSpacing: '0%',
                              textAlign: 'center',
                              color: '#FFFFFF',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {rankLabel}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4 Stats Boxes inside the cream card with pure white background */}
                  <div
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      marginTop: '16px',
                    }}
                    className="grid grid-cols-2 sm:grid-cols-4 gap-[10px] sm:gap-[5px]"
                  >
                    {/* Box 1: Coin's Earned */}
                    <div
                      style={{
                        width: '100%',
                        height: '105px',
                        minHeight: '105px',
                        borderRadius: '13px',
                        paddingTop: '14px',
                        paddingRight: isEn ? '11px' : '8px',
                        paddingBottom: '14px',
                        paddingLeft: isEn ? '11px' : '8px',
                        background: isDarkMode ? 'rgba(12, 14, 17, 1)' : 'rgba(255, 255, 255, 1)',
                        gap: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                        opacity: 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <img
                          src="/coins/userprofilecoin.png"
                          alt="coin"
                          style={{ width: '15px', height: '15px', objectFit: 'contain', flexShrink: 0 }}
                        />
                        <span
                          style={{
                            fontFamily: '"Bricolage Grotesque", sans-serif',
                            fontWeight: 700,
                            fontSize: '20px',
                            lineHeight: '1',
                            letterSpacing: '-0.02em',
                            color: isDarkMode ? '#E5A00D' : '#C59114',
                            whiteSpace: 'nowrap',
                            display: 'inline-block',
                          }}
                        >
                          {formatCoins(profile.earningsThisMonth || 0)}
                        </span>
                      </div>
                      <div
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                        }}
                        className="flex flex-col justify-start sm:justify-between h-auto sm:h-[36px] gap-[13px]"
                      >
                        <div
                          style={{
                            width: '100%',
                            height: '9px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Bricolage Grotesque", sans-serif',
                              fontWeight: 700,
                              fontSize: isEn ? '14px' : '13px',
                              lineHeight: '1',
                              letterSpacing: '-0.02em',
                              color: isDarkMode ? '#FFFFFF' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.coinsEarned', "Coin's Earned")}
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: '8px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Poppins", sans-serif',
                              fontWeight: 400,
                              fontSize: '12px',
                              lineHeight: '1',
                              letterSpacing: '0%',
                              color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.thisMonth', 'This Month')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Box 2: Total Earning */}
                    <div
                      style={{
                        width: '100%',
                        height: '105px',
                        minHeight: '105px',
                        borderRadius: '13px',
                        paddingTop: '14px',
                        paddingRight: isEn ? '11px' : '8px',
                        paddingBottom: '14px',
                        paddingLeft: isEn ? '11px' : '8px',
                        background: isDarkMode ? 'rgba(12, 14, 17, 1)' : 'rgba(255, 255, 255, 1)',
                        gap: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                        opacity: 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <img
                          src="/coins/userprofilecoin.png"
                          alt="coin"
                          style={{ width: '15px', height: '15px', objectFit: 'contain', flexShrink: 0 }}
                        />
                        <span
                          style={{
                            fontFamily: '"Bricolage Grotesque", sans-serif',
                            fontWeight: 700,
                            fontSize: '20px',
                            lineHeight: '1',
                            letterSpacing: '-0.02em',
                            color: isDarkMode ? '#E5A00D' : '#C59114',
                            whiteSpace: 'nowrap',
                            display: 'inline-block',
                          }}
                        >
                          {formatCoins(profile.totalEarned || 0)}
                        </span>
                      </div>
                      <div
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                        }}
                        className="flex flex-col justify-start sm:justify-between h-auto sm:h-[36px] gap-[13px]"
                      >
                        <div
                          style={{
                            width: '100%',
                            height: '9px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Bricolage Grotesque", sans-serif',
                              fontWeight: 700,
                              fontSize: isEn ? '14px' : '13px',
                              lineHeight: '1',
                              letterSpacing: '-0.02em',
                              color: isDarkMode ? '#FFFFFF' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.totalEarning', 'Total Earning')}
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: '8px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Poppins", sans-serif',
                              fontWeight: 400,
                              fontSize: '12px',
                              lineHeight: '1',
                              letterSpacing: '0%',
                              color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.allTime', 'All Time')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Box 3: Referred Affiliates */}
                    <div
                      style={{
                        width: '100%',
                        height: '105px',
                        minHeight: '105px',
                        borderRadius: '13px',
                        paddingTop: '14px',
                        paddingRight: isEn ? '11px' : '8px',
                        paddingBottom: '14px',
                        paddingLeft: isEn ? '11px' : '8px',
                        background: isDarkMode ? 'rgba(12, 14, 17, 1)' : 'rgba(255, 255, 255, 1)',
                        gap: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                        opacity: 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center' }}>
                        <span
                          style={{
                            fontFamily: '"Bricolage Grotesque", sans-serif',
                            fontWeight: 700,
                            fontSize: '20px',
                            lineHeight: '1',
                            letterSpacing: '-0.02em',
                            color: isDarkMode ? '#94A3B8' : '#1E293B',
                            whiteSpace: 'nowrap',
                            display: 'inline-block',
                          }}
                        >
                          {(profile.referredCount || 0).toLocaleString('de-DE')}
                        </span>
                      </div>
                      <div
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                        }}
                        className="flex flex-col justify-start sm:justify-between h-auto sm:h-[36px] gap-[13px]"
                      >
                        <div
                          style={{
                            width: '100%',
                            height: '9px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Bricolage Grotesque", sans-serif',
                              fontWeight: 700,
                              fontSize: isEn ? '14px' : '13px',
                              lineHeight: '1',
                              letterSpacing: '-0.02em',
                              color: isDarkMode ? '#FFFFFF' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.referredAffiliates', 'Referred Affiliates')}
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: '8px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Poppins", sans-serif',
                              fontWeight: 400,
                              fontSize: '12px',
                              lineHeight: '1',
                              letterSpacing: '0%',
                              color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.allTime', 'All Time')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Box 4: Task Completed */}
                    <div
                      style={{
                        width: '100%',
                        height: '105px',
                        minHeight: '105px',
                        borderRadius: '13px',
                        paddingTop: '14px',
                        paddingRight: isEn ? '11px' : '8px',
                        paddingBottom: '14px',
                        paddingLeft: isEn ? '11px' : '8px',
                        background: isDarkMode ? 'rgba(12, 14, 17, 1)' : 'rgba(255, 255, 255, 1)',
                        gap: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                        opacity: 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center' }}>
                        <span
                          style={{
                            fontFamily: '"Bricolage Grotesque", sans-serif',
                            fontWeight: 700,
                            fontSize: '20px',
                            lineHeight: '1',
                            letterSpacing: '-0.02em',
                            color: isDarkMode ? '#94A3B8' : '#1E293B',
                            whiteSpace: 'nowrap',
                            display: 'inline-block',
                          }}
                        >
                          {(profile.tasksCompletedCount || 0).toLocaleString('de-DE')}
                        </span>
                      </div>
                      <div
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                        }}
                        className="flex flex-col justify-start sm:justify-between h-auto sm:h-[36px] gap-[13px]"
                      >
                        <div
                          style={{
                            width: '100%',
                            height: '9px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Bricolage Grotesque", sans-serif',
                              fontWeight: 700,
                              fontSize: isEn ? '14px' : '13px',
                              lineHeight: '1',
                              letterSpacing: '-0.02em',
                              color: isDarkMode ? '#FFFFFF' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.taskCompleted', 'Task Completed')}
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: '8px',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'visible',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: '"Poppins", sans-serif',
                              fontWeight: 400,
                              fontSize: '12px',
                              lineHeight: '1',
                              letterSpacing: '0%',
                              color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#000000',
                              whiteSpace: 'nowrap',
                              display: 'block',
                            }}
                          >
                            {t('publicProfile.allTime', 'All Time')}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Recent Activity Section */}
                <div className="pt-4 pb-2 w-full" style={{ width: '100%' }}>
                  <div
                    style={{
                      width: '100%',
                      height: '13px',
                      display: 'flex',
                      alignItems: 'center',
                      marginBottom: '12px',
                      overflow: 'visible',
                    }}
                  >
                    <h3
                      style={{
                        fontFamily: '"Bricolage Grotesque", sans-serif',
                        fontWeight: 700,
                        fontSize: '20px',
                        lineHeight: '1',
                        letterSpacing: '-0.02em',
                        color: isDarkMode ? '#FFFFFF' : '#000000',
                        margin: 0,
                        whiteSpace: 'nowrap',
                        display: 'block',
                      }}
                    >
                      {t('publicProfile.recentActivity', 'Recent Activity')}
                    </h3>
                  </div>

                  {recentOffers.length === 0 ? (
                    <div
                      style={{
                        background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(248, 245, 239, 1)',
                        borderRadius: '16px',
                        color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#64748B',
                      }}
                      className="p-4 text-center text-[13px] font-medium"
                    >
                      {t('publicProfile.noRecentActivity', 'No recent activity found.')}
                    </div>
                  ) : (() => {
                    const totalPages = Math.ceil(recentOffers.length / ITEMS_PER_PAGE);
                    const start = (activityPage - 1) * ITEMS_PER_PAGE;
                    const pageOffers = recentOffers.slice(start, start + ITEMS_PER_PAGE);

                    return (
                      <div className="flex flex-col gap-2">
                        {pageOffers.map((offer) => {
                          const offerLines = getTransactionLines(offer);
                          const parsedLines = offerLines ? null : parseOfferDescription(offer, t);
                          const heading = offerLines ? offerLines.primary : parsedLines.heading;
                          const subText = offerLines ? offerLines.secondary : parsedLines.subText;

                          return (
                            <div
                              key={offer._id}
                              style={{
                                background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(248, 245, 239, 1)',
                                borderRadius: '16px',
                              }}
                              className="p-3.5 px-4 flex items-center justify-between gap-4"
                            >
                              <OfferThumb item={offer} title={heading} images={offerImages} className="w-10 h-10 md:w-11 md:h-11" />
                              {/* Left: Combined layout */}
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  justifyContent: 'center',
                                  gap: '4px',
                                  boxSizing: 'border-box',
                                  flex: '1',
                                  minWidth: '0',
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    overflow: 'visible',
                                  }}
                                >
                                  <span
                                    style={{
                                      fontFamily: '"Bricolage Grotesque", sans-serif',
                                      fontWeight: 700,
                                      fontSize: '15px',
                                      lineHeight: '1.25',
                                      letterSpacing: '-0.02em',
                                      color: isDarkMode ? '#FFFFFF' : '#000000',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      display: 'block',
                                      paddingBottom: '2px',
                                    }}
                                  >
                                    {heading}
                                  </span>
                                </div>
                                {subText && (
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      overflow: 'visible',
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontFamily: '"Poppins", sans-serif',
                                        fontWeight: 500,
                                        fontSize: '12px',
                                        lineHeight: '1.35',
                                        letterSpacing: '0%',
                                        color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#000000',
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        display: 'block',
                                        paddingBottom: '3px',
                                      }}
                                    >
                                      {subText}
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* Right: Combined layout anchored to right */}
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'flex-end',
                                  justifyContent: 'center',
                                  gap: '4px',
                                  boxSizing: 'border-box',
                                  flexShrink: 0,
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    overflow: 'visible',
                                  }}
                                >
                                  <img
                                    src="/coins/userprofilecoin.png"
                                    alt="coin"
                                    style={{ width: '16px', height: '16px', objectFit: 'contain', flexShrink: 0 }}
                                  />
                                  <div
                                    style={{
                                      width: 'auto',
                                      display: 'flex',
                                      alignItems: 'center',
                                      overflow: 'visible',
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontFamily: '"Bricolage Grotesque", sans-serif',
                                        fontWeight: 700,
                                        fontSize: '20px',
                                        lineHeight: '1.2',
                                        letterSpacing: '-0.02em',
                                        color: isDarkMode ? '#E5A00D' : '#B8860B',
                                        whiteSpace: 'nowrap',
                                        display: 'block',
                                        paddingBottom: '1px',
                                      }}
                                    >
                                      {offer.amount > 0 ? '+' : ''}{formatCoins(offer.amount)}
                                    </span>
                                  </div>
                                </div>
                                <div
                                  style={{
                                    width: 'auto',
                                    display: 'flex',
                                    alignItems: 'center',
                                    overflow: 'visible',
                                  }}
                                >
                                  <span
                                    style={{
                                      fontFamily: '"Poppins", sans-serif',
                                      fontWeight: 400,
                                      fontSize: '12px',
                                      lineHeight: '1.35',
                                      letterSpacing: '0%',
                                      color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : '#000000',
                                      whiteSpace: 'nowrap',
                                      display: 'block',
                                      paddingBottom: '3px',
                                    }}
                                  >
                                    {formatDate(offer.createdAt, dateLocale)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {/* Pagination Controls */}
                        {totalPages > 1 && (
                          <div className="flex items-center justify-center gap-2 mt-2 pt-1">
                            <button
                              onClick={() => setActivityPage((p) => Math.max(1, p - 1))}
                              disabled={activityPage === 1}
                              className={`w-7 h-7 rounded-full flex items-center justify-center ${isDarkMode ? 'bg-[rgba(23,26,29,1)] border border-white/10 text-white hover:bg-[rgba(34,39,48,1)]' : 'bg-white border-[#E2E8F0] text-[#1E293B] hover:bg-slate-50'} disabled:opacity-30 disabled:cursor-not-allowed transition-all text-xs font-bold`}
                            >
                              <FiChevronLeft size={14} />
                            </button>
                            {Array.from({ length: totalPages }).map((_, idx) => (
                              <button
                                key={idx + 1}
                                onClick={() => setActivityPage(idx + 1)}
                                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${activityPage === idx + 1
                                    ? (isDarkMode ? 'bg-white text-black shadow-sm' : 'bg-[#1E293B] text-white shadow-sm')
                                    : (isDarkMode ? 'bg-[rgba(23,26,29,1)] border border-white/10 text-[#94A3B8] hover:text-white' : 'bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#1E293B]')
                                  }`}
                              >
                                {idx + 1}
                              </button>
                            ))}
                            <button
                              onClick={() => setActivityPage((p) => Math.min(totalPages, p + 1))}
                              disabled={activityPage === totalPages}
                              className={`w-7 h-7 rounded-full flex items-center justify-center ${isDarkMode ? 'bg-[rgba(23,26,29,1)] border border-white/10 text-white hover:bg-[rgba(34,39,48,1)]' : 'bg-white border-[#E2E8F0] text-[#1E293B] hover:bg-slate-50'} disabled:opacity-30 disabled:cursor-not-allowed transition-all text-xs font-bold`}
                            >
                              <FiChevronRight size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default PublicProfileModal;
