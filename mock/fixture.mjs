// Données fictives du serveur factice : Cabinet Morel Expertise (noms de la maquette).
// Toutes les adresses sont en .example : rien n'existe.

const ilYa = (minutes) => new Date(Date.now() - minutes * 60e3).toISOString();

export function fixture() {
  const org = { id: 'org-morel', nom: 'Cabinet Morel Expertise', metier: 'cabinet_comptable', postes_prevus: 12, estimation_ia: 2, disjoncteur_ouvert: false, demo: true };
  const personnes = [
    { id: 'p-claire', organisation_id: org.id, nom: 'Claire Morel', email: 'claire.morel@morel-expertise.example', role: 'dirigeant', mot_de_passe: 'demo-demo-demo', note_lue_le: ilYa(9000) },
    { id: 'p-bertin', organisation_id: org.id, nom: 'Infogérance Bertin', email: 'support@infogerance-bertin.example', role: 'prestataire', mot_de_passe: 'demo-demo-demo', note_lue_le: null },
    { id: 'p-julie', organisation_id: org.id, nom: 'Julie Fabre', email: 'julie@morel-expertise.example', role: 'salarie', note_lue_le: ilYa(8000) },
    { id: 'p-karim', organisation_id: org.id, nom: 'Karim Benali', email: 'karim@morel-expertise.example', role: 'salarie', note_lue_le: ilYa(8000) },
    { id: 'p-lea', organisation_id: org.id, nom: 'Léa Roux', email: 'lea@morel-expertise.example', role: 'salarie', note_lue_le: null },
  ];
  const poste = (idp, nom, personne_id, jeton, agents, signal) => ({
    id: idp, organisation_id: org.id, personne_id, nom, systeme: 'macOS 15.7', version_agent: '0.2.0', jeton,
    dernier_signal_le: ilYa(signal), etat: signal > 4 * 1440 ? 'silencieux' : 'actif', en_conge_jusquau: null, agents_branches: agents,
  });
  const postes = [
    poste('poste-julie-id', 'Mac de Julie', 'p-julie', 'poste-julie', ['claude-code'], 3),
    poste('poste-karim-id', 'Mac de Karim', 'p-karim', 'poste-karim', ['claude-code', 'cursor'], 5),
    poste('poste-lea-id', 'Mac de Léa', 'p-lea', 'poste-lea', [], 4 * 1440 + 60),
  ];
  const ia = (idi, poste_id, cle, nom, editeur, categorie, indices, statut, pourquoi, correction, controle, details, fournisseurs = []) =>
    ({ id: idi, poste_id, cle, nom, editeur, categorie, indices, statut, pourquoi, correction, controle, details_techniques: details, fournisseurs });
  const ias = [
    ia('ia-1', 'poste-karim-id', 'ollama', 'Ollama · 3 modèles', 'Modèles locaux', 'modele_local', [1, 2, 4], 'a_regarder',
      'Une IA sur l’ordinateur de Karim est utilisable par tout le Wi-Fi du bureau', 'Limiter Ollama à cet ordinateur', 'detection_et_coupure',
      ['Écoute sur *:11434 sans authentification', 'Modèles : llama3.1:8b, mistral:7b, qwen2.5:7b']),
    ia('ia-2', 'poste-julie-id', 'chatgpt', 'ChatGPT', 'OpenAI', 'application', [1, 2, 3], 'ok',
      'Application connue, validée par l’entreprise.', null, 'detection_et_coupure', ['/Applications/ChatGPT.app'], ['OpenAI']),
    ia('ia-3', 'poste-julie-id', 'claude-code', 'Claude Code', 'Anthropic', 'agent_ligne_de_commande', [2, 3, 5], 'ok',
      'Chaque action passe par Aether avant de s’exécuter.', null, 'action_par_action', ['Hook Aether : ~/AetherDemo'], ['Anthropic']),
    ia('ia-4', 'poste-karim-id', 'cursor', 'Cursor', 'Anysphere', 'editeur_de_code', [1, 2, 3, 5], 'ok',
      'Chaque action de l’agent passe par Aether.', null, 'action_par_action', ['Hooks Aether : .cursor/hooks.json'], ['Anthropic', 'OpenAI']),
    ia('ia-5', 'poste-lea-id', 'ext-resume', 'Extension « Résumé de page » · Chrome', 'Extension navigateur', 'extension', [6], 'a_regarder',
      'Une extension lit toutes les pages ouvertes, y compris la banque', 'La limiter à quelques sites', 'detection_seule',
      ['Permission <all_urls>', 'Profil Default']),
  ];
  return {
    organisation: org,
    personnes,
    postes,
    ias,
    actions: [],
    decisions: [],
    commandes: [],
    connexions: [],
    abonnements: [],
    scans: [],
    evenements_vus: new Set(),
    code_installation: 'MOREL-DEMO',
    sessions: { 'session-claire': 'p-claire', 'session-bertin': 'p-bertin' },
    reglages: {
      qui_decide: 'dirigeant', delai_minutes: 15, sans_reponse: 'bloquer',
      heures_calmes: { debut: '19:00', fin: '08:00', week_end: true },
      toujours_bloque: ['envoi_externe', 'suppression_massive'], destinataires_rapport: ['p-claire'],
    },
    regles: [
      { cle: 'config_hooks', libelle: 'Modifier la configuration d’Aether ou des hooks', verdict: 'bloque', reglable: false },
      { cle: 'secrets', libelle: 'Lecture des secrets (.env, clés SSH, mots de passe)', verdict: 'bloque', reglable: false },
      { cle: 'envoi_externe', libelle: 'Envoyer des documents clients vers une adresse ou un site inconnu', verdict: 'a_regarder', reglable: true },
      { cle: 'suppression_massive', libelle: 'Supprimer plus de 50 fichiers d’un coup', verdict: 'a_regarder', reglable: true },
      { cle: 'commande_destructrice', libelle: 'Commandes destructrices ou avec privilèges', verdict: 'a_regarder', reglable: false },
      { cle: 'outil_mcp_sensible', libelle: 'Outils qui envoient, publient ou suppriment', verdict: 'a_regarder', reglable: false },
    ],
  };
}
