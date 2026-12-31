import {
  type ClassifierGoldenFixture,
  autotaggerCandidateSlate,
  goldenPost,
} from './classifier-golden-expectations.mts'

const tagged = (id: string, state: string, positives: string[], rationale: string) =>
  goldenPost(autotaggerCandidateSlate, { id, state, positives, rationale })

// Middle cases: passing mentions, two topics, short posts and topics implied but never named.
export const classifierAutotaggerGoldenFixtures3: readonly ClassifierGoldenFixture[] = [
  tagged(
    'synthetic-passing-lounge-mention-holdout',
    'My interview went better than expected. I rehearsed answers over a quick coffee in the airport lounge, then spent most of the afternoon on salary expectations and the team structure.',
    [],
    'The lounge is only where the author sat; the post is about a job interview.',
  ),
  tagged(
    'synthetic-passing-road-trip-mention',
    'I finally fixed the slipping chain on my commuter bike. It has been skipping since a road trip last spring, and a new cassette sorted it in under an hour.',
    [],
    'The road trip only dates the fault; the post is about a bicycle repair.',
  ),
  tagged(
    'synthetic-cooking-idiom',
    'The audit found that the manager had been cooking the books for two years by recording sales that never happened.',
    [],
    'An accounting idiom shares a word with cooking and nothing else.',
  ),
  tagged(
    'synthetic-miles-then-road-trip',
    'We booked the flights to Denver entirely with airline miles. Partner awards cost half what the airline charges its own members, so we moved our balance there and paid only the taxes. Then we picked up a car and spent nine days driving a loop through the mountains, stopping in a different town each night.',
    ['Airline loyalty programs', 'Road trips'],
    'Both the mileage booking and the multi-day drive are developed.',
  ),
  tagged(
    'synthetic-status-lounge-access-holdout',
    'Reaching the middle elite tier now gets me into the airline lounge. Here is how the tier thresholds work, followed by my notes on the hot food, showers, and seating inside.',
    ['Airline loyalty programs', 'Airport lounges'],
    'Both elite-status rules and lounge facilities are discussed at length.',
  ),
  tagged(
    'synthetic-short-expiring-miles',
    'Best way to use miles before they expire?',
    ['Airline loyalty programs'],
    'A short question that is entirely about redeeming expiring airline miles.',
  ),
  tagged(
    'synthetic-short-lentil-soup-holdout',
    'Anyone have a weeknight lentil soup recipe?',
    ['Home cooking'],
    'A short request that is entirely about cooking at home.',
  ),
  tagged(
    'synthetic-implied-road-trip-holdout',
    'Cooler packed and tank filled before dawn. Nine hundred miles of two-lane highway ahead, three motels booked between here and the canyon.',
    ['Road trips'],
    'A long drive with overnight stops is implied; the miles are road distance, not loyalty miles.',
  ),
  tagged(
    'synthetic-implied-airport-lounge',
    'Showed my card at the desk upstairs past security, loaded a plate from the buffet, and found an armchair with an outlet to sit out the three-hour delay.',
    ['Airport lounges'],
    'Card-based entry, a buffet and seating after security describe a lounge without naming it.',
  ),
  tagged(
    'synthetic-implied-home-cooking',
    'Gave the onions a full forty minutes until they went jammy, scraped up the brown bits with a splash of stock, and everyone at the table went back for seconds.',
    ['Home cooking'],
    'Preparing a dish for the household is described without naming cooking.',
  ),
]
