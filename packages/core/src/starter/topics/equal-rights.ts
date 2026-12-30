// Equal rights: hands, a crossing without a threshold and flags, in purple with yellow. The first
// photo speaks for everyone, whichever right a site is about.

import { coloured, inPhotoDirectory, type TopicLook } from './look.js';

export const equalRights: TopicLook = {
  theme: coloured(
    {
      body: { foreground: '#1f1a26', background: '#ffffff' },
      surface: { foreground: '#1f1a26', background: '#f5f1fa' },
      primary: { foreground: '#ffffff', background: '#5f2f93' },
      accent: { foreground: '#1f1a26', background: '#ffdc6b' },
      muted: { foreground: '#5a5364', background: '#ffffff' },
      link: '#54298a',
      focus: '#1f1a26',
    },
    {
      body: { foreground: '#f3eff8', background: '#17131d' },
      surface: { foreground: '#f3eff8', background: '#251f2e' },
      primary: { foreground: '#ffffff', background: '#6d3ca4' },
      accent: { foreground: '#ffe08a', background: '#3d2e00' },
      muted: { foreground: '#d4cfdb', background: '#17131d' },
      link: '#ddc9f6',
      focus: '#ffe08a',
    }
  ),
  photos: {
    handprints: inPhotoDirectory('shivaniiydv', '394694648f', 0.55, 0.45),
    hands: inPhotoDirectory('Nilo Velez', '47167a9e19', 0.51, 0.5),
    crossing: inPhotoDirectory('allan123456789', '89969e3d07', 0.47, 0.5),
    flags: inPhotoDirectory('Donncha O Caoimh', '217685bedf', 0.6, 0.45),
  },
  opens: {
    home: 'handprints',
    petition: 'crossing',
    about: 'hands',
    news: ['flags', 'hands'],
    howTo: 'crossing',
  },
};
