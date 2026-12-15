/**
 * Minimal React stand-in for the client test: elements in, HTML-ish string out.
 *
 * The browser bundle gets React from the DSH module table, so the test only
 * needs the surface client.js actually uses — `createElement`, `Fragment`, and
 * the four hooks — plus a renderer that keeps class names, attributes and text
 * intact so assertions can still read like the shipped markup.
 */

export const Fragment = Symbol('react.fragment')

/** @param {unknown} type - tag name, component function, or Fragment. @param {object | null} props - element props. @param {...unknown} children - children. @returns {object} element node. */
export function createElement(type, props, ...children) {
  return { type, props: props ?? {}, children: children.flat(Infinity).filter(child => child !== undefined) }
}

/** @param {string} text - raw text. @returns {string} text safe for the pseudo-HTML output. */
function escapeText(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
}

/** @param {string} name - prop name. @returns {string} attribute name. */
function attributeName(name) {
  if (name === 'className') return 'class'
  if (name === 'htmlFor') return 'for'
  return name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
}

/** @param {object} props - element props. @returns {string} serialized attributes. */
function attributesOf(props) {
  const parts = []
  for (const [name, value] of Object.entries(props)) {
    if (name === 'children' || name === 'key' || value === undefined || value === null || value === false) continue
    if (typeof value === 'function' || typeof value === 'symbol') continue
    if (name === 'style' && typeof value === 'object') {
      const css = Object.entries(value).map(([key, entry]) => `${attributeName(key)}:${entry}`).join(';')
      parts.push(`style="${css}"`)
      continue
    }
    parts.push(value === true ? `${attributeName(name)}=""` : `${attributeName(name)}="${String(value)}"`)
  }
  return parts.length === 0 ? '' : ` ${parts.join(' ')}`
}

/** @param {unknown} node - element, array, text or nothing. @returns {string} pseudo-HTML. */
export function render(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string') return escapeText(node)
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(render).join('')
  if (node.type === Fragment) return node.children.map(render).join('')
  if (typeof node.type === 'function') return render(node.type({ ...node.props, children: node.children }))
  return `<${node.type}${attributesOf(node.props)}>${node.children.map(render).join('')}</${node.type}>`
}

/**
 * Build a React stand-in whose `useState` replays a scripted state sequence.
 * @param {readonly unknown[]} states - values returned by successive `useState` calls.
 * @returns {object} the stand-in module object.
 */
export function reactWithStates(states) {
  let index = 0
  return {
    Fragment,
    createElement,
    useState(initial) {
      const value = index < states.length ? states[index] : initial
      index += 1
      return [value, () => {}]
    },
    useEffect() {},
    useLayoutEffect() {},
    useCallback(callback) { return callback },
    useMemo(factory) { return factory() },
    useRef(initial) { return { current: initial } },
  }
}