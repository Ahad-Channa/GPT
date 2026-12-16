import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import io from 'socket.io-client';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { emitAuthed } from '../../utils/socketAuth';
import { useNotifications } from '../../contexts/NotificationContext';
import SupportChat from '../SupportChat';
import { FiX, FiSend, FiTrash2, FiMessageSquare } from 'react-icons/fi';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import PublicProfileModal from '../PublicProfileModal';
import { getLevelFromEarned, getLevelLabel, LEVEL_BADGES } from '../../utils/vipLevels';
import UserAvatar from '../UserAvatar';
import { useTheme } from '../../contexts/ThemeContext';
import { useCookieConsent } from '../../contexts/CookieConsentContext';
import LanguageToggle from '../LanguageToggle';
import { getStoredChatLang, persistChatLang, clearChatLang, getChatDateLocale } from '../../utils/chatLanguage';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOCKET_URL = API.replace(/\/api\/?$/, '');

const TIER_BADGES = {
  Bronze: {
    icon: '/coins/Bronz1.png',
    pillBg: 'linear-gradient(180deg, #F3B60A -26.79%, #BE6708 158.93%)',
    borderColor: '#BE6708',
  },
  Silver: {
    icon: '/coins/silver1.png',
    pillBg: 'linear-gradient(180deg, #D6D6D6 -26.79%, #929292 158.93%)',
    borderColor: '#929292',
  },
  Gold: {
    icon: '/coins/gold1.png',
    pillBg: 'linear-gradient(180deg, #FEDD72 -23.08%, #FCBA21 74.64%)',
    borderColor: '#FCBA21',
  },
  Platinum: {
    icon: '/coins/platn1.png',
    pillBg: 'linear-gradient(180deg, #1FC4DE 0%, #207985 100%)',
    borderColor: '#207985',
  },
  Diamond: {
    icon: '/coins/dimond1.png',
    pillBg: 'linear-gradient(180deg, #7E83F1 0%, #7941BB 100%)',
    borderColor: '#7941BB',
  },
  Opal: {
    icon: '/coins/opal1.png',
    pillBg: 'linear-gradient(180deg, #7AA4F4 0%, #4264C0 100%)',
    borderColor: '#7AA4F4',
  },
};

const AvatarWithBadge = ({ user, size = 40 }) => {
  const vipLevel = getLevelFromEarned(user?.totalEarned || 0);
  const tierName = vipLevel?.tier || 'Bronze';
  const tierMeta = TIER_BADGES[tierName] || TIER_BADGES.Bronze;
  const badgeIcon = (vipLevel && LEVEL_BADGES[vipLevel.key]) || LEVEL_BADGES.bronze_1 || '/coins/Bronz1.png';
  const isOpal = tierName === 'Opal' || vipLevel?.key?.startsWith('opal');

  return (
    <div
      className="relative shrink-0 flex items-center justify-center"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        background: tierMeta.pillBg,
        padding: '2px',
        boxSizing: 'border-box',
        opacity: 1,
        transform: 'rotate(0deg)',
      }}
    >
      {/* Inner White Space Gap + Avatar Image */}
      <div
        className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-white"
        style={{
          padding: '1.5px',
          boxSizing: 'border-box',
        }}
      >
        <UserAvatar
          user={user}
          size="100%"
          className="w-full h-full rounded-full"
          textClassName="text-[14px] font-bold"
        />
      </div>

      <img
        src={badgeIcon}
        alt="VIP Tier"
        className={`absolute left-1/2 -translate-x-1/2 object-contain drop-shadow-sm pointer-events-none ${isOpal ? '-bottom-[11px]' : '-bottom-2'}`}
        style={isOpal ? { width: '28px', height: '28px', maxWidth: 'none' } : { width: '18px', height: '18px' }}
      />
    </div>
  );
};

const RoleBadges = ({ user, chatT }) => {
  const { t } = useTranslation();
  const translate = chatT || t;
  const role = user?.role || 'user';
  const vipLevel = getLevelFromEarned(user?.totalEarned || 0);
  const tierName = vipLevel?.tier || 'Bronze';
  const tierMeta = TIER_BADGES[tierName] || TIER_BADGES.Bronze;
  const rankLabel = vipLevel ? (vipLevel.rank ? `${vipLevel.tier} ${vipLevel.rank}` : vipLevel.tier) : 'Bronze I';

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {/* Admin badge */}
      {role === 'admin' && (
        <span
          style={{
            background: 'linear-gradient(180deg, #FF1E38 0%, #B80016 100%)',
            color: '#FFFFFF',
            fontSize: '11px',
            fontWeight: 700,
            lineHeight: '100%',
            letterSpacing: '0%',
            borderRadius: '100px',
            padding: '4px 10px',
            fontFamily: '"Bricolage Grotesque", sans-serif',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 1,
            transform: 'rotate(0deg)',
          }}
        >
          {translate('chat.roleAdmin', 'Admin')}
        </span>
      )}

      {/* Moderator badge */}
      {role === 'moderator' && (
        <span
          style={{
            background: 'linear-gradient(180deg, #0284C7 0%, #0369A1 100%)',
            color: '#FFFFFF',
            fontSize: '11px',
            fontWeight: 700,
            lineHeight: '100%',
            letterSpacing: '0%',
            borderRadius: '100px',
            padding: '4px 10px',
            fontFamily: '"Bricolage Grotesque", sans-serif',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 1,
            transform: 'rotate(0deg)',
          }}
        >
          {translate('chat.roleMod', 'Mod')}
        </span>
      )}

      {/* VIP Tier Badge */}
      <span
        style={{
          background: tierMeta.pillBg,
          color: '#FFFFFF',
          fontSize: '11px',
          fontWeight: 600,
          lineHeight: '1',
          letterSpacing: '0%',
          borderRadius: '100px',
          padding: '2px 8px',
          height: '18px',
          fontFamily: '"Poppins", sans-serif',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: 1,
          transform: 'rotate(0deg)',
          whiteSpace: 'nowrap',
          boxSizing: 'border-box',
        }}
      >
        {rankLabel}
      </span>
    </div>
  );
};

const MessageRow = ({ msg, canModerate, onDelete, deletingId, onUserClick, chatLang, chatT }) => {
  const { isDarkMode } = useTheme();
  const { t, i18n } = useTranslation();
  const translate = chatT || t;
  const [hov, setHov] = useState(false);
  const isDeleting = deletingId === msg._id;

  const date = new Date(msg.createdAt || Date.now());
  const formattedDate = date.toLocaleDateString(getChatDateLocale(chatLang || i18n.language), { month: 'short', day: 'numeric' });

  return (
    <div
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      className={`relative flex flex-col w-full pb-3.5 mb-3.5 border-b transition-opacity ${
        isDarkMode ? 'border-white/10' : 'border-[#EFEFEF]'
      }`}
      style={{ opacity: isDeleting ? 0.4 : 1 }}
    >
      {/* Top Row: Avatar + Name/Date on left, Badges on right */}
      <div className="flex items-center justify-between gap-2 w-full">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Avatar with mini tier badge (40x40) */}
          <button
            onClick={() => msg.user?._id && onUserClick(msg.user._id)}
            className="cursor-pointer bg-transparent border-none p-0 outline-none shrink-0"
          >
            <AvatarWithBadge user={msg.user} size={40} />
          </button>

          {/* Name and Date Column */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
              minWidth: 0,
              opacity: 1,
              transform: 'rotate(0deg)',
            }}
          >
            <button
              onClick={() => msg.user?._id && onUserClick(msg.user._id)}
              style={{
                fontFamily: '"Bricolage Grotesque", sans-serif',
                fontWeight: 700,
                fontSize: '18px',
                lineHeight: '100%',
                letterSpacing: '0%',
                color: isDarkMode ? '#FFFFFF' : '#000000',
                textAlign: 'left',
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                opacity: 1,
                transform: 'rotate(0deg)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              className="hover:underline"
            >
              {msg.user?.displayName || msg.user?.username || (msg.user?.email ? msg.user.email.split('@')[0] : '') || msg.senderName || 'User'}
            </button>
            <span
              style={{
                fontFamily: '"Poppins", sans-serif',
                fontWeight: 500,
                fontSize: '12px',
                lineHeight: '18px',
                letterSpacing: '0%',
                color: isDarkMode ? 'rgba(255, 255, 255, 0.5)' : 'rgba(14, 15, 12, 0.7)',
                opacity: 1,
                transform: 'rotate(0deg)',
              }}
            >
              {formattedDate}
            </span>
          </div>
        </div>

        {/* Badges on right */}
        <RoleBadges user={msg.user} chatT={translate} />
      </div>

      {/* Bottom Message Text (Starts directly below image/avatar, full width) */}
      <p
        style={{
          fontFamily: '"Poppins", sans-serif',
          fontWeight: 400,
          fontSize: '13px',
          lineHeight: '20px',
          letterSpacing: '0%',
          color: isDarkMode ? 'rgba(255, 255, 255, 0.85)' : '#18181B',
          margin: 0,
          marginTop: '8px',
          wordBreak: 'break-word',
          width: '100%',
          opacity: 1,
          transform: 'rotate(0deg)',
        }}
      >
        {msg.message}
      </p>

      {canModerate && hov && (
        <button
          onClick={() => onDelete(msg._id)}
          className={`absolute right-0 -top-[13px] p-1 rounded-full transition-colors shadow-xs z-10 flex items-center justify-center ${
            isDarkMode
              ? 'bg-[#171A1D] text-gray-300 border border-white/10 hover:text-red-400'
              : 'bg-white/95 text-gray-400 border border-gray-200/80 hover:text-red-600'
          }`}
          title={translate('chat.deleteMessage', 'Delete message')}
        >
          <FiTrash2 size={12} />
        </button>
      )}
    </div>
  );
};

const ChatSidebar = ({ isOpen, onClose }) => {
  const { isDarkMode } = useTheme();
  const { i18n } = useTranslation();
  const { mongoUser, currentUser, isAdmin } = useAuth();
  const { setHasUnreadChat } = useNotifications();
  const { hasConsent } = useCookieConsent();
  const hasFunctionalConsent = hasConsent('functional');
  const isMod = mongoUser?.role === 'moderator';
  const canModerate = isAdmin || isMod;

  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'support'
  const [chatLang, setChatLang] = useState(() => {
    const initial = getStoredChatLang(hasFunctionalConsent);
    if (typeof window !== 'undefined') {
      window.__taskmintChatLang = initial;
    }
    return initial;
  });
  const chatT = i18n.getFixedT(chatLang);
  const [messages, setMessages] = useState([]);
  const [newMsg, setNewMsg] = useState('');
  const [socket, setSocket] = useState(null);
  const [liveCount, setLiveCount] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState(null);

  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const endRef = useRef(null);
  const inputRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const chatLangRef = useRef(chatLang);

  useEffect(() => {
    chatLangRef.current = chatLang;
    if (typeof window !== 'undefined') {
      window.__taskmintChatLang = chatLang;
    }
  }, [chatLang]);

  useEffect(() => {
    const handleReset = () => {
      setChatLang('en');
      chatLangRef.current = 'en';
      if (typeof window !== 'undefined') {
        window.__taskmintChatLang = 'en';
      }
    };
    window.addEventListener('taskmint_reset_functional_preferences', handleReset);
    return () => window.removeEventListener('taskmint_reset_functional_preferences', handleReset);
  }, []);

  const handleChatLangChange = (nextLang) => {
    if (nextLang === chatLang) return;
    setChatLang(nextLang);
    chatLangRef.current = nextLang;
    if (typeof window !== 'undefined') {
      window.__taskmintChatLang = nextLang;
    }
    if (hasFunctionalConsent) {
      persistChatLang(nextLang);
    } else {
      clearChatLang();
    }
  };

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    endRef.current?.scrollIntoView({ behavior });
  }, []);

  const isInitialScroll = useRef(true);

  useEffect(() => {
    if (isOpen) {
      isInitialScroll.current = true;
    }
  }, [isOpen, activeTab, chatLang]);

  useLayoutEffect(() => {
    if (!loading && messages.length > 0 && isInitialScroll.current && activeTab === 'chat') {
      const container = scrollContainerRef.current;
      if (container) {
        const snap = () => {
          if (container) container.scrollTop = container.scrollHeight;
        };
        snap();
        requestAnimationFrame(snap);
        const t1 = setTimeout(snap, 30);
        const t2 = setTimeout(snap, 80);
        const t3 = setTimeout(() => {
          snap();
          isInitialScroll.current = false;
        }, 150);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
          clearTimeout(t3);
        };
      }
    }
  }, [loading, messages, activeTab]);

  useEffect(() => {
    if (isOpen) {
      setHasUnreadChat(false);
    }
  }, [isOpen, setHasUnreadChat]);

  /* fetch history for the active language room */
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const controller = new AbortController();
    isInitialScroll.current = true;
    setMessages([]);
    setHasMore(true);
    setLoading(true);
    const startTime = Date.now();
    (async () => {
      try {
        const res = await fetch(`${API}/chat/history?lang=${encodeURIComponent(chatLang)}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!cancelled && data.status === 'success') {
          setMessages(data.data);
          if (data.data.length < 50) setHasMore(false);
        }
      } catch (e) {
        if (e.name !== 'AbortError') console.error(e);
      } finally {
        if (!cancelled) {
          const elapsed = Date.now() - startTime;
          const remaining = Math.max(0, 400 - elapsed);
          setTimeout(() => {
            if (!cancelled) setLoading(false);
          }, remaining);
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isOpen, chatLang]);

  /* socket */
  useEffect(() => {
    if (!isOpen) return;
    const sock = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
    setSocket(sock);

    const joinActiveRoom = () => {
      sock.emit('joinChatRoom', { language: chatLangRef.current });
    };
    sock.on('connect', joinActiveRoom);
    if (sock.connected) joinActiveRoom();

    sock.on('newMessage', (m) => {
      const msgLang = m.language || 'en';
      if (msgLang !== chatLangRef.current) return;
      setMessages(p => [...p, m]);
      const el = scrollContainerRef.current;
      if (el) {
        const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 150;
        if (isNearBottom) setTimeout(() => scrollToBottom('smooth'), 50);
      }
    });
    sock.on('messageDeleted', ({ _id, language }) => {
      if (language && language !== chatLangRef.current) return;
      setMessages(p => p.filter(m => m._id !== _id));
    });
    sock.on('chatCleared', ({ language } = {}) => {
      if (language && language !== 'all' && language !== chatLangRef.current) return;
      setMessages([]);
    });
    sock.on('liveCount', ({ language, count }) => {
      if (language && language !== chatLangRef.current) return;
      setLiveCount(count ?? 0);
    });
    return () => {
      sock.disconnect();
      setSocket(null);
    };
  }, [isOpen, scrollToBottom]);

  useEffect(() => {
    if (!isOpen || !socket) return;
    socket.emit('joinChatRoom', { language: chatLang });
  }, [isOpen, socket, chatLang]);

  useEffect(() => {
    if (isOpen && activeTab === 'chat') setTimeout(() => inputRef.current?.focus(), 350);
  }, [isOpen, activeTab]);

  const sendMessage = (e) => {
    e.preventDefault();
    if (!newMsg.trim() || !socket || !mongoUser) return;
    emitAuthed(socket, 'sendMessage', currentUser, { message: newMsg.trim(), language: chatLang });
    setNewMsg('');
    setTimeout(() => scrollToBottom('smooth'), 50);
  };

  const handleScroll = async (e) => {
    if (activeTab !== 'chat') return;
    if (e.target.scrollTop === 0 && hasMore && !loadingMore && messages.length > 0) {
      setLoadingMore(true);
      const oldestId = messages[0]._id;
      try {
        const res = await fetch(`${API}/chat/history?lang=${encodeURIComponent(chatLang)}&before=${oldestId}`);
        const data = await res.json();
        if (data.status === 'success') {
          if (data.data.length < 50) setHasMore(false);

          const container = scrollContainerRef.current;
          const previousScrollHeight = container?.scrollHeight;

          setMessages(prev => [...data.data, ...prev]);

          setTimeout(() => {
            if (container) {
              container.scrollTop = container.scrollHeight - previousScrollHeight;
            }
          }, 0);
        }
      } catch (err) { console.error(err); }
      finally { setLoadingMore(false); }
    }
  };

  const deleteMessage = async (id) => {
    if (!canModerate || !currentUser) return;
    setDeletingId(id);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/chat/messages/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.status !== 'success') toast.error(data.message || chatT('chat.deleteFailed', 'Failed to delete message'));
    } catch { toast.error(chatT('chat.deleteFailed', 'Failed to delete message')); }
    finally { setDeletingId(null); }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop (closes chat on click outside on mobile) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            style={{ position: 'fixed', inset: 0, zIndex: 45 }}
            className="lg:bg-transparent bg-black/40 backdrop-blur-sm lg:backdrop-blur-none lg:pointer-events-none"
          />

          {/* ── Main Chat Container (Mobile: top 16px, bottom 0, left 40px, right 10px, width 370px max; Desktop: 10px from top, bottom, right) ── */}
          <motion.div
            initial={{ x: '110%', opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '110%', opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 220 }}
            style={{
              background: isDarkMode ? 'rgba(12, 14, 17, 1)' : '#FFFFFF',
              border: isDarkMode ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(0, 0, 0, 0.05)',
              boxShadow: isDarkMode ? '-8px 0px 36px 0px rgba(0, 0, 0, 0.5)' : '-8px 0px 36px 0px rgba(0, 0, 0, 0.12)',
            }}
            className="fixed z-50 flex flex-col overflow-hidden box-border top-[16px] bottom-0 left-[40px] right-[10px] max-w-[370px] max-h-[1000px] h-[calc(100dvh-16px)] rounded-t-[30px] rounded-b-none opacity-100 rotate-0 lg:top-[10px] lg:bottom-[10px] lg:right-[10px] lg:left-auto lg:h-[calc(100vh-20px)] lg:max-h-none lg:w-[370px] lg:max-w-[370px] lg:rounded-[30px]"
          >
            {/* ── Header Area ── */}
            <div className="p-4 pb-3 flex flex-col gap-3 shrink-0">
              {/* Row 1: Tab Pills (Live Chat / Support), Independent Chat Language Dropdown & Close Button */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    onClick={() => setActiveTab('chat')}
                    className="min-w-0 truncate"
                    style={{
                      height: '38px',
                      borderRadius: '100px',
                      background: activeTab === 'chat' ? 'rgba(36, 50, 77, 1)' : (isDarkMode ? '#FFFFFF' : 'rgba(249, 247, 241, 1)'),
                      color: activeTab === 'chat' ? '#FFFFFF' : '#000000',
                      padding: '8px 13px',
                      gap: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxSizing: 'border-box',
                      border: 'none',
                      cursor: 'pointer',
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '13.5px',
                      lineHeight: '100%',
                      letterSpacing: '0%',
                      textAlign: 'center',
                      opacity: 1,
                      transform: 'rotate(0deg)',
                      transition: 'all 0.2s',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {chatT('chat.liveChat', 'Live Chat')}
                  </button>
                  <button
                    onClick={() => setActiveTab('support')}
                    className="min-w-0 truncate"
                    style={{
                      height: '38px',
                      borderRadius: '100px',
                      background: activeTab === 'support' ? 'rgba(36, 50, 77, 1)' : (isDarkMode ? '#FFFFFF' : 'rgba(249, 247, 241, 1)'),
                      color: activeTab === 'support' ? '#FFFFFF' : '#000000',
                      padding: '8px 13px',
                      gap: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxSizing: 'border-box',
                      border: 'none',
                      cursor: 'pointer',
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '13.5px',
                      lineHeight: '100%',
                      letterSpacing: '0%',
                      textAlign: 'center',
                      opacity: 1,
                      transform: 'rotate(0deg)',
                      transition: 'all 0.2s',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {chatT('chat.support', 'Support')}
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <LanguageToggle
                    variant="chat"
                    selectedLanguage={chatLang}
                    onSelectLanguage={handleChatLangChange}
                    dropdownAlign="right"
                  />

                  {/* Close Button (White Circle in dark mode, Black in light mode) */}
                  <button
                    onClick={onClose}
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      background: isDarkMode ? '#FFFFFF' : '#000000',
                      color: isDarkMode ? '#000000' : '#FFFFFF',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      transition: 'transform 0.15s, opacity 0.15s',
                      flexShrink: 0,
                      opacity: 1,
                      transform: 'rotate(0deg)',
                    }}
                    className="hover:opacity-85 active:scale-95"
                  >
                    <FiX size={12} />
                  </button>
                </div>
              </div>

              {/* Row 2: Online Status Banner (Green pill - 341x29) */}
              <div
                style={{
                  width: '100%',
                  maxWidth: '341px',
                  height: '29px',
                  borderRadius: '40px',
                  background: 'rgba(198, 248, 211, 1)',
                  padding: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  boxSizing: 'border-box',
                  opacity: 1,
                  transform: 'rotate(0deg)',
                  margin: '0 auto',
                }}
              >
                <div className="flex items-center gap-2">
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      background: '#10B981',
                      display: 'inline-block',
                      flexShrink: 0,
                      opacity: 1,
                      transform: 'rotate(0deg)',
                    }}
                  />
                  <span
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      fontSize: '14px',
                      lineHeight: '100%',
                      letterSpacing: '0%',
                      color: '#000000',
                    }}
                  >
                    {chatT('chat.online', 'Online')}
                  </span>
                </div>
                <span
                  style={{
                    fontFamily: '"Bricolage Grotesque", sans-serif',
                    fontWeight: 700,
                    fontSize: '14px',
                    lineHeight: '100%',
                    letterSpacing: '0%',
                    color: '#000000',
                  }}
                >
                  {String(liveCount).padStart(2, '0')}
                </span>
              </div>
            </div>

            {/* ── Body Area ── */}
            {activeTab === 'support' ? (
              <SupportChat socket={socket} chatLang={chatLang} />
            ) : loading ? (
              <div className="flex-1 flex items-center justify-center">
                <div
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    border: '2.5px solid #24324D',
                    borderTopColor: 'transparent',
                    animation: 'sidebarSpin 0.8s linear infinite',
                  }}
                />
              </div>
            ) : (
              <>
                {/* Message List */}
                <div
                  ref={scrollContainerRef}
                  onScroll={handleScroll}
                  className="flex-1 overflow-y-auto px-4 py-2 flex flex-col no-scrollbar"
                  style={{
                    scrollbarWidth: 'none',
                    msOverflowStyle: 'none',
                  }}
                >
                  {loadingMore && (
                    <div className="flex justify-center py-2">
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          border: '2px solid #24324D',
                          borderTopColor: 'transparent',
                          animation: 'sidebarSpin 0.8s linear infinite',
                        }}
                      />
                    </div>
                  )}

                  {messages.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center text-gray-400 gap-2 py-12">
                      <FiMessageSquare size={28} className={isDarkMode ? 'text-white/40' : 'text-gray-300'} />
                      <p className={`text-sm font-medium m-0 ${isDarkMode ? 'text-white/60' : 'text-gray-500'}`}>{chatT('chat.noMessages', 'No messages yet — say hi! 👋')}</p>
                    </div>
                  ) : (
                    messages.map((msg, idx) => (
                      <MessageRow
                        key={msg._id || idx}
                        msg={msg}
                        canModerate={canModerate}
                        onDelete={deleteMessage}
                        deletingId={deletingId}
                        onUserClick={setSelectedUserId}
                        chatLang={chatLang}
                        chatT={chatT}
                      />
                    ))
                  )}
                  <div ref={endRef} />
                </div>

                {/* ── Bottom Input Area ── */}
                <div className="mobile-chat-bottom p-4 pt-2 shrink-0">
                  {mongoUser ? (
                    <form onSubmit={sendMessage} className="w-full">
                      <div
                        style={{
                          width: '100%',
                          maxWidth: '338px',
                          height: '49px',
                          borderRadius: '50px',
                          background: isDarkMode ? 'rgba(23, 26, 29, 1)' : 'rgba(239, 239, 239, 1)',
                          padding: '4px 6px 4px 20px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          boxSizing: 'border-box',
                          gap: '8px',
                          margin: '0 auto',
                          opacity: 1,
                          transform: 'rotate(0deg)',
                        }}
                      >
                        <input
                          ref={inputRef}
                          type="text"
                          value={newMsg}
                          onChange={e => setNewMsg(e.target.value)}
                          placeholder={chatT('chat.inputPlaceholder', 'Message everyone...')}
                          maxLength={500}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            background: 'transparent',
                            border: 'none',
                            outline: 'none',
                            fontFamily: '"Poppins", sans-serif',
                            fontWeight: 400,
                            fontSize: '13px',
                            lineHeight: '26px',
                            letterSpacing: '0%',
                            color: isDarkMode ? '#FFFFFF' : 'rgba(0, 0, 0, 1)',
                          }}
                          className={isDarkMode ? "placeholder:text-white/40" : "placeholder:text-black/70"}
                        />

                        <button
                          type="submit"
                          disabled={!newMsg.trim()}
                          style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '50%',
                            background: 'rgba(36, 50, 77, 1)',
                            border: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: newMsg.trim() ? 'pointer' : 'default',
                            opacity: newMsg.trim() ? 1 : 0.8,
                            transition: 'transform 0.15s, opacity 0.15s',
                            flexShrink: 0,
                            transform: 'rotate(0deg)',
                          }}
                          className="hover:opacity-90 active:scale-95"
                        >
                          <img
                            src="/coins/ChatSend.png"
                            alt={chatT('chat.send', 'Send')}
                            style={{
                              width: '18px',
                              height: '18px',
                              objectFit: 'contain',
                              display: 'block',
                            }}
                            onError={(e) => {
                              // Fallback SVG if image not found
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className={`text-center py-2 text-xs font-semibold ${isDarkMode ? 'text-white/60' : 'text-gray-500'}`}>
                      {chatT('chat.loginToChat', 'Log in to join the conversation')}
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.div>

          <style>{`
            .no-scrollbar::-webkit-scrollbar {
              display: none !important;
              width: 0 !important;
              height: 0 !important;
            }
            .no-scrollbar {
              -ms-overflow-style: none !important;
              scrollbar-width: none !important;
            }
            @keyframes sidebarSpin {
              from { transform: rotate(0deg); }
              to   { transform: rotate(360deg); }
            }
          `}</style>
        </>
      )}

      {/* Public Profile Modal */}
      {selectedUserId && (
        <PublicProfileModal
          userId={selectedUserId}
          isOpen={!!selectedUserId}
          onClose={() => setSelectedUserId(null)}
        />
      )}
    </AnimatePresence>
  );
};

export default ChatSidebar;
