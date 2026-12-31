// Powiadomienia: włączenie na tym telefonie. Wysyła je funkcja Supabase „push” codziennie o 9:00.
// Korzysta z funkcji z app.js, wywoływanych dopiero po ich załadowaniu.
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushOn = () => pushSupported() && Notification.permission === 'granted' && load('wsz.push', false);

function renderPushButton() {
  const button = document.querySelector('#push');
  button.hidden = Boolean(currentModule()) || !key || !session || !pushSupported();
  button.textContent = pushOn() ? '🔔 Wyślij powiadomienie testowe' : '🔔 Włącz powiadomienia (9:00)';
}

async function enablePush() {
  const button = document.querySelector('#push'), note = document.querySelector('#push-note');
  const say = text => { note.textContent = text; };
  button.disabled = true;
  try {
    if (await Notification.requestPermission() !== 'granted') return say('Telefon nie zezwolił na powiadomienia. Włącz je w ustawieniach aplikacji lub przeglądarki.');
    say('Łączę…');
    if (session.expires < Date.now() + 60000) await auth('refresh_token', { refresh_token: session.refresh });
    const call = body => api('/functions/v1/push', { method: 'POST', body: JSON.stringify(body) }, session.access);
    const { publicKey } = await call({ action: 'key' });
    const worker = await navigator.serviceWorker.ready;
    const applicationServerKey = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const subscription = await worker.pushManager.getSubscription() ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    await call({ action: 'subscribe', subscription: subscription.toJSON() });
    save('wsz.push', true);
    say('Włączone. Powiadomienie testowe powinno zaraz przyjść.');
  } catch (e) {
    say(e.http === 404 ? 'Funkcja „push” nie jest jeszcze wdrożona w Supabase.' : `Nie udało się włączyć: ${e.message}`);
  } finally {
    button.disabled = false;
    renderPushButton();
  }
}
document.querySelector('#push').onclick = enablePush;
