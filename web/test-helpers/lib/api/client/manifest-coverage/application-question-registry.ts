import type { ManifestEndpoint } from './endpoint-registry'

export const applicationQuestionRegistry = {
  'native.communities.application-questions.replace': {
    method: 'PUT',
    path: '/api/v1/communities/test-community/application-questions',
    requestBody: {
      expected_revision: '00000000-0000-7000-8000-000000001220',
      questions: [
        {
          field_type: 'multi_select',
          is_required: false,
          options: ['Saturday', 'Sunday'],
          question: 'Which days work for you?',
        },
      ],
    },
  },
  'native.communities.application-questions.clear': {
    method: 'PUT',
    path: '/api/v1/communities/test-community/application-questions',
    requestBody: { expected_revision: '00000000-0000-7000-8000-000000001221', questions: [] },
  },
  'native.communities.application-questions.changed': {
    method: 'PUT',
    path: '/api/v1/communities/test-community/application-questions',
    requestBody: { expected_revision: '00000000-0000-7000-8000-000000001220', questions: [] },
  },
} satisfies Record<string, ManifestEndpoint>
