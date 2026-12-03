/**
 * Words on the core screens in English, French and Arabic: the menu, the
 * fight screen (ring, turn planner, coach, narration), the Fighters page,
 * Settings and the call-out box. Anything not listed here stays in English.
 * {name}-style placeholders are filled by t().
 */

export const LOCALES = ["en", "fr", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);
export const dirOf = (l: Locale) => (l === "ar" ? "rtl" : "ltr");

const en = {
  // nav
  "nav.fighters": "Fighters", "nav.fights": "Fights", "nav.gym": "Gym", "nav.intel": "Intel", "nav.lore": "Lore",
  "nav.loadout": "Loadout", "nav.chapter": "Chapter", "nav.assignment": "Assignment", "nav.rankings": "Rankings",
  "nav.settings": "Settings", "nav.signOut": "Sign out", "nav.signIn": "Sign in", "nav.join": "Join",

  // actions
  "act.advance": "Step in", "act.retreat": "Step back", "act.strike": "Strike", "act.heavy": "Heavy", "act.grapple": "Grapple",
  "act.feint": "Feint", "act.shove": "Shove", "act.block": "Guard", "act.rest": "Breathe",
  "blurb.advance": "Move one square closer.",
  "blurb.retreat": "Move one square away. Not off the ropes, not while tied up.",
  "blurb.strike": "Reaches two squares. A guard takes most of it.",
  "blurb.heavy": "Up close. Huge, but a guard soaks it and earns them a counter, and you're open until your next turn.",
  "blurb.grapple": "Up close. Goes through a guard, breaks it, and ties them up: they can't step back next turn.",
  "blurb.feint": "Reaches two squares. If they're guarding, the guard drops and they lose 2 stamina.",
  "blurb.shove": "Up close. Push them one square back towards the ropes, and their guard drops.",
  "blurb.block": "Ends your turn. Cover up until your next turn and catch your breath (+1 stamina).",
  "blurb.rest": "Ends your turn. Get 3 stamina back, but you're not covered.",

  // arena
  "arena.turn": "Turn", "arena.of": "of {n}", "arena.ko": "K.O.", "arena.end": "End", "arena.vs": "VS",
  "arena.toMove": "To move", "arena.you": "You", "arena.house": "House", "arena.ghost": "Ghost", "arena.ghostOf": "{name}'s ghost",
  "arena.replay": "Replay", "arena.playing": "Playing…", "arena.replayHint": "Replay shows the last two turns",
  "arena.waitingBell": "Waiting for the bell", "arena.opens": "{name} opens",
  "arena.yourMove": "Your move", "arena.nameMove": "{name}'s move", "arena.ropes": "ropes",
  "arena.health": "{name} health",
  "chip.guard": "Guard", "chip.counter": "Counter", "chip.open": "Open", "chip.tied": "Tied up", "chip.ropes": "Ropes",
  "chip.guard.t": "Covered until their next turn", "chip.counter.t": "Their next hit lands 50% harder",
  "chip.open.t": "Threw a heavy: the next hit on them lands +6", "chip.tied.t": "Can't step back on their next turn",
  "chip.ropes.t": "On the ropes: hits land +4 and there's no stepping back",
  "banner.counter": "Counter!", "banner.guardBroken": "Guard broken", "banner.guarded": "Guarded",
  "banner.counterReady": "Counter ready", "banner.flow": "Two in a row",
  "result.ko": "K.O.!", "result.towel": "Towel!", "result.forfeit": "Forfeit", "result.decision": "Decision", "result.draw": "Draw",

  // narration
  "nar.advance": "{me} steps in.", "nar.retreat": "{me} steps back.", "nar.shove": "{me} shoves {them} back a step.",
  "nar.block": "{me} covers up.", "nar.rest": "{me} drops their hands and breathes.",
  "nar.feint.hit": "{me} shows a shot. {them} flinches, the guard drops and it costs them.",
  "nar.feint.miss": "{me} feints at nothing. {them} doesn't bite.",
  "nar.strike.guard": "{me} jabs into the guard. {dmg} gets through.", "nar.strike": "{me} lands a clean strike.",
  "nar.heavy.guard": "{me} unloads into the guard. {them} eats it on the arms and sees the opening.",
  "nar.heavy": "{me} lands a heavy one.", "nar.grapple": "{me} ties {them} up.", "nar.grapple.break": "{me} walks through the guard and ties {them} up.",
  "nar.combo": "{combo}!",

  // planner
  "plan.yourMove": "Your move", "plan.stamina": "{n} stamina", "plan.apart": "{n} squares apart", "plan.apart1": "1 square apart",
  "plan.opener": "1 action (you opened)", "plan.count": "{n}/{max} actions",
  "why.reach": "too far", "why.stamina": "no stamina", "why.blocked_square": "too close", "why.ropes": "on the ropes",
  "why.tied": "tied up", "why.pinned": "they're on the ropes", "why.turn_over": "turn's full", "why.no_heavy_twice": "one heavy a turn",
  "eff.dmg": "{n} dmg", "eff.breaks": "breaks guard", "eff.nothing": "no effect", "eff.pushBreak": "push + break", "eff.push": "push back",
  "eff.ties": "ties up", "eff.cover": "cover up", "eff.breath": "+3⚡", "eff.closer": "closer", "eff.away": "away",
  "bit.damage": "{n} damage", "bit.guard": "into the guard", "bit.ropes": "+4 on the ropes", "bit.open": "+6, they were open",
  "bit.flow": "second hit bonus", "bit.counter": "counter", "bit.finisher": "finisher", "bit.counterReady": "gives them a counter",
  "bit.leavesOpen": "leaves you open", "bit.tied": "they can't step back next turn", "bit.drained": "they lose 2 stamina",
  "plan.pick": "Pick an action. Faded fighters in the ring show where you'll both end up.",
  "plan.threat": "Then the most {name} can hit you for is {n} ({plan}).", "plan.noThreat": "Then {name} can't hit you next turn.",
  "plan.undo": "Undo", "plan.moving": "Moving…", "plan.pickFirst": "Pick an action", "plan.commit": "Make your move", "plan.endHere": "End turn here",
  "plan.secret": "+6: something about that sequence. Land it to find out.",

  // waiting
  "wait.toMove": "{name} to move",
  "wait.text": "Their move plays out right here in the ring. Meanwhile, look at the ring from their side.",
  "wait.notify": "You'll get a notification when they move.",
  "wait.forfeitSoon": "No move within {time} and you can claim the win.", "wait.claim": "Claim win by forfeit", "wait.claiming": "Claiming…",
  "wait.ghost": "Your ghost is fighting this one", "wait.ghostText": "It plays the way you do. You'll see the result in your morning report.",

  // coach
  "coach.title": "Coach",
  "coach.start": "You start four squares apart. Strikes reach 2, heavies and grapples need you right next to them. Whoever steps into range first usually gets hit first.",
  "coach.guardClose": "They're covering up. Strikes and heavies barely get through a guard, but a grapple, a shove or a feint breaks it.",
  "coach.guardFar": "They're guarding. A feint breaks the guard from two squares away and costs them 2 stamina.",
  "coach.open": "They threw a heavy and they're open: your next hit lands +6.",
  "coach.counter": "You have a counter: your next hit lands 50% harder. Use it this turn or lose it.",
  "coach.theyRopes": "They're on the ropes: every hit lands +4 and they can't step back.",
  "coach.meRopes": "You're on the ropes: hits on you land +4 and you can't step back. Step in or shove them to get off.",
  "coach.tired": "Low on stamina. Guard ends your turn and gives 1 back; Breathe gives 3 but leaves you uncovered.",
  "coach.close": "Up close and they're not covering. Grapple + Heavy is a big turn, but a heavy leaves you open.",
  "coach.default": "Before you commit, read the line under the buttons: it's the most they can hit you back for.",

  // fighters page
  "fighters.title": "Fighters", "fighters.sub": "Everyone in the club. Find someone, look at their record, call them out.",
  "fighters.searchLabel": "Search by handle or name", "fighters.placeholder": "Start typing…", "fighters.search": "Search", "fighters.clear": "Clear",
  "fighters.around": "Around now", "fighters.top": "Most respected", "fighters.matching": "Matching “{q}”",
  "fighters.noMatch": "Nobody by that handle or name. Check the spelling, or invite them to join.",
  "fighters.empty": "You're the first one here. Invite your friends.",
  "fighters.challenge": "Challenge", "fighters.quick": "Quick fight", "fighters.noOne": "No fighter matches that.",
  "fighters.profileOf": "{name}'s profile", "fighters.aroundNow": "Around now",

  // call out
  "callout.title": "Call someone out", "callout.label": "Who? Type a handle or a name", "callout.placeholder": "@handle or name",
  "callout.send": "Send challenge", "callout.sending": "Sending…", "callout.browse": "Browse every fighter",

  // settings
  "set.title": "Settings", "set.name": "Your name", "set.nameLabel": "Shown instead of @{handle} (your handle never changes)",
  "set.face": "Your face", "set.faceText": "Scars and a legend's crown still show up on whichever face you pick.", "set.faceN": "Face {n}",
  "set.lang": "Language", "set.langLabel": "Game language", "set.email": "Email",
  "set.emailText": "Email me when it's my move, someone challenges me, or a fight ends. At most one email per fight per hour.",
  "set.emailOff": "Email isn't switched on for this club yet. Your choice is saved for when it is.",
  "set.save": "Save", "set.saving": "Saving…", "set.device": "On this device", "set.partial": "Some screens are still in English.",
} as const;

export type Key = keyof typeof en;
type Dict = Record<Key, string>;

const fr: Dict = {
  "nav.fighters": "Combattants", "nav.fights": "Combats", "nav.gym": "Salle", "nav.intel": "Renseignements", "nav.lore": "Légende",
  "nav.loadout": "Équipement", "nav.chapter": "Chapitre", "nav.assignment": "Mission", "nav.rankings": "Classement",
  "nav.settings": "Réglages", "nav.signOut": "Se déconnecter", "nav.signIn": "Se connecter", "nav.join": "Rejoindre",

  "act.advance": "Avancer", "act.retreat": "Reculer", "act.strike": "Direct", "act.heavy": "Lourd", "act.grapple": "Saisie",
  "act.feint": "Feinte", "act.shove": "Poussée", "act.block": "Garde", "act.rest": "Souffler",
  "blurb.advance": "Avance d'une case.",
  "blurb.retreat": "Recule d'une case. Impossible dans les cordes ou quand tu es saisi.",
  "blurb.strike": "Porte à deux cases. Une garde en absorbe l'essentiel.",
  "blurb.heavy": "Au contact. Énorme, mais une garde l'absorbe et lui donne une contre-attaque, et tu restes ouvert jusqu'à ton prochain tour.",
  "blurb.grapple": "Au contact. Passe la garde, la brise et l'immobilise : il ne peut pas reculer au prochain tour.",
  "blurb.feint": "Porte à deux cases. S'il est en garde, la garde tombe et il perd 2 d'endurance.",
  "blurb.shove": "Au contact. Le repousse d'une case vers les cordes, et sa garde tombe.",
  "blurb.block": "Termine ton tour. Tu te couvres jusqu'à ton prochain tour et tu récupères (+1 endurance).",
  "blurb.rest": "Termine ton tour. Récupère 3 d'endurance, mais tu n'es pas couvert.",

  "arena.turn": "Tour", "arena.of": "sur {n}", "arena.ko": "K.O.", "arena.end": "Fin", "arena.vs": "VS",
  "arena.toMove": "À jouer", "arena.you": "Toi", "arena.house": "Maison", "arena.ghost": "Fantôme", "arena.ghostOf": "Fantôme de {name}",
  "arena.replay": "Revoir", "arena.playing": "Lecture…", "arena.replayHint": "Revoir montre les deux derniers tours",
  "arena.waitingBell": "En attente de la cloche", "arena.opens": "{name} commence",
  "arena.yourMove": "Ton coup", "arena.nameMove": "Coup de {name}", "arena.ropes": "cordes",
  "arena.health": "Vie de {name}",
  "chip.guard": "Garde", "chip.counter": "Contre", "chip.open": "Ouvert", "chip.tied": "Saisi", "chip.ropes": "Cordes",
  "chip.guard.t": "Couvert jusqu'à son prochain tour", "chip.counter.t": "Son prochain coup frappe 50 % plus fort",
  "chip.open.t": "A lancé un coup lourd : le prochain coup sur lui fait +6", "chip.tied.t": "Ne peut pas reculer au prochain tour",
  "chip.ropes.t": "Dans les cordes : les coups font +4 et impossible de reculer",
  "banner.counter": "Contre !", "banner.guardBroken": "Garde brisée", "banner.guarded": "Paré",
  "banner.counterReady": "Contre prêt", "banner.flow": "Deux d'affilée",
  "result.ko": "K.O. !", "result.towel": "Abandon !", "result.forfeit": "Forfait", "result.decision": "Décision", "result.draw": "Nul",

  "nar.advance": "{me} avance.", "nar.retreat": "{me} recule.", "nar.shove": "{me} repousse {them} d'un pas.",
  "nar.block": "{me} se couvre.", "nar.rest": "{me} baisse les mains et souffle.",
  "nar.feint.hit": "{me} montre un coup. {them} sursaute, la garde tombe et ça lui coûte.",
  "nar.feint.miss": "{me} feinte dans le vide. {them} ne mord pas.",
  "nar.strike.guard": "{me} frappe dans la garde. {dmg} passe.", "nar.strike": "{me} place un direct net.",
  "nar.heavy.guard": "{me} se lâche dans la garde. {them} encaisse sur les bras et voit l'ouverture.",
  "nar.heavy": "{me} place un coup lourd.", "nar.grapple": "{me} saisit {them}.", "nar.grapple.break": "{me} passe la garde et saisit {them}.",
  "nar.combo": "{combo} !",

  "plan.yourMove": "Ton coup", "plan.stamina": "{n} d'endurance", "plan.apart": "{n} cases d'écart", "plan.apart1": "1 case d'écart",
  "plan.opener": "1 action (tu as commencé)", "plan.count": "{n}/{max} actions",
  "why.reach": "trop loin", "why.stamina": "pas d'endurance", "why.blocked_square": "trop près", "why.ropes": "dans les cordes",
  "why.tied": "saisi", "why.pinned": "il est dans les cordes", "why.turn_over": "tour complet", "why.no_heavy_twice": "un lourd par tour",
  "eff.dmg": "{n} dég.", "eff.breaks": "brise la garde", "eff.nothing": "aucun effet", "eff.pushBreak": "pousse + brise", "eff.push": "repousse",
  "eff.ties": "saisit", "eff.cover": "se couvre", "eff.breath": "+3⚡", "eff.closer": "plus près", "eff.away": "plus loin",
  "bit.damage": "{n} dégâts", "bit.guard": "dans la garde", "bit.ropes": "+4 dans les cordes", "bit.open": "+6, il était ouvert",
  "bit.flow": "bonus deuxième coup", "bit.counter": "contre", "bit.finisher": "finisseur", "bit.counterReady": "lui donne un contre",
  "bit.leavesOpen": "te laisse ouvert", "bit.tied": "il ne pourra pas reculer", "bit.drained": "il perd 2 d'endurance",
  "plan.pick": "Choisis une action. Les combattants estompés montrent où vous serez tous les deux.",
  "plan.threat": "Ensuite, {name} peut te frapper pour {n} au maximum ({plan}).", "plan.noThreat": "Ensuite, {name} ne pourra pas te toucher.",
  "plan.undo": "Annuler", "plan.moving": "Envoi…", "plan.pickFirst": "Choisis une action", "plan.commit": "Jouer ce coup", "plan.endHere": "Finir le tour ici",
  "plan.secret": "+6 : cet enchaînement a quelque chose de spécial. Place-le pour le découvrir.",

  "wait.toMove": "À {name} de jouer",
  "wait.text": "Son coup se jouera ici, dans le ring. En attendant, regarde le ring de son point de vue.",
  "wait.notify": "Tu recevras une notification quand il jouera.",
  "wait.forfeitSoon": "Sans coup dans les {time}, tu pourras réclamer la victoire.", "wait.claim": "Réclamer la victoire par forfait", "wait.claiming": "Réclamation…",
  "wait.ghost": "Ton fantôme se bat pour toi", "wait.ghostText": "Il joue comme toi. Tu verras le résultat dans ton rapport du matin.",

  "coach.title": "Coach",
  "coach.start": "Vous commencez à quatre cases. Le direct porte à 2, le lourd et la saisie exigent le contact. Celui qui entre à portée le premier se fait souvent toucher le premier.",
  "coach.guardClose": "Il se couvre. Directs et lourds passent à peine la garde, mais une saisie, une poussée ou une feinte la brise.",
  "coach.guardFar": "Il est en garde. Une feinte brise la garde à deux cases et lui coûte 2 d'endurance.",
  "coach.open": "Il a lancé un lourd et il est ouvert : ton prochain coup fait +6.",
  "coach.counter": "Tu as un contre : ton prochain coup frappe 50 % plus fort. Utilise-le ce tour ou perds-le.",
  "coach.theyRopes": "Il est dans les cordes : chaque coup fait +4 et il ne peut pas reculer.",
  "coach.meRopes": "Tu es dans les cordes : les coups sur toi font +4 et tu ne peux pas reculer. Avance ou repousse-le pour en sortir.",
  "coach.tired": "Peu d'endurance. La garde termine ton tour et rend 1 ; Souffler rend 3 mais tu restes découvert.",
  "coach.close": "Au contact et il ne se couvre pas. Saisie + Lourd fait un gros tour, mais le lourd te laisse ouvert.",
  "coach.default": "Avant de jouer, lis la ligne sous les boutons : c'est le maximum qu'il peut te rendre.",

  "fighters.title": "Combattants", "fighters.sub": "Tout le club. Trouve quelqu'un, regarde son palmarès, défie-le.",
  "fighters.searchLabel": "Chercher par pseudo ou nom", "fighters.placeholder": "Commence à taper…", "fighters.search": "Chercher", "fighters.clear": "Effacer",
  "fighters.around": "En ligne", "fighters.top": "Les plus respectés", "fighters.matching": "Résultats pour « {q} »",
  "fighters.noMatch": "Personne avec ce pseudo ou ce nom. Vérifie l'orthographe, ou invite-le.",
  "fighters.empty": "Tu es le premier ici. Invite tes amis.",
  "fighters.challenge": "Défier", "fighters.quick": "Combat rapide", "fighters.noOne": "Aucun combattant ne correspond.",
  "fighters.profileOf": "Profil de {name}", "fighters.aroundNow": "En ligne",

  "callout.title": "Défier quelqu'un", "callout.label": "Qui ? Tape un pseudo ou un nom", "callout.placeholder": "@pseudo ou nom",
  "callout.send": "Envoyer le défi", "callout.sending": "Envoi…", "callout.browse": "Voir tous les combattants",

  "set.title": "Réglages", "set.name": "Ton nom", "set.nameLabel": "Affiché à la place de @{handle} (ton pseudo ne change jamais)",
  "set.face": "Ton visage", "set.faceText": "Les cicatrices et la couronne de légende restent visibles, quel que soit le visage.", "set.faceN": "Visage {n}",
  "set.lang": "Langue", "set.langLabel": "Langue du jeu", "set.email": "E-mail",
  "set.emailText": "M'envoyer un e-mail quand c'est mon tour, qu'on me défie ou qu'un combat se termine. Au plus un e-mail par combat et par heure.",
  "set.emailOff": "L'e-mail n'est pas encore activé pour ce club. Ton choix est gardé pour plus tard.",
  "set.save": "Enregistrer", "set.saving": "Enregistrement…", "set.device": "Sur cet appareil", "set.partial": "Certains écrans sont encore en anglais.",
};

const ar: Dict = {
  "nav.fighters": "المقاتلون", "nav.fights": "النزالات", "nav.gym": "القاعة", "nav.intel": "المعلومات", "nav.lore": "الحكاية",
  "nav.loadout": "المهارات", "nav.chapter": "الفرع", "nav.assignment": "المهمة", "nav.rankings": "الترتيب",
  "nav.settings": "الإعدادات", "nav.signOut": "تسجيل الخروج", "nav.signIn": "تسجيل الدخول", "nav.join": "انضم",

  "act.advance": "تقدّم", "act.retreat": "تراجع", "act.strike": "لكمة", "act.heavy": "ضربة قوية", "act.grapple": "مسكة",
  "act.feint": "خدعة", "act.shove": "دفعة", "act.block": "دفاع", "act.rest": "تنفّس",
  "blurb.advance": "تقدّم مربعًا واحدًا.",
  "blurb.retreat": "تراجع مربعًا واحدًا. غير ممكن عند الحبال أو وأنت ممسوك.",
  "blurb.strike": "تصل إلى مربعين. الدفاع يمتص معظمها.",
  "blurb.heavy": "من قريب. قوية جدًا، لكن الدفاع يمتصها ويمنحه هجمة مضادة، وتبقى مكشوفًا حتى دورك التالي.",
  "blurb.grapple": "من قريب. تخترق الدفاع وتكسره وتقيّده: لا يستطيع التراجع في دوره التالي.",
  "blurb.feint": "تصل إلى مربعين. إن كان في وضع الدفاع يسقط دفاعه ويخسر 2 من الطاقة.",
  "blurb.shove": "من قريب. تدفعه مربعًا نحو الحبال ويسقط دفاعه.",
  "blurb.block": "تنهي دورك. تحمي نفسك حتى دورك التالي وتستعيد أنفاسك (+1 طاقة).",
  "blurb.rest": "تنهي دورك. تستعيد 3 من الطاقة لكنك بلا حماية.",

  "arena.turn": "الدور", "arena.of": "من {n}", "arena.ko": "ضربة قاضية", "arena.end": "النهاية", "arena.vs": "ضد",
  "arena.toMove": "دوره", "arena.you": "أنت", "arena.house": "البيت", "arena.ghost": "شبح", "arena.ghostOf": "شبح {name}",
  "arena.replay": "إعادة", "arena.playing": "جارٍ العرض…", "arena.replayHint": "الإعادة تعرض آخر دورين",
  "arena.waitingBell": "بانتظار الجرس", "arena.opens": "{name} يبدأ",
  "arena.yourMove": "حركتك", "arena.nameMove": "حركة {name}", "arena.ropes": "الحبال",
  "arena.health": "صحة {name}",
  "chip.guard": "دفاع", "chip.counter": "مضادة", "chip.open": "مكشوف", "chip.tied": "ممسوك", "chip.ropes": "الحبال",
  "chip.guard.t": "محمي حتى دوره التالي", "chip.counter.t": "ضربته التالية أقوى بـ 50%",
  "chip.open.t": "رمى ضربة قوية: الضربة التالية عليه +6", "chip.tied.t": "لا يستطيع التراجع في دوره التالي",
  "chip.ropes.t": "عند الحبال: الضربات +4 ولا مجال للتراجع",
  "banner.counter": "مضادة!", "banner.guardBroken": "الدفاع انكسر", "banner.guarded": "تم الصد",
  "banner.counterReady": "المضادة جاهزة", "banner.flow": "ضربتان متتاليتان",
  "result.ko": "ضربة قاضية!", "result.towel": "انسحاب!", "result.forfeit": "خسارة بالغياب", "result.decision": "قرار الحكام", "result.draw": "تعادل",

  "nar.advance": "{me} يتقدّم.", "nar.retreat": "{me} يتراجع.", "nar.shove": "{me} يدفع {them} خطوة إلى الوراء.",
  "nar.block": "{me} يحمي نفسه.", "nar.rest": "{me} يُنزل يديه ويتنفّس.",
  "nar.feint.hit": "{me} يوهم بضربة. {them} يرتبك، يسقط دفاعه ويدفع الثمن.",
  "nar.feint.miss": "{me} يخادع في الفراغ. {them} لا ينخدع.",
  "nar.strike.guard": "{me} يلكم في الدفاع. يمرّ {dmg} فقط.", "nar.strike": "{me} يصيب بلكمة نظيفة.",
  "nar.heavy.guard": "{me} يفرغ قوته في الدفاع. {them} يتلقاها على ذراعيه ويرى الفرصة.",
  "nar.heavy": "{me} يصيب بضربة قوية.", "nar.grapple": "{me} يمسك {them}.", "nar.grapple.break": "{me} يخترق الدفاع ويمسك {them}.",
  "nar.combo": "{combo}!",

  "plan.yourMove": "حركتك", "plan.stamina": "طاقة {n}", "plan.apart": "{n} مربعات بينكما", "plan.apart1": "مربع واحد بينكما",
  "plan.opener": "حركة واحدة (أنت بدأت)", "plan.count": "{n}/{max} حركات",
  "why.reach": "بعيد جدًا", "why.stamina": "لا طاقة", "why.blocked_square": "قريب جدًا", "why.ropes": "عند الحبال",
  "why.tied": "ممسوك", "why.pinned": "هو عند الحبال", "why.turn_over": "الدور ممتلئ", "why.no_heavy_twice": "ضربة قوية واحدة في الدور",
  "eff.dmg": "{n} ضرر", "eff.breaks": "يكسر الدفاع", "eff.nothing": "بلا أثر", "eff.pushBreak": "دفع + كسر", "eff.push": "يدفعه",
  "eff.ties": "يقيّده", "eff.cover": "يحمي", "eff.breath": "+3⚡", "eff.closer": "أقرب", "eff.away": "أبعد",
  "bit.damage": "{n} ضرر", "bit.guard": "في الدفاع", "bit.ropes": "+4 عند الحبال", "bit.open": "+6، كان مكشوفًا",
  "bit.flow": "مكافأة الضربة الثانية", "bit.counter": "مضادة", "bit.finisher": "المُجهِز", "bit.counterReady": "يمنحه مضادة",
  "bit.leavesOpen": "يتركك مكشوفًا", "bit.tied": "لن يستطيع التراجع", "bit.drained": "يخسر 2 من الطاقة",
  "plan.pick": "اختر حركة. المقاتلون الباهتون في الحلبة يبيّنون أين ستكونان.",
  "plan.threat": "بعدها أقصى ما يستطيع {name} إصابتك به هو {n} ({plan}).", "plan.noThreat": "بعدها لن يستطيع {name} إصابتك.",
  "plan.undo": "تراجع", "plan.moving": "جارٍ الإرسال…", "plan.pickFirst": "اختر حركة", "plan.commit": "نفّذ حركتك", "plan.endHere": "أنهِ الدور هنا",
  "plan.secret": "+6: في هذا التسلسل شيء مميز. نفّذه لتكتشفه.",

  "wait.toMove": "دور {name}",
  "wait.text": "حركته ستُعرض هنا في الحلبة. في الأثناء، انظر إلى الحلبة من جهته.",
  "wait.notify": "سيصلك إشعار عندما يتحرك.",
  "wait.forfeitSoon": "إن لم يتحرك خلال {time} يمكنك المطالبة بالفوز.", "wait.claim": "طالب بالفوز بالغياب", "wait.claiming": "جارٍ الطلب…",
  "wait.ghost": "شبحك يقاتل في هذا النزال", "wait.ghostText": "يلعب بطريقتك. سترى النتيجة في تقرير الصباح.",

  "coach.title": "المدرّب",
  "coach.start": "تبدآن على بعد أربعة مربعات. اللكمة تصل إلى مربعين، والضربة القوية والمسكة تحتاجان أن تكون ملاصقًا له. من يدخل المدى أولًا يُضرب أولًا غالبًا.",
  "coach.guardClose": "إنه يحمي نفسه. اللكمات والضربات القوية بالكاد تخترق الدفاع، لكن المسكة أو الدفعة أو الخدعة تكسره.",
  "coach.guardFar": "إنه في وضع الدفاع. الخدعة تكسر الدفاع من مربعين وتكلفه 2 من الطاقة.",
  "coach.open": "رمى ضربة قوية وهو مكشوف: ضربتك التالية +6.",
  "coach.counter": "لديك مضادة: ضربتك التالية أقوى بـ 50%. استعملها في هذا الدور أو تضيع.",
  "coach.theyRopes": "إنه عند الحبال: كل ضربة +4 ولا يستطيع التراجع.",
  "coach.meRopes": "أنت عند الحبال: الضربات عليك +4 ولا تستطيع التراجع. تقدّم أو ادفعه لتخرج.",
  "coach.tired": "طاقتك منخفضة. الدفاع ينهي دورك ويعيد 1، والتنفّس يعيد 3 لكنه يتركك بلا حماية.",
  "coach.close": "أنت ملاصق له وهو لا يحمي نفسه. مسكة + ضربة قوية دور كبير، لكن الضربة القوية تتركك مكشوفًا.",
  "coach.default": "قبل أن تنفّذ، اقرأ السطر تحت الأزرار: إنه أقصى ما يمكنه أن يردّ به.",

  "fighters.title": "المقاتلون", "fighters.sub": "كل أعضاء النادي. ابحث عن أحدهم، انظر إلى سجله، وتحدَّه.",
  "fighters.searchLabel": "ابحث بالاسم المستعار أو الاسم", "fighters.placeholder": "ابدأ الكتابة…", "fighters.search": "بحث", "fighters.clear": "مسح",
  "fighters.around": "متصلون الآن", "fighters.top": "الأكثر احترامًا", "fighters.matching": "نتائج «{q}»",
  "fighters.noMatch": "لا أحد بهذا الاسم. تحقق من الكتابة، أو ادعُه للانضمام.",
  "fighters.empty": "أنت الأول هنا. ادعُ أصدقاءك.",
  "fighters.challenge": "تحدٍّ", "fighters.quick": "نزال سريع", "fighters.noOne": "لا يوجد مقاتل مطابق.",
  "fighters.profileOf": "ملف {name}", "fighters.aroundNow": "متصل الآن",

  "callout.title": "تحدَّ أحدًا", "callout.label": "من؟ اكتب اسمًا مستعارًا أو اسمًا", "callout.placeholder": "@الاسم أو الاسم",
  "callout.send": "أرسل التحدي", "callout.sending": "جارٍ الإرسال…", "callout.browse": "تصفّح كل المقاتلين",

  "set.title": "الإعدادات", "set.name": "اسمك", "set.nameLabel": "يظهر بدل @{handle} (اسمك المستعار لا يتغير أبدًا)",
  "set.face": "وجهك", "set.faceText": "الندوب وتاج الأسطورة يظهران على أي وجه تختاره.", "set.faceN": "الوجه {n}",
  "set.lang": "اللغة", "set.langLabel": "لغة اللعبة", "set.email": "البريد الإلكتروني",
  "set.emailText": "راسلني عندما يحين دوري أو يتحداني أحد أو ينتهي نزال. رسالة واحدة على الأكثر لكل نزال في الساعة.",
  "set.emailOff": "البريد غير مفعّل في هذا النادي بعد. اختيارك محفوظ لوقت تفعيله.",
  "set.save": "حفظ", "set.saving": "جارٍ الحفظ…", "set.device": "على هذا الجهاز", "set.partial": "بعض الصفحات ما زالت بالإنجليزية.",
};

const DICTS: Record<Locale, Dict> = { en, fr, ar };

export function translate(locale: Locale, key: Key, vars: Record<string, string | number> = {}): string {
  const text = DICTS[locale]?.[key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}
