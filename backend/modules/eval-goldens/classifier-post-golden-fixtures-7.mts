import {
  type ClassifierGoldenFixture,
  goldenPost,
  postClassifierKeys,
} from './classifier-golden-expectations.mts'

const post = (id: string, state: string, positives: string[], rationale: string, title?: string) =>
  goldenPost(postClassifierKeys, { id, title, state, positives, rationale })

// Positives that are quieter than the earlier examples.
export const classifierPostGoldenFixtures7: readonly ClassifierGoldenFixture[] = [
  post(
    'synthetic-unsupported-route-claim',
    'The governing party cut our regional air service on purpose to punish districts that voted against it. That is why the morning route to the capital disappeared.',
    ['political'],
    'An accusation against a party is stated as fact with no substantiation.',
  ),
  post(
    'synthetic-misleading-free-flights-headline',
    'One entrant will win a single economy voucher in a draw next spring. Entering requires a newsletter signup, and the full rules list the dates and eligible routes.',
    ['click-bait'],
    'The headline promises free flights to everyone while the post describes a one-winner draw.',
    'Free flights for everyone, starting today',
  ),
  post(
    'synthetic-referral-inside-advice-holdout',
    'For a first trip, book the flight before the hotel and keep a day spare at each end. If you want the signup bonus on the card I mentioned, my referral link is in my profile.',
    ['self-promotion'],
    'A referral link is promotion even inside otherwise helpful advice.',
  ),
  post(
    'synthetic-missing-details-denial-holdout',
    'I applied last week and got turned down, and I really want to understand why before I try again. Can anyone tell me what I did wrong? Thanks in advance for any help.',
    ['vague-post'],
    'An earnest request that names no product, issuer or circumstances cannot be answered.',
  ),
  post(
    'synthetic-paid-itinerary-request',
    'Looking to pay someone to plan and book a multi-city award itinerary for my family this summer. Send me your rate.',
    ['buying', 'hiring'],
    'The author seeks to hire a person and to pay for a travel service.',
  ),
  post(
    'synthetic-implied-gift-card-sale-holdout',
    'I have an unused 200 dollar airline gift card and no trips planned. Letting it go for 170, message me.',
    ['selling'],
    'The author offers a gift card for money without using the word sell.',
  ),
]
