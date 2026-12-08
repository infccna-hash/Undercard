import type { Locale } from "./dict";

/**
 * Server messages (form errors and notes) in the viewer's language. Actions
 * across the game return English sentences; rather than thread a translator
 * through every one, the places that show them (ActionForm and friends) pass
 * them through here. Each entry matches one English message exactly; $1, $2
 * carry over the parts that vary, like a handle. Anything not listed shows as
 * it came, in English.
 */
type Entry = [en: RegExp, fr: string, ar: string];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An exact message; "{x}" marks a part that varies (a handle, a name, a number). */
const m = (en: string, fr: string, ar: string): Entry => [
  new RegExp("^" + esc(en).replace(/\\\{\w+\\\}/g, "(.+?)") + "$"),
  numbered(fr, en),
  numbered(ar, en),
];
/** Turn the {x} marks in a translation into $1, $2 in the order they appear in the English. */
function numbered(text: string, en: string) {
  const names = [...en.matchAll(/\{(\w+)\}/g)].map((x) => x[1]);
  return text.replace(/\{(\w+)\}/g, (_, n: string) => "$" + (names.indexOf(n) + 1));
}

const MESSAGES: Entry[] = [
  m("Sign in first.", "Connecte-toi d'abord.", "سجّل الدخول أولًا."),
  // sign in / join
  m("That email and password don't match.", "Cet e-mail et ce mot de passe ne correspondent pas.", "البريد الإلكتروني وكلمة المرور غير متطابقين."),
  m("That doesn't look like an email address.", "Ça ne ressemble pas à une adresse e-mail.", "هذا لا يبدو عنوان بريد إلكتروني."),
  m("Use at least 8 characters for your password.", "Utilise au moins 8 caractères pour ton mot de passe.", "استعمل 8 أحرف على الأقل لكلمة المرور."),
  m("Invite only. Ask a member for the code.", "Sur invitation uniquement. Demande le code à un membre.", "بالدعوة فقط. اطلب الرمز من أحد الأعضاء."),
  // profile and settings
  m("Handles are 3 to 20 characters: lowercase letters, numbers and underscores.", "Un pseudo fait 3 à 20 caractères : lettres minuscules, chiffres et tiret bas (_).", "الاسم المستعار من 3 إلى 20 حرفًا: أحرف لاتينية صغيرة وأرقام وشرطة سفلية (_)."),
  m("@{handle} is taken. Try another.", "@{handle} est déjà pris. Essaie autre chose.", "@{handle} مأخوذ. جرّب اسمًا آخر."),
  m("Couldn't save your profile. Try again.", "Impossible d'enregistrer ton profil. Réessaie.", "تعذّر حفظ ملفك. حاول مجددًا."),
  m("Couldn't save.", "Impossible d'enregistrer.", "تعذّر الحفظ."),
  m("Couldn't save. Try again.", "Impossible d'enregistrer. Réessaie.", "تعذّر الحفظ. حاول مجددًا."),
  m("Saved.", "Enregistré.", "تم الحفظ."),
  m("Tick the box. A vow can't be taken back.", "Coche la case. Un serment ne se reprend pas.", "ضع علامة في المربع. العهد لا يُسترجع."),
  m("Pick one of the faces.", "Choisis un des visages.", "اختر أحد الوجوه."),
  m("Pick a language.", "Choisis une langue.", "اختر لغة."),
  m("Pick one of the fighting styles.", "Choisis un des styles de combat.", "اختر أحد أساليب القتال."),
  // challenges
  m("No fighter goes by @{handle}.", "Aucun combattant ne s'appelle @{handle}.", "لا يوجد مقاتل باسم @{handle}."),
  m("You can't call yourself out.", "Tu ne peux pas te défier toi-même.", "لا يمكنك تحدي نفسك."),
  m("{name} only spars in The Basement. Head to the gym to fight them.", "{name} ne s'entraîne qu'au Sous-sol. Va au Sous-sol pour l'affronter.", "{name} لا يتدرب إلا في القبو. اذهب إلى القبو لمنازلته."),
  m("You already have an open fight with @{handle}.", "Tu as déjà un combat en cours avec @{handle}.", "لديك نزال مفتوح مع @{handle} بالفعل."),
  m("Couldn't send the challenge. Try again.", "Impossible d'envoyer le défi. Réessaie.", "تعذّر إرسال التحدي. حاول مجددًا."),
  m("That challenge isn't addressed to you.", "Ce défi ne t'est pas adressé.", "هذا التحدي ليس موجّهًا إليك."),
  m("That challenge is no longer open.", "Ce défi n'est plus ouvert.", "هذا التحدي لم يعد مفتوحًا."),
  m("That blitz fight went cold. Call them out again.", "Ce combat blitz s'est refroidi. Défie-le à nouveau.", "برد نزال البليتز هذا. تحدَّه من جديد."),
  m("That challenge has expired. Call them out yourself.", "Ce défi a expiré. Défie-le toi-même.", "انتهت صلاحية هذا التحدي. تحدَّه أنت."),
  m("The challenger's profile is gone.", "Le profil du challenger n'existe plus.", "ملف المتحدي لم يعد موجودًا."),
  m("You can't do that to this challenge.", "Tu ne peux pas faire ça avec ce défi.", "لا يمكنك فعل ذلك بهذا التحدي."),
  // moves
  m("Pick one or two actions.", "Choisis une ou deux actions.", "اختر حركة أو حركتين."),
  m("You can't set a trap for that.", "Tu ne peux pas tendre de piège pour ça.", "لا يمكنك نصب فخ لذلك."),
  m("Fight not found.", "Combat introuvable.", "النزال غير موجود."),
  m("You're not in this fight.", "Tu ne participes pas à ce combat.", "لست طرفًا في هذا النزال."),
  m("This fight isn't live.", "Ce combat n'est pas en cours.", "هذا النزال ليس جاريًا."),
  m("Your ghost fights this one on its own.", "Ton fantôme se bat seul dans celui-ci.", "شبحك ينازل في هذا وحده."),
  m("It's not your move. Wait for them.", "Ce n'est pas à toi de jouer. Attends-le.", "ليس دورك. انتظره."),
  m("You've already used your trap this fight.", "Tu as déjà utilisé ton piège dans ce combat.", "استعملت فخك في هذا النزال بالفعل."),
  m("You've already moved this turn.", "Tu as déjà joué ce tour.", "لعبت هذا الدور بالفعل."),
  m("Couldn't make your move. Try again.", "Impossible de jouer ton coup. Réessaie.", "تعذّر تنفيذ حركتك. حاول مجددًا."),
  m("They're already down.", "Il est déjà au tapis.", "إنه على الأرض بالفعل."),
  m("You can't fight your own ghost. Yet.", "Tu ne peux pas affronter ton propre fantôme. Pas encore.", "لا يمكنك منازلة شبحك. ليس بعد."),
  m("That's a real fighter. Call them out, or fight their ghost.", "C'est un vrai combattant. Défie-le, ou affronte son fantôme.", "هذا مقاتل حقيقي. تحدَّه، أو نازل شبحه."),
  m("The door is closed. It isn't the Hour.", "La porte est fermée. Ce n'est pas l'Heure.", "الباب مغلق. ليست هذه الساعة."),
  m("The championship is fought against the Keeper.", "Le championnat se dispute contre le Gardien.", "البطولة تُخاض ضد الحارس."),
  m("House fighters don't leave ghosts.", "Les combattants maison ne laissent pas de fantôme.", "مقاتلو البيت لا يتركون أشباحًا."),
  m("Couldn't start the fight. Try again.", "Impossible de lancer le combat. Réessaie.", "تعذّر بدء النزال. حاول مجددًا."),
  m("You can't do that here.", "Tu ne peux pas faire ça ici.", "لا يمكنك فعل ذلك هنا."),
  m("Only practice fights can be walked away from.", "On ne peut abandonner que les combats d'entraînement.", "لا يمكن الانسحاب إلا من نزالات التدريب."),
  m("This fight already ended.", "Ce combat est déjà terminé.", "انتهى هذا النزال بالفعل."),
  m("You've already locked in this exchange.", "Tu as déjà validé cet échange.", "ثبّت هذا التبادل بالفعل."),
  m("Couldn't lock in. Try again.", "Impossible de valider. Réessaie.", "تعذّر التثبيت. حاول مجددًا."),
  m("Nothing to time out.", "Rien à faire expirer.", "لا شيء لإنهاء وقته."),
  m("There's still time on the clock.", "Il reste du temps au chrono.", "ما زال هناك وقت على الساعة."),
  m("Couldn't play the turn. Try again.", "Impossible de jouer le tour. Réessaie.", "تعذّر لعب الدور. حاول مجددًا."),
  m("You can't claim this fight.", "Tu ne peux pas réclamer ce combat.", "لا يمكنك المطالبة بهذا النزال."),
  m("Practice fights answer straight away.", "Les combats d'entraînement répondent tout de suite.", "نزالات التدريب تردّ فورًا."),
  m("In a blitz fight the clock plays a turn for them instead.", "Dans un combat blitz, c'est le chrono qui joue un tour à sa place.", "في نزال البليتز تلعب الساعة دورًا بدلًا منه."),
  m("Lock in your own turn first.", "Valide d'abord ton propre tour.", "ثبّت دورك أولًا."),
  m("They've locked in. It's playing out.", "Il a validé. Le tour se joue.", "لقد ثبّت دوره. الدور قيد اللعب."),
  m("It's your move. Make it, then wait for them.", "C'est à toi de jouer. Joue, puis attends-le.", "إنه دورك. العب ثم انتظره."),
  m("They still have time to answer.", "Il a encore le temps de répondre.", "ما زال لديه وقت للرد."),
  // the wall and the locker room
  m("Posted.", "Publié.", "تم النشر."),
  m("Restored.", "Rétabli.", "تمت الاستعادة."),
  m("Done.", "C'est fait.", "تم."),
  m("Reported. They won't know it was you.", "Signalé. Il ne saura pas que c'était toi.", "تم الإبلاغ. لن يعرف أنك أنت."),
  m("Couldn't post it. Try again.", "Impossible de le publier. Réessaie.", "تعذّر النشر. حاول مجددًا."),
  m("Couldn't send it. Try again.", "Impossible de l'envoyer. Réessaie.", "تعذّر الإرسال. حاول مجددًا."),
  m("Couldn't send that.", "Impossible d'envoyer ça.", "تعذّر إرسال ذلك."),
  m("Couldn't send the report. Try again.", "Impossible d'envoyer le signalement. Réessaie.", "تعذّر إرسال البلاغ. حاول مجددًا."),
  m("It's already gone.", "C'est déjà supprimé.", "حُذف بالفعل."),
  m("Moderators only.", "Réservé aux modérateurs.", "للمشرفين فقط."),
  m("Pick a reaction.", "Choisis une réaction.", "اختر تفاعلًا."),
  m("That comment is gone.", "Ce commentaire n'existe plus.", "هذا التعليق لم يعد موجودًا."),
  m("That isn't yours.", "Ce n'est pas à toi.", "هذا ليس لك."),
  m("That post is gone.", "Ce message n'existe plus.", "هذا المنشور لم يعد موجودًا."),
  m("That's your own.", "C'est le tien.", "هذا منشورك."),
  m("You can't comment there.", "Tu ne peux pas commenter ici.", "لا يمكنك التعليق هنا."),
  m("You've already reported it.", "Tu l'as déjà signalé.", "أبلغت عنه بالفعل."),
  m("Unknown action.", "Action inconnue.", "إجراء غير معروف."),
  m("Unknown target.", "Cible inconnue.", "هدف غير معروف."),
  m("Say something first.", "Écris d'abord quelque chose.", "اكتب شيئًا أولًا."),
  m("Keep it under {n} characters.", "Reste sous les {n} caractères.", "لا تتجاوز {n} حرفًا."),
  m("Links stay out of the locker room.", "Pas de liens ici.", "لا روابط هنا."),
  m("No email addresses in here.", "Pas d'adresses e-mail ici.", "لا عناوين بريد إلكتروني هنا."),
  m("No phone numbers in here.", "Pas de numéros de téléphone ici.", "لا أرقام هواتف هنا."),
  m("Deals and payments stay off the chat.", "Pas d'affaires ni de paiements ici.", "لا صفقات ولا مدفوعات هنا."),
  // reports and blocks
  m("Pick what the report is about.", "Choisis le motif du signalement.", "اختر موضوع البلاغ."),
  m("You can't report yourself.", "Tu ne peux pas te signaler toi-même.", "لا يمكنك الإبلاغ عن نفسك."),
  m("You can't block yourself.", "Tu ne peux pas te bloquer toi-même.", "لا يمكنك حظر نفسك."),
  m("You can't block that fighter.", "Tu ne peux pas bloquer ce combattant.", "لا يمكنك حظر هذا المقاتل."),
];

/** The message in the viewer's language, or as it came if it isn't one we know. */
export function localizeMessage(locale: Locale, msg: string): string {
  if (locale === "en" || !msg) return msg;
  for (const [re, fr, ar] of MESSAGES) {
    if (re.test(msg)) return msg.replace(re, locale === "fr" ? fr : ar);
  }
  return msg;
}
