import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import PublicProfileModal from './PublicProfileModal';
import UserAvatar from './UserAvatar';
import { useTheme } from '../contexts/ThemeContext';
import { io } from 'socket.io-client';
import { getBonusFeedDisplay, getEarningDisplay, getLiveFeedDisplay, getWithdrawalFeedDisplay } from '../utils/earningDisplay';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOCKET_URL = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '')
  : 'http://localhost:5000';

// Global cache in memory so navigating across pages has ZERO delay and NO fake flash
let cachedEarningsGlobal = [];

// Avatar color palette for letter badges
const AVATAR_COLORS = [
  'bg-[#F59E0B]', // Amber
  'bg-[#22C55E]', // Green
  'bg-[#6366F1]', // Indigo
  'bg-[#06B6D4]', // Cyan
  'bg-[#8B5CF6]', // Purple
  'bg-[#EC4899]', // Pink
  'bg-[#10B981]', // Emerald
  'bg-[#3B82F6]', // Blue
];

const getAvatarColor = (name = '') => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % AVATAR_COLORS.length;
  return AVATAR_COLORS[index];
};

const LiveEarningsBar = () => {
  const { isDarkMode } = useTheme();
  const { t } = useTranslation();
  const [earnings, setEarnings] = useState(() => cachedEarningsGlobal);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hoveredData, setHoveredData] = useState(null);
  const socketRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const isFetchingMoreRef = useRef(false);

  // Sync state with global cache
  const updateEarnings = useCallback((updater) => {
    setEarnings((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      cachedEarningsGlobal = next;
      return next;
    });
  }, []);

  // Initial fetch on mount (only replaces if cache is empty or refreshes)
  useEffect(() => {
    const fetchInitial = async () => {
      try {
        const res = await fetch(`${API}/public/recent-earnings?limit=20&skip=0`);
        const data = await res.json();
        if (data.success && Array.isArray(data.earnings)) {
          updateEarnings(data.earnings);
          if (data.earnings.length < 20) setHasMore(false);
        }
      } catch (err) {
        console.error('Failed to load recent earnings', err);
      }
    };

    if (cachedEarningsGlobal.length === 0) {
      fetchInitial();
    }

    // Socket listener for real-time live feed updates
    try {
      socketRef.current = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
      socketRef.current.on('newEarning', (newTx) => {
        updateEarnings((prev) => {
          const updated = [newTx, ...prev.filter((t) => t._id !== newTx._id)];
          return updated;
        });
      });
    } catch (err) {
      console.warn('Socket connection error:', err);
    }

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [updateEarnings]);

  // Load more when scrolled near the end
  const loadMore = useCallback(async () => {
    if (isFetchingMoreRef.current || !hasMore) return;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);

    try {
      const currentCount = cachedEarningsGlobal.length;
      const res = await fetch(`${API}/public/recent-earnings?limit=20&skip=${currentCount}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.earnings)) {
        if (data.earnings.length === 0) {
          setHasMore(false);
        } else {
          updateEarnings((prev) => {
            const existingIds = new Set(prev.map((e) => e._id));
            const newItems = data.earnings.filter((e) => !existingIds.has(e._id));
            return [...prev, ...newItems];
          });
          if (data.earnings.length < 20) {
            setHasMore(false);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load more earnings', err);
    } finally {
      isFetchingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, updateEarnings]);

  // Scroll event handler for horizontal infinite scroll + wheel support
  const handleScroll = () => {
    if (hoveredData) setHoveredData(null);
    const el = scrollContainerRef.current;
    if (!el) return;
    const { scrollLeft, clientWidth, scrollWidth } = el;
    if (scrollWidth - (scrollLeft + clientWidth) < 250) {
      loadMore();
    }
  };

  // Desktop: drag the feed with the mouse (touch screens already swipe natively).
  // A drag of more than a few pixels does not open the user's profile on release.
  const dragRef = useRef({ active: false, startX: 0, startScroll: 0, moved: false });

  const handlePointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    dragRef.current = { active: true, startX: e.clientX, startScroll: el.scrollLeft, moved: false };
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    const el = scrollContainerRef.current;
    if (!drag.active || !el) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) > 5) {
      drag.moved = true;
      el.style.scrollBehavior = 'auto';
      if (hoveredData) setHoveredData(null);
    }
    if (drag.moved) el.scrollLeft = drag.startScroll - dx;
  };

  const endDrag = () => {
    const el = scrollContainerRef.current;
    if (el) el.style.scrollBehavior = 'smooth';
    dragRef.current.active = false;
  };

  const handleClickCapture = (e) => {
    if (dragRef.current.moved) {
      e.stopPropagation();
      e.preventDefault();
      dragRef.current.moved = false;
    }
  };

  const handleWheel = (e) => {
    if (scrollContainerRef.current) {
      if (e.deltaY !== 0) {
        scrollContainerRef.current.scrollLeft += e.deltaY;
        handleScroll();
      }
    }
  };

const BONUS_SUBTITLE_FALLBACKS = {
  daily_bonus: 'Task: Claimed Daily Bonus',
  leaderboard_reward: 'Task: Leaderboard Prize',
  vip_reward: 'Task: VIP Reward',
  promo_code: 'Task: Redeemed Promo Code',
  referral_reward: 'Task: Affiliate Earnings',
  mission_reward: 'Task: Completed Mission',
  admin_adjustment: 'Task: Admin Adjustment',
};

  // Format details helper - absolutely no negative numbers or minus signs
  const getDetails = (tx) => {
    const rawAmount = Math.abs(Number(tx.amount) || 0);

    if (tx.isWithdrawal || tx.transactionType === 'withdrawal') {
      const usdValue = rawAmount >= 1000
        ? (rawAmount / 1000).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
        : rawAmount.toLocaleString('de-DE');
      const withdrawal = getWithdrawalFeedDisplay(tx);

      return {
        amountStr: `$${usdValue}`,
        isCoin: false,
        isWithdrawal: true,
        method: withdrawal.label,
        sourceLine: withdrawal.label,
        detailLine: '',
        hasOfferDetails: true,
        hasPopup: true,
        popupTitle: withdrawal.bookTitle || 'Withdrawal Completed',
        popupSubtitle: withdrawal.bookTitle ? 'Method: Book' : `Method: ${withdrawal.label}`,
        color: 'rgba(2, 121, 64, 1)',
      };
    }

    // Earnings
    let offerwall = 'System';
    let task = 'Completed Task';
    let taskCategory = 'Task: System Bonus';
    let hasOfferDetails = false;
    let popup = null;
    const hasPopup = true;

    const bonusDisplay = getBonusFeedDisplay(tx);
    if (bonusDisplay) {
      offerwall = 'Rewards';
      task = bonusDisplay.sourceLine;
      taskCategory = bonusDisplay.detailLine;
      hasOfferDetails = true;
      popup = {
        title: bonusDisplay.sourceLine,
        subtitle: bonusDisplay.detailLine || BONUS_SUBTITLE_FALLBACKS[tx.transactionType] || 'Task completed',
      };
    } else {
      // Offer-style earnings: a visible two-line provider/offer block inside the
      // chip. getEarningDisplay() stays untouched for transaction history.
      const liveDisplay = getLiveFeedDisplay(tx);
      if (liveDisplay) {
        task = liveDisplay.sourceLine;
        taskCategory = liveDisplay.detailLine;
        hasOfferDetails = true;
        const hasOfferName = Boolean(
          liveDisplay.detailLine && liveDisplay.detailLine !== 'Offer details unavailable'
        );
        if (liveDisplay.isMultiStep && liveDisplay.stepLabel) {
          popup = {
            title: liveDisplay.stepLabel,
            subtitle: hasOfferName
              ? `${liveDisplay.sourceLine} · ${liveDisplay.detailLine}`
              : liveDisplay.sourceLine,
          };
        } else {
          popup = {
            title: hasOfferName ? liveDisplay.detailLine : liveDisplay.sourceLine,
            subtitle: hasOfferName ? liveDisplay.sourceLine : 'Task: Completed offer',
          };
        }
      } else {
        const display = getEarningDisplay(tx);
        task = display.primary || tx.description || '';
        taskCategory = display.secondary || '';
      }
    }

    const amountStr = rawAmount.toLocaleString('de-DE');

    return {
      amountStr,
      isCoin: true,
      isWithdrawal: false,
      offerwall,
      task,
      taskCategory,
      sourceLine: task,
      detailLine: taskCategory,
      hasOfferDetails,
      hasPopup,
      popupTitle: popup ? popup.title : task,
      popupSubtitle: popup ? popup.subtitle : (taskCategory || 'Task completed'),
      color: 'rgba(231, 171, 24, 1)',
    };
  };

  return (
    <>
      <style>{`
        .hide-scroll::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
        .hide-scroll {
          -ms-overflow-style: none !important;
          scrollbar-width: none !important;
        }
      `}</style>

      {/* Main Container */}
      <section
        id="live-feed-bar"
        className="w-full relative z-30 flex items-center transition-all select-none overflow-hidden"
        style={{
          height: '52px',
          background: isDarkMode ? 'rgba(27, 32, 40, 1)' : 'rgba(222, 223, 247, 1)',
          paddingTop: '8px',
          paddingBottom: '8px',
          opacity: 1,
          transform: 'rotate(0deg)',
        }}
      >
        {/* Left Section: "• Live Feed" Title & Live Pulse (Fixed on left) */}
        <div
          className="flex items-center shrink-0 z-20 pl-4 md:pl-8 lg:pl-[56px] pr-2 h-full relative"
          style={{
            background: isDarkMode ? 'rgba(27, 32, 40, 1)' : 'rgba(222, 223, 247, 1)',
            gap: '8px',
          }}
        >
          <div className="flex items-center gap-[8px]">
            {/* Live Indicator Dot with subtle ambient glow */}
            <span className="relative flex h-[10px] w-[10px] items-center justify-center">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75"></span>
              <span className="relative inline-flex rounded-full h-[8px] w-[8px] bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.6)]"></span>
            </span>

            {/* Live Feed Title - Exact Spec */}
            <span
              style={{
                fontFamily: '"Bricolage Grotesque", sans-serif',
                fontWeight: 700,
                fontSize: '18px',
                lineHeight: '100%',
                letterSpacing: '-0.02em',
                color: isDarkMode ? '#FFFFFF' : '#0E0F0C',
                opacity: 1,
                transform: 'rotate(0deg)',
                display: 'inline-flex',
                alignItems: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              {t('nav.liveFeed')}
            </span>
          </div>

          {/* Natural 20px Edge Fade */}
          <div
            className="absolute left-full top-0 bottom-0 w-5 pointer-events-none z-20"
            style={{
              background: isDarkMode
                ? 'linear-gradient(to right, rgba(27, 32, 40, 1) 0%, rgba(27, 32, 40, 0) 100%)'
                : 'linear-gradient(to right, rgba(222, 223, 247, 1) 0%, rgba(222, 223, 247, 0) 100%)',
            }}
          />
        </div>

        {/* Right Fade Mask */}
        <div
          className="absolute right-0 top-0 bottom-0 w-6 pointer-events-none z-10"
          style={{
            background: isDarkMode
              ? 'linear-gradient(to left, rgba(27, 32, 40, 1) 0%, rgba(27, 32, 40, 0) 100%)'
              : 'linear-gradient(to left, rgba(222, 223, 247, 1) 0%, rgba(222, 223, 247, 0) 100%)',
          }}
        />

        {/* Scrollable Container */}
        <div className="relative flex-1 h-full z-0 overflow-hidden">
          <div
            ref={scrollContainerRef}
            onWheel={handleWheel}
            onScroll={handleScroll}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerLeave={endDrag}
            onClickCapture={handleClickCapture}
            onDragStart={(e) => e.preventDefault()}
            className="absolute inset-0 flex items-center gap-[6px] overflow-x-auto overflow-y-hidden whitespace-nowrap hide-scroll pl-1 pr-6 cursor-grab active:cursor-grabbing pointer-events-auto"
            style={{
              scrollbarWidth: 'none',
              msOverflowStyle: 'none',
              scrollBehavior: 'smooth',
            }}
          >
            {earnings.length === 0 ? (
              /* Subtle loading skeleton chips if first visit has 0 cache */
              <div className="flex items-center gap-[6px]">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={`skel-${n}`}
                    className="animate-pulse flex items-center shrink-0"
                    style={{
                      width: '120px',
                      height: '36px',
                      borderRadius: '30px',
                      background: isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.6)',
                      gap: '8.57px',
                      padding: '6px 14px 6px 6px',
                    }}
                  >
                    <div className="w-[24px] h-[24px] rounded-full bg-black/10 shrink-0" />
                    <div className="h-3 w-12 bg-black/10 rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {earnings.map((tx, idx) => {
                  const details = getDetails(tx);
                  const displayName = tx.userId?.displayName || 'User';
                  const initialLetter = (displayName.charAt(0) || 'U').toUpperCase();
                  const avatarColor = getAvatarColor(displayName);
                  const key = tx._id || `item-${idx}`;

                  return (
                    <motion.div
                      key={key}
                      layout
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ duration: 0.2 }}
                      onClick={() => tx.userId?._id && setSelectedUserId(tx.userId._id)}
                      onMouseEnter={(e) => {
                        if (details.hasPopup === false) return;
                        if (typeof window !== 'undefined') {
                          if (window.innerWidth < 768 || (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches)) {
                            return;
                          }
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        setHoveredData({
                          tx,
                          details,
                          top: rect.bottom + 8,
                          left: rect.left + rect.width / 2,
                        });
                      }}
                      onMouseLeave={() => setHoveredData(null)}
                      className="relative inline-flex items-center shrink-0 transition-transform hover:scale-[1.02] cursor-pointer shadow-sm pointer-events-auto"
                      style={{
                        width: 'auto',
                        minWidth: 'fit-content',
                        height: '36px',
                        borderRadius: '30px',
                        opacity: 1,
                        transform: 'rotate(0deg)',
                        gap: '8.57px',
                        paddingTop: '6px',
                        paddingRight: '14px',
                        paddingBottom: '6px',
                        paddingLeft: '6px',
                        background: isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 1)',
                        boxSizing: 'border-box',
                      }}
                    >
                      {/* Avatar Circle: 24px x 24px */}
                      <UserAvatar
                        user={tx.userId}
                        displayName={displayName}
                        size={24}
                        textClassName="text-[11px] font-bold"
                        className="shrink-0 shadow-inner"
                      />

                      {/* Username & Amount Container */}
                      <div className="flex items-center gap-[6px] shrink-0 whitespace-nowrap">
                        {/* Username - Exact Spec */}
                        <span
                          style={{
                            fontFamily: '"Bricolage Grotesque", sans-serif',
                            fontWeight: 700,
                            fontSize: '18px',
                            lineHeight: '100%',
                            letterSpacing: '-0.02em',
                            color: isDarkMode ? '#FFFFFF' : 'rgba(14, 15, 12, 1)',
                            opacity: 1,
                            transform: 'rotate(0deg)',
                            whiteSpace: 'nowrap',
                            display: 'inline-flex',
                            alignItems: 'center',
                          }}
                        >
                          {displayName}
                        </span>

                        {/* Amount & Coin / Currency */}
                        <div className="flex items-center gap-[3px] shrink-0">
                          {details.isCoin ? (
                            <>
                              <img
                                src="/coins/procoinicon.png"
                                alt="Coin"
                                style={{
                                  width: '9px',
                                  height: '10px',
                                  opacity: 1,
                                  transform: 'rotate(0deg)',
                                  objectFit: 'contain',
                                  flexShrink: 0,
                                }}
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                }}
                              />
                              <span
                                style={{
                                  fontFamily: 'Poppins, sans-serif',
                                  fontWeight: 500,
                                  fontSize: '14px',
                                  lineHeight: '100%',
                                  letterSpacing: '0%',
                                  color: 'rgba(231, 171, 24, 1)',
                                  opacity: 1,
                                  transform: 'rotate(0deg)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {details.amountStr}
                              </span>
                            </>
                          ) : (
                            <span
                              style={{
                                fontFamily: 'Poppins, sans-serif',
                                fontWeight: 500,
                                fontSize: '14px',
                                lineHeight: '100%',
                                letterSpacing: '0%',
                                color: 'rgba(2, 121, 64, 1)',
                                opacity: 1,
                                transform: 'rotate(0deg)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {details.amountStr}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Visible provider/source + offer or credited step */}
                      {details.hasOfferDetails && (
                        <div
                          className="flex flex-col justify-center min-w-0"
                          style={{
                            maxWidth: 'clamp(130px, 26vw, 210px)',
                            paddingLeft: '8px',
                            borderLeft: `1px solid ${isDarkMode ? 'rgba(255, 255, 255, 0.12)' : 'rgba(14, 15, 12, 0.12)'}`,
                            gap: '2px',
                          }}
                        >
                          <span
                            className="truncate text-[9px] sm:text-[10px] leading-[12px]"
                            style={{
                              fontFamily: 'Poppins, sans-serif',
                              fontWeight: 600,
                              color: isDarkMode ? 'rgba(255, 255, 255, 0.92)' : 'rgba(14, 15, 12, 0.9)',
                            }}
                          >
                            {details.sourceLine}
                          </span>
                          {details.detailLine && (
                          <span
                            className="truncate text-[9px] sm:text-[10px] leading-[12px]"
                            style={{
                              fontFamily: 'Poppins, sans-serif',
                              fontWeight: 500,
                              color: isDarkMode ? 'rgba(255, 255, 255, 0.64)' : 'rgba(14, 15, 12, 0.62)',
                            }}
                          >
                            {details.detailLine}
                          </span>
                          )}
                        </div>
                      )}
                    </motion.div>
                  );
                })}

                {/* Loading indicator when scrolling loads more items */}
                {loadingMore && (
                  <div className="flex items-center gap-2 pl-2 pr-4 shrink-0">
                    <div className="w-4 h-4 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                  </div>
                )}
              </AnimatePresence>
            )}
          </div>
        </div>
      </section>

      {/* Floating Hover Tooltip: Rendered outside the scroll container directly below the hovered item */}
      {hoveredData && (
        <div
          className="hidden md:block fixed z-[999999] pointer-events-none transition-opacity duration-150"
          style={{
            top: `${hoveredData.top}px`,
            left: `${hoveredData.left}px`,
            transform: 'translateX(-50%)',
          }}
        >
          <div
            className="flex flex-col"
            style={{
              width: '214px',
              borderRadius: '16px',
              padding: '12px 13px 12px 13px',
              gap: '8px',
              background: isDarkMode ? 'rgba(12, 14, 17, 1)' : 'rgba(255, 255, 255, 1)',
              boxShadow: isDarkMode ? '0px 10px 25px 0px rgba(0, 0, 0, 0.6)' : '0px 10px 23px 0px rgba(0, 0, 0, 0.15)',
              border: isDarkMode ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(223, 225, 209, 0.8)',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* ── Top Row: Cream / Dark Pill Banner ── */}
            <div
              style={{
                width: '100%',
                height: '32px',
                borderRadius: '100px',
                background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(249, 247, 241, 1)',
                padding: '0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                boxSizing: 'border-box',
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontFamily: '"Poppins", sans-serif',
                  fontWeight: 500,
                  fontSize: '13px',
                  color: isDarkMode ? '#FFFFFF' : '#000000',
                  lineHeight: '100%',
                }}
              >
                {hoveredData.details.isWithdrawal ? 'Amount' : 'Earnd'}
              </span>

              <div className="flex items-center gap-1">
                {hoveredData.details.isCoin && (
                  <img
                    src="/coins/procoinicon.png"
                    alt="Coin"
                    style={{
                      width: '12px',
                      height: '12px',
                      objectFit: 'contain',
                      display: 'block',
                    }}
                    onError={(e) => {
                      e.currentTarget.src = '/coins/Coin.png';
                    }}
                  />
                )}
                <span
                  style={{
                    fontFamily: '"Poppins", sans-serif',
                    fontWeight: 600,
                    fontSize: '13px',
                    lineHeight: '100%',
                    color: hoveredData.details.isWithdrawal
                      ? (isDarkMode ? '#059669' : '#027940')
                      : 'rgba(231, 171, 24, 1)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {hoveredData.details.amountStr}
                </span>
              </div>
            </div>

            {/* ── Bottom Section: Title & Subtitle ── */}
            <div className="flex flex-col w-full min-w-0 gap-[3px]">
              <span
                style={{
                  fontFamily: '"Bricolage Grotesque", sans-serif',
                  fontWeight: 700,
                  fontSize: '16px',
                  lineHeight: '20px',
                  letterSpacing: '0%',
                  color: isDarkMode ? '#FFFFFF' : '#000000',
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                  display: 'block',
                }}
              >
                {hoveredData.details.popupTitle}
              </span>
              {hoveredData.details.popupSubtitle && (
                <span
                  style={{
                    fontFamily: '"Poppins", sans-serif',
                    fontWeight: 500,
                    fontSize: '13px',
                    lineHeight: '18px',
                    letterSpacing: '0%',
                    color: isDarkMode ? 'rgba(255, 255, 255, 0.7)' : '#000000',
                    whiteSpace: 'normal',
                    wordBreak: 'break-word',
                    display: 'block',
                  }}
                >
                  {hoveredData.details.popupSubtitle}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Public Profile Modal */}
      {selectedUserId && (
        <PublicProfileModal
          userId={selectedUserId}
          isOpen={!!selectedUserId}
          onClose={() => setSelectedUserId(null)}
        />
      )}
    </>
  );
};

export default LiveEarningsBar;
