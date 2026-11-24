import type { ComponentProps } from 'react'

const BASE_STYLE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-6 py-2.5 text-sm font-semibold transition-colors'

const VARIANT_STYLES = {
  primary: 'border-brand bg-brand text-white hover:bg-brand-hover',
  outline: 'border-brand text-brand hover:bg-brand hover:text-white',
} as const

type ActionLinkProps = ComponentProps<'a'> & { variant?: keyof typeof VARIANT_STYLES }

export function ActionLink({ variant = 'primary', className, children, ...props }: ActionLinkProps) {
  const classes = `${BASE_STYLE} ${VARIANT_STYLES[variant]}${className ? ` ${className}` : ''}`
  return (
    <a {...props} className={classes}>
      {children}
    </a>
  )
}
