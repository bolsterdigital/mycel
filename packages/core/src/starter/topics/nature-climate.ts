// Nature and climate: four photos of trees and water in a city, in the greens around them.

import { coloured, onCommons, type TopicLook } from './look.js';

const byFonsHeijnsbroek = (file: string, x: number, y: number) =>
  onCommons('Fons Heijnsbroek', file, x, y);

export const natureClimate: TopicLook = {
  theme: coloured(
    {
      body: { foreground: '#1b1f1c', background: '#ffffff' },
      surface: { foreground: '#1b1f1c', background: '#eef4ee' },
      primary: { foreground: '#ffffff', background: '#2f7a4d' },
      accent: { foreground: '#1b1f1c', background: '#cfe6b8' },
      muted: { foreground: '#4f5a52', background: '#ffffff' },
      link: '#1f6239',
      focus: '#1b1f1c',
    },
    {
      body: { foreground: '#eef4ee', background: '#141a16' },
      surface: { foreground: '#eef4ee', background: '#202a23' },
      primary: { foreground: '#ffffff', background: '#2b6f46' },
      accent: { foreground: '#d8efc2', background: '#26381c' },
      muted: { foreground: '#ccd5ce', background: '#141a16' },
      link: '#addebf',
      focus: '#d8efc2',
    }
  ),
  photos: {
    park: byFonsHeijnsbroek(
      'Photo_of_summer_in_urban_park_on_the_square_Frederiksplein_in_Amsterdam_city;_under_the_big_trees_are_benches_to_relax._Photo_july_2009_by_photographer_Fons_Heijnsbroek_-_free_download.jpg',
      0.4,
      0.6
    ),
    planes: byFonsHeijnsbroek(
      'A_photo_of_Amsterdam_trees,_free_download;_view_along_the_canal_Kattenburgervaart_with_a_lot_of_plane_trees_in_Fall._Fons_Heijnsbroek,_street_photography_of_The_Netherlands_in_high_resolution;_free_image,_Amsterdam.tif',
      0.58,
      0.55
    ),
    willow: byFonsHeijnsbroek(
      'A_photo_of_Westerpark_in_Amsterdam_city,_free_download;_sitting_under_the_park_trees_in_Autumn_in_colorful_sunlight._Fons_Heijnsbroek,_street_photography_of_The_Netherlands_2018_in_high_resolution;_free_image_CC0.tif',
      0.4,
      0.65
    ),
    stump: byFonsHeijnsbroek(
      'Photo_of_Amsterdam_city_tree_in_free_download;_A_felled_tree_stump_with_written_letters_Why_-_along_an_old_canal._Photo,_Fons_Heijnsbroek_-_street_photography_of_The_Netherlands_in_high_resolution;_free_image_of_Amsterdam.tif',
      0.52,
      0.54
    ),
  },
  opens: {
    home: 'park',
    petition: 'planes',
    about: 'willow',
    news: ['willow', 'planes'],
    howTo: 'park',
  },
};
