// One header for every offerwall popup: provider logo left, TaskMint logo in the
// exact middle, action buttons right. Equal side columns keep the middle logo
// centred however many buttons a wall has.

// Box every provider logo is fitted into.
export const PROVIDER_LOGO_BOX = 'w-[105px] sm:w-[166px] max-w-full h-[30px] sm:h-[43px] flex items-center justify-start';

export const ProviderLogoImage = ({ src, alt, onError }) => (
  <img
    src={src}
    alt={alt}
    style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'left center', display: 'block' }}
    className="select-none"
    onError={onError}
  />
);

export const OfferwallHeader = ({ providerLogo, actions, background }) => (
  <div
    style={{ background }}
    className="w-full h-[54px] sm:h-[72px] md:h-[86px] px-2.5 sm:px-6 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 box-border shrink-0 rounded-[14px] sm:rounded-[16px]"
  >
    <div className="min-w-0 flex items-center justify-start">{providerLogo}</div>

    <img
      src="/coins/logo final.svg"
      alt="TaskMint Logo"
      className="h-[22px] sm:h-8 max-w-[110px] sm:max-w-[150px] object-contain select-none pointer-events-none"
      onError={(e) => {
        e.currentTarget.src = '/coins/logo copy.png';
      }}
    />

    <div className="min-w-0 flex items-center justify-end gap-2">{actions}</div>
  </div>
);

export default OfferwallHeader;
