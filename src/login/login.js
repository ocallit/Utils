import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, browserLocalPersistence, setPersistence, signInWithPopup, signOut, onIdTokenChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

const widget = document.querySelector('[data-login-widget]');
if (widget) {
    const signInButton = widget.querySelector('[data-login-signin]');
    const signOutButton = widget.querySelector('[data-login-signout]');
    const userLabel = widget.querySelector('[data-login-user]');
    const status = widget.querySelector('[data-login-status]');
    let auth, busy = false, revision = 0;
    function notify(user, verified) {
        document.dispatchEvent(new CustomEvent('quepex:auth', { detail: { user, verified } }));
    }
    function message(error) {
        const messages = {
            'auth/popup-blocked': 'Your browser blocked the sign-in window. Please allow popups and try again.',
            'auth/popup-closed-by-user': 'The sign-in window was closed before sign-in finished.',
            'auth/cancelled-popup-request': 'Sign-in was cancelled. Please try again.',
            'auth/network-request-failed': 'Could not connect to Google. Check your connection and try again.',
            'auth/unauthorized-domain': 'This site is not authorized for Google sign-in. Please contact the administrator.',
            'auth/operation-not-allowed': 'Google sign-in is not enabled. Please contact the administrator.'
        };
        return messages[error?.code] || error?.message || 'Sign-in could not be completed. Please try again.';
    }
    async function verify(user, current) {
        try {
            const token = await user.getIdToken();
            const response = await fetch(new URL('verify.php', import.meta.url), { method:'POST', headers:{ Authorization:'Bearer ' + token }, cache:'no-store' });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.ok) throw new Error(data.message || 'The server could not verify your sign-in.');
            if (current !== revision) return;
            status.textContent = '';
            notify(data.user, true);
        } catch (error) {
            if (current !== revision) return;
            status.textContent = message(error);
            notify(null, false);
        }
    }
    async function start() {
        try {
            const response = await fetch(new URL('config.php', import.meta.url), {cache:'no-store'});
            const config = await response.json();
            if (!response.ok) throw new Error(config.error || 'Sign-in is not configured.');
            auth = getAuth(initializeApp(config, 'quepex-login'));
            await setPersistence(auth, browserLocalPersistence);
            onIdTokenChanged(auth, user => {
                const current = ++revision;
                signInButton.hidden = !!user;
                signOutButton.hidden = !user;
                userLabel.hidden = !user;
                userLabel.textContent = user ? (user.displayName || 'Signed in') : '';
                signInButton.disabled = false;
                if (!user) { status.textContent = ''; notify(null, false); return; }
                status.textContent = 'Verifying sign-in…';
                verify(user, current);
            }, error => { status.textContent = message(error); });
            signInButton.addEventListener('click', async () => {
                if (busy) return;
                busy = true; signInButton.disabled = true; status.textContent = '';
                try { await signInWithPopup(auth, new GoogleAuthProvider()); }
                catch (error) { status.textContent = message(error); }
                finally { busy = false; signInButton.disabled = false; }
            });
            signOutButton.addEventListener('click', async () => {
                if (busy) return;
                busy = true; signOutButton.disabled = true;
                try { await signOut(auth); }
                catch (error) { status.textContent = message(error); }
                finally { busy = false; signOutButton.disabled = false; }
            });
        } catch (error) { status.textContent = message(error); }
    }
    start();
}
