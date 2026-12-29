// Care and welfare: attention for one another in four small scenes, in the blue of a shopping
// trolley and the peach of a wall in the sun.

import { coloured, inPhotoDirectory, type TopicLook } from './look.js';

export const careWelfare: TopicLook = {
  theme: coloured(
    {
      body: { foreground: '#181d2b', background: '#ffffff' },
      surface: { foreground: '#181d2b', background: '#fdf3ec' },
      primary: { foreground: '#ffffff', background: '#2a4a8f' },
      accent: { foreground: '#181d2b', background: '#f9cfb3' },
      muted: { foreground: '#50576a', background: '#ffffff' },
      link: '#24427f',
      focus: '#181d2b',
    },
    {
      body: { foreground: '#eff1f7', background: '#13161f' },
      surface: { foreground: '#eff1f7', background: '#1f2431' },
      primary: { foreground: '#ffffff', background: '#31529c' },
      accent: { foreground: '#fbd6bd', background: '#4a2a17' },
      muted: { foreground: '#ced2dc', background: '#13161f' },
      link: '#bfd2f9',
      focus: '#fbd6bd',
    }
  ),
  photos: {
    tea: inPhotoDirectory('Olga Gleckler', '56362fcf20', 0.44, 0.5),
    bed: inPhotoDirectory('sreejagroups', '8266470866', 0.45, 0.68),
    trolley: inPhotoDirectory('Nilo Velez', '76266603a3', 0.48, 0.5),
    bridge: inPhotoDirectory('Rámon van Raaij', '92660fc110', 0.5, 0.72),
  },
  opens: {
    home: 'tea',
    petition: 'bed',
    about: 'trolley',
    news: ['bridge', 'trolley'],
    howTo: 'bed',
  },
};
