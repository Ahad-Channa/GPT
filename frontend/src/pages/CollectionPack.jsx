import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../components/layout/DashboardLayout';
import { toast } from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { onUserDataChanged } from '../utils/userDataEvents';
import {
  CARD_BY_ID, RARITIES, WORLD_BY_ID, cardImage, collectionRequest, formatCoins,
} from '../utils/collection.jsx';
import './CollectionGenerated.css';
import './Collection.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// Length of the designer's reveal timelines (Rive) and the flip moment of a Super Rare card.
const REVEAL_MS = { common: 1000, rare: 1700, super: 2700 };
const IMPACT_MS = { super: 1370 };
const LOGO_URL = '/collection/logo.svg';
const LOGO_BOX = [880, 1204];
const RARITY_COLOR = { common: 'var(--common)', rare: 'var(--rare)', super: 'linear-gradient(90deg,#C9961F,#F2C14E)' };

// true: the opening animation starts at the click and the server answer + card pictures
// arrive while it plays (they are only needed at the reveal). false: the old order
// (answer first, then animate), in case the card backs look wrong before the pictures are bound.
const START_BEFORE_ANSWER = true;

// Canvas pixels per CSS pixel for the Rive stage. Drawing costs grow with the pixels: at
// twice the screen's resolution the shake and tear stopped for 0.4 s on an ordinary laptop.
// So: the screen's own resolution, and on sharp screens not more than MAX_PIXELS in total.
const MAX_PIXELS = 900000;
const drawScale = (width, height, dpr) => Math.max(1, Math.min(dpr || 1, Math.sqrt(MAX_PIXELS / (width * height))));

// The cards turn by themselves, from left to right (the best card is on the right). Clicks on
// them do nothing: only the Skip button is faster. The first one turns this long after the click.
const FIRST_CARD_MS = 2800;

// Each card picture is downloaded once per visit: Rive gets the bytes, the "You got" list
// shows the same bytes (also when the server sends no cache headers).
const pictures = new Map();
const pictureUrls = new Map();
const cardPicture = (id) => {
  if (!pictures.has(id)) {
    const loading = fetch(cardImage(id, 720))
      .then((res) => {
        if (!res.ok) throw new Error(`Card picture ${id}: ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        pictureUrls.set(id, URL.createObjectURL(blob));
        return blob.arrayBuffer();
      });
    loading.catch(() => pictures.delete(id));
    pictures.set(id, loading);
  }
  return pictures.get(id);
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// Measurement aid: one console line when frames were slow during the opening.
const watchFrames = (label, ms) => {
  let last = null;
  let frames = 0;
  let slow = 0;
  let worst = 0;
  const end = performance.now() + ms;
  const tick = (now) => {
    if (last !== null) {
      const gap = now - last;
      frames += 1;
      if (gap > 50) slow += 1;
      if (gap > worst) worst = gap;
    }
    last = now;
    if (now < end) requestAnimationFrame(tick);
    else if (slow > 0) console.info(`[pack] ${label}: frames=${frames} over50ms=${slow} worst=${Math.round(worst)}ms`);
  };
  requestAnimationFrame(tick);
};

// ONE logo file drives the pack and the card backs: drawn centred and scaled
// to fit a fixed box, then handed to Rive as a picture.
async function loadLogo(rive) {
  try {
    const res = await fetch(LOGO_URL);
    if (!res.ok) return null;
    const blob = await res.blob();
    let aw = 0;
    let ah = 0;
    const match = (await blob.text()).match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
    if (match) { aw = +match[1]; ah = +match[2]; }
    const url = URL.createObjectURL(blob);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    aw = aw || img.naturalWidth || LOGO_BOX[0];
    ah = ah || img.naturalHeight || LOGO_BOX[1];
    const [W, H] = LOGO_BOX;
    const scale = Math.min(W / aw, H / ah);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.getContext('2d').drawImage(img, (W - aw * scale) / 2, (H - ah * scale) / 2, aw * scale, ah * scale);
    URL.revokeObjectURL(url);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return await rive.decodeImage(new Uint8Array(await png.arrayBuffer()));
  } catch (error) {
    console.warn('[Pack] logo could not be loaded', error);
    return null;
  }
}

// The very first opening after the page loads is slow (0.3-0.7 s stops): the graphics card
// sees the tear and the flash for the first time. So play it once, invisibly, on a second
// canvas as soon as the pack is ready. Returns a function that ends it early.
function warmUp(lib, main) {
  if (!main?.parentNode || reducedMotion()) return () => {};
  const ghost = document.createElement('canvas');
  ghost.width = main.width;
  ghost.height = main.height;
  ghost.setAttribute('aria-hidden', 'true');
  // Not opacity 0: the browser would skip drawing it.
  ghost.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:.01;pointer-events:none';
  let rive = null;
  let timer = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    rive?.cleanup();
    ghost.remove();
  };
  loadLogo(lib).then((logo) => {
    if (stopped) { logo?.unref?.(); return; }
    main.parentNode.appendChild(ghost);
    rive = new lib.Rive({
      src: '/collection/TaskMint_PackOpening.riv',
      canvas: ghost,
      artboard: 'PackOpening',
      stateMachine: 'PackSM',
      autoplay: true,
      autoBind: true,
      assetLoader: (asset) => {
        if (asset.isImage && asset.name === 'tm_logo' && logo) { asset.setRenderImage(logo); logo.unref?.(); }
        return Boolean(asset.isImage);
      },
      layout: new lib.Layout({ fit: lib.Fit.Contain, alignment: lib.Alignment.Center }),
      onLoad() {
        if (stopped) return;
        rive.viewModelInstance?.trigger('open')?.trigger();
        timer = setTimeout(stop, 2300);
      },
      onLoadError: stop,
    });
  });
  return stop;
}

export default function CollectionPack() {
  const { t, i18n } = useTranslation();
  const { currentUser, mongoUser, setMongoUser } = useAuth();
  const language = i18n.resolvedLanguage || i18n.language || 'en';

  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [cards, setCards] = useState([]);          // the cards of the pack being opened
  const [opened, setOpened] = useState(() => new Set()); // indexes of revealed cards (HTML stage)
  const [stageFx, setStageFx] = useState({ charge: false, torn: false, dealt: false });
  const [stageMode, setStageMode] = useState('');  // '' (loading) | has-rive | fallback
  const [hintVisible, setHintVisible] = useState(true);
  const [skipVisible, setSkipVisible] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gold, setGold] = useState(false);
  const [prize, setPrize] = useState(null);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState('');

  const canvasRef = useRef(null);
  const riv = useRef({ lib: null, vm: null, ready: false, failed: false, init: null, done: [] });
  const run = useRef(0);
  const skipped = useRef(false);
  const revealed = useRef(0);
  const cardsRef = useRef([]);
  const busyRef = useRef(false);
  const doneRef = useRef(false);
  const fullAfterRef = useRef(false);
  const pendingStatusRef = useRef(null);
  busyRef.current = busy;

  const money = useCallback((coins) => formatCoins(coins, language), [language]);
  const rarityName = useCallback((rarity) => t(`collection.${rarity}`), [t]);

  const loadStatus = useCallback(async () => {
    if (!currentUser) return;
    try {
      const data = await collectionRequest(currentUser, '/status');
      setStatus(data);
      setLoadError(false);
    } catch (err) {
      console.error('[Pack] status failed:', err);
      setLoadError(true);
    }
  }, [currentUser]);

  // Fresh numbers when the page opens, when the server pushes something for this user
  // and when the tab comes back. No polling.
  useEffect(() => { loadStatus(); }, [loadStatus]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden && !busyRef.current && !doneRef.current) loadStatus(); };
    const off = onUserDataChanged(refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      off();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadStatus]);

  // Desktop: measure the space above the box so the whole pack always fits in the window, also under a taller site header.
  useEffect(() => {
    if (!status?.enabled) return undefined;
    const stage = document.getElementById('stage');
    if (!stage) return undefined;
    const mobile = window.matchMedia('(max-width:900px)');
    const size = () => {
      if (mobile.matches) { stage.style.removeProperty('--tm-desktop-chrome'); return; }
      stage.style.removeProperty('--tm-desktop-chrome');
      const top = stage.getBoundingClientRect().top + window.scrollY;
      stage.style.setProperty('--tm-desktop-chrome', `${Math.round(top + 28)}px`);
    };
    size();
    window.addEventListener('resize', size);
    const banner = document.querySelector('.tm-col .banner');
    const observer = window.ResizeObserver && banner ? new ResizeObserver(size) : null;
    if (observer) observer.observe(banner);
    return () => { window.removeEventListener('resize', size); observer?.disconnect(); };
  }, [status?.enabled]);

  // ---------- Rive layer (TaskMint_PackOpening.riv). If it cannot load, the HTML stage is used ----------
  // ViewModel "PackVM": open, reset (triggers) and card1..card3 -> "CardVM": image, rarity, reveal, reset.
  useEffect(() => {
    if (!status?.enabled) return undefined;
    let cancelled = false;
    let instance = null;
    let resizeObserver = null;
    const state = riv.current;

    state.init = (async () => {
      let lib;
      try {
        lib = await import('@rive-app/canvas');
        lib.RuntimeLoader.setWasmUrl('/collection/rive.wasm');
      } catch (err) {
        console.warn('[Pack] Rive could not be loaded', err);
        return false;
      }
      state.lib = lib;
      const logo = loadLogo(lib);
      const canvas = canvasRef.current;
      if (!canvas || cancelled) return false;
      return new Promise((resolve) => {
        let finished = false;
        const end = (ok) => { if (!finished) { finished = true; resolve(ok); } };
        // Resizing clears the canvas: only do it when the real size changed (iPhone fires resize whenever the address bar moves).
        let fitKey = '';
        const fit = () => {
          if (!canvas.clientWidth || !instance) return;
          const key = `${canvas.clientWidth}x${canvas.clientHeight}@${window.devicePixelRatio}`;
          if (key === fitKey) return;
          fitKey = key;
          instance.resizeDrawingSurfaceToCanvas(drawScale(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio));
        };
        instance = new lib.Rive({
          src: '/collection/TaskMint_PackOpening.riv',
          canvas,
          artboard: 'PackOpening',
          stateMachine: 'PackSM',
          autoplay: true,
          autoBind: true,
          isTouchScrollEnabled: true, // swiping over the pack scrolls the page
          // The card placeholder picture is not inside the .riv: the real card pictures come from the site.
          assetLoader: (asset) => {
            if (asset.isImage && asset.name === 'card_placeholder') return true;
            if (asset.isImage && asset.name === 'tm_logo') {
              logo.then((img) => { if (img) { asset.setRenderImage(img); img.unref?.(); } });
              return true;
            }
            return false;
          },
          layout: new lib.Layout({ fit: lib.Fit.Contain, alignment: lib.Alignment.Center }),
          onLoad() {
            fit();
            state.vm = instance.viewModelInstance;
            logo.then(() => end(Boolean(state.vm)));
          },
          onLoadError() { end(false); },
        });
        resizeObserver = new ResizeObserver(fit);
        resizeObserver.observe(canvas);
        setTimeout(() => end(false), 8000); // slow network: show the HTML version instead of an empty stage
      });
    })().then((ok) => {
      state.ready = ok;
      state.failed = !ok;
      if (!cancelled) setStageMode(ok ? 'has-rive' : 'fallback');
      if (ok && !cancelled) state.stopWarmUp = warmUp(state.lib, canvasRef.current);
      return ok;
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      state.stopWarmUp?.();
      instance?.cleanup?.();
      state.vm = null;
      state.ready = false;
    };
  }, [status?.enabled]);

  // ---------- opening a pack ----------
  const live = (id) => id === run.current && !skipped.current;

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setHintVisible(false);
    setSkipVisible(false);
    setDone(true);
    setBusy(false);
    // Now the numbers may change. The claim button only appears once the last card is revealed.
    const pending = pendingStatusRef.current;
    pendingStatusRef.current = null;
    setStatus((prev) => (prev ? {
      ...prev,
      ...(pending || {}),
      ...(fullAfterRef.current ? { albumFull: true } : {}),
    } : prev));
  }, []);

  const countReveal = useCallback(() => {
    revealed.current += 1;
    if (revealed.current === 3) finish();
  }, [finish]);

  const revealHtml = useCallback(async (index, runId) => {
    const card = cardsRef.current[index];
    if (!card || riv.current.done[index]) return; // a card counts once
    riv.current.done[index] = 1;
    setOpened((prev) => {
      if (prev.has(index) || prev.has(`busy${index}`)) return prev;
      return new Set(prev).add(`busy${index}`);
    });
    if (card.rarity !== 'common') await wait(card.rarity === 'super' ? 1200 : 600);
    if (!live(runId)) return;
    setOpened((prev) => new Set(prev).add(index));
    await wait(card.rarity === 'super' ? 550 : 300);
    if (!live(runId)) return;
    if (card.rarity === 'super') setGold(true);
    countReveal();
  }, [countReveal]);

  const revealRive = useCallback(async (index) => {
    const state = riv.current;
    if (state.done[index]) return;
    state.done[index] = 1;
    const runId = run.current;
    const { rarity } = cardsRef.current[index];
    state.vm.trigger(`card${index + 1}/reveal`).trigger();
    if (rarity === 'super') setTimeout(() => live(runId) && setGold(true), IMPACT_MS.super);
    await wait(REVEAL_MS[rarity]);
    if (!live(runId)) return;
    countReveal();
  }, [countReveal]);

  const showStage = () => {
    if (typeof window === 'undefined' || !window.matchMedia?.('(max-width:900px)').matches) return;
    document.getElementById('stage')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openWithRive = useCallback(async () => {
    const state = riv.current;
    const { vm } = state;
    const runId = run.current;
    state.done = [];
    setStageFx({ charge: false, torn: false, dealt: false });
    const images = await Promise.all(cardsRef.current.map(async (card) => {
      return state.lib.decodeImage(new Uint8Array(await cardPicture(card.id)));
    }));
    cardsRef.current.forEach((card, i) => {
      const prefix = `card${i + 1}`;
      vm.image(`${prefix}/image`).value = images[i];
      vm.enum(`${prefix}/rarity`).value = card.rarity;
      images[i].unref?.();
    });
    setHintVisible(false);
    setSkipVisible(true);
    vm.trigger('open').trigger(); // shake, tear, flash, deal (about 1.9 s)
    await wait(FIRST_CARD_MS);
    for (let i = 0; i < 3; i += 1) {
      if (!live(runId)) return;
      if (!state.done[i]) { await revealRive(i); await wait(350); }
    }
  }, [revealRive]);

  const openWithHtml = useCallback(async () => {
    const runId = run.current;
    riv.current.done = [];
    revealed.current = 0;
    // Preload the 3 pictures before the tear, so nothing pops in late.
    // The charge already started on click; wait for the pictures, but never more than 600 ms.
    await Promise.race([
      Promise.all(cardsRef.current.map((card) => new Promise((resolve) => {
        const img = new Image();
        img.onload = resolve;
        img.onerror = resolve;
        img.src = cardImage(card.id, 720);
      }))),
      wait(600),
    ]);
    setSkipVisible(true);
    setHintVisible(false);
    setStageFx({ charge: true, torn: false, dealt: false });
    await wait(reducedMotion() ? 0 : 700);
    if (!live(runId)) return;
    setStageFx({ charge: false, torn: true, dealt: false });
    await wait(reducedMotion() ? 0 : 650);
    if (!live(runId)) return;
    setStageFx({ charge: false, torn: true, dealt: true });
    await wait(1000);
    for (let i = 0; i < 3; i += 1) {
      if (!live(runId)) return;
      await revealHtml(i, runId);
      await wait(650);
    }
  }, [revealHtml]);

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
      console.error('[Pack] picture failed:', err);
      toast.error(t('collection.pictureFailed'));
    }
    setSavingPicture(false);
  };

  const resetRef = useRef(() => {});

  // Starts the Rive opening at the click. The server still draws and books the cards;
  // its answer and the card pictures arrive while the shake / tear / deal plays and are
  // bound before the first reveal. Never throws and never asks the server twice.
  const openWithRiveEarly = useCallback(async () => {
    const state = riv.current;
    const { vm } = state;
    const started = performance.now();
    run.current += 1;
    const runId = run.current;
    skipped.current = false;
    doneRef.current = false;
    revealed.current = 0;
    cardsRef.current = [];
    state.done = [];
    setCards([]);
    setOpened(new Set());
    setGold(false);
    setPrize(null);
    setStageFx({ charge: false, torn: false, dealt: false });
    setHintVisible(false);
    setSkipVisible(false);

    const failOpen = (err) => {
      if (run.current !== runId) return;
      resetRef.current();
      setError(err?.code === 'no_packs' ? t('collection.noPacks') : t('collection.error'));
      loadStatus();
    };
    const toHtml = async () => {
      state.ready = false;
      state.failed = true;
      setStageMode('fallback');
      await openWithHtml();
    };

    vm.trigger('open').trigger(); // shake, tear, flash, deal (about 1.9 s)
    watchFrames('opening', 3500);

    let data;
    try {
      data = await collectionRequest(currentUser, '/open', { method: 'POST' });
    } catch (err) {
      failOpen(err);
      return;
    }
    if (run.current !== runId) return;
    const answered = performance.now();
    cardsRef.current = data.cards;
    setCards(data.cards);
    fullAfterRef.current = Boolean(data.albumFull);
    // Counters would give the result away: apply them when the opening is over (finish).
    pendingStatusRef.current = {
      packs: data.packs,
      progressCoins: data.progressCoins,
      uniqueOwned: data.uniqueOwned,
    };

    try {
      const images = await Promise.all(data.cards.map(async (card) => (
        state.lib.decodeImage(new Uint8Array(await cardPicture(card.id)))
      )));
      if (run.current !== runId || !state.vm) return;
      data.cards.forEach((card, i) => {
        const prefix = `card${i + 1}`;
        state.vm.image(`${prefix}/image`).value = images[i];
        state.vm.enum(`${prefix}/rarity`).value = card.rarity;
        images[i].unref?.();
      });
      console.info('[pack] answer=%dms pictures=%dms', Math.round(answered - started), Math.round(performance.now() - answered));
      setSkipVisible(true);
      // Counted from the click, not from the answer: after a late answer the first card turns at once.
      await wait(Math.max(0, FIRST_CARD_MS - (performance.now() - started)));
      for (let i = 0; i < 3; i += 1) {
        if (!live(runId)) return;
        if (!state.done[i]) { await revealRive(i); await wait(350); }
      }
    } catch (err) {
      // The cards are booked; if Rive cannot show them, the HTML stage does.
      console.warn('[Pack] Rive failed, using the HTML stage', err);
      if (run.current === runId) await toHtml();
    }
  }, [currentUser, loadStatus, openWithHtml, revealRive, t]);

  const openPack = useCallback(async () => {
    if (busyRef.current || !currentUser) return;
    showStage();
    riv.current.stopWarmUp?.();
    setBusy(true);
    setError('');
    if (START_BEFORE_ANSWER && riv.current.ready && riv.current.vm) {
      await openWithRiveEarly();
      return;
    }
    setStageFx({ charge: true, torn: false, dealt: false }); // react at once, the request runs meanwhile
    let data;
    try {
      data = await collectionRequest(currentUser, '/open', { method: 'POST' });
    } catch (err) {
      setStageFx({ charge: false, torn: false, dealt: false });
      setBusy(false);
      setError(err.code === 'no_packs' ? t('collection.noPacks') : t('collection.error'));
      loadStatus();
      return;
    }
    cardsRef.current = data.cards;
    setCards(data.cards);
    setOpened(new Set());
    setGold(false);
    setPrize(null);
    fullAfterRef.current = Boolean(data.albumFull);
    // Counters would give the result away: apply them when the opening is over (finish).
    pendingStatusRef.current = {
      packs: data.packs,
      progressCoins: data.progressCoins,
      uniqueOwned: data.uniqueOwned,
    };
    revealed.current = 0;
    run.current += 1;
    skipped.current = false;
    doneRef.current = false;

    await riv.current.init; // wait for Rive (or its fallback) before animating
    if (riv.current.ready) {
      try {
        await openWithRive();
        return;
      } catch (err) {
        console.warn('[Pack] Rive failed, using the HTML stage', err);
        riv.current.ready = false;
        riv.current.failed = true;
        setStageMode('fallback');
      }
    }
    await openWithHtml();
  }, [currentUser, loadStatus, openWithHtml, openWithRive, openWithRiveEarly, t]);

  // Claim the album prize. The server checks that all cards are owned.
  const claimPrize = useCallback(async () => {
    if (claiming || !currentUser) return;
    setClaiming(true);
    setError('');
    try {
      const data = await collectionRequest(currentUser, '/claim', { method: 'POST' });
      setPrize(data.prize);
      setStatus((prev) => (prev ? { ...prev, albumFull: true, albumCompleted: true } : prev));
      setMongoUser((prev) => (prev ? { ...prev, walletBalance: data.prize.balance } : prev));
    } catch (err) {
      setError(err.code === 'pack_debt' ? t('collection.claimDebt') : t('collection.claimError'));
      loadStatus();
    } finally {
      setClaiming(false);
    }
  }, [claiming, currentUser, loadStatus, setMongoUser, t]);

  // Skip: jump straight to all three cards revealed.
  const skip = useCallback(() => {
    if (!busyRef.current || skipped.current || !cardsRef.current.length) return;
    skipped.current = true;
    setSkipVisible(false);
    const state = riv.current;
    if (state.ready && state.vm && stageMode === 'has-rive') {
      state.vm.trigger('skip').trigger();
      [1, 2, 3].forEach((i) => state.vm.trigger(`card${i}/skip`).trigger());
      state.done = [1, 1, 1];
    } else {
      setStageFx({ charge: false, torn: true, dealt: true });
      setOpened(new Set([0, 1, 2]));
    }
    if (cardsRef.current.some((card) => card.rarity === 'super')) setGold(true);
    revealed.current = 3;
    finish();
  }, [finish, stageMode]);

  const resetStage = useCallback(() => {
    const state = riv.current;
    if (state.ready && state.vm) {
      state.vm.trigger('reset').trigger();
      [1, 2, 3].forEach((i) => state.vm.trigger(`card${i}/reset`).trigger());
      state.done = [];
    }
    run.current += 1;
    skipped.current = false;
    doneRef.current = false;
    setBusy(false);
    setSkipVisible(false);
    setStageFx({ charge: false, torn: false, dealt: false });
    setCards([]);
    setOpened(new Set());
    setDone(false);
    setGold(false);
    setPrize(null);
    setHintVisible(true);
  }, []);
  resetRef.current = resetStage;

  const openAnother = () => {
    resetStage();
    requestAnimationFrame(() => requestAnimationFrame(openPack));
  };

  const packs = status?.packs ?? 0;
  const progress = status ? (status.progressCoins / status.coinsPerPack) * 100 : 0;
  const stageClass = ['stage', stageMode, stageFx.charge && 'charge', stageFx.torn && 'torn', stageFx.dealt && 'dealt']
    .filter(Boolean).join(' ');
  const prizeText = useMemo(() => (status ? money(status.prizeCoins) : ''), [status, money]);

  if (status && status.enabled === false) return <Navigate to="/dashboard/earn" replace />;

  return (
    <DashboardLayout fullWidth>
      <div className="tm-col tm-col-page">
        <div className="banner">
          <div className="wrap">
            <div className="title-row">
              <div>
                <h1>{t('collection.packTitle')}</h1>
                <p className="sub">{t('collection.packSub')}</p>
              </div>
              {status?.enabled && (
                <Link className="reward" to="/dashboard/album" aria-label={t('collection.rewardAria', { amount: prizeText })}>
                  <span className="reward-ic">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
                  </span>
                  <span className="reward-tx"><b>{t('collection.rewardTitle', { amount: prizeText })}</b><span>{t('collection.rewardSub')}</span></span>
                  <span className="reward-pr">{status.uniqueOwned} / {status.totalCards}</span>
                </Link>
              )}
            </div>
            {loadError && !status && <p className="message">{t('collection.unavailable')}</p>}
          </div>
        </div>

        {status?.enabled && (
          <div className="wrap content">
            <div className="tm-wrap">
              <div className="pk">
                <div className={stageClass} id="stage" aria-live="polite" aria-busy={stageMode === ''}>
                  <div className="glow" style={gold ? { background: 'radial-gradient(circle,rgba(242,193,78,.32),transparent 65%)' } : undefined} />
                  <canvas className="rive" ref={canvasRef} width="1080" height="1350" />
                  <button type="button" className="skip" hidden={!skipVisible} onClick={skip} aria-label={t('collection.skipAria')}>
                    {t('collection.skip')}
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M5 5l7 7-7 7M13 5l7 7-7 7" /></svg>
                  </button>
                  <div className="html-stage">
                    <div className="pack-wrap">
                      <div className="pack">
                        <div className="half body"><div className="pack-logo" /><div className="sub">{t('collection.threeCards')}</div></div>
                        <div className="half top" /><div className="seam" /><div className="shine" />
                      </div>
                    </div>
                    <div className="row">
                      {/* Only without Rive: hidden pictures would be downloaded for nothing. */}
                      {stageMode === 'fallback' && cards.map((card, i) => {
                        const world = WORLD_BY_ID[CARD_BY_ID[card.id].world];
                        return (
                          <div
                            key={`${card.id}-${i}`}
                            className={`slot ${card.rarity}${opened.has(i) ? ' open' : ''}${opened.has(`busy${i}`) && !opened.has(i) && card.rarity !== 'common' ? ` hint-${card.rarity}` : ''}`}
                          >
                            <div className="fx" />
                            <div className="flip">
                              <div className="face back" />
                              <div className="face front"><img src={cardImage(card.id, 720)} alt={`${world.name} ${rarityName(card.rarity)}`} /></div>
                            </div>
                            <span className={`tag ${card.rarity}`}>{rarityName(card.rarity)}</span>
                            {card.isNew && <span className="new">{t('collection.new')}</span>}
                          </div>
                        );
                      })}
                    </div>
                    <div className="flash" />
                    <div className="hint" style={{ opacity: hintVisible ? 1 : 0 }}>{t('collection.pressOpen')}</div>
                  </div>
                </div>

                <aside className={`side${done ? ' done' : ''}`}>
                  <div className="panel buy">
                    <h3>{t('collection.packName')}</h3>
                    <p>{t('collection.packDesc')}</p>
                    {/* With a full album no more packs come, so the pack count and progress are hidden. */}
                    {!status.albumFull && (
                      <>
                        <div className="pack-count">
                          <strong className={packs < 0 ? 'negative' : ''}>{packs}</strong>
                          <span>{t('collection.yourPacks')}</span>
                        </div>
                        {packs < 0 && <p className="note">{t('collection.debt')}</p>}
                        <div className="pack-bar" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
                        {/* Rounded up to a whole cent: 2 missing coins must not read as $0.00. */}
                        <p className="earn">{t('collection.progress', { amount: money(Math.ceil((status.coinsPerPack - status.progressCoins) / 10) * 10) })}</p>
                        <p className="note">{t('collection.rule', { amount: money(status.coinsPerPack) })}</p>
                      </>
                    )}
                    {status.albumFull ? (
                      // All cards owned: the open button becomes the claim button (and stays, disabled, once claimed).
                      <>
                        {!status.albumCompleted && <p className="note">{t('collection.albumFullHint')}</p>}
                        <button
                          type="button"
                          className="tm-btn gold"
                          onClick={claimPrize}
                          disabled={claiming || status.albumCompleted}
                        >
                          {status.albumCompleted
                            ? t('collection.claimedButton')
                            : claiming ? t('collection.claiming') : t('collection.claimPrize', { amount: prizeText })}
                        </button>
                        <div className="after" style={{ display: 'flex' }}>
                          <Link className="tm-btn ghost" to="/dashboard/album">{t('collection.goToAlbum')}</Link>
                        </div>
                      </>
                    ) : (
                      <>
                        <button type="button" className="tm-btn gold" onClick={openPack} disabled={busy || packs < 1} style={done ? { display: 'none' } : undefined}>
                          {busy ? t('collection.opening') : t('collection.openPack')}
                        </button>
                        <div className="after">
                          <button type="button" className="tm-btn gold" onClick={openAnother} disabled={packs < 1}>{t('collection.openAnother')}</button>
                          <Link className="tm-btn ghost" to="/dashboard/album">{t('collection.goToAlbum')}</Link>
                        </div>
                      </>
                    )}
                    {error && <p className="message">{error}</p>}
                  </div>

                  {prize && (
                    <div className="panel">
                      <p className="prize-note">
                        <b>{t('collection.albumDone', { amount: money(prize.amount) })}</b>
                        <br />
                        {prize.status === 'hold' ? t('collection.onHold', { days: prize.holdDays }) : t('collection.albumPaid')}
                      </p>
                    </div>
                  )}

                  <div className="panel got">
                    <h3>{t('collection.youGot')}</h3>
                    <ul>
                      {done && cards.map((card, i) => (
                        <li key={`${card.id}-${i}`}>
                          <img src={pictureUrls.get(card.id) || cardImage(card.id, 720)} alt="" />
                          <div>
                            <span className={`r-chip r-${card.rarity}`}>{rarityName(card.rarity)}</span>
                            <div className="w">{WORLD_BY_ID[CARD_BY_ID[card.id].world].name}</div>
                          </div>
                                          {card.isNew ? <span className="n">{t('collection.new').toUpperCase()}</span> : <span className="n" />}
                          <button
                            type="button"
                            className={`set${isPicture(card.id) ? ' on' : ''}`}
                            disabled={savingPicture}
                            title={isPicture(card.id) ? t('collection.removePicture') : t('collection.useAsPicture')}
                            aria-label={isPicture(card.id) ? t('collection.removePicture') : t('collection.useAsPicture')}
                            aria-pressed={isPicture(card.id)}
                            onClick={() => savePicture(isPicture(card.id) ? '' : cardImage(card.id, 440))}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <details className="panel odds" open={typeof window !== 'undefined' && !window.matchMedia('(max-width:900px)').matches && !done}>
                    <summary>{t('collection.odds')} <span className="chev">▾</span></summary>
                    <div>
                      {RARITIES.map((rarity) => (
                        <div className="odd" key={rarity}>
                          <span className={`r-chip r-${rarity}`}>{rarityName(rarity)}</span>
                          <b>{status.odds[rarity]}%</b>
                          <span className="bar"><i style={{ width: `${status.odds[rarity]}%`, background: RARITY_COLOR[rarity] }} /></span>
                        </div>
                      ))}
                    </div>
                  </details>
                </aside>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
