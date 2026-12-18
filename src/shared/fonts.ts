/** The fonts every video can use. Their files are in resources/fonts and are copied into the videos that use them. */
export const FONTS: { name: string; file: string; weights: number[] }[] = [
  { name: 'Inter', file: 'inter', weights: [400, 700, 900] }, { name: 'Outfit', file: 'outfit', weights: [400, 700, 900] },
  { name: 'Montserrat', file: 'montserrat', weights: [400, 700, 900] }, { name: 'Poppins', file: 'poppins', weights: [400, 700, 900] },
  { name: 'Nunito', file: 'nunito', weights: [400, 700, 900] }, { name: 'Lato', file: 'lato', weights: [400, 700, 900] },
  { name: 'Roboto', file: 'roboto', weights: [400, 700, 900] }, { name: 'Open Sans', file: 'open-sans', weights: [400, 700] },
  { name: 'Playfair Display', file: 'playfair-display', weights: [400, 700, 900] }, { name: 'EB Garamond', file: 'eb-garamond', weights: [400, 700] },
  { name: 'Archivo Black', file: 'archivo-black', weights: [400] }, { name: 'Oswald', file: 'oswald', weights: [400, 700] },
  { name: 'League Gothic', file: 'league-gothic', weights: [400] }, { name: 'Space Mono', file: 'space-mono', weights: [400, 700] },
  { name: 'IBM Plex Mono', file: 'ibm-plex-mono', weights: [400, 700] }, { name: 'JetBrains Mono', file: 'jetbrains-mono', weights: [400, 700] }
]

/** The fonts named in some text, such as a scene's code. */
export const fontsIn = (text: string): string[] => FONTS.filter((f) => new RegExp(`\\b${f.name}\\b`, 'i').test(text)).map((f) => f.name)
export const fontFiles = (names: string[]): string[] => FONTS.filter((f) => names.includes(f.name)).flatMap((f) => f.weights.map((w) => `${f.file}-${w}.woff2`))
export const fontFaces = (names: string[], folder: string): string => FONTS.filter((f) => names.includes(f.name))
  .flatMap((f) => f.weights.map((w) => `@font-face{font-family:"${f.name}";font-weight:${w};src:url("${folder}/${f.file}-${w}.woff2") format("woff2")}`)).join('\n')
