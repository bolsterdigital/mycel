// Housing and the neighbourhood: a street, old houses and new ones, in the red of their brick and
// the blue of a window sill.

import { coloured, inPhotoDirectory, onCommons, type TopicLook } from './look.js';

export const housingNeighbourhood: TopicLook = {
  theme: coloured(
    {
      body: { foreground: '#201a17', background: '#ffffff' },
      surface: { foreground: '#201a17', background: '#f8f1ea' },
      primary: { foreground: '#ffffff', background: '#9a3d26' },
      accent: { foreground: '#201a17', background: '#cde1ee' },
      muted: { foreground: '#5e534d', background: '#ffffff' },
      link: '#86331e',
      focus: '#201a17',
    },
    {
      body: { foreground: '#f5eee8', background: '#1a1614' },
      surface: { foreground: '#f5eee8', background: '#2a2320' },
      primary: { foreground: '#ffffff', background: '#933a24' },
      accent: { foreground: '#cde1ee', background: '#1f3442' },
      muted: { foreground: '#d8d0cb', background: '#1a1614' },
      link: '#f6c8b9',
      focus: '#cde1ee',
    }
  ),
  photos: {
    street: onCommons(
      'Fons Heijnsbroek',
      'Streetview_Amsterdam_in_sunlight_and_shadows_-_free_photo,_Fons_Heijnsbroek.jpg',
      0.35,
      0.5
    ),
    cranes: inPhotoDirectory('Limpinho', '661682727a', 0.3, 0.8),
    bicycle: onCommons(
      'Fons Heijnsbroek',
      'A_red_bicycle_is_parked_in_front_of_a_brick_house_facade_under_the_windows,_and_flowering_hollyhocks;_free_photo_of_Amsterdam_city_by_Fons_Heijnsbroek,_Summer_2009.tif',
      0.4,
      0.55
    ),
    gables: onCommons('Torsade de Pointes', 'Haarlem_Bakenessergracht_Overzicht_2.JPG', 0.5, 0.5),
  },
  opens: {
    home: 'street',
    petition: 'cranes',
    about: 'bicycle',
    news: ['gables', 'bicycle'],
    howTo: 'cranes',
  },
};
