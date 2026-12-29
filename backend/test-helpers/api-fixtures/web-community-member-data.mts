import { community, timestamp, user } from './data.mts'

export const communityOwner = {
  account_type: null,
  id: user.id,
  username: user.username,
}

export const communityPublicUser = {
  ...communityOwner,
  __entity_type: user.__entity_type,
  roles: [],
  profile_image_id: user.profile_image_id,
}

export const communityMember = {
  id: 'community-member-1',
  community_id: community.id,
  user_id: user.id,
  role: 'owner',
  approved_by_id: null,
  created_at: timestamp,
  updated_at: timestamp,
  removed_at: null,
  removed_by_id: null,
}
