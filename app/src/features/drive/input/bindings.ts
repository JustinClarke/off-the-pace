// The final control map. The Game page can show BINDINGS as it is: one row per thing you can do.

/** Standard Gamepad button order (W3C). Every layout is turned into this first. */
export const BTN = {
  CROSS: 0, CIRCLE: 1, SQUARE: 2, TRIANGLE: 3, L1: 4, R1: 5, L2: 6, R2: 7, SHARE: 8, OPTIONS: 9, L3: 10, R3: 11,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, PS: 16, TOUCHPAD: 17,
} as const
export const BUTTON_COUNT = 18

export interface Binding { does: string; when: 'driving' | 'menus' | 'always'; playstation: string; xbox: string; keyboard: string }

export const BINDINGS: readonly Binding[] = [
  { does: 'Accelerate', when: 'driving', playstation: 'R2', xbox: 'RT', keyboard: 'Up or W' },
  { does: 'Brake', when: 'driving', playstation: 'L2', xbox: 'LT', keyboard: 'Down or S' },
  { does: 'Steer', when: 'driving', playstation: 'Left stick', xbox: 'Left stick', keyboard: 'Left and Right, or A and D' },
  { does: 'Open or close DRS', when: 'driving', playstation: 'Triangle', xbox: 'Y', keyboard: 'Space' },
  { does: 'Shift up', when: 'driving', playstation: 'Cross', xbox: 'A', keyboard: 'E' },
  { does: 'Shift down', when: 'driving', playstation: 'Square', xbox: 'X', keyboard: 'Q' },
  { does: 'Change camera', when: 'driving', playstation: 'L1', xbox: 'LB', keyboard: 'C' },
  { does: 'Back to the track', when: 'driving', playstation: 'Share', xbox: 'View', keyboard: 'T' },
  { does: 'Restart the lap', when: 'always', playstation: 'Touchpad click', xbox: 'Right stick click', keyboard: 'R' },
  { does: 'Try that corner again', when: 'driving', playstation: 'D-pad down', xbox: 'D-pad down', keyboard: 'G' },
  { does: 'Pause', when: 'always', playstation: 'Options', xbox: 'Menu', keyboard: 'Esc or P' },
  { does: 'Move', when: 'menus', playstation: 'D-pad or left stick', xbox: 'D-pad or left stick', keyboard: 'Arrow keys' },
  { does: 'Select', when: 'menus', playstation: 'Cross', xbox: 'A', keyboard: 'Enter' },
  { does: 'Back', when: 'menus', playstation: 'Circle', xbox: 'B', keyboard: 'Backspace' },
]
