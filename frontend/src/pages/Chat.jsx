import { useState, useEffect, useRef, useCallback } from 'react';
import io from 'socket.io-client';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { emitAuthed } from '../utils/socketAuth';
import Header from '../components/layout/Header';
import SupportChat from '../components/SupportChat';
import { FiSend, FiTrash2, FiUsers, FiMessageSquare, FiZap, FiHeadphones, FiShield, FiStar } from 'react-icons/fi';
import toast from 'react-hot-toast';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOCKET_URL = API.replace(/\/api\/?$/, '');

/* ─── Helpers ────────────────────────────────── */
const getInitials = (name) => (name || '?').slice(0, 2).toUpperCase();
const getHue = (name) =>
  name ? [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360 : 210;

import { useNavigate } from 'react-router-dom';
import { FaCrown, FaBolt } from 'react-icons/fa';
import { getLevelFromEarned, getLevelLabel, TIER_STYLES } from '../utils/vipLevels';
import VipBadge from '../components/VipBadge';
import UserAvatar from '../components/UserAvatar';

const AvatarCircle = ({ user, size = 20 }) => {
   return (
      <UserAvatar
         user={user}
         size={size}
         textClassName="font-bold"
      />
   );
};

const RoleSymbol = ({ user }) => {
  const role = user?.role || 'user';
  const vipLevel = getLevelFromEarned(user?.totalEarned || 0);

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
      {/* Role Badge */}
      {role === 'owner' && (
        <span style={{ background: 'rgba(251,191,36,0.15)', color: '#fbbf24', fontSize: '10px', fontWeight: 'bold', padding: '2px 8px', borderRadius: '100px', border: '1px solid rgba(251,191,36,0.3)', whiteSpace: 'nowrap' }}>Owner</span>
      )}
      {role === 'admin' && (
        <span style={{ 
          background: 'linear-gradient(180deg, #FE7777 0%, #FC1E1E 100%)', 
          color: '#ffffff', 
          fontSize: '10px', 
          fontFamily: '"Barlow Condensed", sans-serif',
          fontWeight: 600, 
          padding: '0 7.94px', 
          borderRadius: '59.47px', 
          whiteSpace: 'nowrap',
          minWidth: '44px',
          height: '18px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '2.63px',
          boxSizing: 'border-box'
        }}>Admin</span>
      )}
      {role === 'chat_mod' && (
        <span style={{ background: 'rgba(56,189,248,0.15)', color: '#38bdf8', fontSize: '10px', fontWeight: 'bold', padding: '2px 8px', borderRadius: '100px', border: '1px solid rgba(56,189,248,0.3)', whiteSpace: 'nowrap' }}>MOD</span>
      )}
      {role === 'moderator' && (
        <span style={{ background: 'rgba(56,189,248,0.15)', color: '#38bdf8', fontSize: '10px', fontWeight: 'bold', padding: '2px 8px', borderRadius: '100px', border: '1px solid rgba(56,189,248,0.3)', whiteSpace: 'nowrap' }}>M C</span>
      )}

      {/* VIP Badge */}
      <VipBadge tier={vipLevel?.tier || 'Bronze'} rank={vipLevel?.rank || 'I'} size="xs" />
    </span>
  );
};

/* ─── message row (boxed style) ─────────────────────────── */
const MessageRow = ({ msg, canModerate, onDelete, deletingId }) => {
  const [hov, setHov] = useState(false);
  const isDeleting = deletingId === msg._id;
  const navigate = useNavigate();

  return (
    <div
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        display: 'flex', flexDirection: 'column',
        marginBottom: 8,
        opacity: isDeleting ? 0.4 : 1, 
        transition: 'border-color 0.15s, background 0.15s, opacity 0.2s, transform 0.15s',
        padding: '10px 14px',
        borderRadius: 10,
        border: `1px solid ${hov ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)'}`,
        background: hov ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.02)',
        position: 'relative',
        zIndex: hov ? 50 : 1
      }}
    >
      <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, wordBreak: 'break-word', fontSize: '0.9rem' }}>
         <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button 
              onClick={() => navigate(`/user/${msg.user?._id}`)}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <AvatarCircle user={msg.user} size={18} />
            </button>
         </span>
         <button 
           onClick={() => navigate(`/user/${msg.user?._id}`)} 
           style={{ 
             fontWeight: 700, color: '#e2e8f0', cursor: 'pointer', 
             background: 'none', border: 'none', padding: 0, 
             fontFamily: 'inherit', fontSize: 'inherit'
           }}
           onMouseEnter={(e) => e.target.style.textDecoration = 'underline'}
           onMouseLeave={(e) => e.target.style.textDecoration = 'none'}
         >
           {msg.user?.displayName || 'Unknown'}
         </button>
         <RoleSymbol user={msg.user} />
         <span style={{ color: '#64748b' }}>:</span>
         <span style={{ color: '#cbd5e1' }}>{msg.message}</span>
      </div>

      {canModerate && hov && (
         <button
            onClick={() => onDelete(msg._id)}
            disabled={isDeleting}
            title="Delete message"
            style={{
               position: 'absolute', right: 8, top: 8,
               padding: '2px 4px', borderRadius: 5,
               background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)',
               color: '#f87171', cursor: 'pointer', display: 'flex', alignItems: 'center'
            }}
         >
            <FiTrash2 style={{ fontSize: 10 }} />
         </button>
      )}
    </div>
  );
};

/* ─── Main Page ──────────────────────────────── */
const Chat = () => {
  const { t } = useTranslation();
  const { mongoUser, currentUser, isAdmin, canModerateChat } = useAuth();
  const isMod = mongoUser?.role === 'chat_mod' || mongoUser?.role === 'moderator';
  const canModerate = canModerateChat;

  const [messages, setMessages]     = useState([]);
  const [newMsg, setNewMsg]         = useState('');
  const [socket, setSocket]         = useState(null);
  const [liveCount, setLiveCount]   = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [loading, setLoading]       = useState(true);
  const [activeTab, setActiveTab]   = useState('chat'); // 'chat' | 'support'

  const endRef   = useRef(null);
  const inputRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, []);

  /* fetch history */
  useEffect(() => {
    (async () => {
      try {
        const res  = await fetch(`${API}/chat/history?lang=en`);
        const data = await res.json();
        if (data.status === 'success') setMessages(data.data);
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    })();
  }, []);

  /* socket */
  useEffect(() => {
    const sock = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
    setSocket(sock);
    const joinDefaultRoom = () => sock.emit('joinChatRoom', { language: 'en' });
    sock.on('connect', joinDefaultRoom);
    if (sock.connected) joinDefaultRoom();
    sock.on('newMessage',     (m)       => setMessages(p => [...p, m]));
    sock.on('messageDeleted', ({ _id }) => setMessages(p => p.filter(m => m._id !== _id)));
    sock.on('liveCount',      ({ count }) => setLiveCount(count));
    // When a mod clears the entire chat
    sock.on('chatCleared', ({ language } = {}) => {
      if (!language || language === 'all' || language === 'en') setMessages([]);
    });
    return () => sock.disconnect();
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages]);
  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 200); }, []);

  const sendMessage = (e) => {
    e.preventDefault();
    if (!newMsg.trim() || !socket || !mongoUser) return;
    emitAuthed(socket, 'sendMessage', currentUser, { message: newMsg.trim(), language: 'en' });
    setNewMsg('');
  };

  const deleteMessage = async (id) => {
    if (!canModerate || !currentUser) return;
    setDeletingId(id);
    try {
      const token = await currentUser.getIdToken();
      const res   = await fetch(`${API}/chat/messages/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.status !== 'success') toast.error(data.message || t('chat.deleteFailed', 'Failed to delete message'));
    } catch { toast.error(t('chat.deleteFailed', 'Failed to delete message')); }
    finally { setDeletingId(null); }
  };

  return (
    /*
      Fullscreen column: Header (66px) + chat body (remaining).
      overflow: hidden on root prevents ANY page-level scroll.
    */
    <div style={{
      height: '100vh',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      background: '#080b14',
      fontFamily: "'Barlow', system-ui, sans-serif"
    }}>
      {/* ambient glow */}
      <div className="ambient-bg" aria-hidden="true" />

      {/* ── Header ─────────────────────────────── */}
      <Header />

      {/* ── Chat shell (fills remaining height) ── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>

        {/* ── Top bar ────────────────────────────── */}
        <div style={{
          padding: '0 20px',
          height: 54, minHeight: 54,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: 'rgba(255,255,255,0.02)',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          flexShrink: 0
        }}>
          {/* title + inline online count */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <FiMessageSquare style={{ color: '#6366f1', fontSize: 16 }} />
            <span style={{ fontSize: '0.9rem', fontWeight: 700, color: '#f1f5f9' }}>
              Live Chat
            </span>
            <span style={{
              fontSize: '0.62rem', background: 'rgba(16,185,129,0.12)',
              border: '1px solid rgba(16,185,129,0.25)',
              color: '#34d399', padding: '1px 7px', borderRadius: 100,
              fontWeight: 600, letterSpacing: '0.05em'
            }}>LIVE</span>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              fontSize: '0.78rem', color: '#94a3b8', fontWeight: 500
            }}>
              <FiUsers style={{ color: '#10b981', fontSize: 13 }} />
              <span style={{ color: '#10b981', fontWeight: 700 }}>{liveCount}</span>
              <span>{t('chat.online', 'online')}</span>
            </span>
          </div>

          {/* Chat / Support tab switcher */}
          <div style={{ display: 'flex', gap: 4, background: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: 3 }}>
            {[
              { key: 'chat',    label: t('chat.liveChat', 'Live Chat'),    icon: FiMessageSquare },
              { key: 'support', label: t('chat.support', 'Support'), icon: FiHeadphones }
            ].map(({ key, label, icon: Icon }) => {
              const active = activeTab === key;
              const isSupport = key === 'support';
              return (
                <button key={key} onClick={() => setActiveTab(key)} style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '5px 14px', borderRadius: 7, border: 'none', cursor: 'pointer',
                  fontSize: '0.78rem', fontWeight: active ? 700 : 500,
                  background: active 
                    ? (isSupport ? '#10b981' : 'rgba(99,102,241,0.25)') 
                    : 'transparent',
                  color: active 
                    ? (isSupport ? '#ffffff' : '#a5b4fc') 
                    : '#94a3b8',
                  transition: 'all 0.18s'
                }}>
                  <Icon style={{ fontSize: 13, display: key === 'chat' ? 'none' : 'block' }} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Body row ─────────────────────────────── */}
        {activeTab === 'support' ? (
          <SupportChat socket={socket} />
        ) : (
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 }}>

          {/* ── Online sidebar ──────────────────────── */}
          <aside style={{
            width: 210, flexShrink: 0,
            borderRight: '1px solid rgba(255,255,255,0.05)',
            background: 'rgba(255,255,255,0.015)',
            display: 'flex', flexDirection: 'column',
            overflowY: 'auto', padding: '14px 0'
          }} className="hidden lg:flex custom-scrollbar">
            <p style={{
              fontSize: '0.62rem', fontWeight: 700, color: '#374151',
              textTransform: 'uppercase', letterSpacing: '0.1em',
              padding: '0 14px', marginBottom: 8
            }}>
              <FiUsers style={{ display: 'inline', marginRight: 4 }} />
              {t('chat.online', 'Online')} — {liveCount}
            </p>

            {/* you */}
            {mongoUser && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '6px 14px', borderRadius: 8, margin: '0 6px 4px',
                background: 'rgba(99,102,241,0.08)',
                border: '1px solid rgba(99,102,241,0.15)'
              }}>
                <AvatarCircle user={mongoUser} size={26} />
                <div style={{ overflow: 'hidden' }}>
                  <p style={{ margin: 0, fontSize: '0.76rem', fontWeight: 600, color: '#c7d2fe', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {mongoUser.displayName}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.6rem', color: '#10b981' }}>{mongoUser.displayName} · {t('chat.online', 'Online')}</p>
                </div>
              </div>
            )}

            {/* recent active users */}
            {[...new Map(
              [...messages].reverse()
                .filter(m => m.user?._id !== mongoUser?._id)
                .map(m => [m.user?._id, m.user])
            ).values()].slice(0, 20).map(user => (
              <div key={user?._id} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '5px 14px', margin: '1px 0'
              }}>
                <div style={{ position: 'relative', flexShrink: 0 }}>
                  <AvatarCircle user={user} size={26} />
                  <span style={{
                    position: 'absolute', bottom: 0, right: 0,
                    width: 7, height: 7, borderRadius: '50%',
                    background: '#10b981', border: '2px solid #080b14'
                  }} />
                </div>
                <div style={{ overflow: 'hidden' }}>
                  <p style={{
                    margin: 0, fontSize: '0.76rem', fontWeight: 500,
                    color: user?.role === 'admin' ? '#fbbf24' : user?.role === 'moderator' ? '#38bdf8' : '#94a3b8',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                  }}>
                    {user?.displayName || 'Unknown'}
                  </p>
                  {user?.role && user.role !== 'user' && (
                    <p style={{ margin: 0, fontSize: '0.58rem', color: roleMeta[user.role]?.color }}>
                      {roleMeta[user.role]?.label}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </aside>

          {/* ── Messages + Input column ──────────── */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>

            {/* scrollable messages area — ONLY this scrolls */}
            <div
              style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '12px 18px 6px' }}
              className="custom-scrollbar"
            >
              {loading && (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem 0' }}>
                  <div style={{
                    width: 26, height: 26, borderRadius: '50%',
                    border: '2px solid rgba(99,102,241,0.35)',
                    borderTopColor: '#6366f1',
                    animation: 'spin 0.8s linear infinite'
                  }} />
                </div>
              )}

              {!loading && messages.length === 0 && (
                <div style={{
                  display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'center',
                  height: '100%', gap: 10, paddingTop: '4rem'
                }}>
                  <div style={{
                    width: 56, height: 56, borderRadius: 14,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <FiMessageSquare style={{ fontSize: 24, color: '#334155' }} />
                  </div>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569' }}>
                    {t('chat.noMessages', 'No messages yet — say hi! 👋')}
                  </p>
                </div>
              )}

              {messages.map((msg, idx) => (
                <MessageBubble
                  key={msg._id || idx}
                  msg={msg}
                  canModerate={canModerate}
                  onDelete={deleteMessage}
                  deletingId={deletingId}
                />
              ))}
              <div ref={endRef} />
            </div>

            {/* ── Input bar (fixed at bottom, no scroll) */}
            <div style={{
              padding: '10px 18px 14px',
              background: 'rgba(255,255,255,0.015)',
              flexShrink: 0
            }}>
              {mongoUser ? (
                <form onSubmit={sendMessage} style={{ display: 'flex', alignItems: 'center' }}>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <input
                      ref={inputRef}
                      type="text"
                      value={newMsg}
                      onChange={e => setNewMsg(e.target.value)}
                      placeholder={t('chat.inputPlaceholder', 'Message everyone...')}
                      maxLength={500}
                      style={{
                        width: '100%', boxSizing: 'border-box',
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid rgba(34,197,94,0.8)',
                        borderRadius: 8,
                        padding: '12px 48px 12px 14px',
                        color: '#f8fafc', fontSize: '0.85rem', fontWeight: 500,
                        outline: 'none', transition: 'border 0.15s',
                        caretColor: '#22c55e'
                      }}
                      onFocus={e => { e.target.style.borderColor = 'rgba(34,197,94,1)'; }}
                      onBlur={e  => { e.target.style.borderColor = 'rgba(34,197,94,0.8)'; }}
                    />
                    {newMsg.length > 400 && (
                      <span style={{
                        position: 'absolute', right: 48, top: '50%', transform: 'translateY(-50%)',
                        fontSize: '0.63rem',
                        color: newMsg.length >= 500 ? '#ef4444' : '#64748b'
                      }}>
                        {500 - newMsg.length}
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={!newMsg.trim()}
                      style={{
                        position: 'absolute', right: 8, top: '50%',
                        transform: 'translateY(-50%)',
                        width: 32, height: 32, borderRadius: 8,
                        background: 'transparent',
                        border: 'none',
                        cursor: newMsg.trim() ? 'pointer' : 'default',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: newMsg.trim() ? '#22c55e' : 'rgba(34,197,94,0.4)',
                        transition: 'all 0.18s',
                        boxShadow: 'none'
                      }}
                    >
                      <FiSend style={{ fontSize: 16 }} />
                    </button>
                  </div>
                </form>
              ) : (
                <div style={{ textAlign: 'center', padding: '10px', color: '#475569', fontSize: '0.84rem' }}>
                  <FiZap style={{ display: 'inline', marginRight: 6, color: '#6366f1' }} />
                  {t('chat.loginToChat', 'Log in to join the conversation')}
                </div>
              )}
            </div>
          </div>
        </div>
        )} {/* end activeTab === 'support' ternary */}
      </div>

      <style>{`
        @keyframes chatGlow {
          0%,100% { opacity: 1; box-shadow: 0 0 6px #10b981; }
          50%      { opacity: 0.5; box-shadow: 0 0 2px #10b981; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

export default Chat;
