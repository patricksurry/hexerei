import battleForMoscow from '../../../maps/definitions/battle-for-moscow.hexmap.yaml?raw';
import russianCampaign from '../../../maps/definitions/russian-campaign.hexmap.yaml?raw';

export interface SampleMap {
  id: string;
  name: string;
  yaml: string;
}

/** The maps the editor can open without a file. */
export const SAMPLE_MAPS: readonly SampleMap[] = [
  { id: 'battle-for-moscow', name: 'Battle for Moscow', yaml: battleForMoscow },
  { id: 'russian-campaign', name: 'The Russian Campaign', yaml: russianCampaign },
];
