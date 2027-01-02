import {
  getApplicationForm,
  setApplicationQuestions,
  type ApplicationQuestionInput,
} from '../services/communities/applications/questions.mts'

export async function seedApplicationQuestions(
  ownerId: string,
  communityId: string,
  questions: ApplicationQuestionInput[],
) {
  const { revision } = await getApplicationForm(communityId)
  return (await setApplicationQuestions(ownerId, communityId, revision, questions)).questions
}
