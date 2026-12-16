import { emitAuthed, IDENTIFY_EVENT } from '../utils/socketAuth';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import io from 'socket.io-client';
import { EARNINGS_CHANGE_NOTIFICATION_TYPES, emitEarningsChanged } from '../utils/earningsEvents';
import { emitUserDataChanged } from '../utils/userDataEvents';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOCKET_URL = API.replace(/\/api\/?$/, '');


const NotificationContext = createContext();

export const useNotifications = () => useContext(NotificationContext);

// Notification types that play the coin sound.
const COIN_SOUND_TYPES = new Set(['offer_reward', 'direct_offer_reward', 'custom_offer_approved']);

// Earning sound: the "kaching" file Harun picked (Pixabay, royalty-free), with
// the old synthesized tone as fallback if the file is missing or cannot play.
const COIN_SOUND_URL = '/sounds/coin.mp3';
let coinAudio = null;

const playCoinSound = () => {
    try {
        if (typeof Audio === 'undefined') return playSynthCoinSound();
        if (!coinAudio) {
            coinAudio = new Audio(COIN_SOUND_URL);
            coinAudio.preload = 'auto';
            coinAudio.volume = 0.6;
        }
        coinAudio.currentTime = 0;
        const played = coinAudio.play();
        if (played && typeof played.catch === 'function') {
            played.catch(() => playSynthCoinSound());
        }
    } catch {
        playSynthCoinSound();
    }
};

// Synthesized "coin/cash" tone (fallback only)
const playSynthCoinSound = () => {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        
        osc.type = 'sine';
        // Frequency sweep for coin sound: B5 (987.77) to E6 (1318.51)
        osc.frequency.setValueAtTime(987.77, ctx.currentTime);
        osc.frequency.setValueAtTime(1318.51, ctx.currentTime + 0.1);
        
        gainNode.gain.setValueAtTime(0, ctx.currentTime);
        gainNode.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.05);
        gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
        
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.5);
    } catch(e) { 
        console.error('Audio play error', e); 
    }
};

export const NotificationProvider = ({ children }) => {
    const { currentUser } = useAuth();
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isPanelOpen, setIsPanelOpen] = useState(false);
    const [hasUnreadChat, setHasUnreadChat] = useState(() => {
        return localStorage.getItem('hasUnreadChat') === 'true';
    });

    useEffect(() => {
        localStorage.setItem('hasUnreadChat', hasUnreadChat);
    }, [hasUnreadChat]);

    useEffect(() => {
        const sock = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
        sock.on('chatActivity', ({ language } = {}) => {
            const isChatOpen = localStorage.getItem('chatOpen') === 'true';
            if (isChatOpen) return;

            let activeChatLang = window.__taskmintChatLang || 'en';
            if (!window.__taskmintChatLang) {
                try {
                    const rawConsent = localStorage.getItem('taskmint_cookie_consent');
                    const parsed = rawConsent ? JSON.parse(rawConsent) : null;
                    if (parsed?.functional) {
                        const match = document.cookie.match(/(?:^|; )chatLang=([^;]*)/);
                        activeChatLang = (match ? decodeURIComponent(match[1]) : localStorage.getItem('chatLang')) || 'en';
                    }
                } catch {
                    activeChatLang = 'en';
                }
            }

            if (!language || language === activeChatLang) {
                setHasUnreadChat(true);
            }
        });
        return () => {
            sock.disconnect();
        };
    }, []);

    // Store previous notifications to detect new earnings
    const prevNotifsRef = useRef([]);
    // True after the first successful load: everything already there is not "new".
    const loadedOnceRef = useRef(false);
    // One request at a time (two at once could play the sound twice); a push that
    // arrives meanwhile asks for one more.
    const loadingRef = useRef(false);
    const againRef = useRef(false);

    const fetchNotifications = useCallback(async () => {
        if (!currentUser) {
            setNotifications([]);
            setUnreadCount(0);
            prevNotifsRef.current = [];
            loadedOnceRef.current = false;
            return;
        }
        if (loadingRef.current) {
            againRef.current = true;
            return;
        }
        loadingRef.current = true;

        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/notifications`, {
                headers: { 'Authorization': `Bearer ${token}` },
                cache: 'no-store'
            });
            const data = await res.json();

            if (data.success) {
                const incoming = data.notifications;
                
                // Detect new earning notifications (offerwalls, Goodpicks/direct offers,
                // custom offers). Other notification types stay silent.
                if (loadedOnceRef.current) {
                    const prevIds = new Set(prevNotifsRef.current.map(n => n._id));
                    const newEarningNotifs = incoming.filter(
                        n => !prevIds.has(n._id) && COIN_SOUND_TYPES.has(n.type)
                    );
                    
                    if (newEarningNotifs.length > 0) {
                        playCoinSound();
                    }

                    // A reward or a chargeback changes today's earnings: let the
                    // Daily Bonus bar refetch (no page reload needed).
                    if (incoming.some((n) => !prevIds.has(n._id) && EARNINGS_CHANGE_NOTIFICATION_TYPES.has(n.type))) {
                        emitEarningsChanged();
                    }
                }
                
                prevNotifsRef.current = incoming;
                loadedOnceRef.current = true;
                setNotifications(incoming);
                setUnreadCount(data.unreadCount);
            }
        } catch (error) {
            console.error("Failed to fetch notifications:", error);
        } finally {
            loadingRef.current = false;
            if (againRef.current) {
                againRef.current = false;
                fetchNotifications();
            }
        }
    }, [currentUser]);

    useEffect(() => {
        fetchNotifications();
        if (!currentUser) return undefined;

        let timer = 0;
        // A short delay: several notifications of one event become one request.
        const soon = () => {
            clearTimeout(timer);
            timer = setTimeout(fetchNotifications, 500);
        };
        // No polling: load on a push from the server, after a reconnect and when the tab comes back.
        const changed = () => {
            soon();
            emitUserDataChanged();
        };
        const sock = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
        sock.on('connect', () => {
            emitAuthed(sock, 'identify', currentUser);
            changed();
        });
        const identifyAgain = () => emitAuthed(sock, 'identify', currentUser);
        window.addEventListener(IDENTIFY_EVENT, identifyAgain);
        sock.on('notificationsChanged', changed);

        const onVisible = () => { if (!document.hidden) fetchNotifications(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener(IDENTIFY_EVENT, identifyAgain);
            sock.disconnect();
        };
    }, [currentUser, fetchNotifications]);

    useEffect(() => {
        if (isPanelOpen) fetchNotifications();
    }, [isPanelOpen, fetchNotifications]);

    const markAsRead = async () => {
        if (!currentUser || unreadCount === 0) return;
        
        try {
            const token = await currentUser.getIdToken();
            await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/notifications/mark-read`, {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                }
            });
            // Update local state immediately for snappy UI
            setUnreadCount(0);
            setNotifications(prev => prev.map(n => ({...n, isRead: true})));
        } catch (error) {
            console.error("Failed to mark notifications as read:", error);
        }
    };

    const dismissNotification = async (id) => {
        if (!currentUser) return;
        
        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/notifications/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await res.json();
            
            if (data.success) {
                setNotifications(prev => prev.filter(n => n._id !== id));
                if (!data.notification?.isRead) {
                    setUnreadCount(prev => Math.max(0, prev - 1));
                }
            }
        } catch (error) {
            console.error("Failed to dismiss notification:", error);
        }
    };
    
    const togglePanel = () => setIsPanelOpen(prev => !prev);
    const closePanel = () => setIsPanelOpen(false);

    const dismissAllNotifications = async () => {
        if (!currentUser) return;
        
        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/notifications`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await res.json();
            
            if (data.success) {
                setNotifications([]);
                setUnreadCount(0);
            }
        } catch (error) {
            console.error("Failed to dismiss all notifications:", error);
        }
    };

    const value = {
        notifications,
        unreadCount,
        isPanelOpen,
        togglePanel,
        closePanel,
        markAsRead,
        dismissNotification,
        dismissAllNotifications,
        refresh: fetchNotifications,
        hasUnreadChat,
        setHasUnreadChat
    };

    return (
        <NotificationContext.Provider value={value}>
            {children}
        </NotificationContext.Provider>
    );
};
