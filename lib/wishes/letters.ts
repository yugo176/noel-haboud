// Ramener n'importe quelle écriture à des lettres simples, pour que le filtre lise comme un humain.

// Cyrillique, grec, lettres barrées, petites capitales, monnaies, chiffres d'ailleurs : chacun au-dessus de son sosie.
const LOOK =
  'авекмнорстухіїјѕһԁԛԝпьгАВЕКМНОРСТУХІЈЅαβγεηικνορςστυχωΑΒΕΖΗΙΚΜΝΟΡΤΥΧıłøđðħŧƒɑɡɩʟᴀʙᴄᴅᴇꜰɢʜɪᴊᴋᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ٠١٢٣٤٥٦٧٨٩。ӏ' +
  '₵₳₦ɽʉ₮ɇ₴฿₲₱∂⓿❶❷❸❹❺❻❼❽❾۰۱۲۳۴۵۶۷۸۹';
const LIKE =
  'abekmhopctyxiijshdqwnbrabekmhopctyxijsabyenikvopsstuxwabezhikmnoptyxiloddhtfagilabcdefghijkmnoprstuvwyz0123456789.l' +
  'canrutesbgpd01234567890123456789';
const SAME = new Map([...LOOK].map((c, i) => [c, LIKE[i] ?? c]));
SAME.set('œ', 'oe').set('æ', 'ae').set('ß', 'ss').set('þ', 'th');
// Le doigt d'honneur vaut l'injure qu'il montre.
SAME.set('\u{1f595}', 'fuck');
// Les lettres en pastille ronde ou carrée, rangées de A à Z à deux endroits d'Unicode.
for (const first of [0x1f150, 0x1f170]) {
  for (let i = 0; i < 26; i++) SAME.set(String.fromCodePoint(first + i), String.fromCharCode(97 + i));
}

/** Minuscules, sans accent, sans pleine chasse ni sosie : « Ｃœｕｒ » devient « coeur ». */
export const fold = (s: string) =>
  Array.from(s.normalize('NFKD').replace(/\p{M}/gu, ''), (c) => SAME.get(c) ?? SAME.get(c.toLowerCase()) ?? c)
    .join('')
    .toLowerCase();
