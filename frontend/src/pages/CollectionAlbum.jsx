import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../components/layout/DashboardLayout';
import { toast } from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { onUserDataChanged } from '../utils/userDataEvents';
import {
  CARDS, RARITIES, RARITY_TOTALS, WORLDS, WORLD_BY_ID, WorldIcon, cardImage, collectionRequest, formatCoins,
} from '../utils/collection.jsx';
import useDragScroll from '../hooks/useDragScroll';
import './CollectionGenerated.css';
import './Collection.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const LOCK = (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
);

export default function CollectionAlbum() {
  const { t, i18n } = useTranslation();
  const { currentUser, mongoUser, setMongoUser } = useAuth();
  const language = i18n.resolvedLanguage || i18n.language || 'en';

  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [world, setWorld] = useState('all');
  const [show, setShow] = useState('all');
  const [lightbox, setLightbox] = useState(null);
  const worldsRef = useDragScroll();
  const tiltFrame = useRef(0);
  const lightboxCard = useRef(null);
  const tiltCard = useRef(null);

  const money = useCallback((coins) => formatCoins(coins, language), [language]);
  const rarityName = useCallback((rarity) => t(`collection.${rarity}`), [t]);

  const loadStatus = useCallback(async () => {
    if (!currentUser) return;
    try {
      setStatus(await collectionRequest(currentUser, '/status'));
      setLoadError(false);
    } catch (err) {
      console.error('[Album] status failed:', err);
      setLoadError(true);
    }
  }, [currentUser]);

  useEffect(() => { loadStatus(); }, [loadStatus]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) loadStatus(); };
    const off = onUserDataChanged(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      off();
      window.removeEventListener('focus', refresh);
    };
  }, [loadStatus]);

  useEffect(() => {
    if (!lightbox) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setLightbox(null); };
    window.addEventListener('keydown', onKey);
    // The page behind the open card must not move (iOS Safari needs the body pinned in place).
    const html = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;
    const before = { position: body.style.position, top: body.style.top, width: body.style.width };
    html.classList.add('lb-lock');
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.width = '100%';
    return () => {
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(tiltFrame.current);
      html.classList.remove('lb-lock');
      body.style.position = before.position;
      body.style.top = before.top;
      body.style.width = before.width;
      window.scrollTo(0, scrollY);
    };
  }, [lightbox]);

  const counts = useMemo(() => new Map((status?.cards || []).map((entry) => [entry.cardId, entry.count])), [status]);
  const owned = (id) => counts.has(id);
  const ownedIn = (worldId) => CARDS.filter((card) => card.world === worldId && owned(card.id)).length;
  const ownedOf = (rarity) => CARDS.filter((card) => (!rarity || card.rarity === rarity) && owned(card.id)).length;

  const [savingPicture, setSavingPicture] = useState(false);
  const isPicture = (id) => mongoUser?.avatarUrl === cardImage(id, 440);
  const savePicture = async (avatarUrl) => {
    setSavingPicture(true);
    try {
      const res = await fetch(`${API}/auth/profile`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${await currentUser.getIdToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMongoUser(data.user);
      toast.success(t('collection.pictureSaved'));
    } catch (err) {
      console.error('[Album] picture failed:', err);
      toast.error(t('collection.pictureFailed'));
    }
    setSavingPicture(false);
  };

  const sections = useMemo(() => {
    const list = world === 'all' ? WORLDS : [WORLD_BY_ID[world]];
    return list.map((w) => {
      let cards = CARDS.filter((card) => card.world === w.id);
      if (show === 'owned') cards = cards.filter((card) => counts.has(card.id));
      if (show === 'missing') cards = cards.filter((card) => !counts.has(card.id));
      return { world: w, cards };
    }).filter((section) => section.cards.length);
  }, [world, show, counts]);

  // The tilt is written straight to the card, once per frame (no React render, no CSS transition while a finger moves).
  const onTilt = (event) => {
    const rect = lightboxCard.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < -0.3 || x > 1.3 || y < -0.3 || y > 1.3) return;
    const direct = event.pointerType !== 'mouse';
    cancelAnimationFrame(tiltFrame.current);
    tiltFrame.current = requestAnimationFrame(() => {
      const el = tiltCard.current;
      if (!el) return;
      if (direct) el.style.transition = 'none';
      el.style.transform = `rotateY(${(x - 0.5) * 16}deg) rotateX(${(0.5 - y) * 16}deg)`;
      el.style.setProperty('--mx', `${x * 100}%`);
      el.style.setProperty('--my', `${y * 100}%`);
    });
  };
  const tiltEnd = () => {
    cancelAnimationFrame(tiltFrame.current);
    const el = tiltCard.current;
    if (!el) return;
    el.style.transition = 'transform .35s ease-out'; // eases back when the finger is lifted
    el.style.transform = '';
    el.style.setProperty('--mx', '50%');
    el.style.setProperty('--my', '30%');
  };
  const closeLightbox = () => setLightbox(null);

  if (status && status.enabled === false) return <Navigate to="/dashboard/earn" replace />;

  const total = status?.uniqueOwned ?? 0;
  const stat = (key, label, n, of, rarity) => (
    <div className={`stat ${rarity || 'total'}`} key={key}>
      <div className={rarity ? `k r-chip r-${rarity}` : 'k'}>{label}</div>
      <div className="v">{n} <small>/ {of}</small></div>
      <div className="meter"><i style={{ width: `${(n / of) * 100}%` }} /></div>
    </div>
  );

  return (
    <DashboardLayout fullWidth>
      <div className="tm-col tm-col-page">
        <div className="banner">
          <div className="wrap">
            <div className="title-row">
              <div>
                <h1>{t('collection.albumTitle')}</h1>
                <p className="sub">{t('collection.albumSub', { count: status?.totalCards ?? 100 })}</p>
              </div>
              {status?.enabled && <div className="cta"><Link className="tm-btn gold" to="/dashboard/packs">{t('collection.openAPack')}</Link></div>}
            </div>
            {loadError && !status && <p className="message">{t('collection.unavailable')}</p>}
          </div>
        </div>

        {status?.enabled && (
          <div className="wrap content">
            <div className="tm-wrap">
              <p className="prize-note">
                {status.albumCompleted
                  ? <b>{t('collection.albumCompleted')}</b>
                  : <><b>{t('collection.rewardTitle', { amount: money(status.prizeCoins) })}</b> {t('collection.rewardSub')}</>}
              </p>

              <section className="al-progress" aria-label={t('collection.progressLabel')}>
                {stat('total', t('collection.progressLabel'), total, status.totalCards)}
                {RARITIES.map((rarity) => stat(rarity, rarityName(rarity), ownedOf(rarity), RARITY_TOTALS[rarity], rarity))}
              </section>

              <div className="al-tools">
                <div className="worlds" ref={worldsRef} role="toolbar" aria-label={t('collection.worlds')}>
                  <button type="button" className="wtab" aria-pressed={world === 'all'} onClick={() => setWorld('all')}>
                    {t('collection.allWorlds')} <span className="n">{total}/{status.totalCards}</span>
                  </button>
                  {WORLDS.map((w) => (
                    <button type="button" className="wtab" key={w.id} aria-pressed={world === w.id} onClick={() => setWorld(w.id)}>
                      <WorldIcon world={w} size={22} />{w.name} <span className="n">{ownedIn(w.id)}/10</span>
                    </button>
                  ))}
                </div>
                <div className="seg" role="group" aria-label={t('collection.show')}>
                  {['all', 'owned', 'missing'].map((value) => (
                    <button type="button" key={value} aria-pressed={show === value} onClick={() => setShow(value)}>
                      {t(`collection.show_${value}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div id="album">
                {sections.length === 0 && (
                  <p className="empty">{show === 'owned' ? t('collection.emptyOwned') : t('collection.emptyMissing')}</p>
                )}
                {sections.map(({ world: w, cards }) => {
                  const n = ownedIn(w.id);
                  return (
                    <section className="world" key={w.id}>
                      <div className="world-h">
                        <WorldIcon world={w} size={30} />
                        <h2>{w.name}</h2>
                        <span className="cnt">{n} / 10</span>
                        <span className="wm"><i style={{ width: `${n * 10}%`, background: `linear-gradient(90deg,${w.a},${w.b})` }} /></span>
                        {n === 10 && <span className="done">{t('collection.complete')}</span>}
                      </div>
                      <div className="grid">
                        {cards.map((card) => {
                          const has = owned(card.id);
                          const number = String(CARDS.indexOf(card) + 1).padStart(3, '0');
                          return (
                            <button
                              type="button"
                              key={card.id}
                              className={`tile ${card.rarity}${has ? '' : ' is-missing'}`}
                              tabIndex={has ? 0 : -1}
                              aria-disabled={!has}
                              onClick={() => has && setLightbox(card)}
                            >
                              {has ? (
                                <div className="card">
                                  <img
                                    src={cardImage(card.id, 440)}
                                    srcSet={`${cardImage(card.id, 440)} 440w, ${cardImage(card.id, 720)} 720w`}
                                    sizes="(max-width:860px) 31vw, 280px"
                                    alt={`${w.name} ${rarityName(card.rarity)}`}
                                    loading="lazy"
                                    decoding="async"
                                  />
                                </div>
                              ) : (
                                <div className={`card missing ${card.rarity}`}>
                                  <span className="bar" />
                                  <div className="ghost"><WorldIcon world={w} size={64} /></div>
                                  <span className="lock">{LOCK}{t('collection.missing')}</span>
                                </div>
                              )}
                              <div className="meta">
                                <span className={`r-chip r-${card.rarity}`}>{rarityName(card.rarity)}</span>
                                <span className="num">{counts.get(card.id) > 1 ? `×${counts.get(card.id)} · ` : ''}#{number}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {lightbox && (
          <div
            className="lb open"
            role="dialog"
            aria-modal="true"
            aria-label={t('collection.card')}
            onClick={(event) => { if (event.target === event.currentTarget) closeLightbox(); }}
            onPointerMove={onTilt}
            onPointerUp={tiltEnd}
            onPointerCancel={tiltEnd}
            onPointerLeave={tiltEnd}
          >
            <button type="button" className="lb-close" onClick={closeLightbox} aria-label={t('collection.close')} autoFocus>×</button>
            <div className="lb-in">
              <div className="lb-card" ref={lightboxCard}>
                <div className="card" ref={tiltCard}>
                  <img src={cardImage(lightbox.id, 720)} alt="" />
                </div>
              </div>
              <div className="lb-info">
                <span className={`r-chip r-${lightbox.rarity}`}>{rarityName(lightbox.rarity)}</span>
                <div className="w">{WORLD_BY_ID[lightbox.world].name}</div>
                <button
                  type="button"
                  className="tm-btn gold"
                  disabled={savingPicture}
                  onClick={() => savePicture(isPicture(lightbox.id) ? '' : cardImage(lightbox.id, 440))}
                >
                  {isPicture(lightbox.id) ? t('collection.removePicture') : t('collection.useAsPicture')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
