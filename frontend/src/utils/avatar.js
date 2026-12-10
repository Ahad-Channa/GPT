// The only profile pictures are the user's own cards. Anything else (the removed
// avatar shop, Google photos) shows the first letter instead.
export const cardPicture = (url) => (
  typeof url === 'string' && url.startsWith('/collection/img/') ? url : ''
);
