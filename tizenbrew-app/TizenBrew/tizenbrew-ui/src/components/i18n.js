import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import resources from './i18nResources.js';

function normalizeLang(raw) {
  if (!raw || typeof raw !== 'string') return 'en';
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
  if (resources[cleaned]) return cleaned;
  const base = cleaned.split('-')[0];
  if (resources[base]) return base;
  return 'en';
}

let savedLang = null;
try {
  savedLang = localStorage.getItem('tizenmilo_lang');
} catch (e) {}

const initialLang = normalizeLang(savedLang || (typeof navigator !== 'undefined' ? navigator.language : 'en'));

// Always initialize synchronously so the first Preact render never sees uninitialized i18n
i18n
  .use(initReactI18next)
  .init({
    lng: initialLang,
    fallbackLng: 'en',
    resources,
    debug: false,
    interpolation: {
      escapeValue: false,
    }
  });

// If user hasn't picked a manual language, refine asynchronously using Tizen TV locale
if (!savedLang) {
  try {
    if (typeof tizen !== 'undefined' && tizen.systeminfo && typeof tizen.systeminfo.getPropertyValue === 'function') {
      tizen.systeminfo.getPropertyValue(
        'LOCALE',
        function (locale) {
          if (locale && locale.language) {
            const tvLang = normalizeLang(locale.language);
            if (tvLang && tvLang !== i18n.language) {
              i18n.changeLanguage(tvLang);
            }
          }
        },
        function () {}
      );
    }
  } catch (e) {}
}

export default i18n;
