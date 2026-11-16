// A spelling suggestion, never an identity match. Names are not translated by
// meaning; the user retains the final spelling and may correct it before saving.
const common: Record<string, string> = {
  احمد: 'Ahmad', محمد: 'Muhammad', محمود: 'Mahmud', علي: 'Ali', عمر: 'Umar',
  حسن: 'Hasan', حسين: 'Husayn', نور: 'Nur', عبد: 'Abd', الله: 'Allah',
  عبدالله: 'Abdullah', ابراهيم: 'Ibrahim', اسماعيل: 'Ismail', اسحاق: 'Ishaq',
  يوسف: 'Yusuf', خالد: 'Khalid', كريم: 'Karim', رحيم: 'Rahim', رحمن: 'Rahman',
  مريم: 'Maryam', سارة: 'Sarah', فاطمة: 'Fatimah', زينب: 'Zaynab',
  مصطفى: 'Mustafa', عباس: 'Abbas', حيدر: 'Haydar', جعفر: 'Jafar', جلال: 'Jalal',
  جليلة: 'Jalilah', كرار: 'Karrar', بان: 'Ban', سعيد: 'Said', صالح: 'Salih',
};
const letters: Record<string, string> = {
  ا:'a', ب:'b', ت:'t', ث:'th', ج:'j', ح:'h', خ:'kh', د:'d', ذ:'dh', ر:'r',
  ز:'z', س:'s', ش:'sh', ص:'s', ض:'d', ط:'t', ظ:'z', ع:"'", غ:'gh', ف:'f',
  ق:'q', ك:'k', ل:'l', م:'m', ن:'n', ه:'h', و:'w', ي:'y', ى:'a', ة:'ah',
  ء:"'", ؤ:"'", ئ:"'", پ:'p', چ:'ch', گ:'g', ڤ:'v',
};
export function arabicNameSuggestion(input: string): string | null {
  if (!input.trim() || input.length > 300 || !/^[\p{Script=Arabic}\p{M}\s'-]+$/u.test(input)) return null;
  const plain = input.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/gu, '')
    .replace(/[أإآٱ]/gu, 'ا').replace(/ک/gu, 'ك').replace(/ی/gu, 'ي').trim().replace(/\s+/gu, ' ');
  let unsupported = false;
  const text = plain.split(/([\s-]+)/u).map(word => {
    if (/^[\s-]+$/u.test(word)) return word;
    if (common[word]) return common[word];
    const spelling = [...word].map(char => {
      if (char === "'") return char;
      if (!(char in letters)) { unsupported = true; return ''; }
      return letters[char];
    }).join('');
    return spelling ? spelling[0].toUpperCase() + spelling.slice(1) : '';
  }).join('');
  return !unsupported && /[a-z]/iu.test(text) ? text : null;
}
