import type { EmailRenderResultPromise, PreviewableEmailComponent } from '@vouchington/email'

// React Email reads PreviewProps from the callable default export.
export function defineEmail<Props extends object, RenderProps>(
  Component: PreviewableEmailComponent<Props>,
  render: (props: RenderProps) => EmailRenderResultPromise,
  PreviewProps?: NoInfer<Props>,
) {
  return Object.assign((props: Props) => <Component {...props} />, { render, PreviewProps })
}
