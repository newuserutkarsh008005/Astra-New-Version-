import { hi as hiPages, hinglish as hinglishPages } from './pages.js';

// Shell strings. Keys missing from hi / hinglish fall back to English.
export const LANGS = [
  { key: 'en', short: 'EN', label: 'English', html: 'en' },
  { key: 'hi', short: 'हिं', label: 'हिन्दी', html: 'hi' },
  { key: 'hinglish', short: 'Hng', label: 'Hinglish', html: 'hi-Latn' },
];

export const DICTS = {
  en: {
    'nav./home': 'Home', 'nav./astrologer': 'Astrologer', 'nav./charts': 'Charts', 'nav./book': 'Book',
    'nav./sessions': 'Sessions', 'nav./journey': 'Journey', 'nav./studio': 'Sessions', 'nav./admin': 'Overview',
    'nav./studio/availability': 'Availability', 'nav./studio/profile': 'Profile', 'nav./studio/services': 'Services', 'nav./admin/bookings': 'Bookings',
    'nav./admin/users': 'Users', 'nav./admin/reviews': 'Reviews', 'nav./admin/settings': 'Settings',
    'nav./account': 'Account', 'nav./notifications': 'Notifications',
    'area.customer': 'Customer app', 'area.studio': 'Astrologer studio', 'area.admin': 'Admin console',
    'shell.observatory': 'Observatory', 'shell.more': 'More', 'shell.signOut': 'Sign out',
    'shell.skip': 'Skip to content', 'shell.notifications': 'Notifications',
    'shell.unread': 'Notifications, {n} unread', 'shell.account': 'Account settings',
    'shell.toDawn': 'Switch to dawn theme', 'shell.toNight': 'Switch to night-sky theme',
    'shell.language': 'Language', 'shell.close': 'Close', 'shell.signedIn': 'Signed in',
  },
  hi: {
    ...hiPages,
    'nav./home': 'होम', 'nav./astrologer': 'ज्योतिषी', 'nav./charts': 'कुंडली', 'nav./book': 'बुक करें',
    'nav./sessions': 'सत्र', 'nav./journey': 'यात्रा', 'nav./studio': 'सत्र', 'nav./admin': 'अवलोकन',
    'nav./studio/availability': 'उपलब्धता', 'nav./studio/profile': 'प्रोफ़ाइल', 'nav./studio/services': 'सेवाएँ', 'nav./admin/bookings': 'बुकिंग',
    'nav./admin/users': 'उपयोगकर्ता', 'nav./admin/reviews': 'समीक्षाएँ', 'nav./admin/settings': 'सेटिंग्स',
    'nav./account': 'खाता', 'nav./notifications': 'सूचनाएँ',
    'area.customer': 'ग्राहक ऐप', 'area.studio': 'ज्योतिषी स्टूडियो', 'area.admin': 'एडमिन कंसोल',
    'shell.observatory': 'वेधशाला', 'shell.more': 'और', 'shell.signOut': 'साइन आउट',
    'shell.skip': 'सामग्री पर जाएँ', 'shell.notifications': 'सूचनाएँ',
    'shell.unread': 'सूचनाएँ, {n} अपठित', 'shell.account': 'खाता सेटिंग्स',
    'shell.toDawn': 'उषा थीम पर जाएँ', 'shell.toNight': 'रात्रि-आकाश थीम पर जाएँ',
    'shell.language': 'भाषा', 'shell.close': 'बंद करें', 'shell.signedIn': 'साइन इन',
  },
  hinglish: {
    ...hinglishPages,
    'nav./home': 'Home', 'nav./astrologer': 'Jyotishi', 'nav./charts': 'Kundli', 'nav./book': 'Book karein',
    'nav./sessions': 'Sessions', 'nav./journey': 'Safar', 'nav./account': 'Account', 'nav./notifications': 'Notifications',
    'area.customer': 'Customer app', 'area.studio': 'Jyotishi studio', 'area.admin': 'Admin console',
    'shell.observatory': 'Vedhshala', 'shell.more': 'Aur', 'shell.signOut': 'Sign out karein',
    'shell.skip': 'Content par jaayein', 'shell.unread': 'Notifications, {n} unread',
    'shell.toDawn': 'Dawn theme lagayein', 'shell.toNight': 'Night-sky theme lagayein',
    'shell.language': 'Bhasha', 'shell.close': 'Band karein',
  },
};
