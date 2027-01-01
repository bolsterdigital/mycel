// The confirmation says which newsletter someone gets: by its own name, or as the site's.
import { expect, it } from 'vitest';
import { welcomeBody } from './welcome.js';

it('names the site while the archive still has the title it was made with', () => {
  expect(welcomeBody('Nieuwsbrief', 'Otterdam', 'nl')).toBe(
    'Bedankt. Vanaf nu krijg je de nieuwsbrief van Otterdam in je mailbox.'
  );
  expect(welcomeBody('Newsletter', 'Otterdam', 'en')).toBe(
    'Thank you. From now on you will get the newsletter of Otterdam in your inbox.'
  );
});

it('calls a newsletter with a name of its own by that name', () => {
  expect(welcomeBody('De Stadspost', 'Otterdam', 'nl')).toBe(
    'Bedankt. Vanaf nu krijg je De Stadspost in je mailbox.'
  );
  expect(welcomeBody('The City Post', 'Otterdam', 'en')).toBe(
    'Thank you. From now on you will get The City Post in your inbox.'
  );
});
