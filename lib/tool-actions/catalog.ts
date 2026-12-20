/**
 * Répertoire des actions des outils et niveau d'autorisation de chacune.
 *
 *  1 — aucune autorisation (lecture, sans effet de bord)
 *  2 — autorisation obligatoire, avec « toujours oui » possible UNIQUEMENT pour la mission en cours
 *  3 — autorisation stricte, redemandée à chaque appel (envoi vers l'extérieur, suppression définitive,
 *      réglages de sécurité, modification en masse)
 *
 * Les slugs sont ceux de Composio. Une action d'un outil configuré ici mais absente de la liste est
 * traitée comme de niveau 3 : dans le doute, on demande. Les outils non configurés gardent l'ancienne
 * règle (lecture libre, le reste sur autorisation).
 */
export type ApprovalLevel = 1 | 2 | 3

type Entry = readonly [ApprovalLevel, string]

export type ToolkitActions = {
  /** Slug du toolkit dans le catalogue (préfixe des actions, en minuscules). */
  toolkit: string
  name: string
  actions: Record<string, Entry>
  /**
   * Familles d'actions classées par préfixe (la première qui correspond l'emporte), pour les outils dont la liste
   * est très longue ou change souvent (ex. les données partenaires de Firecrawl). Une action listée dans `actions`
   * prime toujours. Une action qui ne correspond à rien reste de niveau 3.
   */
  prefixes?: readonly { prefix: string; level: ApprovalLevel; label: string }[]
}

const GMAIL: ToolkitActions = {
  toolkit: "gmail",
  name: "Gmail",
  actions: {
    // --- Niveau 1 : lecture
    GMAIL_FETCH_EMAILS: [1, "Lire / rechercher des e-mails"],
    GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID: [1, "Lire un e-mail"],
    GMAIL_FETCH_MESSAGE_BY_THREAD_ID: [1, "Lire une conversation"],
    GMAIL_GET_ATTACHMENT: [1, "Récupérer une pièce jointe"],
    GMAIL_GET_AUTO_FORWARDING: [1, "Voir la redirection automatique"],
    GMAIL_GET_CONTACTS: [1, "Lister les contacts"],
    GMAIL_GET_DRAFT: [1, "Lire un brouillon"],
    GMAIL_GET_FILTER: [1, "Voir un filtre"],
    GMAIL_GET_LABEL: [1, "Voir un libellé"],
    GMAIL_GET_LANGUAGE_SETTINGS: [1, "Voir la langue"],
    GMAIL_GET_PEOPLE: [1, "Voir une personne"],
    GMAIL_GET_PROFILE: [1, "Voir le profil Gmail"],
    GMAIL_GET_VACATION_SETTINGS: [1, "Voir le répondeur d'absence"],
    GMAIL_LIST_CSE_IDENTITIES: [1, "Lister les identités de chiffrement"],
    GMAIL_LIST_CSE_KEYPAIRS: [1, "Lister les clés de chiffrement"],
    GMAIL_LIST_DRAFTS: [1, "Lister les brouillons"],
    GMAIL_LIST_FILTERS: [1, "Lister les filtres"],
    GMAIL_LIST_FORWARDING_ADDRESSES: [1, "Lister les adresses de redirection"],
    GMAIL_LIST_HISTORY: [1, "Lister l'historique des changements"],
    GMAIL_LIST_LABELS: [1, "Lister les libellés"],
    GMAIL_LIST_MESSAGES: [1, "Lister les e-mails"],
    GMAIL_LIST_SEND_AS: [1, "Lister les alias d'envoi"],
    GMAIL_LIST_SMIME_INFO: [1, "Lister les certificats S/MIME"],
    GMAIL_LIST_THREADS: [1, "Lister les conversations"],
    GMAIL_SEARCH_PEOPLE: [1, "Chercher un contact"],
    GMAIL_SETTINGS_GET_IMAP: [1, "Voir les réglages IMAP"],
    GMAIL_SETTINGS_GET_POP: [1, "Voir les réglages POP"],
    GMAIL_SETTINGS_SEND_AS_GET: [1, "Voir un alias d'envoi"],
    GMAIL_WHO_AM_I: [1, "Identité du compte connecté"],

    // --- Niveau 2 : modifie la boîte, réversible, rien n'est envoyé à l'extérieur
    GMAIL_ADD_LABEL_TO_EMAIL: [2, "Ajouter / retirer un libellé sur un e-mail"],
    GMAIL_BATCH_MODIFY_MESSAGES: [2, "Modifier les libellés de plusieurs e-mails"],
    GMAIL_CREATE_EMAIL_DRAFT: [2, "Créer un brouillon"],
    GMAIL_CREATE_LABEL: [2, "Créer un libellé"],
    GMAIL_MODIFY_THREAD_LABELS: [2, "Modifier les libellés d'une conversation"],
    GMAIL_MOVE_THREAD_TO_TRASH: [2, "Mettre une conversation à la corbeille"],
    GMAIL_MOVE_TO_TRASH: [2, "Mettre un e-mail à la corbeille"],
    GMAIL_PATCH_LABEL: [2, "Modifier un libellé"],
    GMAIL_UNTRASH_MESSAGE: [2, "Restaurer un e-mail de la corbeille"],
    GMAIL_UNTRASH_THREAD: [2, "Restaurer une conversation de la corbeille"],
    GMAIL_UPDATE_CONTACT: [2, "Modifier un contact"],
    GMAIL_UPDATE_DRAFT: [2, "Modifier un brouillon"],
    GMAIL_UPDATE_LABEL: [2, "Modifier un libellé"],
    GMAIL_UPDATE_LANGUAGE_SETTINGS: [2, "Changer la langue de Gmail"],

    // --- Niveau 3 : envoi, suppression définitive, sécurité
    GMAIL_BATCH_DELETE_MESSAGES: [3, "Supprimer définitivement plusieurs e-mails"],
    GMAIL_CREATE_FILTER: [3, "Créer un filtre"],
    GMAIL_DELETE_DRAFT: [3, "Supprimer définitivement un brouillon"],
    GMAIL_DELETE_FILTER: [3, "Supprimer un filtre"],
    GMAIL_DELETE_LABEL: [3, "Supprimer un libellé"],
    GMAIL_DELETE_MESSAGE: [3, "Supprimer définitivement un e-mail"],
    GMAIL_DELETE_THREAD: [3, "Supprimer définitivement une conversation"],
    GMAIL_FORWARD_MESSAGE: [3, "Transférer un e-mail"],
    GMAIL_IMPORT_MESSAGE: [3, "Importer un message dans la boîte"],
    GMAIL_INSERT_MESSAGE: [3, "Insérer un message dans la boîte"],
    GMAIL_PATCH_SEND_AS: [3, "Modifier un alias d'envoi"],
    GMAIL_REMOVE_LABEL: [3, "Supprimer un libellé"],
    GMAIL_REPLY_TO_THREAD: [3, "Répondre à une conversation"],
    GMAIL_SEND_DRAFT: [3, "Envoyer un brouillon"],
    GMAIL_SEND_EMAIL: [3, "Envoyer un e-mail"],
    GMAIL_STOP_WATCH: [3, "Arrêter les notifications Gmail"],
    GMAIL_UPDATE_IMAP_SETTINGS: [3, "Modifier les réglages IMAP"],
    GMAIL_UPDATE_POP_SETTINGS: [3, "Modifier les réglages POP"],
    GMAIL_UPDATE_SEND_AS: [3, "Modifier un alias d'envoi"],
    GMAIL_UPDATE_VACATION_SETTINGS: [3, "Modifier le répondeur d'absence"],
  },
}

const GOOGLE_SHEETS: ToolkitActions = {
  toolkit: "googlesheets",
  name: "Google Sheets",
  actions: {
    // --- Niveau 1 : lecture
    GOOGLESHEETS_AGGREGATE_COLUMN_DATA: [1, "Calculer une agrégation sur une colonne"],
    GOOGLESHEETS_BATCH_GET: [1, "Lire plusieurs plages"],
    GOOGLESHEETS_EXPORT_DRIVE_FILE: [1, "Exporter une feuille (XLSX, CSV, PDF…)"],
    GOOGLESHEETS_EXPORT_SHEET_AS_PDF: [1, "Exporter un onglet en PDF"],
    GOOGLESHEETS_FIND_WORKSHEET_BY_TITLE: [1, "Trouver un onglet par son titre"],
    GOOGLESHEETS_GET_BATCH_VALUES: [1, "Lire plusieurs plages"],
    GOOGLESHEETS_GET_CONDITIONAL_FORMAT_RULES: [1, "Voir les mises en forme conditionnelles"],
    GOOGLESHEETS_GET_DATA_VALIDATION_RULES: [1, "Voir les règles de validation"],
    GOOGLESHEETS_GET_DRIVE_FILE_METADATA: [1, "Voir les infos d'un fichier Drive"],
    GOOGLESHEETS_GET_SHEET_NAMES: [1, "Lister les onglets"],
    GOOGLESHEETS_GET_SPREADSHEET_BY_DATA_FILTER: [1, "Lire une feuille filtrée"],
    GOOGLESHEETS_GET_SPREADSHEET_INFO: [1, "Voir les infos d'une feuille"],
    GOOGLESHEETS_GET_TABLE_SCHEMA: [1, "Voir le schéma d'un tableau"],
    GOOGLESHEETS_LIST_CHARTS: [1, "Lister les graphiques"],
    GOOGLESHEETS_LIST_DRIVE_CHANGES: [1, "Lister les changements Drive"],
    GOOGLESHEETS_LIST_TABLES: [1, "Lister les tableaux"],
    GOOGLESHEETS_LOOKUP_SPREADSHEET_ROW: [1, "Chercher une ligne"],
    GOOGLESHEETS_QUERY_TABLE: [1, "Interroger un tableau (SELECT)"],
    GOOGLESHEETS_SEARCH_DEVELOPER_METADATA: [1, "Chercher des métadonnées"],
    GOOGLESHEETS_SEARCH_SPREADSHEETS: [1, "Chercher des feuilles"],
    GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_GET_BY_DATA_FILTER: [1, "Lire des plages filtrées"],
    GOOGLESHEETS_VALUES_GET: [1, "Lire une plage"],

    // --- Niveau 2 : écrit dans une feuille, sans rien effacer
    GOOGLESHEETS_ADD_SHEET: [2, "Ajouter un onglet"],
    GOOGLESHEETS_APPEND_DIMENSION: [2, "Ajouter des lignes / colonnes"],
    GOOGLESHEETS_AUTO_RESIZE_DIMENSIONS: [2, "Ajuster la taille des lignes / colonnes"],
    GOOGLESHEETS_BATCH_UPDATE: [2, "Écrire des valeurs"],
    GOOGLESHEETS_BATCH_UPDATE_VALUES_BY_DATA_FILTER: [2, "Écrire des valeurs (filtre)"],
    GOOGLESHEETS_CLEAR_BASIC_FILTER: [2, "Retirer le filtre d'un onglet"],
    GOOGLESHEETS_CREATE_CHART: [2, "Créer un graphique"],
    GOOGLESHEETS_CREATE_GOOGLE_SHEET1: [2, "Créer une feuille"],
    GOOGLESHEETS_CREATE_SPREADSHEET_COLUMN: [2, "Insérer une colonne"],
    GOOGLESHEETS_CREATE_SPREADSHEET_ROW: [2, "Insérer une ligne"],
    GOOGLESHEETS_FORMAT_CELL: [2, "Mettre en forme des cellules"],
    GOOGLESHEETS_INSERT_DIMENSION: [2, "Insérer des lignes / colonnes"],
    GOOGLESHEETS_MOVE_CHART: [2, "Déplacer un graphique"],
    GOOGLESHEETS_MOVE_SPREADSHEET_TO_FOLDER: [2, "Déplacer une feuille dans un dossier"],
    GOOGLESHEETS_MUTATE_CONDITIONAL_FORMAT_RULES: [2, "Modifier les mises en forme conditionnelles"],
    GOOGLESHEETS_SET_BASIC_FILTER: [2, "Définir un filtre"],
    GOOGLESHEETS_SET_DATA_VALIDATION_RULE: [2, "Définir une règle de validation"],
    GOOGLESHEETS_SHEET_FROM_JSON: [2, "Créer une feuille depuis du JSON"],
    GOOGLESHEETS_SORT_RANGE: [2, "Trier une plage"],
    GOOGLESHEETS_SPREADSHEETS_SHEETS_COPY_TO: [2, "Copier un onglet vers une autre feuille"],
    GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND: [2, "Ajouter des lignes à la suite"],
    GOOGLESHEETS_UPDATE_CHART: [2, "Modifier un graphique"],
    GOOGLESHEETS_UPDATE_DIMENSION_PROPERTIES: [2, "Masquer / redimensionner lignes et colonnes"],
    GOOGLESHEETS_UPDATE_SHEET_PROPERTIES: [2, "Modifier les propriétés d'un onglet"],
    GOOGLESHEETS_UPDATE_SPREADSHEET_PROPERTIES: [2, "Modifier les propriétés de la feuille"],
    GOOGLESHEETS_UPDATE_VALUES_BATCH: [2, "Écrire des valeurs dans plusieurs plages"],
    GOOGLESHEETS_UPSERT_ROWS: [2, "Mettre à jour / ajouter des lignes par clé"],
    GOOGLESHEETS_VALUES_UPDATE: [2, "Écrire une plage"],

    // --- Niveau 3 : efface, supprime ou modifie en masse
    GOOGLESHEETS_BATCH_CLEAR_VALUES_BY_DATA_FILTER: [3, "Effacer des plages (filtre)"],
    GOOGLESHEETS_CLEAR_VALUES: [3, "Effacer le contenu d'une plage"],
    GOOGLESHEETS_DELETE_CHART: [3, "Supprimer un graphique"],
    GOOGLESHEETS_DELETE_DIMENSION: [3, "Supprimer des lignes / colonnes"],
    GOOGLESHEETS_DELETE_SHEET: [3, "Supprimer un onglet"],
    GOOGLESHEETS_EXECUTE_SQL: [3, "Exécuter du SQL (lecture et écriture)"],
    GOOGLESHEETS_FIND_REPLACE: [3, "Rechercher / remplacer dans toute la feuille"],
    GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_CLEAR: [3, "Effacer plusieurs plages"],
  },
}

const LINKEDIN: ToolkitActions = {
  toolkit: "linkedin",
  name: "LinkedIn",
  actions: {
    // --- Niveau 1 : lecture
    LINKEDIN_GET_AD_TARGETING_FACETS: [1, "Voir les critères de ciblage publicitaire"],
    LINKEDIN_GET_AUDIENCE_COUNTS: [1, "Estimer la taille d'une audience"],
    LINKEDIN_GET_COMPANY_INFO: [1, "Voir les informations d'une entreprise"],
    LINKEDIN_GET_DOCUMENT: [1, "Voir un document"],
    LINKEDIN_GET_GROUP_DEFINITION: [1, "Voir un groupe"],
    LINKEDIN_GET_IMAGE: [1, "Voir une image"],
    LINKEDIN_GET_IMAGES: [1, "Voir plusieurs images"],
    LINKEDIN_GET_MY_INFO: [1, "Voir mon profil"],
    LINKEDIN_GET_NETWORK_SIZE: [1, "Voir le nombre d'abonnés d'une page"],
    LINKEDIN_GET_ORG_PAGE_STATS: [1, "Voir les statistiques d'une page"],
    LINKEDIN_GET_PERSON: [1, "Voir le profil d'un membre"],
    LINKEDIN_GET_POST_CONTENT: [1, "Lire une publication"],
    LINKEDIN_GET_SHARE_STATS: [1, "Voir les statistiques des publications"],
    LINKEDIN_GET_VIDEOS: [1, "Voir des vidéos"],
    LINKEDIN_LIST_REACTIONS: [1, "Lister les réactions"],
    LINKEDIN_SEARCH_AD_TARGETING_ENTITIES: [1, "Chercher des critères de ciblage"],
    LINKEDIN_WHO_AM_I: [1, "Identité du compte connecté"],

    // --- Niveau 2 : prépare des médias, rien n'est publié
    LINKEDIN_INITIALIZE_DOCUMENT_UPLOAD: [2, "Préparer l'envoi d'un document"],
    LINKEDIN_INITIALIZE_IMAGE_UPLOAD: [2, "Préparer l'envoi d'une image"],
    LINKEDIN_REGISTER_IMAGE_UPLOAD: [2, "Préparer l'envoi d'une image de publication"],
    LINKEDIN_UPLOAD_DOCUMENT: [2, "Téléverser un document"],
    LINKEDIN_UPLOAD_IMAGE: [2, "Téléverser une image"],
    LINKEDIN_UPLOAD_VIDEO: [2, "Téléverser une vidéo"],

    // --- Niveau 3 : tout ce qui est publié ou supprimé publiquement
    LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE: [3, "Partager un article ou un lien"],
    LINKEDIN_CREATE_COMMENT_ON_POST: [3, "Publier un commentaire"],
    LINKEDIN_CREATE_LINKED_IN_POST: [3, "Publier un post"],
    LINKEDIN_CREATE_VIDEO_POST: [3, "Publier un post vidéo"],
    LINKEDIN_DELETE_COMMENT: [3, "Supprimer un commentaire"],
    LINKEDIN_DELETE_LINKED_IN_POST: [3, "Supprimer un post"],
    LINKEDIN_DELETE_POST: [3, "Supprimer un post"],
    LINKEDIN_DELETE_UGC_POST: [3, "Supprimer un post (ancienne API)"],
  },
}

const NOTION: ToolkitActions = {
  toolkit: "notion",
  name: "Notion",
  actions: {
    // --- Niveau 1 : lecture
    NOTION_CREATE_VIEW_QUERY: [1, "Interroger une vue (requête en cache)"],
    NOTION_FETCH_ALL_BLOCK_CONTENTS: [1, "Lire tout le contenu d'une page"],
    NOTION_FETCH_BLOCK_CONTENTS: [1, "Lire le contenu d'un bloc"],
    NOTION_FETCH_BLOCK_METADATA: [1, "Voir les informations d'un bloc"],
    NOTION_FETCH_COMMENTS: [1, "Lire les commentaires"],
    NOTION_FETCH_DATA: [1, "Lister / chercher des pages et bases"],
    NOTION_FETCH_DATABASE: [1, "Voir la structure d'une base"],
    NOTION_FETCH_ROW: [1, "Lire une ligne de base"],
    NOTION_GET_ABOUT_ME: [1, "Voir le compte connecté"],
    NOTION_GET_ABOUT_USER: [1, "Voir un utilisateur"],
    NOTION_GET_PAGE_MARKDOWN: [1, "Lire une page en Markdown"],
    NOTION_GET_PAGE_PROPERTY_ACTION: [1, "Lire une propriété de page"],
    NOTION_GET_PLUGIN: [1, "Récupérer un plugin"],
    NOTION_GET_VIEW_QUERY_RESULTS: [1, "Lire les résultats d'une vue"],
    NOTION_LIST_DATA_SOURCE_TEMPLATES: [1, "Lister les modèles d'une source de données"],
    NOTION_LIST_FILE_UPLOADS: [1, "Lister les fichiers envoyés"],
    NOTION_LIST_PLUGINS: [1, "Lister les plugins"],
    NOTION_LIST_USERS: [1, "Lister les utilisateurs"],
    NOTION_LIST_VIEWS: [1, "Lister les vues"],
    NOTION_QUERY_DATABASE: [1, "Interroger une base"],
    NOTION_QUERY_DATABASE_WITH_FILTER: [1, "Interroger une base avec un filtre"],
    NOTION_QUERY_DATA_SOURCE: [1, "Interroger une source de données"],
    NOTION_RETRIEVE_COMMENT: [1, "Lire un commentaire"],
    NOTION_RETRIEVE_DATABASE_PROPERTY: [1, "Voir une propriété de base"],
    NOTION_RETRIEVE_FILE_UPLOAD: [1, "Voir un fichier envoyé"],
    NOTION_RETRIEVE_PAGE: [1, "Lire une page"],
    NOTION_RETRIEVE_VIEW: [1, "Voir une vue"],
    NOTION_SEARCH_NOTION_PAGE: [1, "Rechercher des pages"],
    NOTION_WHO_AM_I: [1, "Identité du compte connecté"],

    // --- Niveau 2 : modifie le workspace, récupérable (historique des pages, corbeille)
    NOTION_ADD_MULTIPLE_PAGE_CONTENT: [2, "Ajouter plusieurs contenus à une page"],
    NOTION_ADD_PAGE_CONTENT: [2, "Ajouter du contenu à une page"],
    NOTION_APPEND_BLOCK_CHILDREN: [2, "Ajouter des blocs à une page"],
    NOTION_APPEND_CODE_BLOCKS: [2, "Ajouter du code à une page"],
    NOTION_APPEND_LAYOUT_BLOCKS: [2, "Ajouter une mise en page"],
    NOTION_APPEND_MEDIA_BLOCKS: [2, "Ajouter des médias à une page"],
    NOTION_APPEND_TABLE_BLOCKS: [2, "Ajouter un tableau à une page"],
    NOTION_APPEND_TASK_BLOCKS: [2, "Ajouter des tâches à une page"],
    NOTION_APPEND_TEXT_BLOCKS: [2, "Ajouter du texte à une page"],
    NOTION_ARCHIVE_NOTION_PAGE: [2, "Archiver / restaurer une page"],
    NOTION_COMPLETE_FILE_UPLOAD: [2, "Terminer l'envoi d'un fichier"],
    NOTION_CREATE_COMMENT: [2, "Écrire un commentaire"],
    NOTION_CREATE_DATABASE: [2, "Créer une base"],
    NOTION_CREATE_FILE_UPLOAD: [2, "Préparer l'envoi d'un fichier"],
    NOTION_CREATE_NOTION_PAGE: [2, "Créer une page"],
    NOTION_CREATE_VIEW: [2, "Créer une vue"],
    NOTION_DELETE_BLOCK: [2, "Mettre un bloc, une page ou une base à la corbeille"],
    NOTION_DELETE_VIEW: [2, "Supprimer une vue"],
    NOTION_DELETE_VIEW_QUERY: [2, "Supprimer une requête de vue en cache"],
    NOTION_DUPLICATE_PAGE: [2, "Dupliquer une page"],
    NOTION_INSERT_ROW_DATABASE: [2, "Ajouter une ligne à une base"],
    NOTION_INSERT_ROW_FROM_NL: [2, "Ajouter une ligne à une base (texte libre)"],
    NOTION_MOVE_PAGE: [2, "Déplacer une page"],
    NOTION_SEND_FILE_UPLOAD: [2, "Envoyer le contenu d'un fichier"],
    NOTION_UPDATE_BLOCK: [2, "Modifier un bloc"],
    NOTION_UPDATE_COMMENT: [2, "Modifier un commentaire"],
    NOTION_UPDATE_PAGE: [2, "Modifier une page"],
    NOTION_UPDATE_PAGE_MARKDOWN: [2, "Modifier une page (Markdown)"],
    NOTION_UPDATE_ROW_DATABASE: [2, "Modifier une ligne de base"],
    NOTION_UPDATE_VIEW: [2, "Modifier une vue"],
    NOTION_UPSERT_ROW_DATABASE: [2, "Ajouter ou mettre à jour des lignes en masse"],

    // --- Niveau 3 : écrase du contenu ou la structure d'une base
    NOTION_REPLACE_PAGE_CONTENT: [3, "Remplacer tout le contenu d'une page"],
    NOTION_UPDATE_SCHEMA_DATABASE: [3, "Modifier la structure d'une base (colonnes)"],
  },
}

const FIRECRAWL: ToolkitActions = {
  toolkit: "firecrawl",
  name: "Firecrawl",
  actions: {
    // --- Niveau 1 : lecture d'une page ou d'un état (peu de crédits)
    FIRECRAWL_SCRAPE: [1, "Lire une page web"],
    FIRECRAWL_SEARCH: [1, "Rechercher sur le web"],
    FIRECRAWL_MAP_MULTIPLE_URLS_BASED_ON_OPTIONS: [1, "Lister les pages d'un site"],
    FIRECRAWL_CRAWL_GET: [1, "Voir le résultat d'une exploration"],
    FIRECRAWL_CRAWL_GET_ERRORS: [1, "Voir les erreurs d'une exploration"],
    FIRECRAWL_CRAWL_LIST_ACTIVE: [1, "Lister les explorations en cours"],
    FIRECRAWL_CRAWL_PARAMS_PREVIEW: [1, "Prévisualiser les réglages d'une exploration"],
    FIRECRAWL_GET_THE_STATUS_OF_A_CRAWL_JOB: [1, "Voir l'état d'une exploration"],
    FIRECRAWL_BATCH_SCRAPE_GET: [1, "Voir le résultat d'une lecture en lot"],
    FIRECRAWL_BATCH_SCRAPE_GET_ERRORS: [1, "Voir les erreurs d'une lecture en lot"],
    FIRECRAWL_EXTRACT_GET: [1, "Voir le résultat d'une extraction"],
    FIRECRAWL_GET_AGENT_STATUS: [1, "Voir l'état d'une tâche d'agent"],
    FIRECRAWL_GET_DEEP_RESEARCH_STATUS: [1, "Voir l'état d'une recherche approfondie"],
    FIRECRAWL_GET_MONITOR_CHECK: [1, "Voir une vérification de surveillance"],
    FIRECRAWL_LIST_MONITOR_CHECKS: [1, "Lister les vérifications de surveillance"],
    FIRECRAWL_LIST_INTERACT_SESSIONS: [1, "Lister les sessions de navigateur"],
    FIRECRAWL_LLMS_TXT_GET: [1, "Voir un fichier llms.txt"],
    FIRECRAWL_QUEUE_GET: [1, "Voir la file d'attente"],
    FIRECRAWL_CREDIT_USAGE_GET: [1, "Voir les crédits restants"],
    FIRECRAWL_CREDIT_USAGE_GET_HISTORICAL: [1, "Voir l'historique de consommation"],
    FIRECRAWL_TOKEN_USAGE_GET: [1, "Voir la consommation de tokens"],

    // --- Niveau 2 : consomme beaucoup de crédits ou pilote un navigateur
    FIRECRAWL_CRAWL: [2, "Explorer tout un site"],
    FIRECRAWL_CRAWL_V2: [2, "Explorer tout un site (v2)"],
    FIRECRAWL_BATCH_SCRAPE: [2, "Lire plusieurs pages d'un coup"],
    FIRECRAWL_EXTRACT: [2, "Extraire des données structurées"],
    FIRECRAWL_DEEP_RESEARCH: [2, "Lancer une recherche approfondie"],
    FIRECRAWL_START_AGENT: [2, "Lancer un agent de navigation"],
    FIRECRAWL_LLMS_TXT_GENERATE: [2, "Générer un fichier llms.txt"],
    FIRECRAWL_CREATE_INTERACT_SESSION: [2, "Ouvrir une session de navigateur"],
    FIRECRAWL_EXECUTE_INTERACT_SESSION: [2, "Exécuter du code dans un navigateur"],
    FIRECRAWL_INTERACT_WITH_SCRAPE: [2, "Interagir avec une page (code ou instruction)"],
    FIRECRAWL_STOP_SCRAPE_INTERACTION: [2, "Arrêter une session interactive"],
    FIRECRAWL_DELETE_INTERACT_SESSION: [2, "Fermer une session de navigateur"],
    FIRECRAWL_AGENT_CANCEL: [2, "Annuler une tâche d'agent"],
    FIRECRAWL_BATCH_SCRAPE_CANCEL: [2, "Annuler une lecture en lot"],
    FIRECRAWL_CRAWL_CANCEL: [2, "Annuler une exploration"],
    FIRECRAWL_CRAWL_DELETE: [2, "Arrêter une exploration"],

    // --- Niveau 3 : coordonnées personnelles (e-mails, téléphones) : données sensibles, facturées par contact
    FIRECRAWL_APOLLO_PEOPLE_MATCH: [3, "Retrouver une personne et ses coordonnées (Apollo)"],
    FIRECRAWL_APOLLO_PEOPLE_BULK_MATCH: [3, "Retrouver plusieurs personnes et leurs coordonnées (Apollo)"],
  },
  prefixes: [
    // Coordonnées personnelles : niveau 3
    { prefix: "FIRECRAWL_FULLENRICH_CONTACTS_", level: 3, label: "Trouver l'e-mail ou le téléphone d'une personne" },
    { prefix: "FIRECRAWL_DATALEGION_PEOPLE_ENRICH_BASE_WITH_CONTACT", level: 3, label: "Enrichir une personne avec ses coordonnées" },
    { prefix: "FIRECRAWL_DATALEGION_PEOPLE_ENRICH_PREMIUM_WITH_CONTACT", level: 3, label: "Enrichir une personne avec ses coordonnées (premium)" },
    // Données de partenaires, payées avec vos crédits Firecrawl : autorisation (« toujours oui » pour la mission)
    { prefix: "FIRECRAWL_APOLLO_", level: 2, label: "Données Apollo (payant)" },
    { prefix: "FIRECRAWL_BENZINGA_", level: 2, label: "Actualités et notations financières Benzinga (payant)" },
    { prefix: "FIRECRAWL_DATALEGION_", level: 2, label: "Données Data Legion (payant)" },
    { prefix: "FIRECRAWL_FISCAL_AI_", level: 2, label: "Données financières Fiscal.ai (payant)" },
    { prefix: "FIRECRAWL_FULLENRICH_", level: 2, label: "Données FullEnrich (payant)" },
    { prefix: "FIRECRAWL_ORIANE_", level: 2, label: "Données Instagram / TikTok Oriane (payant)" },
    { prefix: "FIRECRAWL_PARTICLE_", level: 2, label: "Données podcasts Particle (payant)" },
    { prefix: "FIRECRAWL_PEOPLE_DATA_LABS_", level: 2, label: "Données People Data Labs (payant)" },
    { prefix: "FIRECRAWL_SEARCH_PEOPLE_", level: 2, label: "Recherche de profils professionnels (payant)" },
    { prefix: "FIRECRAWL_SIMILARWEB_", level: 2, label: "Données Similarweb (payant)" },
    { prefix: "FIRECRAWL_UPSPRING_", level: 2, label: "Publicités concurrentes Upspring (payant)" },
  ],
}

export const TOOL_ACTION_CATALOG: Record<string, ToolkitActions> = {
  [GMAIL.toolkit]: GMAIL,
  [GOOGLE_SHEETS.toolkit]: GOOGLE_SHEETS,
  [LINKEDIN.toolkit]: LINKEDIN,
  [NOTION.toolkit]: NOTION,
  [FIRECRAWL.toolkit]: FIRECRAWL,
}

export const APPROVAL_LEVEL_LABELS: Record<ApprovalLevel, { short: string; description: string }> = {
  1: { short: "Libre", description: "Aucune autorisation nécessaire." },
  2: { short: "Autorisation", description: "Autorisation requise ; « toujours oui » possible pour la mission en cours." },
  3: { short: "Strict", description: "Autorisation stricte, redemandée à chaque fois." },
}

/** Toolkit configuré auquel appartient une action (par préfixe de slug), sinon null. */
export function configuredToolkitOf(actionSlug: string): ToolkitActions | null {
  const slug = actionSlug.toLowerCase()
  return Object.values(TOOL_ACTION_CATALOG).find((t) => slug.startsWith(`${t.toolkit}_`)) ?? null
}

export type ActionPolicy = { level: ApprovalLevel; label: string; known: boolean }

/** Niveau d'une action ; null si son outil n'est pas configuré (ancienne règle). Action inconnue d'un outil configuré → 3. */
export function actionPolicy(actionSlug: string): ActionPolicy | null {
  const toolkit = configuredToolkitOf(actionSlug)
  if (!toolkit) return null
  const slug = actionSlug.toUpperCase()
  const entry = toolkit.actions[slug]
  if (entry) return { level: entry[0], label: entry[1], known: true }
  const family = toolkit.prefixes?.find((p) => slug.startsWith(p.prefix))
  return family ? { level: family.level, label: family.label, known: true } : { level: 3, label: actionSlug, known: false }
}

/**
 * Actions de niveau 2 qu'une routine risque d'utiliser (pour proposer la validation manuelle) : celles que l'IA a
 * annoncées, sinon toutes celles des outils classés de la routine.
 */
export function routineLevel2Actions(toolSlugs: string[], expectedActions: string[] = []) {
  const toolkits = toolSlugs.map((s) => TOOL_ACTION_CATALOG[s.toLowerCase()]).filter((t): t is ToolkitActions => Boolean(t))
  const expected = expectedActions.map((a) => a.toUpperCase()).flatMap((slug) => {
    const policy = actionPolicy(slug)
    return policy && policy.level === 2 ? [{ slug, label: policy.label }] : []
  })
  if (expected.length > 0) return expected
  return toolkits.flatMap((t) =>
    Object.entries(t.actions).filter(([, [level]]) => level === 2).map(([slug, [, label]]) => ({ slug, label }))
  )
}
