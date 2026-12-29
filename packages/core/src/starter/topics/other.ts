// Any other subject, and a site that named none: people together, without saying what for, in a teal
// that belongs to no cause.

import { coloured, inPhotoDirectory, type TopicLook } from './look.js';

export const other: TopicLook = {
  theme: coloured(
    {
      body: { foreground: '#18201f', background: '#ffffff' },
      surface: { foreground: '#18201f', background: '#f3f2ee' },
      primary: { foreground: '#ffffff', background: '#1b5f61' },
      accent: { foreground: '#18201f', background: '#ffd0c2' },
      muted: { foreground: '#505b5a', background: '#ffffff' },
      link: '#17555a',
      focus: '#18201f',
    },
    {
      body: { foreground: '#eef3f2', background: '#121818' },
      surface: { foreground: '#eef3f2', background: '#1f2828' },
      primary: { foreground: '#ffffff', background: '#1f6668' },
      accent: { foreground: '#ffd7cb', background: '#4d2419' },
      muted: { foreground: '#cdd4d4', background: '#121818' },
      link: '#a1dddd',
      focus: '#ffd7cb',
    }
  ),
  photos: {
    audience: inPhotoDirectory('Guste Cibulskyte', '42468ae307', 0.5, 0.6),
    shadows: inPhotoDirectory('Jeffrey Paul', '1696757b5f', 0.5, 0.65),
    chairs: inPhotoDirectory('Tommaso_G. Scibilia', '826a5f3659', 0.5, 0.5),
    pencils: inPhotoDirectory('onikart', '57467d1217', 0.45, 0.5),
  },
  opens: {
    home: 'audience',
    petition: 'shadows',
    about: 'chairs',
    news: ['chairs', 'pencils'],
    howTo: 'shadows',
  },
};
