/* @jsxRuntime automatic */
// Button label transitions from Liquid Glass UI (MIT).
import { isValidElement, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * Whether two things a button shows look the same: the same text, or the same element with the
 * same look (its type and key, what it is given that is plain text or a number, an `icon` it is
 * handed, and what is inside it). Handlers, styles and other objects are made again on every
 * render and say nothing about the look: they are not read.
 */
function sameLook(a: ReactNode, b: ReactNode): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameLook(item, b[i]))
  if (!isValidElement(a) || !isValidElement(b)) return false
  if (a.type !== b.type || a.key !== b.key) return false
  const pa = a.props as Record<string, unknown>
  const pb = b.props as Record<string, unknown>
  for (const key of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    const x = pa[key]
    const y = pb[key]
    if (key === 'children') {
      if (!sameLook(x as ReactNode, y as ReactNode)) return false
    } else if (key === 'icon' || ((x === null || typeof x !== 'object') && typeof x !== 'function') || ((y === null || typeof y !== 'object') && typeof y !== 'function')) {
      if (!Object.is(x, y) && !(typeof x === 'function' && typeof y === 'function')) return false
    }
  }
  return true
}

/**
 * What a button says or shows, changing as it does in every glass button: when it becomes
 * something else, plain text comes in letter by letter, each letter out of a blur and the dark,
 * and anything else (an icon) rises in as one piece out of a soft blur. Nothing plays for what
 * was there from the start, and until the first change the children are rendered as they are.
 * GlassButton and GlassButtonGroupItem wrap their label and their icon in it; use it for a label
 * of your own that changes inside glass.
 */
export function GlassSwap({ children }: { children?: ReactNode }) {
  const [shown, setShown] = useState({ look: children, turn: 0 })
  // Several things side by side (an icon and a word) each change by themselves, and stay the host's own children: its gap still lies between them.
  const many = Array.isArray(children)
  // (Derived during render: the new look is on the screen in the same paint as the change.)
  if (!many && !sameLook(shown.look, children)) setShown({ look: children, turn: shown.turn + 1 })
  if (many) return <>{children.map((child, i) => <GlassSwap key={i}>{child}</GlassSwap>)}</>
  if (shown.turn === 0 || children === null || children === undefined || typeof children === 'boolean') return <>{children}</>
  if (typeof children === 'string' || typeof children === 'number') {
    const text = String(children)
    return (
      <>
        <span key={shown.turn} aria-hidden>
          {Array.from(text, (char, i) => (
            <span key={i} data-glass-letter="" style={{ '--glass-c': i } as CSSProperties}>
              {char}
            </span>
          ))}
        </span>
        <span className="sr-only">{text}</span>
      </>
    )
  }
  return (
    <span key={shown.turn} data-glass-in="" style={{ display: 'inline-flex' }}>
      {children}
    </span>
  )
}
