export const emptyMessage = (enabled: boolean, community: boolean) =>
  enabled
    ? 'No evaluation sets yet.'
    : `${community ? 'Moderator' : 'Global'} evals are turned off.`
