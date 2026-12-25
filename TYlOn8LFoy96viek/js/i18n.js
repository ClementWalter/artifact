// Bilingual UI layer (French default, Greek via ?lang=el or header toggle).
// Keeps French untouched by default while translating static DOM, dynamic labels,
// variant dossiers, checks, rooms and both editors when switched to Greek.
const LANG_KEY = 'maquette-lang';

function detectLang() {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'el' || q === 'gr' || q === 'fr') return q === 'gr' ? 'el' : q;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'el' || saved === 'fr') return saved;
  } catch (e) {}
  return 'fr';
}

let lang = detectLang();
const currentLang = () => lang;
const isGreek = () => lang === 'el';

// Exact Greek translations for static UI keys.
const EL = {
  title: 'Μακέτα',
  h1: 'Τοποθέτηση',
  sub: 'Οικόπεδο 287 τ.μ. · έδαφος από σάρωση LiDAR : +2,3 μ. προς τη θάλασσα, κλίση σε επίπεδα έως +5,1 μ. προς τον δρόμο',
  variantLabel: 'Εκδοχή',
  fsEnter: '⛶ Πλήρης οθόνη',
  fsExit: '✕ Έξοδος',
  hudHide: 'Απόκρυψη μενού',
  hudShow: 'Μενού',
  compassSea: 'θάλασσα στα νοτιοδυτικά',
  compassN: 'Β',
  ground: 'Έδαφος',
  groundScan: 'Σάρωση LiDAR + drone',
  groundDrone: 'Ανάγλυφο drone',
  groundSat: 'Δορυφορική φωτο',
  state: 'Εμφάνιση',
  stateProject: 'Έργο',
  stateNow: 'Υπάρχουσα κατάσταση',
  plotTrees: 'Δέντρα οικοπέδου',
  treesKeep: 'Διατήρηση',
  treesClear: 'Αφαίρεση',
  view: 'Άποψη',
  view3d: '3D',
  viewBay: 'Ο κόλπος',
  viewGate: 'Από την είσοδο',
  viewWalk: 'Περίπατος',
  viewRoof: 'Από την ταράτσα',
  viewTop: 'Κάτοψη',
  editNeighbours: 'Επεξεργασία γειτόνων',
  editProject: 'Επεξεργασία έργου',
  sun: 'Ήλιος',
  night: ' (νύχτα)',
  season: 'Εποχή',
  seasonJun: '21 Ιουν.',
  seasonSep: '21 Σεπτ.',
  seasonDec: '21 Δεκ.',
  tourBtn: '▶ Ξενάγηση',
  walkBtn: '🚶 Περίπατος',
  photosBtn: '📷 Φωτογραφίες',
  walkHelp: 'Κλικ για περιστροφή · WASD : κίνηση · Shift : τρέξιμο · Space : άλμα · V : αλλαγή άποψης',
  walkGoto: 'Μετάβαση σε…',
  walkView: 'Θέα',
  walkBob: 'Βηματισμός',
  walkLeave: 'Έξοδος',
  walkBack: 'από πίσω',
  walkFar: 'από μακριά',
  walkFirst: 'πρώτου προσώπου',
  walkCamPrefix: 'Άποψη ',
  detailsTitle: 'Λεπτομέρειες έργου',
  colVolume: 'Όγκος',
  colUse: 'Χρήση',
  colArea: 'τ.μ.',
  legGround: 'ισόγειο',
  legUpper: 'όροφος',
  legGuest: 'ξενώνας',
  legNeigh: 'γειτονικά σπίτια',
  floorGround: 'ισόγ.',
  floorUpper: 'όροφος',
  netPrefix: 'καθαρά ',
  coverTxt: max => `κάλυψη με σκάλα, στόχος 140 τ.μ. (όριο : ${max} τ.μ.)`,
  floorTxt: max => `μικτή δόμηση επί ${max} τ.μ.`,
  headReq: 'Απαιτήσεις του έργου',
  headZoning: 'Πολεοδομικοί κανόνες',
  headArch: 'Πρόγραμμα αρχιτέκτονα (17/12/2026)',
  grpArchitect: 'Αρχιτέκτονας',
  grpSketches: 'Σχέδια',
  grpStudies: 'Μελέτες',
  grpCustom: 'Προσαρμοσμένες',
  neighTitle: 'Γείτονες',
  newHouse: 'Νέο σπίτι',
  newWall: 'Νέος τοίχος',
  finishDraft: 'Τέλος χάραξης',
  eName: 'Όνομα',
  eType: 'Τύπος',
  eHouse: 'Σπίτι',
  eWall: 'Τοίχος',
  eFloors: 'Όροφοι',
  eHeight: 'Ύψος τοίχου',
  eBoundary: 'Κολλητά στο όριο του οικοπέδου',
  eNote: 'Σημείωση',
  delete: 'Διαγραφή',
  confirmDelete: 'Επιβεβαίωση διαγραφής',
  points: n => `${n} σημεία`,
  floorsShort: n => `${n} όρ.`,
  wallShort: h => `τοίχος ${h} μ.`,
  unnamed: '(χωρίς όνομα)',
  saved: 'Αποθηκεύτηκε',
  unsaved: 'Χωρίς αποθήκευση',
  readOnly: 'Μόνο ανάγνωση',
  saveFailed: 'Αποτυχία αποθήκευσης',
  neighHintIdle: 'Το έργο αποκρύπτεται και οι γείτονες προβάλλονται επίπεδα στη φωτογραφία. Κάντε κλικ σε σπίτι ή τοίχο για επεξεργασία. Σύρετε τις λευκές κουκκίδες για γωνία, τις μπλε για νέο σημείο, διπλό κλικ για αφαίρεση. Σύρετε το σώμα για μετακίνηση.',
  neighHintHouse: 'Κάντε κλικ στις γωνίες της βάσης. Κλικ ξανά στο πρώτο σημείο ή « Τέλος χάραξης » για κλείσιμο.',
  neighHintWall: 'Κάντε κλικ κατά μήκος του τοίχου και έπειτα « Τέλος χάραξης ».',
  phFade: 'Διαφάνεια',
  phWipe: 'Κουρτίνα',
  phCalib: 'Ρύθμιση',
  phCopy: 'Αντιγραφή JSON',
  phReset: 'Επαναφορά',
  phClose: 'Κλείσιμο',
  tourPause: 'Παύση',
  tourResume: 'Συνέχεια',
  satCaption: 'Εντοπισμός στη δορυφορική άποψη (βορράς επάνω). Κίτρινο : οικόπεδο. Πράσινο : διαδρομή από την είσοδο. Κόκκινο : ερείπιο και φούρνος. Μπλε : πηγάδι. Μοβ : τοιχία αντιστήριξης. Κυανό : γειτονικά σπίτια.',
  noteExplore: 'Εξερεύνηση : « 📷 Φωτογραφίες » συγκρίνει τις φωτογραφίες drone και το βίντεο πάνω στην 3D μακέτα. « Από την ταράτσα » τοποθετεί τη θέα στο υψηλότερο δώμα προς τον κόλπο. « Περίπατος » επιτρέπει να περπατήσετε στον κήπο, στα δωμάτια και στις βεράντες. Ο δρομέας Ήλιος και η Εποχή δείχνουν τις πραγματικές σκιές.',
  noteComment: 'Για επεξεργασία της πρότασης (μετακίνηση, περιστροφή, τροποποίηση όγκων και υψών), πατήστε « Επεξεργασία έργου ». Οι αλλαγές αποθηκεύονται τοπικά στον περιηγητή και εξάγονται σε JSON.',
  noteTech: 'Ενδεικτικοί όγκοι για αρχιτεκτονική μελέτη. Το έδαφος προέρχεται από σάρωση LiDAR (10 Δεκεμβρίου 2026), φωτογραμμετρία drone και τοπογραφικό διάγραμμα. Έλεγχος μέγιστου ύψους 7,50 μ. από το υψηλότερο εφαπτόμενο έδαφος και 10 μ. από το χαμηλότερο. Οι γειτονικές κατασκευές ακολουθούν την αποτύπωση από τις αεροφωτογραφίες.',
  loadingGround: (done, total) => `Φόρτωση εδάφους : ${done} / ${total} MB`,
  // Project editor labels
  peTitle: 'Επεξεργασία έργου',
  peModeWhole: 'Σύνολο',
  peModeBlock: 'Όγκοι',
  peWholeHint: 'Σύρετε το σπίτι στην 3D σκηνή για μετακίνηση, ή χρησιμοποιήστε τα χειριστήρια μετατόπισης, περιστροφής και ύψους.',
  peBlockHint: 'Κάντε κλικ σε έναν όγκο. Σύρετε το σώμα του για μετακίνηση, τις λευκές γωνίες για αλλαγή σχήματος, τις μπλε για νέα γωνία (διπλό κλικ αφαίρεση), ή τη χρυσή σφαίρα στην ταράτσα για το ύψος.',
  peMove: 'Μετακίνηση συνόλου (μ.)',
  peRotate: 'Περιστροφή συνόλου (°)',
  peShiftZ: 'Υψομετρική μετατόπιση (μ.)',
  peBlocks: 'Όγκοι του έργου',
  peAddBlock: '+ Νέος όγκος',
  peDupBlock: 'Αντιγραφή όγκου',
  peStackBlock: '+ Όροφος επάνω',
  peDelBlock: 'Διαγραφή όγκου',
  peBlockId: 'Κωδικός',
  peBlockUse: 'Χρήση',
  peBlockLevel: 'Επίπεδο',
  peBlockGroup: 'Ομάδα',
  peGroupMain: 'Κύριο σπίτι',
  peGroupGuest: 'Ξενώνας',
  peBlockZ0: 'Στάθμη δαπέδου z0 (μ.)',
  peBlockH: 'Ύψος όγκου h (μ.)',
  peBlockRoof: z => `Δώμα : +${z} μ.`,
  peBlockRot: 'Περιστροφή όγκου (°)',
  peUndo: 'Αναίρεση',
  peFork: 'Αποθήκευση ως νέα εκδοχή',
  peCopyJson: 'Αντιγραφή JSON',
  peDownloadJson: 'Λήψη JSON',
  peReset: 'Επαναφορά αρχικού',
  peCopied: 'Το JSON αντιγράφηκε στο πρόχειρο.',
  peForked: k => `Δημιουργήθηκε η εκδοχή ${k}.`,
  peModified: 'Τροποποιημένο',
  peOriginal: 'Αρχικό',
  pePlanNotice: 'Η τροποποίηση μεμονωμένου όγκου μετατρέπει το αντίγραφο σε ελεύθερους όγκους (η επαναφορά ανακτά την κάτοψη).',
  peChkCoverOk: v => `Κάλυψη ${v} τ.μ. (≤ 140 τ.μ.)`,
  peChkCoverWarn: v => `Κάλυψη ${v} τ.μ. (> 140 τ.μ., όριο 172 τ.μ.)`,
  peChkCoverBad: v => `Κάλυψη ${v} τ.μ. (> 172 τ.μ.)`,
  peChkFloorOk: v => `Δόμηση ${v} τ.μ. (≤ 287 τ.μ.)`,
  peChkFloorBad: v => `Δόμηση ${v} τ.μ. (> 287 τ.μ.)`,
  peChkPlotOk: 'Όλοι οι όγκοι εντός οικοπέδου',
  peChkPlotBad: 'Υπέρβαση ορίου οικοπέδου',
  peChkWellOk: 'Ελεύθερο πηγάδι',
  peChkWellBad: 'Όγκος πάνω στο πηγάδι',
  peChkHeightOk: v => `Μέγιστο ύψος ${v} μ. (≤ 7,50 μ.)`,
  peChkHeightBad: v => `Υπέρβαση ύψους : ${v} μ. (> 7,50 μ.)`,
};

const FR = {
  title: 'Maquette',
  h1: 'Implantation',
  sub: "Parcelle de 287 m² · sol mesuré au scan LiDAR : +2,3 m côté mer, pente en gradins jusqu'à +5,1 m côté chemin",
  variantLabel: 'Variante',
  fsEnter: '⛶ Plein écran',
  fsExit: '✕ Quitter',
  hudHide: 'Masquer le menu',
  hudShow: 'Menu',
  compassSea: 'mer au sud-ouest',
  compassN: 'N',
  ground: 'Sol',
  groundScan: 'Scan LiDAR + drone',
  groundDrone: 'Relief drone',
  groundSat: 'Photo satellite',
  state: 'Afficher',
  stateProject: 'Projet',
  stateNow: 'État actuel',
  plotTrees: 'Arbres de la parcelle',
  treesKeep: 'Gardés',
  treesClear: 'Rasés',
  view: 'Vue',
  view3d: '3D',
  viewBay: 'La baie',
  viewGate: 'Depuis le portillon',
  viewWalk: 'Promenade',
  viewRoof: 'Depuis le toit',
  viewTop: 'Dessus',
  editNeighbours: 'Modifier les voisins',
  editProject: 'Modifier le projet',
  sun: 'Soleil',
  night: ' (nuit)',
  season: 'Saison',
  seasonJun: '21 juin',
  seasonSep: '21 sept.',
  seasonDec: '21 déc.',
  tourBtn: '▶ Visite',
  walkBtn: '🚶 Se promener',
  photosBtn: '📷 Photos',
  walkHelp: 'Cliquez pour regarder · ZQSD : avancer · Maj : courir · Espace : sauter · V : changer de vue',
  walkGoto: 'Aller à…',
  walkView: 'Regarder la vue',
  walkBob: 'Balancement',
  walkLeave: 'Quitter',
  walkBack: 'de dos',
  walkFar: 'de loin',
  walkFirst: 'à la première personne',
  walkCamPrefix: 'Vue ',
  detailsTitle: 'Le projet en détail',
  colVolume: 'Volume',
  colUse: 'Usage',
  colArea: 'm²',
  legGround: 'rez-de-chaussée',
  legUpper: 'étage',
  legGuest: "aile d'amis",
  legNeigh: 'maisons voisines',
  floorGround: 'rez',
  floorUpper: 'étage',
  netPrefix: 'utile ',
  coverTxt: max => `emprise avec escalier, sur 140 m² (règlement : ${max} m²)`,
  floorTxt: max => `plancher brut sur ${max} m²`,
  headReq: 'Exigences du projet',
  headZoning: 'Règlement',
  headArch: "Programme de l'architecte (17/12/2026)",
  grpArchitect: 'Architecte',
  grpSketches: 'Esquisses',
  grpStudies: 'Études',
  grpCustom: 'Personnalisées',
  neighTitle: 'Voisins',
  newHouse: 'Nouvelle maison',
  newWall: 'Nouveau mur',
  finishDraft: 'Terminer le tracé',
  eName: 'Nom',
  eType: 'Type',
  eHouse: 'Maison',
  eWall: 'Mur',
  eFloors: 'Niveaux',
  eHeight: 'Hauteur du mur',
  eBoundary: 'Collé à la limite de ma parcelle',
  eNote: 'Note',
  delete: 'Supprimer',
  confirmDelete: 'Confirmer la suppression',
  points: n => `${n} points`,
  floorsShort: n => `${n} niv.`,
  wallShort: h => `mur ${h} m`,
  unnamed: '(sans nom)',
  saved: 'Enregistré',
  unsaved: 'Non enregistré',
  readOnly: 'Lecture seule',
  saveFailed: "Échec de l'enregistrement",
  neighHintIdle: "Le projet est masqué et les voisins sont posés à plat sur la photo pour un tracé précis. Clique une maison ou un mur pour le modifier. Tire les points blancs pour déplacer un coin, les points bleus pour en ajouter un ; double-clic sur un point blanc pour l'enlever. Tire la maison elle-même pour la déplacer. La vue « Dessus » est la plus pratique.",
  neighHintHouse: 'Clique les coins au pied des murs. Reclique le premier point ou « Terminer le tracé » pour fermer.',
  neighHintWall: 'Clique le long du mur, puis « Terminer le tracé ».',
  phFade: 'Fondu',
  phWipe: 'Rideau',
  phCalib: 'Caler',
  phCopy: 'Copier JSON',
  phReset: 'Réinitialiser',
  phClose: 'Fermer',
  tourPause: 'Pause',
  tourResume: 'Reprendre',
  satCaption: 'Repérage sur la vue satellite (nord en haut). Jaune : la parcelle. Vert : le parcours depuis le portillon. Rouge : la ruine et le four. Bleu : le puits. Violet : les murs de soutènement. Cyan : les maisons voisines.',
  noteExplore: "Pour explorer : « 📷 Photos » fait défiler les photos de drone (30 novembre 2026) et les images de la visite vidéo (10 décembre 2026) par-dessus la 3D, vue depuis le même point, en fondu ou en rideau ; « Caler » permet d'ajuster une pose à la main. « Depuis le toit » place l'œil sur la plus haute terrasse de la variante, face à la baie. « Promenade » permet de marcher dans la cour et de monter sur les toits par les escaliers. Le curseur Soleil et la saison font tourner les ombres sur le terrain réel ; le soir, les fenêtres s'allument.",
  noteComment: "Pour commenter un volume précis, passe en mode commentaire et clique dessus dans la 3D : le commentaire garde la variante, le volume et le point exact, et suit la maquette quand tu tournes autour.",
  noteTech: "Volumes indicatifs, à affiner en plans. Chaque volume prend l'altitude du sol mesurée par le scan sous son emprise : le plancher est posé sur le bas de la pente et la partie amont est enterrée. La hauteur de 7,50 m est contrôlée depuis le point le plus haut du terrain touché, et les 10 m depuis le point le plus bas.",
  loadingGround: (done, total) => `Chargement du terrain mesuré : ${done} / ${total} Mo`,
  // Project editor labels
  peTitle: 'Modifier le projet',
  peModeWhole: 'Ensemble',
  peModeBlock: 'Blocs',
  peWholeHint: "Tire la maison dans la 3D pour déplacer tout le projet, ou utilise les commandes de translation, rotation et altitude.",
  peBlockHint: "Clique un bloc pour le sélectionner. Tire son corps pour le déplacer, les points blancs pour un coin, les bleus pour ajouter un coin (double-clic pour retirer), ou la sphère dorée sur le toit pour régler sa hauteur.",
  peMove: "Déplacer l'ensemble (m)",
  peRotate: "Pivoter l'ensemble (°)",
  peShiftZ: "Décaler les altitudes (m)",
  peBlocks: 'Volumes du projet',
  peAddBlock: '+ Nouveau bloc',
  peDupBlock: 'Dupliquer',
  peStackBlock: '+ Étage dessus',
  peDelBlock: 'Supprimer le bloc',
  peBlockId: 'Identifiant',
  peBlockUse: 'Usage',
  peBlockLevel: 'Niveau',
  peBlockGroup: 'Groupe',
  peGroupMain: 'Maison principale',
  peGroupGuest: "Aile d'amis",
  peBlockZ0: 'Plancher z0 (m)',
  peBlockH: 'Hauteur h (m)',
  peBlockRoof: z => `Toit : +${z} m`,
  peBlockRot: 'Pivoter le bloc (°)',
  peUndo: 'Annuler',
  peFork: 'Dupliquer en nouvelle variante',
  peCopyJson: 'Copier JSON',
  peDownloadJson: 'Télécharger JSON',
  peReset: 'Réinitialiser',
  peCopied: 'JSON copié dans le presse-papiers.',
  peForked: k => `Variante ${k} créée.`,
  peModified: 'Modifié',
  peOriginal: 'Original',
  pePlanNotice: "Éditer un bloc individuel passe la copie en volumes libres (Réinitialiser rétablit le plan pièce par pièce).",
  peChkCoverOk: v => `Emprise ${v} m² (≤ 140 m²)`,
  peChkCoverWarn: v => `Emprise ${v} m² (> 140 m², max 172 m²)`,
  peChkCoverBad: v => `Emprise ${v} m² (> 172 m²)`,
  peChkFloorOk: v => `Plancher ${v} m² (≤ 287 m²)`,
  peChkFloorBad: v => `Plancher ${v} m² (> 287 m²)`,
  peChkPlotOk: 'Tous les blocs dans la parcelle',
  peChkPlotBad: 'Un bloc dépasse de la parcelle',
  peChkWellOk: 'Margelle du puits dégagée',
  peChkWellBad: 'Un bloc mord sur le puits',
  peChkHeightOk: v => `Hauteur max ${v} m (≤ 7,50 m)`,
  peChkHeightBad: v => `Dépasse 7,50 m (${v} m)`,
};

function t(key, ...args) {
  const dict = lang === 'el' ? EL : FR;
  const val = dict[key] ?? FR[key] ?? key;
  return typeof val === 'function' ? val(...args) : val;
}

// Variant names and pitches in Greek (keyed by variant key).
const EL_VARIANTS = {
  A: {
    name: 'Γωνία γύρω από την αυλή',
    pitch: 'Σπίτι σε σχήμα Γ γύρω από τον κήπο, κολλημένο στα όρια βόρεια και δυτικά. Υπνοδωμάτια στο ισόγειο, χώροι διημέρευσης στον όροφο με κεντρική βεράντα προστατευμένη από τον ανατολικό γείτονα.',
  },
  C: {
    name: 'Δύο όγκοι',
    pitch: 'Δύο διακριτοί όγκοι που ακολουθούν την κλίση του οικοπέδου, με ενδιάμεση αυλή και κύρια βεράντα στον όροφο.',
  },
  D: {
    name: 'Σχέδιο · κλιμακωτό σπίτι (12 Δεκεμβρίου)',
    pitch: 'Σπίτι που ανεβαίνει κλιμακωτά από τη θάλασσα. Υπνοδωμάτια στο ισόγειο, χώροι διημέρευσης στον όροφο σε υποχώρηση με βεράντες πάνω στα χαμηλότερα δώματα.',
  },
  V4: {
    name: 'Σχέδιο 4 · Κλιμακωτό, συνεχής όροφος',
    pitch: 'Κλιμακωτή διάταξη με συνεχή όροφο, πέντε υπνοδωμάτια, ελεύθερο πηγάδι και βεράντα κρυμμένη από τον ανατολικό γείτονα.',
  },
  V9: {
    name: 'Σχέδιο 9 · Αυλή σε δύο επίπεδα',
    pitch: 'Αυλή σε δύο διαδοχικά επίπεδα γύρω από το πηγάδι, πέντε υπνοδωμάτια στο ισόγειο και ενιαίος χώρος διημέρευσης στον όροφο.',
  },
  V12: {
    name: 'Σχέδιο 12 · Ελεύθερη αυλή',
    pitch: 'Οι όγκοι τραβιούνται στα βόρεια και ανατολικά όρια ώστε να απελευθερωθεί μεγάλη ενιαία αυλή προς τον νότο.',
  },
  V18: {
    name: 'Σχέδιο 4 · Κλιμακωτό, μικρός όροφος',
    pitch: 'Κλιμακωτή παραλλαγή με πιο συμπαγή όροφο και πέντε υπνοδωμάτια εντός των 140 τ.μ. κάλυψης.',
  },
  V19: {
    name: 'Σχέδιο 5 · Μικρός όροφος και δωμάτιο στην αυλή',
    pitch: 'Κλιμακωτή παραλλαγή με συμπαγή όροφο, δωμάτιο προς την αυλή, πέντε υπνοδωμάτια και προστατευμένη βεράντα.',
  },
  V16: {
    name: 'Σχέδιο · κάτοψη 22 Δεκεμβρίου',
    pitch: 'Αναλυτική κάτοψη (22 Δεκεμβρίου) όπως στάλθηκε : υπνοδωμάτια και σαλόνι κήπου στο ισόγειο, κουζίνα, τραπεζαρία, σαλόνι και μεγάλη βεράντα 48 τ.μ. στον όροφο.',
  },
  V17: {
    name: 'Σχέδιο · ανεστραμμένος όροφος (22 Δεκεμβρίου βράδυ)',
    pitch: 'Ίδιο ισόγειο με την V16, αλλά ο όροφος αντιστρέφεται : το σαλόνι και η τραπεζαρία τοποθετούνται ανατολικά ώστε η βεράντα να μένει στο κέντρο, κρυμμένη από το διπλανό σπίτι.',
  },
  V20: {
    name: 'Σχέδιο · ανεστραμμένος όροφος, προσαρμοσμένος (23 Δεκεμβρίου)',
    pitch: 'Η κάτοψη V17 προσαρμοσμένη σε όλες τις απαιτήσεις : πέντε υπνοδωμάτια, κάλυψη έως 140 τ.μ., ελεύθερο πηγάδι και βεράντα αθέατη από τον ανατολικό γείτονα.',
  },
  V21: {
    name: 'Σχέδιο · δυτική πτέρυγα κάθετη στον δυτικό τοίχο (23 Δεκεμβρίου)',
    pitch: 'Η V20 με τη δυτική πτέρυγα στραμμένη κατά 14° ώστε να είναι ορθογώνια προς τον ψηλό δυτικό τοίχο του γείτονα. Ο κοιτώνας, η καμπίνα και το άνω υπνοδωμάτιο γίνονται καθαρά ορθογώνια.',
  },
  V22: {
    name: 'Αρχιτέκτονας · κάτοψη 25 Δεκεμβρίου',
    pitch: 'Προμελέτη αρχιτέκτονα (ισόγειο και όροφος, 25 Δεκεμβρίου) : ολόκληρο το σπίτι ευθυγραμμίζεται με το ανατολικό όριο. Στο ισόγειο (+4,05 έως +5,15) πέντε υπνοδωμάτια (κοιτώνας με μικρή κουζίνα, δωμάτιο 12 τ.μ., δύο δωμάτια 9,1 τ.μ., ΒΔ δωμάτιο) και γκαράζ/αποθήκη. Στον όροφο (+7,50) σαλόνι, κουζίνα-τραπεζαρία και η κύρια κρεβατοκάμαρα (το δικό σας) με λουτρό, WC και δυτικό μπαλκόνι. Δύο συνεχόμενες βεράντες σε Γ (+7,50) πλήρως προστατευμένες από τον ανατολικό γείτονα. Ο παλιός φούρνος διατηρείται, με εσωτερική και εξωτερική σκάλα ανατολικά.',
  },
};

const EL_ROOMS = {
  'Cabine': 'Καμπίνα',
  'Cabine du puits': 'Καμπίνα πηγαδιού',
  'Chambre': 'Υπνοδωμάτιο',
  'Chambre nord-ouest': 'Υπνοδωμάτιο ΒΔ',
  'Chambre ouest': 'Υπνοδωμάτιο δυτικό',
  'Chambre sud-est': 'Υπνοδωμάτιο ΝΑ',
  'Chambre sud-ouest': 'Υπνοδωμάτιο ΝΔ',
  'Couloir central': 'Κεντρικός διάδρομος',
  'Cuisine': 'Κουζίνα',
  'Cuisine et salle à manger': 'Κουζίνα και τραπεζαρία',
  'Dortoir': 'Κοιτώνας',
  'Dortoir (κοιτώνας)': 'Κοιτώνας',
  'Douche du couloir': 'Ντους διαδρόμου',
  'Dressing': 'Γκαρνταρόμπα',
  'Dégagement des chambres': 'Διάδρομος υπνοδωματίων',
  'Entrée de la suite': 'Είσοδος σουίτας',
  'Escalier': 'Σκάλα',
  'Garage et remise': 'Γκαράζ / Αποθήκη',
  'Linge': 'Πλυσταριό',
  'Remise': 'Αποθήκη',
  'Remise et linge': 'Αποθήκη / Πλυσταριό',
  'Repas': 'Τραπεζαρία',
  'Repas et salon': 'Τραπεζαρία και σαλόνι',
  "Salle d'eau du dortoir": 'Λουτρό κοιτώνα',
  "Salle d'eau sud-est": 'Λουτρό ΝΑ',
  'Salle de bain de la cabine': 'Λουτρό καμπίνας',
  'Salle de bain de la suite': 'Λουτρό σουίτας',
  'Salle de bain du dortoir': 'Λουτρό κοιτώνα',
  'Salle de bain du haut': 'Λουτρό ορόφου',
  'Salle de bain ouest': 'Δυτικό λουτρό',
  'Salon': 'Σαλόνι',
  'Salon du jardin': 'Σαλόνι κήπου',
  'Suite': 'Κύρια σουίτα',
  'Suite parentale': 'Κύρια σουίτα (το δικό σας)',
  'WC de la suite': 'WC σουίτας',
  'WC du bas': 'WC ισογείου',
  'WC et cellier': 'WC και αποθήκη',
  'Terrasse': 'Βεράντα',
  'Ponton': 'Προβλήτα',
  'À la nage': 'Κολύμπι',
  'Les pieds dans l’eau': 'Στην ακτή',
  'Jardin': 'Κήπος',
  'Plage': 'Παραλία',
  'Hors de la parcelle': 'Εκτός οικοπέδου',
};

const EL_ZONING = [
  'Κάλυψη ≤ 60 %',
  'Δόμηση ≤ 287 τ.μ.',
  'Ύψος ≤ 7,50 μ. από το υψηλότερο εφαπτόμενο έδαφος',
  'Κανένα σημείο άνω των 10 μ. από το χαμηλότερο έδαφος',
  'Όρια γειτόνων : τυφλός τοίχος στο όριο ή υποχώρηση ≥ 2,50 μ.',
];
const FR_ZONING = [
  'Emprise ≤ 60 %',
  'Plancher ≤ 287 m²',
  'Hauteur ≤ 7,50 m depuis le terrain le plus haut touché',
  'Aucun point à plus de 10 m du terrain le plus bas',
  'Côtés mitoyens : mur aveugle en limite ou recul de 2,50 m ou plus',
];

function tVariantName(v) {
  return lang === 'el' && EL_VARIANTS[v.key] ? EL_VARIANTS[v.key].name : v.name;
}
function tVariantPitch(v) {
  return lang === 'el' && EL_VARIANTS[v.key] ? EL_VARIANTS[v.key].pitch : v.pitch;
}
function tRoom(name) {
  if (lang !== 'el') return name;
  return EL_ROOMS[name] || tUse(name);
}

// Translates French architectural terms in block `use` and check messages when Greek is active.
function tUse(text) {
  if (lang !== 'el' || !text) return text;
  if (EL_ROOMS[text]) return EL_ROOMS[text];
  const rules = [
    [/Suite parentale \(το δικό σας\)/g, 'Κύρια σουίτα (το δικό σας)'],
    [/Suite parentale/gi, 'Κύρια σουίτα'],
    [/Dortoir \(κοιτώνας\)/g, 'Κοιτώνας'],
    [/Chambre nord-ouest/gi, 'Υπνοδωμάτιο ΒΔ'],
    [/Trois chambres/gi, 'Τρία υπνοδωμάτια'],
    [/Salon, cuisine et salle à manger ouverts sur les vérandas/gi, 'Σαλόνι, κουζίνα και τραπεζαρία προς τις βεράντες'],
    [/salle de bain, dressing et WC/gi, 'λουτρό, γκαρνταρόμπα και WC'],
    [/véranda nord-ouest au-dessus/gi, 'ΒΔ βεράντα από πάνω'],
    [/véranda centrale et balcon au-dessus/gi, 'κεντρική βεράντα και μπαλκόνι από πάνω'],
    [/avec kitchenette et salle d'eau/gi, 'με μικρή κουζίνα και λουτρό'],
    [/et leurs salles d'eau/gi, 'και τα λουτρά τους'],
    [/Couloir central, douche et escalier intérieur/gi, 'Κεντρικός διάδρομος, ντους και εσωτερική σκάλα'],
    [/Garage et remise/gi, 'Γκαράζ και αποθήκη'],
    [/Escalier intérieur/gi, 'Εσωτερική σκάλα'],
    [/salle à manger/gi, 'τραπεζαρία'],
    [/salle de bain/gi, 'λουτρό'],
    [/salle d'eau/gi, 'λουτρό'],
    [/cuisine/gi, 'κουζίνα'],
    [/séjour/gi, 'καθιστικό'],
    [/salon/gi, 'σαλόνι'],
    [/dortoir/gi, 'κοιτώνας'],
    [/chambres/gi, 'υπνοδωμάτια'],
    [/chambre/gi, 'υπνοδωμάτιο'],
    [/cabines/gi, 'καμπίνες'],
    [/cabine/gi, 'καμπίνα'],
    [/terrasse basse au-dessus/gi, 'χαμηλή βεράντα από πάνω'],
    [/grande terrasse au-dessus/gi, 'μεγάλη βεράντα από πάνω'],
    [/terrasse/gi, 'βεράντα'],
    [/jardin/gi, 'κήπος'],
    [/remise/gi, 'αποθήκη'],
    [/linge/gi, 'πλυσταριό'],
    [/buanderie/gi, 'πλυσταριό'],
    [/cellier/gi, 'αποθήκη'],
    [/dressing/gi, 'γκαρνταρόμπα'],
    [/repas/gi, 'τραπεζαρία'],
    [/garage/gi, 'γκαράζ'],
    [/m²/g, 'τ.μ.'],
  ];
  let out = text;
  for (const [re, rep] of rules) out = out.replace(re, rep);
  return out;
}

function tCheck(text) {
  if (lang !== 'el' || !text) return text;
  const patterns = [
    [/^(\d+) chambres, cabines comprises \(5 au moins\)$/, (_, n) => `${n} υπνοδωμάτια, με καμπίνες (τουλάχιστον 5)`],
    [/^Emprise (\d+) m² \(140 m² au plus\)$/, (_, n) => `Κάλυψη ${n} τ.μ. (στόχος ≤ 140 τ.μ.)`],
    [/^Aucun mur sur la margelle du puits$/, () => 'Κανένας τοίχος πάνω στο πηγάδι'],
    [/^Un mur mord de (\d+) cm sur la margelle du puits$/, (_, n) => `Τοίχος πατάει ${n} εκ. πάνω στο χείλος του πηγαδιού`],
    [/^Collé aux voisins, ou à 2,50 m$/, () => 'Κολλητά στα όρια ή σε απόσταση ≥ 2,50 μ.'],
    [/^(.+) ni collé aux voisins, ni à 2,50 m$/, (_, ids) => `${ids} : ούτε στο όριο ούτε στα 2,50 μ.`],
    [/^Terrasse cachée de la Maison 5 \((\d+) % visible de sa cour et de ses fenêtres\)$/, (_, n) => `Βεράντα αθέατη από το ανατολικό σπίτι (${n} % ορατή)`],
    [/^Terrasse visible à (\d+) % depuis la cour et les fenêtres de la Maison 5$/, (_, n) => `Βεράντα ορατή κατά ${n} % από το ανατολικό σπίτι`],
    [/^Haut mur du voisin ouest caché à (\d+) %$/, (_, n) => `Ψηλός δυτικός τοίχος γείτονα καλυμμένος κατά ${n} %`],
    [/^Pas de garage$/, () => 'Χωρίς γκαράζ'],
    [/^Emprise (\d+) m² > (\d+) m²$/, (_, a, b) => `Κάλυψη ${a} τ.μ. > ${b} τ.μ.`],
    [/^Plancher (\d+) m² > (\d+) m²$/, (_, a, b) => `Δόμηση ${a} τ.μ. > ${b} τ.μ.`],
    [/^(.+) dépasse 7,50 m \((.+)\)$/, (_, id, h) => `${id} υπερβαίνει τα 7,50 μ. (${h})`],
    [/^(.+) dépasse 10 m au point le plus bas \((.+)\)$/, (_, id, h) => `${id} υπερβαίνει τα 10 μ. (${h})`],
  ];
  for (const [re, fn] of patterns) {
    const m = re.exec(text);
    if (m) return fn(...m);
  }
  return tUse(text);
}

// Applies the active language across all static HTML nodes and triggers dynamic re-renders.
function applyLanguage() {
  document.documentElement.lang = lang;
  document.title = t('title');
  const setText = (sel, key) => { const el = document.querySelector(sel); if (el) el.textContent = t(key); };
  setText('header h1', 'h1');
  setText('header .sub', 'sub');
  const vpickLabel = document.getElementById('vpickLabel');
  if (vpickLabel) vpickLabel.textContent = t('variantLabel');
  setText('.compass span', 'compassSea');
  setText('.cmp-t', 'compassN');
  setText('label[for="ground"]', 'ground');
  setText('#ground option[value="scan"]', 'groundScan');
  setText('#ground option[value="drone"]', 'groundDrone');
  setText('#ground option[value="sat"]', 'groundSat');
  setText('label[for="state"]', 'state');
  setText('#state option[value="project"]', 'stateProject');
  setText('#state option[value="now"]', 'stateNow');
  setText('label[for="plotTrees"]', 'plotTrees');
  setText('#plotTrees option[value="keep"]', 'treesKeep');
  setText('#plotTrees option[value="clear"]', 'treesClear');
  setText('label[for="view"]', 'view');
  setText('#view option[value="3d"]', 'view3d');
  setText('#view option[value="bay"]', 'viewBay');
  setText('#view option[value="gate"]', 'viewGate');
  setText('#view option[value="walk"]', 'viewWalk');
  setText('#view option[value="roof"]', 'viewRoof');
  setText('#view option[value="top"]', 'viewTop');
  setText('#editBtn', 'editNeighbours');
  setText('#projEditBtn', 'editProject');
  setText('label[for="hour"]', 'sun');
  setText('label[for="season"]', 'season');
  setText('#season option[value="172"]', 'seasonJun');
  setText('#season option[value="264"]', 'seasonSep');
  setText('#season option[value="355"]', 'seasonDec');
  setText('#tourBtn', 'tourBtn');
  setText('#walkBtn', 'walkBtn');
  setText('#photosBtn', 'photosBtn');
  setText('#walkTools .walk-help span', 'walkHelp');
  setText('#walkGoto option[value=""]', 'walkGoto');
  setText('#walkView', 'walkView');
  setText('#walkBob', 'walkBob');
  setText('#leaveWalk', 'walkLeave');
  setText('.details h3', 'detailsTitle');
  const ths = document.querySelectorAll('.details thead th');
  if (ths.length === 3) { ths[0].textContent = t('colVolume'); ths[1].textContent = t('colUse'); ths[2].textContent = t('colArea'); }
  const legs = document.querySelectorAll('.legend span');
  const legKeys = ['legGround', 'legUpper', 'legGuest', 'legNeigh'];
  legs.forEach((sp, i) => {
    const sw = sp.querySelector('.sw');
    if (sw && legKeys[i]) { sp.replaceChildren(sw, document.createTextNode(t(legKeys[i]))); }
  });
  setText('.details figcaption', 'satCaption');
  const notes = document.querySelectorAll('.details .dcol:last-child > p.note');
  if (notes[0]) notes[0].textContent = t('noteExplore');
  if (notes[1]) notes[1].textContent = t('noteComment');
  if (notes[2]) notes[2].textContent = t('noteTech');
  // Neighbour editor static labels
  setText('#editor h3', 'neighTitle');
  setText('#newHouse', 'newHouse');
  setText('#newWall', 'newWall');
  setText('#finishDraft', 'finishDraft');
  setText('#eType option[value="house"]', 'eHouse');
  setText('#eType option[value="wall"]', 'eWall');
  // Photo bar labels if mounted
  setText('#phMix option[value="fade"]', 'phFade');
  setText('#phMix option[value="wipe"]', 'phWipe');
  setText('#phCalib', 'phCalib');
  setText('#phCopy', 'phCopy');
  setText('#phReset', 'phReset');
  setText('#phClose', 'phClose');
  // Update language toggle state
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
  if (typeof showHudState === 'function') showHudState();
  if (typeof fsBtn !== 'undefined') fsBtn.textContent = stage.classList.contains('full') ? t('fsExit') : t('fsEnter');
  if (typeof placeSun === 'function') placeSun();
  if (typeof populateVariantPicker === 'function') populateVariantPicker();
  if (typeof currentKey === 'string' && currentKey && typeof showVariant === 'function') showVariant(currentKey);
  if (typeof renderEditor === 'function') { renderEditor(); if (typeof hint === 'function') hint(); }
  if (typeof renderProjectEditor === 'function') renderProjectEditor();
  if (typeof updateWalkCamLabel === 'function') updateWalkCamLabel();
}

function setLang(code) {
  if (code !== 'fr' && code !== 'el') return;
  lang = code;
  try { localStorage.setItem(LANG_KEY, code); } catch (e) {}
  const u = new URL(location.href);
  if (code === 'el') u.searchParams.set('lang', 'el'); else u.searchParams.delete('lang');
  history.replaceState(null, '', u.pathname + u.search + u.hash);
  applyLanguage();
}
