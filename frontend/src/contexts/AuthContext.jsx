import { emitAuthed, IDENTIFY_EVENT } from '../utils/socketAuth';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { 
    onAuthStateChanged, 
    signInWithPopup, 
    signOut, 
    GoogleAuthProvider,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    sendEmailVerification,
    sendPasswordResetEmail,
    confirmPasswordReset,
    verifyPasswordResetCode,
    updateProfile
} from 'firebase/auth';
import { auth, googleProvider } from '../config/firebase';
import { io } from 'socket.io-client';
import { generateFingerprint } from '../utils/fingerprint';
import i18n from '../i18n/i18n';
import { localizeNotification } from '../utils/notificationLocalizer';
import { emitUserDataChanged } from '../utils/userDataEvents';

// Global fetch interceptor to inject 2FA token
const originalFetch = window.fetch;
window.fetch = async function (url, options = {}) {
  const urlString = typeof url === 'string' ? url : url?.toString() || '';
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
  const isOwnApi = (urlString.startsWith('/') && !urlString.startsWith('//')) || urlString.startsWith(apiUrl);

  const twoFactorToken = localStorage.getItem('twoFactorToken');
  if (twoFactorToken && isOwnApi) {
    const headers = options.headers || {};
    if (headers instanceof Headers) {
      if (!headers.has('x-two-factor-token')) {
        headers.set('x-two-factor-token', twoFactorToken);
      }
    } else if (Array.isArray(headers)) {
      const hasHeader = headers.some(h => h[0].toLowerCase() === 'x-two-factor-token');
      if (!hasHeader) {
        headers.push(['x-two-factor-token', twoFactorToken]);
      }
    } else {
      if (!headers['x-two-factor-token'] && !headers['X-Two-Factor-Token']) {
        headers['x-two-factor-token'] = twoFactorToken;
      }
    }
    options.headers = headers;
  }
  return originalFetch(url, options);
};

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
    const [currentUser, setCurrentUser] = useState(null);
    useEffect(() => {
        if (!currentUser) return undefined;
        const identifyAgain = () => emitAuthed(socketRef.current, 'identify', currentUser);
        window.addEventListener(IDENTIFY_EVENT, identifyAgain);
        return () => window.removeEventListener(IDENTIFY_EVENT, identifyAgain);
    }, [currentUser]);
    const [mongoUser, setMongoUser] = useState(null);
    const [twoFactorRequired, setTwoFactorRequired] = useState(false);
    const [loading, setLoading] = useState(true);
    const [banModal, setBanModal] = useState({ isOpen: false, reason: null, message: '' });
    const closeBanModal = () => setBanModal({ isOpen: false, reason: null, message: '' });
    const socketRef = useRef(null);
    const activeSyncRef = useRef(null);

    const checkIpAllowed = async () => {
        const isMockVpn = localStorage.getItem('test_mock_vpn') === 'true';
        const savedDeviceId = localStorage.getItem('__tm_did');
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/check-ip`, {
            credentials: 'include',
            headers: {
                ...(savedDeviceId ? { 'x-device-id': savedDeviceId } : {}),
                ...(isMockVpn ? { 'x-mock-vpn': 'true' } : {})
            }
        });
        const data = await res.json();
        if (data.deviceId) {
            localStorage.setItem('__tm_did', data.deviceId);
        }
        if (!data.success && (data.code === 'FRAUD_BLOCKED' || /vpn|proxy|tor/i.test(data.error || ''))) {
            const fraudError = new Error(data.error || 'Access denied. VPN, proxy, or TOR connections are not allowed on this platform.');
            fraudError.isFraudBlocked = true;
            throw fraudError;
        }
    };

    const syncWithMongo = async (user) => {
        if (!user) {
            throw new Error("No user available for synchronization.");
        }
        if (activeSyncRef.current) {
            return activeSyncRef.current;
        }

        const syncPromise = (async () => {
            try {
                const token = await user.getIdToken();
                const ref = localStorage.getItem('ref') || sessionStorage.getItem('pending_ref');
                const fingerprint = await generateFingerprint();
                const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
                const isMockVpn = localStorage.getItem('test_mock_vpn') === 'true';
                const savedDeviceId = localStorage.getItem('__tm_did');
                const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/sync`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json',
                        ...(savedDeviceId ? { 'x-device-id': savedDeviceId } : {}),
                        ...(isMockVpn ? { 'x-mock-vpn': 'true' } : {})
                    },
                    body: JSON.stringify({ ...(ref ? { ref } : {}), fingerprint, timezone, deviceToken: savedDeviceId })
                });
                const data = await res.json();

                if (data.deviceId) {
                    localStorage.setItem('__tm_did', data.deviceId);
                }

                // Check for banned or blocked account
                if (data.isBanned || data.isBlocked || (data.success && (data.user?.isBanned || data.user?.fraudStatus === 'blocked'))) {
                    const banReason = data.banReason || data.user?.banReason || 'manual_admin';
                    const banMessage = data.error || (banReason === 'auto_multi_account'
                        ? 'Your account has been suspended for violating our Terms of Service (multiple accounts detected).'
                        : 'Your account has been suspended by an administrator.');

                    await signOut(auth);
                    setMongoUser(null);
                    setCurrentUser(null);

                    setBanModal({
                        isOpen: true,
                        reason: banReason,
                        message: banMessage
                    });

                    const banError = new Error(banMessage);
                    banError.isFraudBlocked = true;
                    banError.isBanned = true;
                    banError.banReason = banReason;
                    throw banError;
                }

                // VPN/Proxy blocked — sign out immediately and halt
                if (!data.success && (data.code === 'FRAUD_BLOCKED' || /vpn|proxy|tor/i.test(data.error || ''))) {
                    await signOut(auth);
                    setMongoUser(null);
                    setCurrentUser(null);
                    const fraudError = new Error(data.error || 'Access denied. VPN, proxy, or TOR connections are not allowed on this platform.');
                    fraudError.isFraudBlocked = true;
                    throw fraudError;
                }

                if (data.success) {
                    setMongoUser(data.user);
                    if (data.twoFactorRequired) {
                        setTwoFactorRequired(true);
                    } else {
                        setTwoFactorRequired(false);
                    }
                } else {
                    throw new Error(data.error || 'Database Synchronization Error.');
                }
            } catch (error) {
                console.error("MongoDB Sync Failed:", error);
                throw error;
            } finally {
                activeSyncRef.current = null;
            }
        })();

        activeSyncRef.current = syncPromise;
        return syncPromise;
    };

    const loginWithGoogle = async () => {
        try {
            // Pre-check IP before opening Google OAuth
            await checkIpAllowed();
            const result = await signInWithPopup(auth, googleProvider);
            await syncWithMongo(result.user);
            return result.user;
        } catch (error) {
            console.error("Google Sign In Error", error);
            throw error;
        }
    };

    const registerWithEmail = async (email, password, displayName) => {
        let createdUser = null;
        try {
            // 1. Pre-check IP before creating user in Firebase
            // This prevents creating a dangling Firebase user when connecting from VPN/proxy
            await checkIpAllowed();

            // 2. Create user in Firebase Auth
            const result = await createUserWithEmailAndPassword(auth, email, password);
            createdUser = result.user;
            
            if (displayName) {
                await updateProfile(createdUser, { displayName });
                await createdUser.reload();
            }

            // 3. Sync user with MongoDB using the verified createdUser instance
            await syncWithMongo(createdUser);

            // 4. Send verification email (non-blocking if it fails)
            try {
                await sendEmailVerification(createdUser);
            } catch (vErr) {
                console.warn("Failed to send verification email:", vErr.message);
            }

            return createdUser;
        } catch (error) {
            console.error("Email Registration Error", error);
            // If registration failed for ANY reason after Firebase user was created,
            // clean up the dangling Firebase auth user immediately so email is not locked
            if (createdUser) {
                try {
                    await createdUser.delete();
                } catch (delErr) {
                    console.warn("Could not delete dangling user:", delErr.message);
                }
                try {
                    await signOut(auth);
                } catch (_) {}
            }
            throw error;
        }
    };

    const loginWithEmail = async (email, password) => {
        try {
            const result = await signInWithEmailAndPassword(auth, email, password);
            await syncWithMongo(result.user);
            return result.user;
        } catch (error) {
            console.error("Email Login Error", error);
            throw error;
        }
    };

    const resetPassword = async (email) => {
        try {
            await sendPasswordResetEmail(auth, email);
        } catch (error) {
            console.error("Password Reset Error", error);
            throw error;
        }
    };

    const confirmResetPassword = async (oobCode, newPassword) => {
        try {
            // Optional: verify the code first if needed, but confirm directly does both
            await confirmPasswordReset(auth, oobCode, newPassword);
        } catch (error) {
            console.error("Confirm Password Reset Error", error);
            throw error;
        }
    };

    const verify2FA = async (code) => {
        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/verify-2fa`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ code })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.setItem('twoFactorToken', data.twoFactorToken);
                window.dispatchEvent(new Event(IDENTIFY_EVENT));
                setTwoFactorRequired(false);
                setMongoUser(data.user);
                return { success: true };
            }
            return { success: false, error: data.error };
        } catch (err) {
            return { success: false, error: 'Network error.' };
        }
    };

    const setup2FA = async () => {
        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/setup-2fa`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            return await res.json();
        } catch (err) {
            return { success: false, error: 'Network error.' };
        }
    };

    const confirm2FA = async (code) => {
        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/confirm-2fa`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ code })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.setItem('twoFactorToken', data.twoFactorToken);
                window.dispatchEvent(new Event(IDENTIFY_EVENT));
                setMongoUser(data.user);
                return { success: true };
            }
            return { success: false, error: data.error };
        } catch (err) {
            return { success: false, error: 'Network error.' };
        }
    };

    const disable2FA = async (code) => {
        try {
            const token = await currentUser.getIdToken();
            const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/disable-2fa`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ code })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.removeItem('twoFactorToken');
                setMongoUser(data.user);
                return { success: true };
            }
            return { success: false, error: data.error };
        } catch (err) {
            return { success: false, error: 'Network error.' };
        }
    };

    const logout = () => {
        localStorage.removeItem('twoFactorToken');
        setTwoFactorRequired(false);
        setMongoUser(null);
        return signOut(auth);
    };

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (user) => {
            setCurrentUser(user);
            if (user) {
                try {
                    await syncWithMongo(user);
                } catch (err) {
                    // VPN/proxy block — user was signed out inside syncWithMongo
                    // Don't proceed with socket setup
                    setLoading(false);
                    return;
                }

                // ── Socket: identify this browser tab so the server can push balance updates ──
                const socketUrl = import.meta.env.VITE_API_URL
                    ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '')
                    : 'http://localhost:5000';

                // Re-use existing socket if still connected
                if (!socketRef.current || !socketRef.current.connected) {
                    socketRef.current = io(socketUrl, { transports: ['websocket', 'polling'] });
                }

                emitAuthed(socketRef.current, 'identify', user);
                // After a reconnect (server restart, lost wifi) the server has to be told again.
                socketRef.current.off('connect');
                socketRef.current.on('connect', () => {
                    emitAuthed(socketRef.current, 'identify', user);
                });

                socketRef.current.off('walletUpdate'); // remove any stale listener first
                socketRef.current.on('walletUpdate', ({ walletBalance }) => {
                    setMongoUser(prev => prev ? { ...prev, walletBalance } : prev);
                    emitUserDataChanged();
                });

                socketRef.current.off('vipLevelUp');
                socketRef.current.on('vipLevelUp', ({ label, rewardAmount, tier, rank }) => {
                    import('react-hot-toast').then(({ default: toast }) => {
                        const isDe = i18n.language === 'de';
                        const isFr = i18n.language === 'fr';
                        const isUr = i18n.language === 'ur';
                        const msg = rewardAmount > 0
                            ? (isUr
                                ? `🎉 آپ نے ${label} لیول حاصل کر لیا ہے! وی آئی پی پیج پر اپنا ${rewardAmount.toLocaleString()} کوائن بونس کلیم کریں۔`
                                : isDe
                                ? `🎉 Du hast ${label} erreicht! Hole dir deinen Bonus von ${rewardAmount.toLocaleString()} Coins auf der VIP Seite ab.`
                                : isFr
                                ? `🎉 Vous avez atteint ${label} ! Réclamez votre bonus de ${rewardAmount.toLocaleString()} coins sur la page VIP.`
                                : `🎉 You reached ${label}! Claim your ${rewardAmount.toLocaleString()} coin bonus on the VIP page.`)
                            : (isUr
                                ? `🎉 آپ نے ${label} وی آئی پی اسٹیٹس حاصل کر لیا ہے! وی آئی پی پیج پر اپنی پیش رفت دیکھیں۔`
                                : isDe
                                ? `🎉 Du hast den VIP-Status ${label} erreicht! Sieh dir deinen Fortschritt auf der VIP Seite an.`
                                : isFr
                                ? `🎉 Vous avez atteint le statut VIP ${label} ! Suivez votre progression sur la page VIP.`
                                : `🎉 You reached ${label} VIP status! Check your progress on the VIP page.`);
                        const openText = isUr ? '← وی آئی پی پیج کھولیں' : (isDe ? '→ Zur VIP Seite' : (isFr ? '→ Ouvrir la page VIP' : '→ Open VIP page'));
                        toast(
                            (t) => (
                                <span
                                    style={{ cursor: 'pointer', display: 'block' }}
                                    onClick={() => {
                                        toast.dismiss(t.id);
                                        window.location.href = '/dashboard/vip';
                                    }}
                                >
                                    {msg}
                                    <span style={{ display: 'block', fontSize: '0.75rem', marginTop: '4px', color: '#2563eb', fontWeight: 700 }}>
                                        {openText}
                                    </span>
                                </span>
                            ),
                            {
                                duration: 12000,
                                icon: null,
                                style: {
                                    cursor: 'pointer',
                                    background: 'rgba(255, 255, 255, 1)',
                                    border: '1px solid rgba(0, 0, 0, 0.08)',
                                    color: '#111827',
                                    fontFamily: '"Bricolage Grotesque", sans-serif',
                                    fontWeight: 700,
                                    fontSize: '18px',
                                    lineHeight: '27px',
                                    letterSpacing: '-0.02em',
                                    borderRadius: '12px',
                                    boxShadow: '0px 12px 20px 0px rgba(0, 0, 0, 0.15)',
                                    padding: '19px 25px',
                                    maxWidth: '400px',
                                },
                            }
                        );
                    });
                });

                // ── Real-time notification push (leaderboard rewards, etc.) ──────────
                socketRef.current.off('newNotification');
                socketRef.current.on('newNotification', ({ type, title, message }) => {
                    // Trigger a toast for important earning notifications
                    import('react-hot-toast').then(({ default: toast }) => {
                        const localized = localizeNotification({ type, title, message }, i18n.language);
                        toast.success(`${localized.title}: ${localized.message}`, {
                            duration: 8000,
                            icon: null,
                            style: {
                                background: 'rgba(255, 255, 255, 1)',
                                border: '1px solid rgba(0, 0, 0, 0.08)',
                                color: '#111827',
                                fontFamily: '"Bricolage Grotesque", sans-serif',
                                fontWeight: 700,
                                fontSize: '18px',
                                lineHeight: '27px',
                                letterSpacing: '-0.02em',
                                borderRadius: '12px',
                                boxShadow: '0px 12px 20px 0px rgba(0, 0, 0, 0.15)',
                                padding: '19px 25px',
                                maxWidth: '400px',
                            },
                        });
                    });
                });
            } else {
                setMongoUser(null);
                // Disconnect socket on logout
                if (socketRef.current) {
                    socketRef.current.disconnect();
                    socketRef.current = null;
                }
            }
            setLoading(false);
        });

        return () => unsubscribe();
    }, []);


    const isAdmin = mongoUser?.role === 'admin';
    const isPrimaryAdmin = mongoUser?.email === import.meta.env.VITE_PRIMARY_ADMIN_EMAIL;
    const isChatMod = mongoUser?.role === 'chat_mod' || mongoUser?.role === 'moderator';
    const isSupportAgent = mongoUser?.role === 'support_agent';
    // Any role that gets admin panel access
    const hasAdminAccess = isAdmin || isSupportAgent;
    // Any role that can moderate the live chat
    const canModerateChat = isAdmin || isChatMod || (mongoUser?.adminPermissions?.includes('manage_chat'));

    const value = {
        currentUser,
        mongoUser,
        setMongoUser,
        twoFactorRequired,
        verify2FA,
        setup2FA,
        confirm2FA,
        disable2FA,
        isAdmin,
        isPrimaryAdmin,
        isChatMod,
        isSupportAgent,
        hasAdminAccess,
        canModerateChat,
        loginWithGoogle,
        registerWithEmail,
        loginWithEmail,
        resetPassword,
        confirmResetPassword,
        logout,
        banModal,
        closeBanModal,
        getSocket: () => socketRef.current
    };

    return (
        <AuthContext.Provider value={value}>
            {!loading && children}
        </AuthContext.Provider>
    );
};
