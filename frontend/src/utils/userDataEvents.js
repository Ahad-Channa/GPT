// Fired when the server has pushed something new for the signed-in user (a notification,
// a new balance, or the connection came back). Pages showing spins or packs reload on it.
const EVENT = 'taskmint:user-data-changed';

export const emitUserDataChanged = () => window.dispatchEvent(new Event(EVENT));

export const onUserDataChanged = (handler) => {
  let timer = 0;
  const run = () => {
    clearTimeout(timer);
    timer = setTimeout(handler, 700);
  };
  window.addEventListener(EVENT, run);
  return () => {
    clearTimeout(timer);
    window.removeEventListener(EVENT, run);
  };
};
