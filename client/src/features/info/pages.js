import about from '../../content/pages/about.md?raw';
import contact from '../../content/pages/contact.md?raw';
import faq from '../../content/pages/faq.md?raw';
import returns from '../../content/pages/returns.md?raw';
import terms from '../../content/pages/terms.md?raw';
import privacy from '../../content/pages/privacy.md?raw';

// Footer pages. The text for each is in client/src/content/pages/.
export const INFO_PAGES = [
  { path: 'about', title: 'About TICSTO', label: 'About', source: about },
  { path: 'contact', title: 'Contact us', label: 'Contact', source: contact },
  { path: 'faq', title: 'Frequently asked questions', label: 'FAQ', source: faq },
  { path: 'returns', title: 'Returns and refunds', label: 'Returns', source: returns },
  { path: 'terms', title: 'Terms of use', label: 'Terms', source: terms },
  { path: 'privacy', title: 'Privacy policy', label: 'Privacy', source: privacy },
];
