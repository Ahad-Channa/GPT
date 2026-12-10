import { useState } from 'react';
import { getProviderLogo } from './offers/OfferCards.jsx';

const OFFER_TYPES = ['offer_reward', 'custom_offer_reward', 'direct_offer_reward'];
const COIN = '/coins/profilecoin1.png';

const isImage = (value) => typeof value === 'string' && /^(https?:\/\/|\/|data:image\/)/i.test(value);

/**
 * Small picture in front of an offer's name in the history lists.
 * `item` is an offer or a transaction; `images` is the { offerId: image } map of the API.
 * Order: the offer's own picture, the offerwall's logo, the first letter.
 * Rows that are not offers (withdrawal, bonus, ...) show the coin.
 */
export default function OfferThumb({ item, title, images, className = 'w-7 h-7 md:w-11 md:h-11' }) {
  const [failed, setFailed] = useState('');

  const isOffer = !item?.transactionType || OFFER_TYPES.includes(item.transactionType);
  const own = [item?.coverImage, item?.icon, images?.[item?.sourceId]].find(isImage);
  // Goodpicks rewards are stored under the internal provider id "direct".
  const storedId = item?.metadata?.providerId || item?.providerId;
  const providerId = storedId === 'direct' || item?.transactionType === 'direct_offer_reward' ? 'goodpicks' : storedId;
  const logo = !own && providerId ? getProviderLogo(providerId, false) : null;
  const src = own || logo || (isOffer ? null : COIN);
  const letter = String(title || item?.metadata?.offerTitle || item?.description || '?').trim().charAt(0).toUpperCase();

  return (
    <span
      aria-hidden="true"
      className={`${className} shrink-0 overflow-hidden rounded-[8px] md:rounded-[12px] bg-white ring-1 ring-black/5 flex items-center justify-center text-[#24324D] font-semibold text-[11px] md:text-[15px]`}
    >
      {src && failed !== src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(src)}
          className={own ? 'w-full h-full object-cover' : 'w-[78%] h-[78%] object-contain'}
        />
      ) : letter}
    </span>
  );
}
