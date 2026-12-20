import sql from 'sql-template-strings'
import { buildEmbeddedUsersViewSql } from './users/embedded.mts'
import { privateUserProjection } from './users/private.mts'
import { buildPublicUsersViewSql } from './users/public.mts'

export function buildUserViewsSql(): string {
  const definition = buildEmbeddedUsersViewSql()
    .append(buildPublicUsersViewSql())
    .append(buildPrivateUsersViewSql())
  if (definition.values.length > 0) throw new Error('User view definitions cannot have parameters')
  return definition.text
}

function buildPrivateUsersViewSql() {
  return sql`
CREATE OR REPLACE VIEW view_users_private AS
`
    .append(privateUserProjection(false))
    .append(sql`
COMMENT ON VIEW view_users_private IS 'Private account projection for the authenticated owner or explicitly authorized staff; never a public user response.';

CREATE OR REPLACE VIEW view_users_private_cache AS
`)
    .append(privateUserProjection(true)).append(sql`
COMMENT ON VIEW view_users_private_cache IS 'Private user cache fill with an entitlement deadline for authorization. Exclude cache metadata from API responses.';
`)
}
