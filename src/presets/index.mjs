// Registro dos presets e das famílias. Para criar um preset novo, escreva-o na família certa e ele
// aparece aqui pela lista da família.
import { familiaDotnet, PRESETS_DOTNET } from './dotnet.mjs'
import { familiaExpo, PRESETS_EXPO } from './expo/index.mjs'
import { familiaGenerica } from './generico.mjs'
import { familiaLaravel, PRESETS_LARAVEL } from './laravel/index.mjs'
import { familiaNode, PRESETS_NODE } from './node.mjs'
import { familiaPython, PRESETS_PYTHON } from './python.mjs'

/** @type {import('./tipos.mjs').Preset[]} */
export const PRESETS = [...PRESETS_LARAVEL, ...PRESETS_NODE, ...PRESETS_EXPO, ...PRESETS_DOTNET, ...PRESETS_PYTHON]

/** @type {Record<string, import('./tipos.mjs').Familia>} */
export const FAMILIAS = {
  laravel: familiaLaravel,
  node: familiaNode,
  expo: familiaExpo,
  dotnet: familiaDotnet,
  python: familiaPython,
  generico: familiaGenerica,
}

export const NOMES_DOS_PRESETS = PRESETS.map(preset => preset.nome)

/** @returns {import('./tipos.mjs').Preset | undefined} */
export const buscarPreset = nome => PRESETS.find(preset => preset.nome === nome)
