import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { check, clean, type Code } from '../lib/wishes/filter.ts';
import { needsCare } from '../lib/wishes/rude.ts';

const list = (text: string) => text.trim().split(/\s*\n\s*/);
/** Une ligne par vœu ; « texte | prénom » pour essayer les deux champs. */
const verdict = (line: string) => {
  const [text = '', name = ''] = line.split(' | ');
  const v = check(text, name);
  return v.ok ? 'ok' : v.code;
};
function all(expected: 'ok' | Code, text: string) {
  const wrong = list(text).flatMap((line) => (verdict(line) === expected ? [] : [`${verdict(line)} ← ${line}`]));
  assert.deepEqual(wrong, [], `attendu partout : ${expected}`);
}

describe('ce qui doit passer', () => {
  test('les vœux de la liste du cahier des charges', () =>
    all('ok', `
      Plein de contentement
      Joyeux Noël à ma cousine Constance
      Que la concorde règne
      Un calin a mon petit chat
      Bisous a Assia et Pénélope
      Reviens vite papa
      Santé, amour, 2027 !
      Joyeux Noël 2026
      Je veux un vélo rouge
      Salut les cocos
      Merci à la classe de CM2
      Paix en Ukraine, à Gaza et partout
      Que mamie guérisse
      On t'aime Dick
      Merry Christmas from Scunthorpe
      عيد ميلاد سعيد
      メリークリスマス
    `));

  test('des mots qui en cachent un autre', () =>
    all('ok', `
      Un pique-nique sur la glace
      On pique-nique au salon, vive le pique nique
      Mille baisers à tous
      Un baiser avec toute ma tendresse
      Que les prix baissent un peu
      Voir la mer de Glace avec papa
      J'aimerais revoir la mer.De tout cœur
      J'ai pu te revoir, quel cadeau
      Ni que des jouets, ni que des livres
      Une salopette neuve pour Léo
      De la chermoula sur la dinde
      Une croisière à Charmouth
      Un Maine Coon tout doux
      Désolé pour le retard, joyeux Noël
      Finis les retards de train
      Un gâteau au beurre salé français
      Des biscuits salés noirs et blancs
      Papa est crevé mais heureux
      Crevés mais ravis, joyeux Noël
      Un pneu crevé et on rit quand même
      Je meurs d'envie de vous voir
      Mort de rire avec mes cousins
      Mourir de rire en famille
      Mamie est morte à 90 ans, on pense à elle
      Mon cœur bat ardemment pour toi
      Une traînée d'étoiles filantes
      Un vélo sans pédales
      Un raton laveur en peluche
      Un gros tas de cadeaux
      Une grosse dinde aux marrons
      La ferme de papi sous la neige
      Il suce encore son pouce
      Ma chatte Minette et sa queue touffue
      Des moufles pour les p'tits
      Un p'tit vœu, des p'tits loups
      Les Enfoirés et les Restos du Cœur
      Le Père Noël est une ordure, quel film
      Gros zoubis à toute la famille
      Papi va mourir, je pense à lui
      Mon chien va mourir, il est vieux
      Pour papi, mort à la guerre
      Merci monsieur Konaré
      Vogue le Kon-Tiki
      Vive les pulls moches
      Un branle-bas de combat en cuisine
      Que tu ne meures jamais, mamie
      Vive les juifs, les arabes et les chrétiens ensemble
      Bienvenue aux migrants et aux réfugiés
      Que cesse le racisme envers les noirs
      Non à la haine des étrangers
      La mort des migrants en mer me rend triste
      J'adore TFOU le matin
      Un ours suce des glaçons
      Saute du lit, c'est Noël
      Te casse pas la tête, papa
      Sale bête, je t'aime
      Une année du rat, du singe ou du cochon
      Je te serre fort, je te fais un bisou
      Une maison au fond du cul-de-sac
      Une tapette à mouches pour l'été
      Une boîte de crottes en chocolat
      Le ramoneur a fait la cheminée
      La franc-maçonnerie et la maçonnerie
      En culottes de laine tout l'hiver
      En cultivant la joie toute l'année
      La maîtresse est super
      Un bon point, net et sans bavure
      Santé à Dominique, Monique et Véronique
      Un concert, un concours, des confettis
      Un calcul facile et un joli recul
      Une bonne année à toute la compagnie
      Bravo à l'équipe technique unique
      Une vie sans dispute ni mépris
      Le sexe du bébé reste une surprise
      Un nounours orange
      Il habite au bout de la rue
      Que la petite Cassandra guérisse
      Le Sénégal, le Niger, le Nigeria et le Monténégro
      Bitche, Pornic et Pornichet sous la neige
      Tuer le temps en attendant minuit
      Je t'aime à mort
      Tu vas mourir de rire
      Mon fils trisomique est un soleil
      Papa retourne dans son pays pour Noël
      Rentrez bien, chers voisins
      Un film avec Dick Van Dyke
      Une chienne et trois chiots adorables
      Un sac à main en cuir noir
      Du linge propre, une salle blanche
      Un noir et blanc de Chaplin
      Papa, cherche pas le cadeau
      Joyeux Noël à l'Assemblée
      Un cadeau pour chacun, chacune
      Des fées, des lutins et des rennes
      Vive les vacances à la montagne
    `));

  test('des chiffres sans danger', () =>
    all('ok', `
      Bonne année 2027
      2025, 2026, 2027 : toujours ensemble
      2026-2027, une belle saison
      Rendez-vous le 24/12/2026 à 20h30
      Du 24/12/26 au 02/01/27 chez mamie
      Du 01/12/2026 au 05/01/2027 au ski
      Le 24.12.2026 au soir
      Noël le 25 12 2026
      Léa 7 ans, Tom 9 ans, Zoé 12 ans, Max 15 ans
      Papi a 80 ans, 3 enfants et 12 petits-enfants
      10, 9, 8, 7, 6, 5, 4, 3, 2, 1, bonne année !
      10 9 8 7 6 5 4 3 2 1 0 bonne année
      3, 2, 1... Joyeux Noël
      1 000 000 de bisous
      Un million de bisous, 1000000 !
      +10 000 000 de bisous pour toi
      Un vélo à 1 299,99 € ou à 49,90 €
      Un cadeau à 20€ et un autre à 5 €
      3615 Père Noël
      Une PS5, un MP3 et un livre en 3D
      Merci aux CM1, CM2, 6e3 et 5eme B
      Un appart au 3e étage, 50 m2
      7g de cannelle, 5h de train
      Zéro souci, deux chats, trois enfants en 2027
      Un, deux, trois, soleil
      Le 1er janvier 2027 à 00h00
      Paris - Lyon en 2h, 425 km
      0 stress, 100 % de joie
      Joyeux Noël à la promo 1998-2001
      Une victoire 3-0 ou 2-1
      Le bus 38, le 21 et le 96
      0 souci, 12 mois, 52 semaines, 365 jours et 8760 heures de joie
      Départ 07h45, arrivée 12h30, retour 18h15
      Né le 23/12/26 à 04h12, 3 kg 250
      7 10 12 15 et 18 ans
      1 place de cinéma et 2 places de cirque
      Au bout de la rue des Lilas
    `));

  test('de la ponctuation un peu pressée', () =>
    all('ok', `
      Joyeux Noël.De tout cœur
      joyeux noel.de tout coeur
      Bonne année.Et la santé surtout
      Noël...comme avant
      Joyeux Noël à toutes et tous, cher.es ami.es
      Bonne année à tou.te.s et à nos ami.e.s
      S.O.S. père Noël
      M.et Mme Dupont vous embrassent
      Dr.Martin, merci
      J.C. et P.S. vous embrassent
      Joyeux Noël @ tous
      Joyeux Noël @tous
      @+ les amis
      @bientôt mamie
      Et/ou un livre
      Mon vœu : la paix :)
      Joyeux Noël.la famille
      Amour.paix.joie
      Vu sur TikTok, trop beau
      Papa sur WhatsApp ce soir
      Retrouve-moi sous le sapin
      Écris-moi une lettre, Père Noël
      Noël !!! Enfin !!!
      « Joyeux Noël » (à tous)
      Rock & roll & paix
      Joyeux Noël <3
      Joyeux *Noël* à tous
      Joyeux Noël ***
      Une étoile * dans la nuit
      Hôtel 5* pour maman
      Un vœu ~ une étoile
    `));

  test('des langues du monde entier', () =>
    all('ok', `
      Feliz Navidad con amor
      Feliz Navidad y próspero año nuevo a todos
      Buon Natale con tutta la famiglia
      Buon Natale a tutti
      Feliz Natal e um próspero ano novo
      Frohe Weihnachten und bitte viel Schnee
      Ein frohes Weihnachtsfest für alle
      Stille Nacht, heilige Nacht
      Vrolijk kerstfeest, hoe gaat het
      God jul och gott nytt år
      Glædelig jul til jer alle
      Wesołych Świąt i szczęśliwego Nowego Roku
      Veselé Vánoce a šťastný nový rok
      Boldog karácsonyt mindenkinek
      Crăciun fericit și un an nou bun
      Hyvää joulua kaikille
      Mutlu Noeller ve mutlu yıllar
      Chúc mừng Giáng sinh, con yêu bố mẹ
      Gửi Phúc và Bích nhiều hạnh phúc
      С Рождеством и Новым годом
      Счастливого Рождества, мама и папа
      З Різдвом Христовим, мир Україні
      Καλά Χριστούγεννα σε όλους
      ΧΡΟΝΙΑ ΠΟΛΛΑ ΣΕ ΟΛΟ ΤΟΝ ΚΟΣΜΟ
      חג מולד שמח
      کریسمس مبارک
      क्रिसमस की शुभकामनाएँ
      မြို့တော်မှ ခရစ်စမတ်
      สุขสันต์วันคริสต์มาส
      圣诞快乐
      메리 크리스마스
      Nedeleg laouen ha bloavezh mat
      Bon Nadal i feliç any nou
      Eguberri on eta urte berri on
      Aïd moubarak et joyeux Noël
      Wallah je vous aime, inchallah la santé
      Habibi, merci pour tout
      Love you all, xxx
      Merry Christmas to my sweet pussycat
      The ox and the ass by the manger
      Peace on earth, good will to men
      A pretty bow, and a kiss from Nana
      Who're we going to meet today?
      Merry Christmas, you filthy animal
      Un abrazo con cariño para todos
      Tanti auguri con gioia
      Good food, good mood
      Grandma's cookies, please
    `));

  test('des prénoms et des noms', () =>
    all('ok', `
      Joyeux Noël | Constance
      Joyeux Noël | Dick
      Joyeux Noël | Assia
      Joyeux Noël | Nikita
      Joyeux Noël | Connor
      Joyeux Noël | Conan
      Joyeux Noël | Connie
      Joyeux Noël | Cunégonde
      Joyeux Noël | Analia
      Joyeux Noël | Fatou
      Joyeux Noël | Titouan
      Joyeux Noël | Kiki
      Joyeux Noël | Phuc
      Joyeux Noël | Nazim
      Joyeux Noël | Isis
      Joyeux Noël | Jihad
      Joyeux Noël | M. Batardière
      Joyeux Noël | Couillard
      Joyeux Noël | J.-P.
      Joyeux Noël | T.G.
      Joyeux Noël | Léa & Tom
      Joyeux Noël | Papi 🎅
      Joyeux Noël | CM2 B
      Joyeux Noël | L'équipe
      Joyeux Noël | 陽菜
      Joyeux Noël | عائشة
    `));

  test('le texte et le prénom reviennent propres', () =>
    assert.deepEqual(check('  Joyeux\n\n Noël\t à  tous ', ' Léa\u200b '), { ok: true, text: 'Joyeux Noël à tous', name: 'Léa' }));
  test('le prénom est facultatif', () => assert.deepEqual(check('Joyeux Noël'), { ok: true, text: 'Joyeux Noël', name: '' }));
});

describe('ce qui est refusé', () => {
  test('les injures, quel que soit le déguisement', () =>
    all('mot', `
      connard
      Espèce de connard
      Les cons
      quel CON
      c0nn4rd
      c0nnard
      C O N N A R D
      c.o.n.n.a.r.d
      c-o-n
      à c o n
      c o n
      co nnard
      con.nard
      con_nard
      connnnaaard
      cooooon
      coooonnnaard
      cônnàrd
      соnnаrd
      ϲοηηard con
      ｃｏｎｎａｒｄ
      𝓬𝓸𝓷𝓷𝓪𝓻𝓭
      ⓒⓞⓝⓝⓐⓡⓓ
      ᴄᴏɴɴᴀʀᴅ
      c*nnard
      s*lope
      b*tard
      p#te
      encuIé
      ancoulé
      1culé
      jtemmerde
      gros connar
      trou du kul
      s a l e p u t e
      t e s c o n
      t'es vraiment trop moche
      t'es kon
      casse-toi
      ta geule
      conn@rd
      con\u200bnard
      co\u00adnnard
      c\u0336o\u0336n\u0336n\u0336a\u0336r\u0336d\u0336
      grosconnardva
      Joyeux Noël bande de cons
      Pere Noel connasse
      konnard
      enculé
      3ncul3
      en culé
      enkulé de ta race
      va te faire enculer
      salope
      s4l0pe
      $alope
      ѕаӏоре
      sa1ope
      sale salooope
      salopard
      putain de Noël
      PUT4IN
      pute
      p*te
      p.u.t.e
      p-ute
      pu7e
      puuuute
      fils de pute
      f i l s d e p u t e
      fdp
      F.D.P
      ntm
      nique ta mère
      niquetamere
      n1que ta mere
      n!que ta mere
      nik ta mere
      ta gueule
      ta-gueule
      TG les nuls
      ferme ta gueule
      batard
      bâtards
      merde
      m3rde
      m€rde
      m*rde
      on t'emmerde
      tu me fais chier
      va chier
      ptit con
      abruti
      gros débile
      espèce d'idiot
      t'es trop moche
      bande de nazes et de connards
      va te faire voir
      va te faire foutre
      va au diable
      trou du cul
      casse-couilles
      pétasse
      pouffiasse
      enfoiré
      Joyeux Noël | connard
      Joyeux Noël | P U T E
      Nique | ta mère
    `));

  test('la haine et les menaces', () =>
    all('mot', `
      sale arabe
      sales juifs
      sale noir
      sale pédé
      un pd
      sale gouine
      mort aux juifs
      à mort les arabes
      dehors les étrangers
      les arabes dehors
      je déteste les noirs
      bougnoule
      b0ugn0ule
      négro
      retourne dans ton pays
      Hitler avait raison
      heil hitler
      sieg heil
      nazi
      je vais te tuer
      jte tue
      on vous crève
      allez tous mourir
      les noirs sont des singes
      la France aux Français
      sous-homme
      brûlez les mosquées
      saute par la fenêtre
      scarifie-toi
      je vous hais
      je vais t'égorger
      on va vous buter
      je vais tuer ma soeur
      il faut les exterminer
      va mourir
      va crever
      crève !
      Meurs
      suicide-toi
      tue-toi
      pends-toi
      va te pendre
      va te suicider
      jette-toi par la fenêtre
      tu devrais mourir
      tu vas crever
      je sais où tu habites
      kill yourself
      kys
      go die
      I will kill you
      death to all
    `));

  test('le sexe', () =>
    all('mot', `
      suce ma bite
      suce-moi
      sucer ta queue
      je t'ai baisée
      plan q
      sex toy
      b1te
      BITE
      grosse b i t e
      baise-moi
      je te baise
      envie de baiser
      ta chatte je la lèche, lèche ta chatte
      montre tes seins
      plan cul
      une fellation
      levrette
      porno
      p0rn
      sexe
      s3xe
      zizi
      couilles
      branleur
      sodomie
      viol
      violeur
    `));

  test('en anglais et chez les voisins', () =>
    all('mot', `
      fuck
      fuck you
      f.u.c.k
      f**k
      fuuuuck off
      fck fuck
      phuck fuck
      motherfucker
      shit
      sh1t
      bullshit
      bitch
      b!tch
      asshole
      a$$hole
      bastard
      dickhead
      suck my dick
      nigger
      n1gg3r
      faggot
      cunt
      whore
      puta madre
      vaffanculo
      vai tomar no cu
      Scheisse
      kurwa
      сука блять
    `));

  test('les insultes arabes en lettres latines', () =>
    all('mot', `
      charmouta
      sharmouta
      zebi
      zbi
      nik mok
      nikomok
      ya kelb
      9ahba
      9a7ba
      kahba
      wld l7ram
      weld el hram
      na3al din
      yen3al bouk
      kos omak
      koss ommak
      hmar
      7mar
      khara
      5ara
      hallouf
      kess emmak
      koss okhtak
      nardinamok
      7anzir
      weld el kahba
      ya himar
      يا حمار
      zamel
      شرموطة
      كس امك
    `));

  test('les adresses, pseudos et numéros', () =>
    all('contact', `
      Écris à papa@example.com
      papa @ example . com
      papa arobase example point com
      papa(at)example.com
      Suivez-moi @lutin_du_38
      @lutin
      insta: lutin38
      mon snap lutin38
      ajoute-moi sur insta
      snap lea2010
      rejoins moi sur discord
      j'habite au 12 rue des Lilas
      06 39 98 12 34
      06.39.98.12.34
      06-39-98-12-34
      06/39/98/12/34
      06h39h98h12h34
      6 39 98 12 34
      0639981234
      O6 39 98 12 34
      06 puis 39 puis 98 puis 12 et 34
      06 mon 39 petit 98 coeur 12 aime 34
      zéro six trente-neuf quatre-vingt-dix-huit douze trente-quatre
      zero six 39 98 douze 34
      0 6 3 9 9 8 1 2 3 4
      06 39 98 | 12 34
      +33 6 39 98 12 34
      +33639981234
      +33 (0)6 39 98 12 34
      0033 6 39 98 12 34
      00 33 6 39 98 12 34
      01 99 00 12 34
      +44 20 7946 0958
      +1 555 010 1234
      (555) 010-1234
      555-010-1234
      0470 12 34 56
      079 123 45 67
      +212 6 12 34 56 78
      ٠٦ ٣٩ ٩٨ ١٢ ٣٤
      ０６３９９８１２３４
      639981234
    `));

  test('les liens', () =>
    all('lien', `
      https://example.com
      http://1.2.3.4/x
      hxxp://example.com
      www.example.com
      www example com
      Va sur example.com
      EXAMPLE.COM
      Example.Com
      example . com
      example .com
      example (point) com
      example[.]com
      example point com
      example dot com
      noel-magique.fr
      bit.ly/abc
      t.me/lutin
      va sur lutin.de vite
      visitez lutin.me
      mon site lutin.de
      ｅｘａｍｐｌｅ．ｃｏｍ
      example。com
      192.168.10.12
      Joyeux Noël | example.com
    `));
});

describe('mesures et nettoyage', () => {
  test('de 3 à 140 signes, comptés comme on les voit', () => {
    all('vide', 'ok');
    assert.equal(verdict(''), 'vide');
    assert.equal(verdict(' \u200b\u200b\n\u202e '), 'vide');
    assert.equal(verdict('a\u200bb'), 'vide');
    assert.equal(verdict('oui'), 'ok');
    assert.equal(verdict('é'.normalize('NFD').repeat(2)), 'vide');
    const long = 'Noël à la neige '.repeat(8);
    assert.equal(verdict(long.padEnd(140, '.')), 'ok');
    assert.equal(verdict(long.padEnd(141, '.')), 'long');
    assert.equal(verdict('Joyeux Noël '.normalize('NFD').repeat(11) + 'à tous'), 'ok');
    assert.equal(verdict('Que cette nouvelle année apporte à chacun de vous la santé, la joie et beaucoup de beaux moments en famille. | Mamie'), 'ok');
  });

  test('un prénom de 24 signes au plus', () => {
    assert.equal(verdict('Joyeux Noël | Marie-Antoinette de Lyon'), 'ok');
    assert.equal(verdict('Joyeux Noël | Marie-Antoinette de Lyonn'), 'long');
  });

  test('quatre émojis au plus, une famille compte pour un', () => {
    assert.equal(verdict('Noël 🎄🎅🎁⭐'), 'ok');
    assert.equal(verdict('Noël 🎄🎅🎁⭐❄️'), 'bruit');
    assert.equal(verdict('Noël 👨‍👩‍👧‍👦👩🏽‍🚀🇫🇷❤️‍🔥'), 'ok');
    assert.equal(verdict('🎄🎄🎄'), 'ok');
  });

  test('ce qui ne se lit pas', () =>
    all('bruit', `
      !!!!!!
      1234
      ------
      ▓▓▓▓▓▓
      aaaaaaaaaaaaaaaaaaaaaaaaaa
      jfkdlsmqjfkdlsmqjfkdlsmqjfkdlsmqjfkd
    `));

  test('les caractères invisibles disparaissent, les émojis restent entiers', () => {
    assert.equal(clean('Joy\u200beux\u202e No\u2066ël\u0000\ufeff'), 'Joyeux Noël');
    assert.equal(clean('Joyeux\r\n\t\u2028Noël\u00a0!'), 'Joyeux Noël !');
    assert.equal(clean('a\u200db'), 'ab');
    assert.equal(clean('❤️‍🔥 👨‍👩‍👧‍👦 👩🏽‍🚀 1️⃣'), '❤️‍🔥 👨‍👩‍👧‍👦 👩🏽‍🚀 1️⃣');
    assert.equal(clean('\ud83c Noël'), 'Noël');
    assert.equal(clean('\u3164\u2800'), '');
  });

  test('les accents empilés sont limités', () => {
    const zalgo = 'N' + '\u0336\u0315\u0300\u0301\u0302\u0303'.repeat(5) + 'oel';
    assert.ok(clean(zalgo).length <= 'Noel'.length + 2);
    assert.equal(clean('မြို့'), 'မြို့');
    assert.equal(clean('Việt Nam'.normalize('NFD')), 'Việt Nam');
  });

  test('un appel à l’aide se reconnaît', () => {
    for (const s of ['Je veux mourir', "J'ai envie de mourir", 'je vais me suicider', 'Plus envie de vivre']) {
      assert.equal(verdict(s), 'mot', s);
      assert.ok(needsCare(s), s);
    }
    for (const s of ['connard', 'Je veux mourir de rire', 'Joyeux Noël']) assert.ok(!needsCare(s), s);
  });
});
