// The look of every topic. A topic without one does not compile, so none can be asked for that has
// no examples.

import type { StarterTopic } from '../model.js';
import { careWelfare } from './care-welfare.js';
import { equalRights } from './equal-rights.js';
import { housingNeighbourhood } from './housing-neighbourhood.js';
import type { TopicLook } from './look.js';
import { natureClimate } from './nature-climate.js';
import { other } from './other.js';

export const TOPIC_LOOKS: Readonly<Record<StarterTopic, TopicLook>> = {
  nature_climate: natureClimate,
  housing_neighbourhood: housingNeighbourhood,
  care_welfare: careWelfare,
  equal_rights: equalRights,
  other,
};
