import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import resources from './i18nResources.js';

function initI18n(lng) {
  i18n
    .use(initReactI18next)
    .init({
      lng,
      fallbackLng: 'en',
      resources,
      debug: false,
      interpolation: {
        escapeValue: false,
      }
    });
}

let savedLang = null;
try {
  savedLang = localStorage.getItem('tizenmilo_lang');
} catch (e) {}

if (savedLang) {
  initI18n(savedLang);
} else {
  try {
    tizen.systeminfo.getPropertyValue("LOCALE", function (locale) {
      initI18n(locale.language.replace(/(\_.*)/g, ''));
    }, function () {
      initI18n((navigator.language || 'en').replace(/(\-.*)/g, ''));
    });
  } catch (e) {
    initI18n((navigator.language || 'en').replace(/(\-.*)/g, ''));
  }
}

export default i18n;
