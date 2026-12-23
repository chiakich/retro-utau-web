const page = typeof window !== 'undefined' && typeof matchMedia !== 'undefined'

/** Fingers, not a mouse. */
export const TOUCH = page && matchMedia('(pointer: coarse)').matches
/** A phone, in either orientation. */
export const SMALL = page && Math.min(screen.width, screen.height) < 600
