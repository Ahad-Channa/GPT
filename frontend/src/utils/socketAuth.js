// Socket events that need a logged-in user carry the Firebase ID token; the server
// takes the user from it and ignores any id the browser sends.
export async function emitAuthed(socket, event, user, data = {}) {
  if (!socket || !user) return false;
  try {
    const token = await user.getIdToken();
    socket.emit(event, { ...data, token, twoFactorToken: localStorage.getItem('twoFactorToken') || undefined });
    return true;
  } catch (error) {
    console.warn(`[socket] ${event} not sent:`, error);
    return false;
  }
}

// Fired after 2FA was passed: sockets that were refused before identify again.
export const IDENTIFY_EVENT = 'taskmint:identify';
