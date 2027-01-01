import { requestLoginHref } from '@/lib/auth/request-login-href'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { PostForm } from '@/components/posts/post-form'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { PageWithAside } from '@/components/page-with-aside'
import { PostsDiscoveryAside } from '@/components/asides/posts-discovery-aside'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.create.page.newBlogPost_8dad9dbc',
)

export default async function CreateBlogPostPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) redirect(await requestLoginHref())
  if (!currentUser.roles.includes('administrator')) redirect('/')

  return (
    <PageWithAside
      aside={<PostsDiscoveryAside showContributionWaits />}
      showFooter={false}
    >
      <div className='max-w-2xl space-y-4'>
        <PathBreadcrumbs title={t('extracted.create.page.newBlogPost_8dad9dbc')} />
        <h1 className='text-2xl font-bold'>{t('extracted.create.page.newBlogPost_8dad9dbc')}</h1>
        <PostForm postType='blog_post' />
      </div>
    </PageWithAside>
  )
}
