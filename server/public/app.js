// Outils partagés par la console et la page téléphone.
(function () {
  const params = new URLSearchParams(location.search);
  if (params.get('k')) {
    localStorage.setItem('aether-token', params.get('k'));
    params.delete('k');
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : ''));
  }
  const token = localStorage.getItem('aether-token') || '';

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: { 'content-type': 'application/json', 'x-aether-token': token, ...(options.headers || {}) },
    });
    if (res.status === 401) throw Object.assign(new Error('Jeton manquant : ouvrez le lien affiché par le serveur.'), { auth: true });
    return res.json();
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function time(iso) {
    return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  const STATUS = {
    allowed: ['Autorisée', 'chip-ok'],
    denied: ['Bloquée', 'chip-denied'],
    timeout: ['Bloquée (délai)', 'chip-denied'],
    pending: ['En attente', 'chip-pending'],
  };

  window.Aether = { api, esc, time, STATUS, hasToken: !!token };
})();
