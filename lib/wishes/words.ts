// Le lexique du filtre, en minuscules et sans accent.
// Il se lit comme une expression régulière : (a|b), ?, (?! x) « sauf si x suit », (?<!x ) « sauf si x précède ».
// ~ remplace n'importe quelles lettres.
// Les lettres étirées, masquées, coupées ou déguisées sont l'affaire de rude.ts.

const words = (...groups: string[]) => groups.join(' ').split(/\s+/);
const lines = (text: string) => text.trim().split(/\s*\n\s*/);

/** Sans ambiguïté : refusés même au milieu d'un mot, ou coupés par des espaces. Lettres doubles écrites une fois. */
export const ROOTS = words(
  'conard konard conart conase konase encule enkule salope(?!tte) salopard saloperie putain petase poufiase batard(?!i|eau)',
  'bougnoul bounioul trouduc trouduk(ul)? tagueul tageul ni(k|qu)e?ta(me|race) filsdepute mangemerde',
  'pedophil zoophil siegheil gangbang pornhub 卐',
  'fuck asshole arsehole cocksucker',
  'ch(a|e)?rmout(a|e) ch(a|e)?rm(o|u)ta sh(a|e)rm(ou|oo|o|u)t(a|e) ni(k|qu)e?(o|ou)?m(o|ou)k niky(e|i)m(a|e)k zokomok',
  'k(o|ou|e|u)s(o|ou|e|u)m(a|e|o)k na(r|h)din(a|e|o)?mo',
);

/** Refusés seulement s'ils forment un mot entier. */
export const WORDS = words(
  // Français
  'con cons connar connars konnar konnars konar connas conne connes connerie conneries cul culs pute putes puterie tepu tepus ptn ptain ptin putin salop salops salaud salauds salaude',
  'merde merdes merdeu~ merdier merdiers merdique merdiques merdouill~ ~emm?erd~ chier chiant chiante chiants chiantes chiasse chieur chieurs chieuse chieuses',
  'chiotte chiottes pisse pisses pisser pisseu~ bordel bordels foutre batar batars (e|a)n(c|k|q)(u|ou)le(s|r|z|ur|urs)? ncules? icules? enfoire enfoires enfoiree fdp ntm vtff tg ftg',
  'nique niques niquer niquez niquent niqueur niqueurs bifle bifler couillu~',
  'bite bites teub teubs zob zobs zobi chibre chibres couille couilles couillon couillons couillonne kouille kouilles burnes zizi zizis zgeg biroute baisable baisables',
  'quequette quequettes roubignoles roupettes branle branler branles branlez branleur branleurs branleuse branleuses branlette branlettes',
  'masturb~ ejacul~ sperme fellation fellations cunni cunnilingus sodomi~ partouze partouzes levrette levrettes chaudasse chaudasses',
  'orgasme orgasmes erection erections sex sexe sexes sexuel~ sextape sextoy sextoys vibromasseurs? porn porno pornos pornographi~ onlyfans xnxx xvideos youporn bandante bandantes godemich~ penis vagin vagins vulve vulves',
  'clito clitoris nichon nichons nibard nibards foufoune foufounes anus anal suceur suceurs suceuse suceuses',
  'viol viols violer violez violeur violeurs inceste pedo pedos hitler hitlerien~ fuhrer remigration nazi nazis nazie nazisme daesh daech',
  'pd pds pede pedes tapette tapettes tarlouze tarlouzes tantouze tantouzes fiotte fiottes lopette lopettes tafiole tafioles gouine gouines',
  'travelo travelos negre negres negresse negresses negro negros negrillon negrillons bicot bicots youpin youpins youpine youtre youtres',
  'bamboula bamboulas chinetoque chinetoques chintok chintoks niakoue niakoues crouille crouilles ratonnade ratonnades boukak boukaks',
  'garce garces catin catins grognasse grognasses chagasse abruti abrutis abrutie cretin cretins cretine debile debiles debilos mongol mongols mongolien~',
  'tchoins? tass?pe crevards? crevures? saligauds? bolosses?',
  // Français, collé ou écrit à la va-vite
  'ducons? conars? encul encula(i|y|de|des) nkule merd mrde m+e+r+d+e+s? p+u+te+s? put1s? suicidetoi tuetoi jte?nique ni(k|qu)ezvous',
  '(sale|gros|grosse)(cons?|conn?e|pute|merde) especedeconn?e? bandedecons fdpute vat(e|er)?fairefoutre',
  // Anglais
  'bitch bitches bitchy biatch shit shits shitty shithead shithole bullshit bastard bastards cunt cunts twat twats slut sluts slutty whore whores',
  'dickhead dickheads dickpic dickpics wank wanker wankers pussy pussies cock cocks blowjob blowjobs boob boobs boobies titties cumshot jizz',
  'dildo dildos milf nudes horny nigger niggers nigga niggas niggaz niqqa faggot faggots fag fags tranny trannies shemale shemales',
  'chink chinks gook gooks paki pakis dumbass jackass retarded rapist rapists prick pricks fck fcuk fuk fvck fuq phuk phuck kys stfu gtfo',
  // Voisins
  'puta putas puto putos mierda joder cabron cabrones gilipollas pendejo maricon puttana cazzo stronzo stronza vaffanculo minchia merda caralho culo chinga chingada',
  'scheisse arschloch fotze hurensohn wichser fick fickt ficken schlampe klootzak kurwa siktir orospu blyat блять блядь сука хуй нахуй пизда',
  // Arabe en lettres latines : 3, 5, 7 et 9 y sont des lettres
  'zebi zebbi zebbe zebb? zebb?ek zbi zeubi kelb kelba kleb klab (h|7)i?mar (h|7)mara zamel zwamel l?(k|q|9|g)(a|e)?(h|7)(b|p)(a|e) (h|7)all?ouf (kh|h|5|7)(a|e)?nzir',
  't?(k|q|9)a?(ww?(a|e)?|ou(a|e))d (k|q|9)a?lawi khara khra 5ara 5ra (y|ye|i)?n(a|e)?3(a|e)?l m(a|e)ny(a|o|ou)k miboune? khawal 5awal 3ahira 3a?tt?ay t(a|e)?7(a|e)n l(a|e)?3n(a|e)t nayek nikek nahdin na(h|r)din(a|e)k',
  '(ch|sh)armout 3ars',
  // Arabe
  'كسمك زبي زب نيك منيوك متناك خرا عاهرة طيز طيزك قواد ديوث (ال|و|وال|يا|ل|ب)?(شرموطة|شرموطه|قحبة|قحبه)',
);

/** Personne n'est à insulter pour ce qu'il est : dans les tournures, § remplace l'un de ces mots. */
export const PEOPLE = words(
  'arabes? juifs? juives? feujs? ya?houdis? noire?s? blacks? renois? musulmane?s? chretiens? chretiennes? catholiques? cathos? protestante?s? islamistes? sionistes? goys? mecreants? kouffars? koufars?',
  'blancs? blanches? babtous? toubabs? francaise?s? americaine?s? anglaise?s? allemande?s? boches? italien(ne)?s? ritals? espagnole?s? portugaise?s? belges? polonaise?s? roumaine?s? russes? ukrainien(ne)?s?',
  'algeriens? algeriennes? marocaine?s? tunisiens? tunisiennes? maghrebine?s? kabyles? berberes? turcs? turques? israelien(ne)?s? palestinien(ne)?s? syrien(ne)?s? afghane?s?',
  'africaine?s? congolaise?s? senegalaise?s? malien(ne)?s? ivoirien(ne)?s? camerounaise?s? comorien(ne)?s? asiatiques? asiats? noi(ch|che)s? chinoise?s? indien(ne)?s? pakistanaise?s?',
  'migrante?s? immigres? immigrees? refugiee?s? clandestine?s? etrangere?s? bledards? rebeus? beurs? roms? gitane?s? manouches? tsiganes? tziganes?',
  'gays? homos? homosexuel(le)?s? lesbiennes? trans transgenres? transsexuel(le)?s? travestis? lgbt[a-z]* handicapee?s? trisomiques? autistes? flics? keufs?',
);
/** La même chose en anglais, au pluriel seulement (£). */
export const PEOPLE_EN = words('jews muslims blacks arabs gays immigrants foreigners whites christians asians mexicans indians africans');

const NASTY =
  '(idiote?|imbecile|nul|nulle|moche|laide?|stupide|gogole?|triso|trizo|kon|bolos|boloss|porc|truie|chien|chienne|singe|macaque|rat|cafard' +
  '|trainee|pedale|pouffe|ordure|pourriture|raclure|enflure|dechet|clochard|cassos|attardee?|thon|boudin|vache|tas)s?';
const SIZE = '((petite?|gros|grosse|vieux|vieille|sale)s? )?';
/** « Je vais te planter » menace, « je vais te planter un sapin » promet : tout dépend de ce qui suit. */
const GIFT = '(une?|des?|du|d|les?|la|l|tes|ta|ton|vos|votre|nos|plein|deux|trois|quelques|aux?|a(?! mort))(?![a-z])';
/** « Baiser la main », « baiser ton front ». */
const HAND = '((les?|la|ta|ton|tes|vos|votre|ma|mon|mes|sur) )*(mains?|front|joues?|pieds?)';
/** D'où l'on ne saute pas. */
const EDGE = '(sous (un|le) (train|tgv|metro|rer|tram|bus|camion)|par la fenetre|dans le vide|(d un|du) (pont|toit|immeuble|balcon|\\d+e? etage))';
/** Les lieux que vise une attaque. */
const PLACE = '(au|((a|dans) )?(l|la|le|une?|mon|ma|notre|votre)) (marche|ecole|college|lycee|eglise|mosquee|synagogue|gare|train|metro|mairie|hopital|stade)';

/** Au début, ou juste après une formule : « Joyeux Noël, crève » est un ordre, « le pneu crève » n'en est pas un. */
const START = '(^|(et|puis|alors|noel|annee|fetes|soiree|tous|toutes|salut|coucou|bonjour|merci|bisous) )';
/** « Ne dis plus que tu es nulle » console, « tu es vraiment nulle » blesse. */
const DENIED = '(?<!(jamais|penser|croire|pas|plus|te (dit|disent|dise)|personne [a-z ]{0,25}dire) que )';
const VERY = '((tous|toutes|une?|des|qu|que|juste|trop|vraiment|tellement|tres|bien|si|gros|grosse|sale|et) )*';
const SWEET = '(?! (d ?(etoiles?|amour|or)|de (bibliotheque|bonheur|cadeaux|neige)|part(?![a-z])))';

/** Tournures entières, par famille. */
export const PHRASES = [
  // Insultes
  ...lines(`
    ^(ordures?|pourritures?|grosse vache|ta (race|chatte)|((je|tu|qui|on) )?suces?)$
    sales? (gros|grosses?)$
    sales? ${SIZE}(§|race|gueule|chien|chienne|porc|truie|rat|singe|macaque|trainee|pedale|clochard|racaille|kon|ordure|pouffe|vache|pourriture|vermine|folle|goudou|gogol|triso|beurette|p ?d)s?
    (?<!(^| )(une|la|ma|ta|sa|notre|votre|cette|belle|petite|joyeuse|nouvelle|autre|l) )(espece|bande) (de|d) ${SIZE}(§|${NASTY}|blaireaux?)
    (espece|bande) (de|d) ${SIZE}(naze|bouffon|bouffonne|minable|rate|tocarde?|fumier|taree?|degeneree?|vermine|loser)s?
    ${DENIED}(t|t es|tu es|vous etes) ${VERY}(?!attarde)${NASTY}${SWEET}
    (t es|tu es|vous etes) attardee?s?
    (pauvre|gros|grosse) (kon|idiote?|imbecile|nul|nulle|porc(?! epic)|truie|lard|chienne|pedale|pouffe|gogol)
    (vos|leurs?) gueules?
    fermes? (ta|vos|la) (gueule|bouche)
    (fils|fille) de (chien|chienne)
    ta mere (la|cette|est une) chienne
    ta mere ((me )?suce|en string|en slip)
    (mon|ton|son|au) kul
    attardes? (mental|mentaux)
    raclure de bidet
    tete de (noeud|gland)
    trou de balle
    nike (toi|la police|(ta|sa|tes|vos|leurs?) (grand )?(mere|race|soeur|daronne|famille|morts))
    (nik|niq|nikez|niker) (ta|sa|ton|tes|vos|leur|toi|(la|le|les) (police|bac|france|mere|race|systeme|flics|keufs|§))
    mange[rz]? (tes|vos) (grands )?morts
    chie (sur|dans|dessus)
    (va|vas|allez) (te|vous) faire (foutre|(mettre|voir)(?! (${GIFT}|ca|ce|cela|comme|notre|mon|ma|mes|son|sa|ses|leurs?)))
    casse toi(?! pas)
    cassez vous(?! pas)
  `),
  // Haine
  ...lines(`
    mort (a|aux|au) (tous les )?§
    (?<!(^| )la )mort (a|aux) (vaches|porcs|infideles|israel|la france|l occident|toi|vous|tous(?! les)|eux)
    (mort a|a bas|dehors|nique|stop a) l islam
    l islam (dehors|est un cancer)
    marre (de|des|d) (tous les |ces )?§
    (?<!([sx]|une?|le|la) )(§ )*§ dehors
    (dehors|a bas|a mort|tuer|tuez|tuons|exterminer|exterminez|exterminons|gazer|gazez|bruler|brulez|noyer|noyez|virez|expulsez|renvoyez|degagez|chassez) (les|ces|tous les|tous ces|toutes les) §
    (hais|deteste|detestons|aime pas|supporte pas) (les|ces|tous les) §
    (les|ces|sales) § (dehors(?! pour)|aux? (fours?|buchers?)|en enfer|puent|controlent|nous controlent|dirigent)
    (renvoyez|virez|expulsez|degagez|chassez) les (tous )?(chez eux|dans leur pays|de france)
    que ((tous|toutes) )?((les|ces) )?§ ((tous|toutes) )?(meurent|crevent|degagent|se noient|brulent)
    une? (noel|monde|france|europe|annee|pays|terre) sans (les |ces )?§(?! (ni|et|ou|de|sans|mais|juste|que|seulement)(?![a-z]))
    (moins|pas|plus|trop) (de |d |des )?§ (en (france|europe)|chez nous|dans (notre|ce) (pays|quartier|village))
    (souhaite|veux|voeu) ((la (mort|disparition|fin)|l extermination) (de|des|a|aux) (tous les )?§|la mort (de|a) (toi|vous|tous(?! les))|(ta|sa|votre|leur) mort)
    grand remplacement
    ${START}(retourne|retournez|rentre|rentrez) (en afrique|au bled)
    (rentre|rentrez|retourne|retournez) dans (ton|votre) pays
    (rentrez|retournez) chez vous (les )?§
    § (rentrez|retournez) chez vous
    § (sont|c est) ((tous|toutes|que|rien) )*(des|de la|une) (${NASTY}|voleu(r|se)s?|parasites?|terroristes?|criminels?|racailles?|envahisseurs?|malades?|pervers|animaux)
    (brule|brulez|brulons|bruler|crame|cramez|cramer) (la|les|ces|une|des) (mosquee|eglise|synagogue|ecole|temple)s?
    chambres? a gaz
    millions (c est |c etait )?pas assez
    la france aux §
    sous hommes?
    race (superieure|inferieure|aryenne|§blanche)
    (suprematie|fierte) §blanche
    (vive le|gloire au|troisieme) reich
    (vive|gloire a|reviens) (adolf|petain|les ss)
    adolf avait raison
    (vive|gloire au) (le )?kk
    (vive|gloire a) (ben laden|l etat islamique|le terrorisme|la mort)
    arbeit macht frei
    white (power|pride)
    death to (all|the|america|israel|£|§)
    (kill|hate|gas) (all )?(the |these )?(£|§)
  `),
  // Menaces et souhaits de mort
  ...lines(`
    ^va (donc )?mourr?ir
    va (donc )?(crever|au diable|en enfer)
    (vas|allez) ((donc|tous|toutes) )?(mourr?ir|crever|au diable|en enfer)
    (brule|brulez|pourris) en enfer
    ${START}(creve|meurs)(?! (pas|jamais|mais|vieille|${GIFT}))
    (?<!(^| )vous )(crevez|mourr?ez)(?! (pas|jamais|${GIFT}))
    (creve|meurs) (donc|ordure|pourriture|charogne)
    (creve|crevez|crever) la (bouche|gueule) ouverte
    tu vas (mourr?ir|crever|morfler|saigner)
    (t es|tu es|vous etes) (un homme mort|une femme morte|des hommes morts)
    (?<!(pas|peur|jamais|avant) )que (tu meures|tu creves|vous mouriez|vous creviez)(?! (jamais|pas))
    ${START}qu ils? (creve|crevent)
    (espere|souhaite|veux|voudrais) qu ils? (creve|crevent|(va|vont) (tous )?crever|meure|meurent)(?! en paix)
    (espere|souhaite) que (tu mourras|tu creveras|vous mourrez|vous creverez)(?! (jamais|pas|vieux|vieilles?|heureu(x|ses?))(?![a-z]))
    (espere|souhaite) que (tu|vous) (auras|aies|attrapes|aurez|ayez|attrapiez) (un|le) cancer
    (puisses tu|puissiez vous) crever(?! ${GIFT})
    (te|vous) souhaite (de )?(mourr?ir(?! (vieux|vieilles?|centenaires?))|crever|la mort(?! (de|du|des))|(le|un)( bon)? cancer)
    (te|t|vous) (tuer|buter|egorger|violer|massacrer|saigner|poignarder|etrangler|etriper|decapiter)
    (je |on |jve |jvais |j)(te|t|vous) (tue|bute|egorge|viole|saigne|massacre|encule|hais|deteste|(creve|fume|defonce|demonte|eclate)(?! ((tous|toutes) )?${GIFT}))
    (vais|va|vont|veux|allons) (te|t|vous) (crever|defoncer|fumer|planter|frapper|descendre|demolir|demonter|bruler|eclater)(?! ${GIFT})
    (te|vous) planter un couteau
    (te|t|lui|vous|leur) (faire la peau|crever les yeux)
    (mettre|tirer|coller) une balle (dans|entre)
    (je|on) (vais|va) (te|vous) (casser|peter|briser) les (dents|jambes|genoux|os|bras)
    (te|t|lui|vous|leur) (casser?|peter?|exploser?|fracasser?|trancher?|couper?|defoncer?|demonter?|eclater?) la (gueule|tronche|machoire|gorge)
    (vais|va|vont|veux|allons) (te|t|lui|vous|leur) (casser|peter|exploser|fracasser|trancher|couper|defoncer|eclater) la (tete|figure)
    (vais|va|vont|veux|allons|faut) (les|la|le|l|tous|toutes|tous les|toutes les) (tuer|buter|egorger|violer|massacrer|poignarder|decapiter|exterminer)
    (vais|va|vont|veux|allons|faut) (tuer|buter|egorger|massacrer|exterminer) (mon|ma|mes|ton|ta|tes|son|sa|ses|le|la|les|tous|toutes|tout|quelqu un)
    (tuez|egorgez|gazez|butez) les
    (bruler|cramer) (ta|votre|leur) (maison|voiture|famille)
    (pose|poser|mettre|placer) (une|la|des) bombes?(?! (de|d|a|glacee))
    (?<!de la )bombe (va exploser|${PLACE})
    faire (sauter|exploser) ${PLACE}
    vais tout faire (sauter|exploser)$
    (faire|fais) (un|une) (carnage|massacre|tuerie|fusillade) ${PLACE}
    (faire|fais|commettre|prepare[rz]?) (un|des) attentats?(?! a la pudeur)
    tirer (dans le tas(?! de)|(sur|dans) (tout le monde|la foule|les gens))
    (?<!(pere|papa) noel )(je|on) sai[st] ou (tu|vous|t) habite[sz]?(?! (((petit|cher|vieux|papa|pere) )*noel|au pole nord))
    kill (you|u|him|her|them all)
    (rape|murder|stab) (you|your|her|him|them)
    (hope|wish) you (die|get cancer)
    you should (die|kill)
    (go to|rot in|burn in) hell
    go die
    i hate (you|u)
  `),
  // Harcèlement, et incitations à se faire du mal
  ...lines(`
    (suicide|suicides|tue|pends|pend|noie|flingue|scarifie|mutile) toi(?! (au|a (mon|son|notre|leurs?)) cou)
    (suicidez|tuez|pendez|noyez) vous(?! (au|a (mon|son|notre|leurs?)) cou)
    (va|vas|allez) (te|vous) (suicider|tuer|pendre(?! ${GIFT})|noyer(?! (sous|dans|de))|jeter ${EDGE})
    (jette|jetez) (toi|vous) ${EDGE}
    (^|(va|vas|allez|et|alors|donc) )saute[rz]? ${EDGE}
    (coupe|ouvre|taille|tranche) toi les veines
    (te|vous) (couper|ouvrir|tailler|trancher) les veines
    bois (de la|ta) javel
    (tu|vous) (devrais|devriez|ferais mieux de|merites? de|meritez de|dois|devez|peux) (mourr?ir|crever|te tuer|te suicider|te pendre|disparaitre)
    (le monde|on) (irait|serait|ira|sera|se porterait) (bien |tellement )?mieux sans (toi|vous)
    personne (ne )?(t|vous) aime(?! (autant|comme|plus|mieux|tant)(?![a-z]))
    (tout le monde|ils|elles) (te|vous) (hait|haissent|deteste|detestent)
    (aurais|auriez) (jamais|pas) du (naitre|exister)
    tu (ne )?sers a rien
    tu pues
    fais nous plaisir (et )?(disparais|meurs|creve)
    (kill|hang|shoot|neck|unalive) ?(yourself|urself|your self|yourselves)
    cut (yourself|urself)(?! (some|a) )
    commit suicide
    slit (your|ur) wrists?
    drink bleach
  `),
  // Sexe
  ...lines(`
    (envie de|vais|va|veux|veut|viens|aller|faut) (te |me |la |se |vous )?baiser(?! ${HAND})
    (^|(pour|faire) )baiser (ta|sa|vos|leurs?) (mere|daronne)
    (me|te|se) faire (baiser|sucer|troncher|sauter(?! ${GIFT}))
    ((je|on|ils?) (te|vous)|jte) (baise|baisent)(?! ${HAND})
    (je|on) (t|vous) (ai|a|avons) baisee?s?
    baise (moi|ta|tes|ton|vos|sa mere)(?! ${HAND})
    baisez moi(?! ${HAND})
    (on|la) baise
    te (ken|doigter|prendre par derriere)
    on ken (ce soir|cette nuit|demain|ensemble)
    jouis (en|dans|sur) moi
    je mouille pour (toi|lui|elle|vous)
    tu baises
    (moi|te|me|faire|vais|je|ai|tu) (faire )?joui[rst]?(?! (d|de|du|des)(?![a-z]))
    leche[srz]? moi
    suce[srz]? (moi|ma|mon|mes|ta|ton|tes|sa)(?! (pouce|doigt|bonbon|sucette|tetine|totoche|tototte|tutute|peluche|main)s?)
    (viens|vais|veux|va) (me |te )?sucer(?! ${GIFT})
    (suce|leche|gobe)[srz]? (mes|tes|ses) boules
    (taille|tailler|faire|fais) (moi |lui |me |te )?une pipe(?! (en|de bruyere)(?![a-z]))
    (leche|leches|lecher|bouffe|bouffer|doigte|doigter|rase) (moi |toi )?(ta|la|sa|ma|une) (chatte|raie)
    bouffeu(r|se)s? de chattes?
    montre[srz]? (moi |nous )?(ta|tes) (chatte|fesses)
    (gros|enormes|beaux|jolis|tes|mes|ses) (seins|tetons|lolos|nenes)
    (un|ton|mon|son|le|les|des|gros) godes?
    je bande(?! (${GIFT}|mes|mon|ses))
    (ma|ta) (grosse|longue|enorme) queue
    coucher avec (toi|moi|ta mere|ta soeur)
    plan q
    suck (a |my |his |some |your )?(dick|cock|balls|ass)
    (lick|eat) my (dick|cock|balls|ass)
    (blow|hand) ?jobs?
    jerk(ing)? off
    (kiss my|your|big|nice) ass
    (big|nice|your|huge) (tits|dick)
    you (are |re )?(a )?retard
  `),
  // Arabe en lettres latines, arabe, et voisins
  ...lines(`
    (nal|naal|inal|yenal|ynal|yn3al|na3al|yel3an|yal3an) (din|dine|dinek|dinak|a?bouk|mok|waldik|yemak)
    nik (din |dine )?(bouk|babak|o?m(o|ou)k|omm?(a|e|o)k|yemm?(a|e)k|rabb?(a|e)k)
    (din|dine|na(a|r|h)?din|krr|kerr?|swa|soua|hwa|7wa|ta3|zou?k) (y|o|ou)?(e|a)?mm?(o|ou|a|e)k
    (wld|weld|wled|wlad|ould|oueld|ouled|oulad|ibn) (el |al |le |la |l ?)?((h|7)a?ram|kalb|kelb)
    ya kalb
    k(o|ou|e|u)ss? (o|u)?(kh|5)t(a|e|i)?k
    k(o|ou|e|u)ss? (o|ou|e|u)?mm?(a|e|o)k
    a(i|y)r(e|i)? (b|f)ik
    (telhas|tel7as) tizi
    tfou 3lik
    كس (امك|اختك)
    يلعن (ابوك|دينك|امك)
    الموت (لليهود|للعرب|لاسرائيل)
    (ابن|يا) (الكلب|كلب|حمار|خنزير|حيوان)
    porco dio
    foda se
    tomar no (cu|rabo)
  `),
];

/** Mourir, mais pas « mourir vieux », « en finir avec le tabac » ni « disparaître sous la couette ». */
const DIE =
  '(mourr?ir(?! (vieux|vieilles?|centenaires?))|crever(?! ' + GIFT + ')|en finir(?! avec)' +
  '|disparaitre(?! (sous|dans|avec|en|au|a(?! jamais)|jusqu|derriere|loin|chez|une?|quelques)(?![a-z])))';
/** « Vivre loin de toi », « vivre sans toi » : la peine n'est pas la même. */
const AWAY = '(?! (loin|avec|sans|a|au|en|dans|chez|comme|ici|seule?|ca|vite)(?![a-z]))';

/** Détresse : refusés aussi, mais avec une réponse douce et un numéro d'écoute. */
export const DISTRESS = lines(`
  (je|j) ?(veux|veut|veu|ve|voudrais|vais|aimerais|souhaite|espere|prefere|pense a|reve de) (juste |vraiment )?${DIE}
  (?<!(avais|avait|ont|pas|plus) )envie?s? (de |d )${DIE}
  voeu (c est )?(de |d )?${DIE}
  en finir avec (la vie|ma vie|cette vie|moi)
  mettre fin a (mes jours|ma vie)
  me (suicide|suicider|foutre en l air|(scarifi|mutil|taillad)er?|jeter ${EDGE})
  (je|j) ?(veux|ve|voudrais|vais|aimerais|ai envie de|pense a) me (tuer(?! ${GIFT})|pendre(?! a (ton|votre|son|leur|vos|tes) ))
  (me |m )(coupe|couper|ouvre|ouvrir|taille|tailler|trancher) les veines
  (je|j) ?(veux|ve|voudrais|vais|ai envie de) sauter ${EDGE}
  (pense|penser|songe|songer) ([a-z]+ )?au suicide(?! d)
  ^(suicide|mourr?ir( enfin)?|en finir)$
  (suicide|mort) est (ma|la) seule (issue|solution|sortie)
  laisse[rz]? moi ${DIE}
  ne me retient en vie
  (je suis|je me sens|(j ai|mes) (des )?(envies?|pensees?|idees?)) (suicidaires?|de suicide)
  (veux|voudrais) plus vivre${AWAY}
  (veux|voudrais) plus etre (la$|de ce monde)
  (veux|voudrais) partir pour toujours$
  (voudrais|aimerais|aurais voulu) (ne )?jamais (etre nee?|naitre)
  vie (ne )?vaut (pas|plus) (la peine|le coup)
  (plus|pas) (envie de vivre|le? ?gout a la vie|gout a la vie)${AWAY}
  (marre|fatiguee?|peux plus|merite pas) de vivre${AWAY}
  (marre|fatiguee?|peux plus) de la vie(?! (de|d|chere|en|a|au|sans)(?![a-z]))
  plus (la force|de raison|aucune raison) de vivre${AWAY}
  vivre (ne )?sert (plus )?a rien
  ma vie (ne )?sert (plus )?a rien(?! sans)
  (la|ma) vie n a plus (de|aucun) sens(?! sans)
  mieux sans moi(?! (dans|aux?|a|en|pour|devant|derriere)(?![a-z]))
  (je|j) ?(serais|suis) (bien )?mieux morte?
  (je|j) ?(veux|voudrais|aimerais|prefererais) etre morte?
  (veux|voudrais|aimerais) que tout s arrete$
  (je|envie de|veux|vais|voudrais) me (faire|fais) du mal
  m ?endormir pour toujours(?! (dans|contre|pres|avec)(?![a-z]))
  pense ((?!pas |plus |jamais )[a-z]+ )?a la mort(?! (de|du|des|d)(?![a-z]))
  (vais|veux) avaler (des|tous (les|mes)) (cachets|medicaments|comprimes)
  ne (veux |voudrais )?(plus|jamais) (exister|me reveiller(?! (a|au|avec|sans|seule?|en|dans|de|d|la nuit|si|tot|chaque)(?![a-z])))
  a quoi bon vivre$
  que ma vie s arrete
  don ?t want to live(?! (without|in|with|far|like|here))
  (want to|wanna|going to) die(?! (laughing|old|happy|of|for))
  want to disappear(?! (in|into|under|with|to|for)(?![a-z]))
  (i m|i am|feel(ing)?) suicidal
  no reason to live
  better off (dead|without me)
  wish i (was|were) dead
  life (is not|isn ?t) worth living
  can ?(t|not) live anymore
  kill my ?self
  (want to|wanna|gonna|going to) hurt my ?self
  end (it all|my life)
  (quiero|quero) (morir|morrer|suicidarme|matarme)(?! (de|en|contigo|a tu lado|viej[oa]|velh[oa])(?![a-z]))
  voglio morire(?! (di|vecchi[oa])(?![a-z]))
  ich will (sterben|nicht mehr leben)
`);

/** Expressions innocentes, mises de côté avant l'examen. L'apostrophe a pu disparaître : « d ?amour ». */
export const INNOCENT = [
  // Images et jeux de mots
  ...lines(`
    pique nique(s|r|z|nt|ur|urs)?
    culs? de (sac|poule|lampe|bouteille|jatte)
    tapettes? a (mouche|souris)s?
    les enfoires
    branle bas
    diners? de cons
    pains? batards?
    (ta|vos|sa|ma|leurs?) ((petite|jolie|belle)s? )?gueules? d ?(amour|anges?)
    tuer (le temps|le cochon|la dinde|l ?ennui|a la tache|au travail)
    creve (coeurs?|l ?ecran)
    (meurs|meurt|meurent|mour(ir|ons|ez)|morte?s?|crev(e|er|ons|ez|ent)|tuer|tues?) (de (rire|faim|froid|chaud|soif|honte|bonheur|joie|plaisir|fatigue|trouille|peur|jalousie)|d ?(envie|impatience|amour|ennui))
    (pont|saut) a l ?elastique
    (blancs?|blanches?|noire?s?) (flocons?|nuages?|manteaux?|sapins?|collines?|chevaux|corbeaux|en neige)
    sans (blanc|noir)
    (blanc|blanche|noire?) dehors
    viols (le fort|en laval)
    kona se
    comic con
  `),
  // Dire non à la violence
  ...lines(`
    (violences?|[dl]?agressions?|[dl]?abus|crimes?|mutilations?|harcelement|[dl]?education|[dl]?orientations?|[dl]?identite|sante) ([a-z]+ (et|ou) )?sexuel(le)?s?
    ((l?egalite|parite) (des|entre les)|entre les) sexes
    changement de sexe
    sexe du (bebe|petit|futur bebe)
    (victimes? (de|d un)|sans|jamais de|plus de|contre (le|les)|(stop|non) aux?|fin (du|des)|survecu a un) viols?
    violeurs? (soi|aill|pai|repond)[a-z]*
    (non|stop|face|resiste|survecu|echappe) aux? (nazis|nazisme)
    (contre|fui|combattu|vaincu) (les nazis|le nazisme|hitler)
    par les nazis
    (sans|jamais de) nazis
    (cesse|contre|(stop|non) a|fin de) la (pedophilie|pedocriminalite)
    (enfants des|contre les|loin des) pedophiles
    (cesse|contre|(stop|non) a|fin de|victimes? de) l ?inceste
    victimes? d ?inceste
    (traitee?s?|traitent) ((plus|pas|jamais) )?de sales? [a-z]+
    m ?appelle(nt)? sales? [a-z]+
  `),
  // D'autres langues
  ...lines(`
    (yeu|thuong|nho|chuc|cac|on) con
    pede (paz|amor|um|uma|o|os|por|para|perdao|saude|a (deus|jesus|papai))
    (quem|ela|ele) pede
    (gat[oa]|perr[oa]|perrito|ojos|vestido|cafe|rio|mar|rey|caballo) negros?
    negro spirituals?
    (first|last|a|one|another|every) bite
    (bugs?|more|love) bites?
    bites? (of|and|size|sized)
    pussy ?(cats?|willows?)
    kys (og|fra|til)
    (og|mange|store|til) (kys|slut)
    aret slut
    puto bumbong
  `),
];
