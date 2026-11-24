import type { ComponentProps } from 'react'

type ActionLinkProps = ComponentProps<'a'> & { variant?: 'primary' | 'outline' }

export function ActionLink({ variant = 'primary', className, children, ...props }: ActionLinkProps) {
  const style = variant === 'primary'
    ? 'border-brand bg-brand text-white hover:bg-brand-hover'
    : 'border-brand text-brand hover:bg-brand hover:text-white'

  return (
    <a {...props} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-6 py-2.5 text-sm font-semibold transition-colors ${style}${className ? ` ${className}` : ''}`}>
      {children}
    </a>
  )
}
