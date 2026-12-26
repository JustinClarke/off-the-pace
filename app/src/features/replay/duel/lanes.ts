// Where each trace sits, in pixels from the top. Shared by the drawing and the numbers beside it.
export interface Lanes { axis: number; speed: number; throttle: number; brake: number; gap: number; between: number }
export const LANES: Record<'wide' | 'tablet' | 'phone', Lanes> = {
  tablet: { axis: 20, speed: 62, throttle: 26, brake: 18, gap: 42, between: 7 },
  wide: { axis: 22, speed: 78, throttle: 34, brake: 20, gap: 50, between: 9 },
  phone: { axis: 20, speed: 66, throttle: 28, brake: 18, gap: 44, between: 17 },
}
export const laneTops = (l: Lanes) => {
  const speed = l.axis
  const throttle = speed + l.speed + l.between
  const brake = throttle + l.throttle + l.between
  const gap = brake + l.brake + l.between
  return { speed, throttle, brake, gap, total: gap + l.gap + 6 }
}
