import type { ClassifierGoldenFixture } from './classifier-golden-expectations.mts'
import { classifierPostGoldenFixtures1 } from './classifier-post-golden-fixtures-1.mts'
import { classifierPostGoldenFixtures2 } from './classifier-post-golden-fixtures-2.mts'
import { classifierPostGoldenFixtures3 } from './classifier-post-golden-fixtures-3.mts'
import { classifierPostGoldenFixtures4 } from './classifier-post-golden-fixtures-4.mts'
import { classifierPostGoldenFixtures5 } from './classifier-post-golden-fixtures-5.mts'
import { classifierAutotaggerGoldenFixtures1 } from './classifier-autotagger-golden-fixtures-1.mts'
import { classifierAutotaggerGoldenFixtures2 } from './classifier-autotagger-golden-fixtures-2.mts'
import { classifierAutotaggerGoldenFixtures3 } from './classifier-autotagger-golden-fixtures-3.mts'
import { classifierPostGoldenFixtures6 } from './classifier-post-golden-fixtures-6.mts'
import { classifierPostGoldenFixtures7 } from './classifier-post-golden-fixtures-7.mts'
import type { StoryChoiceGoldenFixture } from './story-choice-golden-fixtures.mts'
import { storyChoiceGoldenFixtures1 } from './story-choice-golden-fixtures-1.mts'
import { storyChoiceGoldenFixtures2 } from './story-choice-golden-fixtures-2.mts'

export type { ClassifierGoldenFixture } from './classifier-golden-expectations.mts'
export {
  communityModerationGoldenFixtures,
  communityModerationGoldenRules,
} from './community-moderation-golden-fixtures.mts'
export type { StoryChoiceGoldenFixture } from './story-choice-golden-fixtures.mts'

export const postClassifierGoldenFixtures: readonly ClassifierGoldenFixture[] = [
  classifierPostGoldenFixtures1,
  classifierPostGoldenFixtures2,
  classifierPostGoldenFixtures3,
  classifierPostGoldenFixtures4,
  classifierPostGoldenFixtures5,
  classifierPostGoldenFixtures6,
  classifierPostGoldenFixtures7,
].flat()
export const autotaggerGoldenFixtures: readonly ClassifierGoldenFixture[] = [
  classifierAutotaggerGoldenFixtures1,
  classifierAutotaggerGoldenFixtures2,
  classifierAutotaggerGoldenFixtures3,
].flat()
export const storyChoiceGoldenFixtures: readonly StoryChoiceGoldenFixture[] = [
  storyChoiceGoldenFixtures1,
  storyChoiceGoldenFixtures2,
].flat()
