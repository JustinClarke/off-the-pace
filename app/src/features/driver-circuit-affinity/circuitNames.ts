// Everyday circuit names for Fan view: the official names are too long for a bar label. Unknown names pass through.
const SHORT: Record<string, string> = {
  'Albert Park Circuit': 'Melbourne',
  'Autodromo Enzo e Dino Ferrari': 'Imola',
  'Autodromo Hermanos Rodriguez': 'Mexico City',
  'Autodromo Internacional do Algarve': 'Portimão',
  'Autodromo Internazionale del Mugello': 'Mugello',
  'Autodromo Jose Carlos Pace': 'Interlagos',
  'Autodromo Nazionale Monza': 'Monza',
  'Bahrain International Circuit': 'Bahrain',
  'Bahrain International Circuit (outer)': 'Bahrain outer loop',
  'Baku City Circuit': 'Baku',
  'Circuit Gilles Villeneuve': 'Montreal',
  'Circuit Paul Ricard': 'Paul Ricard',
  'Circuit Zandvoort': 'Zandvoort',
  'Circuit de Barcelona-Catalunya': 'Barcelona',
  'Circuit de Monaco': 'Monaco',
  'Circuit de Spa-Francorchamps': 'Spa',
  'Circuit of the Americas': 'Austin',
  'Hockenheimring': 'Hockenheim',
  'Istanbul Park': 'Istanbul',
  'Jeddah Corniche Circuit': 'Jeddah',
  'Las Vegas Street Circuit': 'Las Vegas',
  'Lusail International Circuit': 'Lusail',
  'Marina Bay Street Circuit': 'Singapore',
  'Miami International Autodrome': 'Miami',
  'Shanghai International Circuit': 'Shanghai',
  'Silverstone Circuit': 'Silverstone',
  'Sochi Autodrom': 'Sochi',
  'Suzuka Circuit': 'Suzuka',
  'Yas Marina Circuit': 'Abu Dhabi',
}

export function shortCircuit(name: string): string {
  return SHORT[name] ?? name
}

/** "Vettel" -> "Vettel's"; "Williams" -> "Williams'". */
export function possessive(name: string): string {
  return name.endsWith('s') ? `${name}'` : `${name}'s`
}
