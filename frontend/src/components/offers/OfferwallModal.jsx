import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiExternalLink, FiX } from 'react-icons/fi';
import { useTheme } from '../../contexts/ThemeContext';
import { buildProviderUrl, getProviderLogo } from './OfferCards';
import { GoodpicksOfferwallModal } from './GoodpicksModal';
import { OfferwallHeader, ProviderLogoImage, PROVIDER_LOGO_BOX } from './OfferwallHeader.jsx';

export const OfferwallModal = ({ provider, userId, token, onClose }) => {
  const { isDarkMode } = useTheme();
  useEffect(() => {
    if (provider) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [provider]);

  if (!provider) return null;

  // Goodpicks is our in-house custom offerwall matching Figma specs
  if (provider.id === 'goodpicks') {
    return <GoodpicksOfferwallModal onClose={onClose} token={token} />;
  }

  const url = buildProviderUrl(provider, userId);
  // The header stays light in dark mode, so these walls keep their dark-text logo here.
  const darkLogo = isDarkMode && !['theoremreach', 'cpx'].includes(provider.id) ? getProviderLogo(provider.id, true) : null;
  const fallbackLogo = getProviderLogo(provider.id, false);
  const logoUrl = darkLogo || provider.imageUrl || fallbackLogo;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-1 sm:p-4 md:p-6 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 15 }}
          transition={{ type: 'spring', damping: 26, stiffness: 260 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[1000px] h-[95vh] sm:h-[92vh] max-h-[900px] rounded-[18px] sm:rounded-[24px] bg-white shadow-[0px_25px_60px_0px_rgba(0,0,0,0.28)] border border-[rgba(223,225,209,0.7)] flex flex-col gap-1 sm:gap-2 p-1.5 sm:p-2.5 overflow-hidden box-border relative"
        >
          {/* ── Top Header Bar ── */}
          <OfferwallHeader
            background="rgba(248, 245, 239, 1)"
            providerLogo={
              <div className={PROVIDER_LOGO_BOX}>
                {logoUrl ? (
                  <ProviderLogoImage
                    src={logoUrl}
                    alt={provider.label || 'Provider'}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <span
                    style={{
                      fontFamily: '"Bricolage Grotesque", sans-serif',
                      fontWeight: 700,
                      color: '#000000',
                    }}
                    className="text-[14px] sm:text-[18px] whitespace-nowrap overflow-hidden text-ellipsis"
                  >
                    {provider.label || 'Offerwall'}
                  </span>
                )}
              </div>
            }
            actions={
              <>
              {provider.id === 'lootably' && url && (
                <button
                  type="button"
                  onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: '#FFFFFF',
                    color: '#000000',
                    border: '1px solid rgba(0,0,0,0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                  className="hover:opacity-85 active:scale-95"
                  title="Open Lootably in new tab"
                  aria-label="Open Lootably in new tab"
                >
                  <FiExternalLink size={12} />
                </button>
              )}
              <button
                onClick={onClose}
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '50%',
                  background: '#000000',
                  color: '#FFFFFF',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
                className="hover:opacity-85 active:scale-95"
                title="Close"
                aria-label="Close offerwall"
              >
                <FiX size={12} />
              </button>
              </>
            }
          />

          {/* ── Body: Offerwall Iframe Area ── */}
          <div
            style={{
              flex: 1,
              width: '100%',
              height: '100%',
              minHeight: 0,
              background: '#FFFFFF',
              position: 'relative',
              overflow: 'hidden',
              borderRadius: '16px',
              border: '1px solid rgba(223, 225, 209, 0.4)',
            }}
          >
            {url ? (
              <iframe
                src={url}
                title={`${provider.label || 'Provider'} Offerwall`}
                className="w-full h-full border-none block"
                style={{ width: '100%', height: '100%' }}
                {...(provider.id === 'lootably'
                  // Lootably's official embed has no sandbox and uses allow="clipboard-write";
                  // the sandbox broke its "load more offers" request ("Internal error").
                  ? { allow: 'clipboard-write' }
                  : { sandbox: 'allow-scripts allow-same-origin allow-popups allow-forms allow-popups-to-escape-sandbox' })}
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center gap-3">
                <div className="w-12 h-12 rounded-full bg-amber-50 flex items-center justify-center text-amber-500 font-bold text-lg">
                  !
                </div>
                <h4
                  style={{
                    fontFamily: '"Bricolage Grotesque", sans-serif',
                    fontWeight: 700,
                    fontSize: '18px',
                    color: '#000000',
                    margin: 0,
                  }}
                >
                  Offerwall Not Configured
                </h4>
                <p
                  style={{
                    fontFamily: '"Poppins", sans-serif',
                    fontSize: '13px',
                    color: 'rgba(14, 15, 12, 0.7)',
                    maxWidth: '360px',
                    margin: 0,
                  }}
                >
                  This offerwall is currently being set up. Please try another provider or check back soon!
                </p>
              </div>
            )}
          </div>

          {provider.id === 'lootably' && url && (
            <div className="w-full shrink-0 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <span>Having trouble?</span>
              <button
                type="button"
                onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                className="font-semibold text-indigo-600 hover:text-indigo-500 underline underline-offset-2"
              >
                Open Lootably in a new tab
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default OfferwallModal;
