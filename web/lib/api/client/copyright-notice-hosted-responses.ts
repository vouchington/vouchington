type ImagePlacement = { image_id: string }

export type HostedPostResponse = { post: { id: string } }
export type HostedImagesResponse = {
  images: Array<{ image_id: string; order_index: number; caption: string }>
}
export type HostedUserResponse = {
  user: { id: string; profile_image_placement?: ImagePlacement | null }
  profile_links: Array<{
    id: string
    image_placement?: ImagePlacement | null
    name?: string | null
  }>
}
export type HostedTopicResponse = {
  topic: {
    id: string
    topic_type: string
    logo_image_placement?: ImagePlacement | null
    hero_image_placement?: ImagePlacement | null
  }
}
export type HostedCommunityResponse = {
  community: {
    id: string
    profile_image_placement?: ImagePlacement | null
    banner_image_placement?: ImagePlacement | null
  }
}
