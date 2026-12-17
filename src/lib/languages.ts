// Language menu: the most spoken languages at home in the US after English; Site Settings > languages can change the list.
import site from './site';

export const LANGUAGES: Record<string, string> = { es: 'Español', zh: '中文 (Chinese)', vi: 'Tiếng Việt', tl: 'Tagalog', ar: 'العربية (Arabic)', fr: 'Français',
  ko: '한국어 (Korean)', ru: 'Русский', ht: 'Kreyòl ayisyen', pt: 'Português', uk: 'Українська', so: 'Soomaali', hmn: 'Hmoob (Hmong)',
  de: 'Deutsch', ja: '日本語', hi: 'हिन्दी', fa: 'فارسی', am: 'አማርኛ', ne: 'नेपाली', my: 'မြန်မာ', sm: 'Gagana Samoa', ch: 'Chamoru' };

export const langCodes: string[] = (site.languages?.length ? site.languages : ['es', 'zh', 'vi', 'tl', 'ar', 'fr', 'ko', 'ru', 'ht', 'pt', 'uk']).filter((c: string) => LANGUAGES[c]);
