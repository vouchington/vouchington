import { buildEmbeddedUsersViewSql } from './users/embedded.mts'
import { buildPrivateUsersViewSql } from './users/private.mts'
import { buildPublicUsersViewSql } from './users/public.mts'

export function buildUserViewsSql(): string {
  const definition = buildEmbeddedUsersViewSql()
    .append(buildPublicUsersViewSql())
    .append(buildPrivateUsersViewSql())
  if (definition.values.length > 0) throw new Error('User view definitions cannot have parameters')
  return definition.text
}
